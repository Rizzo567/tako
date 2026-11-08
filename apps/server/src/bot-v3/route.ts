/** Bot titolare v3 — integrazione. Copia fedele di `../bot-v2/route.ts` (stessi meccanismi di scrittura, «annulla», PDF, stato salvato,
 * consumi) con tre differenze: (1) la lettura passa da `rulesTurn` (segmentatore + regole del v2) e solo se serve dal lettore Haiku a piano;
 * (2) il motore è la piega `fold` del v3 (più passi nello stesso turno, una transazione, una risposta); (3) lo stato salvato è `Saved3`
 * (`command.kind='v3'`, con la coda `pending`); una riga `kind:'v2'` lasciata dal v2 si legge lo stesso (passaggio senza perdere proposte).
 * Tutto ciò che qui non è del v3 va letto come v2: i commenti originali sono in `../bot-v2/route.ts`. */
import {sql} from 'drizzle-orm'
import type {DB} from '@tako/db'
import {readBotWorkspace,applyBotChange} from '../lib/menu-workspace-bot.js'
import {workspaceSchema,type Workspace} from '../lib/menu-workspace-contract.js'
import {applyActions,describeAction,safe,type MenuRef,type SectionRef} from '../lib/twilio-menu-ai.js'
import {inheritPhotos,inheritedNote} from '../lib/menu-photo-inherit.js'
import {undoRecordFor,applyUndo,undoWindowMs,type UndoRecord} from '../lib/twilio-menu-hold.js'
import {trackChange} from '../lib/owner-brain-route.js'
import {botBrainEnabled} from '../lib/owner-brain-switch.js'
import {sqlBrainStore} from '../lib/owner-brain-memory.js'
import {verifyApplied} from '../lib/owner-brain-plan.js'
import {loadLexicon,saveSplitRules} from '../lib/dish-lexicon.js'
import {signMenuPdfToken,menuPdfUrl,menuPdfSecret,chatPdfAvailable} from '../lib/whatsapp-menu-pdf.js'
import {nextMessage,withMedia,withoutMedia} from '../lib/twilio-menu-command.js'
import {copy,fill} from '../lib/twilio-menu-copy.js'
import type {GroqOptions} from '../lib/twilio-menu-ai.js'
import type {Lexicon} from '../lib/dish-split.js'
import {expireState,STATE_TTL_MS,step} from '../bot-v2/engine.js'
import {undoValues,turnLog,flushLog,budgetedFetch,catalogOf,ruleMenusOf,wantsLexicon,pdfFailedIn,v2Limits,V2_FAILED,applyPhotoSheet,restoreBeforeSheet,photoFollowUp,photoConfirmNote,photoCarry,photoIntoCreated,lastPriceOf,type V2Ctx,type V2Deps} from '../bot-v2/route.js'
import {wantsRestore} from '../lib/twilio-menu-fullmenu.js'
import {enqueueNewTextTranslations} from '../lib/menu-translation-queue.js'
import {pendingMode,type PendingPhoto} from '../bot-v2/types.js'
import type {Intent,Reader,Recent,Saved,Snapshot,State} from '../bot-v2/types.js'
import {HaikuPlanReader,adaptReader} from './haiku.js'
import {rulesTurn,haikuTurn,resumePending} from './engine.js'
import {tidy} from './segment.js'
import * as R3 from './replies.js'
import * as R from '../bot-v2/replies.js'
import {plain as plainText} from '../lib/twilio-menu-ai.js'
import type {Pending,PlanReader,PlanResult,Saved3,State3} from './types.js'

type Tx=Pick<DB,'execute'>
export type V3Ctx=V2Ctx
export type V3Deps=Omit<V2Deps,'reader'>&{/** lettore per i test: a piano, oppure un lettore v2 (una scheda) adattato */reader?:PlanReader|Reader,/** trascrizione di un vocale: con più richieste si propone il piano, niente scritture dirette (§1.17) */voice?:boolean}
export const V3_FAILED=V2_FAILED
/** 08/11: testi italiani nuovi scritti dal bot (piatti creati, nomi nuovi di piatti/sottomenu/Menu) per la coda traduzioni */
function newTextsOf(actions:any[],next:Workspace):string[]{const out:string[]=[]
 for(const a of actions){if((a.kind==='create'||a.kind==='rename'||a.kind==='rename_section'||a.kind==='rename_menu'||a.kind==='create_section'||a.kind==='create_menu')&&typeof a.name==='string'&&a.name.trim())out.push(a.name)}
 void next;return out}
const MIN=60*1000,HISTORY_MS=10*MIN,CTX_MS=10*MIN,RECENT_MS=10*MIN,PENDING_MS=10*MIN,WORKING_MS=5000
const WRITE_LABELS:[string,string]=['WhatsApp: aggiornamento automatico','WhatsApp: pubblicazione automatica']
const UNDO_LABELS:[string,string]=['WhatsApp: annullamento','WhatsApp: annullamento pubblicato']
const errText=(e:unknown)=>e instanceof Error?e.message:String(e)
const isPlanReader=(r:PlanReader|Reader):r is PlanReader=>typeof (r as any).readPlan==='function'

let override:PlanReader|null=null
/** Solo test / banco: lettore usato da tutti i turni v3 finché non si rimette `null`. */
export function setV3Reader(r:PlanReader|Reader|null){override=r?(isPlanReader(r)?r:adaptReader(r)):null}
function readerFor(ctx:V3Ctx,deps:V3Deps,log:ReturnType<typeof turnLog>):PlanReader{
 if(deps.reader)return isPlanReader(deps.reader)?deps.reader:adaptReader(deps.reader)
 if(override)return override
 const meter=log.meter as GroqOptions['meter']
 return new HaikuPlanReader({key:process.env.ANTHROPIC_API_KEY??'',meter,fetch:budgetedFetch((u,i)=>globalThis.fetch(u,i),meter),
  onError:reason=>log.fail({kind:'job_failed',tenant:ctx.tenant,phone:ctx.phone,detail:'haiku v3: '+reason})})}

const inTx=(tx:Tx)=>({execute:(q:any)=>tx.execute(q),transaction:<T>(f:(t:Tx)=>Promise<T>):Promise<T>=>typeof (tx as any).transaction==='function'?(tx as any).transaction(f):f(tx)})
async function withTx<T>(tx:Tx,f:(d:any)=>Promise<T>):Promise<T>{try{return await f(inTx(tx))}finally{await tx.execute(sql`SET LOCAL statement_timeout TO DEFAULT`).catch(()=>{})}}

// ---- pila «annulla» di v1 (identica al v2) ----
const undoKey=(phone:string)=>'undo:'+phone
const UNDO_DEPTH=3,UNDO_MAX_BYTES=1_500_000
async function readUndo(tx:Tx,phone:string):Promise<UndoRecord|null>{let rows:any[];try{rows=await tx.execute(sql`SELECT response FROM tako_whatsapp_messages WHERE sid=${undoKey(phone)}`) as any[]??[]}catch{return null}try{const v=JSON.parse(String(rows[0]?.response??'null'));return v&&v.kind==='undo'&&Array.isArray(v.items)?v:null}catch{return null}}
async function writeUndo(tx:Tx,phone:string,value:UndoRecord|null){const text=JSON.stringify(value);await tx.execute(sql`UPDATE tako_whatsapp_messages SET response=${text} WHERE sid=${undoKey(phone)}`);await tx.execute(sql`INSERT INTO tako_whatsapp_messages(sid,response) VALUES(${undoKey(phone)},${text}) ON CONFLICT DO NOTHING`)}
async function pushUndo(tx:Tx,phone:string,value:UndoRecord|null,prev:UndoRecord|null){if(!value)return // 06/11 (rev. 8 A3): una scrittura senza differenze non svuota la pila «annulla»
 let v:UndoRecord=value;if(prev&&Date.now()-Number(prev.at)<=undoWindowMs){const chain:UndoRecord[]=[];let c:UndoRecord|undefined=prev;while(c&&chain.length<UNDO_DEPTH-1){const {prev:_p,...rest}=c as any;chain.push(rest);c=(c as any).prev}
  const nest=(i:number):any=>i<chain.length?{...chain[i],prev:nest(i+1)}:undefined;const withPrev={...value,prev:nest(0)};if(JSON.stringify(withPrev).length<=UNDO_MAX_BYTES)v=withPrev as UndoRecord}
 return writeUndo(tx,phone,v)}
async function popUndo(tx:Tx,phone:string,rec:UndoRecord){const prev=(rec as any).prev as UndoRecord|undefined;if(prev)(prev as any).popped=true;await writeUndo(tx,phone,prev??null);return prev??null}

// ---- stato v3 in tako_whatsapp_proposals (`kind:'v3'`; si legge anche `kind:'v2'`) ----
async function readSaved(tx:Tx,ctx:V3Ctx):Promise<Saved3|null>{
 const row=(await tx.execute(sql`SELECT command,revision FROM tako_whatsapp_proposals WHERE phone=${ctx.phone} AND actor_id=${ctx.actor} AND restaurant_id=${ctx.tenant} AND expires_at>now() FOR UPDATE`) as any[])[0]
 const c=row?.command as any;return c&&(c.kind==='v3'||c.kind==='v2')&&c.saved&&typeof c.saved.at==='number'&&c.saved.state&&typeof c.saved.state.kind==='string'?c.saved as Saved3:null}
const fresh=(at:number|undefined,ms:number,now:number)=>typeof at==='number'&&now-at<=ms
const PHOTO_MS=10*60*1000
async function writeSaved(tx:Tx,ctx:V3Ctx,revision:number,saved:Saved3){
 const now=Date.now(),keep=saved.state.kind!=='idle'||!!saved.pending?.length||fresh(saved.lastWriteAt,undoWindowMs,now)||fresh(saved.ctxAt,CTX_MS,now)||fresh(saved.recent?.at,RECENT_MS,now)||fresh(saved.photo?.at,PHOTO_MS,now)
 if(!keep){await tx.execute(sql`DELETE FROM tako_whatsapp_proposals WHERE phone=${ctx.phone}`);return}
 // stato leggibile anche dal v2 (`kind:'v2'`) quando non c'è niente di solo-v3: tornando al v2 proposta, contesto e piatti recenti restano
 const command=JSON.stringify({kind:saved.state.kind==='ask_plan'||saved.pending?.length?'v3':'v2',saved})
 await tx.execute(sql`INSERT INTO tako_whatsapp_proposals(phone,restaurant_id,actor_id,revision,command,expires_at) VALUES(${ctx.phone},${ctx.tenant},${ctx.actor},${revision},${command}::jsonb,now()+interval '60 minutes') ON CONFLICT(phone) DO UPDATE SET restaurant_id=EXCLUDED.restaurant_id,actor_id=EXCLUDED.actor_id,revision=EXCLUDED.revision,command=EXCLUDED.command,expires_at=EXCLUDED.expires_at`)}

/** Lettore a piano con «Ci sto lavorando…» a 5 s e tetto `v2Limits.budgetMs`: scaduto → `other` a fiducia 0 (nessuna azione). */
async function readWithAck(reader:PlanReader,text:string,snap:Snapshot,state:State3,working?:()=>void):Promise<Intent[]>{
 let timer:ReturnType<typeof setTimeout>|undefined,cap:ReturnType<typeof setTimeout>|undefined
 if(working)timer=setTimeout(()=>{try{working()}catch{}},WORKING_MS)
 const late=new Promise<Intent[]>(r=>{cap=setTimeout(()=>r([{kind:'other',text,confidence:0,source:'haiku'}]),v2Limits.budgetMs)})
 try{return await Promise.race([reader.readPlan(text,snap,state),late])}finally{if(timer)clearTimeout(timer);if(cap)clearTimeout(cap)}}

/** Un turno del titolare col motore v3. Stessa forma e stesse garanzie di `v2Turn`. */
export async function v3Turn(ctx:V3Ctx,text0:string,deps:V3Deps):Promise<string>{
 const {tx}=deps,text=text0.trim(),now=Date.now(),log=turnLog()
 let row:Awaited<ReturnType<typeof readBotWorkspace>>,w:Workspace,refs:MenuRef[],sections:SectionRef[],saved:Saved3|null,state:State3,snap:Snapshot,res!:PlanResult,undoRec!:UndoRecord|null,settings:any=deps.settings,older:Pending[]=[]
 // 06/11: risposte al foglio in sospeso («giorno»/«cena», «nuovo», «ripristina il menu di prima») come nel v2 (prima il v3 le perdeva)
 let photoJob:{menuId:string,photo:PendingPhoto}|null=null,restoreJob=false,forced:Intent|null=null
 try{
  row=await readBotWorkspace(ctx.tenant,tx);if(!row)throw new Error('Workspace missing')
  if(!row.published)return copy.notPublished
  if(row.revision!==row.published_revision)return copy.dashboardPending
  w=workspaceSchema.parse(row.draft);({refs,sections}=catalogOf(w))
  if(settings===undefined){try{settings=(await tx.execute(sql`SELECT settings FROM restaurants WHERE id=${ctx.tenant}`) as any[])[0]?.settings??null}catch{settings=null}}
  saved=await readSaved(tx,ctx);state=saved?expireState(saved as unknown as Saved,now) as State3:{kind:'idle'}
  if(saved?.photo){const f=photoFollowUp(text,saved.photo,w,state as State,now);if(f?.kind==='sheet')photoJob={menuId:f.menuId,photo:saved.photo};else if(f?.kind==='new'){forced=f.intent;saved={...saved,photo:f.photo}}else if(f?.kind==='expired')return R.PHOTO_NEW_EXPIRED;else if(f?.kind==='name')return R.PHOTO_NEW_NAME}
  if(!photoJob&&wantsRestore(text))restoreJob=true
  if(!photoJob&&!restoreJob){
  // la domanda sul piano scade a 10 minuti come le altre (expireState) e con lei anche ciò che teneva sotto: un «sì» tardivo non deve scrivere una proposta che il titolare non ha più davanti
  // domande scavalcate nei turni prima: ognuna vale 10 minuti da quando è stata posta (§7.28)
  older=(saved?.pending??[]).filter(p=>fresh(p.at,PENDING_MS,now))
  const expiredQ=(saved?.pending??[]).filter(p=>!fresh(p.at,PENDING_MS,now)) // A16: una domanda promessa che scade si dice
  const planExpired=!!saved&&saved.state.kind==='ask_plan'&&state.kind!=='ask_plan' // A23: un piano scaduto si dice (al «sì» tardivo)
  const expiredProposal=!!saved&&saved.state.kind==='propose'&&now-saved.at>STATE_TTL_MS
  let history:Snapshot['history']=[];try{history=(await sqlBrainStore(tx).readHistory(ctx.tenant,ctx.phone,now)).filter(h=>now-h.at<=HISTORY_MS).map(h=>({role:h.role==='bot'?'bot' as const:'owner' as const,text:h.text,at:h.at}))}catch{}
  // col piano aperto il «sì» riesegue elenchi e correzioni: il lessico serve come se il messaggio fosse scritto ora
  let lexicon:Lexicon|null=null;if(state.kind==='ask_plan'||wantsLexicon(text,state)){try{lexicon=await withTx(tx,d=>loadLexicon(d,ctx.tenant,refs.map(r=>r.name)))}catch{}}
  undoRec=await readUndo(tx,ctx.phone);const undoAt=undoRec&&now-Number(undoRec.at)<=undoWindowMs?Number(undoRec.at):undefined,lastWriteAt=undoAt??saved?.lastWriteAt
  const ctxMenuId=saved?.ctxMenuId&&fresh(saved.ctxAt,CTX_MS,now)?saved.ctxMenuId:undefined,recent=saved?.recent&&fresh(saved.recent.at,RECENT_MS,now)?saved.recent:undefined
  // 06/11 (rev. 8/9): `voice` (il «sì» a voce letto dal modello non scrive; prezzi in lettere) e `lastPrice» («no, 14» dopo un prezzo) come nel route v2
  snap={menus:ruleMenusOf(w),sections,items:refs,history,now,lexicon,...((w as any).design?.manualOrder?{manualOrder:true as const}:{}),...((w as any).design?.groupLabels?{groupLabels:(w as any).design.groupLabels as Record<string,string>}:{}),...(deps.voice?{voice:true as const}:{}),...(lastWriteAt!==undefined?{lastWriteAt}:{}),...(ctxMenuId?{ctxMenuId}:{}),...(recent?{recent}:{}),...(expiredProposal?{expiredProposal}:{}),...(saved?.lastPrice&&fresh(saved.lastPrice.at,RECENT_MS,now)?{lastPrice:saved.lastPrice}:{}),...(saved?.lastPlan&&fresh(saved.lastPlan.at,RECENT_MS,now)?{lastPlan:saved.lastPlan}:{})}
  // il testo per le regole è ripulito (06/11 fuzz: spazi doppi «del  menu  giorno» → piatto «Giorno», «e finito» senza accento, «grazie» in coda); il modello e la cronologia vedono il testo com'è
  const t=tidy(text,{voice:deps.voice})||'[messaggio vuoto]',raw=text||'[messaggio vuoto]'
  // 1) regole (pezzi o intero); 2) solo se le regole non bastano, Haiku a piano
  // 06/11: «nuovo» al foglio col titolo nuovo = intento «crea menu» pronto, un passo del v2 (il piano eventualmente aperto decade)
  let r=forced?{...step(state.kind==='ask_plan'?{kind:'idle'}:state as State,forced,snap),pending:[],steps:1} as PlanResult:rulesTurn(state,t,snap,{voice:deps.voice})
  if(!r||r.toModel){const steps=await readWithAck(readerFor(ctx,deps,log),raw,snap,state,deps.working);await flushLog(tx,log);const h=haikuTurn(state,t,steps,snap,{voice:deps.voice})
   r=r?.toModel&&!h.actions.length&&!h.pdf&&!h.undo&&(h.state.kind==='idle'||h.state.kind==='names_ctx')&&/^\*Non ho capito/.test(h.reply)?{...r,toModel:undefined}:h} // rev. 7 A8: «Non trovo il piatto» → modello; se nemmeno lui capisce resta la risposta delle regole
  res=resumePending(r,older,snap,state)
  if(saved?.photo)res={...res,reply:photoConfirmNote(res.reply,res.state as State,saved.photo,now)}
  if((state.kind==='idle'||state.kind==='names_ctx')&&/^\*Non ho capito\*\n\nScrivimi per esempio:/.test(res.reply))res={...res,reply:res.reply.replace(/^\*Non ho capito\*\n\nScrivimi per esempio:\n(?:• [^\n]*\n?)+/,R3.notUnderstoodAbout(text,snap,{quote:!deps.voice})+'\n').replace(/\n+$/,'')} // 08/11: a voce la frase si cita una volta sola («Ho sentito: …») // 06/11 (Manuel): si dice cosa non si è capito
  if(deps.voice&&/^\*Non ho capito(?: una parte)?\*|^\*Non trovo il piatto\*/.test(res.reply))res={...res,reply:R.join([R3.heard(raw),res.reply])} // P4: un vocale non capito mostra la trascrizione
  {const notes:string[]=[];if(planExpired&&/^(?:s[iì]|ok|va bene|certo|no)\b/.test(plainText(text)))notes.unshift(R3.PLAN_EXPIRED)
   for(const q of expiredQ){const what=q.intent?R3.subjectOf(q.intent,snap):(q.question?.split('\n')[0]??'');if(what)notes.push(R3.expiredQuestion(what))}
   if(notes.length)res={...res,reply:R.join(planExpired&&notes[0]===R3.PLAN_EXPIRED?[notes[0],res.reply,...notes.slice(1)]:[res.reply,...notes])}}
  }
 }catch(error){
  log.fail({kind:'webhook_error',tenant:ctx.tenant,phone:ctx.phone,detail:'v3: '+errText(error)});await flushLog(tx,log)
  return V3_FAILED}

 // ---- da qui si scrive: identico al v2 ----
 if(photoJob){let wrote=false;const r=await applyPhotoSheet(ctx,{tx},row,w,photoJob.menuId,photoJob.photo.sections,photoJob.photo.doubts,pendingMode(photoJob.photo),()=>{wrote=true},photoJob.photo.menuPrices??[])
  const fromPhotoConfirm=state.kind==='ask_confirm'&&(state as any).intent?.kind==='create_menu'&&!!photoJob.photo.title
  return wrote&&(state.kind==='propose'||(state.kind==='ask_confirm'&&!fromPhotoConfirm))?R.PHOTO_PROPOSAL_DROPPED+'\n\n'+r:wrote&&state.kind==='ask_plan'?R3.PLAN_LEFT+'\n\n'+r:r}
 if(restoreJob){let wrote=false;const r=await restoreBeforeSheet(ctx,tx,row,w,()=>{wrote=true})
  return wrote&&(state.kind==='propose'||state.kind==='ask_confirm')?R.PHOTO_PROPOSAL_DROPPED+'\n\n'+r:wrote&&state.kind==='ask_plan'?R3.PLAN_LEFT+'\n\n'+r:r}
 let reply=res.reply,revision=row.revision,lastWriteAt=saved?.lastWriteAt,photoUsed=false
 if(res.undo){const rec=undoRec
  const tail=(head:string)=>[head,res.reply.trim()].filter(Boolean).join('\n\n')
  if(!rec||now-Number(rec.at)>undoWindowMs){if(rec)await writeUndo(tx,ctx.phone,null);reply=tail(copy.undoExpired);lastWriteAt=undefined}
  else{const ws=structuredClone(w) as any,r=applyUndo(ws,rec)
   if(!r.ok)reply=tail(fill(copy.undoConflict,{piatti:r.changed.slice(0,4).map(n=>'*'+safe(n)+'*').join(', ')}))
   else{const next=workspaceSchema.parse(ws),saved2=await applyBotChange(ctx.tenant,ctx.actor,UNDO_LABELS,{expectedPublishedRevision:row.revision,next},tx as unknown as DB)
    const prev=await popUndo(tx,ctx.phone,rec);undoRec=prev;revision=saved2.publishedRevision;lastWriteAt=prev&&now-Number(prev.at)<=undoWindowMs?Number(prev.at):undefined
    const vals=undoValues(w,next),lines=(vals.length?vals:[...r.restored.map(n=>fill(copy.undoRestored,{piatto:safe(n)})),...r.removed.map(n=>fill(copy.undoRemoved,{piatto:safe(n)}))]).join('\n') // 08/11: «Annullato» coi valori («*Porchetta* di nuovo 8,50 €»)
    reply=tail(fill(copy.undoDone,{righe:lines}).trim())}}}
 if(res.actions.length){
  const ws=structuredClone(w) as any,beforeW=structuredClone(w)
  applyActions(ws,res.actions,{uploads:new Map(),timezone:String(settings?.timezone??'Europe/Rome')})
  const fromSheet=saved?.photo?photoIntoCreated(ws,res.actions,saved.photo,ctx.tenant,now):null;if(fromSheet){photoUsed=true;reply=reply.replace(/\n\nOra scrivimi i piatti[\s\S]*$/,'')+'\n\n'+fromSheet}
  const next=workspaceSchema.parse(ws)
  const inh=inheritPhotos(beforeW,next),saved2=await applyBotChange(ctx.tenant,ctx.actor,WRITE_LABELS,{expectedPublishedRevision:revision,next},tx as unknown as DB)
  const rec=undoRecordFor(beforeW,next);await pushUndo(tx,ctx.phone,rec,undoRec);await trackChange(tx,ctx.phone,rec)
  {const items=new Map(beforeW.menus.flatMap((m:any)=>m.sections.flatMap((sec:any)=>sec.items.map((i:any)=>[i.id,structuredClone(i)] as const))))
   const dels=res.actions.filter(a=>a.kind==='delete'&&items.has((a as any).id)).map(a=>({id:(a as any).id as string,before:items.get((a as any).id),sectionId:refs.find(r=>r.id===(a as any).id)?.sectionId??undefined}))
   if(dels.length)await trackChange(tx,ctx.phone,{at:now,items:dels} as any)}
  // due passi sullo stesso piatto (prezzo, disponibilità…): conta l'ultimo (il motore ha già fermato i valori in conflitto, §1.18)
  const lastOf=new Map<string,typeof res.actions[number]>();for(const a of res.actions){const x=a as any;lastOf.set(x.id&&['price','available','hidden','rename'].includes(a.kind)?a.kind+'|'+x.id:JSON.stringify(a),a)}
  const {failed}=verifyApplied([...lastOf.values()],catalogOf(saved2.data).refs)
  revision=saved2.publishedRevision;if(rec)lastWriteAt=now
  if(failed.length){log.fail({kind:'webhook_error',tenant:ctx.tenant,phone:ctx.phone,detail:'v3: azioni non verificate '+failed.map(a=>a.kind).join(',')})
   reply=[reply,'Questa parte non è stata salvata:\n'+failed.map(a=>'• '+describeAction(a,refs,sections)).join('\n')].filter(Boolean).join('\n\n')}
  const note=inheritedNote(inh);if(note&&!reply.includes(note))reply=[reply,note].filter(Boolean).join('\n\n')
  void enqueueNewTextTranslations(ctx.tenant,newTextsOf(res.actions,next)).catch(()=>{})} // 08/11: piatti creati e nomi cambiati dal bot vanno nella coda traduzioni come quelli della dashboard/foto
 if(res.learn.length){try{await withTx(tx,d=>saveSplitRules(d,ctx.tenant,res.learn,res.learnOrigin??'clarify'))}catch{}}
 if(res.pdf?.menuIds.length){const chosen=res.pdf.menuIds.map(id=>w.menus.find(m=>m.id===id)).filter((m):m is Workspace['menus'][number]=>!!m)
  if(chosen.length){
   if(!await chatPdfAvailable(ctx.tenant,tx))reply=pdfFailedIn(reply)
   else{let url='';try{url=menuPdfUrl(signMenuPdfToken({tenant:ctx.tenant,menuIds:chosen.map(m=>m.id)},menuPdfSecret()),chosen.map(m=>m.name).join(' + '))}catch(error){log.fail({kind:'webhook_error',tenant:ctx.tenant,phone:ctx.phone,detail:'pdf link: '+errText(error)})}
    if(!url)reply=pdfFailedIn(reply)
    else{const head=/PDF/.test(reply)?reply.trim():[fill(copy.pdfSent,{menu:chosen.map(m=>'*'+safe(m.name)+'*').join(' e ')}),reply.trim()].filter(Boolean).join('\n\n')
     reply=head+nextMessage+withMedia('',url)}}}}
 const ctxNew=res.ctxMenuId?{ctxMenuId:res.ctxMenuId,ctxAt:now}:saved?.ctxMenuId&&fresh(saved.ctxAt,CTX_MS,now)?{ctxMenuId:saved.ctxMenuId,ctxAt:saved.ctxAt}:{}
 // rev. 8 B1: il «sì» a un piano scrive più cose in una volta: «rimetti X» dopo non può valere «annulla» intero (`mixed`)
 const mixed=res.actions.some(a=>a.kind!=='delete')
 const recentNew:Recent|undefined=res.recent?{...res.recent,at:now,...(mixed?{mixed:true as const}:{})}:saved?.recent&&fresh(saved.recent.at,RECENT_MS,now)?saved.recent:undefined // P3: dopo un prezzo/finito/togli un «sì» non riparla di un elenco vecchio
 const priceNew=res.undo?undefined:lastPriceOf(res.actions,refs,sections,w,now)
 const photoKeep=photoCarry(saved,res.state as State,now,photoUsed)
 // 08/11: l'ultimo piano scritto resta 10 minuti per «volevo fare solo la 1 e la 3»; un'altra scrittura (o «annulla») lo fa decadere
 const planKeep=res.lastPlan&&res.actions.length?res.lastPlan:!res.actions.length&&!res.undo&&saved?.lastPlan&&fresh(saved.lastPlan.at,RECENT_MS,now)?saved.lastPlan:undefined
 await writeSaved(tx,ctx,revision,{state:res.state,at:now,...(planKeep?{lastPlan:planKeep}:{}),...(lastWriteAt!==undefined?{lastWriteAt}:{}),...ctxNew,...(recentNew?{recent:recentNew}:{}),...(priceNew?{lastPrice:priceNew}:{}),...(res.pending.length?{pending:res.pending}:{}),...(photoKeep?{photo:photoKeep}:{})})
 if(!botBrainEnabled(settings)&&text&&reply.trim()){try{await sqlBrainStore(tx).appendHistory(ctx.tenant,ctx.phone,[{role:'owner',text,at:now-1},{role:'bot',text:withoutMedia(reply),at:now}],now)}catch{}}
 await flushLog(tx,log)
 return reply}
