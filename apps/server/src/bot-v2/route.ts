/** Bot titolare v2 — integrazione (docs/bot-v2/SPEC.md §4-5). Un turno: snapshot del pubblicato + cronologia + stato salvato →
 * `reader.read()` → `step()` → scrittura/PDF/annulla con gli STESSI meccanismi di v1 (routes/twilio-menu.ts):
 *  - scrittura: `applyActions` sul pubblicato + `applyBotChange` (etichette «WhatsApp: aggiornamento/pubblicazione automatica»), nella
 *    transazione del webhook che ha già il lock per telefono; pila «annulla» in `undo:<telefono>` (stesso formato e stessa profondità
 *    di v1, così «annulla» funziona anche tornando a v1) e `brainundo:` (trackChange);
 *  - stato v2 in `tako_whatsapp_proposals.command = {kind:'v2',saved}` (scade in 30 minuti);
 *  - PDF: stesso link firmato di v1 (`signMenuPdfToken`/`menuPdfUrl`, allegato con `withMedia` dopo `nextMessage`).
 * Il route NON compone testi sul menu: le risposte vengono da `step()` (replies.ts); qui solo i testi fissi già di v1 (copy). */
import {sql} from 'drizzle-orm'
import {db,type DB} from '@tako/db'
import {readBotWorkspace,applyBotChange} from '../lib/menu-workspace-bot.js'
import {workspaceSchema,type Workspace} from '../lib/menu-workspace-contract.js'
import {applyActions,describeAction,safe,type MenuAction,type MenuRef,type SectionRef} from '../lib/twilio-menu-ai.js'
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
import {reportFailure,inBackground} from '../lib/twilio-menu-alerts.js'
import {copy,fill} from '../lib/twilio-menu-copy.js'
import type {GroqOptions} from '../lib/twilio-menu-ai.js'
import type {RuleMenu} from '../lib/owner-brain-svuota.js'
import type {Lexicon} from '../lib/dish-split.js'
import {step,expireState} from './engine.js'
import {HaikuReader,RulesThenHaikuReader} from './haiku.js'
import type {Intent,Reader,Saved,Snapshot,State,StepResult} from './types.js'

type Tx=Pick<DB,'execute'>
export type V2Ctx={phone:string,tenant:string,actor:string}
export type V2Deps={
 /** transazione del webhook, con `pg_advisory_xact_lock` del telefono già preso */tx:Tx,
 /** `restaurants.settings` del locale (già letti dall'aggancio del webhook; assenti = letti qui una volta) */settings?:unknown,
 /** contatore d'uso (route v1: `recordUsage`) per le chiamate Haiku */meter?:GroqOptions['meter'],
 /** «Ci sto lavorando…» (solo se il lettore impiega più di 5 s: mai col lettore deterministico) */working?:()=>void,
 /** lettore da usare (test); altrimenti quello impostato con `setV2Reader`, altrimenti regole → Haiku */reader?:Reader}

export const V2_FAILED='Non sono riuscito a leggere il menu adesso, riprova tra un minuto.'
export const V2_STATE_MINUTES=30
const HISTORY_MS=10*60*1000,CTX_MS=10*60*1000,WORKING_MS=5000
const WRITE_LABELS:[string,string]=['WhatsApp: aggiornamento automatico','WhatsApp: pubblicazione automatica']
const UNDO_LABELS:[string,string]=['WhatsApp: annullamento','WhatsApp: annullamento pubblicato']

let override:Reader|null=null
/** Solo test / banco: lettore usato da tutti i turni v2 finché non si rimette `null`. */
export function setV2Reader(r:Reader|null){override=r}
function readerFor(ctx:V2Ctx,deps:V2Deps):Reader{
 if(deps.reader)return deps.reader
 if(override)return override
 // come v1: Haiku giù / scheda non valida → avviso a Manuel (in background); il motore risponde «Non ho capito…» senza azioni
 return new RulesThenHaikuReader(new HaikuReader({key:process.env.ANTHROPIC_API_KEY??'',meter:deps.meter,onError:reason=>inBackground(reportFailure({kind:'job_failed',tenant:ctx.tenant,phone:ctx.phone,detail:'haiku v2: '+reason}))}))}

/** Catalogo come lo vede v1 (stessa funzione locale di routes/twilio-menu.ts). */
export const catalogOf=(w:Workspace)=>({refs:w.menus.flatMap(m=>m.sections.flatMap(s=>s.items.map(i=>({id:i.id,name:i.name,price:i.price,available:i.available,hidden:i.hidden,menu:m.name,section:s.name,sectionId:s.id,hasImage:!!i.imageUrl,featured:i.featured,tags:i.tags} as MenuRef)))),sections:w.menus.flatMap(m=>{const pub=publicNames(m,w.design?.manualOrder===true);return m.sections.map(s=>({id:s.id,name:s.name,menu:m.name,...(pub.get(s.id)?{pub:pub.get(s.id)}:{})} as SectionRef))})})
/** Menu per le regole (stessa forma di `base.menus` di v1: ruleTurn/menusIn la leggono così). */
export const ruleMenusOf=(w:Workspace):RuleMenu[]=>(w.menus as any[]).map((m:any)=>({id:m.id as string,name:m.name as string,sections:(m.sections??[]).length as number,active:m.active!==false,pricing:(m.pricing==='fisso'?'fisso':'carta') as 'carta'|'fisso',formulas:(m.formulas??[]).map((f:any)=>({id:f.id as string,name:f.name as string,price:Number(f.price)})),included:(m.included??null) as string|null,secs:(m.sections??[]).map((x:any)=>({id:x.id as string,name:x.name as string,active:x.active!==false,parent:(x.parentSectionId??null) as string|null,items:(x.items??[]).length as number}))}))

const plainT=(s:string)=>s.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim()
/** Lessico solo se il messaggio può contenere una «e» da decidere o una risposta/correzione a un dubbio (come v1). */
const wantsLexicon=(text:string,state:State)=>state.kind==='propose'&&state.doubts.length>0||/\b(?:e|ed|sono|separat\w*|divid\w*|unisc\w*|insieme|parte|solo|unico)\b/.test(plainT(text))

// ---- pila «annulla» di v1 (stesse chiavi `undo:<telefono>`, stesso formato, stessa profondità 3) ----
const undoKey=(phone:string)=>'undo:'+phone
const UNDO_DEPTH=3,UNDO_MAX_BYTES=1_500_000
async function readUndo(tx:Tx,phone:string):Promise<UndoRecord|null>{let rows:any[];try{rows=await tx.execute(sql`SELECT response FROM tako_whatsapp_messages WHERE sid=${undoKey(phone)}`) as any[]??[]}catch{return null}try{const v=JSON.parse(String(rows[0]?.response??'null'));return v&&v.kind==='undo'&&Array.isArray(v.items)?v:null}catch{return null}}
async function writeUndo(tx:Tx,phone:string,value:UndoRecord|null){const text=JSON.stringify(value);await tx.execute(sql`UPDATE tako_whatsapp_messages SET response=${text} WHERE sid=${undoKey(phone)}`);await tx.execute(sql`INSERT INTO tako_whatsapp_messages(sid,response) VALUES(${undoKey(phone)},${text}) ON CONFLICT DO NOTHING`)}
async function pushUndo(tx:Tx,phone:string,value:UndoRecord|null){if(!value)return writeUndo(tx,phone,null);const prev=await readUndo(tx,phone)
 let v:UndoRecord=value;if(prev&&Date.now()-Number(prev.at)<=undoWindowMs){const chain:UndoRecord[]=[];let c:UndoRecord|undefined=prev;while(c&&chain.length<UNDO_DEPTH-1){const {prev:_p,...rest}=c as any;chain.push(rest);c=(c as any).prev}
  const nest=(i:number):any=>i<chain.length?{...chain[i],prev:nest(i+1)}:undefined;const withPrev={...value,prev:nest(0)};if(JSON.stringify(withPrev).length<=UNDO_MAX_BYTES)v=withPrev as UndoRecord}
 return writeUndo(tx,phone,v)}
async function popUndo(tx:Tx,phone:string,rec:UndoRecord){const prev=(rec as any).prev as UndoRecord|undefined;if(prev)(prev as any).popped=true;await writeUndo(tx,phone,prev??null);return prev??null}

// ---- stato v2 in tako_whatsapp_proposals ----
async function readSaved(tx:Tx,ctx:V2Ctx):Promise<Saved|null>{
 const row=(await tx.execute(sql`SELECT command,revision FROM tako_whatsapp_proposals WHERE phone=${ctx.phone} AND actor_id=${ctx.actor} AND restaurant_id=${ctx.tenant} AND expires_at>now() FOR UPDATE`) as any[])[0]
 const c=row?.command as any;return c&&c.kind==='v2'&&c.saved&&typeof c.saved.at==='number'&&c.saved.state&&typeof c.saved.state.kind==='string'?c.saved as Saved:null}
async function writeSaved(tx:Tx,ctx:V2Ctx,revision:number,saved:Saved){
 const keep=saved.state.kind!=='idle'||(saved.lastWriteAt!==undefined&&Date.now()-saved.lastWriteAt<=undoWindowMs)||(saved.ctxAt!==undefined&&Date.now()-saved.ctxAt<=CTX_MS)
 if(!keep){await tx.execute(sql`DELETE FROM tako_whatsapp_proposals WHERE phone=${ctx.phone}`);return}
 const command=JSON.stringify({kind:'v2',saved})
 await tx.execute(sql`INSERT INTO tako_whatsapp_proposals(phone,restaurant_id,actor_id,revision,command,expires_at) VALUES(${ctx.phone},${ctx.tenant},${ctx.actor},${revision},${command}::jsonb,now()+interval '30 minutes') ON CONFLICT(phone) DO UPDATE SET restaurant_id=EXCLUDED.restaurant_id,actor_id=EXCLUDED.actor_id,revision=EXCLUDED.revision,command=EXCLUDED.command,expires_at=EXCLUDED.expires_at`)}

/** Lettore con «Ci sto lavorando…» a 5 s (il lettore deterministico risponde subito: il messaggio non parte mai). */
async function readWithAck(reader:Reader,text:string,snap:Snapshot,state:State,working?:()=>void):Promise<Intent>{
 let timer:ReturnType<typeof setTimeout>|undefined
 if(working)timer=setTimeout(()=>{try{working()}catch{/* l'avviso non deve mai rompere il turno */}},WORKING_MS)
 try{return await reader.read(text,snap,state)}finally{if(timer)clearTimeout(timer)}}

/** PDF non disponibile: si sostituisce solo il paragrafo del PDF (il resto, es. la proposta aperta ripetuta, resta). */
export function pdfFailedIn(reply:string):string{
 const parts=reply.split(/\n{2,}/),i=parts.findIndex(p=>/\bPDF\b/.test(p))
 if(i<0)return [copy.pdfFailed,reply.trim()].filter(Boolean).join('\n\n')
 return [...parts.slice(0,i),copy.pdfFailed,...parts.slice(i+1).filter(p=>!/\bPDF\b/.test(p))].map(p=>p.trim()).filter(Boolean).join('\n\n')}
const errText=(e:unknown)=>e instanceof Error?e.message:String(e)

/** Un turno del titolare col motore v2. Restituisce il testo della risposta (eventuale PDF dopo `nextMessage` con `withMedia`).
 * Errori prima di scrivere → risposta fissa V2_FAILED + reportFailure (menu e stato intatti). Errori durante la scrittura → rilanciati:
 * la transazione del webhook si annulla per intero e il webhook risponde come v1 (copy.failed / prova scaduta). */
export async function v2Turn(ctx:V2Ctx,text0:string,deps:V2Deps):Promise<string>{
 const {tx}=deps,text=text0.trim(),now=Date.now()
 let row:Awaited<ReturnType<typeof readBotWorkspace>>,w:Workspace,refs:MenuRef[],sections:SectionRef[],saved:Saved|null,state:State,snap:Snapshot,res:StepResult
 try{
  row=await readBotWorkspace(ctx.tenant,tx);if(!row)throw new Error('Workspace missing')
  if(!row.published)return copy.notPublished
  if(row.revision!==row.published_revision)return copy.dashboardPending
  w=workspaceSchema.parse(row.draft);({refs,sections}=catalogOf(w))
  saved=await readSaved(tx,ctx);state=saved?expireState(saved,now):{kind:'idle'}
  let history:Snapshot['history']=[];try{history=(await sqlBrainStore(tx).readHistory(ctx.tenant,ctx.phone,now)).filter(h=>now-h.at<=HISTORY_MS).map(h=>({role:h.role==='bot'?'bot' as const:'owner' as const,text:h.text,at:h.at}))}catch{/* senza cronologia: solo il Menu detto */}
  let lexicon:Lexicon|null=null;if(wantsLexicon(text,state)){try{lexicon=await loadLexicon(db as any,ctx.tenant,refs.map(r=>r.name))}catch{/* solo i nomi attuali */}}
  // finestra «annulla»: vale il record `undo:` di v1 (lo stesso che «annulla» ripristina), altrimenti l'ultima scrittura salvata da v2
  const undoRec=await readUndo(tx,ctx.phone),undoAt=undoRec&&now-Number(undoRec.at)<=undoWindowMs?Number(undoRec.at):undefined,lastWriteAt=undoAt??saved?.lastWriteAt
  // Menu di contesto (SPEC §7.18): quello salvato, solo se più recente di 10 minuti
  const ctxMenuId=saved?.ctxMenuId&&typeof saved.ctxAt==='number'&&now-saved.ctxAt<=CTX_MS?saved.ctxMenuId:undefined
  snap={menus:ruleMenusOf(w),sections,items:refs,history,now,lexicon,...(lastWriteAt!==undefined?{lastWriteAt}:{}),...(ctxMenuId?{ctxMenuId}:{})}
  // Al lettore va SOLO il messaggio nuovo: `ask_menu.text`/`ask_dish.text` sono schede parcheggiate (JSON) che rilegge il motore, mai il lettore.
  const intent=await readWithAck(readerFor(ctx,deps),text||'[messaggio vuoto]',snap,state,deps.working)
  res=step(state,intent,snap)
 }catch(error){
  await reportFailure({kind:'webhook_error',tenant:ctx.tenant,phone:ctx.phone,detail:'v2: '+errText(error)}).catch(()=>{})
  return V2_FAILED}

 // ---- da qui si scrive: un errore annulla tutta la transazione del webhook ----
 // settings: le passa l'aggancio del webhook; dall'aggancio dei vocali no → una sola lettura qui
 let settings=deps.settings as any
 if(settings===undefined){try{settings=(await tx.execute(sql`SELECT settings FROM restaurants WHERE id=${ctx.tenant}`) as any[])[0]?.settings??null}catch{settings=null}}
 let reply=res.reply,revision=row.revision,lastWriteAt=saved?.lastWriteAt
 if(res.undo){const rec=await readUndo(tx,ctx.phone)
  // il testo di «annulla» lo compone il route (come v1); `res.reply` (es. la proposta aperta ripetuta) resta in coda
  const tail=(head:string)=>[head,res.reply.trim()].filter(Boolean).join('\n\n')
  if(!rec||now-Number(rec.at)>undoWindowMs){if(rec)await writeUndo(tx,ctx.phone,null);reply=tail(copy.undoExpired);lastWriteAt=undefined}
  else{const ws=structuredClone(w) as any,r=applyUndo(ws,rec)
   if(!r.ok)reply=tail(fill(copy.undoConflict,{piatti:r.changed.slice(0,4).map(n=>'*'+safe(n)+'*').join(', ')}))
   else{const next=workspaceSchema.parse(ws),saved2=await applyBotChange(ctx.tenant,ctx.actor,UNDO_LABELS,{expectedPublishedRevision:row.revision,next},tx as unknown as DB)
    const prev=await popUndo(tx,ctx.phone,rec);revision=saved2.revision;lastWriteAt=prev&&now-Number(prev.at)<=undoWindowMs?Number(prev.at):undefined
    const lines=[...r.restored.map(n=>fill(copy.undoRestored,{piatto:safe(n)})),...r.removed.map(n=>fill(copy.undoRemoved,{piatto:safe(n)}))].join('\n')
    reply=tail(fill(copy.undoDone,{righe:lines}).trim())}}}
 if(res.actions.length){
  const ws=structuredClone(w) as any,beforeW=structuredClone(w)
  applyActions(ws,res.actions,{uploads:new Map(),timezone:String(settings?.timezone??'Europe/Rome')});const next=workspaceSchema.parse(ws)
  const inh=inheritPhotos(beforeW,next),saved2=await applyBotChange(ctx.tenant,ctx.actor,WRITE_LABELS,{expectedPublishedRevision:revision,next},tx as unknown as DB)
  const rec=undoRecordFor(beforeW,next);await pushUndo(tx,ctx.phone,rec);await trackChange(tx,ctx.phone,rec)
  // come v1: i piatti eliminati restano 30 minuti tra i «ripristinabili» (nome, prezzo, sottomenu di prima)
  {const items=new Map(beforeW.menus.flatMap((m:any)=>m.sections.flatMap((sec:any)=>sec.items.map((i:any)=>[i.id,structuredClone(i)] as const))))
   const dels=res.actions.filter(a=>a.kind==='delete'&&items.has((a as any).id)).map(a=>({id:(a as any).id as string,before:items.get((a as any).id),sectionId:refs.find(r=>r.id===(a as any).id)?.sectionId??undefined}))
   if(dels.length)await trackChange(tx,ctx.phone,{at:now,items:dels} as any)}
  const reread=await readBotWorkspace(ctx.tenant,tx),after=reread?.published?catalogOf(workspaceSchema.parse(reread.published)):catalogOf(next),{failed}=verifyApplied(res.actions,after.refs)
  revision=reread?.revision??saved2.revision;lastWriteAt=now
  if(failed.length){await reportFailure({kind:'webhook_error',tenant:ctx.tenant,phone:ctx.phone,detail:'v2: azioni non verificate '+failed.map(a=>a.kind).join(',')}).catch(()=>{})
   reply=[reply,'Questa parte non è stata salvata:\n'+failed.map(a=>'• '+describeAction(a,refs,sections)).join('\n')].filter(Boolean).join('\n\n')}
  const note=inheritedNote(inh);if(note&&!reply.includes(note))reply=[reply,note].filter(Boolean).join('\n\n')}
 if(res.learn.length){try{await saveSplitRules(db as any,ctx.tenant,res.learn,res.learnOrigin??'clarify')}catch{/* la risposta vale comunque per questa conversazione */}}
 if(res.pdf?.menuIds.length){const chosen=res.pdf.menuIds.map(id=>w.menus.find(m=>m.id===id)).filter((m):m is Workspace['menus'][number]=>!!m)
  if(chosen.length){
   if(!await chatPdfAvailable(ctx.tenant,tx))reply=pdfFailedIn(reply)
   else{let url='';try{url=menuPdfUrl(signMenuPdfToken({tenant:ctx.tenant,menuIds:chosen.map(m=>m.id)},menuPdfSecret()),chosen.map(m=>m.name).join(' + '))}catch(error){await reportFailure({kind:'webhook_error',tenant:ctx.tenant,phone:ctx.phone,detail:'pdf link: '+errText(error)}).catch(()=>{})}
    if(!url)reply=pdfFailedIn(reply)
    else{const head=/PDF/.test(reply)?reply.trim():[fill(copy.pdfSent,{menu:chosen.map(m=>'*'+safe(m.name)+'*').join(' e ')}),reply.trim()].filter(Boolean).join('\n\n')
     reply=head+nextMessage+withMedia('',url)}}}}
 // Menu di contesto: quello del motore adesso, altrimenti quello salvato prima (con la sua ora: vale 10 minuti da allora)
 const ctxNew=res.ctxMenuId?{ctxMenuId:res.ctxMenuId,ctxAt:now}:saved?.ctxMenuId&&typeof saved.ctxAt==='number'&&now-saved.ctxAt<=CTX_MS?{ctxMenuId:saved.ctxMenuId,ctxAt:saved.ctxAt}:{}
 await writeSaved(tx,ctx,revision,{state:res.state,at:now,...(lastWriteAt!==undefined?{lastWriteAt}:{}),...ctxNew})
 // cronologia: con `botBrain` acceso la scrive già il webhook (rememberTurn); senza, v2 la scrive qui (le serve per «il Menu di cui si parla»)
 if(!botBrainEnabled(settings)&&text&&reply.trim()){try{await sqlBrainStore(tx).appendHistory(ctx.tenant,ctx.phone,[{role:'owner',text,at:now-1},{role:'bot',text:withoutMedia(reply),at:now}],now)}catch{/* la cronologia non deve mai rompere la risposta */}}
 return reply}
