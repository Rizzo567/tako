/** Bot titolare v3 — motore a piega (SPEC v3 §1.12–1.20). Puro: nessun I/O. `step()` è quello del v2 e NON cambia: qui si decide solo
 * come leggere il messaggio (pezzi del segmentatore → regole, oppure intero → regole, oppure Haiku a piano) e si eseguono i passi in
 * sequenza nello stesso turno, con lo snapshot aggiornato in memoria fra un passo e l'altro. Un passo solo = risultato di `step()` identico al v2.
 * Tre revisioni indipendenti del 02/11 integrate (31 difetti): vedi docs/bot-v3/SPEC.md §6c e STATO.md. */
import {step,afterItems,resolveMenu} from '../bot-v2/engine.js'
import {readRules,shortAnswer} from '../bot-v2/reader.js'
import {plain,type MenuAction} from '../lib/twilio-menu-ai.js'
import {sameName,secMatch} from '../lib/owner-brain-svuota.js'
import type {SplitRule} from '../lib/dish-split.js'
import * as R from '../bot-v2/replies.js'
import * as R3 from './replies.js'
import {segment,startsRequest} from './segment.js'
import {MAX_STEPS,type AskPlan,type Intent,type Pending,type PlanResult,type Snapshot,type State,type State3,type StepResult} from './types.js'

const IDLE:State={kind:'idle'}
/** schede che RISPONDONO a una domanda (non la fanno decadere) */
const ANSWERS=new Set(['yes','no','number','all','join','split','as_written','correction'])
const parkedMode=(st:State)=>{try{return st.kind==='ask_menu'||st.kind==='ask_dish'?JSON.parse(st.text)?.mode:undefined}catch{return undefined}}
/** risposte che il lettore v2 produce come comandi: il PDF a «Quale menu ti mando?», svuota/elimina a «svuotare o eliminare?» (solo in quella modalità) */
const consumed=(st:State,it:Intent)=>ANSWERS.has(it.kind)||(st.kind==='ask_pdf'&&it.kind==='pdf')
/** la domanda è stata CHIUSA dal passo? o perché la scheda è una risposta, o perché il v2 ha usato il passo per chiuderla (es. il Menu nominato in
 * «svuota i contorni del menu cena» risponde a «Giorno o Cena?» e fa anche lo svuota in sospeso): si vede confrontando con lo stesso passo da stato vuoto */
const closedBy=(st:State,it:Intent,r:StepResult,sn:Snapshot)=>{if(consumed(st,it))return true;const d=step(IDLE,it,sn);return JSON.stringify(r.actions)!==JSON.stringify(d.actions)||JSON.stringify(r.pdf??null)!==JSON.stringify(d.pdf??null)}
/** la proposta / il sottomenu appena svuotato che una domanda tiene sotto (campo `prev` o parcheggiato nel testo) */
const under=(s:State3):State=>{if(s.kind==='ask_menu'||s.kind==='ask_dish'){try{const o=JSON.parse(s.text);if(o?.prev&&(o.prev.kind==='propose'||o.prev.kind==='names_ctx'))return o.prev}catch{}return IDLE}
 const p=(s as any).prev as State|undefined;return p&&(p.kind==='propose'||p.kind==='names_ctx')?p:s.kind==='names_ctx'||s.kind==='propose'?s as State:IDLE}
/** domande che il v2 lascia decadere davanti a un comando nuovo */
const DECAY=new Set(['ask_menu','ask_dish','ask_pdf','ask_confirm','ask_create']) // rev. 8 A5: anche «Come lo facciamo?» torna dopo
/** domande che il v2 fa sopravvivere a un comando (si ripetono in coda) ma perde se il comando apre un'ALTRA domanda */
const SURVIVE=new Set(['ask_section','ask_price','ask_formula_price'])
const isAsk=(s:State3)=>s.kind.startsWith('ask_')
/** stessa domanda (prezzo/sottomenu) a parte ciò che tiene sotto? */
const sameAsk=(a:State3,b:State3)=>{const strip=(x:any)=>{const {prev:_p,...r}=x;return JSON.stringify(r)};return strip(a)===strip(b)}
/** stati «liberi»: una domanda in coda può tornare subito */
const FREE=(s:State3)=>s.kind==='idle'||s.kind==='names_ctx'
/** pezzi di sola cortesia («Ciao, togli…», «ok, mandami…», «grazie»): si saltano SEMPRE, anche se il v2 li leggerebbe come «sì» (ok/va bene) */
/** pezzo di sola cortesia o chiacchiera («ciao, come va?», «tutto bene», «grazie mille»): ogni parola è di cortesia. «quella cosa di ieri» NO: è una richiesta non capita */
const COURTESY_WORDS=new Set('ciao salve buongiorno buon giorno buonasera buona sera pomeriggio notte buonanotte grazie ok okay perfetto va vada bene benissimo senti scusa scusami allora ecco dai per favore piacere come stai sta tutto mille tante a te e tu anche io sto ottimo grande top super saluti presto dopo lavoro giornata serata ti saluto un attimo aspetta eccomi ci sono sono qui ehi hey oh ah'.split(' '))
const COURTESY=(()=>{const rx={test:(f:string)=>{const ws=f.split(' ').filter(Boolean);return ws.length>0&&ws.every(w=>COURTESY_WORDS.has(w))}};return rx})()
const CHIT=/^(?:ciao|salve|buongiorno|buon giorno|buonasera|buona sera|buon pomeriggio|grazie|ok|okay|perfetto|va bene|bene|senti|scusa|scusami|allora|ecco|dai|per favore|grazie mille)(?:\s+(?:mille|tante|ancora|ciao|grazie|a te|allora|dai|bene|tutto|perfetto|ok))*[!.]*$/
/** schede che devono produrre un effetto (azione, PDF o domanda nuova): se dalle regole non producono niente, il pezzo era tagliato male */
const EFFECTFUL=new Set(['clear','list','swap','remove','rename','rename_group','move_dish','price_shift','restore','delete_menu','pdf','price','availability','formula_price','correction','move_recent'])
const noEffect=(it:Intent,st:State,r:StepResult)=>EFFECTFUL.has(it.kind)&&!r.actions.length&&!r.pdf&&!r.undo&&(r.state===st||JSON.stringify(r.state)===JSON.stringify(st))&&!infoQuestion(r,st)
/** risposta-domanda senza stato («Quale *Tagliata*? 1… Non ho cambiato niente: riscrivimi il nome intero»): il titolare deve vederla (06/11) */
const infoQuestion=(r:StepResult,st:State)=>!r.actions.length&&!r.pdf&&!r.undo&&(r.state===st||JSON.stringify(r.state)===JSON.stringify(st))&&/\?/.test(r.reply)&&/^Quale \*|^\*?Quale /m.test(r.reply)
/** azioni su un piatto creato in questo stesso turno: il suo id non esiste ancora (il v2 non può applicarle) */
const touchesNew=(r:StepResult)=>r.actions.some(a=>typeof (a as any).id==='string'&&String((a as any).id).startsWith('new-'))
const asRules=(i:Intent):Intent=>({...i,source:'rules',confidence:1,...('guessed' in i?{guessed:false}:{})} as Intent)
/** Ciò che resta aperto sotto (proposta o domanda) ridetto con le parole del v2: una risposta fissa non deve mai nasconderlo, altrimenti il «sì»/«1»
 * successivo scrive qualcosa che il titolare non ha più davanti. */
export function repeatOpen(st:State3,snap:Snapshot):string|null{
 if(st.kind==='ask_plan')return st.question
 if(st.kind==='ask_confirm')return st.question
 if(st.kind==='propose'){const r=step(st,{kind:'other',text:'',confidence:1,source:'rules'},snap)
 // i paragrafi di cortesia/«non ho capito» del v2 (dal v231 col titolo in grassetto e gli esempi in un paragrafo a parte) si tolgono per identità
  const noise=new Set([R.notUnderstood(),R.greeting(),...snap.menus.flatMap(m=>[R.notUnderstood(m.name),R.greeting(m.name)]),R.THANKS,R.NO_IDLE,R.NO_CHANGE].flatMap(t=>t.split(/\n{2,}/).map(p=>p.trim())))
  return r.reply.split(/\n{2,}/).filter(p=>!noise.has(p.trim())&&!/^\*?(?:Non ho capito|Ciao!|Prego!|Ok,)/.test(p.trim())).join('\n\n')||null}
 if(isAsk(st)){const r=step(st as State,{kind:'yes',confidence:1,source:'rules'},snap);return r.actions.length||r.pdf?null:r.reply}
 return null}
/** Risposta fissa: ripete SEMPRE ciò che resta aperto sotto; se non si può ripetere (es. «Intendi *X*?» che un «sì» eseguirebbe), la domanda
 * decade come nel v2 (lo stato torna a ciò che c'era sotto): mai uno stato aperto invisibile. */
function fixed(reply:string,state:State3,snap:Snapshot):PlanResult{
 const rep=repeatOpen(state,snap),open=state.kind==='propose'||isAsk(state)
 return{actions:[],reply:R.join([reply,rep]),state:open&&rep===null?under(state):state,learn:[],pending:[],steps:0}}
/** uno stato rimesso in gioco più tardi non porta con sé la proposta/sottomenu di allora (§1.16: quel contesto è superato) */
export function freshen(s:State3):State3{
 if(s.kind==='ask_menu'||s.kind==='ask_dish'){try{const o=JSON.parse(s.text);if(o&&o.prev){o.prev=null;return{...s,text:JSON.stringify(o)}}}catch{};return s}
 if('prev' in s&&s.prev!==undefined){const {prev:_p,...rest}=s as any;return rest as State3}
 return s}
const lastBotText=(snap:Snapshot)=>[...snap.history].filter(h=>h.role==='bot').sort((a,b)=>b.at-a.at)[0]?.text??''
const lastBotAt=(snap:Snapshot):number|undefined=>[...snap.history].filter(h=>h.role==='bot').sort((a,b)=>b.at-a.at)[0]?.at
/** la domanda aperta PRIMA del messaggio (ereditata dal turno scorso), da rimettere in coda se un pezzo la fa decadere: la scheda parcheggiata
 * (ask_menu/ask_dish) o il PDF (ask_pdf) la rigenerano; per ask_confirm c'è `question`; altrimenti i paragrafi-domanda dell'ultima risposta del bot */
function inherited(st:State,snap:Snapshot):Pending|null{
 // niente Menu di contesto: la domanda esiste proprio perché il contesto NON la risolveva; col contesto di adesso il rigioco cambierebbe senso
 const base={state:st,at:lastBotAt(snap)??snap.now} // rev. 8 A7: l'istante in cui è stata POSTA (il messaggio che la scavalca non entra nel rigioco)
 if(st.kind==='ask_confirm')return{...base,question:st.question}
 if(st.kind==='ask_pdf')return{...base,intent:{kind:'pdf',menu:null,confidence:1,source:'rules'},question:R3.stripToQuestions(lastBotText(snap))}
 if(st.kind==='ask_menu'||st.kind==='ask_dish'){let it:Intent|undefined;try{it=JSON.parse(st.text)?.intent}catch{};return{...base,...(it?{intent:it}:{}),question:R3.stripToQuestions(lastBotText(snap))}}
 const q=R3.stripToQuestions(lastBotText(snap));return q?{...base,question:q}:null}

/** Snapshot DOPO un passo: piatti aggiornati in memoria, Menu di contesto, piatti recenti (già cumulati da `step`), finestra «annulla». */
export function advance(sn:Snapshot,r:StepResult):Snapshot{
 const {expiredProposal:_e,...rest}=sn
 // un Menu eliminato sparisce anche dallo stato in memoria (menus, sottomenu, piatti): niente domande o scritture su un Menu che non c'è più
 const gone=new Set(r.actions.filter(a=>a.kind==='delete_menu').map(a=>(a as any).menuId as string))
 if(gone.size){const names=new Set(sn.menus.filter(m=>gone.has(m.id)).map(m=>m.name));const sn2:Snapshot={...rest,menus:sn.menus.filter(m=>!gone.has(m.id)),sections:sn.sections.filter(x=>!names.has(x.menu)),items:sn.items.filter(i=>!names.has(i.menu))};return{...sn2,items:r.actions.length?afterItems(sn2,r.actions.filter(a=>a.kind!=='delete_menu')):sn2.items,...(r.ctxMenuId&&!gone.has(r.ctxMenuId)?{ctxMenuId:r.ctxMenuId}:{}),...(r.actions.length?{lastWriteAt:sn.now}:{})}}
 return{...rest,items:r.actions.length?afterItems(sn,r.actions):sn.items,...(r.ctxMenuId?{ctxMenuId:r.ctxMenuId}:{}),
  ...(r.recent?{recent:{...r.recent,at:sn.now}}:{}),...(r.actions.length?{lastWriteAt:sn.now}:{})}}
type Deleted={id:string,name:string}
/** §1.18: due passi dello stesso messaggio dicono cose diverse sullo stesso piatto (prezzo, disponibilità, nascosto, nome), oppure un passo
 * tocca o ricrea un piatto che un passo prima ha eliminato. Ritorna i nomi in conflitto. */
function conflicts(prev:MenuAction[],deleted:Deleted[],it:Intent,r:StepResult,snap:Snapshot):string[]{
 const out:string[]=[],add=(n?:string)=>{if(n&&!out.includes(n))out.push(n)}
 const said=[(it as any).name,...((it as any).names??[]),...((it as any).out??[]),...((it as any).in??[]),...(((it as any).lists??[]) as any[]).flatMap(l=>l.names??[])].filter((x):x is string=>typeof x==='string')
 for(const s of said)for(const d of deleted)if(sameName(d.name,s)&&!snap.items.some(i=>i.id!==d.id&&sameName(i.name,s)&&!deleted.some(dd=>dd.id===i.id)))add(d.name) // A14: se un omonimo resta in carta non è un conflitto
 const key=(a:any)=>a.id&&['price','available','hidden','rename'].includes(a.kind)?a.kind+'|'+a.id:null,val=(a:any)=>JSON.stringify(a.price??a.value??a.name)
 const seen=new Map(prev.map(a=>[key(a),val(a)] as const).filter(([k])=>k))
 for(const a of r.actions){const x=a as any,k=key(a)
  if(x.id&&deleted.some(d=>d.id===x.id))add(deleted.find(d=>d.id===x.id)!.name)
  if(a.kind==='delete'&&it.kind!=='clear'&&prev.some(p=>(p as any).id===x.id))add(snap.items.find(i=>i.id===x.id)?.name) // «la caprese a 12, togli la caprese» (uno «svuota i contorni» dopo «carote finite» invece vince: non nomina il piatto, 06/11)
  if(k&&seen.has(k)&&seen.get(k)!==val(a))add(snap.items.find(i=>i.id===x.id)?.name)}
 return out}

/** la domanda ereditata dal turno prima è chiusa «di fatto» dal passo? (opzione di «quale piatto?» toccata, stessa scheda col Menu fra le opzioni di «quale Menu?», PDF per «quale menu ti mando?») */
function closesInherited(st:State,it:Intent,r:StepResult):boolean{const opts=(st as any).options as string[]|undefined
 if(st.kind==='ask_pdf')return it.kind==='pdf'
 if(st.kind==='ask_create')return it.kind==='create_menu' // rev. 8 A5: la risposta alla domanda di creazione la chiude
 if(st.kind==='ask_dish')return r.actions.some(a=>opts?.includes(String((a as any).id)))
 if(st.kind==='ask_menu'){try{const pk=JSON.parse((st as any).text);const m=(it as any).menu;return pk?.intent?.kind===it.kind&&m&&typeof m==='object'&&'id' in m&&!!opts?.includes(m.id)}catch{return false}}
 return false}
type Next=(i:number,st:State,sn:Snapshot)=>Intent|'skip'|null
type FoldOpts={/** pezzi del segmentatore: un passo senza effetto fa decadere il piano (il taglio era sbagliato) */strict?:boolean,onNoEffect?:(i:number)=>void,/** raccoglie le schede eseguite (per il piano da confermare dei vocali) */intents?:Intent[],/** testo del pezzo i (per sapere se comincia una richiesta) */pieceText?:(i:number)=>string|undefined}
/** Una domanda in coda torna in gioco: dalla scheda che l'aveva prodotta (rigiocata sullo snapshot di ADESSO: testo fresco, e se nel frattempo
 * l'ambiguità è sparita si fa direttamente), oppure dallo stato salvato (piano aperto, domanda ereditata) senza il contesto di allora. */
export function activate(q:Pending,sn:Snapshot,base:State=IDLE,resumed=false):{reply:string,state:State3}{
 // la domanda riguarda un Menu che non esiste più: cade, dicendolo
 {const ids=new Set(sn.menus.map(m=>m.id)),menuRefs=[(q.intent as any)?.menu?.id,(q.state as any)?.menuId,...((q.state?.kind==='ask_menu'?(q.state as any).options:[]) as string[])].filter((x):x is string=>typeof x==='string')
  if(menuRefs.some(id=>!ids.has(id)))return{reply:q.intent?R3.questionGone(R3.describeIntent(q.intent,sn)):R3.QUESTION_GONE,state:base}}
 // rigioco A SECCO col contesto di allora: serve solo a rifare la domanda con le opzioni di adesso (può anche diventare un'altra domanda, es. «quale
 // Menu?» → conferma, se il contesto lo risolve). Se darebbe azioni, PDF o annulla (l'ambiguità è sparita), la domanda NON vale più: cade, dicendo
 // QUALE richiesta (mai lo stato vecchio con opzioni che non esistono più, mai una scrittura non vista)
 // il rigioco parte da stato vuoto (o dalla proposta sotto): un sottomenu appena svuotato da un passo DOPO non deve cambiare il senso della domanda
 if(q.intent){const {ctxMenuId:_c,...sn0}=sn,snQ:Snapshot={...sn0,history:sn.history.filter(h=>h.at<q.at),...(q.ctxMenuId?{ctxMenuId:q.ctxMenuId}:{})} // A22: la cronologia di dopo non cambia il senso della domanda
  // un elenco rigiocato salta i piatti già in carta nel frattempo (scritti dalla catena v2): mai un doppione; se non resta niente, la domanda è esaurita
  let it=q.intent;if(it.kind==='list'){const menuId=it.menu&&typeof it.menu==='object'&&'id' in it.menu?it.menu.id:undefined,menuName=menuId?sn.menus.find(m=>m.id===menuId)?.name:undefined
   const already=(l:{section:string},n:string)=>{const name=n.replace(/\s+(?:a\s+)?\d+(?:[.,]\d{1,2})?\s*(?:euro|eur|€)?$/i,'');return sn.items.some(i=>sameName(i.name,name)&&(String(i.id).startsWith('new-')||(!!menuName&&i.menu===menuName&&!!l.section&&plain(i.section??'')===plain(l.section))))}
   const lists=it.lists.map(l=>({...l,names:l.names.filter(n=>!already(l,n))})).filter(l=>l.names.length||l.doubts?.length);if(!lists.length)return{reply:'',state:base};it={...it,lists}}
  const r=step(base.kind==='propose'?base:IDLE,it,snQ) // il Menu di contesto di ALLORA
  if(!r.actions.length&&!r.pdf&&!r.undo&&(isAsk(r.state)||r.state.kind==='propose'))return{reply:R.join([resumed?R3.resumed(R3.describeIntent(it,snQ)):null,isAsk(r.state)&&!resumed?R3.withSubject(r.reply,R3.subjectOf(it,snQ)):r.reply]),state:r.state};return{reply:R3.questionGone(R3.describeIntent(it,snQ)),state:base}}
 const st=freshen(q.state);if(st.kind==='ask_dish'&&!st.options.every(id=>sn.items.some(i=>i.id===id)))return{reply:R3.QUESTION_GONE,state:base}
 return{reply:q.question,state:st}}
/** Esegue `n` passi in sequenza. `next` dà la scheda del passo i con lo stato e lo snapshot di QUEL momento; null = non so leggere → il piano
 * decade (ritorna null, deciderà chi chiama). Un passo solo = `step()` del v2 tal quale. */
function fold(state:State,snap:Snapshot,n:number,next:Next,o:FoldOpts={}):PlanResult|null{
 if(n===1){const it=next(0,state,snap);if(!it||it==='skip')return null;o.intents?.push(it);const r1=step(state,it,snap);return{...r1,pending:[],steps:1}}
 let st=state,sn=snap,ran=0,ctx:string|undefined,recent:StepResult['recent'],learnOrigin:StepResult['learnOrigin'],stopped:string|null=null
 // la domanda aperta PRIMA del messaggio (ereditata dal turno scorso) non va persa se un pezzo la fa decadere: il testo è l'ultima risposta del bot
 let lastQ:Pending|null=DECAY.has(state.kind)?inherited(state,snap):null
 const inh0=lastQ // la domanda ereditata il titolare l'ha VISTA: il primo pezzo può risponderle (solo le domande nate in questo messaggio sono «fresh»)
 let lastProp:Pending|null=null
 const acts:MenuAction[]=[],texts:R3.Part[]=[],learn:SplitRule[]=[],pdf:string[]=[],pending:Pending[]=[],deleted:Deleted[]=[],notes:string[]=[],infos:string[]=[]
 for(let i=0;i<n;i++){
  // una domanda nata da un pezzo PRECEDENTE di questo messaggio non è stata vista dal titolare: il pezzo dopo non può rispondere (il lettore v2
  // leggerebbe «mandami il menu cena» come la scelta di «svuotare o eliminare?»): si legge e gira SOTTO la domanda, e la domanda va in coda
  // la domanda ereditata («quale Menu?», «quale piatto?») riceve risposte brevi («cena», «1»): un pezzo che comincia una RICHIESTA («mandami il menu
  // cena», «svuota i contorni del menu cena») non è una risposta, anche se nomina il Menu (il lettore v2 lo prenderebbe per la scelta): gira sotto
  const inheritedCmd=!!lastQ&&lastQ===inh0&&lastQ.state===st&&(st.kind==='ask_menu'||st.kind==='ask_dish'||st.kind==='ask_pdf')&&o.pieceText?.(i)!==undefined&&startsRequest(o.pieceText(i)!)&&plain(o.pieceText(i)!).split(' ').length>2 // «elimina», «svuota», «la cena» (≤2 parole) sono risposte
  const fresh=(!!lastQ&&lastQ!==inh0&&lastQ.state===st&&DECAY.has(st.kind))||inheritedCmd,base=fresh?under(st):st
  const it=next(i,base,sn);if(it===null)return null;if(it==='skip')continue
  if(it.kind==='undo'){notes.push(R3.UNDO_IN_PLAN);continue} // §1.19: «annulla» solo da solo (nota a parte: non è un passo, non deve nascondere la domanda viva)
  const r=step(base,it,sn)
  if(o.strict&&noEffect(it,base,r)){o.onNoEffect?.(i);return null} // «torta di ricotta e mandorle a 6»: «mandorle» non è un piatto → non era un pezzo
  if(r.undo){if(o.strict)return null;notes.push(R3.UNDO_IN_PLAN);continue} // «rimetti X» appena tolto = annulla (v2): mai muto, mai dentro un piano
  if(touchesNew(r)){if(o.strict)return null;stopped=R3.PART_SEPARATE;break} // piatto creato e toccato nello stesso messaggio: il v2 non ha ancora l'id
  const deletesMenu=r.actions.some(a=>a.kind==='delete_menu')&&i<n-1
  if(deletesMenu){ran++;o.intents?.push(it);acts.push(...r.actions);texts.push({text:r.reply});if(r.ctxMenuId)ctx=r.ctxMenuId;st=r.state;const rest=[];for(let j=i+1;j<n;j++){const pt=o.pieceText?.(j);if(pt)rest.push(pt)};stopped=rest.length?R3.afterDeleteMenu(rest.join(', ')):R3.AFTER_DELETE_MENU;pending.length=0;break} // un Menu eliminato: i pezzi dopo si rimandano (mai agire su un Menu che non c'è più)
  if(infoQuestion(r,base)){ran++;o.intents?.push(it);infos.push(R3.infoNote(r.reply,R3.subjectOf(it,sn)));continue} // B8: a puntini, senza numeri né «?», al suo posto (prima della domanda viva) // la domanda informativa resta in coda alla risposta, col soggetto
  const bad=conflicts(acts,deleted,it,r,sn);if(bad.length)return fixed(R3.conflict(bad),state,snap) // §1.18: anche dai pezzi (il segno è chiaro)
  ran++;o.intents?.push(it)
  // §1.16: la domanda in gioco prima di questo passo, scavalcata da un comando (o persa dietro un'altra domanda) → in coda, non persa
  if(fresh){ // «mandami il menu, mandami quello di cena»: il secondo PDF chiude il primo; «togli la tagliata rucola e grana» chiude «quale tagliata?»
   // (la chiusura «di fatto» vale solo per la domanda EREDITATA, che il titolare ha visto; una domanda nata in questo messaggio torna comunque)
   const opts=(st as any).options as string[]|undefined
   const closedNow=(st.kind==='ask_pdf'&&it.kind==='pdf')||(inheritedCmd&&st.kind==='ask_dish'&&r.actions.some(a=>opts?.includes(String((a as any).id))))||(inheritedCmd&&st.kind==='ask_menu'&&(()=>{try{const pk=JSON.parse((st as any).text);const m=(it as any).menu;return pk?.intent?.kind===it.kind&&m&&typeof m==='object'&&'id' in m&&!!opts?.includes(m.id)}catch{return false}})())
   if(!closedNow)pending.push(lastQ!)}
  else if(lastQ&&lastQ.state===st&&(DECAY.has(st.kind)?r.state!==st:(r.state.kind!==st.kind||sameAsk(r.state,st)===false))&&!closedBy(st,it,r,sn))pending.push(lastQ) // «metti tiramisù e panna cotta, poi…»: la domanda sul tiramisù non si perde dietro quella sulla panna cotta
  if(inh0&&pending.includes(inh0)&&closesInherited(inh0.state as State,it,r))pending.splice(pending.indexOf(inh0),1) // A12: chiusa «di fatto» da un pezzo qualsiasi («togli la caprese e togli la tagliata rucola e grana» con «quale Tagliata?» aperta)
  for(const a of r.actions)if(a.kind==='delete'){const d=sn.items.find(x=>x.id===(a as any).id);if(d)deleted.push({id:d.id,name:d.name})}
  const askedHere=isAsk(r.state)&&r.state!==base&&!r.actions.length&&!r.pdf,subj=askedHere&&(i>0||acts.length||pdf.length)?R3.subjectOf(it,sn):null // 06/11: la domanda dopo altre azioni dice di cosa parla
  acts.push(...r.actions);texts.push({text:subj?R3.withSubject(r.reply,subj):r.reply,question:!r.actions.length&&!r.pdf&&(r.state.kind==='propose'||isAsk(r.state)),proposal:r.state.kind==='propose'&&!r.actions.length});learn.push(...r.learn);if(r.learnOrigin)learnOrigin=r.learnOrigin
  if(r.pdf)pdf.push(...r.pdf.menuIds);if(r.ctxMenuId)ctx=r.ctxMenuId;if(r.recent)recent=r.recent
  // una proposta nata da un pezzo di questo messaggio e sostituita da un pezzo dopo (senza «sì») torna in coda: il titolare non l'ha vista
  {const secs=(p:State3)=>p.kind==='propose'?JSON.stringify(p.lists.map(l=>l.secId).sort()):'';if(lastProp&&lastProp.state===st&&!consumed(st,it)&&(r.state.kind!=='propose'||secs(r.state)!==secs(st))&&JSON.stringify(under(r.state))!==JSON.stringify(lastProp.state))pending.push(lastProp)} // A11: se la proposta è già sotto la nuova domanda non va anche in coda // scritta sopra o spostata altrove: la proposta torna in coda (una modifica dentro la stessa proposta, §7.14, no)
  lastProp=r.state.kind==='propose'&&!r.actions.length?{intent:it,state:r.state,question:R3.stripToQuestions(r.reply),...(sn.ctxMenuId?{ctxMenuId:sn.ctxMenuId}:{}),at:snap.now}:(r.state===st?lastProp:null)
  lastQ=(DECAY.has(r.state.kind)||SURVIVE.has(r.state.kind))&&r.state!==st?{...(r.actions.length||r.pdf?{}:{intent:it}),state:r.state,question:R3.stripToQuestions(r.reply),...(sn.ctxMenuId?{ctxMenuId:sn.ctxMenuId}:{}),at:snap.now}:(r.state===st?lastQ:null)
  sn=advance(sn,r);st=r.state}
 if(!ran&&!stopped){if(notes.length)return fixed(notes.join('\n\n'),state,snap);return null}
 // §1.16: una domanda alla volta, nell'ORDINE del messaggio: se l'ultimo passo ha lasciato una domanda «che decade» e prima ce n'erano altre,
 // vale la prima; l'ultima va in coda e il suo testo esce dalla risposta (si rifarà a suo tempo, rigenerata)
 let fin:State3=st,tail:string|undefined
 // (con una proposta sotto, invece, resta viva l'ultima domanda: il suo testo porta già la proposta ripetuta dal v2; le altre aspettano)
 if(pending.length&&(DECAY.has(fin.kind)||SURVIVE.has(fin.kind))&&lastQ&&lastQ.state===fin&&FREE(under(fin))){
  // una domanda su prezzo/sottomenu senza scheda propria (è la catena v2 di un elenco già in coda) non si aggiunge: il rigioco dell'elenco la rifà
  if(!(lastQ.intent===undefined&&SURVIVE.has(fin.kind)&&pending.some(q=>q.intent?.kind==='list')))pending.push(lastQ)
  const last=texts[texts.length-1]!;texts[texts.length-1]={text:R3.stripQuestions(last.text)};fin=under(fin)}
  // niente doppioni in coda (stessa richiesta chiesta due volte nello stesso messaggio)
 {const key=(q:Pending)=>{const i=q.intent as any;return i?JSON.stringify([i.kind,i.menu??null,i.names??i.out??i.name??i.sections??(i.lists??[]).map((l:any)=>[l.section,l.names]),i.formula??null,i.price??null]):JSON.stringify(q.state)} // rev. 7 B1: due opzioni dello stesso Menu non sono un doppione
  const seen=new Set<string>();for(let i=pending.length-1;i>=0;i--){const k=key(pending[i]!);if(seen.has(k))pending.splice(i,1);else seen.add(k)}}
 if(pending.length&&FREE(fin)){const total=pending.length,q=pending.shift()!,a=activate(q,sn,fin as State,q===inh0) // «Riprendo:» solo per la domanda ereditata dal turno prima
  fin=a.state;tail=R.join([total>1?R3.pendingIntro(1,total):null,a.reply])}
 // il PDF parte adesso: se nello stesso Menu resta una domanda aperta (sottomenu/prezzo di un piatto nuovo), il PDF non lo contiene ancora: si dice
 const missing=(fin.kind==='ask_section'||fin.kind==='ask_price')&&pdf.includes(fin.menuId)?(fin.kind==='ask_section'?fin.names:[fin.name]):[]
 const oldPrice=fin.kind==='ask_confirm'&&(fin as any).intent?.kind==='formula_price'&&pdf.length?R3.describeIntent((fin as any).intent,sn):null // A25: il PDF parte col prezzo vecchio dell'opzione
 // la proposta rimasta sotto una domanda (§1.16) non deve sparire dalla risposta: se nessun passo dopo la ripete, resta il suo testo
 const underProp=under(fin).kind==='propose';for(const t of texts)if(t.proposal&&underProp)t.keep=true
 let reply=R.join([R3.compose(texts,acts.length>0,tail),...notes,stopped,missing.length?R3.pdfWithout(missing):null,oldPrice?R3.pdfOldPrice(oldPrice):null]);for(const info of infos)reply=R3.insertInfo(reply,info) // P7: titolo e blocchi prima, note informative, poi la domanda viva // le domande rimaste in coda le annuncia `resumePending` (route)
 return{actions:acts,reply,state:fin,notes:[...notes,...infos,...(stopped?[stopped]:[])],learn,...(learnOrigin?{learnOrigin}:{}),...(pdf.length?{pdf:{menuIds:[...new Set(pdf)]}}:{}),...(ctx?{ctxMenuId:ctx}:{}),...(recent?{recent}:{}),pending,steps:n}}

/** La lettura intera vince sui pezzi solo quando una scheda sola copre DAVVERO tutta la frase (§1.13, §6c): mai se un pezzo è una richiesta di
 * lettura (PDF, domanda); sostituzione ⇐ pezzi togli/metti; «elimina il menu» ⇐ pezzi elimina/svuota; elenchi/svuota ⇐ pezzi elenchi/svuota dello
 * STESSO Menu; e in ogni caso solo se l'intero fa qualcosa (altrimenti ha letto male). */
function wholeWins(whole:Intent,pieces:Intent[],st:State,snap:Snapshot,complete=true):boolean{
 const ks=pieces.map(p=>p.kind);if(ks.some(k=>k==='pdf'||k==='ask_info'))return false
 if(!complete&&(whole.kind==='delete_menu'||whole.kind==='clear'))return false // «la carbonara a 11. elimina il menu cena»: con un pezzo non letto o senza effetto, «elimina/svuota» non inghiotte il resto
 const menuOf=(i:Intent)=>JSON.stringify((i as any).menu??null),sameMenu=pieces.every(p=>menuOf(p)==='null'||menuOf(p)===menuOf(whole))
 const namesOf=(i:Intent)=>{const x=i as any;return [...(x.names??[]),...(x.out??[]),...(x.in??[]),...(((x.lists??[]) as any[]).flatMap(l=>[...(l.names??[]),...(l.section?[l.section]:[])])),...(Array.isArray(x.sections)?x.sections:[])].filter((n:unknown):n is string=>typeof n==='string')}
 const covers=(w:string[],p:string[])=>p.every(n=>w.some(m=>sameName(m,n)||plain(m).includes(plain(n))))
 let ok=false
 if(whole.kind==='swap'){const outs=pieces.flatMap(p=>p.kind==='remove'?p.names:p.kind==='swap'?p.out:[]),ins=pieces.flatMap(p=>p.kind==='list'?p.lists.flatMap(l=>l.names):p.kind==='swap'?p.in:[])
  ok=ks.every(k=>k==='remove'||k==='list'||k==='swap')&&covers(whole.out,outs)&&covers(outs,whole.out)&&covers(whole.in,ins)&&covers(ins,whole.in)} // «nei dolci» non è un piatto da togliere
 else if(whole.kind==='delete_menu')ok=ks.every(k=>k==='delete_menu'||k==='clear')&&sameMenu
 else if(whole.kind==='list'||whole.kind==='clear'){const wm=resolveMenu((whole as any).menu??null,snap,{ctxMenuId:snap.ctxMenuId});const wname=wm.kind==='one'?wm.menu.name:null
  // «nei dolci metti il tiramisù a 5, nei contorni del menu cena metti patate lesse»: i Dolci non sono nella Cena → due passi (il pezzo senza Menu si risolve da solo)
  const secOk=(sec:string)=>snap.sections.some(x=>x.menu===wname&&plain(x.name)===plain(sec))
  const sectionsOk=!wname||pieces.every(p=>p.kind==='list'?p.lists.every(l=>!l.section||secOk(l.section)):p.kind==='clear'?(p.sections==='all'||p.sections.every(secOk)):true) // A13: «svuota i dolci e svuota i primi del menu cena»: i Dolci non sono nella Cena → due passi
  ok=ks.every(k=>k==='list'||k==='clear')&&sameMenu&&sectionsOk&&covers(namesOf(whole),pieces.flatMap(namesOf))}
 else if(whole.kind==='correction'||whole.kind==='move_recent')ok=true
 else if(ks.length===1&&ks[0]===whole.kind)ok=covers(namesOf(whole),namesOf(pieces[0]!)) // un solo pezzo letto, dello stesso genere dell'intero («ok rimetti whisky» dopo il taglio della cortesia): vale l'intero
 if(!ok)return false // l'intero deve coprire ogni nome letto dai pezzi: «torta di mele a 5 e metti la panna cotta a 4» non può perdere la torta
 return !noEffect(whole,st,step(st,whole,snap))}

/** Il piano da confermare è una domanda sì/no (§1.17, sesta revisione): qualunque altro messaggio lo lascia cadere — il bot lo dice — e viene
 * trattato come messaggio nuovo sullo stato di prima. Mai «il piano resta aperto» dietro altri comandi: ogni variante («sì ma…», «non…», «annulla»,
 * un comando sui piatti del piano) finiva per scrivere qualcosa di non confermato. */
function withPlanOpen(state:State3,_now:number,run:(st:State)=>PlanResult|null):PlanResult|null{
 if(state.kind!=='ask_plan')return run(state)
 const r=run(state.prev??IDLE);if(!r)return null
 return{...r,reply:R.join([R3.PLAN_LEFT,r.reply])}}

/** stati che un piano da confermare tiene sotto e restituisce dopo (proposta, sottomenu appena svuotato, domande sopravvissute) */
const keepUnder=(st:State)=>st.kind==='propose'||st.kind==='names_ctx'||SURVIVE.has(st.kind)?st:undefined
/** §1.18 nel piano (06/11, vocale di Ale «arrosticini a 7 … arrosticini a 8»): passi che dicono due cose diverse sullo stesso piatto (prezzo, disponibilità,
 * tolto e poi prezzo/finito) si tolgono dal piano e si nominano; il resto si propone. Ritorna i passi tenuti e le note. */
export function planConflicts(steps:Intent[],snap:Snapshot):{kept:Intent[],notes:string[],dropped:number[]}{
 const key=(i:Intent)=>{const x=i as any;return i.kind==='price'||i.kind==='availability'?plain(String(x.name??'')):null}
 // rev. 6 A8 / 7 A5: lo stesso nome in due Menu diversi («il chicken burger della cena a 15, quello del pranzo a 14») non è un conflitto
 const menuKey=(i:Intent):string=>{const m=(i as any).menu;if(!m||typeof m!=='object')return '';if('id' in m)return String(m.id);if('alias' in m){const r=resolveMenu(m,snap);return r.kind==='one'?r.menu.id:''}return ''}
 const val=(i:Intent)=>{const x=i as any;return i.kind==='price'?'a '+eur(x.price):i.kind==='availability'?(x.available===false?'finito':'di nuovo disponibile'):''}
 const removed=new Set(steps.flatMap(i=>i.kind==='remove'?i.names.map(plain):i.kind==='swap'?i.out.map(plain):[]))
 // A7: tolto da un passo e rimesso da un elenco/sostituzione di un altro passo = due cose diverse sullo stesso piatto
 const putBack=(i:Intent)=>i.kind==='list'?i.lists.flatMap(l=>l.names.map(n=>n.replace(/\s+(?:a\s+)?\d+(?:[.,]\d{1,2})?\s*(?:euro|eur|€)?$/i,''))):i.kind==='swap'?i.in:i.kind==='restore'?i.names:[]
 /** piatto risolto in carta: id (nome esatto, oppure l'unico che lo contiene); null se non è in carta o è ambiguo → vale solo il nome esatto (A6: «insalata mista» ≠ «insalata verde») */
 const resolved=(n:string):string|null=>{const p=plain(n);const ex=snap.items.filter(i=>plain(i.name)===p);if(ex.length)return [...new Set(ex.map(i=>plain(i.name)))].join('|');const part=[...new Set(snap.items.filter(i=>plain(i.name).includes(p)).map(i=>plain(i.name)))];return part.length===1?part[0]!:null}
 const removers=(k:string)=>{const kk=resolved(k);return steps.flatMap((i,n)=>(i.kind==='remove'?i.names:i.kind==='swap'?i.out:[]).some(r=>plain(r)===k||(kk!==null&&resolved(r)===kk))?[n]:[])}
 const drop=new Set<number>(),notes:string[]=[],seen=new Map<string,number[]>()
 // §1.18 (fuzz vocali 06/11): «svuota i contorni del menu giorno» + «le carote prezzemolate sono finite» (un contorno di quel Menu) = due cose diverse sullo stesso piatto
 const clearedBy=new Map<string,number>();steps.forEach((s,n)=>{if(s.kind!=='clear'||!Array.isArray(s.sections))return;const mk=menuKey(s);const menuName=mk?snap.menus.find(m=>m.id===mk)?.name:undefined
  for(const it of snap.items){if(menuName&&it.menu!==menuName)continue;if(!s.sections.some(sec=>plain(it.section??'')===plain(sec)))continue;if(!menuName&&snap.items.some(o=>o!==it&&plain(o.name)===plain(it.name)&&o.menu!==it.menu))continue;clearedBy.set(plain(it.name),n)}})
 steps.forEach((i,n)=>{const k=key(i);if(!k)return;const kk=resolved(k),hit=[...clearedBy.keys()].find(c=>c===k||(kk!==null&&resolved(c)===kk));if(hit===undefined)return
  const c=clearedBy.get(hit)!;if(c>=n)return;drop.add(n) // V3R-110: lo svuota DOPO (esplicito, più ampio) vince; lo svuota PRIMA porta via anche quel piatto: il passo sul piatto non serve più, si dice
  const name=snap.items.find(it=>plain(it.name)===hit)?.name??hit;const sec=snap.items.find(it=>plain(it.name)===hit)?.section??'';if(!notes.some(x=>x.includes('*'+name+'*')))notes.push(R3.clearedAnyway(name,sec))})
 steps.forEach((i,n)=>{for(const nm of putBack(i)){const k2=plain(nm);const own=new Set(i.kind==='swap'?i.out.map(plain):[]);const rem=[...removed].find(r=>!own.has(r)&&(r===k2||sameName(r,k2)));if(rem){drop.add(n);for(const m of removers(rem))drop.add(m);const name=snap.items.find(it=>sameName(it.name,rem))?.name??rem;if(!notes.some(x=>x.includes('*'+name+'*')))notes.push(R3.planConflict(name,['da togliere','da rimettere']))}}
  const k=key(i);if(!k)return;const same=k.split(' ').filter(w=>w.length>=4)
  const kk=resolved(k),mk=menuKey(i),hit=[...seen.keys()].find(o=>{const [on,om]=o.split('||') as [string,string];return om===mk&&(on===k||(kk!==null&&resolved(on)===kk))});const list=hit?seen.get(hit)!:[];if(!hit)seen.set(k+'||'+mk,list);list.push(n)
  if([...removed].some(r=>r===k||(kk!==null&&resolved(r)===kk)))drop.add(n)})
 for(const [k0,ns] of seen){const k=k0.split('||')[0]!;const kinds=new Set(ns.map(n=>steps[n]!.kind+'|'+val(steps[n]!)));const byKind=new Map<string,string[]>();for(const n of ns){const i=steps[n]!;const l=byKind.get(i.kind)??[];l.push(val(i));byKind.set(i.kind,l)}
  const conflict=[...byKind.values()].some(v=>new Set(v).size>1)||ns.some(n=>drop.has(n))
  if(conflict){for(const n of ns)drop.add(n);for(const n of removers(k))drop.add(n) // anche il «togli»: mai l'ipotesi (§1.18)
   const name=snap.items.find(it=>sameName(it.name,k))?.name??(k.charAt(0).toUpperCase()+k.slice(1)) // P2: mai attribuire il conflitto a un piatto che contiene soltanto la parola («bruschetta» ≠ Bruschetta Victoria)
   const what=[...new Set([...ns.map(n=>val(steps[n]!)),...(removers(k).length?['da togliere']:[])])].filter(Boolean)
   notes.push(R3.planConflict(name,what))}
  void kinds}
 return{kept:steps.filter((_,n)=>!drop.has(n)),notes,dropped:[...drop].sort((x,y)=>x-y)}}
const eur=(n:number)=>(Number.isInteger(n)?String(n):n.toFixed(2).replace('.',','))+' €'
/** il Menu che un passo implica anche senza nominarlo: piatto in carta (prezzo/finito/togli/sostituzione) o sottomenu che esiste in un solo Menu (elenco/svuota) */
function impliedMenu(s:Intent,snap:Snapshot):{id:string}|undefined{const x=s as any
 const byName=(n:string)=>{const p=plain(n);let its=snap.items.filter(i=>plain(i.name)===p);if(!its.length)its=snap.items.filter(i=>plain(i.name).includes(p)||p.includes(plain(i.name)));const menus=new Set(its.map(i=>i.menu));if(menus.size!==1)return undefined;const m=snap.menus.find(mm=>mm.name===[...menus][0]);return m?{id:m.id}:undefined} // A5: omonimi in più Menu → nessun Menu implicito
 if(s.kind==='price'||s.kind==='availability')return byName(x.name);if(s.kind==='remove')return byName(x.names[0]??'');if(s.kind==='swap')return byName(x.out[0]??'');if(s.kind==='rename')return byName(x.name)
 if(s.kind==='list'||s.kind==='clear'){const secs:string[]=s.kind==='list'?s.lists.map(l=>l.section).filter((v):v is string=>!!v):Array.isArray(s.sections)?s.sections:[];if(!secs.length)return undefined
  const menus=new Set(snap.sections.filter(sc=>secs.some(n=>plain(sc.name)===plain(n))).map(sc=>sc.menu));if(menus.size!==1)return undefined;const m=snap.menus.find(mm=>mm.name===[...menus][0]);return m?{id:m.id}:undefined}
 return undefined}
const plan=(state:State,steps000:Intent[],snap:Snapshot):PlanResult=>{
 const steps00:Intent[]=steps000.filter(x=>x.kind!=='yes'&&x.kind!=='no');if(!steps00.length)return fixed(R3.PLAN_UNCLEAR,state,snap) // rev. v251: mai «Confermo quello che avevo proposto» come passo di un piano
 // 08/11 («Cosa c'è nel menù stasera?» a voce): una domanda di lettura sola non è un piano da confermare: si risponde
 if(steps00.length===1&&steps00[0]!.kind==='ask_info')return fold(state,snap,1,()=>steps00[0]!)!
 const seenJ=new Set<string>(),steps0=steps00.filter(s=>{const j=JSON.stringify({...s,confidence:0,source:''});if(seenJ.has(j))return false;seenJ.add(j);return true}) // M7: passi identici = uno
 const notes:string[]=[]
 // P1 (test di Manuel 06/11, rivisto con la revisione 5): ogni nome di piatto si risolve sulla carta PRIMA del piano. esatto/unico → nome vero (omonimi in più
 // Menu: «ti chiedo quale al sì»); vicino → nome vero + «hai detto «…»»; ambiguo o assente → quella parte esce dal piano con nota. Mai promettere ciò che non si farà.
 const said:Record<number,string[]>={},missingNames:string[]=[],dropIdx=new Set<number>(),homonym=new Set<number>()
 const stripPrice=(n:string)=>plain(n.replace(/\s+(?:a\s+)?\d+(?:[.,]\d{1,2})?\s*(?:euro|eur|€)?$/i,'')).replace(/^(?:la|il|lo|le|i|gli|l|un|una)\s+/,'')
 const createdBefore=(idx:number)=>new Set(steps0.slice(0,idx).flatMap(s=>s.kind==='list'?s.lists.flatMap(l=>l.names.map(stripPrice)):s.kind==='rename'?[plain(s.newName)]:[])) // 07/11: anche il nome nuovo di una rinomina
 const fix=(n:string,idx:number):string|null=>{if(createdBefore(idx).has(stripPrice(n)))return n;const r=R3.resolveDish(n,snap)
  if(r.kind==='exact'||r.kind==='unique'){if(snap.items.filter(it=>plain(it.name)===plain(r.name!)).length>1)homonym.add(idx);if(plain(r.name!)!==plain(n)&&r.kind==='unique')(said[idx]??=[]).push(n);return r.name!}
  if(r.kind==='near'){(said[idx]??=[]).push(n);return r.name!}
  if(r.kind==='ambiguous'){notes.push(R3.ambiguousDish(n,r.candidates!));return null}
  missingNames.push(n);return null}
 const kept1:Intent[]=[];const origIdx0:number[]=[];const which:Record<number,string[]>={}
 // 08/11 (Manuel: «togli le patatine cheddar» con Cheddar e Cheddar e bacon): più piatti possibili per un nome NON tolgono il passo dal piano se il v2 al «sì»
 // fa la domanda «Quale? 1… 2…» (risposta a numero): il passo resta, col nome detto, e si dice che si chiederà
 const asksWhich=(it:Intent)=>{try{const r=step(IDLE,it,snap);return !r.actions.length&&r.state.kind==='ask_dish'&&(r.state as any).options?.length>1}catch{return false}}
 const fixQ=(s:Intent,n:string,idx:number):string|null=>{const before=notes.length,nm=fix(n,idx);if(nm)return nm;const r=R3.resolveDish(n,snap)
  if(r.kind==='ambiguous'&&(r.candidates?.length??0)>1&&asksWhich(s)){notes.splice(before);which[idx]=r.candidates!.slice(0,4);return n}
  return null}
 // 08/11 (vocale «Finiti gli arrosticini e nuggets da 12 euro»): un «finito» con più piatti uniti da «e»/virgola = un passo per piatto (se ognuno si trova)
 const steps0x:Intent[]=[];const xIdx:number[]=[]
 steps0.forEach((s,idx)=>{if(s.kind==='availability'&&/,|\s(?:e|ed)\s/i.test((s as any).name)){const r0=R3.resolveDish((s as any).name,snap);if(r0.kind==='none'||r0.kind==='ambiguous'){const parts=String((s as any).name).split(/\s*,\s*|\s+(?:e|ed)\s+/i).map(x=>x.replace(/^(?:(?:il|lo|la|i|gli|le|l)\s+|l['’]\s*)/i,'').trim()).filter(Boolean);if(parts.length>1&&parts.every(x=>R3.resolveDish(x,snap).kind!=='none')){for(const x of parts){steps0x.push({...s,name:x} as Intent);xIdx.push(idx)}return}}}steps0x.push(s);xIdx.push(idx)})
 if(steps0x.length!==steps0.length){steps0.length=0;steps0.push(...steps0x)}
 steps0.forEach((s,idx)=>{let out:Intent|null=s
  if(s.kind==='price'||s.kind==='availability'){const nm=fixQ(s,(s as any).name,idx);out=nm?{...s,name:nm} as Intent:null}
  else if(s.kind==='remove'){const names=[...new Set(s.names.map(n=>s.names.length===1?fixQ(s,n,idx):fix(n,idx)).filter((x):x is string=>!!x))];out=names.length?{...s,names}:null}
  else if(s.kind==='swap'){const outs=[...new Set(s.out.map(n=>fix(n,idx)).filter((x):x is string=>!!x))];out=outs.length?{...s,out:outs}:null}
  else if(s.kind==='restore'){const win=snap.recent?.removed?.map((r:any)=>plain(r.name??r))??[];if(s.names.some(n=>win.includes(plain(n)))){notes.push(R3.UNDO_IN_PLAN);out=null}} // «rimetti X» appena tolto = annulla (§1.19), mai promesso nel piano
  if(out){kept1.push(out);origIdx0.push(idx)}})
 if(missingNames.length)notes.push(R3.notInCarta([...new Set(missingNames)]))
 // §1.18 sui nomi già risolti (B4): «togli la caprese» + «capresi finita» è lo stesso piatto
 const pc=planConflicts(kept1,snap);notes.push(...pc.notes);const kept0=pc.kept,keptIdxFromPc=origIdx0.filter((_,k)=>!pc.dropped.includes(k))
 if(!kept0.length)return fixed(R.join(notes),state,snap)
 const kept1b=kept0,origIdx1=keptIdxFromPc
 // R4-M13: un piatto creato da un elenco e toccato da un passo dopo (prezzo/finito/togli): il v2 non ha ancora l'id → il passo esce dal piano e si dice
 const created=new Set(kept1b.flatMap(s=>s.kind==='list'?s.lists.flatMap(l=>l.names.map(stripPrice)):[]).filter(n=>!snap.items.some(it=>plain(it.name)===n))) // la rinomina non crea un piatto: i passi dopo sul nome nuovo si fanno
 const touchesCreated=(s:Intent)=>{const x=s as any;const ns:string[]=s.kind==='price'||s.kind==='availability'?[x.name]:s.kind==='remove'?x.names:[];return ns.map(stripPrice).filter(n=>created.has(n))}
 const keptPairs=kept1b.map((s,k)=>[s,origIdx1[k]!] as const).filter(([s],n)=>{if(n===0)return true;const t=touchesCreated(s);if(!t.length)return true;notes.push(R3.createdTouched(t.map(nm=>{const orig=kept1b.flatMap(x=>x.kind==='list'?x.lists.flatMap(l=>l.names):[]).find(o=>stripPrice(o)===nm);return orig?orig.replace(/\s+(?:a\s+)?\d+(?:[.,]\d{1,2})?\s*(?:euro|eur|€)?$/i,''):nm.charAt(0).toUpperCase()+nm.slice(1)})));return false})
 const kept=keptPairs.map(([s])=>s),origIdx=keptPairs.map(([,j])=>j)
 if(!kept.length)return fixed(R.join(notes),state,snap)
 // 07/11 (rev. C-A3): sottomenu di un passo e «quel sottomenu c'è in quel Menu» (per l'eredità del Menu del passo prima)
 const secsOf=(x:any):string[]=>x.kind==='list'?x.lists.map((l:any)=>l.section).filter(Boolean):x.kind==='clear'&&Array.isArray(x.sections)?x.sections:[]
 const inMenu=(mid:string,secs:string[])=>{const mn=snap.menus.find(mm=>mm.id===mid)?.name;return !!mn&&secs.every(sc=>snap.sections.some(x=>x.menu===mn&&secMatch(x.name,plain(sc))))}
 let ctxMenu:any;const steps:Intent[]=[];const lines=kept.map((s0,k)=>{
  // A21: il Menu con cui il passo è DESCRITTO è quello con cui verrà eseguito (fissato nella scheda PRIMA della descrizione, rev. 9 A4), mai uno diverso al «sì»
  const m=(s0 as any).menu;let s=s0;if(m&&typeof m==='object'&&'id' in m)ctxMenu=m
  else if(m&&typeof m==='object'&&'alias' in m){const mr=resolveMenu(m,snap);if(mr.kind==='one'){ctxMenu={id:mr.menu.id};s={...s0,menu:{id:mr.menu.id}} as Intent}} // B1: l'alias («stasera») si risolve, mai sostituito dal Menu del passo prima
  else if(!m){const im=impliedMenu(s0,snap)??(ctxMenu&&(s0.kind==='list'||s0.kind==='clear'||s0.kind==='pdf')&&inMenu(ctxMenu.id,secsOf(s0))?ctxMenu:undefined);if(im){ctxMenu=im;if(s0.kind==='list'||s0.kind==='clear'||s0.kind==='pdf'||s0.kind==='delete_menu')s={...s0,menu:{id:im.id}} as Intent}} // rev. 7 B2: «tutti» e {ids} restano
  const ctxForText=(!m&&(s0.kind==='list'||s0.kind==='clear')&&ctxMenu&&!inMenu(ctxMenu.id,secsOf(s0)))?undefined:ctxMenu // 07/11 (rev. C-A3): niente «del Menu DRINKS (quello di cui parliamo)» per le PINSE
  let d=R3.describeIntent(s,snap,ctxForText).replace(/\) \(/g,'; ');const sd=(said[origIdx[k]!]??[]).filter(x=>!d.includes('*'+x+'*'));if(sd.length)d+=' (hai detto «'+sd.join('», «')+'»'+(()=>{const nm=String((s as any).name??'');const m=sd.map(x=>plain(x).match(/\bda\s+(\d+)\b/)).find(Boolean);return m&&new RegExp('\\b'+m[1]+'\\s+pezzi\\b').test(plain(nm))?': intendo i '+m[1]+' pezzi':''})()+')';if(homonym.has(origIdx[k]!))d+=' (ce n’è più di uno: ti chiedo quale al sì)'
  {const w=which[origIdx[k]!];if(w){const x=s as any,opts=R.orList(w.map(n=>'*'+n+'*'));d=(s.kind==='remove'?'Tolgo uno fra '+opts:s.kind==='availability'?(x.available===false?'Segno finito uno fra ':'Rimetto disponibile uno fra ')+opts:s.kind==='price'?opts+': uno dei due a '+eur(x.price):d)+' (hai detto «'+(x.name??x.names?.[0]??'')+'»: ti chiedo quale al sì)'}} // rev. v251 A4: mai «Tolgo *Rucola*» come fosse un piatto
  {const sd0=(said[origIdx[k]!]??[])[0];if(sd0&&(s.kind==='remove'||s.kind==='availability')&&R3.isIngredient(sd0))d=d.replace(/^Tolgo /,'Tolgo il piatto intero ').replace(/^Segno finito: /,'Segno finito il piatto intero: ')} // «togli la vodka» = il Sorbetto alla vodka intero: si dice
  steps.push(s);return d}) // 06/11: «mandami il pdf» dopo un passo sulla Cena = PDF della Cena, non «ti chiedo quale»
 const q=R3.planQuestion(lines),prev=keepUnder(state),inh=DECAY.has(state.kind)?inherited(state,snap):null // la domanda aperta che il piano scavalca torna dopo
 return{actions:[],reply:notes.length?R3.addNote(q,notes.join('\n\n')):q,state:{kind:'ask_plan',steps,question:q,at:snap.now,...(prev?{prev}:{})},learn:[],pending:inh?[inh]:[],steps:steps.length}}

/** «sì» / «no» al piano aperto (§1.17), anche seguiti da altro («sì, e mandami il menu» = piano poi il resto; «no, mandami il menu» = piano
 * scartato poi il resto). «sì ma…», «sì non…», «sì solo…» NON sono un sì: il piano cade e il resto è un messaggio nuovo (withPlanOpen).
 * Da un VOCALE il resto non si esegue: diventa un piano nuovo da confermare (vecchi passi + nuovi), mai scritture dirette (§1.17).
 * «annulla» col piano aperto = lascia perdere il piano (per l'ultima modifica si riscrive «annulla» dopo). null = non è una risposta al piano. */
const YES_BUT=/^(?:s[iì]|ok|okay|va bene|certo|esatto)(?=[\s,.!])[\s,.!]*(?:ma|pero|però|invece|anzi|solo|soltanto|tranne|non)(?=\s)\s*/i
/** un «sì» con un «ma/però/tranne/non/solo/lascia…» da qualche parte non è un sì pulito (vale per il «sì» letto dal modello) */
const YES_HEDGED=/\b(?:ma|pero|però|tranne|non|solo|soltanto|lascia\w*|invece|anzi|eccetto|senza|meno|escluso|esclusa|esclusi|salvo|fuorche|fuorché|a parte)\b/
/** «annulla», «no annulla tutto», «torna indietro», «torna come prima», «ripristina», «lascia perdere, annulla» (forma piana) */
const UNDO_ANY=/(?:^|\s)(?:no\s+)?(?:annull\w*(?:\s+\w+){0,3}|torna(?:re)?\s+indietro|torna\s+come\s+prima|rimetti\s+(?:tutto\s+)?come\s+(?:prima|era)|ripristina(?:\s+tutto)?|disfa\w*)$/
function answerPlan(state:AskPlan,text:string,snap0:Snapshot,o:{forced?:'yes'|'no',voice?:boolean}={}):PlanResult|null{
 const snap:Snapshot=state.at?{...snap0,history:snap0.history.filter(h=>h.at<state.at!)}:snap0 // A21: il vocale del piano non deve cambiare i Menu al «sì»
 const t=text.trim(),prev=state.prev??IDLE
 if(!o.forced&&/^(?:tutti|tutte|tutti e due|tutte e due|entrambi|entrambe|insieme)$/.test(plain(t)))return fixed(R3.PLAN_YES_OR_NO,state,snap) // R2-M3
 if(!o.forced&&UNDO_ANY.test(plain(t)))return fixed(R.join([R3.PLAN_DROPPED,R3.UNDO_AFTER_PLAN]),prev,snap) // «annulla», «annulla tutto», «torna indietro»…
 // rev. 6 A10: «solo la 2», «la 3 no», «tutte tranne la 3», «sì ma senza la 2»: piano ridotto, da confermare (mai buttato, mai i passi esclusi al «sì»)
 if(!o.forced){const sel=planSelection(plain(t),state.steps.length);if(sel==='out')return fixed(R3.PLAN_YES_OR_NO,state,snap);if(sel){const keep=state.steps.filter((_,i)=>sel.has(i));if(!keep.length)return fixed(R3.PLAN_DROPPED,prev,snap);if(keep.length===state.steps.length)return fixed(R3.PLAN_YES_OR_NO,state,snap);const r=plan(prev,keep,snap);return{...r,reply:R.join([R3.planReduced(keep.length,state.steps.length),r.reply])}}}
 const yb=YES_BUT.exec(t);if(yb){const after=t.slice(yb[0].length);if(shortAnswer(plain(after))?.kind==='no'&&!o.forced)return fixed(R3.PLAN_DROPPED,prev,snap);return null} // «sì anzi no» = no; «sì ma…» = non un sì
 const raw=segment(t,{voice:o.voice});let pieces=raw.filter(p=>!CHIT.test(plain(p)));let a=o.forced?{kind:o.forced}:shortAnswer(plain(pieces[0]??t))
 if(!a&&!o.forced&&raw.length>1&&pieces.length<raw.length&&/^(?:ok|okay|va bene|perfetto|benissimo|certo|esatto|d accordo|daccordo)[!.]*$/.test(plain(raw[0]!)))a={kind:'yes'},pieces=[raw[0]!,...pieces] // rev. 9 A5: «ok, togli anche X» = sì + resto (come «sì, togli anche X»)
 if(!a&&!YES_HEDGED.test(plain(t))){const w=readRules(t,snap,IDLE);if(w&&(w.kind==='yes'||w.kind==='no'))a={kind:w.kind}} // «ok sì», «ok fallo» (A18)
 if(!o.forced&&deferred(t))return fixed(R3.PLAN_KEPT,state,snap) // rev. v251 B1: «fallo dopo», «procedi domani»: il piano resta aperto, niente scritture
 if(!a&&!o.forced&&consentOnly(t))a={kind:'yes'},pieces=[t] // 08/11 (Manuel a voce: «Ok, fai quello che ti ho chiesto prima, sì», «procedi, fai tutto»): consenso esplicito al piano mostrato
 if(a&&a.kind!=='yes'&&a.kind!=='no')return fixed(R3.PLAN_YES_OR_NO,state,snap) // «1», «2», «insieme»: non è una risposta al piano (e sotto non c'è niente da numerare)
 if(!a)return null
 if(a.kind==='yes'&&hasDefer(t))return fixed(R3.PLAN_KEPT,state,snap) // rev. v251 (2): «sì quando ho finito», «domani» letto «sì» dal modello: il piano resta, niente scritture
 const rest=pieces.slice(1);let unread:string|null=null,undoSkipped=false
 const readRest=(i:number,s:State,sn:Snapshot)=>{const p=rest[i]!;if(UNDO_ANY.test(plain(p))){undoSkipped=true;return 'skip' as const}const r=readRules(p,sn,s);if(!r||r.kind==='other'){unread=p;return 'skip' as const}return r}
 const tailNotes=()=>[unread?R3.restUnread(unread):null,undoSkipped?R3.UNDO_AFTER_PLAN:null]
 if(a.kind==='no'){const base=SURVIVE.has(prev.kind)||prev.kind==='propose'?prev:IDLE // la domanda su prezzo/sottomenu e la proposta sotto il piano restano (il v2 le ripete in coda)
  // senza resto: se sotto c'è una domanda su prezzo/sottomenu, il v2 la ripete davanti a un «sì» che non le risponde (§7.22): così torna col testo giusto
  const done=rest.length?fold(base,snap,rest.length,readRest)??fixed('',base,snap):base.kind===IDLE.kind?fixed('',base,snap):fixed('',base,snap)
  if(o.voice&&rest.length&&done.actions.length)return plan(base,restIntents(rest,snap),snap) // dal vocale: il resto è un piano nuovo
  return{...done,reply:R.join([R3.PLAN_DROPPED,done.reply,...tailNotes()])}}
 const steps=state.steps.map(asRules)
 if(o.voice&&rest.length)return plan(prev,[...state.steps,...restIntents(rest,snap)],snap) // «sì e togli anche X» a voce: piano esteso, da confermare
 const f=fold(prev,snap,steps.length+rest.length,(i,s,sn)=>i<steps.length?steps[i]!:readRest(i-steps.length,s,sn))
 const done=f??fold(prev,snap,steps.length,i=>steps[i]!)??fixed(R3.PLAN_DROPPED,IDLE,snap)
 const lp=steps.length>1&&done.actions.length?lastPlanOf(steps,snap):undefined // 08/11: per «volevo fare solo la 1 e la 3»
 return{...done,reply:R.join([done.reply,...tailNotes()]),...(lp?{lastPlan:lp}:{})}}
/** 08/11: consenso esplicito al piano mostrato («procedi», «fai tutto», «fai quello che ti ho chiesto prima», «vai pure») */
const CONSENT=/\b(?:procedi(?:\s+pure)?|prosegui|vai(?:\s+pure)?|fai\s+tutto|fallo|falla|falli|fai\s+pure|esegui|fai\s+(?:quello|quel(?:lo)?\s+che|cio)\s*(?:che\s+)?ti\s+(?:ho|avevo)\s+(?:chiesto|detto)(?:\s+prima)?|fai\s+come\s+ti\s+(?:ho|avevo)\s+detto|confermo(?:\s+tutto)?|scrivi\s+tutto)\b/g
/** il messaggio è SOLO consenso (più cortesia, «sì», «ok»): niente richieste nuove dentro */
export function consentOnly(t:string):boolean{const p=plain(t);if(!CONSENT.test(p)){CONSENT.lastIndex=0;return false};CONSENT.lastIndex=0
 const rest=p.replace(CONSENT,' ').split(' ').filter(w=>w&&!/^(?:s[iì]|ok|okay|dai|pure|prima|tutto|allora|va|bene|perfetto|grazie|e|poi|quindi|certo|esatto|adesso|ora|subito|per|favore)$/.test(w));CONSENT.lastIndex=0
 return !rest.length}
/** rev. v251 B1: rinvio («dopo», «domani», «più tardi», «stasera», «aspetta»…) detto insieme a un consenso/sì: non è un sì */
const DEFER=/\b(?:dopo|domani|domattina|piu\s+tardi|tardi|stasera|stanotte|stamattina|fra\s+poco|tra\s+poco|(?:fra|tra)\s+(?:un|una|mezz|mezzo|mezza|\d+|due|tre|cinque|dieci|venti|quindici)\s*(?:po|attimo|ora|ore|minut\w*|oretta)?|mezz\s*ora|piu\s+avanti|aspetta|aspettiamo|aspetto|non\s+ancora|non\s+ora|non\s+adesso|quando|appena|alle\s+\d+|all\s+una|a\s+fine\s+(?:servizio|turno|serata|pranzo|cena|giornata)|a\s+chiusura|lunedi|martedi|mercoledi|giovedi|venerdi|sabato|domenica)\b/
export const deferred=(t:string)=>{const p=plain(t);if(!DEFER.test(p))return false;const r=CONSENT.test(p)||/^(?:s[iì]|ok|okay|va bene|certo|vai|fallo|falla|falli)\b/.test(p);CONSENT.lastIndex=0;return r}
/** rev. v251 (2): un rinvio nel messaggio blocca SEMPRE l'esecuzione del piano, anche se il «sì» l'ha letto il modello o non c'è parola di consenso */
export const hasDefer=(t:string)=>DEFER.test(plain(t))
export const hasConsent=(t:string)=>{const r=CONSENT.test(plain(t));CONSENT.lastIndex=0;return r}
/** chiave di un passo per capire se il piano ricostruito è quello già mostrato (nomi risolti sulla carta) */
/** nome di un piatto nuovo come chiave: senza prezzo in coda, articolo e parola del genere («un panino vegetariano a 9 euro» = «vegetariano a 9») */
const newKey=(n:string)=>plain(n).replace(/\s+(?:a\s+)?\d+(?:[.,]\d{1,2})?\s*(?:euro|eur)?$/,'').replace(/^(?:(?:un|uno|una|il|lo|la|i|gli|le|l)\s+)?(?:(?:panin[oi]|pizz[ae]|pins[ae]|burger|piatto)\s+)?/,'')
function stepKey(s0:Intent,snap:Snapshot):string{const s=s0 as any,nm=(n:string)=>{const r=R3.resolveDish(n,snap);return plain(r.name??n)}
 return [s.kind,s.name?nm(s.name):'',...(s.names??[]).map(nm),...(s.out??[]).map(nm),...(s.in??[]).map(plain),...((s.lists??[]) as any[]).flatMap(l=>[plain(l.section??''),...(l.names??[]).map(newKey)]),s.price??'',s.available??'',s.section??''].join('|')}
/** rev. 6 A10: quali passi del piano tenere secondo la risposta; null = non è una selezione. Numeri fuori dal piano → null (poi «solo sì o no») */
export function planSelection(p:string,n:number):Set<number>|'out'|null{
 const NUMS='((?:\\d+)(?:\\s*(?:,|e|ed)\\s*(?:la\\s+|il\\s+|le\\s+|i\\s+)?\\d+)*)',ART='(?:la|il|le|i|lo)?\\s*',nums=(s:string)=>s.match(/\d+/g)!.map(Number)
 const only=p.match(new RegExp('^(?:s[iì]\\s*,?\\s*)?(?:ma\\s+)?(?:solo|soltanto|fai\\s+solo|fammi\\s+solo|solamente)\\s+'+ART+NUMS+'$'))
 const allBut=p.match(new RegExp('^(?:s[iì]\\s*,?\\s*)?(?:ma\\s+)?(?:tutt[eio]|tutto)?\\s*(?:tranne|meno|eccetto|escluso|esclusa|esclusi|a\\s+parte|senza)\\s+'+ART+NUMS+'$'))
 const noN=p.match(new RegExp('^(?:s[iì]\\s*,?\\s*)?(?:ma\\s+)?(?:no\\s+|non\\s+)?'+ART+NUMS+'\\s+no$'))??p.match(new RegExp('^(?:s[iì]\\s*,?\\s*)?(?:ma\\s+)?(?:no|non)\\s+'+ART+NUMS+'$'))
 const plainSel=p.match(new RegExp('^(?:s[iì]\\s*,?\\s*)?(?:fai|fammi|va bene|ok|dai)?\\s*'+ART+'(\\d+(?:\\s*(?:,|e|ed)\\s*(?:la\\s+|il\\s+|le\\s+|i\\s+)?\\d+)+)$')) // 07/11 (rev. C-A4): «1 e 3», «fai la 1 e la 3» (due o più numeri)
 const m=only??allBut??noN??plainSel;if(!m)return null;const ks=nums(m[1]!);if(ks.some(k=>k<1||k>n))return 'out'
 const set=new Set<number>();if(only||m===plainSel){for(const k of ks)set.add(k-1)}else{for(let i=0;i<n;i++)if(!ks.includes(i+1))set.add(i)}
 return set}
/** schede dei pezzi restanti lette dalle regole da stato vuoto (per un piano nuovo); ciò che non si legge diventa `other` e il piano lo dirà */
const restIntents=(rest:string[],snap:Snapshot):Intent[]=>rest.map(p=>readRules(p,snap,IDLE)??{kind:'other',text:p,confidence:0,source:'rules'} as Intent)

/** Turno dalle sole regole: risposta al piano aperto, pezzi del segmentatore, oppure il messaggio intero. null = serve Haiku.
 * `voice`: trascrizione di un vocale → con più pezzi si mostra il piano e si aspetta il «sì» (§1.17), mai scritture dirette. */
export function rulesTurn(state:State3,text:string,snap:Snapshot,o:{voice?:boolean}={}):PlanResult|null{
 if(state.kind==='ask_plan'){const r=answerPlan(state,text,snap,{voice:o.voice});if(r)return r
  // 08/11 (Manuel a voce: «Anzi prima dimmi quanto costa il doppio» col piano aperto): una domanda di lettura si risponde e il piano RESTA aperto
  // rev. v251: solo un rinvio («non ora», «aspetta che finisco il servizio», «domani»), senza richieste né piatti: il piano resta da parte (mai «Lascio stare»)
  {const p=plain(text);if(hasDefer(text)&&!startsRequest(text)&&!/\b(?:togli\w*|mett\w*|cambi\w*|aggiung\w*|elimin\w*|svuot\w*|mand\w*|rinomin\w*|spost\w*|finit\w*)\b/.test(p)&&!snap.items.some(i=>plain(i.name).length>=4&&(' '+p+' ').includes(' '+plain(i.name)+' ')))return fixed(R3.PLAN_KEPT,state,snap)}
  const q=readRules(text,snap,IDLE);if(q&&q.kind==='ask_info'){const prev=state.prev??IDLE,r1=fold(prev,snap,1,()=>q)!;return{...r1,actions:[],state,reply:R.join([r1.reply,R3.planStill(state.steps.length)])}}}
 // 08/11 (Manuel a voce: «No scherzo volevo fare solo la 1 e la 3» subito dopo il «sì» al piano): i passi NON voluti si rimettono com'erano (con conferma)
 if(FREE(state)&&snap.lastPlan&&snap.now-snap.lastPlan.at<=10*60*1000){const r=revertSelection(state as State,text,snap);if(r)return r}
 // 08/11 (Manuel: «Ok» dopo una scrittura, senza niente in sospeso → «È già scritto…»): risposta minima
 if(FREE(state)&&/^(?:ok|okay|ok ok|perfetto|ottimo|va bene|benissimo|ok perfetto|perfetto ok)[.!]*$/.test(plain(text))&&snap.lastWriteAt!==undefined&&snap.now-snap.lastWriteAt<=10*60*1000){const last=lastBotText(snap);if(!last||!/\?|Rispondi/.test(last))return fixed(R3.OK_ACK,state as State,snap)}
 // P3 (test di Manuel): un «sì» a vuoto dopo una risposta senza domande e senza un elenco appena scritto → «Non c’è niente da confermare» (il v2 riparlerebbe dell'ultimo elenco, anche vecchio)
 if(!o.voice&&FREE(state as State3)&&/^(?:s[iì]|ok|okay|va bene|certo|esatto)[.!]*$/.test(plain(text))){const last=lastBotText(snap);if(last&&!/\?|\(nuovo\)|Non li ho ancora|Rispondi|Attenzione|aggiornato/.test(last))return fixed(R.NOTHING_PENDING,state as State,snap)}
 const out=withPlanOpen(state,snap.now,st=>{
  // rev. 8 A10: «elimina il menu X» rimandato tale e quale mentre è aperta «svuoto o elimino?» = doppione: si ripete la domanda
  if(st.kind==='ask_menu'&&parkedMode(st)==='delete_menu'){const w0=readRules(text,snap,IDLE);if(w0&&w0.kind==='delete_menu')return fixed('',st,snap)}
  let pieces=segment(text,{voice:o.voice})
  if(pieces.filter(p=>!CHIT.test(plain(p))).length>MAX_STEPS)return fixed(R3.TOO_MANY,st,snap) // il tetto non conta il «ciao» (R1-M6)
  const whole=readRules(text,snap,st)
  if(pieces.length>1&&o.voice&&isAsk(st)&&(DECAY.has(st.kind)||st.kind==='ask_pdf')){const a0=shortAnswer(plain(pieces[0]!))??(()=>{const w=readRules(pieces[0]!,snap,st);return w&&ANSWERS.has(w.kind)?w:null})()
   if(a0){const r1=fold(st,snap,1,()=>a0 as Intent)!;if(r1.actions.length||r1.pdf||!isAsk(r1.state)){const rest=pieces.slice(1).filter(p=>!CHIT.test(plain(p)));const sn1=advance(snap,r1 as any);const base=FREE(r1.state as State3)?IDLE:r1.state as State
     if(!rest.length)return r1;const pr=plan(base,restIntents(rest,sn1),sn1);return{...pr,actions:r1.actions,reply:R.join([r1.reply,pr.reply]),...(r1.pdf?{pdf:r1.pdf}:{}),...(r1.ctxMenuId?{ctxMenuId:r1.ctxMenuId}:{}),learn:r1.learn}}}} // A20: «uno e mandami il menu cena» a voce con «quale Tagliata?» aperta
  if(pieces.length>1){const read:Intent[]=[],intents:Intent[]=[]
   const unread:string[]=[],noEff=new Set<number>()
   // A15: lo stesso pezzo ripetuto («togli la caprese e togli la caprese») vale una volta; A4: «sì/no» in testa senza niente aperto è cortesia
   {const seen=new Set<string>();pieces=pieces.filter((p,i)=>{const f=plain(p);if(seen.has(f))return false;seen.add(f);return !(i===0&&FREE(st)&&/^(?:s[iì]|no|no no|s[iì] s[iì])$/.test(f))});if(pieces.length===1)return fold(st,snap,1,()=>readRules(pieces[0]!,snap,st)??{kind:'other',text,confidence:0,source:'rules'})}
   // §1.18 prima della piega (06/11, vocale di Ale): i pezzi letti a secco che dicono due cose diverse sullo stesso piatto («bruschetta a 7 … bruschetta a 8»)
   // si saltano e si nominano in coda; gli altri pezzi vanno avanti (prima la piega si fermava e buttava tutto)
   const prelim=pieces.map(p=>CHIT.test(plain(p))?null:readRules(p,snap,st)),idx=prelim.map((r,i)=>r&&r.kind!=='other'?i:-1).filter(i=>i>=0)
   const pc=planConflicts(idx.map(i=>prelim[i]!),snap),skipped=new Set(pc.dropped.map(k=>idx[k]!)),cNotes=pc.notes
   // rev. 6 B3: «svuota i primi» + «metti A, B» (stesso sottomenu o senza) = UN elenco che sostituisce (mai l'elenco scritto prima e lo svuota che lo cancella dopo)
   const merged=new Map<number,Intent>();for(let i=0;i+1<pieces.length;i++){const a=prelim[i],b=prelim[i+1];if(!a||!b||a.kind!=='clear'||!Array.isArray(a.sections)||a.sections.length!==1||b.kind!=='list'||b.replace||skipped.has(i)||skipped.has(i+1))continue
    const sec=a.sections[0]!;if(!b.lists.every(l=>!l.section||plain(l.section)===plain(sec)))continue;if(a.menu&&b.menu&&JSON.stringify(a.menu)!==JSON.stringify(b.menu))continue
    merged.set(i,{...b,replace:true,menu:b.menu??a.menu,lists:b.lists.map(l=>({...l,section:l.section??sec}))} as Intent);skipped.add(i+1);i++}
   const noted=(r:PlanResult|null)=>r&&cNotes.length?{...r,reply:R3.addNote(r.reply,cNotes.join('\n\n'))}:r
   if(cNotes.length&&skipped.size===idx.length)return fixed(R.join(cNotes),st,snap) // tutti i pezzi in conflitto: solo la domanda
   const f=noted(fold(st,snap,pieces.length,(i,s,sn)=>{const p=pieces[i]!;if(CHIT.test(plain(p))||skipped.has(i))return 'skip'
    const r=merged.get(i)??readRules(p,sn,s);if(!r||r.kind==='other'){unread.push(p);return null}
    read[i]=r;return r},{strict:true,onNoEffect:i=>{delete read[i];noEff.add(i)},intents,pieceText:i=>pieces[i]}))
   // i pezzi dopo uno stop della piega (pezzo senza effetto, «annulla») si leggono a secco: l'intero non può «vincere» su ciò che non ha visto
   pieces.forEach((p,i)=>{if(read[i]===undefined&&!noEff.has(i)&&!CHIT.test(plain(p))){const r=readRules(p,snap,IDLE);if(r&&r.kind!=='other')read[i]=r;else unread.push(p)}})
   const ps=read.filter(Boolean)
   // «nei dolci metti tiramisù a 5 e il fritto misto a 15»: un pezzo-prezzo dopo un elenco vale solo se il nome è ESATTAMENTE un piatto in carta
   // (altrimenti è un piatto nuovo col prezzo, da leggere per intero: mai cambiare il prezzo di un piatto solo simile)
   // «nei dolci metti tiramisù a 5 e il fritto misto a 15»: dopo un elenco, un prezzo con nome non esatto = piatto nuovo col prezzo (lettura intera);
   // ma con un separatore forte (a capo, «;», punto, «poi») e un nome che è parte di un piatto in carta («…patate lesse⏎la tagliata a 22») è una richiesta a sé (06/11)
   const strongSep=(i:number)=>{const before=text.slice(0,text.indexOf(pieces[i]!,i?text.indexOf(pieces[i-1]!)+pieces[i-1]!.length:0));return /[\n;.]\s*$|\bpoi\s*$|\binoltre\s*$/.test(before.slice(-12))}
   const badPrice=read.some((r,i)=>r?.kind==='price'&&read.slice(0,i).some(x=>x?.kind==='list')&&!snap.items.some(it=>sameName(it.name,(r as any).name))&&!(strongSep(i)&&snap.items.some(it=>plain(it.name).includes(plain((r as any).name)))))
   // «incompleto» = un pezzo non letto o senza effetto che era una RICHIESTA (verbo) o nomina un piatto: solo quelli contano contro «elimina/svuota» intero
   const incompletePieces=[...unread,...[...noEff].map(i=>pieces[i]!)]
   const complete=!incompletePieces.some(p=>startsRequest(p)||snap.items.some(it=>plain(p).includes(plain(it.name))))
   // rev. 6/7 (vocali): se la piega si ferma su un pezzo letto ma senza effetto (nome non trovato dal v2, es. «la pizza margherita è finita»), a voce vale il
   // piano dalle schede lette a secco: lì i nomi si risolvono sulla carta (resolveDish) e ciò che manca si dice; mai «non ho capito» su pezzi letti
   if(!f&&o.voice&&!badPrice&&idx.length&&pieces.every((p,i)=>CHIT.test(plain(p))||skipped.has(i)||(prelim[i]&&prelim[i]!.kind!=='other'))){const steps=pieces.map((p,i)=>CHIT.test(plain(p))||skipped.has(i)?null:(merged.get(i)??prelim[i]!)).filter((x):x is Intent=>!!x);if(steps.length)return noted(plan(st,steps,snap))} // solo se OGNI pezzo è letto: un pezzo non letto → modello
   if(f&&!badPrice&&(cNotes.length||!(whole&&wholeWins(whole,ps,st,snap,complete))))return o.voice&&f.steps>1&&intents.length>=1?noted((()=>{const pr=plan(st,intents,snap);return f.notes?.length?{...pr,reply:R3.addNote(pr.reply,f.notes.join('\n\n'))}:pr})())!:f // vocale misto → sempre piano (§1.17); le note della piega (annulla, domanda informativa, Menu eliminato) restano (B9)
   if(badPrice)return whole&&whole.kind==='list'&&ps.every(p=>p.kind==='list'||p.kind==='price')?(o.voice?plan(st,[whole],snap):fold(st,snap,1,()=>whole)):null // «tiramisù a 5 e il fritto misto a 15»: piatti nuovi (lettura intera), mai senza piano a voce, mai «elimina» che inghiotte
   // un pezzo che non si legge ma nomina un piatto in carta («niente più caprese, …»): l'intero non può perderlo → decide Haiku
   if(!ps.length&&whole&&whole.kind!=='other')return o.voice?plan(st,[whole],snap):fold(st,snap,1,()=>whole)! // nessun pezzo letto dalle regole (es. «ok rimetti whisky» tagliato dopo la cortesia): vale la lettura intera, come a un pezzo solo
   if(whole&&unread.some(p=>startsRequest(p)&&!snap.items.some(it=>plain(p).includes(plain(it.name))||plain(it.name).includes(plain(p)))))return null // «…e mandamelo»: una richiesta non letta che non nomina nessun piatto non può finire in un nome (A24)
   if(whole&&unread.length){const named=snap.items.filter(it=>unread.some(p=>plain(p).includes(plain(it.name)))).map(it=>it.name)
    const wn=[...((whole as any).names??[]),...((whole as any).out??[]),...((whole as any).in??[]),...(((whole as any).lists??[]) as any[]).flatMap(l=>l.names??[]),(whole as any).name].filter((x:unknown):x is string=>typeof x==='string')
    if(named.some(n=>!wn.some(w=>sameName(w,n)||plain(w).includes(plain(n)))))return null}
   // pezzi non tutti leggibili (o uno senza effetto): l'intero vale solo se copre davvero tutta la frase; altrimenti decide Haiku,
   // mai la lettura greedy del v2 che perderebbe una richiesta («togli la lasagna e mandami il menu» → solo PDF) né la cortesia («ok perfetto, adesso togli…»)
   if(!(whole&&wholeWins(whole,ps,st,snap,complete)))return null
   return o.voice?plan(st,[whole],snap):fold(st,snap,1,()=>whole)} // a voce, con più pezzi, anche l'intero passa dal piano (§1.17)
  // «svuotare o eliminare?»: solo «svuota», «elimina», «no», «1»/«2» rispondono; «cena», «il menu cena», un Menu nominato non scelgono «svuota» (il lettore v2 lo farebbe)
  if(whole&&st.kind==='ask_menu'&&parkedMode(st)==='delete_menu'&&(whole.kind==='number'||whole.kind==='all')&&!startsRequest(text)&&!/^(?:1|2|uno|due|la prima|la seconda|il primo|il secondo)$/.test(plain(text)))return fixed('',st,snap)
  // «quale Menu?» (svuota un sottomenu) + «svuota quelli della cena» / «quelli del giorno»: è la scelta del Menu, non «svuota tutta la Cena»
  if(whole&&st.kind==='ask_menu'&&parkedMode(st)!=='delete_menu'&&whole.kind==='clear'&&whole.sections==='all'&&whole.menu&&'id' in whole.menu&&st.options.includes(whole.menu.id)&&/\b(?:quell[io]|quest[io])\b/.test(plain(text))){const n=st.options.indexOf(whole.menu.id)+1;return fold(st,snap,1,()=>({kind:'number',n,confidence:1,source:'rules'}))}
  // un messaggio solo che comincia una richiesta mentre è aperta «quale Menu?»/«quale piatto?»: comando, non risposta («mandami il menu cena» non sceglie «svuota»)
  if(whole&&(st.kind==='ask_menu'||st.kind==='ask_dish')&&startsRequest(text)&&(whole.kind==='number'||whole.kind==='all')){const w2=readRules(text,snap,under(st));if(w2&&w2.kind!=='other'){const r=fold(under(st),snap,1,()=>w2)!;const inh=inherited(st,snap);return inh?{...r,pending:[...r.pending,inh]}:r}}
  return whole?fold(st,snap,1,()=>whole):null})
 // rev. 7 A8/B3: «Non trovo il piatto» / «Non lo trovo fra i piatti tolti» dalle regole, a bot libero = le regole non hanno letto davvero: decide il modello
 if(out&&(FREE(state)||state.kind==='ask_plan')&&!out.actions.length&&!out.pdf&&!out.undo&&/^\*Non trovo (?:il piatto|i piatti)\*|^\*Non lo trovo fra i piatti tolti\*/m.test(out.reply))return{...out,toModel:true} // rev. v251: anche col piano aperto («vai col doppio a 13»: «vai col doppio» non è un piatto) // il route chiede al modello; se nemmeno lui legge, resta questa risposta (più utile di «Non ho capito»)
 return out}

/** «volevo fare solo la 1 e la 3», «solo la 2», «la 3 no» detti DOPO che il piano è stato scritto: un'intenzione `plan_revert` (sempre con conferma) per i passi esclusi */
function revertSelection(state:State,text:string,snap:Snapshot):PlanResult|null{
 const lp=snap.lastPlan!,n=lp.steps.length,p0=plain(text).replace(/^(?:(?:no|scherzo|scusa|scusami|aspetta|anzi|ops|ah|eh|guarda|ma)\s+)+/,'')
 const m=p0.match(/^(?:(?:io\s+)?(?:volevo|intendevo|dovevi|ti\s+avevo\s+detto\s+di|era\s+da|bastava|andavano|andava)\s+(?:fare\s+|farne\s+|fare\s+solo\s+)?)?((?:solo|soltanto|solamente)\s+.+|tutt[eio]\s+(?:tranne|meno|eccetto)\s+.+|.+\s+no)$/)
 if(!m)return null
 const sel=planSelection(m[1]!.replace(/^(?:solo|soltanto|solamente)\s+(?:fare\s+)?/,'solo '),n);if(!sel||sel==='out')return null
 const drop=lp.steps.filter((_,i)=>!sel.has(i));if(!drop.length)return fixed(R.NOTHING_TO_DO,state,snap)
 const ok=drop.filter(x=>x.undo.length),no=drop.filter(x=>!x.undo.length)
 if(!ok.length)return fixed(R3.revertByUndo(no.map(x=>x.line)),state,snap)
 const it:Intent={kind:'plan_revert',actions:ok.flatMap(x=>x.undo),lines:ok.map(x=>x.back),confidence:1,source:'rules'} as Intent
 const r=fold(state,snap,1,()=>it)!;return no.length?{...r,reply:R3.addNote(r.reply,R3.revertByUndo(no.map(x=>x.line)))}:r}
/** 08/11: passi del piano appena scritto, ognuno con le azioni che lo disfano (valori di prima): solo prezzo, finito/disponibile, nome e sottomenu */
function lastPlanOf(steps:Intent[],snap:Snapshot):import('../bot-v2/types.js').LastPlan|undefined{
 const out:import('../bot-v2/types.js').LastPlan['steps']=[]
 for(const s of steps){let r:StepResult;try{r=step(IDLE,s,snap)}catch{return undefined}
  const undo:MenuAction[]=[],back:string[]=[];let ok=r.actions.length>0
  for(const a of r.actions){const x=a as any,it=snap.items.find(i=>i.id===x.id);if(!it){ok=false;break}
   if(a.kind==='price'){undo.push({kind:'price',id:it.id,price:Number(it.price)} as MenuAction);back.push('*'+it.name+'* di nuovo '+eur(Number(it.price)))}
   else if(a.kind==='available'){undo.push({kind:'available',id:it.id,value:it.available!==false} as MenuAction);back.push('*'+it.name+'* '+(it.available!==false?'di nuovo disponibile':'di nuovo finito'))}
   else if(a.kind==='rename'){undo.push({kind:'rename',id:it.id,name:it.name} as MenuAction);back.push('*'+x.name+'* torna *'+it.name+'*')}
   else if(a.kind==='move'&&it.sectionId){undo.push({kind:'move',id:it.id,sectionId:it.sectionId} as MenuAction);back.push('*'+it.name+'* di nuovo '+R.withArticle(it.section??'','in',true))}
   else{ok=false;break}}
  out.push({line:R3.describeIntent(s,snap),undo:ok?undo:[],back:back.join(', ')})}
 return{at:snap.now,steps:out}}
/** Copertura (06/11, contabilità delle richieste): ogni pezzo del messaggio che COMINCIA una richiesta deve essere coperto da almeno un passo letto dal
 * modello, per genere (il verbo del pezzo ↔ il kind del passo) o per nome (un nome del passo compare nel pezzo). Un pezzo scoperto è una richiesta che
 * il modello ha fuso o perso: non si inventa e non si tace, si dice («La parte «…» non l’ho capita»). Conservativo: verbo sconosciuto = coperto. */
const KIND_OF:[RegExp,string[]][]=[
 [/\b(?:mand\w*|invi\w*|stamp\w*|fammi\s+(?:vedere|avere)|pdf)\b/,['pdf']],
 [/\b(?:finit\w*|esaurit\w*|terminat\w*|tornat\w*|disponibil\w*)\b/,['availability']],
 [/\bsvuot\w*/,['clear','list','delete_menu']],
 [/\b(?:elimin\w*|cancell\w*)/,['delete_menu','remove','clear']],
 [/\b(?:togli\w*|toglie\w*|lev[aio]\w*|rimuov\w*|nascond\w*|segn\w*)/,['remove','swap','clear','list','availability']],
 [/\b(?:mett\w*|inser\w*|aggiung\w*|rimett\w*|riaggiung\w*|riattiv\w*)/,['list','swap','restore','availability','price','formula_price']],
 [/\b(?:sostitu\w*|cambi\w*|rinomin\w*|chiamal\w*|chiamarl\w*)/,['swap','list','price','rename','rename_group','formula_price']],
 [/\b(?:aument\w*|alz\w*|abbass\w*|diminu\w*)|\ba\s+\d/,['price','formula_price','list']],
 [/\b(?:dimmi|dicci|quanto|quali|cosa\s+c|c\s?[eé]\b|ci\s+sono)/,['ask_info']],
 [/\bannull\w*/,['undo']],
 [/^(?:niente|basta|via|stop|non\s+(?:c\s?[eé]|abbiamo|ho|facciamo))\b/,['remove','availability','clear']],
 [/\bspost\w*/,['move_recent','correction','menu_order']]]
const stepNames=(s:Intent):string[]=>{const x=s as any;return [x.name,...(x.names??[]),...(x.out??[]),...(x.in??[]),...(x.keep??[]),...(Array.isArray(x.sections)?x.sections:[]),...(((x.lists??[]) as any[]).flatMap(l=>[...(l.names??[]),l.section]))].filter((n:unknown):n is string=>typeof n==='string'&&!!n)}
const sigWords=(t:string)=>new Set(plain(t).split(' ').filter(w=>w.length>=4))
export function uncovered(pieces:string[],steps:Intent[],_snap:Snapshot):string[]{
 if(pieces.length<2)return []
 const req=pieces.filter(p=>startsRequest(p)&&!CHIT.test(plain(p))),used=new Set<number>(),real=steps.map((s,i)=>[s,i] as const).filter(([s])=>s.kind!=='other')
 const classesOf=(p:string)=>KIND_OF.filter(([rx])=>rx.test(plain(p))).flatMap(([,ks])=>ks)
 const byName=(p:string,s:Intent)=>{const f=plain(p),pw=sigWords(p);return stepNames(s).some(n=>f.includes(plain(n))||[...sigWords(n)].some(w=>pw.has(w)))}
 const lost:string[]=[],pending:string[]=[]
 // B5 (rev. 7 A2): ogni passo copre fino a N pezzi, N = quanti nomi porta (elenco, togli, sostituzione), sempre per nome; per genere un pezzo solo
 const cap=(s:Intent)=>{const x=s as any;const n=s.kind==='list'?x.lists.reduce((a:number,l:any)=>a+(l.names?.length??0),0):s.kind==='remove'?x.names.length:s.kind==='swap'?x.out.length+x.in.length:1;return Math.max(1,n)}
 const cnt=new Map<number,number>(),free=(i:number,s:Intent)=>(cnt.get(i)??0)<cap(s),take=(i:number)=>cnt.set(i,(cnt.get(i)??0)+1)
 for(const p of req){const hit=real.find(([s,i])=>free(i,s)&&byName(p,s));if(hit){take(hit[1]);continue}pending.push(p)}
 const enough=real.length>=req.length
 for(const p of pending){const cl=classesOf(p);if(!cl.length)continue
  const hit=real.find(([s,i])=>!used.has(i)&&!cnt.has(i)&&cl.includes(s.kind)&&(enough||!stepNames(s).length));if(hit){used.add(hit[1]);take(hit[1]);continue}
  lost.push(p)}
 return lost}

const PDF_WORDS=/\b(?:mand\w*|invi\w*|stamp\w*|pdf|fammi\s+(?:vedere|avere)|dammi|mostra\w*|vedere)\b/
/** Turno col piano letto da Haiku: un passo → `step()` del v2 (con le sue conferme §7.25); più passi → domanda numerata, si fa tutto al «sì» (§1.17). */
export function haikuTurn(state:State3,text:string,steps0:Intent[],snap:Snapshot,o:{voice?:boolean}={}):PlanResult{
 let steps=steps0.length?steps0:[{kind:'other',text,confidence:0,source:'haiku'} as Intent] // rev. v251: zero passi dal modello = non letto (prima: crash su first.confidence)
 if(FREE(state)&&steps.length>1&&steps.some(s=>s.kind!=='yes'&&s.kind!=='no'))steps=steps.filter(s=>s.kind!=='yes'&&s.kind!=='no') // rev. 7 A7: a bot libero un «sì» del modello non è un passo
 if(state.kind==='ask_plan'){const first=steps[0]!,prev=state.prev??IDLE,p=plain(text),sure=first.confidence>=0.8&&!YES_BUT.test(text.trim())&&!(first.kind==='yes'&&YES_HEDGED.test(p))
  // «sì» / «sì, e …» letti dal modello: il piano si conferma (da solo) o si estende (da confermare, i passi nuovi vengono dal modello); «no» / «no, …»: si scarta
  if(steps.some(x=>x.kind==='undo'))return fixed(R.join([R3.PLAN_DROPPED,R3.UNDO_AFTER_PLAN]),prev,snap)
  if(steps.length===1&&['number','all','join','split','as_written'].includes(first.kind))return fixed(R3.PLAN_YES_OR_NO,state,snap)
  if(deferred(text))return fixed(R3.PLAN_KEPT,state,snap) // rev. v251 B1: «fallo dopo», «procedi più tardi»: mai un sì; il piano resta aperto
  // 08/11 (Manuel a voce: «anzi prima dimmi quanto costa il doppio»): domanda di lettura → si risponde, il piano resta aperto
  if(steps.length===1&&first.kind==='ask_info'&&first.confidence>=0.8){const r1=fold(prev,snap,1,()=>first)!;return{...r1,actions:[],state,reply:R.join([r1.reply,R3.planStill(state.steps.length)])}}
  // 08/11 (Manuel a voce: «L'altra cosa era i nuggets a 6 euro, procedi fai tutto»): consenso esplicito. Piano ricostruito = quello mostrato → si fa; con passi in più → un «sì» solo
  // 08/11 + rev. v251 B1: consenso esplicito («procedi, fai tutto» con le richieste ripetute). Si fa senza un altro «sì» SOLO se i passi letti coincidono
  // esattamente col piano mostrato e non c'è niente di non letto; altrimenti (passi nuovi, «vai col doppio a 13») si legge come prima
  if(hasConsent(text)&&!YES_HEDGED.test(p.replace(CONSENT,' '))){CONSENT.lastIndex=0;const news=steps.filter(x=>x.kind!=='yes'&&x.kind!=='no'),shown=new Set(state.steps.map(x=>stepKey(x,snap)))
   if(news.length&&news.every(x=>x.kind!=='other'&&x.confidence>=0.8&&shown.has(stepKey(x,snap)))&&new Set(news.map(x=>stepKey(x,snap))).size===shown.size)return answerPlan(state,text,snap,{forced:'yes',voice:false})!}
  const rest=steps.filter(x=>x.kind!=='yes'&&x.kind!=='no') // un sì/no del modello non si applica MAI alla proposta sotto il piano
  if(sure&&first.kind==='yes'){if(!rest.length)return answerPlan(state,text,snap,{forced:'yes',voice:o.voice})! // B7: a voce il resto non si esegue
   const sureRest=rest.filter(x=>x.confidence>=0.8),unsureRest=rest.filter(x=>!(x.confidence>=0.8)) // A10: nel piano esteso solo i passi sicuri
   const all=[...state.steps,...sureRest];if(all.length>MAX_STEPS)return fixed(R3.TOO_MANY,state,snap) // M1: tetto anche sul piano esteso
   const r=plan(prev,all,snap);return unsureRest.length?{...r,reply:R3.addNote(r.reply,R3.planUnsure(unsureRest.map(x=>x.kind==='other'?String((x as any).text??'').trim():R3.describeIntent(x,snap))))}:r}
  if(sure&&first.kind==='no'){const base=SURVIVE.has(prev.kind)||prev.kind==='propose'?prev:IDLE;if(!rest.length)return answerPlan(state,text,snap,{forced:'no',voice:o.voice})!;const r=rest.length>1?plan(base,rest,snap):fold(base,snap,1,()=>rest[0]!)!;return{...r,reply:R.join([R3.PLAN_DROPPED,r.reply])}}
  if(!rest.length)return fixed(R3.PLAN_LEFT,prev,snap) // «sì ma lascia la caprese» letto come [yes]: niente da fare, il piano cade
  steps=rest}
 // 08/11 (vocale «Il menù, mettili a 6 euro» → «Ti mando il PDF del Menu» nel piano): un PDF che nessuno ha chiesto (niente «manda/pdf/stampa…») in un messaggio
 // con prezzi o modifiche non è mai un passo
 if(steps.some(x=>x.kind==='pdf')&&!PDF_WORDS.test(plain(text))&&/\d|\b(?:mett\w*|togli\w*|cambi\w*|aggiung\w*|finit\w*)\b/.test(plain(text))){steps=steps.filter(x=>x.kind!=='pdf');if(!steps.length)steps=[{kind:'other',text,confidence:0.5,source:'haiku'} as Intent]}
 return withPlanOpen(state,snap.now,st=>{
  const pieces=segment(text,{voice:o.voice})
  // cortesia letta «other» dal modello («ciao, come va? mandami il menu cena» → [other, pdf]): i passi `other` che corrispondono a pezzi senza richiesta
  // né piatto si saltano, come i pezzi di sola cortesia delle regole; mai se non resta nessun passo
  {const nonChat=pieces.filter(p=>!CHIT.test(plain(p))&&!COURTESY.test(plain(p))).length,nonOther=steps.filter(s=>s.kind!=='other').length,others=steps.length-nonOther
   const chatty=pieces.filter(p=>COURTESY.test(plain(p))).length,isChat=(s:Intent)=>{const t=plain(String((s as any).text??''));return !t||t===plain(text)||COURTESY.test(t)}
   if(others&&nonOther&&chatty&&others<=chatty&&nonChat<=nonOther&&steps.filter(s=>s.kind==='other').every(isChat))steps=steps.filter(s=>s.kind!=='other')} // B6: gli «other» sono cortesia solo se c'è davvero un pezzo di cortesia, i pezzi veri sono coperti e il testo dell'other non è una richiesta
  // copertura: un pezzo-richiesta che nessun passo copre si nomina nella risposta (mai perso in silenzio, mai inventato)
  const lost=uncovered(pieces,steps,snap),withLost=(r:PlanResult)=>lost.length?{...r,reply:R3.addNote(r.reply,R3.partLost(lost))}:r
  // «Vuoi svuotare o eliminare?» + frase libera che il modello non legge («non eliminarlo», «aspetta, prima elimina il merluzzo…»): il v2 deciderebbe
  // dalla sola presenza di «svuot»/«elimin» nel testo. Qui si richiede la risposta, mai una scelta per il titolare
  // il modello non ha letto (errore, timeout, risposta vuota: fiducia 0): meglio la lettura intera delle regole che «Prego!»/«Ciao!» su un comando
  if(steps.length===1&&steps[0]!.kind==='other'&&!(steps[0]!.confidence>0)){const realPieces=pieces.filter(p=>!CHIT.test(plain(p))&&!COURTESY.test(plain(p)));if(realPieces.length<=1&&!o.voice){const w=readRules(text,snap,st);if(w&&w.kind!=='other')return fold(st,snap,1,()=>w)!}} // B4: mai la lettura intera che rulesTurn aveva scartato (più pezzi, o a voce)
  if(steps.length<=1&&st.kind==='ask_menu'){const k=steps[0]?.kind??'other',p=plain(text),long=segment(text).length>1||/\bnon\b/.test(p)||p.split(' ').length>4||startsRequest(text)
   // passi che SEMBRANO una risposta alla domanda ma non lo sono (frase lunga, un «non», una richiesta): si richiede
   if(long&&['other','number','all','yes','clear','delete_menu'].includes(k)){
    if(parkedMode(st)==='delete_menu')return fixed('',st,snap) // repeatOpen ripete la domanda svuota/elimina per intero
    const names=st.options.map(id=>snap.menus.find(m=>m.id===id)?.name).filter((n):n is string=>!!n);return fixed(R.notUnderstood(names[0]),st,snap)}
   // un comando chiaro letto dal modello («basta caprese da oggi»): si fa sotto la domanda, che torna dopo (mai buttato, mai una scelta per il titolare)
   if(long&&steps.length===1&&!ANSWERS.has(k)&&k!=='clear'&&k!=='delete_menu'){const r=fold(under(st),snap,1,()=>steps[0]!)!,inh=inherited(st,snap);return inh?{...r,pending:[...r.pending,inh]}:r}}
  // il modello non ha letto (fiducia 0) e nel messaggio ci sono pezzi-richiesta scoperti: mai la risposta di cortesia del v2 («Prego!» a «…grazie»)
  if(steps.length===1&&steps[0]!.kind==='other'&&lost.length)return withLost(fixed(R3.PLAN_UNCLEAR,st,snap)) // un solo «other» con pezzi-richiesta scoperti: il modello non ha letto le richieste (fallito o no)
  if(steps.length<=1)return withLost(fold(st,snap,1,()=>steps[0]??{kind:'other',text,confidence:0,source:'haiku'})!)
  if(steps.length>MAX_STEPS)return fixed(R3.TOO_MANY,st,snap)
  // un passo poco sicuro che è in conflitto con un altro (stesso piatto, due prezzi): è il conflitto a parlare, non «non ho capito»
  {const {kept,notes}=planConflicts(steps,snap);if(notes.length&&kept.every(x=>x.kind!=='other'&&x.confidence>=0.8))return withLost(plan(st,steps,snap))}
  // 06/11 (vocale di Ale «degli rosticini a 6,50»): un passo poco sicuro su prezzo/finito/togli il cui nome si risolve sulla carta (esatto, unico o vicino) va nel
  // piano come gli altri: il piano si conferma comunque col «sì» (solo a voce o con più passi, mai una scrittura diretta da un passo incerto)
  if(o.voice||steps.length>1)steps=steps.map(s=>{if(!(s.kind==='price'||s.kind==='availability'||s.kind==='remove')||s.confidence>=0.8||!(s.confidence>=0.4))return s;const names:string[]=s.kind==='remove'?s.names:[(s as any).name];const ok=names.every(n=>{const r=R3.resolveDish(n,snap);return r.kind==='exact'||r.kind==='unique'||r.kind==='near'});return ok?{...s,confidence:0.8} as Intent:s})
  if(steps.some(s=>s.kind==='other'||!(s.confidence>=0.8))){const unsure=steps.filter(s=>s.kind==='other'||!(s.confidence>=0.8)),sure=steps.filter(s=>!unsure.includes(s))
   const fixU=(s:Intent):Intent=>{const x=s as any;if(s.kind!=='price'&&s.kind!=='availability')return s;const r=R3.resolveDish(x.name,snap);return r.name?{...s,name:r.name} as Intent:s}
   const undoAsked=unsure.some(s=>s.kind==='undo') // 08/11: mai testi interni («Annullo… (si fa da solo…)», «una parte del messaggio») nel messaggio
   const what=unsure.filter(s=>s.kind!=='undo').map(s=>s.kind==='other'?String((s as any).text??'').trim()||text.trim():R3.describeIntent(fixU(s),snap)).filter(Boolean) // A8: in produzione other.text è l'intero messaggio: si cita quello
   // 06/11 giro 5: se restano passi sicuri, quelli vanno avanti (piano) e la parte incerta si chiede a parte; tutto incerto → niente
   if(sure.length&&!unsure.some(s=>s.kind==='other'&&!(s.confidence>0))){const r=withLost(plan(st,sure,snap));return{...r,reply:R3.addNote(r.reply,R.join([what.length?R3.planUnsure(what):null,undoAsked?R3.UNDO_IN_PLAN:null]))}}
   return fixed(R.join([what.length||!undoAsked?R3.planUnclear(what):null,undoAsked?R3.UNDO_IN_PLAN:null]),st,snap)}
  return withLost(plan(st,steps,snap))})!}

/** Il bot è libero e ci sono domande in coda dai turni prima (le più vecchie prima): la prima torna subito, rigenerata sullo snapshot di adesso (§1.16);
 * se il bot non è libero, lo dice. `snap` = snapshot PRIMA del turno (le azioni di `r` vengono applicate qui). */
export function resumePending(r:PlanResult,older:Pending[],snap:Snapshot,before?:State3):PlanResult{
 let all=[...older,...r.pending],reask:Pending|null=null
 // rev. 8 A8: una risposta non capita a una domanda la RIPETE (il v2 la lascerebbe cadere e qui passerebbe alla successiva)
 if(before&&DECAY.has(before.kind)&&!r.actions.length&&!r.pdf&&!r.undo&&FREE(r.state)&&/^\*Non ho capito\*/.test(r.reply)){reask=inherited(before as State,snap);if(reask){all=[reask,...all];r={...r,reply:r.reply.replace(/\n\nScrivimi per esempio:[\s\S]*$/,'')}}}
 if(!all.length)return r
 // «annulla» = lascia perdere tutto il messaggio di prima, anche le domande in coda (revisione 4); rev. 8 A9: lo si DICE, mai in silenzio
 if(r.undo)return{...r,pending:[],reply:R.join([r.reply,R3.queueDropped(all.length)])}
 if(!FREE(r.state))return{...r,pending:all,reply:R.join([r.reply,R3.queued(all.length,all[0]?.intent?R3.subjectOf(all[0].intent,snap):undefined)])}
 const q=all.shift()!,a=activate(q,advance(snap,{...r,state:IDLE}),r.state as State,q!==reask)
 const q2=r.actions.length?a.reply.replace(/\bNon ho (?:ancora )?cambiato (?:niente|nulla)\.?/g,'').trim():a.reply
 const r0=older.length?r.reply.replace(/Una domanda(?: \((\d+) di (\d+)\))?:/,(_m,_i,tot)=>R3.pendingIntro(1,(Number(tot)||1)+older.length)):r.reply // R3-M2: il conteggio include la coda dei turni prima
 return{...r,state:a.state,reply:R.join([r0,all.length?R3.pendingIntro(1,all.length+1):null,q2]),pending:all}}
