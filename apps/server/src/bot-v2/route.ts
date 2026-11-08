/** Bot titolare v2 — integrazione (docs/bot-v2/SPEC.md §4-5). Un turno: snapshot del pubblicato + cronologia + stato salvato →
 * `reader.read()` → `step()` → scrittura/PDF/annulla con gli STESSI meccanismi di v1 (routes/twilio-menu.ts):
 *  - scrittura: `applyActions` sul pubblicato + `applyBotChange` (etichette «WhatsApp: aggiornamento/pubblicazione automatica»), nella
 *    transazione del webhook che ha già il lock per telefono; pila «annulla» in `undo:<telefono>` (stesso formato e stessa profondità
 *    di v1, così «annulla» funziona anche tornando a v1) e `brainundo:` (trackChange);
 *  - stato v2 in `tako_whatsapp_proposals.command = {kind:'v2',saved}` (la riga vive 60 minuti; le scadenze vere le decide `expireState`);
 *  - PDF: stesso link firmato di v1 (`signMenuPdfToken`/`menuPdfUrl`, allegato con `withMedia` dopo `nextMessage`).
 * Il route NON compone testi sul menu: le risposte vengono da `step()` (replies.ts); qui solo i testi fissi già di v1 (copy). */
import {sql} from 'drizzle-orm'
import type {DB} from '@tako/db'
import {readBotWorkspace,applyBotChange} from '../lib/menu-workspace-bot.js'
import {workspaceSchema,type Workspace} from '../lib/menu-workspace-contract.js'
import {applyActions,describeAction,safe,localDate,type MenuAction,type MenuRef,type SectionRef,type UsageEvent} from '../lib/twilio-menu-ai.js'
import {publicNames} from '../lib/owner-brain-sections.js'
import {inheritPhotos,inheritedNote} from '../lib/menu-photo-inherit.js'
import {undoRecordFor,applyUndo,undoWindowMs,type UndoRecord} from '../lib/twilio-menu-hold.js'
import {trackChange} from '../lib/owner-brain-route.js'
import {botBrainEnabled} from '../lib/owner-brain-switch.js'
import {sqlBrainStore} from '../lib/owner-brain-memory.js'
import {verifyApplied} from '../lib/owner-brain-plan.js'
import {loadLexicon,saveSplitRules} from '../lib/dish-lexicon.js'
import {signMenuPdfToken,menuPdfUrl,menuPdfSecret,chatPdfAvailable} from '../lib/whatsapp-menu-pdf.js'
import {nextMessage,withMedia,withoutMedia} from '../lib/twilio-menu-command.js'
import type {Failure} from '../lib/twilio-menu-alerts.js'
import {phoneTail} from '../lib/whatsapp-phone.js'
import {copy,fill,fullMenuCopy} from '../lib/twilio-menu-copy.js'
import type {GroqOptions} from '../lib/twilio-menu-ai.js'
import type {RuleMenu} from '../lib/owner-brain-svuota.js'
import type {Lexicon} from '../lib/dish-split.js'
import {step,expireState,STATE_TTL_MS} from './engine.js'
import {HaikuReader,RulesThenHaikuReader,HAIKU_MODEL} from './haiku.js'
import {withProposalAdd,formulaHits} from './reader.js'
import type {Intent,LastPrice,PendingPhoto,PhotoMode,Reader,Recent,Saved,Snapshot,State,StepResult} from './types.js'
import {pendingMode} from './types.js'
// 04/11: foto del foglio col menu (Opus legge, il Menu viene riscritto subito; stesse scritture del «menu intero» di v1)
import {readMenuPhoto,type PhotoRead} from '../lib/menu-photo-read.js'
import {replaceMenuContent,replaceSectionsContent,restoreMenuFrom} from '../lib/menu-replace.js'
import {snapshotLabel,restoredLabel,wantsRestore} from '../lib/twilio-menu-fullmenu.js'
import {contentMenus} from '../lib/menu-full-flow.js'
import {enqueueNewTextTranslations} from '../lib/menu-translation-queue.js'
import {menusIn} from '../lib/owner-brain-svuota.js'
import {sameOnboardingDish} from '../lib/onboarding-dish-name.js'
import type {FullMenuRow} from '../lib/menu-full-extract.js'
import {formulaSet,photoPricesIgnored,withArticle} from './replies.js'
import {photoMenuApplied,photoMenuNoPrices,photoMenuWhich,photoMenuNotFound,PHOTO_MENU_FAILED,PHOTO_MENU_EMPTY,photoPartialLine,photoAskMenu,PHOTO_PROPOSAL_DROPPED,menuRestored,photoMenuNew,PHOTO_NEW_EXPIRED,PHOTO_NEW_NAME,photoNewConfirmLine,photoIntoNewMenu,photoNewHead,menuLabel,orList} from './replies.js'
import {createMenuName,readCreateMenu} from './reader.js'
import {PLAN_LEFT,notUnderstoodAbout} from '../bot-v3/replies.js'

type Tx=Pick<DB,'execute'>
export type V2Ctx={phone:string,tenant:string,actor:string}
export type V2Deps={
 /** transazione del webhook, con `pg_advisory_xact_lock` del telefono già preso */tx:Tx,
 /** `restaurants.settings` del locale (già letti dall'aggancio del webhook; assenti = letti qui, una volta) */settings?:unknown,
 /** NON usato (il contatore v1 `recordUsage` scrive sul `db` globale): i consumi v2 vanno sulla `tx` del turno (`flushLog`) */meter?:GroqOptions['meter'],
 /** «Ci sto lavorando…» (solo se il lettore impiega più di 5 s: mai col lettore deterministico) */working?:()=>void,
 /** 03/11: il messaggio è un vocale (trascrizione Whisper): il motore non scrive una proposta su un «sì» letto dal modello */voice?:boolean,
 /** lettore da usare (test); altrimenti quello impostato con `setV2Reader`, altrimenti regole → Haiku */reader?:Reader}

export const V2_FAILED='*Non sono riuscito a leggere il menu*\n\nRiprova tra un minuto.'
/** Tempi del lettore nel webhook (SPEC §7.28). Oggetto modificabile solo dai test. */
export const v2Limits={/** tetto complessivo per il lettore (Haiku compreso): QA v211, risposte a 12 s troppo vicine ai 15 s di Twilio */budgetMs:8_000,/** primo tentativo tagliato qui */firstMs:6_000,/** niente secondo tentativo se il primo ha usato più di così */retryAfterMs:2_000}
const MIN=60*1000,PHOTO_MS=10*MIN,HISTORY_MS=10*MIN,CTX_MS=10*MIN,RECENT_MS=10*MIN,WORKING_MS=5000
const WRITE_LABELS:[string,string]=['WhatsApp: aggiornamento automatico','WhatsApp: pubblicazione automatica']
const UNDO_LABELS:[string,string]=['WhatsApp: annullamento','WhatsApp: annullamento pubblicato']

/** Consumi ed errori del turno: si scrivono sulla TRANSAZIONE del turno (`tx`), mai sul `db` globale. Nell'edge il pool ha UNA
 * connessione (packages/db client.ts `max:1`) tenuta dalla transazione del webhook: un `await` sul `db` globale aspetta per sempre
 * (dal vivo v213), e il lavoro in background dopo la risposta non arriva a terra (dal vivo v214: nessuna riga). Stesse righe di v1
 * (`recordUsage`: `tako_whatsapp_ai_usage` per giorno e modello; `reportFailure`: la riga in `tako_whatsapp_errors`). L'avviso WhatsApp
 * a Manuel per i guasti v2 non parte (servirebbe il `db` globale): restano le righe. */
export type TurnLog={usage:UsageEvent[],errors:Failure[],meter:(e:UsageEvent)=>void,fail:(f:Failure)=>void}
export function turnLog():TurnLog{const l:TurnLog={usage:[],errors:[],meter:e=>{l.usage.push(e)},fail:f=>{l.errors.push(f)}};return l}
const cleanDetail=(s:string|undefined)=>(s??'').replace(/whatsapp:\+?\d+/g,'whatsapp:…').replace(/\+?\d{9,15}/g,'…').slice(0,160)
/** Scrive (e svuota) consumi ed errori raccolti finora, sulla transazione del turno. Mai un'eccezione verso il turno. */
export async function flushLog(tx:Tx,l:TurnLog){
 // ogni riga in un savepoint (se c'è): una INSERT che fallisce non deve far abortire la transazione del turno
 const run=(q:any)=>typeof (tx as any).transaction==='function'?(tx as any).transaction((t:Tx)=>t.execute(q)):tx.execute(q)
 const usage=l.usage.splice(0),errors=l.errors.splice(0)
 for(const e of usage){try{const day=localDate('Europe/Rome').date
  await run(sql`INSERT INTO tako_whatsapp_ai_usage(day,model,requests,prompt_tokens,completion_tokens,rate_limited,audio_seconds) VALUES(${day},${e.model},${e.limited?0:1},${e.prompt},${e.completion},${e.limited?1:0},${e.audioSeconds??0}) ON CONFLICT(day,model) DO UPDATE SET requests=tako_whatsapp_ai_usage.requests+EXCLUDED.requests,prompt_tokens=tako_whatsapp_ai_usage.prompt_tokens+EXCLUDED.prompt_tokens,completion_tokens=tako_whatsapp_ai_usage.completion_tokens+EXCLUDED.completion_tokens,rate_limited=tako_whatsapp_ai_usage.rate_limited+EXCLUDED.rate_limited,audio_seconds=tako_whatsapp_ai_usage.audio_seconds+EXCLUDED.audio_seconds`)}
  catch(error){try{console.error(JSON.stringify({event:'v2_usage_record_failed',error:errText(error).slice(0,80)}))}catch{}}}
 for(const f of errors){try{await run(sql`INSERT INTO tako_whatsapp_errors(kind,restaurant_id,phone_tail,detail,alerted) VALUES(${f.kind},${f.tenant??null},${f.phone?phoneTail(f.phone):null},${cleanDetail(f.detail)||null},${false})`);console.error(JSON.stringify({event:'whatsapp_failure',kind:f.kind,v2:true}))}
  catch(error){try{console.error(JSON.stringify({event:'v2_failure_record_failed',kind:f.kind,error:errText(error).slice(0,80)}))}catch{}}}}
const named=(name:string,msg:string)=>Object.assign(new Error(msg),{name})
/** fetch per Haiku col budget del turno: secondo tentativo solo se il primo è stato rapido; ogni tentativo fallito si conta
 * (429 → `limited:true`, altri errori → richiesta senza token). I tentativi riusciti li conta già `HaikuReader` coi token veri. */
export function budgetedFetch(base:(u:string,i:RequestInit)=>Promise<Response>,meter:GroqOptions['meter']|undefined,o:{now?:()=>number,budgetMs?:number,firstMs?:number,retryAfterMs?:number}={}){
 const now=o.now??(()=>performance.now()),start=now(),budget=o.budgetMs??v2Limits.budgetMs,first=o.firstMs??v2Limits.firstMs,retryAfter=o.retryAfterMs??v2Limits.retryAfterMs;let calls=0
 const count=(limited:boolean)=>Promise.resolve(meter?.({model:HAIKU_MODEL,prompt:0,completion:0,limited} as any)).catch(()=>{})
 return async(u:string,i:RequestInit):Promise<Response>=>{
  const used=now()-start
  if(calls++>0&&used>retryAfter)throw named('TimeoutError','haiku: niente secondo tentativo ('+Math.round(used)+' ms)')
  const left=Math.min(budget-used,calls===1?first:Infinity);if(left<=0)throw named('TimeoutError','haiku: budget finito')
  const signals=[AbortSignal.timeout(Math.max(1,Math.round(left))),...(i.signal?[i.signal]:[])]
  let r:Response;try{r=await base(u,{...i,signal:signals.length>1&&typeof (AbortSignal as any).any==='function'?(AbortSignal as any).any(signals):signals[0]})}catch(e){await count(false);throw e}
  if(!r.ok)await count(r.status===429)
  return r}}

let override:Reader|null=null
/** Solo test / banco: lettore usato da tutti i turni v2 finché non si rimette `null`. */
export function setV2Reader(r:Reader|null){override=r}
function readerFor(ctx:V2Ctx,deps:V2Deps,log:TurnLog):Reader{
 if(deps.reader)return deps.reader
 if(override)return override
 // come v1: Haiku giù / scheda non valida → avviso a Manuel (in background); il motore risponde «Non ho capito…» senza azioni
 const meter=log.meter as GroqOptions['meter']
 return new RulesThenHaikuReader(new HaikuReader({key:process.env.ANTHROPIC_API_KEY??'',meter,fetch:budgetedFetch((u,i)=>globalThis.fetch(u,i),meter),
  onError:reason=>log.fail({kind:'job_failed',tenant:ctx.tenant,phone:ctx.phone,detail:'haiku v2: '+reason})}))}

/** Catalogo come lo vede v1 (stessa funzione locale di routes/twilio-menu.ts). */
export const catalogOf=(w:Workspace)=>({refs:w.menus.flatMap(m=>m.sections.flatMap(s=>s.items.map(i=>({id:i.id,name:i.name,price:i.price,available:i.available,hidden:i.hidden,menu:m.name,section:s.name,sectionId:s.id,hasImage:!!i.imageUrl,featured:i.featured,tags:i.tags} as MenuRef)))),sections:w.menus.flatMap(m=>{const pub=publicNames(m,w.design?.manualOrder===true);return m.sections.map(s=>({id:s.id,name:s.name,menu:m.name,...(pub.get(s.id)?{pub:pub.get(s.id)}:{})} as SectionRef))})})
/** Menu per le regole (stessa forma di `base.menus` di v1: ruleTurn/menusIn la leggono così). */
export const ruleMenusOf=(w:Workspace):RuleMenu[]=>(w.menus as any[]).map((m:any)=>({id:m.id as string,name:m.name as string,sections:(m.sections??[]).length as number,active:m.active!==false,pricing:(m.pricing==='fisso'?'fisso':'carta') as 'carta'|'fisso',formulas:(m.formulas??[]).map((f:any)=>({id:f.id as string,name:f.name as string,price:Number(f.price),...(f.note?{note:f.note as string}:{}),...(Array.isArray(f.sectionIds)&&f.sectionIds.length?{sectionIds:[...f.sectionIds] as string[]}:{})})),included:(m.included??null) as string|null,secs:(m.sections??[]).map((x:any)=>({id:x.id as string,name:x.name as string,active:x.active!==false,parent:(x.parentSectionId??null) as string|null,items:(x.items??[]).length as number}))}))

const plainT=(s:string)=>s.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim()
/** parole che non sono cibo ai lati di una «e» (articoli, verbi di comando, parole di Menu/tempo) */
const NOT_FOOD=new Set('il lo la i gli le un uno una l di del della dei degli delle al alla ai agli alle nel nella nei negli nelle con per da in su poi anche pure ok si no grazie ciao menu pranzo cena giorno sera stasera oggi domani carta pdf togli toglie leva levami metti mettimi inserisci aggiungi elimina svuota cancella sostituisci cambia manda mandami invia inviami stampa fammi annulla primi secondi contorni dolci antipasti piatti piatto tutto tutti tutte'.split(' '))
/** Lessico solo se serve (come v1, ma più stretto): una «e» FRA due parole di cibo, oppure una risposta/correzione a un dubbio. */
export function wantsLexicon(text:string,state:State):boolean{
 if(state.kind==='propose'&&state.doubts.length>0)return true
 const p=plainT(text)
 if(/\b(?:separat\w*|divid\w*|unisc\w*|insieme|piatto solo|un solo piatto|unico)\b/.test(p))return true
 const w=p.split(' ');for(let k=1;k<w.length-1;k++)if((w[k]==='e'||w[k]==='ed')&&w[k-1]!.length>=3&&w[k+1]!.length>=3&&!NOT_FOOD.has(w[k-1]!)&&!NOT_FOOD.has(w[k+1]!))return true
 return false}
/** `loadLexicon`/`saveSplitRules` nella transazione del turno: sotto-transazione (savepoint) se c'è; poi `statement_timeout` torna
 * quello di prima (il loro `SET LOCAL` varrebbe fino alla fine della transazione del webhook). */
const inTx=(tx:Tx)=>({execute:(q:any)=>tx.execute(q),transaction:<T>(f:(t:Tx)=>Promise<T>):Promise<T>=>typeof (tx as any).transaction==='function'?(tx as any).transaction(f):f(tx)})
async function withTx<T>(tx:Tx,f:(d:any)=>Promise<T>):Promise<T>{try{return await f(inTx(tx))}finally{await tx.execute(sql`SET LOCAL statement_timeout TO DEFAULT`).catch(()=>{})}}

/** l'unico prezzo scritto da queste azioni (prezzo di un piatto, piatto nuovo col prezzo, opzione del Menu fisso); più prezzi o nessuno → undefined */
export function lastPriceOf(actions:MenuAction[],refs:MenuRef[],sections:SectionRef[],w:Workspace,now:number):LastPrice|undefined{
 const ps=actions.filter(a=>a.kind==='price'||(a.kind==='create'&&a.price>0)||(a.kind==='set_formula'&&!(a as any).isNew));if(ps.length!==1)return undefined
 const a=ps[0] as any,menuOf=(secId:string|null|undefined)=>{const sec=sections.find(x=>x.id===secId);return sec?w.menus.find(m=>m.name===sec.menu)?.id:undefined}
 if(a.kind==='set_formula')return{at:now,menuId:a.menuId,formula:a.name}
 const name:string|undefined=a.kind==='price'?refs.find(x=>x.id===a.id)?.name:a.name,menuId=a.kind==='price'?menuOf(refs.find(x=>x.id===a.id)?.sectionId):menuOf(a.sectionId)
 return name&&menuId?{at:now,menuId,dish:name}:undefined}
// ---- pila «annulla» di v1 (stesse chiavi `undo:<telefono>`, stesso formato, stessa profondità 3) ----
const undoKey=(phone:string)=>'undo:'+phone
const UNDO_DEPTH=3,UNDO_MAX_BYTES=1_500_000
async function readUndo(tx:Tx,phone:string):Promise<UndoRecord|null>{let rows:any[];try{rows=await tx.execute(sql`SELECT response FROM tako_whatsapp_messages WHERE sid=${undoKey(phone)}`) as any[]??[]}catch{return null}try{const v=JSON.parse(String(rows[0]?.response??'null'));return v&&v.kind==='undo'&&Array.isArray(v.items)?v:null}catch{return null}}
async function writeUndo(tx:Tx,phone:string,value:UndoRecord|null){const text=JSON.stringify(value);await tx.execute(sql`UPDATE tako_whatsapp_messages SET response=${text} WHERE sid=${undoKey(phone)}`);await tx.execute(sql`INSERT INTO tako_whatsapp_messages(sid,response) VALUES(${undoKey(phone)},${text}) ON CONFLICT DO NOTHING`)}
/** come v1; `prev` = record già letto in questo turno (niente seconda lettura) */
async function pushUndo(tx:Tx,phone:string,value:UndoRecord|null,prev:UndoRecord|null){if(!value)return // 06/11 (rev. 8 A3): una scrittura senza differenze non svuota la pila «annulla»
 let v:UndoRecord=value;if(prev&&Date.now()-Number(prev.at)<=undoWindowMs){const chain:UndoRecord[]=[];let c:UndoRecord|undefined=prev;while(c&&chain.length<UNDO_DEPTH-1){const {prev:_p,...rest}=c as any;chain.push(rest);c=(c as any).prev}
  const nest=(i:number):any=>i<chain.length?{...chain[i],prev:nest(i+1)}:undefined;const withPrev={...value,prev:nest(0)};if(JSON.stringify(withPrev).length<=UNDO_MAX_BYTES)v=withPrev as UndoRecord}
 return writeUndo(tx,phone,v)}
async function popUndo(tx:Tx,phone:string,rec:UndoRecord){const prev=(rec as any).prev as UndoRecord|undefined;if(prev)(prev as any).popped=true;await writeUndo(tx,phone,prev??null);return prev??null}

// ---- stato v2 in tako_whatsapp_proposals ----
/** `anyEngine` (06/11, rev. 8 A4): la foto dei locali v3 passa da qui e deve vedere anche la riga `kind:'v3'` (piano o coda), mai cancellarla */
async function readSaved(tx:Tx,ctx:V2Ctx,anyEngine=false):Promise<Saved|null>{
 const row=(await tx.execute(sql`SELECT command,revision FROM tako_whatsapp_proposals WHERE phone=${ctx.phone} AND actor_id=${ctx.actor} AND restaurant_id=${ctx.tenant} AND expires_at>now() FOR UPDATE`) as any[])[0]
 const c=row?.command as any;return c&&(c.kind==='v2'||(anyEngine&&c.kind==='v3'))&&c.saved&&typeof c.saved.at==='number'&&c.saved.state&&typeof c.saved.state.kind==='string'?c.saved as Saved:null}
const fresh=(at:number|undefined,ms:number,now:number)=>typeof at==='number'&&now-at<=ms
/** La riga vive 60 minuti (le scadenze vere — proposta 30, domande 10 — le applica `expireState`): così una proposta scaduta da poco
 * si può ancora DIRE al titolare (`Snapshot.expiredProposal`). */
async function writeSaved(tx:Tx,ctx:V2Ctx,revision:number,saved:Saved){
 const now=Date.now(),keep=saved.state.kind!=='idle'||fresh(saved.lastWriteAt,undoWindowMs,now)||fresh(saved.ctxAt,CTX_MS,now)||fresh(saved.recent?.at,RECENT_MS,now)||fresh(saved.photo?.at,PHOTO_MS,now)
 if(!keep){await tx.execute(sql`DELETE FROM tako_whatsapp_proposals WHERE phone=${ctx.phone}`);return}
 const command=JSON.stringify({kind:'v2',saved})
 await tx.execute(sql`INSERT INTO tako_whatsapp_proposals(phone,restaurant_id,actor_id,revision,command,expires_at) VALUES(${ctx.phone},${ctx.tenant},${ctx.actor},${revision},${command}::jsonb,now()+interval '60 minutes') ON CONFLICT(phone) DO UPDATE SET restaurant_id=EXCLUDED.restaurant_id,actor_id=EXCLUDED.actor_id,revision=EXCLUDED.revision,command=EXCLUDED.command,expires_at=EXCLUDED.expires_at`)}

/** Lettore con «Ci sto lavorando…» a 5 s (il lettore deterministico risponde subito: il messaggio non parte mai) e tetto complessivo
 * `v2Limits.budgetMs`: scaduto → scheda `other` a fiducia 0 (il motore risponde «Non ho capito…», nessuna azione). */
async function readWithAck(reader:Reader,text:string,snap:Snapshot,state:State,working?:()=>void):Promise<Intent>{
 let timer:ReturnType<typeof setTimeout>|undefined,cap:ReturnType<typeof setTimeout>|undefined
 if(working)timer=setTimeout(()=>{try{working()}catch{/* l'avviso non deve mai rompere il turno */}},WORKING_MS)
 const late=new Promise<Intent>(r=>{cap=setTimeout(()=>r({kind:'other',text,confidence:0,source:'haiku'}),v2Limits.budgetMs)})
 try{return await Promise.race([reader.read(text,snap,state),late])}finally{if(timer)clearTimeout(timer);if(cap)clearTimeout(cap)}}

/** PDF non disponibile: si sostituisce solo il paragrafo del PDF (il resto, es. la proposta aperta ripetuta, resta). */
export function pdfFailedIn(reply:string):string{
 const parts=reply.split(/\n{2,}/),i=parts.findIndex(p=>/\bPDF\b/.test(p))
 if(i<0)return [copy.pdfFailed,reply.trim()].filter(Boolean).join('\n\n')
 return [...parts.slice(0,i),copy.pdfFailed,...parts.slice(i+1).filter(p=>!/\bPDF\b/.test(p))].map(p=>p.trim()).filter(Boolean).join('\n\n')}
const errText=(e:unknown)=>e instanceof Error?e.message:String(e)

/** Un turno del titolare col motore v2. Restituisce il testo della risposta (eventuale PDF dopo `nextMessage` con `withMedia`).
 * Errori prima di scrivere → risposta fissa V2_FAILED + reportFailure (menu e stato intatti). Errori durante la scrittura → rilanciati:
 * la transazione del webhook si annulla per intero e il webhook risponde come v1 (copy.failed / prova scaduta).
 * Letture per messaggio: workspace 1, stato 1, «annulla» 1, cronologia 1, settings 0 (dall'aggancio) o 1, lessico solo se serve. */
export async function v2Turn(ctx:V2Ctx,text0:string,deps:V2Deps):Promise<string>{
 const {tx}=deps,text=text0.trim(),now=Date.now(),log=turnLog()
 let row:Awaited<ReturnType<typeof readBotWorkspace>>,w:Workspace,refs:MenuRef[],sections:SectionRef[],saved:Saved|null,state:State,snap:Snapshot,res!:StepResult,undoRec!:UndoRecord|null,settings:any=deps.settings
 // 04/11: risposta «giorno»/«cena» a «Per quale Menu è il foglio?» (lettura della foto in sospeso): si scrive il foglio, il motore non entra
 let photoJob:{menuId:string,photo:PendingPhoto}|null=null,restoreJob=false
 try{
  row=await readBotWorkspace(ctx.tenant,tx);if(!row)throw new Error('Workspace missing')
  if(!row.published)return copy.notPublished
  if(row.revision!==row.published_revision)return copy.dashboardPending
  w=workspaceSchema.parse(row.draft);({refs,sections}=catalogOf(w))
  if(settings===undefined){try{settings=(await tx.execute(sql`SELECT settings FROM restaurants WHERE id=${ctx.tenant}`) as any[])[0]?.settings??null}catch{settings=null}}
  saved=await readSaved(tx,ctx);state=saved?expireState(saved,now):{kind:'idle'}
  // 06/11 (Manuel): col titolo nuovo sul foglio anche «nuovo» / il nome del titolo = crea il Menu (dialogo del motore, i piatti del foglio al «sì»)
  let forced:Intent|null=null
  if(saved?.photo){const f=photoFollowUp(text,saved.photo,w,state,now);if(f?.kind==='sheet')photoJob={menuId:f.menuId,photo:saved.photo};else if(f?.kind==='new'){forced=f.intent;saved={...saved,photo:f.photo}}else if(f?.kind==='expired')return PHOTO_NEW_EXPIRED;else if(f?.kind==='name')return PHOTO_NEW_NAME}
  // 04/11: «ripristina il menu di prima» (dopo una foto o un menu intero): copia di sicurezza, come v1, senza passare dal motore
  if(!photoJob&&wantsRestore(text))restoreJob=true
  if(!photoJob&&!restoreJob){
  // proposta scaduta (oltre 30 minuti) prima di questo messaggio: il motore lo dice (SPEC §7.28)
  const expiredProposal=!!saved&&saved.state.kind==='propose'&&now-saved.at>STATE_TTL_MS
  let history:Snapshot['history']=[];try{history=(await sqlBrainStore(tx).readHistory(ctx.tenant,ctx.phone,now)).filter(h=>now-h.at<=HISTORY_MS).map(h=>({role:h.role==='bot'?'bot' as const:'owner' as const,text:h.text,at:h.at}))}catch{/* senza cronologia: solo il Menu detto */}
  let lexicon:Lexicon|null=null;if(wantsLexicon(text,state)){try{lexicon=await withTx(tx,d=>loadLexicon(d,ctx.tenant,refs.map(r=>r.name)))}catch{/* solo i nomi attuali */}}
  // finestra «annulla»: vale il record `undo:` di v1 (lo stesso che «annulla» ripristina), altrimenti l'ultima scrittura salvata da v2
  undoRec=await readUndo(tx,ctx.phone);const undoAt=undoRec&&now-Number(undoRec.at)<=undoWindowMs?Number(undoRec.at):undefined,lastWriteAt=undoAt??saved?.lastWriteAt
  // Menu di contesto (SPEC §7.18) e piatti appena tolti/creati: dal Saved, solo se più recenti di 10 minuti
  const ctxMenuId=saved?.ctxMenuId&&fresh(saved.ctxAt,CTX_MS,now)?saved.ctxMenuId:undefined,recent=saved?.recent&&fresh(saved.recent.at,RECENT_MS,now)?saved.recent:undefined
  snap={menus:ruleMenusOf(w),sections,items:refs,history,now,lexicon,...((w as any).design?.manualOrder?{manualOrder:true as const}:{}),...((w as any).design?.groupLabels?{groupLabels:(w as any).design.groupLabels as Record<string,string>}:{}),...(deps.voice?{voice:true as const}:{}),...(lastWriteAt!==undefined?{lastWriteAt}:{}),...(ctxMenuId?{ctxMenuId}:{}),...(recent?{recent}:{}),...(expiredProposal?{expiredProposal}:{}),...(saved?.lastPrice&&fresh(saved.lastPrice.at,RECENT_MS,now)?{lastPrice:saved.lastPrice}:{})}
  // Al lettore va SOLO il messaggio nuovo: `ask_menu.text`/`ask_dish.text` sono schede parcheggiate (JSON) che rilegge il motore, mai il lettore.
  const intent0=forced??await readWithAck(readerFor(ctx,deps,log),text||'[messaggio vuoto]',snap,state,deps.working)
  // 04/11: una scheda di Haiku sotto 0,8 vale «altro» (come fa il motore), ma col TESTO del messaggio: così le risposte alle domande
  // («completo» a «quale opzione?») si abbinano per nome invece di finire in «Non ho capito»
  // (solo con una DOMANDA aperta del bot: con una proposta o a riposo il comportamento resta quello di prima)
  const ASKING=state.kind==='ask_menu'||state.kind==='ask_dish'||state.kind==='ask_pdf'||state.kind==='ask_section'||state.kind==='ask_price'||state.kind==='ask_formula_price'||state.kind==='ask_create'
  // revisione 3 04/11: «anche la tagliata» con una proposta aperta letto da Haiku (o da un altro lettore) = aggiunta alla proposta, come con le regole
  const intent:Intent=ASKING&&intent0.source==='haiku'&&!(intent0.confidence>=0.8)&&(intent0.kind!=='other'||!(intent0 as any).text)?{kind:'other',text:text||'[messaggio vuoto]',confidence:0,source:'haiku'}:withProposalAdd(intent0,text,state)
  await flushLog(tx,log) // consumi/errori della lettura, sulla stessa connessione e prima del commit
  res=step(state,intent,snap)
  if(saved?.photo)res={...res,reply:photoConfirmNote(res.reply,res.state,saved.photo,now)}
  // 06/11 (Manuel): «Non ho capito» dice cosa non ha capito e cosa sa fare con ciò che il messaggio nomina
  if((state.kind==='idle'||state.kind==='names_ctx')&&/^\*Non ho capito\*\n\nScrivimi per esempio:/.test(res.reply))res={...res,reply:res.reply.replace(/^\*Non ho capito\*\n\nScrivimi per esempio:\n(?:• [^\n]*\n?)+/,notUnderstoodAbout(text,snap)+'\n').replace(/\n+$/,'')}
  }
 }catch(error){
  log.fail({kind:'webhook_error',tenant:ctx.tenant,phone:ctx.phone,detail:'v2: '+errText(error)});await flushLog(tx,log)
  return V2_FAILED}

 // ---- da qui si scrive: un errore annulla tutta la transazione del webhook ----
 if(photoJob){let wrote=false;const r=await applyPhotoSheet(ctx,{tx},row,w,photoJob.menuId,photoJob.photo.sections,photoJob.photo.doubts,pendingMode(photoJob.photo),()=>{wrote=true},photoJob.photo.menuPrices??[])
  const fromPhotoConfirm=state.kind==='ask_confirm'&&state.intent.kind==='create_menu'&&!!photoJob.photo.title // la conferma era quella della foto stessa: «cena» la sostituisce, niente «lascio stare»
  return wrote&&(state.kind==='propose'||(state.kind==='ask_confirm'&&!fromPhotoConfirm))?PHOTO_PROPOSAL_DROPPED+'\n\n'+r:r}
 // revisione 3 04/11: come la foto, il ripristino che SCRIVE fa decadere la proposta/conferma aperta e lo dice; se non scrive (niente da
 // ripristinare / già ripristinato) lo stato salvato non si tocca e la proposta resta viva
 if(restoreJob){let wrote=false;const r=await restoreBeforeSheet(ctx,tx,row,w,()=>{wrote=true})
  return wrote&&(state.kind==='propose'||state.kind==='ask_confirm')?PHOTO_PROPOSAL_DROPPED+'\n\n'+r:r}
 let reply=res.reply,revision=row.revision,lastWriteAt=saved?.lastWriteAt,photoUsed=false
 if(res.undo){const rec=undoRec
  // il testo di «annulla» lo compone il route (come v1); `res.reply` (es. la proposta aperta ripetuta) resta in coda
  const tail=(head:string)=>[head,res.reply.trim()].filter(Boolean).join('\n\n')
  if(!rec||now-Number(rec.at)>undoWindowMs){if(rec)await writeUndo(tx,ctx.phone,null);reply=tail(copy.undoExpired);lastWriteAt=undefined}
  else{const ws=structuredClone(w) as any,r=applyUndo(ws,rec)
   if(!r.ok)reply=tail(fill(copy.undoConflict,{piatti:r.changed.slice(0,4).map(n=>'*'+safe(n)+'*').join(', ')}))
   else{const next=workspaceSchema.parse(ws),saved2=await applyBotChange(ctx.tenant,ctx.actor,UNDO_LABELS,{expectedPublishedRevision:row.revision,next},tx as unknown as DB)
    const prev=await popUndo(tx,ctx.phone,rec);undoRec=prev;revision=saved2.publishedRevision;lastWriteAt=prev&&now-Number(prev.at)<=undoWindowMs?Number(prev.at):undefined
    const vals=undoValues(w,next),lines=(vals.length?vals:[...r.restored.map(n=>fill(copy.undoRestored,{piatto:safe(n)})),...r.removed.map(n=>fill(copy.undoRemoved,{piatto:safe(n)}))]).join('\n') // rev. v251: valori concreti anche sul v2
    reply=tail(fill(copy.undoDone,{righe:lines}).trim())}}}
 if(res.actions.length){
  const ws=structuredClone(w) as any,beforeW=structuredClone(w)
  applyActions(ws,res.actions,{uploads:new Map(),timezone:String(settings?.timezone??'Europe/Rome')})
  // 06/11 (Manuel): Menu creato dal titolo del foglio → i piatti letti entrano nella STESSA scrittura
  const fromSheet=saved?.photo?photoIntoCreated(ws,res.actions,saved.photo,ctx.tenant,now):null;if(fromSheet){photoUsed=true;reply=reply.replace(/\n\nOra scrivimi i piatti[\s\S]*$/,'')+'\n\n'+fromSheet}
  const next=workspaceSchema.parse(ws)
  const inh=inheritPhotos(beforeW,next),saved2=await applyBotChange(ctx.tenant,ctx.actor,WRITE_LABELS,{expectedPublishedRevision:revision,next},tx as unknown as DB)
  const rec=undoRecordFor(beforeW,next);await pushUndo(tx,ctx.phone,rec,undoRec);await trackChange(tx,ctx.phone,rec)
  // come v1: i piatti eliminati restano 30 minuti tra i «ripristinabili» (nome, prezzo, sottomenu di prima)
  {const items=new Map(beforeW.menus.flatMap((m:any)=>m.sections.flatMap((sec:any)=>sec.items.map((i:any)=>[i.id,structuredClone(i)] as const))))
   const dels=res.actions.filter(a=>a.kind==='delete'&&items.has((a as any).id)).map(a=>({id:(a as any).id as string,before:items.get((a as any).id),sectionId:refs.find(r=>r.id===(a as any).id)?.sectionId??undefined}))
   if(dels.length)await trackChange(tx,ctx.phone,{at:now,items:dels} as any)}
  // verifica sul documento che applyBotChange ha scritto e pubblicato in questa stessa transazione (niente seconda lettura)
  const {failed}=verifyApplied(res.actions,catalogOf(saved2.data).refs)
  revision=saved2.publishedRevision;if(rec)lastWriteAt=now // 06/11 (rev. 8 A3): niente differenze = niente nuova finestra «annulla»
  if(failed.length){log.fail({kind:'webhook_error',tenant:ctx.tenant,phone:ctx.phone,detail:'v2: azioni non verificate '+failed.map(a=>a.kind).join(',')})
   reply=[reply,'Questa parte non è stata salvata:\n'+failed.map(a=>'• '+describeAction(a,refs,sections)).join('\n')].filter(Boolean).join('\n\n')}
  const note=inheritedNote(inh);if(note&&!reply.includes(note))reply=[reply,note].filter(Boolean).join('\n\n')
  // 08/11: piatti creati e nomi cambiati dal bot nella coda traduzioni (prima solo foto e menu intero): finché manca la traduzione si vede l'italiano
  void enqueueNewTextTranslations(ctx.tenant,res.actions.flatMap(a=>{const x=a as any;return (a.kind==='create'||a.kind==='rename'||a.kind==='rename_section'||a.kind==='rename_menu'||a.kind==='create_section'||a.kind==='create_menu')&&typeof x.name==='string'&&x.name.trim()?[x.name as string]:[]})).catch(()=>{})}
 if(res.learn.length){try{await withTx(tx,d=>saveSplitRules(d,ctx.tenant,res.learn,res.learnOrigin??'clarify'))}catch{/* la risposta vale comunque per questa conversazione */}}
 if(res.pdf?.menuIds.length){const chosen=res.pdf.menuIds.map(id=>w.menus.find(m=>m.id===id)).filter((m):m is Workspace['menus'][number]=>!!m)
  if(chosen.length){
   if(!await chatPdfAvailable(ctx.tenant,tx))reply=pdfFailedIn(reply)
   else{let url='';try{url=menuPdfUrl(signMenuPdfToken({tenant:ctx.tenant,menuIds:chosen.map(m=>m.id)},menuPdfSecret()),chosen.map(m=>m.name).join(' + '))}catch(error){log.fail({kind:'webhook_error',tenant:ctx.tenant,phone:ctx.phone,detail:'pdf link: '+errText(error)})}
    if(!url)reply=pdfFailedIn(reply)
    else{const head=/PDF/.test(reply)?reply.trim():[fill(copy.pdfSent,{menu:chosen.map(m=>'*'+safe(m.name)+'*').join(' e ')}),reply.trim()].filter(Boolean).join('\n\n')
     reply=head+nextMessage+withMedia('',url)}}}}
 // Menu di contesto e piatti recenti: quelli del motore adesso, altrimenti quelli salvati prima (con la loro ora: valgono 10 minuti da allora)
 const ctxNew=res.ctxMenuId?{ctxMenuId:res.ctxMenuId,ctxAt:now}:saved?.ctxMenuId&&fresh(saved.ctxAt,CTX_MS,now)?{ctxMenuId:saved.ctxMenuId,ctxAt:saved.ctxAt}:{}
 const recentNew:Recent|undefined=res.recent?{...res.recent,at:now}:saved?.recent&&fresh(saved.recent.at,RECENT_MS,now)?saved.recent:undefined
 // 04/11: un solo prezzo scritto in QUESTO turno (piatto o opzione) → «no, 14» / «anzi 14» al messaggio SUBITO dopo lo corregge; qualunque
 // altro turno in mezzo (PDF, «ciao», un'altra proposta…) lo dimentica (revisione: non si porta avanti)
 const priceNew=res.undo?undefined:lastPriceOf(res.actions,refs,sections,w,now)
 const photoKeep=photoCarry(saved,res.state,now,photoUsed) // 06/11: il foglio col titolo nuovo resta finché il motore chiede com'è fatto il Menu / la conferma
 await writeSaved(tx,ctx,revision,{state:res.state,at:now,...(lastWriteAt!==undefined?{lastWriteAt}:{}),...ctxNew,...(recentNew?{recent:recentNew}:{}),...(priceNew?{lastPrice:priceNew}:{}),...(photoKeep?{photo:photoKeep}:{})})
 // cronologia: con `botBrain` acceso la scrive già il webhook (rememberTurn); senza, v2 la scrive qui (le serve per «il Menu di cui si parla»)
 if(!botBrainEnabled(settings)&&text&&reply.trim()){try{await sqlBrainStore(tx).appendHistory(ctx.tenant,ctx.phone,[{role:'owner',text,at:now-1},{role:'bot',text:withoutMedia(reply),at:now}],now)}catch{/* la cronologia non deve mai rompere la risposta */}}
 await flushLog(tx,log) // eventuali errori della scrittura/PDF, prima del commit
 return reply}

// ---------- 04/11 (decisione Manuel): foto del foglio col menu → Opus 5.5 legge, il Menu viene svuotato e riscritto SUBITO ----------
// Entra prima del motore (come PDF e vocali): il motore testuale non cambia. Scrive come il «menu intero» di v1 (replaceMenuContent,
// copia di sicurezza «ripristina il menu di prima», pila «annulla» di v1/v2, Menu di contesto per i messaggi dopo).
// Risposta immediata con l'elenco letto; i dubbi di lettura e i piatti senza prezzo (menu alla carta) vanno in coda alla risposta:
// le correzioni si fanno con le frasi di sempre («tagliere a 12,50»), nessuno stato nuovo, nessuna domanda che blocca.
export type PhotoTurnDeps={tx:Tx,/** chiave Anthropic (vuota = la foto segue il flusso «foto del piatto» di sempre) */key:string,fetch?:(u:string,i:RequestInit)=>Promise<Response>,read?:typeof readMenuPhoto,/** scadenza del job (come v1): prima di scrivere si controlla, altrimenti «non ho cambiato nulla» e menu intatto */isExpired?:()=>boolean,beginWrite?:()=>boolean}
let photoReaderOverride:typeof readMenuPhoto|null=null
/** Lettore delle foto da usare al posto di Opus (test). */
export function setPhotoReader(r:typeof readMenuPhoto|null){photoReaderOverride=r}
const PHOTO_LABELS:[string,string]=['WhatsApp: foto del menu (bozza)','WhatsApp: foto del menu pubblicata']
const MENU_CAPTION=/(?:\bmen[uù](?![\p{L}\d])|\b(?:cambio|cambia|cambiamo|nuovo|nuova|sostituisci|sostituisco|foglio|aggiorna|aggiorno|pranzo|cena|giorno|sera)\b)/iu // 06/11 (rev. 9 M2): «menù» con l'accento (\b non vale dopo «ù»)
/** Didascalia = nome di un piatto del menu e nessuna parola di menu: foto del piatto, flusso di sempre, nessuna lettura. */
export function captionIsDish(caption:string,refs:{name:string}[]){const c=caption.trim();if(!c||MENU_CAPTION.test(c))return false;return refs.some(r=>sameOnboardingDish(r.name,c))}

/** Turno foto col motore v2. `null` = non è un foglio col menu (o lettura non disponibile): il webhook prosegue col flusso «foto del piatto».
 * Un testo = risposta al titolare (menu cambiato o motivo per cui non è cambiato). Errori durante la scrittura → rilanciati (transazione annullata). */
export async function v2PhotoTurn(ctx:V2Ctx,photo:{bytes:Uint8Array,type:string,caption:string},deps:PhotoTurnDeps):Promise<string|null>{
 const {tx}=deps,now=Date.now(),log=turnLog(),caption=photo.caption.trim()
 let writing=false
 try{
  // didascalia che parla di menu («cambio menu giorno»): il titolare vuole proprio questo, quindi gli errori si dicono; senza, una foto
  // che non si riesce a leggere segue il flusso «foto del piatto» di sempre («per quale piatto è?»), mai un rifiuto nuovo
  const menuWords=MENU_CAPTION.test(caption)
  const row=await readBotWorkspace(ctx.tenant,tx);if(!row)throw new Error('Workspace missing')
  if(!row.published)return menuWords?copy.notPublished:null
  if(row.revision!==row.published_revision)return menuWords?copy.dashboardPending:null
  const w=workspaceSchema.parse(row.draft),{refs,sections}=catalogOf(w),menus=ruleMenusOf(w),content=contentMenus(w)
  if(captionIsDish(caption,refs))return null
  const read=deps.read??photoReaderOverride??readMenuPhoto
  if(!deps.key&&read===readMenuPhoto)return null
  const r:PhotoRead=await read(photo.bytes,photo.type,{key:deps.key,menuNames:content.map(m=>m.name),fetch:deps.fetch,meter:e=>log.meter(e)})
  if(r.kind==='error'){log.fail({kind:'photo_failed',tenant:ctx.tenant,phone:ctx.phone,detail:'foto menu: '+r.reason+(r.detail?' '+r.detail:'')});await flushLog(tx,log);return r.reason!=='no_key'&&menuWords?PHOTO_MENU_FAILED:null}
  await flushLog(tx,log)
  if(r.kind==='not_menu')return null
  // 04/11 (decisione Manuel): foto mentre c'era una proposta (o una conferma) in sospeso → si dice che è annullata, non in silenzio
  const saved=await readSaved(tx,ctx,true),before=saved?expireState(saved,now):{kind:'idle'} as State
  // 06/11 (rev. 8 A4): anche il piano del v3 lasciato da una foto che scrive si dice, mai in silenzio
  const dropped=before.kind==='propose'||before.kind==='ask_confirm'?PHOTO_PROPOSAL_DROPPED:(before as any).kind==='ask_plan'?PLAN_LEFT:null
  // revisione 2 04/11: una foto è un turno a sé: il prezzo «appena scritto» (per «no, 14») si dimentica anche se il foglio poi non si scrive
  if(saved?.lastPrice){const {lastPrice:_lp,...rest}=saved;await writeSaved(tx,ctx,row.revision,rest)}
  // Menu di destinazione: didascalia → titolo del foglio → unico Menu di contenuto del locale
  // 06/11 (rev. 9 B2): «Cena di Natale», «Pranzo di Pasqua»: la parola dell'evento dice che NON è il Menu Cena/Giorno di sempre (a meno che il Menu la contenga)
  const EVENT=/\b(?:natal\w*|capodann\w*|cenon\w*|pasqu\w*|fest\w*|event\w*|san valentino|ferragosto|halloween|matrimon\w*|compleann\w*|degustazion\w*|special\w*|epifan\w*|befana|carneval\w*|battesim\w*|comunion\w*|cresim\w*|laure\w*|vigilia)/i
  const notEvent=(t:string,ms:typeof menus)=>EVENT.test(t)?ms.filter(m=>EVENT.test(m.name)):ms
  const byCaption=caption?notEvent(caption,menusIn(caption,menus)):[],byTitle=r.title?notEvent(r.title,menusIn(r.title,menus)):[]
  const pick=byCaption.length===1?byCaption[0]!:byTitle.length===1?byTitle[0]!:!byCaption.length&&!byTitle.length&&content.length===1?content[0]!:null
  const names=content.map(m=>m.name)
  // intero = titolo sul foglio (in cima, «Menu Giorno»); parziale = foglio senza titolo (anche con «menu giorno» in didascalia: si riscrivono
  // solo i sottomenu scritti, mai cancellati gli altri), oppure «solo…» / un sottomenu in didascalia; «aggiungi…» = aggiunta
  const partialCaption=PARTIAL_CAPTION.test(caption)||COURSE_CAPTION.test(caption),add=ADD_CAPTION.test(caption)
  const mode:PhotoMode=add?'add':partialCaption||!r.title?'partial':'whole'
  if(!pick){
   // il foglio non si scrive: la proposta (se c'è) resta viva, nessuna frase (revisione 04/11)
   // la lettura resta in sospeso 10 minuti e la risposta «giorno»/«cena» basta: foglio senza titolo né Menu in didascalia, e (revisione 3
   // 04/11, Manuel) anche titolo che non è un Menu del locale o Menu ambiguo (col titolo la risposta riscrive il Menu intero, come la foto)
   // 06/11 (Manuel): titolo che non è un Menu del locale (o «menu di natale» in didascalia senza titolo) → si offre di crearlo nuovo
   const nt=photoNewTitle(r.title,caption,{byTitle:byTitle.length,byCaption:byCaption.length,partial:partialCaption||add})
   const pend:PendingPhoto={at:now,sections:r.sections.map(s=>({name:s.name,dishes:s.dishes.map(d=>({name:d.name,price:d.price}))})),doubts:r.doubts,mode:nt?'whole':mode,...(r.menuPrices?.length?{menuPrices:r.menuPrices}:{}),...(nt?{title:nt.name,...(nt.price!==null?{titlePrice:nt.price}:{})}:{})}
   // la domanda non scrive: lo stato di prima (anche una proposta) resta com'era; se poi la risposta scrive il foglio, la proposta decade e lo si dice
   const keepCtx=saved?{state:saved.state,...(saved.lastWriteAt!==undefined?{lastWriteAt:saved.lastWriteAt}:{}),...(saved.ctxMenuId?{ctxMenuId:saved.ctxMenuId,ctxAt:saved.ctxAt}:{}),...(saved.recent?{recent:saved.recent}:{}),...((saved as any).pending?{pending:(saved as any).pending}:{})}:{state:{kind:'idle'} as State} // 06/11: la coda del v3 resta (l'ultimo prezzo no: la foto è un turno a sé)
   const words=names.map(photoMenuWord)
   // 06/11 (Manuel): titolo nuovo → UNA conferma sola: il riepilogo del Menu (struttura dal foglio, o come il Menu fisso del locale) con i piatti letti; «sì» crea,
   // «giorno»/«cena» scrive il foglio su quel Menu, «1»/«3» cambia struttura
   if(nt&&before.kind!=='propose'&&before.kind!=='ask_confirm'&&(before as any).kind!=='ask_plan'){const fixedMenus=content.filter((m:any)=>m.pricing==='fisso');let it=sheetIntent(pend);const deducible=!!(it.formulas?.length||it.price!==null||it.carta) // con una proposta aperta resta la domanda «nuovo»: la proposta sopravvive
    if(!deducible&&fixedMenus.length)it={...it,like:{id:(fixedMenus[0] as any).id}}
    const snapP:Snapshot={menus,sections,items:refs,history:[],now,lexicon:null,...((w as any).design?.manualOrder?{manualOrder:true as const}:{})}
    const r2=step({kind:'idle'},it,snapP)
    if(r2.state.kind==='ask_confirm'&&!r2.actions.length){let reply=photoConfirmNote(r2.reply,r2.state,pend,now)
     reply=reply.replace('\n\nVa bene?','\n\n'+(deducible?'':'Lo faccio come il '+menuLabel((fixedMenus[0] as any).name)+': se lo vuoi diverso rispondi *1* (un prezzo unico) o *3* (alla carta).\n\n')+'Se invece il foglio è per un Menu che c’è già, rispondi '+orList(words.map(x=>'«'+x+'»'))+'.\n\nVa bene?')
     await writeSaved(tx,ctx,row.revision,{...keepCtx,state:r2.state,at:now,photo:pend})
     return join2(dropped,photoNewHead(nt.name)+'\n\n'+reply)}}
   await writeSaved(tx,ctx,row.revision,{...keepCtx,at:saved?saved.at:now,photo:pend})
   if(nt)return photoMenuNew(nt.name,words,r.sections.reduce((a,s)=>a+s.dishes.length,0))
   return r.title&&!byTitle.length&&!byCaption.length?photoMenuNotFound(r.title,words):r.title||byCaption.length?photoMenuWhich(words):photoAskMenu(words)}
  const reply=await applyPhotoSheet(ctx,deps,row,w,pick.id,r.sections,r.doubts,mode,()=>{writing=true},r.menuPrices??[])
  // la frase solo se il foglio è stato SCRITTO (la scrittura rimette lo stato a riposo); piatti senza prezzo / foglio vuoto: la proposta resta
  return writing?join2(dropped,reply):reply
 }catch(error){
  if(writing||/turn expired/.test(errText(error)))throw error
  log.fail({kind:'webhook_error',tenant:ctx.tenant,phone:ctx.phone,detail:'v2 foto: '+errText(error)});await flushLog(tx,log)
  return PHOTO_MENU_FAILED}}

// «aggiung…» e «anche» non servono qui: un'aggiunta vera la riconosce ADD_CAPTION (che ha la precedenza); «anche» altrove non vuol dire «parziale»
const PARTIAL_CAPTION=/\b(?:solo|soltanto|solamente)\b/i
// revisione 3 04/11: è un'aggiunta solo se la didascalia la CHIEDE («aggiungi…», «metti anche…», «anche questi…», «in aggiunta», «da aggiungere»);
// «menu cena, vale anche per domani» / «ecco anche il menu cena» restano un foglio intero (prima «anche» ovunque = aggiunta)
// «aggiungi…», «metti anche…», «anche questi…», «in aggiunta» valgono in qualunque punto («menu cena, aggiungi questi»); solo «anche» da solo no
const ADD_CAPTION=/\baggiung\w*|\bin\s+aggiunta\b|\b(?:metti|mettici|mettimi|inserisci|inseriscimi|inseriscici)\s+(?:anche|pure)\b|\banche\s+(?:quest[oaie]\b|quest['’]|quell[oaie]\b|quegli\b)/i
const COURSE_CAPTION=/\b(?:antipast\w*|prim[io]|second[io]|contorn\w*|dolc[ei]|dessert|pizz[ae]|insalatone)\b/i
const join2=(a:string|null,b:string)=>a?a+'\n\n'+b:b
/** parola breve per rispondere alla domanda «Per quale Menu è?» («Menu Giorno» → «giorno», «Alla carta» → «alla carta») */
const photoMenuWord=(name:string)=>{const p=plainT(name).replace(/^menu\s+(?:del\s+|di\s+|della\s+)?/,'');return p||plainT(name)}
/** foglio in maiuscolo («PASTA AL SUGO») → «Pasta al sugo»; i nomi scritti normalmente restano come sono */
const sheetCase=(n:string)=>{const t=n.trim();return /\p{Ll}/u.test(t)||!/\p{Lu}/u.test(t)?t:t.charAt(0)+t.slice(1).toLocaleLowerCase('it')}

/** 08/11 (Manuel: «Annullato» diceva solo «com'era prima»): cosa è tornato, coi valori, piatto per piatto */
export function undoValues(before:Workspace,after:Workspace):string[]{
 const map=(w:Workspace)=>new Map(w.menus.flatMap(m=>m.sections.flatMap(sc=>sc.items.map(i=>[i.id,{i,sec:sc.name}] as const))))
 const b=map(before),a=map(after),out:string[]=[],eur=(n:number)=>(Number.isInteger(n)?String(n):n.toFixed(2).replace('.',','))+' €'
 for(const [id,x] of a){const y=b.get(id),n='*'+safe(x.i.name)+'*'
  if(!y){out.push(n+' di nuovo in carta'+(x.i.price>0?' a '+eur(x.i.price):''));continue}
  const parts:string[]=[]
  if(y.i.name!==x.i.name)parts.push('torna a chiamarsi così (era *'+safe(y.i.name)+'*)')
  if(Number(y.i.price)!==Number(x.i.price))parts.push('di nuovo '+eur(Number(x.i.price)))
  if((y.i.available!==false)!==(x.i.available!==false))parts.push(x.i.available===false?'di nuovo finito':'di nuovo disponibile')
  if(y.sec!==x.sec)parts.push('di nuovo '+withArticle(safe(x.sec),'in',true)) // rev. v251: nei/negli/nelle giusto
  if(parts.length)out.push(n+' '+parts.join(', '))}
 for(const [id,y] of b)if(!a.has(id))out.push('*'+safe(y.i.name)+'* tolto (era stato aggiunto)')
 return out.slice(0,12)}
/** Scrive il foglio letto sul Menu `menuId` (intero: svuota e riscrive; parziale: solo i sottomenu scritti; add: aggiunge) e risponde. */
export async function applyPhotoSheet(ctx:V2Ctx,deps:Pick<PhotoTurnDeps,'tx'|'isExpired'|'beginWrite'>,row:{revision:number},w:Workspace,menuId:string,sheet:PendingPhoto['sections'],doubts:string[],mode:PhotoMode,onWrite:()=>void,menuPrices:SheetPrice[]=[]):Promise<string>{
 const {tx}=deps,now=Date.now()
 const target=w.menus.find(m=>m.id===menuId);if(!target)return photoMenuWhich(contentMenus(w).map(m=>photoMenuWord(m.name)))
 const fixed=(target as any).pricing==='fisso'
 // righe come nel «menu intero»: nei menu a prezzo fisso i prezzi del foglio si ignorano (valgono le opzioni del Menu); alla carta un piatto senza prezzo non va online
 const rows:FullMenuRow[]=[],missing:string[]=[]
 for(const s of sheet)for(const d of s.dishes){const name=sheetCase(d.name);if(!fixed&&d.price===null){missing.push(name);continue}rows.push({section:s.name,name,price:fixed?0:d.price!,description:'',evidence:''})}
 if(!rows.length)return missing.length?photoMenuNoPrices(missing.map(n=>safe(n))):PHOTO_MENU_EMPTY
 const beforeW=structuredClone(w),{workspace:changed,summary}=mode==='whole'?replaceMenuContent(w,target.id,rows):replaceSectionsContent(w,target.id,rows,{add:mode==='add'})
 // 04/11 (prova di Manuel): un sottomenu che il foglio non cita e che resta vuoto (es. «Antipasti» creato da una foto precedente) sparisce;
 // restano, anche vuoti, i sottomenu che fanno parte di un'opzione di prezzo (Completo = Primi+Secondi+Contorni) e quelli con sotto-sezioni piene.
 // Solo col foglio intero: col foglio parziale gli altri sottomenu non si toccano.
 if(mode==='whole'){const m=changed.menus.find(x=>x.id===target.id) as any;if(m){const touched=new Set(summary.sections.map(x=>x.name)),inFormula=new Set<string>(((m.formulas??[]) as any[]).flatMap(f=>f.sectionIds??[]))
  const hasChildren=(id:string)=>m.sections.some((c:any)=>c.parentSectionId===id&&c.items.length)
  const dropped=m.sections.filter((x:any)=>!x.items.length&&!touched.has(x.name)&&!inFormula.has(x.id)&&!hasChildren(x.id)).map((x:any)=>x.id)
  if(dropped.length){const gone=new Set(dropped);m.sections=m.sections.filter((x:any)=>!gone.has(x.id)&&!(x.parentSectionId&&gone.has(x.parentSectionId)&&!x.items.length))}}}
 // 04/11 (Manuel): i prezzi del menu scritti sul foglio («Completo 16,90») vanno sulle opzioni, nella stessa scrittura (stesso «annulla»),
 // con le stesse azioni del motore per il prezzo di un'opzione (set_formula)
 const prices=matchSheetPrices(target as any,menuPrices)
 if(prices.set.length)applyActions(changed as any,prices.set.map(x=>({kind:'set_formula',menuId:target.id,menuName:target.name,formulaId:x.formulaId,isNew:false,name:x.name,price:x.price,before:x.before} as MenuAction)),{uploads:new Map(),timezone:'Europe/Rome'})
 const priceLines=[...prices.set.map(x=>formulaSet(x.name,target.name,x.before,x.price)),...photoPricesIgnored(target.name,prices.ignored)]
 const next=workspaceSchema.parse(changed)
 const undoRec=await readUndo(tx,ctx.phone)
 if(deps.isExpired?.()||(deps.beginWrite&&!deps.beginWrite()))throw new Error('WhatsApp turn expired')
 onWrite()
 const saved2=await applyBotChange(ctx.tenant,ctx.actor,PHOTO_LABELS,{expectedPublishedRevision:row.revision,next,replaceMenuIds:[target.id],before:[{label:snapshotLabel+target.id,doc:workspaceSchema.parse(beforeW)}],draftBackupLabel:'Bozza prima di WhatsApp (foto del menu '+target.name+')',notice:'Da WhatsApp è arrivata la foto del menu «'+target.name+'»: le modifiche non pubblicate di quel Menu sono state sostituite. Le trovi in Storico versioni.'},tx as unknown as DB)
 const rec=undoRecordFor(beforeW,next);await pushUndo(tx,ctx.phone,rec,undoRec);await trackChange(tx,ctx.phone,rec)
 await writeSaved(tx,ctx,saved2.publishedRevision,{state:{kind:'idle'},at:now,lastWriteAt:now,ctxMenuId:target.id,ctxAt:now})
 void enqueueNewTextTranslations(ctx.tenant,summary.newTexts).catch(()=>{})
 const blocks=summary.sections.map(s=>({sec:s.name,rows:s.items.map(i=>({name:i.name,price:fixed?null:i.price}))}))
 const base=photoMenuApplied(target.name,blocks,{fixed,doubts,missing})
 const done=summary.sections.map(s=>s.name),untouched=(next.menus.find(m=>m.id===target.id)?.sections??[]).filter(s=>!s.parentSectionId&&!done.includes(s.name)).map(s=>s.name)
 const extra=[...(mode==='whole'?[]:[photoPartialLine(target.name,done,untouched,mode==='add')]),...(priceLines.length?[priceLines.join('\n')]:[])]
 if(!extra.length)return base
 const parts=base.split('\n\n'),tail=parts.pop()!
 return [...parts,...extra,tail].join('\n\n')}

export type SheetPrice={label:string|null,price:number}
export type SheetPriceIgnored={label:string|null,price:number,why:'none'|'unknown'|'twice'|'range'}
/** 04/11 (Manuel): prezzi del menu letti sul foglio → opzioni del Menu di destinazione. Etichetta assente = *Completo* (o l'unica opzione);
 * etichetta = stesso riconoscimento della risposta a «Quale opzione?» (`formulaHits`). Una voce senza opzione, una seconda voce sulla stessa
 * opzione o un prezzo fuori 4–200 € si ignora (e si dice); Menu senza opzioni → tutte ignorate. Prezzo uguale a quello di adesso: niente. */
export function matchSheetPrices(menu:{name:string,formulas?:{id?:string,name:string,price:number}[]|null},prices:SheetPrice[]):{set:{formulaId:string,name:string,price:number,before:number}[],ignored:SheetPriceIgnored[]}{
 const fs=(menu.formulas??[]).filter(f=>f&&f.name),set:{formulaId:string,name:string,price:number,before:number}[]=[],ignored:SheetPriceIgnored[]=[]
 if(!prices.length)return{set,ignored}
 if(!fs.length)return{set,ignored:prices.map(x=>({...x,why:'none' as const}))}
 const used=new Set<number>()
 for(const x of prices){
  let k=-1
  if(x.label===null){const c=fs.findIndex(f=>plainT(f.name)==='completo');k=c>=0?c:fs.length===1?0:-1}
  else{const q=plainT(x.label),hits=q?formulaHits(q,fs.map(f=>f.name)):[];k=hits.length===1?hits[0]!:-1}
  if(k<0){ignored.push({...x,why:'unknown'});continue}
  if(used.has(k)){ignored.push({...x,why:'twice'});continue}
  used.add(k)
  if(!(x.price>=4&&x.price<=200)){ignored.push({...x,why:'range'});continue}
  const f=fs[k]!,before=Number(f.price);if(Math.abs(before-x.price)<0.005)continue
  set.push({formulaId:f.id??f.name,name:f.name,price:x.price,before})}
 return{set,ignored}}

/** 04/11: risposta «giorno»/«cena» alla domanda «Per quale Menu è il foglio?». Solo un messaggio breve che nomina UN Menu di contenuto;
 * qualunque altro messaggio fa decadere la lettura (nessun altro effetto: il turno prosegue normale). */
export function photoAnswerMenu(text:string,w:Workspace):string|null{
 const content=contentMenus(w),p=plainT(text);if(!p||p.split(' ').length>6)return null
 const FILL=/^(?:e|il|lo|la|l|del|della|di|per|quello|quella|menu|si|ok|va|bene|grazie|allora|sono|sul|nel|al)$/ // `p` è già senza accenti e diviso per spazi
 let hits=menusIn(text,content as any[]) as Workspace['menus'];if(!hits.length&&/\bcarta\b/.test(p))hits=content.filter(m=>/\bcarta\b/.test(plainT(m.name))) // «carta» = «Alla carta»
 if(hits.length!==1)return null
 const nameWords=new Set(plainT(hits[0]!.name).split(' '))
 const rest=p.split(' ').filter(x=>!FILL.test(x)&&!nameWords.has(x)&&!/^(?:giorno|pranzo|mezzogiorno|cena|sera|serale|oggi|stasera|carta)$/.test(x))
 return rest.length?null:hits[0]!.id}

/** 04/11: «ripristina / rimetti il menu di prima» nel v2 = la copia di sicurezza salvata prima dell'ultima foto o dell'ultimo «menu intero»
 * (stessa versione `snapshotLabel` e stessi testi di v1), solo per quel Menu; con «annulla» per 10 minuti (pila v1/v2). */
export async function restoreBeforeSheet(ctx:V2Ctx,tx:Tx,row:{revision:number},w:Workspace,onWrite:()=>void):Promise<string>{
 const now=Date.now(),rows=await tx.execute(sql`SELECT revision,label,snapshot FROM menu_workspace_versions WHERE restaurant_id=${ctx.tenant} AND (label LIKE ${snapshotLabel+'%'} OR label LIKE ${restoredLabel+'%'}) ORDER BY revision DESC LIMIT 1`) as any[]
 const last=rows?.[0];if(!last)return fullMenuCopy.restoreNone
 const label=String(last.label);if(label.startsWith(restoredLabel))return fullMenuCopy.restoreDone
 const menuId=label.slice(snapshotLabel.length),parsed=workspaceSchema.safeParse(last.snapshot);if(!parsed.success)return fullMenuCopy.restoreNone
 const restored=restoreMenuFrom(w,parsed.data,menuId);if(!restored)return fullMenuCopy.restoreNone
 const next=workspaceSchema.parse(restored),name=w.menus.find(m=>m.id===menuId)?.name??'Menu'
 const undoRec=await readUndo(tx,ctx.phone)
 onWrite()
 const saved2=await applyBotChange(ctx.tenant,ctx.actor,['WhatsApp: ripristino menu di prima (bozza)',restoredLabel+menuId],{expectedPublishedRevision:row.revision,next,replaceMenuIds:[menuId],draftBackupLabel:'Bozza prima di WhatsApp (ripristino '+name+')',notice:'Da WhatsApp è stato ripristinato il menu di prima «'+name+'»: le modifiche non pubblicate di quel Menu sono state sostituite. Le trovi in Storico versioni.'},tx as unknown as DB)
 const rec=undoRecordFor(w,next);await pushUndo(tx,ctx.phone,rec,undoRec);await trackChange(tx,ctx.phone,rec)
 await writeSaved(tx,ctx,saved2.publishedRevision,{state:{kind:'idle'},at:now,lastWriteAt:now,ctxMenuId:menuId,ctxAt:now})
 return menuRestored(name)}

// ---------- 06/11 (Manuel): titolo nuovo sul foglio → Menu nuovo coi piatti letti ----------
/** Nome (e prezzo) del Menu nuovo dal titolo del foglio o dalla didascalia («menu di natale»): `null` se il titolo è un Menu del locale, manca,
 * non è un nome pulito (cifre che restano, più di 6 parole, solo «menu») o il foglio è dichiarato parziale/aggiunta. Anno e prezzo in coda tolti. */
export function photoNewTitle(title:string|null,caption:string,o:{byTitle:number,byCaption:number,partial:boolean}):{name:string,price:number|null}|null{
 if(o.partial)return null
 let t=title?(o.byTitle?'':title):(!o.byCaption?(caption.match(/\bmen[uù](?![\p{L}\d])[^,.;:!?]*/iu)?.[0]??''):'')
 t=t.replace(/[«»"“”']/g,'').replace(/\s+/g,' ').trim();let price:number|null=null
 for(;;){const m=t.match(/\s*(?:[-–—:,]\s*)?(?:(20\d\d)|(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:€|euro|eur)?)\s*$/i);if(!m||m.index===undefined)break
  if(m[2]){const p=Number(m[2].replace(',','.'));if(p>=4&&p<=200&&price===null)price=p}
  t=t.slice(0,m.index).trim()}
 t=t.replace(/\s*(?:€|euro|eur)\s*$/i,'').replace(/^(?:il|lo|la|l[’'])\s+/i,'').trim()
 if(!t||/\d/.test(t)||t.split(' ').length>6||/^men[uù]$/i.test(t)||!/\p{L}/u.test(t))return null
 // 07/11 (Luisa 06/11, foto «La nostra chef siciliana oggi propone»): una frase con un verbo o «la nostra/oggi/chef» è un titolo di cortesia, non un Menu nuovo → si chiede il Menu
 if(/\b(?:propon\w*|consigli\w*|present\w*|offr\w*|prepar\w*|cucin\w*|serv\w*|benvenut\w*|buon\s+appetito|oggi|stasera|chef|nostr[oaie])\b/i.test(plainT(t))&&!/^menu\s+(?:dello\s+chef|del\s+giorno)$/i.test(plainT(t)))return null
 // «Menù di oggi», «Menu del giorno», «Menù fisso»: titoli generici del Menu di sempre, non un Menu nuovo (si chiede quale, come prima)
 if(/^(?:oggi|stasera|domani|di oggi|del giorno|di giorno|giornaliero|pranzo|di pranzo|cena|di cena|sera|di sera|serale|fisso|a prezzo fisso|turistico|completo|della casa|dello chef|degustazione|settimanale|della settimana)$/i.test(plainT(t).replace(/^menu\s+/,'')))return null
 if(!/\p{Ll}/u.test(t))t=t.toLocaleLowerCase('it') // foglio in maiuscolo
 const name=createMenuName(t);if(!/^Menu\s+\S/.test(name)&&!/^(?:Drinks?|Bevande|Carta|Alla carta)$/i.test(name))return null
 return{name,price}}
const NEW_ANSWER=/^(?:(?:si|ok|va bene|certo|dai|esatto)[,\s]+)?(?:(?:e|è)\s+)?(?:un[oa]?\s+)?(?:menu\s+)?(?:nuov[oa]|creal[oa]|crea(?:ne)?(?:\s+uno)?(?:\s+nuovo)?|nuovo\s+menu|menu\s+nuovo|aggiungil[oa]|un\s+altro)(?:[,\s]+(?:menu|grazie|per favore|pure|dai|nuovo))*$/
const TITLE_FILL=/^(?:il|lo|la|l|del|della|di|per|quello|quella|quel|menu|si|ok|va|bene|grazie|allora|e|un|uno|una|nuovo|nuova|crea|crealo|creala|fai|fallo|falla|al)$/
const titleWords=(s:string)=>plainT(s).split(' ').filter(x=>x&&!TITLE_FILL.test(x)).join(' ')
export type PhotoFollowUp={kind:'sheet',menuId:string}|{kind:'new',intent:Extract<Intent,{kind:'create_menu'}>,/** il foglio col titolo (dato o detto ora): da portare avanti nel dialogo */photo:PendingPhoto}|{kind:'expired'}|{kind:'name'}
/** Risposta al foglio in sospeso: «giorno»/«cena» = si scrive quel Menu (come prima); «nuovo» / il nome del titolo («natale», «crea il menu di natale») =
 * si crea il Menu nuovo (dialogo del motore); «nuovo» a foto scaduta = si dice. Mentre il motore chiede com'è fatto il Menu nuovo (o la conferma)
 * le risposte sono sue: «come il menu giorno» NON riscrive il Menu Giorno col foglio. */
export function photoFollowUp(text:string,photo:PendingPhoto,w:Workspace,state:State,now:number):PhotoFollowUp|null{
 const p=plainT(text);if(!p||p.split(' ').length>16)return null
 const YESW=/^(?:si|sì|ok|okay|va bene|certo|esatto|dai|confermo)$/
 if(!fresh(photo.at,PHOTO_MS,now))return photo.title&&(NEW_ANSWER.test(p)||YESW.test(p)||photoAnswerMenu(text,w))?{kind:'expired'}:null // 07/11 (rev. A11): anche «sì» e «giorno» dicono che la foto è scaduta
 const creating=!!photo.title&&(state.kind==='ask_create'||(state.kind==='ask_confirm'&&state.intent.kind==='create_menu'))
 if(creating&&state.kind==='ask_confirm'){ // conferma unica dalla foto (06/11): «cena» = il foglio va su quel Menu; «1»/«2»/«3» = struttura diversa, nuovo riepilogo
  const base=sheetIntent(photo) as any,fixedMenus=ruleMenusOf(w).filter(m=>m.pricing==='fisso')
  // 07/11 (rev. A4, bloccante): la struttura («3», «alla carta») prima del Menu omonimo; «sì, per la cena» / «va bene, alla carta» NON riscrivono un Menu che c'è già:
  // con un sì davanti la risposta è del motore (conferma del Menu nuovo), mai una sostituzione silenziosa
  const structural=/^(?:1|uno|un prezzo(?: unico| solo)?|prezzo unico|unico|a prezzo fisso|fisso|3|tre|alla carta|a la carta|carta|2|due|come (?:il )?(?:menu )?(?:giorno|fisso|pranzo)|come gli altri|come il menu)$/.test(p)
  const id=structural||/^(?:si|sì|ok|okay|va bene|certo|esatto|dai|confermo)\b/.test(p)?null:photoAnswerMenu(text,w);if(id)return{kind:'sheet',menuId:id}
  if(/^(?:1|uno|un prezzo(?: unico| solo)?|prezzo unico|unico|a prezzo fisso|fisso)$/.test(p))return{kind:'new',photo,intent:{...base,like:null,formulas:undefined,carta:undefined,price:null,fixed:true}}
  if(/^(?:3|tre|alla carta|a la carta|carta)$/.test(p))return{kind:'new',photo,intent:{...base,like:null,formulas:undefined,fixed:undefined,price:null,carta:true}}
  if(/^(?:2|due|come (?:il )?(?:menu )?(?:giorno|fisso|pranzo)|come gli altri|come il menu)$/.test(p)&&fixedMenus.length)return{kind:'new',photo,intent:{...base,like:{id:fixedMenus[0]!.id},formulas:undefined,carta:undefined,fixed:undefined,price:null}}}
 if(!creating){const id=photoAnswerMenu(text,w);if(id)return{kind:'sheet',menuId:id}} // 06/11 (rev. 8 A6): col dialogo di creazione aperto «nuovo» e il nome valgono; «come il menu giorno» è del motore
 // «crea il menu delle feste» col foglio in sospeso (con o senza titolo): il foglio è per QUEL Menu nuovo, col nome detto ora
 const ci=readCreateMenu(text,{menus:ruleMenusOf(w)} as unknown as Snapshot)
 if(ci){const ph={...photo,title:ci.name,...(ci.price!==null?{titlePrice:ci.price}:{})},base=sheetIntent(ph)
  return{kind:'new',photo:ph,intent:{...base,...(ci.sections.length?{sections:ci.sections}:{}),...(ci.like?{like:ci.like,price:ci.price,formulas:undefined,carta:undefined,fixed:undefined}:{}),...(ci.carta?{carta:true,fixed:undefined,formulas:undefined,price:null}:{}),...(ci.fixed&&!ci.like?{fixed:true,carta:undefined}:{})} as Extract<Intent,{kind:'create_menu'}>}}
 if(!photo.title)return NEW_ANSWER.test(p)?{kind:'name'}:null
 if(NEW_ANSWER.test(p)||(!creating&&YESW.test(p)&&(state.kind==='idle'||state.kind==='names_ctx'))||(titleWords(p)&&titleWords(p)===titleWords(photo.title)))return{kind:'new',intent:sheetIntent(photo),photo} // 07/11 (rev. A12): «sì» a «Lo creo nuovo? Rispondi nuovo» = nuovo
 return null}
/** Intento «crea menu» dal foglio: sottomenu letti; prezzi del menu sul foglio («Completo 45») → opzioni a prezzo fisso; prezzo nel titolo → prezzo unico;
 * prezzi sotto ai piatti → alla carta; niente prezzi → il motore chiede com'è fatto (prezzo unico / come il Menu fisso / alla carta). */
function sheetIntent(photo:PendingPhoto):Extract<Intent,{kind:'create_menu'}>{
 const sections=photo.sections.map(s=>s.name.trim()).filter(Boolean).filter((s,i,a)=>a.findIndex(x=>plainT(x)===plainT(s))===i)
 const priced=photo.sections.some(s=>s.dishes.some(d=>d.price!==null)),formulas:{name:string,price:number}[]=[],seen=new Set<string>()
 for(const x of photo.menuPrices??[]){const name=x.label?sheetCase(x.label):'Completo',k=plainT(name);if(!k||seen.has(k)||!(x.price>=4&&x.price<=200))continue;seen.add(k);formulas.push({name,price:x.price})}
 const price=formulas.length?null:photo.titlePrice??null
 return{kind:'create_menu',name:photo.title!,sections,price,like:null,...(formulas.length?{formulas}:{}),...(!formulas.length&&price===null&&priced?{carta:true}:{}),...(!formulas.length&&price!==null?{fixed:true}:{}),confidence:1,source:'rules'}}
const sheetCount=(photo:PendingPhoto)=>photo.sections.reduce((a,s)=>a+s.dishes.length,0)
const sameMenuName=(a:string,b:string)=>plainT(a).replace(/^menu\s+(?:del\s+|di\s+|della\s+)?/,'')===plainT(b).replace(/^menu\s+(?:del\s+|di\s+|della\s+)?/,'')
/** Nella conferma di creazione del Menu col titolo del foglio: «Ci metto subito i N piatti letti dal foglio.» prima di «Va bene?» */
export function photoConfirmNote(reply:string,state:State,photo:PendingPhoto,now:number):string{
 if(!photo.title||!fresh(photo.at,PHOTO_MS,now)||state.kind!=='ask_confirm'||state.intent.kind!=='create_menu'||!sameMenuName(state.intent.name,photo.title))return reply
 const line=photoNewConfirmLine(sheetCount(photo));if(reply.includes(line))return reply
 return reply.includes('\n\nVa bene?')?reply.replace('\n\nVa bene?','\n\n'+line+'\n\nVa bene?'):reply+'\n\n'+line}
/** Foglio da portare al turno dopo: solo col titolo nuovo e solo mentre il motore chiede com'è fatto il Menu o la conferma (ogni altro messaggio lo fa decadere, come prima). */
export function photoCarry(saved:{photo?:PendingPhoto}|null,state:State,now:number,used:boolean):PendingPhoto|undefined{
 const p=saved?.photo;if(!p?.title||used||!fresh(p.at,PHOTO_MS,now))return undefined
 return state.kind==='ask_create'||(state.kind==='ask_confirm'&&state.intent.kind==='create_menu')?p:undefined}
/** Menu appena creato (azione `create_menu` con il nome del titolo) → i piatti del foglio dentro `ws` (stessa scrittura). Torna la coda della risposta, o null. */
export function photoIntoCreated(ws:any,actions:MenuAction[],photo:PendingPhoto,tenant:string,now:number):string|null{
 if(!photo.title||!fresh(photo.at,PHOTO_MS,now))return null
 const a=actions.find(x=>x.kind==='create_menu'&&sameMenuName(String((x as any).name??''),photo.title!)) as any;if(!a)return null
 const menu=ws.menus.find((m:any)=>m.id===a.newMenuId||m.name===a.name);if(!menu)return null
 const fixed=menu.pricing==='fisso',rows:FullMenuRow[]=[],missing:string[]=[]
 for(const s of photo.sections)for(const d of s.dishes){const name=sheetCase(d.name);if(!fixed&&d.price===null){missing.push(name);continue}rows.push({section:s.name,name,price:fixed?0:d.price!,description:'',evidence:''})}
 if(!rows.length)return missing.length?photoIntoNewMenu(menu.name,[],{fixed,doubts:photo.doubts,missing}):null // alla carta senza prezzi: si dice cosa manca
 const {workspace:changed,summary}=replaceMenuContent(workspaceSchema.parse(ws),menu.id,rows)
 ws.menus=changed.menus
 void enqueueNewTextTranslations(tenant,summary.newTexts).catch(()=>{})
 const blocks=summary.sections.map(s=>({sec:s.name,rows:s.items.map(i=>({name:i.name,price:fixed?null:i.price}))}))
 return photoIntoNewMenu(menu.name,blocks,{fixed,doubts:photo.doubts,missing})}
