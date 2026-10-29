/** Bot titolare (17/10/2026, vocale di Manuel): richieste multiple con UNA parte incerta, e «annulla» vero.
 *
 * Caso reale: «aggiungi nei piatti di prova la parmigiana a 10 euro, il tiramisù a 6 euro e tojibo». «tojibo» non è un
 * piatto ma suona come «togli boh» (piatto esistente). Prima il bot chiedeva il prezzo di «Toibo» e perdeva le altre due
 * aggiunte; poi «no, togli bo» segnava boh *finito*. Ora:
 * - le parti chiare restano IN SOSPESO (proposta `hold`, 10 minuti), mai perse per colpa della parte incerta;
 * - la parte incerta diventa una sola domanda: «Intendi togliere boh?» (o il prezzo, se è davvero un piatto nuovo);
 * - la risposta («sì», «no, togli bo», «8 euro») completa TUTTA la richiesta in una sola pubblicazione.
 *
 * Regola (Manuel, 17/10): «togli/leva/levami/elimina/cancella/rimuovi X» = SEMPRE nascondere dal menu, mai «esaurito»;
 * «finito/esaurito/non c'è più/nun ce sta» = esaurito. Vale in testo e vocale, anche dentro richieste multiple e correzioni.
 */
import type {MenuRef,SectionRef,MenuAction} from './twilio-menu-ai.js'
import {describeAction,safe,euro as euroText} from './twilio-menu-ai.js'
import {plainText,findDishes,parseIntent,removeVerbRe,wordNumber,resolveChoice,words,preselect} from './twilio-menu-nlu.js'
import {allOptions} from './twilio-menu-clarify.js'
import {startsWithCreate,createCompound,parseCreate} from './twilio-menu-create.js'
import {copy,fill} from './twilio-menu-copy.js'

// 17/10 sera (Manuel): con DUE O PIÙ parti incerte le parti chiare restano in sospeso e per OGNI parte incerta c'è una domanda,
// tutte in un solo messaggio: ipotesi quando c'è («intendi togliere boh?», «quale supplì?»), altrimenti «"xyz" non l'ho capito».
// Le risposte completano ciascuna parte; «no» pubblica le parti chiare, «annulla» niente.
export type HoldAsk={type:'remove',id:string,word:string}|{type:'price',name:string,sectionId:string}
 |{type:'choose',word:string,options:string[],template:any}|{type:'confirm',word:string,action:MenuAction}|{type:'unknown',word:string}
export type Hold={kind:'hold',actions:MenuAction[],ask?:HoldAsk,asks?:HoldAsk[],notes?:string[]}
export const holdAsks=(h:Hold):HoldAsk[]=>h.asks?.length?h.asks:h.ask?[h.ask]:[]
const multiHold=(h:Hold)=>!h.ask||holdAsks(h).length>1||holdAsks(h).some(a=>a.type==='choose'||a.type==='confirm'||a.type==='unknown')

const holdFold=(s:string)=>s.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase()
const holdFlat=(s:string)=>holdFold(s).replace(/[^a-z0-9]+/g,' ').trim()
// Nome senza articolo davanti: «la parmigiana» (nome scritto così nel menu) = «Parmigiana».
const holdBare=(s:string)=>holdFlat(s).replace(/^(?:il|lo|la|i|gli|le|l|un|una|uno) /,'')
/** Chiave fonetica senza spazi, come la sente Whisper: gli/gl → l, j/y → i, h muta, doppie scempie. «tojibo» → «toibo». */
export const squash=(s:string)=>holdFold(s).replace(/[^a-z]+/g,'').replace(/gli/g,'li').replace(/gl/g,'l').replace(/[jy]/g,'i').replace(/h/g,'').replace(/k/g,'c').replace(/(.)\1+/g,'$1')
// Verbi di rimozione come suonano attaccati al nome («togli bo» → «tolibo», «toji bo» → «toibo», «leva bo» → «levabo»).
const holdVerbKeys=['nascondi','eliminami','elimina','cancelami','cancela','rimuovimi','rimuovi','levami','levaci','leva','leve','tolimi','tolici','tolie','toli','tuoli','toi','togi','tui'].map(squash).sort((a,b)=>b.length-a.length)
const holdArticleKeys=['il','lo','la','le','li','i','l','un','una','del','dela','dalo','dal'].map(squash).sort((a,b)=>b.length-a.length)
const holdLev=(a:string,b:string)=>{const d=Array.from({length:b.length+1},(_,i)=>i);for(let i=1;i<=a.length;i++){let prev=d[0]!;d[0]=i;for(let j=1;j<=b.length;j++){const t=d[j]!;d[j]=Math.min(d[j]!+1,d[j-1]!+1,prev+(a[i-1]===b[j-1]?0:1));prev=t}}return d[b.length]!}
/** Una parola (o due) che non è un piatto ma suona come «togli <piatto esistente>». Restituisce il piatto, o null. */
/** «no, togli boh», «scusa, leva la lasagna»: l'intercalare davanti a un verbo di rimozione non rende composta la frase. */
export function stripLeadBeforeRemoval(text:string):string{const m=text.match(/^\s*(?:(?:no|scusa|anzi|ok|allora|si|sì|senti|ecco|ah|eh|ops)\s*[,.!…]+\s*)+(.+)$/i);return m&&removeVerbRe.test(holdFlat(m[1]!.split(/\s+/)[0]!))?m[1]!:text}
export function removalGuess(part:string,refs:MenuRef[]):MenuRef|null{
 const t=holdFlat(part).replace(/^(?:(?:e|ed|poi|e poi|anche|pure|ma)\s+)+/,'').trim();if(!t||t.split(' ').length>4||/\d/.test(t))return null
 // Un verbo vero («togli boh») non è un'ipotesi: è un comando chiaro, lo legge parseIntent.
 if(removeVerbRe.test(t))return null
 if(findDishes(t,refs).length)return null
 const k=squash(t),found=new Map<string,MenuRef>()
 for(const v of holdVerbKeys){if(!k.startsWith(v)||k.length<=v.length)continue;let rest=k.slice(v.length)
  const tries=[rest,...holdArticleKeys.filter(a=>rest.startsWith(a)&&rest.length>a.length+1).map(a=>rest.slice(a.length))]
  for(const r of refs){const n=squash(r.name);if(n.length<2)continue;if(tries.some(x=>x===n||(n.length>=5&&x.length>=5&&holdLev(x,n)<=1)))found.set(r.id,r)}
  if(found.size)break}
 return found.size===1?[...found.values()][0]!:null
}
// Separatori di una richiesta multipla (i decimali «6,50» non separano).
const HOLD_SEP=/\s*(?:(?<!\d),|,(?!\d)|;|\n)\s*|\s+(?:e poi|poi|ed|e)\s+/i
const holdPriceIn=(s:string)=>/\d|\b(?:euro|€)\b/i.test(s)
const holdChangeOf=(part:string,refs:MenuRef[]):MenuAction|null=>{const i=parseIntent(part);if(!i||!('target' in i)||i.kind==='ask')return null;const hits=findDishes(i.target,refs);if(hits.length!==1)return null;const id=hits[0]!.id
 return i.kind==='price'?{kind:'price',id,price:i.price}:i.kind==='description'?{kind:'description',id,text:i.text}:i.kind==='tag'?{kind:'tag',id,tag:i.tag,value:true}:{kind:i.kind,id,value:i.value} as MenuAction}
/** Sezione nominata nel messaggio di aggiunta, tolta dal testo: «nei piatti di prova», «tra i primi», «in Dolci». */
function holdCutSection(body:string,sections:SectionRef[]):{rest:string,sectionId:string}|null{
 for(const s of [...sections].sort((a,b)=>b.name.length-a.name.length)){const ws=holdFlat(s.name).split(' ').filter(Boolean);if(!ws.length)continue
  const name=ws.map(w=>w.length>3?w.slice(0,-1)+'[a-z]?':w).join('\\s+')
  const re=new RegExp(`(?:^|\\s)(?:tra|fra|nei|negli|nelle|nella|nel|nello|in|ai|agli|alle|al|alla)\\s+(?:(?:i|gli|le|la|il|lo|l)\\s+)?(?:categoria\\s+|sezione\\s+)?${name}(?=\\s|$|[:,;])\\s*[:,;]?`,'i')
  const f=holdFold(body),m=f.match(re);if(m){const from=m.index!,to=from+m[0].length;return{rest:(body.slice(0,from)+' '+body.slice(to)).replace(/\s+/g,' ').trim(),sectionId:s.id}}}
 return null}
const holdCreateVerb=/^\s*(?:(?:allora|ok|ciao|senti|mi|ci|puoi|potresti|vorrei|voglio)\s+)*(?:aggiung\w*|aggiun\w*|aggin\w*|agiung\w*|inserisc\w*|inserire|metti\w*\s+nel\s+menu)\s*[:,]?\s*/i
export type HoldStart={hold:Hold,text:string}|{actions:MenuAction[],note?:string,seen?:string[]}
/** Divide sui separatori senza spezzare i nomi dei piatti che li contengono («Pasta e fagioli»). */
function splitParts(text:string,refs:MenuRef[]):string[]{
 const names=[...new Set(refs.map(r=>r.name.replace(/\s+/g,' ').trim()).filter(n=>n.length>=3&&HOLD_SEP.test(' '+n+' ')))].sort((a,b)=>b.length-a.length),keep:string[]=[]
 let t=text;for(const n of names){const re=new RegExp(`(?<![\\p{L}\\d])${n.replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replace(/ /g,'\\s+')}(?![\\p{L}\\d])`,'giu');t=t.replace(re,m=>{keep.push(m);return '\u0002'+(keep.length-1)+'\u0002'})}
 return t.split(HOLD_SEP).map(x=>x.replace(/\u0002(\d+)\u0002/g,(_a,i)=>keep[Number(i)]!).trim()).filter(Boolean)}
/** Riconosce una richiesta multipla con UNA sola parte incerta e tutte le altre chiare → `hold` con una domanda.
 * Aggiunta con un comando chiaro dentro («aggiungi … la parmigiana a 10 e togli boh») → `actions`. null = flusso di sempre. */
export function holdFromMessage(text:string,sections:SectionRef[],refs:MenuRef[]):HoldStart|null{
 if(text.length>600)return null
 const clear:MenuAction[]=[],exists:MenuRef[]=[],asks:HoldAsk[]=[];let ask:HoldAsk|null=null,uncertain=0,commands=0,unclear=0
 let holdNotes:string[]=[]
 const guessAsk=(p:string,g:MenuRef):HoldAsk=>{const a:HoldAsk={type:'remove',id:g.id,word:p.replace(/^(?:e|ed|poi)\s+/i,'').replace(/[.!?]+$/,'').trim()};asks.push(a);return a}
 const word=(p:string)=>p.replace(/^(?:e|ed|poi|e poi)\s+/i,'').replace(/[.!?]+$/,'').trim().slice(0,60)
 // Parte incerta di tipo nuovo (solo con almeno due parti incerte): piatto ambiguo con un comando chiaro → scelta;
 // nessun piatto riconoscibile → «non l'ho capito». Un piatto riconosciuto con un comando che non so leggere resta all'IA.
 const unclearPart=(p:string):boolean=>{const i=parseIntent(p);if(i&&'target' in i&&i.kind!=='ask'&&!/\b(promo\w*|offert\w*|evidenza|porzion\w*|rest\w*|riman\w*|esclus\w*|tranne|eccetto|del giorno)\b/.test(holdFlat(p))){const hits=findDishes(i.target,refs);if(hits.length>1){const {target:_t,kind,...rest}=i as any;asks.push({type:'choose',word:word(p),options:hits.slice(0,8).map(h=>h.id),template:kind==='price'?{kind:'price',price:(i as any).price}:kind==='description'?{kind:'description',text:(i as any).text}:kind==='tag'?{kind:'tag',tag:(i as any).tag,value:true}:{kind,value:(rest as any).value}});unclear++;return true}}
  // «non l'ho capito» solo per parti davvero incomprensibili: niente piatti (anche parziali), niente numeri, niente parole del
  // servizio (promo, evidenza, porzioni, resta, finito, escluso…): quelle restano al flusso di prima, che le sa leggere.
  const f=holdFlat(p);if(findDishes(p,refs).length||preselect(p,refs,1).length||words(p).length===0||/\d/.test(f)||f.split(' ').some(w=>wordNumber(w)!==null)
   ||/\b(promo\w*|offert\w*|scont\w*|evidenza|porzion\w*|rest\w*|riman\w*|finit\w*|esaurit\w*|esclus\w*|tranne|eccetto|happy|hour|ore|giorn\w*|oggi|domani|sera|pranzo|cena|menu|piatt\w*|prezz(?:o|i|ario|ari)|euro|cost(?:a|ano|are|ava|avano|o|i|era|erebbe)|metti\w*|togli\w*|nascond\w*|aggiung\w*|cambi\w*|ultim\w*|disponibil\w*|tutt\w*|non|no|ma|pero|cosi|anche|pure)\b/.test(f))return false
  asks.push({type:'unknown',word:word(p)});unclear++;return true}
 // Fase B: «… in un'altra categoria, speciali» non è un elenco di piatti: la categoria la legge l'aggiunta.
 if(startsWithCreate(text)&&/\b(?:categori[ae]|sezion[ei])\b/i.test(text))return null
 if(startsWithCreate(text)){
  // Aggiunta di più piatti: «aggiungi nei piatti di prova la parmigiana a 10 euro, il tiramisù a 6 euro e tojibo».
  const body0=text.replace(holdCreateVerb,''),cut=holdCutSection(body0,sections),sectionId=cut?.sectionId??(sections.length===1?sections[0]!.id:null);if(!sectionId)return null
  const raw=splitParts(cut?cut.rest:body0,refs),parts:string[]=[];if(raw.length<2)return null
  // Nel messaggio di aggiunta un prezzo è sempre del piatto nuovo; contano come comandi solo finito/togli/… su piatti esistenti.
  const command=(p:string)=>{const c=holdChangeOf(p,refs);return c&&c.kind!=='price'?c:null}
  // Un pezzo senza prezzo e senza verbo seguito da altri si unisce al successivo («pasta e fagioli a 9»).
  for(let i=0;i<raw.length;i++){let p=raw[i]!;while(i+1<raw.length&&!holdPriceIn(p)&&!command(p)&&!removalGuess(p,refs))p=p+' e '+raw[++i]!;parts.push(p)}
  if(parts.length<2)return null
  for(const p of parts){const change=command(p);if(change){clear.push(change);commands++;continue}
   const guess=removalGuess(p,refs);if(guess){uncertain++;ask=guessAsk(p,guess);continue}
   const c=parseCreate(p,sections,false);if(!c||!c.name||/\b(?:euro|costa|costano|aggiung\w*|togli\w*|nascond\w*|finit\w*|esaurit\w*)\b/i.test(c.name)||c.name.length>80){if(unclearPart(p))continue;return null}
   // Il piatto c'è già in quella categoria (QA 17/10: «la parmigiana» aggiunta da un vocale precedente): non si raddoppia, lo si dice.
   const name=c.name,twin=refs.find(r=>r.sectionId===sectionId&&holdBare(r.name)===holdBare(name));if(twin){if(c.price!==null&&Math.abs(c.price-twin.price)>=0.005){clear.push({kind:'price',id:twin.id,price:c.price});commands++;continue}exists.push(twin);continue}
   if(c.price===null){uncertain++;ask={type:'price',name,sectionId};asks.push(ask);continue}
   clear.push({kind:'create',sectionId,name,price:c.price,description:null})}
  // Tutto chiaro: con un comando dentro l'aggiunta si applica qui (prima il nome diventava «Parmigiana e togli boh»),
  // altrimenti resta al flusso di sempre.
  const notes=exists.map(r=>fill(copy.holdExists,{piatto:safe(r.name),categoria:safe(r.section??''),prezzo:euroText(r.price)}))
  if(!uncertain)return commands&&(clear.length>commands||exists.length)?{actions:clear,...(notes.length?{note:notes.join('\n')}:{}),seen:exists.map(r=>r.id)}:null
  if(!createCompound(text)&&!clear.some(a=>a.kind==='create')&&!exists.length)return null
  if(notes.length)holdNotes=notes
 }else{
  // Comandi su piatti esistenti: «la carbonara a 12 e tojibo», «boh finito, toglichenesacc», o «tojibo» da solo.
  const parts=splitParts(text,refs)
  for(const p of parts){const change=holdChangeOf(p,refs);if(change){clear.push(change);continue}
   // «Tojibo, e aggiungi nei piatti di prova la caprese a 9 euro»: l'aggiunta completa dopo la parte incerta.
   if(startsWithCreate(p.replace(/^(?:e|ed|poi|e poi)\s+/i,''))){const c=parseCreate(p.replace(/^(?:e|ed|poi|e poi)\s+/i,''),sections,true);if(c&&c.name&&c.price!==null&&c.sectionId&&!/\b(?:euro|costa|togli\w*|finit\w*)\b/i.test(c.name)&&!refs.some(r=>r.sectionId===c.sectionId&&holdBare(r.name)===holdBare(c.name!))){clear.push({kind:'create',sectionId:c.sectionId,name:c.name,price:c.price,description:null});continue}return null}
   // «togli boh e che ne sacc»: un nome da solo dopo un «togli» eredita il verbo.
   const prev=clear.at(-1),hits=prev&&prev.kind==='hidden'&&prev.value&&!/\d|\b(?:costa\w*|prezzo|euro|finit\w*|esaurit\w*|promo\w*|evidenza|metti\w*)\b/i.test(holdFlat(p))?findDishes(p,refs):[];if(hits.length===1){clear.push({kind:'hidden',id:hits[0]!.id,value:true});continue}
   const guess=removalGuess(p,refs);if(guess){uncertain++;ask=guessAsk(p,guess);continue}
   if(unclearPart(p))continue
   return null}
 }
 // Tutto chiaro su piatti esistenti con un «togli» dentro («togli boh e il piatto di verifica costa 14»): si applica qui, senza IA.
 if(!uncertain&&!unclear&&!startsWithCreate(text))return clear.length>1&&clear.some(a=>a.kind==='hidden'&&a.value)&&new Set(clear.map(a=>'id' in a?a.id:'')).size===clear.length?{actions:clear}:null
 // Due o più parti incerte (anche di tipi diversi): una domanda per ciascuna, tutte nello stesso messaggio.
 // Elenchi (descrizioni «guanciale, pecorino e uovo», menu interi dettati) non sono parti incerte: restano al flusso di prima.
 if(unclear&&(clear.some(a=>a.kind==='description')||text.length>300||asks.length>4))return null
 if(uncertain+unclear>=2){if(new Set(asks.flatMap(a=>a.type==='remove'?[a.id]:[])).size!==asks.filter(a=>a.type==='remove').length)return null
  if(asks.some(a=>a.type==='remove'&&clear.some(c=>'id' in c&&c.id===a.id)))return null
  const hold:Hold={kind:'hold',actions:clear,asks,...(holdNotes.length?{notes:holdNotes}:{})};return{hold,text:holdQuestion(hold,refs,sections)}}
 if(unclear)return null
 if(uncertain!==1||!ask)return null
 if(!clear.length&&ask.type!=='remove')return null
 // Il piatto da togliere non deve essere già toccato da una parte chiara.
 if(ask.type==='remove'&&clear.some(a=>'id' in a&&a.id===(ask as any).id))return null
 const hold:Hold={kind:'hold',actions:clear,ask,...(holdNotes.length?{notes:holdNotes}:{})}
 return{hold,text:holdQuestion(hold,refs,sections)}
}
export function holdQuestion(hold:Hold,refs:MenuRef[],sections:SectionRef[]):string{
 if(multiHold(hold))return holdQuestionMulti(hold,refs,sections)
 if(!hold.ask)return ''
 const head=(hold.actions.length?fill(copy.holdHead,{righe:hold.actions.map((a,i)=>(i+1)+'. '+describeAction(a,refs,sections)).join('\n')})+'\n\n':'')+(hold.notes?.length?hold.notes.join('\n')+'\n\n':'')
 if(hold.ask.type==='remove'){const r=refs.find(x=>x.id===(hold.ask as any).id);return head+fill(copy.holdRemove,{parola:safe(hold.ask.word).slice(0,40),piatto:safe(r?.name??'?')})}
 return head+fill(copy.holdPrice,{piatto:safe((hold.ask as any).name)})}

function holdQuestionMulti(hold:Hold,refs:MenuRef[],sections:SectionRef[]):string{
 const name=(id:string)=>safe(refs.find(r=>r.id===id)?.name??'?'),asks=holdAsks(hold)
 const head=(hold.actions.length?fill(copy.holdHead,{righe:hold.actions.map((a,i)=>(i+1)+'. '+describeAction(a,refs,sections)).join('\n')})+'\n\n':'')+(hold.notes?.length?hold.notes.join('\n')+'\n\n':'')
 const lines=asks.map((a,i)=>{const n=asks.length>1?`${String.fromCharCode(65+i)}) `:''
  switch(a.type){case 'remove':return n+fill(copy.holdAskRemove,{parola:safe(a.word).slice(0,40),piatto:name(a.id)})
   case 'price':return n+fill(copy.holdAskPrice,{piatto:safe(a.name)})
   case 'choose':return n+fill(copy.holdAskChoose,{parola:safe(a.word).slice(0,40),opzioni:a.options.map((id,j)=>`${j+1}. *${name(id)}*`).join('\n')})
   case 'confirm':return n+fill(copy.holdAskConfirm,{parola:safe(a.word).slice(0,40),cosa:describeAction(a.action,refs,sections).replace(/\*/g,'')})
   case 'unknown':return n+fill(copy.holdAskUnknown,{parola:safe(a.word).slice(0,40)})}})
 const footer=asks.length>1?copy.holdAskFooter:hold.actions.length?copy.holdAskFooterOne:asks[0]?.type==='confirm'||asks[0]?.type==='remove'?copy.holdAskFooterOnly:asks[0]?.type==='choose'?copy.holdAskFooterChoose:copy.holdAskFooterOne
 return head+lines.join(lines.some(l=>l.includes('\n'))?'\n\n':'\n')+'\n\n'+footer}

/** Risposta a una richiesta con più parti incerte: ogni pezzo della risposta completa la domanda a cui si adatta.
 * Restano `remaining` le domande senza risposta (il bot le ripete). null = non è una risposta. */
function holdAnswerMulti(text:string,hold:Hold,refs:MenuRef[]):HoldAnswer{
 const t=holdFlat(text).replace(/\b(?:per favore|grazie mille|grazie)\b/g,' ').replace(/\s+/g,' ').trim();if(!t)return null
 if(holdCancelWords.test(t))return 'cancel'
 const asks=holdAsks(hold),open=asks.map(()=>true),got:MenuAction[]=[],dropped:string[]=[],byId=(id:string)=>refs.find(r=>r.id===id)
 const label=(a:HoldAsk)=>a.type==='remove'?safe(byId(a.id)?.name??a.word):a.type==='price'?safe(a.name):safe(a.word)
 const close=(i:number,acts:MenuAction[]|null)=>{open[i]=false;if(acts)got.push(...acts);else dropped.push(label(asks[i]!))}
 // «no» da solo: pubblica le parti chiare (Manuel 17/10); «sì» da solo: accetta le ipotesi (togliere X, conferme).
 // A8 («lascia perdere la bianca», «niente, solo il babà», «non importa»): come «no», solo le parti chiare.
 if(no.test(t)||/^(?:no\s+)?(?:lascia(?:la|lo)?\s+(?:perdere|stare)|niente|non importa|fa niente|lascia)\b/.test(t)&&asks.every(a=>a.type==='unknown')||/^(?:niente\s+)?solo\s+/.test(t)&&asks.every(a=>a.type==='unknown')&&hold.actions.every(a=>!('id' in a)||(()=>{const r=byId((a as any).id);return !!r&&holdFlat(t).includes(holdFlat(r.name).split(' ')[0]!)})())){asks.forEach((_a,i)=>close(i,null));return{actions:[...hold.actions],note:fill(copy.holdNotTouched,{piatto:dropped.join(', ')})}}
 if(yes.test(t)){let any=false;asks.forEach((a,i)=>{if(a.type==='remove'){close(i,[{kind:'hidden',id:a.id,value:true}]);any=true}else if(a.type==='confirm'){close(i,[a.action]);any=true}});if(!any)return null}
 else{
  const pieces=splitParts(text,refs).map(x=>x.trim()).filter(Boolean)
  // Risposte in ordine con le lettere: «A sì, B la seconda, C niente».
  for(const raw of pieces){let p=raw,forced=-1;const L=holdFlat(p).match(/^([a-e])\b\s*[).:,-]?\s*(.*)$/);if(L&&asks.length>1&&L[1]!.charCodeAt(0)-97<asks.length){forced=L[1]!.charCodeAt(0)-97;p=raw.replace(/^\s*[A-Ea-e]\b\s*[).:,-]?\s*/,'')||'si'}
   const f=holdFlat(p),lead=f.replace(/^(?:(?:no|scusa|anzi|si|ok|allora|intendevo|volevo dire|ho detto|era|cioe|esatto)\s+)+/,'').trim()
   const fits=(a:HoldAsk):MenuAction[]|null|false=>{
    if(a.type==='remove'||a.type==='confirm'){if(yes.test(f))return a.type==='remove'?[{kind:'hidden',id:a.id,value:true}]:[a.action];if(no.test(f))return null
     if(a.type==='remove'){const i=parseIntent(lead||f);const hit=i&&i.kind==='hidden'&&i.value?findDishes(i.target,refs).find(h=>h.id===a.id):removalGuess(lead||f,refs)?.id===a.id?byId(a.id):null;if(hit)return[{kind:'hidden',id:a.id,value:true}]}
     return false}
    if(a.type==='price'){const m=f.replace(/(\d) (\d{1,2})$/,'$1.$2').match(/^(?:(?:si|ok|costa|fa|a|al|prezzo|mettilo a|mettila a|sono)\s+)*(\d+(?:[.,]\d{1,2})?|[a-z]+)(?:\s+(?:euro|eur|euri))?$/);if(m){const v=/^\d/.test(m[1]!)?Number(m[1]!.replace(',','.')):wordNumber(m[1]!);if(v!==null&&v>0&&v<=500)return[{kind:'create',sectionId:a.sectionId,name:a.name,price:Math.round(v*100)/100,description:null}]}if(no.test(f))return null;return false}
    if(a.type==='choose'){const opts=a.options.map(byId).filter((r):r is MenuRef=>!!r);if(allOptions(p,opts.length))return opts.map(r=>({...a.template,id:r.id}) as MenuAction)
     const ord=f.match(/\b(?:(?:la|il|lo|l)\s+)?(prim[oa]|second[oa]|terz[oa]|quart[oa]|[1-8])\b/);if(ord){const k=/^\d$/.test(ord[1]!)?Number(ord[1])-1:['prim','second','terz','quart'].findIndex(x=>ord[1]!.startsWith(x));if(opts[k])return[{...a.template,id:opts[k]!.id}]}
     const r=resolveChoice(p,opts);if(r)return[{...a.template,id:r.id}];if(no.test(f)||/^(?:niente|nessuno|lascia stare)$/.test(f))return null;return false}
    // unknown: la risposta è il comando chiaro che intendeva («la panna cotta è finita»), oppure niente.
    const c=clearChanges(p,refs);if(c)return c;if(no.test(f)||/^(?:niente|nulla|lascia stare|lascia perdere|niente di che)$/.test(f))return null;return false}
   const order=forced>=0?[forced]:asks.map((_a,i)=>i).filter(i=>open[i])
   for(const i of order){if(!open[i])continue;const r=fits(asks[i]!);if(r===false)continue;close(i,r);break}}
 }
 if(open.every(o=>o))return null
 const remaining=asks.filter((_a,i)=>open[i])
 return{actions:[...hold.actions,...got],...(dropped.length?{note:fill(copy.holdNotTouched,{piatto:dropped.join(', ')})}:{}),...(remaining.length?{remaining}:{})}
}

export type HoldAnswer={actions:MenuAction[],note?:string,rest?:string,remaining?:HoldAsk[]}|'cancel'|null
const yes=/^(?:(?:si|sii|esatto|giusto|certo|certamente|ok|okay|confermo|conferma|va bene|proprio|appunto|perfetto|bravo|quello|quella|esattamente|sicuro|dai|vai|procedi|pubblica)\s*)+(?:(?:toglil[oa]|leval[oa]|nascondil[oa]|grazie|proprio|quello|quella|quello li|pure|tutto)\s*)*$/
const no=/^(?:no|nono|no no|no grazie|non toglierl[oa]|non lo togliere|non la togliere|lascial[oa](?: stare| perdere| com e)?|no lascial[oa](?: stare)?|no lascia stare|no non toglierl[oa]|no quello no|no resta|resta|no non quello|(?:no )?non (?:l[oaie] |l )?(?:aggiunger\w*|metter\w*|toglier\w*|toccar\w*|inserir\w*|cambiar\w*)(?: (?:quello|quella|pure|piu|niente|nulla|ancora))?|(?:no )?non (?:aggiungerl|metterl|toglierl|toccarl|inserirl)[oaie]|(?:no )?non serve|(?:no )?lascia perdere (?:quello|quella|quest\w+))$/
const holdCancelWords=/^(?:annulla(?: tutto)?|lascia (?:stare|perdere)(?: tutto)?|non fare niente|niente|lascia perdere tutto|stop|annulla annulla)$/
/** Risposta alla domanda della proposta `hold`. null = non è una risposta (comando nuovo o altro). */
export function holdAnswer(text:string,hold:Hold,refs:MenuRef[]):HoldAnswer{
 if(multiHold(hold))return holdAnswerMulti(text,hold,refs)
 if(!hold.ask)return null
 const t=holdFlat(text).replace(/\b(?:per favore|grazie mille|grazie)\b/g,' ').replace(/\s+/g,' ').trim();if(!t)return null
 if(holdCancelWords.test(t))return 'cancel'
 const lead=t.replace(/^(?:(?:no|scusa|anzi|si|ok|allora|intendevo|volevo dire|dicevo|ho detto|era|cioe|esatto)\s+)+/,'').trim()
 // «no, togli bo», «sì togli boh», «togli il boh», «toglibo»: il verbo di rimozione su un piatto esistente.
 const removal=():MenuRef|null=>{if(!lead)return null;const i=parseIntent(lead);if(i&&i.kind==='hidden'&&i.value){const hits=findDishes(i.target,refs);if(hits.length===1)return hits[0]!;if(hits.length>1&&hold.ask?.type==='remove'){const want=(hold.ask as any).id;return hits.find(h=>h.id===want)??null}}
  return removalGuess(lead,refs)}
 const asked=hold.ask.type==='remove'?refs.find(r=>r.id===(hold.ask as any).id)??null:null
 if(hold.ask.type==='remove'){if(!asked)return null
  if(yes.test(t)||/^(?:si |ok )?(?:toglil[oa]|leval[oa]|nascondil[oa]|eliminal[oa]|cancellal[oa]|rimuovil[oa])(?: pure| dal menu)?$/.test(t))return{actions:[...hold.actions,{kind:'hidden',id:asked.id,value:true}]}
  // «sì e la tagliata costa 20», «sì, poi la carbonara è finita»: il sì vale per la domanda, il resto è un comando in più.
  {const m=text.match(/^\s*(?:sì|si|ok|okay|esatto|certo|va bene|giusto)\s*[,;.!]*\s*(?:(?:e|poi|però|pero|ed|anche)\s+)?(.+)$/i);if(m&&/^(?:si|ok|okay|esatto|certo|va bene|giusto)\b/.test(t)&&holdFlat(m[1]!).split(' ').length>=2&&!yes.test(holdFlat(m[1]!)))return{actions:[...hold.actions,{kind:'hidden',id:asked.id,value:true}],rest:m[1]!.trim()}}
  if(no.test(t))return{actions:[...hold.actions],note:fill(copy.holdNotTouched,{piatto:safe(asked.name)})}
  const r=removal();if(r)return{actions:[...hold.actions,{kind:'hidden',id:r.id,value:true}]}
  return null}
 // Prezzo del piatto nuovo: «8», «8 euro», «otto», «a 8,50».
 const m=t.replace(/(\d) (\d{1,2})$/,'$1.$2').match(/^(?:(?:si|ok|allora|costa|fa|viene|a|al|prezzo|il prezzo e|mettilo a|mettila a|sono|fai)\s+)*(\d+(?:[.,]\d{1,2})?|[a-z]+)(?:\s+(?:euro|eur|euri))?$/)
 if(m){const v=/^\d/.test(m[1]!)?Number(m[1]!.replace(',','.')):wordNumber(m[1]!);if(v!==null&&Number.isFinite(v)&&v>0&&v<=500){const ask=hold.ask as Extract<HoldAsk,{type:'price'}>;return{actions:[...hold.actions,{kind:'create',sectionId:ask.sectionId,name:ask.name,price:Math.round(v*100)/100,description:null}]}}}
 // «no, togli bo»: la parola incerta era un «togli», non un piatto nuovo.
 const r=removal();if(r)return{actions:[...hold.actions,{kind:'hidden',id:r.id,value:true}],note:fill(copy.holdNotTouched,{piatto:safe((hold.ask as any).name)}).replace('Non ho toccato','Non ho aggiunto')}
 if(no.test(t))return{actions:[...hold.actions],note:fill(copy.holdNotTouched,{piatto:safe((hold.ask as any).name)}).replace('Non ho toccato','Non ho aggiunto')}
 return null
}

/** Comandi chiari su piatti esistenti, senza IA («la tagliata costa 20», «togli boh e che ne sacc»). null = non tutti chiari. */
export function clearChanges(text:string,refs:MenuRef[]):MenuAction[]|null{const out:MenuAction[]=[]
 for(const p of splitParts(text,refs)){const c=holdChangeOf(p,refs);if(c){out.push(c);continue}const prev=out.at(-1),hits=prev&&prev.kind==='hidden'&&prev.value?findDishes(p,refs):[];if(hits.length===1&&!/\d/.test(p)){out.push({kind:'hidden',id:hits[0]!.id,value:true});continue}return null}
 return out.length?out:null}
// ---------------- Annulla vero (10 minuti) ----------------
export type UndoItem={id:string,sectionId:string,before:any|null,after:any|null}
// Fase B (17/10): eliminazioni, spostamenti e categorie nuove/rinominate cambiano la struttura: si salva il menu INTERO di prima
// (`full.before`) e l'impronta di quello di dopo; «annulla» lo rimette solo se nel frattempo il menu non è cambiato.
export type UndoRecord={kind:'undo',at:number,items:UndoItem[],full?:{before:any[],after:string,names:{restored:string[],removed:string[],restoredMenus?:string[]}}}
const holdHash=(s:string)=>{let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619)}return (h>>>0).toString(16)+':'+s.length}
export const undoWindowMs=10*60*1000
const holdCanon=(v:any):string=>v===null||typeof v!=='object'?JSON.stringify(v??null):Array.isArray(v)?'['+v.map(holdCanon).join(',')+']':'{'+Object.keys(v).filter(k=>v[k]!==undefined).sort().map(k=>JSON.stringify(k)+':'+holdCanon(v[k])).join(',')+'}'
const holdItemsOf=(w:any)=>new Map<string,{item:any,sectionId:string}>(w.menus.flatMap((m:any)=>m.sections.flatMap((s:any)=>s.items.map((i:any)=>[i.id,{item:i,sectionId:s.id}]))))
// run Haiku 21/10: anche i campi del Menu (attivo/nascosto, nome) contano come struttura: «annulla» li rimette.
const holdSectionShape=(w:any)=>holdCanon(w.menus.map((m:any)=>({...m,sections:m.sections.map((s:any)=>({...s,items:undefined}))})))
/** Le voci cambiate da una pubblicazione WhatsApp (prima/dopo). null se cambia altro oltre ai piatti (sezioni, design). */
export function undoRecordFor(before:any,after:any,now=Date.now()):UndoRecord|null{
 if(holdCanon({...before,menus:undefined})!==holdCanon({...after,menus:undefined}))return null
 const a=holdItemsOf(before),b=holdItemsOf(after),items:UndoItem[]=[]
 const structural=holdSectionShape(before)!==holdSectionShape(after)||[...a].some(([id,y])=>!b.has(id)||b.get(id)!.sectionId!==y.sectionId)
 if(structural){const menuOf=(id:string)=>String((before.menus as any[]).find((m:any)=>m.sections.some((s:any)=>s.items.some((i:any)=>i.id===id)))?.name??'')
  // 22/10 notte: omonimi in Menu diversi (eliminati insieme) restano due righe, ognuna col suo Menu (prima: un nome solo, senza Menu).
  const pairs=[...a].filter(([id,y])=>!b.has(id)||b.get(id)!.sectionId!==y.sectionId||holdCanon(b.get(id)!.item)!==holdCanon(y.item)).map(([id,y])=>({n:String(y.item.name??''),m:menuOf(id)})).filter((p,i,xs)=>xs.findIndex(q=>q.n===p.n&&q.m===p.m)===i),removed=[...b].filter(([id])=>!a.has(id)).map(([,x])=>String(x.item.name??''))
  return{kind:'undo',at:now,items:[],full:{before:structuredClone(before.menus),after:holdHash(holdCanon(after.menus)),names:{restored:pairs.map(p=>p.n),removed,restoredMenus:pairs.map(p=>p.m)}}}}
 for(const [id,x] of b){const y=a.get(id);if(!y)items.push({id,sectionId:x.sectionId,before:null,after:structuredClone(x.item)});else if(holdCanon(y.item)!==holdCanon(x.item)||y.sectionId!==x.sectionId)items.push({id,sectionId:x.sectionId,before:structuredClone(y.item),after:structuredClone(x.item)})}
 for(const [id,y] of a)if(!b.has(id))return null
 return items.length&&items.length<=60?{kind:'undo',at:now,items}:null}
export const isUndoRequest=(text:string)=>/^(?:(?:no|scusa|aspetta|anzi|ok|allora|ops|ehm|senti)\s+)*(?:annulla(?: tutto| l ultima(?: modifica| cosa)?| la modifica(?: di prima)?| le modifiche(?: di prima)?| quello che hai fatto| quello| questo| la richiesta)?|torna(?:re)? indietro|torna (?:come|com) (?:prima|era)|torna com era|rimetti(?: tutto)? (?:come prima|com era|come era|come stava|come stavano)|rimettilo com era|rimettila com era|ripristina (?:come prima|com era)|disfa(?: tutto)?|undo)(?:\s+(?:per favore|grazie|dai))?$/.test(holdFlat(text))
/** Ripristina le voci se nessuna è cambiata dopo (dashboard o altro). Muta `w`. */
export function applyUndo(w:any,rec:UndoRecord):{ok:true,restored:string[],removed:string[]}|{ok:false,changed:string[]}{
 if(rec.full){if(holdHash(holdCanon(w.menus))!==rec.full.after){const b=holdItemsOf({menus:rec.full.before}),n=holdItemsOf(w),changed=[...n].filter(([id,x])=>{const y=b.get(id);return !y||holdCanon(y.item)!==holdCanon(x.item)}).map(([,x])=>String(x.item.name??''));return{ok:false,changed:changed.length?[...new Set(changed)].slice(0,4):['il menu']}}
  w.menus=structuredClone(rec.full.before);return{ok:true,restored:rec.full.names.restored,removed:rec.full.names.removed}}
 const now=holdItemsOf(w),changed:string[]=[]
 for(const it of rec.items){const cur=now.get(it.id);if(!cur||holdCanon(cur.item)!==holdCanon(it.after))changed.push(String((cur?.item??it.after??it.before)?.name??'?'))}
 if(changed.length)return{ok:false,changed:[...new Set(changed)]}
 const restored:string[]=[],removed:string[]=[]
 for(const it of rec.items){const sec=w.menus.flatMap((m:any)=>m.sections).find((s:any)=>s.items.some((i:any)=>i.id===it.id));if(!sec)continue;const k=sec.items.findIndex((i:any)=>i.id===it.id)
  if(it.before===null){sec.items.splice(k,1);removed.push(String(it.after?.name??''))}else{sec.items[k]=structuredClone(it.before);restored.push(String(it.before.name??''))}}
 return{ok:true,restored,removed}}
export function undoText(r:{restored:string[],removed:string[]}){return fill(copy.undoDone,{righe:[...r.restored.map(n=>fill(copy.undoRestored,{piatto:safe(n)})),...r.removed.map(n=>fill(copy.undoRemoved,{piatto:safe(n)}))].join('\n')})}
export const plainOf=plainText
