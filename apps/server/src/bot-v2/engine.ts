/** Bot titolare v2 — motore PURO (nessun I/O): stato × intent × snapshot → azioni, risposta, stato'. Vedi docs/bot-v2/SPEC.md §2 e §4.
 * Un solo percorso: il messaggio è prima letto come RISPOSTA allo stato in sospeso, altrimenti è un COMANDO nuovo. Una proposta in
 * sospeso non si perde mai: un comando nuovo si esegue e la proposta si ripete in coda. Tutti i testi vengono da `replies.ts`.
 * Le domande (`ask_menu`, `ask_dish`) tengono nel campo `text` la scheda originale e lo stato da ripristinare (JSON, vedi `park`):
 * la risposta riesegue la scheda col Menu/piatto scelto senza rileggere il testo. */
import {plain,type MenuAction,type MenuRef,type SectionRef} from '../lib/twilio-menu-ai.js'
import {menusIn,sameName,secMatch,expandAbbr,type RuleMenu} from '../lib/owner-brain-svuota.js'
import {dishCourse,fixSpelling} from '../lib/owner-brain-sera.js'
import {foodish,isFoodWord} from '../lib/food-words.js'
import {sameSection} from '../lib/twilio-menu-structure.js'
import {correctionPlan,correctionReply,ruleFromAnswer,lexKey,type SplitRule} from '../lib/dish-split.js'
import type {Doubt,Intent,ListPart,MenuPick,Saved,Snapshot,State,StepResult} from './types.js'
import * as R from './replies.js'
import {courseSynonym,GENERIC_DISH} from './reader.js'

const MIN=60*1000
export const STATE_TTL_MS=30*MIN
export const HISTORY_MS=10*MIN
type Propose=Extract<State,{kind:'propose'}>
type NamesCtx=Extract<State,{kind:'names_ctx'}>
type Keep=Propose|NamesCtx|null
type Lists={secId:string,names:string[]}[]
/** Risultato di un comando: `wrote` = sottomenu scritti/svuotati per intero (la parte della proposta su di essi decade). */
type Cmd=StepResult&{wrote?:{menuId:string,secIds:string[]}}
const IDLE:State={kind:'idle'}
const ctxName=(snap:Snapshot)=>(snap.menus.find(m=>m.id===(snap.ctxMenuId??SNAP_CTX))??snap.menus[0])?.name
const EMPTY_SNAP:Snapshot={menus:[],sections:[],items:[],history:[],now:0,lexicon:null}
const res=(reply:string,state:State=IDLE,more:Partial<Cmd>={}):Cmd=>({actions:[],reply,state,learn:[],...more})

// ---------- stato salvato ----------
/** Stato valido adesso: scaduto (30 min dall'ultimo aggiornamento) o assente → idle. */
export function expireState(saved:Saved|null|undefined,now:number):State{
 if(!saved||!saved.state||typeof saved.at!=='number'||now-saved.at>STATE_TTL_MS)return IDLE
 // il sottomenu appena svuotato e le domande valgono 10 minuti (§7.28); la proposta 30
 if(now-saved.at>HISTORY_MS){if(saved.state.kind==='names_ctx'||saved.state.kind.startsWith('ask_'))return IDLE
  if(saved.state.kind==='propose'&&saved.state.ctxSec){const {ctxSec:_c,...st}=saved.state;return st}}
 return saved.state}
type Parked={v2:1,intent:Intent,prev:State|null,mode?:'delete_menu'|'formula'}
const park=(intent:Intent,prev:State|null,mode?:'delete_menu'|'formula')=>JSON.stringify({v2:1,intent,prev,...(mode?{mode}:{})} satisfies Parked)
const unpark=(text:string):Parked|null=>{try{const o=JSON.parse(text);return o&&o.v2===1&&o.intent&&typeof o.intent.kind==='string'?o as Parked:null}catch{return null}}
/** La stessa scheda col Menu scelto (risposta a «Nel *Menu Giorno* o nel *Menu Cena*?»). */
export function withMenu(intent:Intent,menuId:string):Intent{return 'menu' in intent?{...intent,menu:{id:menuId}} as Intent:intent}

// ---------- dati ----------
const menuById=(snap:Snapshot,id:string|null|undefined)=>id?snap.menus.find(m=>m.id===id)??null:null
const secsOf=(snap:Snapshot,m:RuleMenu)=>snap.sections.filter(s=>s.menu===m.name)
const itemsOf=(snap:Snapshot,m:RuleMenu)=>snap.items.filter(r=>r.menu===m.name)
const isFixed=(m:RuleMenu)=>m.pricing==='fisso'
const vocabOf=(snap:Snapshot)=>snap.items.map(r=>r.name)
const secName=(snap:Snapshot,id:string)=>snap.sections.find(s=>s.id===id)?.name??''
const secOf=(word:string,secs:SectionRef[])=>{const w=plain(word).replace(/^(?:nei|negli|nelle|nel|nella|in|i|gli|le|tra i|fra i|sui)\s+/,'');const bare=(n:string)=>plain(n).replace(/^(?:il|lo|la|l|i|gli|le)\s+/,'');return w?secs.find(s=>plain(s.name)===w)??secs.find(s=>bare(s.name)===bare(w))??secs.find(s=>secMatch(s.name,w)||secMatch(bare(s.name),bare(w)))??courseSynonym(bare(w),secs)??null:null}
const courseSection=(name:string,secs:SectionRef[])=>{const c=dishCourse(name);if(!c)return null;const f=secs.filter(s=>sameSection(s.name,c));return f.length===1?f[0]!:null}
const isLunch=(m:{name:string})=>/\b(?:pranz\w*|giorno|mezzogiorno)\b/.test(plain(m.name))
const isDinner=(m:{name:string})=>/\b(?:cen[ae]|sera\w*)\b/.test(plain(m.name))

/** Nome nuovo come l'ha scritto il titolare: iniziale maiuscola, abbreviazioni note, accenti dal vocabolario del locale. Mai correzioni. */
export function dishName(said:string,vocab:string[]):string{
 const t=said.replace(/\s+/g,' ').trim(),b=/[a-zà-ù]/.test(t)?t:t.toLowerCase()
 const acc=new Map(vocab.flatMap(v=>v.split(/[^\p{L}']+/u)).filter(w=>!!w&&plain(w)!==w.toLowerCase()).map(w=>[plain(w),w.toLowerCase()] as const))
 return R.cap(expandAbbr(b).split(' ').map(w=>acc.get(plain(w))??w).join(' '))}
function findExisting(name:string,secId:string|null,items:MenuRef[]):MenuRef|null{
 const n0=(x:string)=>plain(x).replace(/^(?:il|lo|la|l|i|gli|le|un|una|uno)\s+/,'')
 const pick=(xs:MenuRef[])=>xs.find(r=>!r.hidden)??xs[0]??null
 const all=items.filter(r=>r.hidden?n0(r.name)===n0(name):sameName(r.name,name))
 if(!all.length){const g=sansGeneric(name,items,secId);return g?findExisting(g,secId,items):null} // 07/11: «pizza bufala» nelle Pizze = «Bufala»
 return pick(all.filter(r=>r.sectionId===secId))??pick(all)}

// ---------- Menu ----------
export type MenuResolution={kind:'one',menu:RuleMenu}|{kind:'ask',options:RuleMenu[]}|{kind:'none'}
function aliasMenus(alias:string,menus:RuleMenu[]):RuleMenu[]{
 const a=plain(alias);if(!a)return[]
 const bare0=(s:string)=>plain(s).replace(/^menu\s+(?:del\s+|di\s+)?/,'')
 {const eq=menus.filter(m=>bare0(m.name)===bare0(a));if(eq.length)return eq}
 {const said=menus.filter(m=>bare0(m.name).split(' ').length>1&&(' '+a+' ').includes(' '+bare0(m.name)+' '));if(said.length===1)return said}
 const out:RuleMenu[]=[]
 if(/\b(?:pranz\w*|mezzogiorno|mezzo giorno|giorno)\b/.test(a))out.push(...menus.filter(isLunch))
 if(/\b(?:cen[ae]|sera\w*|stasera|stassera)\b/.test(a))out.push(...menus.filter(isDinner))
 // «menu cena» con «Menu Cena» e «Cena di Natale»: vince il Menu il cui nome è tutto nel detto
 if(out.length>1){const full=out.filter(m=>(' '+a+' ').includes(' '+bare0(m.name)+' ')||bare0(m.name).split(' ').length===1);if(full.length===1)return full}
 if(out.length)return [...new Set(out)]
 const bare=(s:string)=>plain(s).replace(/^menu\s+/,'')
 const eq=menus.filter(m=>bare(m.name)===bare(a));if(eq.length)return eq
 const inc=menus.filter(m=>bare(m.name).includes(bare(a))||bare(a).includes(bare(m.name)));if(inc.length)return inc
 return menusIn(alias,menus)}
/** Menu di cui si parla: ultimo nominato negli ultimi 10 minuti (un messaggio del titolare con più Menu = ambiguo). */
export function historyMenu(snap:Snapshot):RuleMenu|null{
 const c=menuById(snap,snap.ctxMenuId);if(c)return c
 // SOLO i turni del titolare: i testi fissi del bot contengono esempi con nomi di Menu
 const turns=[...snap.history].filter(t=>t.role==='owner'&&snap.now-t.at<=HISTORY_MS).sort((a,b)=>b.at-a.at)
 for(const t of turns){const ms=menusIn(t.text,snap.menus);if(ms.length===1)return ms[0]!;if(ms.length>1)return null}
 return null}
/** Menu della scheda. `sections` = parole di sottomenu dette (restringono i Menu possibili); `ctxMenuId` = Menu dello stato in corso. */
export function resolveMenu(pick:MenuPick,snap:Snapshot,o:{sections?:string[],ctxMenuId?:string|null}={}):MenuResolution{
 const words=(o.sections??[]).filter(w=>plain(w))
 const fits=(m:RuleMenu)=>words.every(w=>!!secOf(w,secsOf(snap,m)))
 if(pick&&'id' in pick){const m=menuById(snap,pick.id);return m?{kind:'one',menu:m}:{kind:'none'}}
 if(pick&&'alias' in pick){const ms=aliasMenus(pick.alias,snap.menus);if(ms.length===1)return{kind:'one',menu:ms[0]!}
  if(!ms.length)return{kind:'none'};const f=ms.filter(fits);if(f.length===1)return{kind:'one',menu:f[0]!};return{kind:'ask',options:f.length?f:ms}}
 const cand=snap.menus.filter(fits)
 const ctx=menuById(snap,o.ctxMenuId);if(ctx&&cand.includes(ctx))return{kind:'one',menu:ctx}
 const h=historyMenu(snap);if(h&&cand.includes(h))return{kind:'one',menu:h}
 const fx=cand.filter(isFixed);if(fx.length===1)return{kind:'one',menu:fx[0]!};if(fx.length>1)return{kind:'ask',options:fx}
 if(cand.length===1)return{kind:'one',menu:cand[0]!};if(cand.length>1)return{kind:'ask',options:cand}
 return{kind:'none'}}
const askMenuState=(intent:Intent,options:RuleMenu[],keep:State|null):Cmd=>res(R.askMenu(options.map(m=>m.name)),{kind:'ask_menu',text:park(intent,keep),options:options.map(m=>m.id)})
const menuNotFound=(snap:Snapshot)=>res(R.menuNotFound(snap.menus.map(m=>m.name)))

// ---------- stato DOPO ----------
const newId=(secId:string,name:string)=>'new-'+secId+'-'+plain(name).replace(/ /g,'-')
/** I piatti come saranno dopo le azioni (eliminati tolti, creati aggiunti nel loro sottomenu, visibilità/prezzi/nomi aggiornati). */
export function afterItems(snap:Snapshot,actions:MenuAction[]):MenuRef[]{
 let out=snap.items.map(r=>({...r}))
 for(const a of actions){const x=a as any
  if(a.kind==='delete')out=out.filter(r=>r.id!==x.id)
  else if(a.kind==='hidden')out=out.map(r=>r.id===x.id?{...r,hidden:!!x.value}:r)
  else if(a.kind==='available')out=out.map(r=>r.id===x.id?{...r,available:!!x.value}:r)
  else if(a.kind==='price')out=out.map(r=>r.id===x.id?{...r,price:x.price}:r)
  else if(a.kind==='rename')out=out.map(r=>r.id===x.id?{...r,name:x.name}:r)
  else if(a.kind==='move'){const sec=snap.sections.find(s=>s.id===x.sectionId);if(sec)out=out.map(r=>r.id===x.id?{...r,sectionId:sec.id,section:sec.name,menu:sec.menu}:r)} // 08/11: spostamento dello stesso piatto
  else if(a.kind==='create'){const sec=snap.sections.find(s=>s.id===a.sectionId);if(!sec)continue
   const item:MenuRef={id:newId(a.sectionId,a.name),name:a.name,price:a.price,available:true,hidden:false,menu:sec.menu,section:sec.name,sectionId:sec.id}
   let at=a.afterId?out.findIndex(r=>r.id===a.afterId):-1
   if(at<0){for(let i=out.length-1;i>=0;i--)if(out[i]!.sectionId===a.sectionId){at=i;break}}
   if(at<0){const ord=snap.sections.map(s=>s.id),k=ord.indexOf(a.sectionId);for(let i=out.length-1;i>=0;i--){const j=ord.indexOf(out[i]!.sectionId??'');if(j>=0&&j<k){at=i;break}}}
   out.splice(at+1,0,item)}}
 return out}
/** Blocchi «*Sottomenu*\n• piatto (nuovo)» dei sottomenu toccati, nell'ordine del Menu. */
function blocks(snap:Snapshot,menu:RuleMenu,actions:MenuAction[],secIds:Set<string>):string[]{
 const after=afterItems(snap,actions),created=new Set(actions.filter(a=>a.kind==='create').map(a=>(a as any).sectionId+'|'+plain((a as any).name)))
 return secsOf(snap,menu).filter(s=>secIds.has(s.id)).map(s=>R.sectionBlock(s.name,after.filter(r=>r.sectionId===s.id&&!r.hidden).map(r=>({name:r.name,isNew:created.has(s.id+'|'+plain(r.name))}))))}

// ---------- elenchi ----------
type Resolved={lists:Lists,doubts:Doubt[],unknown:{word:string,names:string[]}[],notPlaced:string[],priceIgnored?:boolean,inferred?:boolean,dropped?:string[],without?:{name:string,secId:string|null}[]}
/** Pezzi che non sono piatti (rete sotto il lettore): numeri, aggettivi, comandi scritti come nome («sostituisci…», «senza…»). */
const NOT_DISH=/^(?:\d+|un[oa]?|due|tre|quattro|cinque|sei|sette|otto|nove|dieci|tant[ie]|poch[ie]|buon[ie]|buonissim\w*|ottim[ie]|quest[ie]|quell[ie]|tutt[ie]|niente|nulla|uguali?|gli stessi|le stesse|stess[ie])$|\b(?:come (?:ieri|prima|l altra volta|la settimana scorsa|sempre)|di ieri|lo stesso)\b|^(?:sostituisc\w*|cambi\w*|togli\w*|elimin\w*|senza|leva\w*|via|no|non)\b|\bno$/
const YESTERDAY=/\b(?:come (?:ieri|prima|l altra volta|la settimana scorsa|sempre)|di ieri|uguale|uguali|lo stesso|gli stessi|le stesse)\b/
const FIXED_PRICE=/^(.*?)\s+(?:a\s+)?\d+(?:[.,]\d{1,2})?\s*(?:€|euro)?$/i
function addNames(lists:Lists,secId:string,names:string[]){let l=lists.find(x=>x.secId===secId);if(!l){l={secId,names:[]};lists.push(l)}
 for(const n of names)if(!l.names.some(x=>sameName(x,n)))l.names.push(n)}
/** Pezzi della scheda → sottomenu del Menu. Il pezzo di un dubbio (`one`) entra nella lista se il lettore non l'ha già messo. */
function resolveLists(parts:ListPart[],menu:RuleMenu,snap:Snapshot,ctxSec:string|null|undefined):Resolved{
 const secs=secsOf(snap,menu),vb=vocabOf(snap),dn=(n:string)=>dishName(n,vb),out:Resolved={lists:[],doubts:[],unknown:[],notPlaced:[]}
 for(const p of parts){const ds=(p.doubts??[]).filter(d=>plain(d.one)&&d.parts.length>1),names:string[]=[]
  // il pezzo dubbio sta al suo posto fra i nomi (`at` = prima del nome n° at; assente o fuori = in fondo)
  const extra=ds.filter(d=>!p.names.some(n=>plain(n)===plain(d.one)))
  p.names.forEach((n,i)=>{for(const d of extra)if(d.at===i)names.push(d.one);if(plain(n))names.push(n)})
  for(const d of extra)if(d.at===undefined||d.at<0||d.at>=p.names.length)names.push(d.one)
  const word=(p.section??'').trim(),sec=word?secOf(word,secs):secs.find(s=>s.id===ctxSec)??null
  if(word&&!sec){const u=out.unknown.find(x=>x.word===word),nm=names.map(dn);if(u)u.names.push(...nm);else out.unknown.push({word,names:nm});continue}
  const where=(n:string)=>{if(sec)return sec;out.inferred=true;return courseSection(n,secs)??(secs.length===1?secs[0]!:null)}
  for(const n0 of names){let n=n0.trim()
   {const m=plain(n).match(/^senza\s+(?:(?:il|lo|la|l|i|gli|le)\s+)?(.+)$/);if(m){(out.without??=[]).push({name:m[1]!,secId:sec?.id??null});continue}}
   if(NOT_DISH.test(plain(n))){(out.dropped??=[]).push(n);continue}
   if(isFixed(menu)){const m=n.match(FIXED_PRICE);if(m&&plain(m[1]!)){n=m[1]!;out.priceIgnored=true}}
   const s=where(n);if(s)addNames(out.lists,s.id,[dn(n)]);else out.notPlaced.push(dn(n))}
  for(const d of ds){const s=where(d.one);if(s)out.doubts.push({secId:s.id,one:dn(d.one),parts:d.parts.map(dn)})}}
 out.lists=out.lists.filter(l=>l.names.length)
 return out}
/** §7.35: refusi nei nomi NUOVI → si chiede (mai correzione silenziosa). Nomi già in carta, nel lessico o nei dubbi restano come sono. */
function spellFix(lists:Lists,menu:RuleMenu,snap:Snapshot,skip:string[]=[]):{lists:Lists,original:Record<string,string>,lines:string[]}{
 const vocab=[...vocabOf(snap),...(snap.lexicon?.names??[])],items=itemsOf(snap,menu),original:Record<string,string>={},pairs:{said:string,fixed:string}[]=[]
 const out=lists.map(l=>({...l,names:l.names.map(n=>{
  if(skip.some(x=>plain(x)===plain(n))||findExisting(n,l.secId,items))return n
  // solo UNA lettera di differenza (§7.35), parola per parola; parole del locale o del lessico mai toccate
  // candidati SOLO dalla lista fissa di cucina (fixSpelling senza vocabolario), mai dai piatti del locale o dal lessico (errore del 28/10)
  const known=new Set(vocab.flatMap(v=>plain(v).split(' ')))
  // parola già nota anche nella lista larga di `food-words` (sonda: una lettera in più resta vicina solo a una parola che c'è davvero)
  const isKnown=(k:string)=>known.has(k)||isFoodWord(k)||foodish(k+'s') // 07/11 (Luisa): la sonda «+s» non copre le parole di 5 lettere («petto» → «pesto»)
  const f=n.split(/\s+/).map(w=>{const k=plain(w);if(k.length<5||isKnown(k))return w;const c=plain(fixSpelling(k,[]));return c!==k&&c.length>=5&&lev1(c,k)?c:w}).join(' ');if(plain(f)===plain(n))return n
  const fixed=dishName(f,vocab);original[fixed]=n;pairs.push({said:n.toLowerCase(),fixed});return fixed})}))
 return{lists:out,original,lines:pairs.length?[R.spellLine(pairs)]:[]}}
/** Piatti attuali del sottomenu non nominati (si eliminano con la sostituzione). */
function replaceIds(snap:Snapshot,menu:RuleMenu,secId:string,names:string[]):string[]{
 const items=itemsOf(snap,menu),stripped=(n:string)=>{const m=isFixed(menu)?null:n.match(PRICE_TAIL);return m&&plain(m[1]!)?existingIn(m[1]!.trim(),secId,items):null}
 const named=new Set(names.map(n=>(findExisting(n,secId,items)??stripped(n))?.id).filter((x):x is string=>!!x))
 return items.filter(r=>r.sectionId===secId&&!named.has(r.id)).map(r=>r.id)}
function listNotes(r:Resolved,menu:RuleMenu,snap:Snapshot):string[]{const secs=secsOf(snap,menu).map(s=>s.name),out:string[]=[]
 for(const u of r.unknown)out.push(R.unknownSecNames(u.names,u.word,menu.name,secs))
 if(r.priceIgnored)out.push(R.FIXED_NO_PRICE)
 return out}

// ---------- scrittura ----------
const PRICE_TAIL=/^(.*?)\s+(?:a\s+)?(\d+(?:[.,]\d{1,2})?)\s*(?:€|euro)?$/i
type Built={actions:MenuAction[],deleted:string[],already:{name:string,sec:string}[],needPrice:{name:string,secId:string}[],secIds:Set<string>,/** piatti già in carta col prezzo cambiato dall'elenco */priced?:{name:string,price:number}[]}
/** Azioni di un elenco: omonimo già nel Menu → riusato (torna visibile/disponibile), nuovo → creato (0 € nei Menu fissi), `clearIds`
 * non nominati → eliminati. Mai altri Menu. */
function buildWrite(menu:RuleMenu,lists:Lists,clearIds:string[],snap:Snapshot,exclude:Set<string>=new Set(),move=false):Built{
 const items=itemsOf(snap,menu).filter(r=>!exclude.has(r.id)),fixed=isFixed(menu),touched=new Set<string>(),keys=new Set<string>()
 const adds:MenuAction[]=[],already:Built['already']=[],needPrice:Built['needPrice']=[],secIds=new Set<string>(),priced:Built['priced']=[]
 for(const l of lists)for(const n of l.names){let ex=findExisting(n,l.secId,items),newPrice:number|null=null
  // 06/11 (rev. 6 B1, rev. 8 A11): «nei desserts il tiramisù a 6» col piatto già nello STESSO sottomenu = cambio di prezzo (uguale = «già in carta»), mai un doppione
  if(!ex&&!fixed){const m=n.match(PRICE_TAIL),e2=m&&plain(m[1]!)?existingIn(m[1]!.trim(),l.secId,items):null;if(e2){ex=e2;newPrice=Number(m![2]!.replace(',','.'))}}
  if(ex&&newPrice!==null){if(touched.has(ex.id))continue;touched.add(ex.id);secIds.add(l.secId)
   if(ex.hidden)adds.push({kind:'hidden',id:ex.id,value:false});if(ex.available===false)adds.push({kind:'available',id:ex.id,value:true})
   if(Number(ex.price)!==newPrice){adds.push({kind:'price',id:ex.id,price:newPrice});priced.push({name:ex.name,price:newPrice})}
   else if(!ex.hidden&&ex.available!==false)already.push({name:ex.name,sec:ex.section??secName(snap,l.secId)});continue}
  if(ex&&move&&!ex.hidden&&ex.sectionId&&ex.sectionId!==l.secId){if(touched.has(ex.id))continue;touched.add(ex.id);secIds.add(ex.sectionId);secIds.add(l.secId)
   adds.push({kind:'delete',id:ex.id,soft:true},{kind:'create',sectionId:l.secId,name:ex.name,price:fixed?0:ex.price,description:null});continue}
  if(ex){if(touched.has(ex.id))continue;touched.add(ex.id);secIds.add(ex.sectionId??l.secId)
   if(ex.hidden)adds.push({kind:'hidden',id:ex.id,value:false});if(ex.available===false)adds.push({kind:'available',id:ex.id,value:true})
   if(!ex.hidden&&ex.available!==false)already.push({name:ex.name,sec:ex.section??secName(snap,l.secId)});continue}
  let name=n,price=0;if(!fixed){const m=n.match(PRICE_TAIL);if(!m){
    // 06/11 (rev. 6 A4): nel sottomenu dove tutti i piatti visibili costano 0 (il pranzo di PortoFranco: si paga il «Menu Completo») il piatto nuovo nasce a 0
    if(zeroSection(snap,l.secId)){const key=l.secId+'|'+plain(n);if(!keys.has(key)){keys.add(key);adds.push({kind:'create',sectionId:l.secId,name:n,price:0,description:null});secIds.add(l.secId)};continue}
    if(!needPrice.some(x=>x.secId===l.secId&&plain(x.name)===plain(n)))needPrice.push({name:n,secId:l.secId});continue};name=R.cap(m[1]!.trim());price=Number(m[2]!.replace(',','.'))}
  const key=l.secId+'|'+plain(name);if(keys.has(key))continue;keys.add(key)
  adds.push({kind:'create',sectionId:l.secId,name,price,description:null});secIds.add(l.secId)}
 const dels=items.filter(r=>clearIds.includes(r.id)&&!touched.has(r.id))
 for(const r of dels)if(r.sectionId)secIds.add(r.sectionId)
 return{actions:[...dels.map(r=>({kind:'delete',id:r.id,soft:true}) as MenuAction),...adds],deleted:dels.map(r=>r.name),already,needPrice,secIds,priced}}
/** Il piatto con quel nome (sameName) già nel sottomenu `secId` (visibile prima), per staccare il prezzo in coda da un nome già in carta. */
/** 07/11 (Haiku vero, V36): «pizza bufala» con «Bufala» nelle Pizze = quel piatto; solo nei sottomenu che portano quel nome (pizze, pinse, panini, focacce…). */
const GENERIC_HEAD=/^(pizz|pins|panin|focacc|calzon|hamburger|burger|piadin|tramezzin|toast)\w*\s+(.+)$/
function sansGeneric(name:string,items:MenuRef[],secId?:string|null):string|null{const m=plain(name).replace(/^(?:il|lo|la|l|i|gli|le|un|una|uno)\s+/,'').match(GENERIC_HEAD);if(!m||m[2]!.length<3)return null
 const sec=items.find(r=>r.sectionId===secId)?.section??'';return plain(sec).includes(m[1]!)?m[2]!:null}
function existingIn(name:string,secId:string,items:MenuRef[]):MenuRef|null{const xs=items.filter(r=>r.sectionId===secId&&sameName(r.name,name))
 if(!xs.length){const g=sansGeneric(name,items,secId);if(g)return existingIn(g,secId,items)}
 return xs.find(r=>!r.hidden)??xs[0]??null}
/** Sottomenu con almeno un piatto visibile e TUTTI i visibili a 0 € (piatti compresi nel prezzo del Menu). */
const zeroSection=(snap:Snapshot,secId:string)=>{const v=snap.items.filter(r=>r.sectionId===secId&&!r.hidden);return v.length>0&&v.every(r=>!(Number(r.price)>0))}
/** Scrittura + risposta. Piatti alla carta senza prezzo → `ask_price` uno alla volta (catena), poi `prev`. */
function writeResult(menu:RuleMenu,b:Built,snap:Snapshot,notes:string[]=[],prev:State|null=null):Cmd{
 let ask:State|null=null,q:string|null=null
 if(b.needPrice.length){let chain:State|undefined=prev&&prev.kind!=='idle'?prev:undefined
  for(let i=b.needPrice.length-1;i>=0;i--){const x=b.needPrice[i]!,st:State={kind:'ask_price',menuId:menu.id,secId:x.secId,name:x.name};if(chain)st.prev=chain;chain=st}
  ask=chain!;const f=b.needPrice[0]!;q=R.askPrice(f.name,secName(snap,f.secId))}
 if(!b.actions.length)return res(R.join([q?null:b.already.length?R.alreadyThere(b.already,menu.name):R.NOTHING_TO_DO,...notes,q]),ask??IDLE)
 const priced=b.priced??[],only=priced.length>0&&b.actions.every(a=>a.kind==='price')
 // solo prezzi cambiati (nomi già in carta): la risposta del prezzo, senza l'elenco del sottomenu
 if(only)return res(R.join([priced.length===1?R.priceSet(priced[0]!.name,priced[0]!.price):R.pricesSet(priced),b.already.length?R.alreadyThere(b.already,menu.name):null,...notes,R.UNDO_TAIL,q]),ask??IDLE,{actions:b.actions})
 return res(R.join([R.updatedTitle(menu.name),...blocks(snap,menu,b.actions,b.secIds),b.deleted.length?R.deletedLine(b.deleted):null,priced.length?R.pricesChangedLine(priced):null,...notes,R.UNDO_TAIL,q]),ask??IDLE,
  {actions:b.actions,wrote:{menuId:menu.id,secIds:[...b.secIds]}})}
/** «In quale sottomenu metto X?»: i piatti senza portata riconoscibile; `prev` = stato da ripristinare dopo. */
function withSectionAsk(r:Cmd,menu:RuleMenu,names:string[],snap:Snapshot,prev:State|null):Cmd{
 if(!names.length)return r
 const secs=secsOf(snap,menu),st:State={kind:'ask_section',menuId:menu.id,names,options:secs.map(s=>s.id)}
 const p=r.state.kind!=='idle'?r.state:prev;if(p&&p.kind!=='idle')st.prev=p
 return{...r,state:st,reply:R.join([r.reply,R.askSection(names,secs.map(s=>s.name))])}}

// ---------- proposta ----------
const liveDoubts=(st:Pick<Propose,'lists'|'doubts'>)=>st.doubts.filter(d=>st.lists.some(l=>l.secId===d.secId&&l.names.some(n=>plain(n)===plain(d.one))))
function tidy(st:Propose):Propose{const lists=st.lists.filter(l=>l.names.length),out:Propose={kind:'propose',menuId:st.menuId,lists,clearIds:st.clearIds,doubts:[]}
 out.doubts=liveDoubts({lists,doubts:st.doubts});if(st.confirm)out.confirm=true;if(st.original){const o=Object.fromEntries(Object.entries(st.original).filter(([k])=>lists.some(l=>l.names.includes(k))));if(Object.keys(o).length)out.original=o};if(st.ctxSec&&!lists.some(l=>l.secId===st.ctxSec))out.ctxSec=st.ctxSec;return out}
const emptyProposal=(st:Propose)=>!st.lists.length&&!st.clearIds.length
const visibleClear=(st:Pick<Propose,'clearIds'>,snap:Snapshot)=>snap.items.filter(r=>st.clearIds.includes(r.id)&&!r.hidden)
/** Testo della proposta. `new` = appena fatta; `again` = ripetuta dopo una risposta; `pending` = in coda a un altro comando. */
function proposalText(st:Propose,snap:Snapshot,mode:'new'|'again'|'pending',o:{guessed?:boolean,lead?:string,notes?:string[],spell?:string[]}={}):string{
 const menu=menuById(snap,st.menuId);if(!menu)return ''
 const doubts=liveDoubts(st),rem=visibleClear(st,snap).map(r=>r.name),out:string[]=[]
 if(!st.lists.length){out.push(mode==='pending'?R.PENDING_HEAD_DELETE:o.lead??'',R.deleteProposal(menu.name,rem),R.CONFIRM_DELETE);return R.join(out)}
 const secOrder=secsOf(snap,menu).map(s=>s.id),lists=[...st.lists].sort((a,b)=>secOrder.indexOf(a.secId)-secOrder.indexOf(b.secId))
 const remOther=snap.items.some(r=>st.clearIds.includes(r.id)&&!r.hidden&&r.sectionId!==lists[0]!.secId)
 if(mode==='new'&&lists.length===1&&!remOther){out.push(R.PROPOSAL_TITLE);if(rem.length)out.push(R.removeLine(rem));out.push(R.proposalOne(secName(snap,lists[0]!.secId),menu.name,lists[0]!.names,rem.length>0))}
 else{out.push(mode==='pending'?R.PENDING_HEAD:mode==='new'?R.proposalHead(menu.name):o.lead??'');if(rem.length)out.push(R.removeLine(rem))
  for(const l of lists)out.push(mode==='new'?R.sectionBlock(secName(snap,l.secId),l.names.map(n=>({name:n,isNew:false}))):R.pendingBlock(secName(snap,l.secId),menu.name,l.names))}
 if(mode==='new'&&o.lead)out.unshift(o.lead)
 out.push(...(o.notes??[]))
 if(!doubts.length&&o.spell?.length){out.push(...o.spell);return R.join(out)}
 out.push(doubts.length?R.doubtLine(doubts[0]!):mode==='new'?(o.guessed?R.CONFIRM_GUESSED:R.CONFIRM_REPLACE):R.CONFIRM_AGAIN)
 return R.join(out)}
function writeProposal(st:Propose,snap:Snapshot):Cmd{
 const menu=menuById(snap,st.menuId);if(!menu)return res(R.PROPOSAL_EMPTY)
 const r=writeResult(menu,buildWrite(menu,st.lists,st.clearIds,snap),snap)
 return st.ctxSec&&!r.actions.some(a=>a.kind==='create'&&a.sectionId===st.ctxSec)?{...r,state:{kind:'names_ctx',menuId:st.menuId,secId:st.ctxSec}}:r}
/** Risolve il primo dubbio aperto (`one` = piatto solo, `split` = le parti), poi il prossimo dubbio o la scrittura. */
function answerDoubt(st:Propose,ans:'one'|'split',snap:Snapshot):Cmd{
 const d=liveDoubts(st)[0]!,learn=[ruleFromAnswer(d.one,d.parts,ans)]
 const lists=st.lists.map(l=>l.secId!==d.secId?l:{...l,names:l.names.flatMap(n=>plain(n)===plain(d.one)?(ans==='one'?[n]:d.parts):[n])})
 const next=tidy({...st,lists,doubts:st.doubts.filter(x=>x!==d)})
 // finiti i dubbi: si scrive, tranne se la proposta toglie piatti visibili (quella resta da confermare col «sì»)
 if(!liveDoubts(next).length&&!next.confirm&&!visibleClear(next,snap).length)return{...writeProposal(next,snap),learn,learnOrigin:'clarify'}
 return res(proposalText(next,snap,'again',{lead:R.DOUBT_OK}),next,{learn,learnOrigin:'clarify'})}
/** Elenco nuovo dentro la proposta: stesso sottomenu = la lista si sostituisce; altro sottomenu = si aggiunge; lo stesso piatto (sameName)
 * riscritto altrove si sposta. null = l'elenco non è per il Menu della proposta (diventa un comando). */
function mergeList(st:Propose,intent:Extract<Intent,{kind:'list'}>,snap:Snapshot):Cmd|null{
 const menu=menuById(snap,st.menuId);if(!menu)return null
 const words=intent.lists.map(l=>l.section).filter(w=>plain(w))
 if(intent.menu){const r=resolveMenu(intent.menu,snap,{sections:words});if(r.kind!=='one'||r.menu.id!==menu.id)return null}
 else if(!words.every(w=>secOf(w,secsOf(snap,menu))))return null
 // §7.15 «sono contorni» / «vanno nei contorni»: i piatti della proposta (un solo sottomenu) si spostano lì
 if(intent.lists.length===1&&!intent.lists[0]!.names.some(n=>plain(n))&&!(intent.lists[0]!.doubts??[]).length){
  const to=secOf(intent.lists[0]!.section,secsOf(snap,menu));if(!to||st.lists.length!==1)return null
  const from=st.lists[0]!.secId,fromItems=new Set(itemsOf(snap,menu).filter(x=>x.sectionId===from).map(x=>x.id))
  const next=tidy({...st,lists:[{secId:to.id,names:st.lists[0]!.names}],clearIds:st.clearIds.filter(id=>!fromItems.has(id)),doubts:st.doubts.map(d=>({...d,secId:to.id}))})
  return res(proposalText(next,snap,'new',{guessed:!!next.confirm}),next)}
 // 04/11 (prova avversaria): «aggiungi anche la tagliata» (senza sottomenu) con la proposta su UN sottomenu = stesso sottomenu della proposta
 const addOnly=!intent.replace&&intent.add===true
 const r=resolveLists(intent.lists,menu,snap,st.ctxSec??(addOnly&&st.lists.length===1?st.lists[0]!.secId:undefined)),notes=listNotes(r,menu,snap)
 if(!r.lists.length)return withSectionAsk(res(R.join([r.notPlaced.length?null:R.notUnderstood(menu.name),...notes,proposalText(st,snap,'pending')]),st),menu,r.notPlaced,snap,st)
 const sp=spellFix(r.lists,menu,snap,r.doubts.map(d=>d.one));if(sp.lines.length)r.lists=sp.lists
 const newSecs=new Set(r.lists.map(l=>l.secId)),newNames=r.lists.flatMap(l=>l.names)
 const items=itemsOf(snap,menu),secOfItem=(id:string)=>items.find(x=>x.id===id)?.sectionId
 // «aggiungi anche X» = X si AGGIUNGE alla proposta (stesso sottomenu: i piatti di prima e i «Tolgo …» restano), non la sostituisce
 if(addOnly){const lists=[...st.lists.map(l=>{const add=r.lists.filter(x=>x.secId===l.secId).flatMap(x=>x.names).filter(n=>!l.names.some(y=>sameName(y,n)));return add.length?{...l,names:[...l.names,...add]}:l}),...r.lists.filter(x=>!st.lists.some(l=>l.secId===x.secId))]
  const next=tidy({...st,lists,doubts:[...st.doubts,...r.doubts],confirm:!!st.confirm||!!intent.guessed})
  if(visibleClear(next,snap).length)next.confirm=true
  if(sp.lines.length){next.original={...(next.original??{}),...sp.original};next.confirm=true}
  return withSectionAsk(res(proposalText(next,snap,'new',{guessed:true,notes,spell:sp.lines}),next),menu,r.notPlaced,snap,next)}
 let lists=st.lists.filter(l=>!newSecs.has(l.secId)).map(l=>({...l,names:l.names.filter(n=>!newNames.some(x=>sameName(x,n)))}))
 lists=[...lists,...r.lists]
 let clearIds=st.clearIds.filter(id=>!newSecs.has(secOfItem(id)??''))
 if(intent.replace)for(const l of r.lists)clearIds=[...clearIds,...replaceIds(snap,menu,l.secId,l.names)]
 const next=tidy({...st,lists,clearIds,doubts:[...st.doubts.filter(d=>!newSecs.has(d.secId)),...r.doubts],confirm:!!st.confirm||!!intent.guessed})
 if(visibleClear(next,snap).length)next.confirm=true
 if(sp.lines.length){next.original={...(next.original??{}),...sp.original};next.confirm=true}
 // «no sono 3: A, B, C»: elenco riscritto con confini certi sullo stesso sottomenu della proposta = la correzione, si scrive subito
 if(intent.replace&&!intent.guessed&&!r.doubts.length&&!r.notPlaced.length&&r.lists.every(l=>st.lists.some(x=>x.secId===l.secId))&&!liveDoubts(next).length&&!visibleClear(next,snap).length)return writeProposal(next,snap)
 return withSectionAsk(res(proposalText(next,snap,'new',{guessed:true,notes,spell:sp.lines}),next),menu,r.notPlaced,snap,next)}
const KEEP_REST=/^(?:(?:ok|si|va bene|allora)\s+)?(?:il resto (?:resta|rimane) (?:uguale|cosi|com e)|gli altri (?:restano|rimangono) (?:cosi|uguali|come sono)|basta cosi|il resto (?:va bene|uguale)|tutto il resto (?:resta|rimane) (?:uguale|cosi))$/
/** Risposta alla proposta in sospeso. null = non è una risposta (comando nuovo). */
function answerPropose(st:Propose,intent:Intent,snap:Snapshot):Cmd|null{
 const doubts=liveDoubts(st)
 switch(intent.kind){
  case 'yes':if(snap.voice&&intent.source!=='rules')return res(R.join([R.VOICE_YES_ASK,proposalText(st,snap,'pending')]),st) // 03/11: dal vocale «sì» vale solo se lo dicono le regole
   return doubts.length?res(R.join([R.DOUBT_FIRST,R.doubtLine(doubts[0]!)]),st):writeProposal(st,snap)
  case 'as_written':{if(doubts.length)return res(R.join([R.DOUBT_FIRST,R.doubtLine(doubts[0]!)]),st)
   const o=st.original??{};return writeProposal({...st,lists:st.lists.map(l=>({...l,names:l.names.map(n=>o[n]?R.cap(o[n]!.replace(/\s+/g,' ').trim()):n)}))},snap)}
  case 'no':return res(R.PROPOSAL_DROPPED,st.ctxSec?{kind:'names_ctx',menuId:st.menuId,secId:st.ctxSec}:IDLE)
  case 'number':{if(!doubts.length)return res(R.join([R.NUMBER_NO_DOUBT,proposalText(st,snap,'pending')]),st) // mai svuotare la proposta per un numero
   const d=doubts[0]!
   if(intent.n===1)return answerDoubt(st,'one',snap);if(intent.n===d.parts.length)return answerDoubt(st,'split',snap)
   return res(R.join([R.DOUBT_AGAIN,R.doubtLine(d)]),st)}
  case 'join':return doubts.length?answerDoubt(st,'one',snap):res(R.join([R.WHICH_JOIN,proposalText(st,snap,'pending')]),st)
  case 'split':{if(doubts.length)return answerDoubt(st,'split',snap)
   const c=st.lists.flatMap(l=>l.names).filter(n=>/\s(?:e|ed)\s/i.test(n))
   if(c.length===1){const r=correctProposal(st,{kind:'correction',phrase:c[0]!,how:'split',confidence:1,source:'rules'},snap);if(r)return r}
   return res(R.join([R.WHICH_SPLIT,proposalText(st,snap,'pending')]),st)}
  case 'correction':{const ans=intent.how==='join'?'one':'split'
   const d=doubts.find(x=>sameName(x.one,intent.phrase)||lexKey(x.one)===lexKey(intent.phrase))
   if(d&&d===doubts[0])return answerDoubt(st,ans,snap)
   if(d){const rest=st.doubts.filter(x=>x!==d);return answerDoubt({...st,doubts:[d,...rest]},ans,snap)}
   return correctProposal(st,intent,snap)}
  case 'list':return mergeList(st,intent,snap)
  case 'other':return KEEP_REST.test(plain(intent.text))?answerPropose(st,{kind:'yes',confidence:1,source:'rules'},snap):null
  case 'swap':{// «togli lasagna metti rigatoni» con la lasagna solo nella proposta → sostituzione DENTRO la proposta (§7.14)
   const outs=intent.out.filter(n=>plain(n)),vb=vocabOf(snap);if(!outs.length||!outs.every(o=>st.lists.some(l=>l.names.some(n=>sameName(n,o)))))return null
   const ins=intent.in.filter(n=>plain(n)).map(n=>dishName(n,vb));let used=false
   const lists=st.lists.map(l=>({...l,names:l.names.flatMap(n=>{if(!outs.some(o=>sameName(n,o)))return[n];if(used)return[];used=true;return ins})}))
   const next=tidy({...st,lists});return res(proposalText(next,snap,'new',{guessed:!!next.confirm}),next)}
  case 'remove':{const hit=(n:string)=>intent.names.some(x=>sameName(x,n));if(!st.lists.some(l=>l.names.some(hit)))return null
   const dropped=st.lists.flatMap(l=>l.names.filter(hit)),next=tidy({...st,lists:st.lists.map(l=>({...l,names:l.names.filter(n=>!hit(n))}))})
   if(emptyProposal(next))return res(R.PROPOSAL_EMPTY,next.ctxSec?{kind:'names_ctx',menuId:st.menuId,secId:next.ctxSec}:IDLE)
   return res(proposalText(next,snap,'again',{lead:R.droppedFromProposal(dropped)}),next)}
  default:return null}}
/** «X e Y sono due piatti» / «X e Y è un piatto solo» su un piatto della proposta (senza dubbio aperto): si corregge la proposta. */
function correctProposal(st:Propose,intent:Extract<Intent,{kind:'correction'}>,snap:Snapshot):Cmd|null{
 const key=lexKey(intent.phrase),vb=vocabOf(snap)
 if(intent.how==='split'){
  for(const l of st.lists){const n=l.names.find(x=>lexKey(x)===key||sameName(x,intent.phrase));if(!n)continue
   const parts=n.split(/\s+(?:e|ed)\s+/i).map(x=>dishName(x,vb)).filter(Boolean);if(parts.length<2)continue
   const next=tidy({...st,lists:st.lists.map(x=>x!==l?x:{...x,names:x.names.flatMap(y=>y===n?parts:[y])})})
   return res(proposalText(next,snap,'again',{lead:R.DOUBT_OK}),next,{learn:[ruleFromAnswer(n,parts,'split')],learnOrigin:'correction'})}
  return null}
 for(const l of st.lists)for(let i=0;i<l.names.length;i++)for(let j=i+1;j<l.names.length;j++){
  const seq=l.names.slice(i,j+1);if(lexKey(seq.join(' e '))!==key)continue
  const one=dishName(intent.phrase,vb),names=[...l.names.slice(0,i),one,...l.names.slice(j+1)]
  const next=tidy({...st,lists:st.lists.map(x=>x!==l?x:{...x,names})})
  return res(proposalText(next,snap,'again',{lead:R.DOUBT_OK}),next,{learn:[ruleFromAnswer(one,seq,'one')],learnOrigin:'correction'})}
 return null}

// ---------- comandi ----------
let SNAP_CTX:string|null=null
const ctxMenu=(keep:Keep)=>keep?.menuId??SNAP_CTX
const ctxSecOf=(keep:Keep)=>keep?.kind==='names_ctx'?keep.secId:keep?.kind==='propose'?keep.ctxSec:undefined
function cmdClear(intent:Extract<Intent,{kind:'clear'}>,snap:Snapshot,keep:Keep):Cmd{
 const words=intent.sections==='all'?[]:intent.sections.filter(w=>plain(w))
 const mr=resolveMenu(intent.menu,snap,{sections:words,ctxMenuId:ctxMenu(keep)})
 if(mr.kind==='ask')return askMenuState(intent,mr.options,keep);if(mr.kind==='none')return menuNotFound(snap)
 const menu=mr.menu,secs=secsOf(snap,menu),keepNames=(intent.keep??[]).filter(n=>plain(n))
 const kept=itemsOf(snap,menu).filter(r=>keepNames.some(k=>sameName(r.name,k)||findDish(k,[r]).length>0)),items=itemsOf(snap,menu).filter(r=>!kept.includes(r))
 const keptNote=kept.length?[R.keptLine(kept.filter(r=>!r.hidden).map(r=>r.name))]:[]
 if(intent.sections==='all'||!words.length){
  if(!items.length)return res(R.menuAlreadyEmpty(menu.name))
  if(!intent.menu&&isFixed(menu)){const st:State={kind:'ask_confirm',intent:{...intent,menu:{id:menu.id},confidence:1,source:'rules'},question:R.confirmClearMenu(menu.name,items.length)};if(keep)st.prev=keep;return res(st.question,st)}
  if(!isFixed(menu))return res(proposalText({kind:'propose',menuId:menu.id,lists:[],clearIds:items.map(r=>r.id),doubts:[]},snap,'new'),{kind:'propose',menuId:menu.id,lists:[],clearIds:items.map(r=>r.id),doubts:[]})
  const actions=items.map(r=>({kind:'delete',id:r.id,soft:true}) as MenuAction)
  return res(R.join([R.clearedTitle(menu.name),kept.length?null:R.menuClearedBody(items.length,secs.filter(s=>items.some(r=>r.sectionId===s.id)).map(s=>s.name),true),R.deletedLine(items.map(r=>r.name)),...keptNote,R.NEW_DISHES_HINT,R.UNDO_TAIL]),IDLE,
   {actions,wrote:{menuId:menu.id,secIds:secs.map(s=>s.id)}})}
 const hit=words.map(w=>({w,s:secOf(w,secs)})),unknown=hit.filter(x=>!x.s).map(x=>x.w),target=[...new Set(hit.map(x=>x.s).filter((s):s is SectionRef=>!!s))]
 if(!target.length)return res(R.unknownSection(unknown,menu.name,secs.map(s=>s.name)))
 const ids=new Set(target.map(s=>s.id)),gone=items.filter(r=>r.sectionId&&ids.has(r.sectionId))
 const ctx:State=target.length===1?{kind:'names_ctx',menuId:menu.id,secId:target[0]!.id}:IDLE
 const note=unknown.length?[R.unknownSection(unknown,menu.name,secs.map(s=>s.name))]:[]
 if(!gone.length)return res(R.join([R.sectionsAlreadyEmpty(target.map(s=>s.name),menu.name),...note]),ctx)
 if(!isFixed(menu)){const st:Propose={kind:'propose',menuId:menu.id,lists:[],clearIds:gone.map(r=>r.id),doubts:[]};return res(proposalText(st,snap,'new'),st)}
 const actions=gone.map(r=>({kind:'delete',id:r.id,soft:true}) as MenuAction)
 return res(R.join([R.updatedTitle(menu.name),...blocks(snap,menu,actions,ids),R.deletedLine(gone.map(r=>r.name)),...keptNote,...note,R.sectionHint(target[0]!.name),R.UNDO_TAIL]),ctx,
  {actions,wrote:{menuId:menu.id,secIds:[...ids]}})}
function cmdList(intent:Extract<Intent,{kind:'list'}>,snap:Snapshot,keep:Keep):Cmd{
 const words=intent.lists.map(l=>l.section).filter(w=>plain(w))
 let mr=resolveMenu(intent.menu,snap,{sections:words,ctxMenuId:ctxMenu(keep)})
 // 06/11 (rev. 6 A12): una parola di sottomenu che nessun Menu ha («nelle zuppe») non è un Menu sconosciuto: Menu di contesto, unico Menu o «quale Menu?»
 if(mr.kind==='none'&&!intent.menu&&words.length){const c=ctxMenuOf(snap,keep);if(c)mr={kind:'one',menu:c};else if(snap.menus.length===1)mr={kind:'one',menu:snap.menus[0]!};else if(snap.menus.length>1)mr={kind:'ask',options:snap.menus}}
 if(mr.kind==='ask')return askMenuState(intent,mr.options,keep);if(mr.kind==='none')return menuNotFound(snap)
 if(!intent.replace&&intent.lists.length===1&&!intent.lists[0]!.names.some(n=>plain(n))&&!(intent.lists[0]!.doubts??[]).length){
  const sec=secOf(intent.lists[0]!.section,secsOf(snap,mr.menu))
  if(sec)return res(R.whatToInsert(sec.name,mr.menu.name),{kind:'names_ctx',menuId:mr.menu.id,secId:sec.id})}
 const menu=mr.menu,r=resolveLists(intent.lists,menu,snap,ctxMenu(keep)===menu.id?ctxSecOf(keep):undefined),notes=listNotes(r,menu,snap)
 const justRemoved=(n:string)=>{const x=recentRemoval(n,snap),at=snap.recent?.at??0;return !!x?.secId&&x.last&&!snap.history.some(t=>t.role==='owner'&&t.at>at)}
 if(!r.lists.length&&r.notPlaced.length&&!r.unknown.length&&r.notPlaced.every(justRemoved))return cmdRestore(r.notPlaced,intent.menu,snap,keep)
 if(!r.lists.length&&!r.notPlaced.length&&r.without?.length){const w=r.without[0]!,its=itemsOf(snap,menu).filter(x=>!x.hidden&&(!w.secId||x.sectionId===w.secId)),hs=findDish(w.name,its)
  // «senza le carote»: un solo piatto per nome (non per refuso) → tolto subito, con «annulla»
  if(hs.length===1&&!typoOnly(hs[0]!,w.name))return cmdSwap({kind:'remove',menu:{id:menu.id},names:[w.name],confidence:1,source:'rules'},snap,keep,{[plain(w.name)]:hs[0]!.id})
  if(hs.length===1){const h=hs[0]!;return res(R.dishTypo(h.name,h.menu,h.section),{kind:'ask_dish',text:park({kind:'remove',menu:{id:menu.id},names:[w.name],confidence:1,source:'rules'},keep),word:plain(w.name),options:[h.id],forced:{}})}
  if(hs.length>1){const opts=hs.slice(0,4);return res(R.dishWhich(w.name,opts),{kind:'ask_dish',text:park({kind:'remove',menu:{id:menu.id},names:[w.name],confidence:1,source:'rules'},keep),word:plain(w.name),options:opts.map(h=>h.id),forced:{}})}
  return res(R.dishNotFound([w.name],menu.name))}
 if(!r.lists.length&&!r.notPlaced.length&&r.dropped?.length)return res(r.dropped.some(n=>YESTERDAY.test(plain(n)))?R.NO_YESTERDAY:R.notUnderstood(menu.name))
 if(!r.lists.length)return r.notPlaced.length?withSectionAsk(res(R.join(notes)),menu,r.notPlaced,snap,keep):res(R.join([R.NOTHING_TO_DO,...notes]))
 const emptied=intent.replace?intent.lists.filter(l=>plain(l.section)&&!l.names.some(n=>plain(n))&&!(l.doubts??[]).length).map(l=>secOf(l.section,secsOf(snap,menu))).filter((x):x is SectionRef=>!!x&&!r.lists.some(y=>y.secId===x.id)):[]
 const clearIds=intent.replace?[...r.lists.flatMap(l=>replaceIds(snap,menu,l.secId,l.names)),...itemsOf(snap,menu).filter(x=>emptied.some(e=>e.id===x.sectionId)).map(x=>x.id)]:[]
 const sp=spellFix(r.lists,menu,snap,r.doubts.map(d=>d.one));if(sp.lines.length){r.lists=sp.lists;notes.push(...sp.lines)}
 const st:Propose={kind:'propose',menuId:menu.id,lists:r.lists,clearIds,doubts:r.doubts}
 if(sp.lines.length){st.original=sp.original;st.confirm=true}
 if(intent.guessed||visibleClear(st,snap).length)st.confirm=true
 // rev. 7 B3: un nome generico («Primo», «Pesce») non si scrive mai senza conferma
 if(st.lists.some(l=>l.names.some(n=>GENERIC_DISH.test(plain(n)))))st.confirm=true
 if(st.confirm||r.doubts.length)return withSectionAsk(res(proposalText(st,snap,'new',{guessed:!!intent.guessed,notes:sp.lines.length?notes.filter(n=>!sp.lines.includes(n)):notes,spell:sp.lines}),tidy(st)),menu,r.notPlaced,snap,keep)
 if(!intent.replace){const its=itemsOf(snap,menu),mv=r.lists.flatMap(l=>l.names.map(n=>({l,ex:findExisting(n,l.secId,its)}))).filter(x=>x.ex&&!x.ex.hidden&&x.ex.sectionId!==x.l.secId&&!its.some(i=>i.sectionId===x.l.secId&&sameName(i.name,x.ex!.name)))
  if(mv.length&&!confirmed(intent))return askConfirm({...intent,menu:{id:menu.id}},R.confirmMove(mv.map(x=>x.ex!.name),mv[0]!.ex!.section??'',secName(snap,mv[0]!.l.secId),menu.name,menu.name),keep)
  if(mv.length){const w=writeResult(menu,buildWrite(menu,r.lists,clearIds,snap,new Set(),true),snap,notes,keep);return{...w,reply:w.reply.replace(R.UNDO_TAIL,R.movedLine(mv.map(x=>x.ex!.name))+'\n\n'+R.UNDO_TAIL)}}}
 return withSectionAsk(writeResult(menu,buildWrite(menu,r.lists,clearIds,snap),snap,notes,keep),menu,r.notPlaced,snap,keep)}
/** Piatti esistenti con quel nome: nome intero → inizio del nome / parole uguali o stessa radice → refuso; il primo livello che trova vince. */
const SIGSTOP=new Set(['al','alla','alle','allo','all','ai','agli','di','del','della','dello','dei','degli','delle','dell','con','e','ed','in','la','il','lo','l','le','i','gli','un','una','uno','da','nel','nella','sul','sulla','a'])
const sig=(s:string)=>plain(s).split(' ').filter(w=>w&&!SIGSTOP.has(w))
const stem=(w:string)=>w.length>4?w.replace(/[aeio]$/,''):w
const lev1=(a:string,b:string)=>{if(Math.abs(a.length-b.length)>1)return false;let i=0,j=0,e=0;while(i<a.length&&j<b.length){if(a[i]===b[j]){i++;j++;continue}if(++e>1)return false;if(a.length>b.length)i++;else if(b.length>a.length)j++;else{i++;j++}}return e+(a.length-i)+(b.length-j)<=1}
const lev2=(a:string,b:string)=>{if(Math.abs(a.length-b.length)>2)return false;const d:number[][]=[];for(let i=0;i<=a.length;i++){d[i]=[i];for(let j=1;j<=b.length;j++)d[i]![j]=i?Math.min(d[i-1]![j]!+1,d[i]![j-1]!+1,d[i-1]![j-1]!+(a[i-1]===b[j-1]?0:1)):j}return d[a.length]![b.length]!<=2}
/** 06/11 (rev. 6 A13 / rev. 7 M4): «la pizza margherita», «la pinsa classica», «il panino X»: la parola del genere davanti non è nel nome in carta →
 * se il nome intero non si trova, si riprova senza; fra più piatti vincono quelli del sottomenu di quel genere (PINSE per «pinsa»). */
const GENRE=/^(?:(?:il|lo|la|l|i|gli|le|un|una|uno)\s+)?(pizz[ae]|pins[ae]|panin[oi]|burger|hamburger|cocktails?|birr[ae]|vin[oi]|calice(?:\s+di)?|bicchiere(?:\s+di)?)\s+(.+)$/
export function findDish(said:string,items:MenuRef[],inner=false):MenuRef[]{
 const h=findDish0(said,items,inner);if(h.length)return h
 const m=plain(said).match(GENRE);if(!m||m[2]!.length<3)return h
 const h2=findDish0(m[2]!,items,inner),g=m[1]!.split(' ')[0]!,own=h2.filter(x=>!!x.section&&(sameSection(x.section,g)||plain(x.section).split(' ').some(w=>sameSection(w,g))))
 return own.length?own:h2}
function findDish0(said:string,items:MenuRef[],inner=false):MenuRef[]{
 const s=sig(said);if(!s.length||said.trim().length<3)return[]
 // 06/11 (rev. 6 A3): il nome esatto letterale (senza articolo) vince sulle varianti di radice: «la fresca» = FRESCA, non i tre Fresco
 {const lit0=(x:string)=>plain(x).replace(/^(?:il|lo|la|l|i|gli|le|un|una|uno)\s+/,''),k=lit0(said),lit=items.filter(r=>lit0(r.name)===k);if(lit.length)return lit}
 const sEq=(a:string,b:string)=>a===b||stem(a)===stem(b)
 const ex=items.filter(r=>{const n=sig(r.name);return n.length===s.length&&s.every((w,k)=>sEq(w,n[k]!))});if(ex.length)return ex
 const sub=items.filter(r=>{const n=sig(r.name);return s.every((w,k)=>n[k]!==undefined&&sEq(w,n[k]!))});if(sub.length)return sub
 const ty=items.filter(r=>sameName(r.name,said));if(ty.length)return ty
 const wEq=(a:string,b:string)=>sEq(a,b)||(a.length>=5&&b.length>=5&&lev1(a,b))
 const sub2=items.filter(r=>{const n=sig(r.name);return s.every((w,k)=>n[k]!==undefined&&wEq(w,n[k]!))});if(sub2.length)return sub2
 const ty2=items.filter(r=>{const n=sig(r.name);return s.length<=n.length&&s.every((w,k)=>w===n[k]||(w.length>=7&&n[k]!.length>=7&&lev2(w,n[k]!))||(w.length>=5&&n[k]!.length>=5&&lev1(w,n[k]!)))});if(ty2.length)return ty2
 // 04/11 (prova avversaria): «togli la puttanesca», «la norma è finita», «la totò a 11» = parola interna del nome («Spaghetti alla puttanesca»):
 // solo parole di almeno 4 lettere e non generiche (pasta, insalata, patate…), tutte nel nome; più piatti → la domanda «quale?» di sempre.
 // `inner` = seconda passata dei chiamanti, DOPO che il nome dall'inizio non ha trovato niente in nessun perimetro
 if(!inner||!s.every(w=>w.length>=4&&!GENERIC_W.has(w)))return[]
 return items.filter(r=>{const n=sig(r.name.replace(/\([^)]*\)/g,' '));return n.length>s.length&&s.every(w=>n.some(x=>sEq(w,x)))})} // rev. v251 A4: mai per una parola fra parentesi (ingredienti)
/** 08/11 (vocali): un solo piatto in carta con una parola uguale a quella detta tranne la PRIMA lettera, fra consonanti simili (f/p, b/v, t/d, c/g, s/z, m/n, l/r) */
const SIMF=['pbfv','td','cgkq','sz','mn','lr'],simF=(a:string,b:string)=>a!==b&&SIMF.some(g=>g.includes(a)&&g.includes(b))
function voiceNear(said:string,items:MenuRef[]):MenuRef|null{
 const ws=sig(said).filter(w=>w.length>=5);if(!ws.length||findDish(said,items).length)return null
 const hit=(w:string,n:string[])=>n.some(d=>d.length===w.length&&simF(w[0]!,d[0]!)&&d.slice(1)===w.slice(1))
 const hs=items.filter(r=>{const n=sig(r.name);return ws.some(w=>hit(w,n))&&ws.every(w=>n.includes(w)||hit(w,n))})
 const names=[...new Set(hs.map(h=>plain(h.name)))];return names.length===1&&hs.length===1?hs[0]!:null}
const GENERIC_W=new Set('pasta pizza pizze insalata insalate piatto piatti menu casa misto mista misti miste fritto fritti fritta salsa sugo crema carne pesce verdure verdura formaggi formaggio mare terra forno griglia stagione panna pomodoro pomodori pomodorini patate olio burro riso brodo zuppa torta dolce primo secondo contorno antipasto antipasti primi secondi contorni dolci porzione mezza mezzo grande piccola piccolo media medio della alla'.split(' '))
/** Riscontro solo per refuso (non per nome intero né per inizio del nome con parole uguali/stessa radice). */
const typoOnly=(item:MenuRef,said:string):boolean=>{const sn=sig(item.name),ok=(t:string)=>sig(t).every((w,k)=>sn[k]!==undefined&&(w===sn[k]||stem(w)===stem(sn[k]!)))
 if(ok(said))return false;const g=plain(said).match(GENRE);return !(g&&ok(g[2]!))} // «la pizza margherita» = Margherita per nome, non per refuso
function dishScopes(pick:MenuPick,snap:Snapshot,keep:Keep):MenuRef[][]{
 if(pick){const r=resolveMenu(pick,snap);if(r.kind==='one')return[itemsOf(snap,r.menu)];if(r.kind==='ask')return[snap.items.filter(i=>r.options.some(m=>m.name===i.menu))];return[snap.items]}
 const out:MenuRef[][]=[],c=menuById(snap,ctxMenu(keep)),h=historyMenu(snap)
 if(c)out.push(itemsOf(snap,c));if(h)out.push(itemsOf(snap,h))
 out.push(snap.items) // omonimi in più Menu senza Menu detto → domanda (mai il Menu fisso a ipotesi)
 return out}
/** Piatti da togliere: uno per nome detto; omonimi o refuso → `ask_dish`. */
function resolveOuts(intent:Extract<Intent,{kind:'swap'|'remove'|'rename'|'move_dish'}>,said:string[],snap:Snapshot,keep:Keep,forced:Record<string,string>):{hits:MenuRef[],notFound:string[]}|{ask:Cmd}{
 const scopes=dishScopes(intent.menu,snap,keep),hits:MenuRef[]=[],notFound:string[]=[]
 for(const s of said){const k=plain(s),fs=(forced[k]??'').split(',').map(id=>snap.items.find(r=>r.id===id)).filter((r):r is MenuRef=>!!r)
  if(fs.length){hits.push(...fs);continue} // «tutti» = tutti gli omonimi proposti
  let hs:MenuRef[]=[];for(const inner of [false,true]){for(const sc of scopes){hs=findDish(s,sc,inner);if(hs.length)break}if(hs.length)break}
  if(!hs.length){notFound.push(s);continue}
  if(hs.length>1){const v=hs.filter(h=>!h.hidden);if(v.length===1)hs=v}
  if(hs.length>1){const opts=hs.slice(0,4);return{ask:res(R.dishWhich(s,opts),{kind:'ask_dish',text:park(intent,keep),word:k,options:opts.map(h=>h.id),forced})}}
  const h=hs[0]!;if(typoOnly(h,s))return{ask:res(R.dishTypo(h.name,h.menu,h.section),{kind:'ask_dish',text:park(intent,keep),word:k,options:[h.id],forced})}
  hits.push(h)}
 return{hits,notFound}}
/** 07/11 (Ale): «rinomina X in Y» = azione `rename` sullo stesso piatto. X si risolve come «togli X» (omonimi/refusi → domanda); Y già in carta nello stesso Menu → niente. */
function cmdRename(intent:Extract<Intent,{kind:'rename'}>,snap:Snapshot,keep:Keep,forced:Record<string,string>):Cmd{
 if(!plain(intent.name)||!plain(intent.newName))return res(R.RENAME_DISH)
 const r=resolveOuts(intent,[intent.name],snap,keep,forced)
 // 08/11 (Manuel a voce: «il triplo si deve chiamare Smash Monster»): un piatto solo trovato per parola o per refuso → «Rinomino *X* in *Y*?» (mai «per toglierlo»)
 if('ask' in r){const st=r.ask.state as any;if(st?.kind==='ask_dish'&&st.options?.length===1){const h=snap.items.find(x=>x.id===st.options[0]);if(h)return{...r.ask,reply:R.renameTypo(h.name,dishName(intent.newName,vocabOf(snap)),h.menu,h.section)}}
  if(st?.kind==='ask_dish')return{...r.ask,reply:r.ask.reply.replace(/^Quale (.+?) tolgo\?/,'Quale $1 rinomino?')};return r.ask} // rev. v251 M10
 if(r.notFound.length)return res(R.dishNotFound(r.notFound,null))
 const h=r.hits[0]!,menu=snap.menus.find(m=>m.name===h.menu);if(!h||!menu)return res(R.notUnderstood(ctxName(snap)))
 const newName=dishName(intent.newName,vocabOf(snap))
 const taken=itemsOf(snap,menu).find(x=>x.id!==h.id&&!x.hidden&&sameName(x.name,newName));if(taken)return res(R.renameTaken(h.name,taken.name,taken.menu,taken.section))
 const actions:MenuAction[]=[],lines:string[]=[]
 if(!sameName(h.name,newName)||h.name!==newName){actions.push({kind:'rename',id:h.id,name:newName} as MenuAction);lines.push(R.renamed(h.name,newName,h.menu,h.section))}
 if(intent.price!==undefined&&!isFixed(menu)&&Number(h.price)!==intent.price){actions.push({kind:'price',id:h.id,price:intent.price});lines.push(R.priceSet(newName,intent.price))}
 if(!actions.length)return res(R.sameDish([h.name]))
 // rev. v251 B2: «chiamalo Y» / «si deve chiamare Y» (vuol dire anche telefonare): prima sì/no col nome vero
 if(intent.confirm&&!confirmed(intent)&&!forced[plain(intent.name)])return askConfirm({...intent,name:h.name,menu:{id:menu.id}},R.renameTypo(h.name,newName,h.menu,h.section),keep)
 return res(R.join([...lines,R.UNDO_TAIL]),IDLE,{actions})}
/** 08/11 (Manuel a voce su Panuzza's: «Panino vegetariano mettilo in smash burger», «ti ho chiesto di metterlo negli smash burger»): lo STESSO piatto passa
 * in un altro sottomenu del suo Menu (azione `move`: prezzo, foto, descrizione e traduzioni restano). Senza nome = il piatto appena creato (uno solo).
 * Piatto trovato per parola o refuso → domanda sì/no; sottomenu che non c'è → elenco dei sottomenu; già lì → niente. */
/** rev. v251: «Quali piatti sposto?» con un esempio dal menu del locale (mai «tagliata» dove non c'è) */
function whichMove(snap:Snapshot):string{if(snap.items.some(x=>plain(x.name).split(' ').includes('tagliata')))return R.WHICH_MOVE
 const d=shortDish(snap),it=d?snap.items.find(x=>x.name===d):undefined,to=it?snap.sections.find(x=>x.menu===it.menu&&x.id!==it.sectionId):undefined
 return d&&to?R.whichMoveFor(d.toLocaleLowerCase('it'),to.name):R.WHICH_MOVE}
function cmdMoveDish(intent:Extract<Intent,{kind:'move_dish'}>,snap:Snapshot,keep:Keep,forced:Record<string,string>):Cmd{
 let h:MenuRef|undefined
 if(!intent.name){const rc=snap.recent,cs=rc&&snap.now-rc.at<=HISTORY_MS?rc.created:[]
  const cur=[...new Map(cs.map(c=>snap.items.find(i=>i.sectionId===c.secId&&plain(i.name)===plain(c.name)&&!i.hidden)).filter((x):x is MenuRef=>!!x).map(x=>[x.id,x])).values()]
  if(cur.length!==1)return res(whichMove(snap));h=cur[0]!}
 else{const r=resolveOuts(intent,[intent.name],snap,keep,forced)
  if('ask' in r){const st=r.ask.state as any;if(st?.kind==='ask_dish'&&st.options?.length===1){const x=snap.items.find(i=>i.id===st.options[0]);if(x)return{...r.ask,reply:R.moveTypo(x.name,x.menu,x.section,intent.section)}}
   if(st?.kind==='ask_dish')return{...r.ask,reply:r.ask.reply.replace(/^Quale (.+?) tolgo\?/,'Quale $1 sposto?')};return r.ask}
  if(r.notFound.length)return res(R.dishNotFound(r.notFound,null));h=r.hits[0]}
 if(!h)return res(whichMove(snap))
 const menu=snap.menus.find(m=>m.name===h!.menu);if(!menu)return res(R.notUnderstood(ctxName(snap)))
 const secs=secsOf(snap,menu),to=secOf(intent.section,secs)??secs.find(x=>sameSection(x.name,intent.section))??null
 if(!to)return res(R.unknownSection([intent.section],menu.name,secs.map(x=>x.name)))
 if(to.id===h.sectionId)return res(R.alreadyIn(h.name,to.name),IDLE,{ctxMenuId:menu.id})
 return res(R.join([R.dishMoved(h.name,h.section??'',to.name),R.UNDO_TAIL]),IDLE,{actions:[{kind:'move',id:h.id,sectionId:to.id} as MenuAction],ctxMenuId:menu.id})}
/** 08/11 (Manuel a voce: «abbassa tutti i panini di un euro»; scelta delegata: proposta con l'elenco e conferma). Solo alla carta, solo un sottomenu
 * che c'è, solo un importo chiaro; mai un prezzo sotto 0,50 €. Sempre con conferma (`confirmed` = il «sì» detto alla domanda). */
function cmdPriceShift(intent:Extract<Intent,{kind:'price_shift'}>,snap:Snapshot,keep:Keep):Cmd{
 const d=Math.round(intent.delta*100)/100;if(!d||!Number.isFinite(d)||Math.abs(d)>50)return res(R.SHIFT_HOW)
 if(!snap.sections.some(x=>plain(x.name)===plain(intent.section)||secMatch(x.name,plain(intent.section))||sameSection(x.name,intent.section))&&findDish(intent.section,snap.items).length)return res(R.SHIFT_ONE) // rev. v251: «aumenta la margherita di un euro»
 const mr=resolveMenu(intent.menu,snap,{sections:[intent.section],ctxMenuId:ctxMenu(keep)})
 if(mr.kind==='ask')return askMenuState(intent,mr.options,keep)
 const m=mr.kind==='one'?mr.menu:!intent.menu&&snap.menus.length===1?snap.menus[0]!:null;if(!m)return menuNotFound(snap)
 if(isFixed(m))return res(R.FIXED_NO_PRICE)
 const sec=secOf(intent.section,secsOf(snap,m))??secsOf(snap,m).find(x=>sameSection(x.name,intent.section))??null
 if(!sec)return res(findDish(intent.section,itemsOf(snap,m)).length?R.SHIFT_ONE:R.unknownSection([intent.section],m.name,secsOf(snap,m).map(x=>x.name)))
 const its=itemsOf(snap,m).filter(i=>i.sectionId===sec.id&&!i.hidden&&Number(i.price)>0)
 if(!its.length)return res(R.SHIFT_HOW)
 const all=its.map(i=>({it:i,to:Math.round((Number(i.price)+d)*100)/100})),low=all.filter(r=>r.to<0.5),rows=all.filter(r=>r.to>=0.5) // i supplementi da 0,50 € non vanno a zero: restano com'erano, e si dice
 if(!rows.length)return res(R.shiftTooLow(sec.name,low.map(r=>r.it.name)))
 if(!confirmed(intent))return askConfirm({...intent,menu:{id:m.id}},R.confirmShift(sec.name,m.name,d,rows.map(r=>({name:r.it.name,from:Number(r.it.price),to:r.to})),low.map(r=>r.it.name)),keep)
 return res(R.join([R.shiftDone(sec.name,d,rows.length),R.UNDO_TAIL]),IDLE,{actions:rows.map(r=>({kind:'price',id:r.it.id,price:r.to}) as MenuAction),ctxMenuId:m.id})}
/** 08/11 (Manuel: «no scherzo, volevo fare solo la 1 e la 3» subito dopo un piano): rimette com'erano i passi non voluti. Sempre con conferma. */
function cmdPlanRevert(intent:Extract<Intent,{kind:'plan_revert'}>,snap:Snapshot,keep:Keep):Cmd{
 const ids=new Set(snap.items.map(i=>i.id)),acts=intent.actions.filter(a=>!('id' in a)||ids.has(String((a as any).id)))
 if(!acts.length)return res(R.NOTHING_TO_DO)
 if(!confirmed(intent))return askConfirm(intent,R.confirmRevert(intent.lines),keep)
 return res(R.join([R.revertDone(intent.lines),R.UNDO_TAIL]),IDLE,{actions:acts})}
function cmdSwap(intent:Extract<Intent,{kind:'swap'|'remove'}>,snap:Snapshot,keep:Keep,forced:Record<string,string>):Cmd{
 const outs=intent.kind==='swap'?intent.out:intent.names,ins=intent.kind==='swap'?intent.in.filter(n=>plain(n)):[]
 if(!outs.some(n=>plain(n)))return res(R.notUnderstood(ctxName(snap)))
 const scope0=dishScopes(intent.menu,snap,keep),found=(n:string)=>scope0.some(sc=>findDish(n,sc).length>0)
 const outs2=outs.filter(n=>plain(n)).flatMap(n=>{if(found(n)||!/\s(?:e|ed)\s/i.test(n))return[n];const ps=n.split(/\s+(?:e|ed)\s+/i).map(x=>x.replace(/^(?:(?:il|lo|la|i|gli|le)\s+|l['’]\s*)/i,'').trim()).filter(Boolean);return ps.length>1?ps:[n]})
 const r=resolveOuts(intent,outs2,snap,keep,forced);if('ask' in r)return r.ask
 // «togli A e B metti C e D»: se i piatti tolti sono stati divisi, anche quelli nuovi si dividono quando i conti tornano
 if(outs2.length>outs.length&&ins.length===1&&/\s(?:e|ed)\s/i.test(ins[0]!)){const ps=ins[0]!.split(/\s+(?:e|ed)\s+/i).filter(Boolean);if(ps.length===outs2.length)ins.splice(0,1,...ps)}
 const menus=[...new Set(r.hits.map(h=>h.menu))]
 if(r.notFound.length)return res(R.dishNotFound(r.notFound,menus.length===1?menus[0]!:null))
 if(menus.length>1&&intent.kind==='remove'){// omonimi in più Menu («tutti»): un blocco per Menu
  const actions=r.hits.map(h=>({kind:'delete',id:h.id,soft:true}) as MenuAction),out:string[]=[]
  for(const mn of menus){const m=snap.menus.find(x=>x.name===mn);if(!m)continue;out.push(R.updatedTitle(m.name),...blocks(snap,m,actions,new Set(r.hits.filter(h=>h.menu===mn).map(h=>h.sectionId??''))))}
  return res(R.join([...out,R.eliminatedLine([...new Set(r.hits.map(h=>h.name))]),R.UNDO_TAIL]),IDLE,{actions})}
 if(menus.length>1)return res(R.oneMenuAtATime(menus))
 const menu=snap.menus.find(m=>m.name===menus[0]);if(!menu)return res(R.notUnderstood(ctxName(snap)))
 const outs1=[...new Map(r.hits.map(h=>[h.id,h])).values()],outIds=new Set(outs1.map(h=>h.id)),vb=vocabOf(snap)
 if(ins.length&&ins.length===outs1.length&&ins.every((n,k)=>sameName(n,outs1[k]!.name)))return res(R.sameDish(outs1.map(h=>h.name)))
 if(ins.length&&!isFixed(menu)&&!ins.every(n=>PRICE_TAIL.test(n)))return res(R.swapNeedsPrice(menu.name))
 const lists:Lists=[]
 ins.forEach((n,k)=>{const o=outs1[ins.length===outs1.length?k:Math.min(k,outs1.length-1)]!;if(o.sectionId)addNames(lists,o.sectionId,[dishName(n,vb)])})
 if((intent as {guessed?:boolean}).guessed||(intent.kind==='swap'&&intent.source==='haiku')){// §7.25/§7.26: si propone (Tolgo X + piatti nuovi), un «sì» scrive
  const doubts:Doubt[]=lists.flatMap(l=>l.names.filter(n=>/\s(?:e|ed)\s/i.test(n)).map(n=>({secId:l.secId,one:n,parts:n.split(/\s+(?:e|ed)\s+/i).map(x=>dishName(x,vb))})))
  const st:Propose={kind:'propose',menuId:menu.id,lists,clearIds:[...outIds],doubts,confirm:true};return res(proposalText(st,snap,'new',{guessed:true}),tidy(st))}
 const b=buildWrite(menu,lists,[],snap,outIds)
 const at=(a:MenuAction):MenuAction=>{if(a.kind!=='create'||ins.length!==outs1.length)return a;const k=ins.findIndex(n=>plain(dishName(n,vb))===plain(a.name));const o=k>=0?outs1[k]:undefined;return o&&o.sectionId===a.sectionId?{...a,afterId:o.id}:a}
 const actions=[...b.actions.map(at),...outs1.map(h=>({kind:'delete',id:h.id,soft:true}) as MenuAction)]
 const secIds=new Set([...b.secIds,...outs1.map(h=>h.sectionId).filter((x):x is string=>!!x)])
 return res(R.join([R.updatedTitle(menu.name),...blocks(snap,menu,actions,secIds),(intent.kind==='remove'?R.eliminatedLine:R.removedLine)(outs1.map(h=>h.name)),...(b.needPrice.length?[R.needPrice(b.needPrice.map(x=>x.name),menu.name)]:[]),R.UNDO_TAIL]),IDLE,{actions})}
/** Un solo PDF con i Menu che hanno piatti visibili; i Menu vuoti si dicono (mai i piatti in chat). */
function pdfOf(menus:RuleMenu[],snap:Snapshot,hint:boolean):Cmd{
 const full=menus.filter(m=>itemsOf(snap,m).some(r=>!r.hidden)),empty=menus.filter(m=>!full.includes(m))
 if(!full.length)return res(menus.length===1?R.pdfEmpty(menus[0]!.name):R.ALL_EMPTY)
 const other=hint&&full.length===1?snap.menus.find(m=>m.id!==full[0]!.id&&isFixed(m))??snap.menus.find(m=>m.id!==full[0]!.id):undefined
 return res(R.join([R.pdfReady(full.map(m=>m.name))+(other?R.pdfOtherHint(other.name):''),...(menus.length>1?empty.map(m=>R.pdfEmpty(m.name)):[])]),IDLE,{pdf:{menuIds:full.map(m=>m.id)}})}
function cmdPdf(intent:Extract<Intent,{kind:'pdf'}>,snap:Snapshot,keep:Keep):Cmd{
 if(intent.menu==='all')return pdfOf(snap.menus,snap,false)
 if(intent.menu&&'ids' in intent.menu){const ms=intent.menu.ids.map(id=>menuById(snap,id)).filter((m):m is RuleMenu=>!!m);if(ms.length)return pdfOf(ms,snap,false)
  return res(R.askPdf(snap.menus.map(m=>m.name)),{kind:'ask_pdf',options:snap.menus.map(m=>m.id)})}
 if(intent.menu){const r=resolveMenu(intent.menu,snap);if(r.kind==='one')return pdfOf([r.menu],snap,false)
  const opts=r.kind==='ask'?r.options:snap.menus;return res(R.askPdf(opts.map(m=>m.name)),{kind:'ask_pdf',options:opts.map(m=>m.id)})}
 const m=historyMenu(snap)??menuById(snap,ctxMenu(keep));if(m)return pdfOf([m],snap,true)
 const full=snap.menus.filter(x=>itemsOf(snap,x).some(r=>!r.hidden));if(full.length===1)return pdfOf(full,snap,true)
 const opts=full.length?full:snap.menus;return res(R.askPdf(opts.map(x=>x.name)),{kind:'ask_pdf',options:opts.map(x=>x.id)})}
function dishHits(name:string,pick:MenuPick,snap:Snapshot,pref:(m:RuleMenu)=>boolean,ctx:RuleMenu|null=null):MenuRef[]{
 let scope=snap.items;lastInner=false;lastByCtx=false
 if(pick){const r=resolveMenu(pick,snap);if(r.kind==='one')scope=itemsOf(snap,r.menu);else if(r.kind==='ask')scope=snap.items.filter(i=>r.options.some(m=>m.name===i.menu))}
 // 06/11 (rev. 6 A1): senza Menu detto, il Menu di contesto (fresco: ultimo Menu su cui si è agito o chiesto, 10 minuti) viene prima, come per il togli
 const c=!pick&&ctx?itemsOf(snap,ctx):null
 const scopes=[...(c?[c]:[]),scope.filter(i=>snap.menus.some(m=>m.name===i.menu&&pref(m))),scope]
 // 07/11 (rev. A7): «corretto a 3» dopo una scrittura su Alla carta proponeva i Sorbetti: l'esatto altrove (Corretto, Drinks) vince sul simile nel Menu di contesto
 if(c){const cx=findDish(name,c,false);if(!cx.some(x=>sameName(x.name,name))){const ex=findDish(name,scope,false).filter(x=>sameName(x.name,name));if(ex.length){lastInner=false;return ex}}}
 for(const inner of [false,true])for(const sc of scopes){const h=findDish(name,sc,inner);if(h.length){lastInner=inner
  // il contesto ha scelto fra omonimi di più Menu: la risposta dice il Menu
  if(sc===c)lastByCtx=findDish(name,scope,inner).some(x=>x.menu!==ctx!.name)
  return h}}
 return[]}
let lastByCtx=false
/** 04/11 (revisione): l'ultimo dishHits ha trovato solo per parola interna → con un solo piatto si chiede «Intendi …?», mai una scrittura da sola */
let lastInner=false
const sameAll=(hs:MenuRef[])=>hs.length>0&&hs.every(h=>plain(h.name)===plain(hs[0]!.name))
/** Menu di contesto fresco (stato in corso o ultimo Menu su cui si è agito/chiesto, oppure la cronologia dei 10 minuti). */
const ctxMenuOf=(snap:Snapshot,keep:Keep)=>menuById(snap,ctxMenu(keep))??historyMenu(snap)
function cmdPrice(intent:Extract<Intent,{kind:'price'}>,snap:Snapshot,keep:Keep=null,forced:Record<string,string>={}):Cmd{
 if(!(intent.price>=0)||!Number.isFinite(intent.price))return res(R.notUnderstood(ctxName(snap)))
 const k=plain(intent.name),f=(forced[k]??'').split(',').map(id=>snap.items.find(r=>r.id===id)).filter((r):r is MenuRef=>!!r)
 // risposta a «Quale X?» (numero, «tutti», «della cena»): i piatti scelti
 if(f.length)return res(R.join([R.priceSetWhere(f,intent.price),R.UNDO_TAIL]),IDLE,{actions:f.map(h=>({kind:'price',id:h.id,price:intent.price}) as MenuAction)})
 const cx=ctxMenuOf(snap,keep),hs0=dishHits(intent.name,intent.menu,snap,m=>!isFixed(m),cx&&!isFixed(cx)?cx:null),inner=lastInner,byCtx=lastByCtx,hs=hs0.filter(h=>snap.menus.some(m=>m.name===h.menu&&!isFixed(m))),vis=hs.filter(h=>!h.hidden),use=vis.length?vis:hs
 if(!use.length&&hs0.length)return res(R.FIXED_NO_PRICE) // §1.11 / §7.27: il prezzo è delle opzioni, non dei piatti
 // 08/11 (Manuel a voce: «Forchetta, mettila 9 euro» = Porchetta): nei vocali la prima lettera sentita male → «Intendi *Porchetta…* a 9 €?», mai scritto da solo
 if(!use.length&&snap.voice){const vn=voiceNear(intent.name,snap.items.filter(h=>!h.hidden&&snap.menus.some(m=>m.name===h.menu&&!isFixed(m))));if(vn){const m=snap.menus.find(x=>x.name===vn.menu);return askConfirm({...intent,name:vn.name,menu:{id:m?.id??''}},R.priceTypo(vn.name,vn.menu,vn.section,intent.price),keep)}}
 if(!use.length)return res(R.dishNotFound([intent.name],null))
 // 06/11 (rev. 6 A2): omonimi → domanda con numeri e «tutti» (la scheda del prezzo resta parcheggiata), mai «riscrivimi il nome intero»
 if(use.length>1){const opts=use.slice(0,4);return res(R.priceWhich(intent.name,opts,intent.price),{kind:'ask_dish',text:park(intent,keep),word:k,options:opts.map(h=>h.id),forced:{}})}
 // revisione 2 04/11: la domanda conserva la proposta aperta (come togli/finito); 06/11 (rev. 6 B4): anche il nome trovato solo per una lettera
 // di differenza («la sprite a 4» → SPRITZ) si chiede, mai scritto da solo
 const h=use[0]!
 if(inner||typoOnly(h,intent.name))return askConfirm({...intent,name:h.name,menu:{id:snap.menus.find(m=>m.name===h.menu)?.id??''}},R.priceTypo(h.name,h.menu,h.section,intent.price),keep)
 return res(R.join([byCtx?R.priceSetWhere([h],intent.price):R.priceSet(h.name,intent.price),R.UNDO_TAIL]),IDLE,{actions:[{kind:'price',id:h.id,price:intent.price}]})}
function cmdAvailability(intent:Extract<Intent,{kind:'availability'}>,snap:Snapshot,keep:Keep,forced:Record<string,string>={}):Cmd{
 const k=plain(intent.name),f=(forced[k]??'').split(',').map(id=>snap.items.find(r=>r.id===id)).filter((r):r is MenuRef=>!!r)
 let hs:MenuRef[]=f
 if(!hs.length){const c=ctxMenuOf(snap,keep)
  const hs0=dishHits(intent.name,intent.menu??null,snap,()=>false,c),inner=lastInner,vis=hs0.filter(h=>!h.hidden);hs=vis.length?vis:hs0
  // 06/11 (rev. 6 A11): «sono finiti i churros, l'apple pie e la mini sacher» = una disponibilità per piatto
  if(!hs.length){const multi=splitDishNames(intent.name,snap,intent.menu??null,c);if(multi)return availabilityMany(multi,intent,snap,keep)}
  if(!hs.length&&snap.voice){const vn=voiceNear(intent.name,snap.items.filter(h=>!h.hidden));if(vn)return res(R.availTypo(vn.name,vn.menu,vn.section,intent.available),{kind:'ask_dish',text:park(intent,keep),word:k,options:[vn.id],forced})} // 08/11: prima lettera sentita male, a voce
  if(!hs.length)return res(R.dishNotFound([intent.name],null))
  // 06/11 (rev. 6 B4): trovato solo per parola interna o per una lettera di differenza («la sprite è finita» → SPRITZ): si chiede
  if((inner||typoOnly(hs[0]!,intent.name))&&hs.length===1){const h=hs[0]!;return res(R.availTypo(h.name,h.menu,h.section,intent.available),{kind:'ask_dish',text:park(intent,keep),word:k,options:[h.id],forced})}
  // «sono tornate le scaloppine»: nomi diversi e uno solo finito → quello (v1 RL2); omonimi esatti in più Menu → domanda (§7.21)
  if(hs.length>1&&intent.available&&!sameAll(hs)){const off=hs.filter(h=>h.available===false);if(off.length===1)hs=off}
  if(hs.length>1){const opts=hs.slice(0,4);return res(R.availWhich(intent.name,opts),{kind:'ask_dish',text:park(intent,keep),word:k,options:opts.map(h=>h.id),forced})}}
 const todo=hs.filter(h=>(h.available!==false)!==intent.available)
 if(!todo.length)return res(hs.length===1?(intent.available?R.alreadyAvailable(hs[0]!.name):R.alreadySoldOut(hs[0]!.name)):R.NOTHING_TO_DO)
 return res(R.join([R.availabilityWhere(todo,intent.available),R.UNDO_TAIL]),IDLE,{actions:todo.map(h=>({kind:'available',id:h.id,value:intent.available}) as MenuAction)})}
/** «A, B e C» (virgole, oppure « e » fra nomi che sono tutti piatti in carta): un piatto VISIBILE per nome, trovato per nome (non per refuso);
 * null se un nome non si trova così. Omonimi: tutti gli omonimi di quel nome (decide `availabilityMany`). */
function splitDishNames(name:string,snap:Snapshot,pick:MenuPick,ctx:RuleMenu|null):{said:string,hits:MenuRef[]}[]|null{
 if(!/,|\s(?:e|ed)\s/i.test(name))return null
 const parts=name.split(/\s*,\s*|\s+(?:e|ed)\s+/i).map(x=>x.replace(/^(?:(?:il|lo|la|i|gli|le|l)\s+|l['’]\s*)/i,'').trim()).filter(Boolean);if(parts.length<2)return null
 const out:{said:string,hits:MenuRef[]}[]=[]
 for(const p of parts){const hs0=dishHits(p,pick,snap,()=>false,ctx),inner=lastInner,hs=hs0.filter(h=>!h.hidden);if(!hs.length||inner||hs.some(h=>typoOnly(h,p)))return null;out.push({said:p,hits:hs})}
 return out}
function availabilityMany(parts:{said:string,hits:MenuRef[]}[],intent:Extract<Intent,{kind:'availability'}>,snap:Snapshot,keep:Keep):Cmd{
 const one=parts.filter(p=>p.hits.length===1),many=parts.filter(p=>!one.includes(p))
 if(many.length>1)return res(R.notUnderstood(ctxName(snap)))
 const hs=one.map(p=>p.hits[0]!),todo=hs.filter(h=>(h.available!==false)!==intent.available)
 const actions=todo.map(h=>({kind:'available',id:h.id,value:intent.available}) as MenuAction)
 const same=hs.filter(h=>!todo.includes(h)),sameLine=same.length?(intent.available?same.map(h=>R.alreadyAvailable(h.name).split('\n\n').slice(0,2).join('\n\n')):same.map(h=>R.alreadySoldOut(h.name))).join('\n\n'):null
 const head=R.join([todo.length?R.availabilityWhere(todo,intent.available):null,sameLine,actions.length?R.UNDO_TAIL:null])
 if(!many.length)return res(head||R.NOTHING_TO_DO,IDLE,{actions})
 // un nome con omonimi: si scrivono gli altri e si chiede quale per quello (numeri e «tutti»)
 const m=many[0]!,opts=m.hits.slice(0,4)
 return res(R.join([head,R.availWhich(m.said,opts)]),{kind:'ask_dish',text:park({...intent,name:m.said},keep),word:plain(m.said),options:opts.map(h=>h.id),forced:{}},{actions})}
function cmdCorrection(intent:Extract<Intent,{kind:'correction'}>,snap:Snapshot,keep:Keep):Cmd{
 const pref=(menuById(snap,ctxMenu(keep))??historyMenu(snap))?.name??null,c={kind:intent.how,phrase:intent.phrase,n:intent.n??null}
 const plan=correctionPlan(c,snap.items,snap.sections,snap.menus,pref,snap.lexicon)
 const learn:SplitRule[]=plan.rule?[plan.rule]:[],n=new Set(plan.lines.map(l=>l.menu)).size
 return res(R.join([correctionReply(c,plan,n),plan.actions.length?R.UNDO_TAIL:null]),IDLE,{actions:plan.actions,learn,learnOrigin:'correction'})}
/** «elimina il menu pranzo»: sempre la domanda «svuota o elimina?» (v1, decisione Manuel 29/10), la scheda resta parcheggiata. */
function cmdDeleteMenu(intent:Extract<Intent,{kind:'delete_menu'}>,snap:Snapshot,keep:Keep):Cmd{
 const mr=resolveMenu(intent.menu,snap,{ctxMenuId:ctxMenu(keep)})
 if(mr.kind==='ask')return askMenuState(intent,mr.options,keep);if(mr.kind==='none')return menuNotFound(snap)
 const m=mr.menu
 return res(R.deleteMenuQuestion(m.name,itemsOf(snap,m).length,secsOf(snap,m).map(s=>s.name),isFixed(m)),{kind:'ask_menu',text:park({...intent,menu:{id:m.id}},keep,'delete_menu'),options:[m.id]})}
// 04/11: «crea il menu di Natale con antipasti, primi, secondi e dolci a 45 euro» / «… come il menu giorno». Sempre con conferma; il Menu nasce
// NASCOSTO ai clienti (applyStructAction create_menu → active:false): si riempie con le frasi di sempre, poi «pubblica il menu di Natale».
const menuTypeOf=(n:string):'main'|'lunch'|'dinner'|'drinks'|'event'=>{const k=plain(n);return /\b(?:natal\w*|capodann\w*|cenon\w*|pasqu\w*|fest\w*|event\w*|san valentino|ferragosto|halloween|matrimon\w*|compleann\w*|cerimon\w*|carneval\w*|epifania|befana)\b/.test(k)?'event':/\b(?:pranz\w*|giorno|mezzogiorno)\b/.test(k)?'lunch':/\b(?:cen[ae]|sera|serale)\b/.test(k)?'dinner':/\b(?:bevand\w*|bibit\w*|vin[io]|drink\w*|cocktail|bar)\b/.test(k)?'drinks':'main'}
const freshId=()=>globalThis.crypto.randomUUID()
/** opzioni del Menu da copiare con nota e nomi dei sottomenu che comprendono (gli id del Menu nuovo li mette cmdCreateMenu) */
function likeFormulas(like:RuleMenu,snap:Snapshot):{name:string,price:number,note?:string|null,secs?:string[]}[]{
 const secName=(id:string)=>secsOf(snap,like).find(s=>s.id===id)?.name
 return ((like.formulas??[]) as {name:string,price:number,note?:string|null,sectionIds?:string[]}[]).map(f=>{const secs=(f.sectionIds??[]).map(secName).filter((x):x is string=>!!x);return{name:f.name,price:Number(f.price),...(f.note?{note:f.note}:{}),...(secs.length?{secs}:{})}})}
const withMainPrice=<T extends {name:string,price:number}>(fs:T[],price:number):T[]=>{const i=Math.max(0,fs.findIndex(f=>plain(f.name)==='completo'));return fs.map((f,k)=>k===i?{...f,price}:f)}
function cmdCreateMenu(intent:Extract<Intent,{kind:'create_menu'}>,snap:Snapshot,keep:Keep):Cmd{
 const name=intent.name.replace(/\s+/g,' ').trim();if(!name)return res(R.CREATE_NEED_NAME)
 // 04/11 revisione: anche gli alias («crea il menu pranzo» col Menu Giorno già presente) contano come «c'è già»
 const alias=menusIn(name,snap.menus),exists=snap.menus.find(m=>plain(m.name)===plain(name)||plain(m.name).replace(/^menu\s+(?:del\s+|di\s+|della\s+)?/,'')===plain(name).replace(/^menu\s+(?:del\s+|di\s+|della\s+)?/,''))??(alias.length===1?alias[0]:undefined)
 if(exists)return res(R.menuExists(exists.name),IDLE,{ctxMenuId:exists.id})
 let like:RuleMenu|null=null
 if(intent.like){const mr=resolveMenu(intent.like,snap,{ctxMenuId:ctxMenu(keep)});if(mr.kind==='one')like=mr.menu;else if(mr.kind==='ask')return res(R.whichMenuLike(mr.options.map(m=>m.name)));else return menuNotFound(snap)}
 let sections=intent.sections.map(s=>R.cap(s.replace(/\s+/g,' ').trim())).filter(Boolean).filter((s,i,a)=>a.findIndex(x=>plain(x)===plain(s))===i)
 if(!sections.length&&like)sections=secsOf(snap,like).map(s=>s.name).filter((s,i,a)=>a.findIndex(x=>plain(x)===plain(s))===i)
 // 06/11 flusso a domande (decisione Manuel): se non ha detto com'è fatto si chiede (prezzo unico / come il Menu fisso del locale / alla carta), poi il prezzo
 // o i prezzi copiati, poi i sottomenu; ogni cosa già detta nella frase si salta. Tutto a regole.
 const carta=!!intent.carta||!!(like&&!isFixed(like))
 const fixed=intent.price!==null||!!intent.fixed||!!(like&&isFixed(like))||!!intent.formulas?.length
 const ask=(stage:'kind'|'price',text:string):Cmd=>{const st:State={kind:'ask_create',intent:{...intent,name,...(like?{like:{id:like.id}}:{}),...(sections.length?{sections}:{})},stage};if(keep)st.prev=keep;return res(text,st)}
 if(!confirmed(intent)){
  const fixedMenus=snap.menus.filter(isFixed)
  if(!carta&&!fixed){const ex=fixedMenus[0];return ask('kind',R.askCreateKind(name,ex?{name:ex.name,formulas:likeFormulas(ex,snap)}:null))}
  if(fixed&&!(like&&isFixed(like))&&intent.price===null&&!intent.formulas?.length)return ask('price',R.askCreatePrice(name))}
 if(!sections.length){const st:State={kind:'ask_create',intent:{...intent,name,...(like?{like:{id:like.id}}:{})},stage:'sections'};if(keep)st.prev=keep;return res(R.askCreateSections(name),st)}
 // 04/11 (prova avversaria): «come il menu cena» copia le opzioni CON nota e sottomenu (per nome, rimappati sui sottomenu nuovi); un prezzo
 // detto («… a 40») vale per il Completo (o la prima opzione), le altre restano copiate
 const copied=like&&isFixed(like)?likeFormulas(like,snap):[]
 const formulas=intent.formulas?.length?intent.formulas:copied.length?(intent.price!==null?withMainPrice(copied,intent.price):copied):intent.price!==null?[{name:'Completo',price:intent.price}]:[]
 if(!confirmed(intent))return askConfirm({...intent,name,sections,formulas,like:like?{id:like.id}:null},R.confirmCreateMenu(name,sections,fixed?formulas:null),keep)
 const menuId=freshId(),secIds=sections.map(()=>freshId())
 const actions:MenuAction[]=[{kind:'create_menu',newMenuId:menuId,name,type:menuTypeOf(name)} as MenuAction]
 sections.forEach((s,i)=>actions.push({kind:'create_section',newSectionId:secIds[i]!,name:s,menuId,menuName:name} as MenuAction))
 if(fixed){actions.push({kind:'set_menu_pricing',menuId,name,value:'fisso'} as MenuAction)
  for(const f of formulas){const ids=(f.secs??[]).map(n=>secIds[sections.findIndex(x=>plain(x)===plain(n))]).filter(Boolean) as string[]
   actions.push({kind:'set_formula',menuId,menuName:name,formulaId:freshId(),isNew:true,name:f.name,price:f.price,before:null,...(f.note?{note:f.note}:{}),...(ids.length?{sectionIds:ids}:{})} as MenuAction)}}
 return res(R.menuCreated(name,sections,fixed?formulas:null),IDLE,{actions,ctxMenuId:menuId,wrote:{menuId,secIds}})}
// 04/11: «pubblica / nascondi il menu di Natale» (campo `active` del Menu: i clienti lo vedono o no). Niente «annulla»: si rifà col comando opposto.
function cmdMenuVisible(intent:Extract<Intent,{kind:'menu_visible'}>,snap:Snapshot,keep:Keep):Cmd{
 const mr=resolveMenu(intent.menu,snap,{ctxMenuId:ctxMenu(keep)})
 if(mr.kind==='ask')return askMenuState(intent,mr.options,keep);if(mr.kind==='none')return menuNotFound(snap)
 const m=mr.menu,n=itemsOf(snap,m).length
 if((m.active!==false)===intent.value)return res(R.menuVisibilitySame(m.name,intent.value),IDLE,{ctxMenuId:m.id})
 return res(R.menuVisibilitySet(m.name,intent.value,n),IDLE,{actions:[{kind:'set_menu_active',menuId:m.id,name:m.name,value:intent.value,items:n} as MenuAction],ctxMenuId:m.id})}
// 06/11 (Manuel): «sposta il menu X in prima posizione»: l'ordine visto dai clienti diventa manuale (congelato com'è adesso) e il Menu va al posto detto
function cmdMenuOrder(intent:Extract<Intent,{kind:'menu_order'}>,snap:Snapshot,keep:Keep):Cmd{
 const mr=resolveMenu(intent.menu,snap,{ctxMenuId:ctxMenu(keep)})
 if(mr.kind==='ask')return askMenuState(intent,mr.options,keep);if(mr.kind==='none')return menuNotFound(snap)
 const m=mr.menu,total=snap.menus.length,position=intent.position==='last'?total:Math.max(1,Math.min(intent.position,total))
 const hour=Number(new Intl.DateTimeFormat('en-GB',{hour:'numeric',hour12:false,timeZone:'Europe/Rome'}).format(new Date(snap.now)))||12
 return res(R.menuMoved(m.name,position,total,!snap.manualOrder,m.active===false),IDLE,{actions:[{kind:'move_menu',menuId:m.id,name:m.name,position,hour} as MenuAction],ctxMenuId:m.id})}
// 08/11 (Manuel, Panuzza's): «rinomina il sottomenu X in Y». X = sottomenu vero, titolo automatico della pagina pubblica (design.groupLabels) o Menu,
// in quest'ordine (con «menu» detto: prima i Menu). Scrive subito come la rinomina di un piatto; stesso nome → niente; nome già usato → niente.
function cmdRenameGroup(intent:Extract<Intent,{kind:'rename_group'}>,snap:Snapshot,keep:Keep):Cmd{
 // rev. v251 B3: rinomina letta senza «rinomina / cambia il nome» → la stessa risposta diventa una domanda sì/no (niente scritture prima del «sì»)
 const c=renameGroup0(intent,snap,keep)
 if(intent.confirm&&!confirmed(intent)&&c.actions.length)return askConfirm(intent,R.confirmStructRename(c.reply.replace(/^\*Rinominato\*\n\n/,'')),keep)
 return c}
function renameGroup0(intent:Extract<Intent,{kind:'rename_group'}>,snap:Snapshot,keep:Keep):Cmd{
 const to=intent.to.trim(),f=plain(intent.from);if(!plain(to)||!f)return res(R.RENAME_STRUCT_HOW)
 let scopeMenu:RuleMenu|null=null
 if(intent.menu){const mr=resolveMenu(intent.menu,snap,{ctxMenuId:ctxMenu(keep)});if(mr.kind==='one')scopeMenu=mr.menu}
 const secs=snap.sections.filter(s=>!scopeMenu||s.menu===scopeMenu.name),labels=snap.groupLabels??{}
 let secHits=secs.filter(s=>plain(s.name)===f);if(!secHits.length)secHits=secs.filter(s=>sameSection(s.name,intent.from))
 const shownOf=(title:string)=>labels[title]||title
 const titles=snap.manualOrder?[]:[...new Set(secs.flatMap(s=>s.pub?[s.pub]:[]))]
 let groupHits=titles.filter(g=>plain(shownOf(g))===f||plain(g)===f);if(!groupHits.length)groupHits=titles.filter(g=>sameSection(shownOf(g),intent.from))
 const menuHits=(scopeMenu?[scopeMenu]:snap.menus).filter(m=>plain(m.name)===f||plain(m.name)==='menu '+f||plain(m.name).replace(/^menu\s+/,'')===f.replace(/^menu\s+/,''))
 // 08/11: «rinomina il menu pranzo in …» con «pranzo» = alias del Menu Giorno (stessa regola del PDF / svuota)
 if(!menuHits.length&&intent.scope==='menu'){const mr=resolveMenu({alias:f.replace(/^menu\s+(?:del\s+|di\s+|della\s+)?/,'')},snap);if(mr.kind==='one')menuHits.push(mr.menu)}
 const doSection=():Cmd|null=>{if(!secHits.length)return null
  const menus=[...new Set(secHits.map(s=>s.menu))];if(menus.length>1){const opts=snap.menus.filter(m=>menus.includes(m.name));return askMenuState(intent,opts,keep)}
  const s=secHits[0]!,mid=snap.menus.find(m=>m.name===s.menu)?.id
  if(s.name===to)return res(R.structSame('sottomenu',to),IDLE,mid?{ctxMenuId:mid}:{})
  const twin=snap.sections.find(x=>x.menu===s.menu&&x.id!==s.id&&sameSection(x.name,to));if(twin)return res(R.structTaken(twin.name,s.menu),IDLE,mid?{ctxMenuId:mid}:{})
  const actions:MenuAction[]=[{kind:'rename_section',sectionId:s.id,name:to,before:s.name} as MenuAction]
  // il titolo della pagina È il nome di questo sottomenu (unico dentro): cambia anche quello, se no i clienti vedrebbero il nome vecchio
  if(!snap.manualOrder&&s.pub&&plain(shownOf(s.pub))===plain(s.name)&&snap.sections.filter(x=>x.menu===s.menu&&x.pub===s.pub).length===1)actions.push({kind:'set_group_label',key:s.pub,name:to,before:shownOf(s.pub)} as MenuAction)
  return res(R.sectionRenamed(s.name,to,s.menu),IDLE,{actions,...(mid?{ctxMenuId:mid}:{})})}
 const doGroup=():Cmd|null=>{if(groupHits.length!==1)return null
  const g=groupHits[0]!,before=shownOf(g),members=secs.filter(s=>s.pub===g).map(s=>s.name)
  if(before===to)return res(R.structSame('titolo',to))
  const reset=plain(to)===plain(g)
  return res(reset?R.groupReset(before,g):R.groupRenamed(before,to,members),IDLE,{actions:[{kind:'set_group_label',key:g,name:reset?'':to,before} as MenuAction]})}
 const doMenu=():Cmd|null=>{if(menuHits.length!==1)return null
  const m=menuHits[0]!;if(m.name===to)return res(R.structSame('Menu',to),IDLE,{ctxMenuId:m.id})
  if(snap.menus.some(x=>x.id!==m.id&&plain(x.name)===plain(to)))return res(R.menuTaken(to),IDLE,{ctxMenuId:m.id})
  return res(R.menuRenamed(m.name,to),IDLE,{actions:[{kind:'rename_menu',menuId:m.id,name:to,before:m.name} as MenuAction],ctxMenuId:m.id})}
 const order=intent.scope==='menu'?[doMenu,doSection,doGroup]:intent.scope==='group'?[doGroup,doSection,doMenu]:[doSection,doGroup,doMenu]
 for(const step of order){const c=step();if(c)return c}
 const names=[...new Set([...secs.map(s=>s.name),...titles.map(shownOf)])].slice(0,14)
 return res(R.structNotFound(intent.from,names))}
function execDeleteMenu(m:RuleMenu,snap:Snapshot):Cmd{
 const n=itemsOf(snap,m).length,secs=secsOf(snap,m)
 return res(R.join([R.menuDeleted(m.name,n,secs.map(s=>s.name)),R.UNDO_TAIL]),IDLE,{actions:[{kind:'delete_menu',menuId:m.id,name:m.name,withItems:true,items:n}],wrote:{menuId:m.id,secIds:secs.map(s=>s.id)}})}
/** «separati» / «insieme» senza un dubbio aperto: correzione dei piatti appena scritti (ultima risposta del bot), altrimenti domanda. */
function cmdSplitJoin(kind:'split'|'join',snap:Snapshot,keep:Keep):Cmd{
 const rc=snap.recent,news=rc&&snap.now-rc.at<=HISTORY_MS?rc.created.map(c=>c.name):[]
 const corr=(phrase:string)=>cmdCorrection({kind:'correction',phrase,how:kind,confidence:1,source:'rules'},snap,keep)
 if(kind==='split'){const c=news.filter(n=>/\s(?:e|ed)\s/i.test(n));if(c.length===1)return corr(c[0]!);return res(R.WHICH_SPLIT)}
 const keys=news.map(lexKey),rule=(snap.lexicon?.rules??[]).find(r=>r.kind==='split'&&r.parts.length>1&&r.parts.every(p=>keys.includes(p)))
 if(rule)return corr(rule.phrase)
 return res(R.WHICH_JOIN)}
/** «rimetti X»: piatto nascosto → visibile; tolto con l'ultima scrittura → «annulla» di quella; tolto da poco → ricreato nel suo sottomenu. */
/** Piatto tolto dalle ultime scritture (`snap.recent`, mai riletto dal testo delle risposte). `last` = tolto con l'ultima scrittura. */
function recentRemoval(name:string,snap:Snapshot):{menu:RuleMenu,secId:string|null,last:boolean,names:string[],price:number}|null{
 const rc=snap.recent;if(!rc||snap.now-rc.at>HISTORY_MS)return null
 const hit=(n:string)=>sameName(n,name)||plain(n).startsWith(plain(name)+' ')
 const x=rc.removed.find(r=>hit(r.name));if(!x)return null
 const menu=menuById(snap,x.menuId);if(!menu)return null
 return{menu,secId:snap.sections.some(s=>s.id===x.secId)?x.secId:null,last:snap.lastWriteAt===undefined||Math.abs(snap.lastWriteAt-rc.at)<1000,names:[x.name,...rc.removed.filter(r=>r!==x).map(r=>r.name)],price:x.price}}
function cmdRestore(names0:string[],pick:MenuPick,snap:Snapshot,keep:Keep):Cmd{
 const prices=new Map<string,string>()
 // «rimettilo/rimettila»: l'ultimo piatto tolto
 if(!names0.some(n=>plain(n))){const rc=snap.recent,last=rc&&snap.now-rc.at<=HISTORY_MS?rc.removed[rc.removed.length-1]:undefined;if(last)names0=[last.name]}
 const names=names0.filter(n=>plain(n)).map(n=>{const m=n.trim().match(PRICE_TAIL);if(m&&plain(m[1]!)){prices.set(m[1]!.trim(),m[2]!);return m[1]!.trim()}return n})
 if(!names.length)return res(R.notUnderstood(ctxName(snap)))
 if(names.every(n=>YESTERDAY.test(plain(n))))return res(R.NO_YESTERDAY)
 const scope=pick?dishScopes(pick,snap,keep)[0]!:snap.items
 // 06/11 (rev. 6 B5): il piatto tolto da poco vince sul piatto NASCOSTO con lo stesso nome in un altro Menu («togli la classica» (Cena) → «rimettila»
 // non rende visibile la Classica nascosta del Pranzo); il nascosto vale nello stesso Menu del tolto, o col Menu detto
 const hidden=names.map(n=>{const c=scope.find(r=>r.hidden&&(sameName(r.name,n)||findDish(n,[r]).length>0));if(!c||pick)return c;const rr=recentRemoval(n,snap);return rr&&rr.menu.name!==c.menu?undefined:c}),rest=names.filter((_,i)=>!hidden[i])
 const recs=rest.map(n=>({n,r:recentRemoval(n,snap)}))
 const undoOk=snap.lastWriteAt===undefined||snap.now-snap.lastWriteAt<=HISTORY_MS
 // 06/11 (rev. 8 B1): se l'ultima scrittura ha fatto anche altro (il «sì» a un piano: prezzi, finiti…), «rimetti X» rimette solo X, mai l'«annulla» intero
 if(!prices.size&&!hidden.some(Boolean)&&recs.length&&recs.every(x=>x.r?.last)&&undoOk&&!(snap.recent?.created.length)&&!snap.recent?.mixed&&recs[0]!.r!.names.every(n=>rest.some(x=>sameName(x,n)||plain(n).startsWith(plain(x)))))return res('',IDLE,{undo:true})
 const missing=recs.filter(x=>!x.r||!x.r.secId)
 // 06/11 (rev. 6 A6): «rimetti X» con X ancora in carta: finito → di nuovo disponibile; disponibile → «è già in carta»; mai il consiglio «inserisci X»
 if(missing.length&&!hidden.some(Boolean)&&missing.length===recs.length){const back=restoreVisible(missing.map(x=>x.n),prices,pick,snap,keep);if(back)return back
  const m=historyMenu(snap)??snap.menus[0];const sec=m?secsOf(snap,m)[0]?.name??'primi':'primi';return res(R.restoreNotFound(missing[0]!.n,sec))}
 const h=hidden.filter((x):x is MenuRef=>!!x),menuName=h[0]?.menu??recs.find(x=>x.r?.secId)?.r!.menu.name,menu=snap.menus.find(m=>m.name===menuName);if(!menu)return res(R.notUnderstood(ctxName(snap)))
 const lists:Lists=[];for(const x of recs)if(x.r?.secId&&x.r.menu.id===menu.id){const pr=prices.get(x.n)??(x.r.price>0?String(x.r.price):'');addNames(lists,x.r.secId,[x.r.names[0]!+(pr&&!isFixed(menu)?' '+pr:'')])}
 const b=buildWrite(menu,lists,[],snap)
 for(const r of h.filter(r=>r.menu===menu.name)){b.actions.push({kind:'hidden',id:r.id,value:false});if(r.sectionId)b.secIds.add(r.sectionId)}
 const w=writeResult(menu,b,snap,missing.length?[R.restoreNotFound(missing[0]!.n,secsOf(snap,menu)[0]?.name??'primi')]:[],keep)
 const back=[...b.actions.filter(a=>a.kind==='create').map(a=>(a as any).name as string),...h.filter(r=>r.menu===menu.name).map(r=>r.name)]
 return back.length?{...w,reply:w.reply.replace(/ \(nuovo\)$/gm,' (rimesso)').replace(R.UNDO_TAIL,R.restoredLine(back)+'\n\n'+R.UNDO_TAIL)}:w}
/** «rimetti X» (non tolto da poco, non nascosto) con X ancora visibile: finito → disponibile (prezzo detto → anche il prezzo), già disponibile → «già in carta».
 * null se un nome non è un piatto visibile trovato per nome (si dice «non lo trovo fra i piatti tolti», come prima). */
function restoreVisible(names:string[],prices:Map<string,string>,pick:MenuPick,snap:Snapshot,keep:Keep):Cmd|null{
 const c=ctxMenuOf(snap,keep),found:MenuRef[]=[],priced:{h:MenuRef,price:number}[]=[]
 for(const n of names){const hs0=dishHits(n,pick,snap,()=>false,c),inner=lastInner,hs=hs0.filter(h=>!h.hidden);if(!hs.length||inner||hs.some(h=>typoOnly(h,n)))return null
  if(hs.length>1){if(names.length>1)return null;const off=hs.filter(h=>h.available===false);if(off.length===1){found.push(off[0]!)}else return cmdAvailability({kind:'availability',name:n,available:true,menu:pick,confidence:1,source:'rules'},snap,keep)}
  else found.push(hs[0]!)
  const pr=prices.get(n);if(pr!==undefined){const v=Number(pr.replace(',','.')),h=found[found.length-1]!;if(Number.isFinite(v)&&Number(h.price)!==v&&!isFixed(menuOfItem(snap,h)))priced.push({h,price:v})}}
 const off=found.filter(h=>h.available===false),on=found.filter(h=>h.available!==false&&!priced.some(p=>p.h===h))
 const actions:MenuAction[]=[...off.map(h=>({kind:'available',id:h.id,value:true}) as MenuAction),...priced.map(p=>({kind:'price',id:p.h.id,price:p.price}) as MenuAction)]
 return res(R.join([off.length?R.availabilityWhere(off,true):null,...priced.map(p=>R.priceSet(p.h.name,p.price)),on.length?R.alreadyInMenu(on):null,actions.length?R.UNDO_TAIL:null]),IDLE,{actions})}
const menuOfItem=(snap:Snapshot,h:MenuRef):RuleMenu=>snap.menus.find(m=>m.name===h.menu)??{name:h.menu} as RuleMenu
/** «cambiamo il menu cena di stasera» e simili (`other` che nomina un Menu): guida fissa (§7.7), nessuna azione. */
const WAIT=/^(?:(?:ok|okay|va bene|si|allora)\s+)?(?:un attimo|un momento|attimo|momento|aspetta|aspettami|arrivo|ora te li (?:mando|scrivo)|adesso te li (?:mando|scrivo)|te li (?:mando|scrivo)(?: dopo| tra poco)?|dopo|ci penso|fammi pensare|tra poco|fra poco)(?:\s+(?:e|che)\s+.*)?$/
/** il piatto col nome più corto (≤3 parole) del locale: per gli esempi dei messaggi di aiuto (08/11: mai «Tagliata» dove non c'è) */
const shortDish=(snap:Snapshot)=>snap.items.filter(i=>!i.hidden&&plain(i.name).length>=4&&/^[\p{L} ']+$/u.test(i.name.trim())&&plain(i.name).split(' ').length<=3).sort((a,b)=>a.name.length-b.name.length)[0]?.name??null
function cmdOther(text:string,snap:Snapshot=EMPTY_SNAP,keep:Keep=null):Cmd{const p=plain(text)
 // «rimettilo/rimettila/rimettili»: l'ultimo piatto tolto (rete sotto il lettore)
 if(/^(?:(?:ok|si|allora|no)\s+)?(?:rimett\w*l[oaie]|rimett\w*l[oaie] (?:pure|dai|subito)|mettil[oaie] di nuovo)$/.test(p)){const lastOwner=[...snap.history].filter(t=>t.role==='owner'&&plain(t.text)!==p).sort((x,y)=>y.at-x.at)[0]
  if(lastOwner&&/\b(?:togli\w*|elimin\w*|lev[ai]\w*|cancell\w*|rimuov\w*|via)\b/.test(plain(lastOwner.text)))return cmdRestore([],null,snap,keep)}
 // attesa/cortesia: niente «Non ho capito», lo stato resta com'è
 if(WAIT.test(p)){const nc=keep?.kind==='names_ctx'?keep:null,m=nc&&menuById(snap,nc.menuId)
  return res(nc&&m?R.waitingFor(secName(snap,nc.secId),m.name):R.WAITING)}
 // 07/11 (Ale): «cambia il nome del piatto», «rinomina un piatto» senza dire quale → come si fa (R.RENAME_DISH); Menu/sottomenu → dashboard
 if(/\b(?:rinomin\w*|cambi\w* (?:il |anche il )?nome|cambia\w* nome|nome del (?:menu|sottomenu)|chiamar\w*|chiamal\w*)\b/.test(p)){
  // 08/11 (Manuel: «Lo Smash Burger Triplo si deve chiamare Smash Monster» → «si fa dalla dashboard»): un PIATTO nominato vince sul sottomenu che è l'inizio del suo nome
  const dishSaid=snap.items.some(x=>plain(x.name).split(' ').length>=2&&(' '+p+' ').includes(' '+plain(x.name)+' '))||snap.items.some(x=>{const n=plain(x.name);return snap.sections.some(sc=>(' '+p+' ').includes(' '+plain(sc.name)+' ')&&n.startsWith(plain(sc.name)+' ')&&n.split(' ').slice(plain(sc.name).split(' ').length).some(w=>w.length>=4&&(' '+p+' ').includes(' '+w+' ')))})
  const ex=snap.items.some(x=>plain(x.name).split(' ').includes('tagliata'))?null:shortDish(snap)
  return res(!dishSaid&&(/\b(?:menu|sottomenu|sezion\w*|categori\w*|portat\w*|primi|secondi|contorni|antipasti|dolci|bevande|pizze|insalate|panini|dessert)\b/.test(p)||snap.sections.some(x=>(' '+p+' ').includes(' '+plain(x.name)+' ')))?R.RENAME_STRUCT_HOW:ex?R.renameDishHow(ex):R.RENAME_DISH)} // 07/11 rev. A6: senza Menu/sottomenu si parla di un piatto
 if(YESTERDAY.test(p)&&/\b(?:rimett\w*|torn\w*|ieri)\b/.test(p))return res(R.NO_YESTERDAY)
 {const ms=menusIn(text,snap.menus);if(ms.length===1&&/\b(?:cambi\w*|modific\w*|aggiorn\w*|rifacciamo|rifare|facciamo|sistem\w*|prepar\w*)\b/.test(p)){
   // 07/11 (Luisa a voce «Modifica contorni menù cena»): col sottomenu detto si aspettano i piatti di quel sottomenu (names_ctx): «Catalogna lessa, patate al forno» va nei Contorni
   const secs=snap.sections.filter(x=>x.menu===ms[0]!.name&&p.split(' ').some(w=>w.length>=4&&secMatch(x.name,w)))
   if(secs.length===1)return res(R.whatToInsert(secs[0]!.name,ms[0]!.name),{kind:'names_ctx',menuId:ms[0]!.id,secId:secs[0]!.id},{ctxMenuId:ms[0]!.id})
   return res(R.sessionGuide(ms[0]!.name),IDLE,{ctxMenuId:ms[0]!.id})}}
 // §7.37 «ok» subito dopo una scrittura diretta: come il «sì»
 if(/^(?:ok|okay|ok ok|va bene|si|sì)$/.test(p)&&snap.recent&&snap.now-snap.recent.at<=HISTORY_MS&&snap.recent.created.length&&!keep)return command({kind:'yes',confidence:1,source:'rules'},snap,null)
 if(/\bgrazie\b|^(?:ok|okay|perfetto|ottimo|va bene|bene|benissimo|gentilissim\w*|bravo|brava)\b/.test(p))return res(R.THANKS)
 if(/^(?:ciao|buongiorno|buon giorno|buonasera|buona sera|salve|ehi|hey|eccomi)\b/.test(p))return res(R.greeting(ctxName(snap)))
 for(const [re,line] of R.OFF_TOPIC)if(re.test(p))return res(R.join([line,R.OFF_TOPIC_TAIL]))
 return res(R.notUnderstood(ctxName(snap)))}
function command(intent:Intent,snap:Snapshot,keep:Keep,forced:Record<string,string>={}):Cmd{
 switch(intent.kind){
  case 'clear':return cmdClear(intent,snap,keep)
  case 'list':return cmdList(intent,snap,keep)
  case 'swap':case 'remove':return cmdSwap(intent,snap,keep,forced)
  case 'rename':return cmdRename(intent,snap,keep,forced)
  case 'pdf':return cmdPdf(intent,snap,keep)
  case 'undo':return snap.lastWriteAt!==undefined&&snap.now-snap.lastWriteAt>HISTORY_MS?res(R.UNDO_EXPIRED):res('',IDLE,{undo:true})
  case 'delete_menu':return cmdDeleteMenu(intent,snap,keep)
  case 'create_menu':return cmdCreateMenu(intent,snap,keep)
  case 'menu_visible':return cmdMenuVisible(intent,snap,keep)
  case 'menu_order':return cmdMenuOrder(intent,snap,keep)
  case 'rename_group':return cmdRenameGroup(intent,snap,keep)
  case 'move_dish':return cmdMoveDish(intent,snap,keep,forced)
  case 'price_shift':return cmdPriceShift(intent,snap,keep)
  case 'plan_revert':return cmdPlanRevert(intent,snap,keep)
  case 'no':return res(R.NO_IDLE)
  case 'yes':{const rc=snap.recent;if(rc&&snap.now-rc.at<=HISTORY_MS&&rc.created.length){
   // solo l'ultimo gruppo: i piatti creati in coda con lo stesso Menu, nei sottomenu che quel Menu ha ancora
   const atOf=(c:object)=>Number((c as {at?:number}).at??0),last=rc.created[rc.created.length-1]!,mid=last.menuId,lastAt=atOf(last),m=menuById(snap,mid),tail:typeof rc.created=[]
   for(let i=rc.created.length-1;i>=0&&rc.created[i]!.menuId===mid&&atOf(rc.created[i]!)===lastAt;i--)tail.unshift(rc.created[i]!)
   const by=new Map<string,string[]>();if(m)for(const c of tail){if(!secsOf(snap,m).some(x=>x.id===c.secId))continue;const l=by.get(c.secId)??[];l.push(c.name);by.set(c.secId,l)}
   if(m&&by.size){const order=secsOf(snap,m).map(x=>x.id);return res(R.alreadyWritten(m.name,[...by].sort((a,b)=>order.indexOf(a[0])-order.indexOf(b[0])).map(([id,names])=>({sec:secName(snap,id),names}))),IDLE,{ctxMenuId:m.id})}}
   return res(R.NOTHING_PENDING)}
  case 'price':return cmdPrice(intent,snap,keep,forced)
  case 'availability':return cmdAvailability(intent,snap,keep,forced)
  case 'correction':return cmdCorrection(intent,snap,keep)
  case 'restore':return cmdRestore(intent.names,intent.menu,snap,keep)
  case 'split':case 'join':return cmdSplitJoin(intent.kind,snap,keep)
  case 'other':return cmdOther(intent.text,snap,keep)
  case 'move_recent':return cmdMove(intent,snap,keep)
  case 'ask_info':return cmdInfo(intent,snap,keep)
  case 'formula_price':return cmdFormula(intent,snap,keep)
  default:return res(R.notUnderstood(ctxName(snap)))}}
/** Dopo un comando: la proposta in sospeso resta (la parte sui sottomenu appena scritti/svuotati decade) e si ripete in coda;
 * `names_ctx` resta finché non si scrive. */
function finish(r:Cmd,keep:Keep,snap:Snapshot):StepResult{
 const {wrote,...out}=r
 if(!keep)return out
 if(keep.kind==='names_ctx')return out.state.kind==='idle'&&!out.actions.length&&!out.undo?{...out,state:keep}:out
 if(out.state.kind==='ask_menu'||out.state.kind==='ask_dish'||out.state.kind==='ask_section'||out.state.kind==='ask_price'||out.state.kind==='ask_formula_price'||out.state.kind==='ask_confirm')return out
 if(out.state.kind==='propose')return{...out,reply:R.join([R.ONE_PROPOSAL,proposalText(keep,snap,'pending')]),state:keep}
 let pend=keep
 if(wrote&&wrote.menuId===keep.menuId){const gone=new Set(wrote.secIds),sec=(id:string)=>snap.items.find(x=>x.id===id)?.sectionId??''
  pend=tidy({...keep,lists:keep.lists.filter(l=>!gone.has(l.secId)),clearIds:keep.clearIds.filter(id=>!gone.has(sec(id))),doubts:keep.doubts.filter(d=>!gone.has(d.secId)),ctxSec:undefined})}
 if(emptyProposal(pend))return out
 const st:Propose={...pend}
 if(out.state.kind==='names_ctx'&&out.state.menuId===pend.menuId)st.ctxSec=out.state.secId;else if(wrote?.menuId===pend.menuId)delete st.ctxSec;else if(keep.ctxSec)st.ctxSec=keep.ctxSec
 if(st.ctxSec===undefined)delete st.ctxSec
 return{...out,state:st,reply:R.join([out.reply,proposalText(st,snap,'pending')])}}

// ---------- risposte alle domande ----------
const affirm=(i:Intent)=>i.kind==='yes'
function chosenMenu(options:string[],intent:Intent,snap:Snapshot):string|null{
 if(intent.kind==='number')return options[intent.n-1]??null
 if(affirm(intent)&&options.length===1)return options[0]!
 const opts=options.map(id=>menuById(snap,id)).filter((m):m is RuleMenu=>!!m)
 if(intent.kind==='other'){const ms=aliasMenus(intent.text,opts);return ms.length===1?ms[0]!.id:null}
 return null}
/** Menu scelto in risposta a `ask_menu` (export per il route). */
export function askMenuChoice(state:State,intent:Intent,snap:Snapshot):string|null{return state.kind==='ask_menu'?chosenMenu(state.options,intent,snap):null}
const prevOf=(text:string):State=>{const p=unpark(text);return p?.prev&&(p.prev.kind==='propose'||p.prev.kind==='names_ctx')?p.prev:IDLE}
type Ask=Extract<State,{kind:'ask_menu'|'ask_dish'|'ask_pdf'|'ask_section'|'ask_price'|'ask_formula_price'|'ask_create'}>
/** Stato da ripristinare quando la domanda decade o è risolta. */
function prevState(state:Ask):State{
 if(state.kind==='ask_pdf')return IDLE
 if(state.kind==='ask_section'||state.kind==='ask_price'||state.kind==='ask_formula_price'||state.kind==='ask_create')return state.prev??IDLE
 return prevOf(state.text)}
const asKeep=(s:State):Keep=>s.kind==='propose'||s.kind==='names_ctx'?s:null
const ALL_WORDS=/^(?:tutt[ieoa]|tutti i menu|tutti quanti|tutte e due|tutti e due|entrambi|entrambe)$/
const isAll=(i:Intent)=>i.kind==='all'||(i.kind==='other'&&ALL_WORDS.test(plain(i.text)))
const RULES={confidence:1,source:'rules'} as const
/** «tutti» in `ask_menu`: la scheda su ogni Menu proposto, se ha senso (svuota, elenco senza conferme, PDF). null = non si può. */
function runAll(p:Parked,options:string[],snap:Snapshot,keep:Keep):Cmd|null{
 const ms=options.map(id=>menuById(snap,id)).filter((m):m is RuleMenu=>!!m)
 if(p.intent.kind==='pdf')return pdfOf(ms,snap,false)
 if(p.intent.kind!=='clear'&&p.intent.kind!=='list')return null
 let s=snap;const actions:MenuAction[]=[],replies:string[]=[];let wrote:Cmd['wrote']
 for(const m of ms){const r=command(withMenu(p.intent,m.id),s,null)
  if(r.state.kind!=='idle'&&r.state.kind!=='names_ctx')return null
  actions.push(...r.actions);replies.push(r.reply.split('\n\n').filter(x=>x!==R.UNDO_TAIL).join('\n\n'));if(r.wrote&&keep&&r.wrote.menuId===keep.menuId)wrote=r.wrote
  s={...s,items:afterItems(s,r.actions)}}
 return res(R.join([...replies,actions.length?R.UNDO_TAIL:null]),IDLE,{actions,...(wrote?{wrote}:{})})}
function answerAsk(state:Ask,intent:Intent,snap:Snapshot):StepResult|null{
 const prev=prevState(state),keep=asKeep(prev)
 if(state.kind==='ask_create'){ // 04/11: «Con quali sottomenu?» → il lettore ha già costruito la scheda completa (create_menu con i sottomenu)
  // 06/11 (rev. 8 M6): «Come lo facciamo?» + un numero che non è fra le scelte («4») = si ripete la domanda (mai un prezzo unico di 4 €)
  if(intent.kind==='number'&&state.stage==='kind')return res(askText(state,snap),state)
  if(intent.kind==='create_menu')return finish(cmdCreateMenu({...state.intent,...intent,name:state.intent.name},snap,keep),keep,snap)
  if(intent.kind==='no')return finish(res(R.NO_CHANGE),keep,snap)
  return null}
 if(state.kind==='ask_pdf'){
  if(isAll(intent))return pdfOf(state.options.map(id=>menuById(snap,id)).filter((m):m is RuleMenu=>!!m),snap,false)
  const m=menuById(snap,chosenMenu(state.options,intent,snap));if(m)return pdfOf([m],snap,false)
  if(intent.kind==='no')return res(R.NO_CHANGE)
  return null}
 if(intent.kind==='no')return finish(res(R.NO_CHANGE),keep,snap)
 if(state.kind==='ask_price'){
  const menu=menuById(snap,state.menuId);if(!menu)return null
  if(intent.kind==='price'&&plain(intent.name)&&!sameName(intent.name,state.name)&&!plain(intent.name).startsWith(plain(state.name)))return null
  const price=intent.kind==='price'?intent.price:intent.kind==='number'?intent.n:NaN
  // 06/11 (rev. 6 A4): «0», «senza prezzo», «niente», «gratis» (letti dalle regole come prezzo 0) = il piatto senza prezzo (compreso nel Menu)
  if(!(price>0||(price===0&&intent.source==='rules'))||!Number.isFinite(price))return null
  const b:Built={actions:[{kind:'create',sectionId:state.secId,name:state.name,price,description:null}],deleted:[],already:[],needPrice:[],secIds:new Set([state.secId])}
  const r=writeResult(menu,b,snap)
  if(prev.kind==='ask_price'||prev.kind==='ask_section')return{...r,state:prev,reply:R.join([r.reply,askText(prev,snap)])}
  return finish(r,keep,snap)}
 // §7.38: il prezzo detto in risposta a «A che prezzo metto *Completo*…?» scrive subito (il titolare ha già scelto opzione e cifra)
 if(state.kind==='ask_formula_price'){
  // risposta valida: solo una cifra («16», «16,50 euro») o la stessa opzione dello stesso Menu; «la margherita a 8» (piatto), «il menu cena costa 20»
  // (altro Menu), «il completo a 16» mentre si cambiano tutte → NON è la risposta: la domanda si ripete in coda e la frase va per la sua strada
  const price=intent.kind==='formula_price'||intent.kind==='price'?intent.price:intent.kind==='number'?intent.n:NaN
  if(!(price>0)||!Number.isFinite(price))return null
  if(intent.kind==='price'&&plain(intent.name)&&!(state.formula!=='*'&&sameName(intent.name,state.formula)))return null
  if(intent.kind==='formula_price'){if(intent.formula&&intent.formula!==state.formula&&!(state.formula!=='*'&&intent.formula!=='*'&&plain(intent.formula)===plain(state.formula)))return null
   if(intent.menu){const r=resolveMenu(intent.menu,snap,{ctxMenuId:state.menuId});if(r.kind!=='one'||r.menu.id!==state.menuId)return null}}
  const m=menuById(snap,state.menuId);if(!m)return null
  const fs=(m.formulas??[]) as {name:string,price:number}[],cur=state.formula==='*'?fs.map(f=>Number(f.price)):[Number(fs.find(f=>f.name===state.formula)?.price??0)]
  // a prova di sbaglio: si scrive subito solo una cifra plausibile dalle regole; altrimenti (numero di un'opzione, «1650» per 16,50, «1,50» per +1,50,
  // scheda di Haiku) si conferma
  const lo=Math.min(...cur),hi=Math.max(...cur),plausible=price>=4&&price<=200&&(!(hi>0)||(price>=lo/2&&price<=hi*2))&&!(Number.isInteger(price)&&price<=Math.max(fs.length,3))
  const sure=plausible&&intent.source!=='haiku'
  return finish(cmdFormula({kind:'formula_price',menu:{id:state.menuId},formula:state.formula,price,confirmed:sure,...RULES} as unknown as Extract<Intent,{kind:'formula_price'}>,snap,keep),keep,snap)}
 if(state.kind==='ask_section'){
  const menu=menuById(snap,state.menuId);if(!menu)return null
  const secs=state.options.map(id=>snap.sections.find(s=>s.id===id)).filter((s):s is SectionRef=>!!s)
  let sec:SectionRef|null=null
  if(intent.kind==='number')sec=secs[intent.n-1]??null
  else if(intent.kind==='other')sec=secOf(intent.text,secs)
  else if(intent.kind==='list'&&intent.lists.length===1&&plain(intent.lists[0]!.section)&&intent.lists[0]!.names.every(n=>state.names.some(x=>sameName(x,n))))sec=secOf(intent.lists[0]!.section,secs)
  if(!sec)return null
  // proposta aperta sullo stesso Menu: i piatti si AGGIUNGONO a quel sottomenu della proposta
  if(prev.kind==='propose'&&prev.menuId===menu.id){const lists=prev.lists.map(l=>({...l,names:[...l.names]}));addNames(lists,sec.id,state.names)
   const next=tidy({...prev,lists});return res(proposalText(next,snap,'new',{guessed:!!next.confirm}),next)}
  return step(prev,{kind:'list',menu:{id:menu.id},lists:[{section:sec.name,names:state.names}],replace:false,...RULES},snap)}
 const parked=unpark(state.text)
 if(state.kind==='ask_menu'){
  if(parked?.mode==='formula'&&parked.intent.kind==='formula_price'){const pi=parked.intent,m=menuById(snap,pi.menu&&'id' in pi.menu?pi.menu.id:null),fs=(m?.formulas??[]) as {id?:string,name:string,price:number}[]
   let f=intent.kind==='number'?fs[intent.n-1]:intent.kind==='other'?fs.find(x=>plain(x.name)===plain(intent.text)||plain(intent.text).includes(plain(x.name))):undefined
   if(!f&&intent.kind==='formula_price'&&intent.formula)f=fs.find(x=>plain(x.name)===plain(intent.formula!))
   if(!f&&isAll(intent)&&fs.length>1)f={name:'*',price:0} // §7.38 «tutti»: tutte le opzioni
   if(!f)return null
   return step(prev,{...pi,formula:f.name,price:intent.kind==='formula_price'&&intent.price>0?intent.price:pi.price},snap)}
  if(parked?.mode==='delete_menu'){const m=menuById(snap,state.options[0]);if(!m)return null
   const p=intent.kind==='other'?plain(intent.text):intent.kind==='remove'?plain(intent.names.join(' ')):intent.kind==='number'?String(intent.n):''
   const same=(pk:MenuPick)=>{if(!pk)return true;const r=resolveMenu(pk,snap);return r.kind==='one'&&r.menu.id===m.id}
   if((intent.kind==='clear'&&same(intent.menu))||/\bsvuot\w*|^(?:solo i piatti|i piatti|la prima|prima|1)$/.test(p))return finish(command({kind:'clear',menu:{id:m.id},sections:'all',...RULES},snap,keep),keep,snap)
   if((intent.kind==='delete_menu'&&same(intent.menu))||(intent.kind==='remove'&&/\bdefinitiv/.test(p))||/\b(?:elimin\w*|cancell\w*|definitiv\w*)\b|^(?:la seconda|seconda|2|tutto il menu)$/.test(p))return finish(execDeleteMenu(m,snap),keep,snap)
   if(intent.kind==='yes'||(intent.kind==='other'&&!/\p{L}/u.test(intent.text)))return res(R.deleteMenuAgain,state)
   return null}
  if(isAll(intent)){if(!parked)return res(R.notUnderstood(ctxName(snap)));const r=runAll(parked,state.options,snap,keep);return r?finish(r,keep,snap):res(R.ALL_NOT_POSSIBLE,state)}
  const id=chosenMenu(state.options,intent,snap);if(!id)return null
  if(!parked)return res(R.notUnderstood(ctxName(snap)))
  return step(prev,withMenu(parked.intent,id),snap)}
 // ask_dish: «sì» (una opzione), numero, «tutti», o il nome di uno dei piatti proposti / di un piatto con quel nome esatto
 let pick:string|null=null
 if(intent.kind==='number')pick=state.options[intent.n-1]??null
 else if(affirm(intent)&&state.options.length===1)pick=state.options[0]!
 else if(isAll(intent))pick=state.options.join(',')
 else if(intent.kind==='other'){const opts=state.options.map(id=>snap.items.find(r=>r.id===id)).filter((r):r is MenuRef=>!!r)
  const o=opts.filter(r=>sameName(r.name,intent.text));if(o.length===1)pick=o[0]!.id
  else{const ex=snap.items.filter(r=>sameName(r.name,intent.text)&&!r.hidden);if(ex.length===1)pick=ex[0]!.id}}
 if(!pick)return null
 if(!parked||(parked.intent.kind!=='swap'&&parked.intent.kind!=='remove'&&parked.intent.kind!=='rename'&&parked.intent.kind!=='move_dish'&&parked.intent.kind!=='availability'&&parked.intent.kind!=='price'))return res(R.notUnderstood(ctxName(snap)))
 return finish(command(parked.intent,snap,keep,{...state.forced,[state.word]:pick}),keep,snap)}

// ---------- passo ----------
/** Un messaggio: prima RISPOSTA allo stato in sospeso, altrimenti COMANDO nuovo. Puro: nessun I/O. */
// ---------- §7.25: niente scritture dirette da Haiku ----------
const WRITES=new Set(['list','swap','remove','rename','rename_group','clear','price','availability','correction','restore','create_menu','menu_visible'])
const asRules=(i:Intent):Intent=>({...i,source:'rules',confidence:1})
/** Una scheda di Haiku che scriverebbe: l'elenco e la sostituzione diventano proposta; il resto una domanda «…? Rispondi *sì*». */
function gated(intent:Intent,snap:Snapshot,keep:Keep):Cmd{
 if(intent.kind==='list')return command({...intent,guessed:true},snap,keep)
 const r=command(intent,snap,keep)
 if(!r.actions.length&&!r.undo)return r
 if(intent.kind==='clear'&&(intent.sections==='all'||!intent.sections.some(w=>plain(w)))){const m=menuById(snap,ctxOf(r,snap));if(m)return cmdDeleteMenu({kind:'delete_menu',menu:{id:m.id},confidence:1,source:'rules'},snap,keep)}
 const fixed=(intent.kind==='clear'||intent.kind==='swap')&&!('menu' in intent&&intent.menu&&'id' in intent.menu)?withMenu(intent,ctxOf(r,snap)??''):intent
 const items=(kind:string)=>r.actions.filter(a=>a.kind===kind).map(a=>snap.items.find(x=>x.id===(a as any).id)).filter((x):x is MenuRef=>!!x)
 let q:string
 if(intent.kind==='remove')q=R.confirmRemove(items('delete'))
 else if(intent.kind==='price'){const it=items('price')[0];q=it?R.confirmPrice(it.name,intent.price):R.confirmGeneric(r.reply)}
 else if(intent.kind==='availability')q=R.confirmAvailability(items('available').map(x=>x.name),intent.available)
 else if(intent.kind==='clear'){const del=items('delete'),secs=[...new Set(del.map(x=>x.section??''))].filter(Boolean),m=del[0]?.menu??'';q=R.confirmClearSecs(secs,m,del.map(x=>x.name))}
 else q=R.confirmGeneric(r.reply.split('\n\n').filter(x=>x!==R.UNDO_TAIL).join('\n\n'))
 const st:State={kind:'ask_confirm',intent:asRules(fixed),question:q};if(keep)st.prev=keep
 return res(q,st)}
/** Piatti tolti/creati nella finestra di 10 minuti (il route li salva in `Saved.recent`): quelli di prima + questa scrittura, senza doppioni.
 * Un piatto creato e poi tolto passa dai creati ai tolti (si può rimettere); uno tolto e poi rimesso torna fra i creati. */
function recentOf(actions:MenuAction[],snap:Snapshot):StepResult['recent']{
 const old=snap.recent&&snap.now-snap.recent.at<=HISTORY_MS?snap.recent:null
 const removed:NonNullable<StepResult['recent']>['removed']=[...(old?.removed??[])],created:NonNullable<StepResult['recent']>['created']=[...(old?.created??[])]
 const same=(a:{name:string,secId:string},b:{name:string,secId:string})=>a.secId===b.secId&&plain(a.name)===plain(b.name)
 const menuIdOf=(menuName:string)=>snap.menus.find(m=>m.name===menuName)?.id??''
 for(const a of actions){const x=a as any
  if(a.kind==='delete'){const it=snap.items.find(i=>i.id===x.id);if(!it||!it.sectionId)continue;const e={name:it.name,secId:it.sectionId}
   const k=created.findIndex(c=>same(c,e));if(k>=0)created.splice(k,1)
   if(!removed.some(r=>same(r,e)))removed.push({...e,menuId:menuIdOf(it.menu),price:it.price})}
  else if(a.kind==='move'){const it=snap.items.find(i=>i.id===x.id),sec=snap.sections.find(s=>s.id===x.sectionId);if(!it||!sec)continue;created.forEach((c,k)=>{if(c.secId===it.sectionId&&plain(c.name)===plain(it.name))created[k]={...c,secId:sec.id,menuId:menuIdOf(sec.menu)}})} // rev. v251: lo spostamento tiene i piatti fra quelli appena scritti
  else if(a.kind==='create'){const sec=snap.sections.find(s=>s.id===a.sectionId);if(!sec)continue;const e={name:a.name,secId:sec.id}
   const k=removed.findIndex(r=>same(r,e));if(k>=0)removed.splice(k,1)
   // `at` per voce (campo in più, da aggiungere al contratto): serve a riconoscere l'ultimo gruppo scritto (§7.37)
   if(!created.some(c=>same(c,e)))created.push({...e,menuId:menuIdOf(sec.menu),at:snap.now} as typeof created[number])}}
 // 06/11 (RL4-9 col v3): una scrittura senza tolti né creati (un prezzo, un finito) NON rinfresca `recent`: il piatto tolto prima non diventa
 // «tolto con l'ultima scrittura» (prima «metti whisky» dopo «caffè a 2» lo rimetteva, o «rimettilo» annullava il prezzo)
 if(!actions.some(a=>a.kind==='delete'||a.kind==='create'||a.kind==='move'))return undefined
 return removed.length||created.length?{removed,created}:undefined}
// ---------- §7.31–33 ----------
const confirmed=(i:Intent)=>!!(i as {confirmed?:boolean}).confirmed
function askConfirm(intent:Intent,question:string,keep:Keep):Cmd{const st:State={kind:'ask_confirm',intent:{...intent,confirmed:true,confidence:1,source:'rules'} as unknown as Intent,question};if(keep)st.prev=keep;return res(question,st)}
/** «no erano i primi», «era il menu pranzo»: i piatti appena creati (`snap.recent`) si spostano, sempre con conferma. */
function cmdMove(intent:Extract<Intent,{kind:'move_recent'}>,snap:Snapshot,keep:Keep):Cmd{
 const rc=snap.recent;if(!rc||snap.now-rc.at>HISTORY_MS||!rc.created.length)return res(whichMove(snap))
 const cur=rc.created.map(c=>snap.items.find(i=>i.sectionId===c.secId&&plain(i.name)===plain(c.name)&&!i.hidden)).filter((x):x is MenuRef=>!!x)
 if(!cur.length)return res(whichMove(snap))
 const fromMenu=snap.menus.find(m=>m.name===cur[0]!.menu)!;let toMenu=fromMenu
 if(intent.menu){const r=resolveMenu(intent.menu,snap,{sections:intent.section?[intent.section]:[]});if(r.kind==='ask')return askMenuState(intent,r.options,keep);if(r.kind==='none')return menuNotFound(snap);toMenu=r.menu}
 const tsecs=secsOf(snap,toMenu),moves=cur.map(it=>({it,to:intent.section?secOf(intent.section,tsecs):tsecs.find(s=>s.name===it.section)??tsecs.find(s=>sameSection(s.name,it.section??''))??null}))
 if(moves.some(m=>!m.to))return res(R.unknownSection([intent.section??cur[0]!.section??''],toMenu.name,tsecs.map(s=>s.name)))
 const real=moves.filter(m=>m.to!.id!==m.it.sectionId);if(!real.length)return res(R.NOTHING_TO_DO)
 // rev. v251: «mettilo nei X» (un piatto) con più piatti appena scritti → quale, mai tutti
 if((intent as any).one&&real.length>1)return res(R.whichOneMove(real.map(m=>m.it.name),real[0]!.to!.name))
 if(!confirmed(intent))return askConfirm({...intent,menu:{id:toMenu.id}},R.confirmMove(real.map(m=>m.it.name),real[0]!.it.section??'',real[0]!.to!.name,fromMenu.name,toMenu.name),keep)
 // rev. v251: lo STESSO piatto (azione `move`: stesso id, finito/foto/descrizione/allergeni restano); in un Menu a prezzo fisso il prezzo va a 0 come prima
 const actions:MenuAction[]=[...real.map(m=>({kind:'move',id:m.it.id,sectionId:m.to!.id}) as MenuAction),...(isFixed(toMenu)&&!isFixed(fromMenu)?real.filter(m=>Number(m.it.price)!==0).map(m=>({kind:'price',id:m.it.id,price:0}) as MenuAction):[])]
 const out:string[]=[]
 for(const m of [...new Set([fromMenu,toMenu])]){const ids=new Set(real.flatMap(x=>[x.it.sectionId??'',x.to!.id]).filter(id=>secsOf(snap,m).some(s=>s.id===id)));out.push(R.updatedTitle(m.name),...blocks(snap,m,actions,ids))}
 return res(R.join([...out,R.movedLine(real.map(m=>m.it.name)),R.UNDO_TAIL]),IDLE,{actions,wrote:{menuId:toMenu.id,secIds:real.map(m=>m.to!.id)}})}
/** Domande di lettura: presenza, prezzi delle opzioni, piatti di un sottomenu. Nessuna azione. */
function cmdInfo(intent:Extract<Intent,{kind:'ask_info'}>,snap:Snapshot,keep:Keep):Cmd{
 if(intent.what==='presence'){const name=intent.name??'';if(!plain(name))return res(R.notUnderstood(ctxName(snap)))
  let menu:RuleMenu|null=null;if(intent.menu){const r=resolveMenu(intent.menu,snap);if(r.kind==='one')menu=r.menu}
  const scope=menu?itemsOf(snap,menu):snap.items,hs0=findDish(name,scope),hs=(hs0.length?hs0:findDish(name,scope,true)).filter(h=>!h.hidden)
  if(!hs.length)return res(R.presenceNo(name,menu?.name??null))
  const av=hs.filter(h=>h.available!==false);if(!av.length)return res(R.presenceSoldOut(hs[0]!.name,hs[0]!.section,hs[0]!.menu))
  const withPrice=(h:MenuRef)=>({...h,price:isFixed(menuOfItem(snap,h))?null:h.price}) // rev. 7 A4: il prezzo dei piatti alla carta
  return res(R.presenceYes(av.slice(0,3).map(withPrice),av.length>3))}
 // 08/11 (Manuel a voce: «Cosa c'è nel menù stasera?»): il Menu intero con prezzi e finiti (non «cosa ho messo oggi»)
 if(intent.what==='menu'){const mr=resolveMenu(intent.menu,snap,{ctxMenuId:ctxMenu(keep)})
  const m=mr.kind==='one'?mr.menu:snap.menus.length===1?snap.menus[0]!:(menuById(snap,ctxMenu(keep))??historyMenu(snap))
  if(!m){const opts=mr.kind==='ask'?mr.options:snap.menus;return askMenuState(intent,opts,keep)}
  const fixed=isFixed(m),blocksOf=secsOf(snap,m).map(sc=>({sec:sc.name,rows:itemsOf(snap,m).filter(i=>i.sectionId===sc.id&&!i.hidden).map(i=>({name:i.name,price:fixed?null:Number(i.price),out:i.available===false}))})).filter(b=>b.rows.length)
  return res(R.menuFull(m.name,blocksOf),IDLE,{ctxMenuId:m.id})}
 if(intent.what==='recent'){const rc=snap.recent
  if(rc&&snap.now-rc.at<=HISTORY_MS&&rc.created.length){const bySec=new Map<string,string[]>();for(const c of rc.created){const l=bySec.get(c.secId)??[];l.push(c.name);bySec.set(c.secId,l)}
   const order=snap.sections.map(x=>x.id),m=menuById(snap,rc.created[0]!.menuId)
   return res(R.recentList([...bySec].sort((a,b)=>order.indexOf(a[0])-order.indexOf(b[0])).map(([id,names])=>({sec:secName(snap,id),names}))),IDLE,m?{ctxMenuId:m.id}:{})}
  const m=menuById(snap,ctxMenu(keep))??historyMenu(snap);if(!m)return res(R.askPdf(snap.menus.map(x=>x.name)).split('\n')[0]!.replace('ti mando in PDF','vuoi vedere'))
  return res(R.menuNow(m.name,secsOf(snap,m).map(sc=>({sec:sc.name,names:itemsOf(snap,m).filter(i=>i.sectionId===sc.id&&!i.hidden).map(i=>i.name)}))),IDLE,{ctxMenuId:m.id})}
 const words=intent.what==='section'&&intent.section?[intent.section]:[]
 const mr=resolveMenu(intent.menu,snap,{sections:words,ctxMenuId:ctxMenu(keep)})
 if(mr.kind==='ask'){const opts=intent.what==='formulas'?mr.options.filter(m=>isFixed(m)):mr.options;return askMenuState(intent,opts.length?opts:mr.options,keep)}
 if(mr.kind==='none')return menuNotFound(snap)
 const m=mr.menu
 if(intent.what==='formulas'){const fs=m.formulas??[];return res(isFixed(m)&&fs.length?R.formulasLine(m.name,fs):R.noFormulas(m.name),IDLE,{ctxMenuId:m.id})}
 const sec=secOf(intent.section??'',secsOf(snap,m));if(!sec)return res(R.unknownSection([intent.section??''],m.name,secsOf(snap,m).map(s=>s.name)))
 return res(R.sectionList(sec.name,m.name,itemsOf(snap,m).filter(i=>i.sectionId===sec.id&&!i.hidden).map(i=>isFixed(m)?i.name:{name:i.name,price:i.price})),IDLE,{ctxMenuId:m.id})}
/** Prezzo di un'opzione del Menu fisso: sempre con conferma; più opzioni e nessuna detta → «Quale opzione?» (ask_menu con le opzioni, `mode:'formula'`). */
function cmdFormula(intent:Extract<Intent,{kind:'formula_price'}>,snap:Snapshot,keep:Keep):Cmd{
 const fixed=snap.menus.filter(m=>isFixed(m)&&(m.formulas??[]).length)
 let mr=resolveMenu(intent.menu,snap,{ctxMenuId:ctxMenu(keep)})
 // 06/11 (rev. 6 A5): un PIATTO che si chiama «Menu Completo» / «Completo» (Menu alla carta: si paga il menu come un piatto) = prezzo di quel piatto
 if(intent.formula&&intent.formula!=='*'&&intent.price>0&&(!fixed.length||(mr.kind==='one'&&!fixed.includes(mr.menu)))){
  const scope=mr.kind==='one'?itemsOf(snap,mr.menu):snap.items.filter(i=>!fixed.some(m=>m.name===i.menu))
  for(const n of ['menu '+intent.formula,intent.formula]){const hs=findDish(n,scope).filter(h=>!h.hidden);if(hs.length){const pi:Extract<Intent,{kind:'price'}>={kind:'price',name:hs.length===1?hs[0]!.name:n,price:intent.price,menu:mr.kind==='one'?{id:mr.menu.id}:null,confidence:1,source:'rules'}
   return intent.source==='rules'?cmdPrice(pi,snap,keep):askConfirm(pi,R.confirmPrice(pi.name,pi.price),keep)}}} // dal modello: sempre con conferma (§7.25)
 if(mr.kind==='one'&&!fixed.includes(mr.menu))return res(R.noFormulas(mr.menu.name))
 if(!fixed.length)return res(R.NO_FIXED_MENUS) // mai una domanda «quale Menu?» senza opzioni
 if(mr.kind==='ask'){const o=mr.options.filter(m=>fixed.includes(m));mr=o.length===1?{kind:'one',menu:o[0]!}:{kind:'ask',options:o.length?o:fixed}}
 if(mr.kind==='ask')return askMenuState(intent,mr.options,keep);if(mr.kind==='none')return fixed.length===1?cmdFormula({...intent,menu:{id:fixed[0]!.id}},snap,keep):menuNotFound(snap)
 const m=mr.menu,fs=(m.formulas??[]) as {id?:string,name:string,price:number}[]
 // §7.38 tutte le opzioni («tutti» alla domanda, «cambia tutti i prezzi del menu pranzo»): prezzo da chiedere se manca, poi conferma, poi tutte insieme
 if(intent.formula==='*'&&fs.length>1){
  if(!(intent.price>0)||!Number.isFinite(intent.price))return res(R.askFormulaPriceAll(m.name,fs),{kind:'ask_formula_price',menuId:m.id,formula:'*',...(keep?{prev:keep}:{})})
  if(!confirmed(intent))return askConfirm({...intent,menu:{id:m.id}},R.confirmFormulaAll(fs.map(x=>x.name),m.name,intent.price),keep)
  return res(R.join([R.formulasTitle(fs.length),fs.map(x=>R.formulaSet(x.name,m.name,Number(x.price),intent.price)).join('\n'),R.UNDO_TAIL]),IDLE,{actions:fs.map(x=>({kind:'set_formula',menuId:m.id,menuName:m.name,formulaId:x.id??x.name,isNew:false,name:x.name,price:intent.price,before:Number(x.price)} as MenuAction)),ctxMenuId:m.id})}
 const want=intent.formula&&intent.formula!=='*'?plain(intent.formula):'',f=want?fs.find(x=>plain(x.name)===want)??fs.find(x=>plain(x.name).startsWith(want)||want.startsWith(plain(x.name))||sameName(x.name,want)):fs.length===1?fs[0]:undefined
 if(!f){if(want)return res(R.askFormula(m.name,fs),{kind:'ask_menu',text:park({...intent,menu:{id:m.id},formula:null},keep,'formula'),options:fs.map(x=>x.id??x.name)})
  return res(R.askFormula(m.name,fs),{kind:'ask_menu',text:park({...intent,menu:{id:m.id}},keep,'formula'),options:fs.map(x=>x.id??x.name)})}
 // §7.38 prezzo non detto («voglio cambiare il prezzo del completo»): si chiede la cifra
 if(!(intent.price>0)||!Number.isFinite(intent.price))return res(R.askFormulaPrice(f.name,m.name,Number(f.price)),{kind:'ask_formula_price',menuId:m.id,formula:f.name,...(keep?{prev:keep}:{})})
 if(!confirmed(intent))return askConfirm({...intent,menu:{id:m.id},formula:f.name},R.confirmFormula(f.name,m.name,intent.price),keep)
 return res(R.join([R.formulasTitle(1),R.formulaSet(f.name,m.name,Number(f.price),intent.price),R.UNDO_TAIL]),IDLE,{actions:[{kind:'set_formula',menuId:m.id,menuName:m.name,formulaId:f.id??f.name,isNew:false,name:f.name,price:intent.price,before:Number(f.price)} as MenuAction],ctxMenuId:m.id})}
/** Testo della domanda aperta (per ripeterla). */
function askText(st:Ask,snap:Snapshot):string{
 if(st.kind==='ask_create'){const ex=snap.menus.filter(isFixed)[0];return st.stage==='kind'?R.askCreateKind(st.intent.name,ex?{name:ex.name,formulas:likeFormulas(ex,snap)}:null):st.stage==='price'?R.askCreatePrice(st.intent.name):R.askCreateSections(st.intent.name)}
 if(st.kind==='ask_pdf')return R.askPdf(st.options.map(id=>menuById(snap,id)?.name??''))
 if(st.kind==='ask_section'){const secs=st.options.map(id=>secName(snap,id));return R.askSection(st.names,secs)}
 if(st.kind==='ask_price')return R.askPrice(st.name,secName(snap,st.secId))
 if(st.kind==='ask_formula_price'){const m=menuById(snap,st.menuId),fs=(m?.formulas??[]) as {name:string,price:number}[]
  if(!m)return R.notUnderstood(ctxName(snap));return st.formula==='*'?R.askFormulaPriceAll(m.name,fs):R.askFormulaPrice(st.formula,m.name,Number(fs.find(f=>f.name===st.formula)?.price??0))}
 const p=unpark(st.text)
 if(st.kind==='ask_menu'){if(p?.mode==='delete_menu')return R.deleteMenuAgain
  if(p?.mode==='formula'&&p.intent.kind==='formula_price'){const pi=p.intent,m=menuById(snap,pi.menu&&'id' in pi.menu?pi.menu.id:null);if(m)return R.askFormula(m.name,m.formulas??[])}return R.askMenu(st.options.map(id=>menuById(snap,id)?.name??''))}
 const opts=st.options.map(id=>snap.items.find(r=>r.id===id)).filter((r):r is MenuRef=>!!r)
 if(p?.intent.kind==='availability')return R.availWhich(st.word,opts)
 if(p?.intent.kind==='price')return opts.length===1?R.priceTypo(opts[0]!.name,opts[0]!.menu,opts[0]!.section,p.intent.price):R.priceWhich(st.word,opts,p.intent.price)
 return opts.length===1?R.dishTypo(opts[0]!.name,opts[0]!.menu,opts[0]!.section):R.dishWhich(st.word,opts)}
/** Menu su cui si è agito o chiesto (il route lo salva come contesto). */
function ctxOf(r:StepResult,snap:Snapshot):string|undefined{
 if(r.ctxMenuId)return r.ctxMenuId
 const st=r.state as any;if(st.menuId)return st.menuId
 // 06/11 (rev. 6 B8): la domanda «quale X?» fissa il Menu di contesto solo se tutte le opzioni stanno nello stesso Menu
 if(st.kind==='ask_dish'){const ms=new Set((st.options as string[]).map(id=>snap.items.find(x=>x.id===id)?.menu).filter(Boolean));const it=snap.items.find(x=>x.id===st.options[0]);const m=ms.size===1&&it?snap.menus.find(x=>x.name===it.menu):undefined;if(m)return m.id}
 for(const a of r.actions){const x=a as any,sec=x.sectionId?snap.sections.find(s=>s.id===x.sectionId):undefined,it=x.id?snap.items.find(i=>i.id===x.id):undefined
  const name=sec?.menu??it?.menu;const m=name?snap.menus.find(y=>y.name===name):x.menuId?menuById(snap,x.menuId):null;if(m)return m.id}
 if(r.pdf?.menuIds.length===1)return r.pdf.menuIds[0]
 return undefined}
/** Un messaggio: prima RISPOSTA allo stato in sospeso, altrimenti COMANDO nuovo. Puro: nessun I/O. */
export function step(state:State,intent0:Intent,snap:Snapshot):StepResult{
 const prevCtx=SNAP_CTX;SNAP_CTX=snap.ctxMenuId??null
 try{let r=stepInner(state,intent0,snap);const c=ctxOf(r,snap);if(c)r={...r,ctxMenuId:c}
  const rc=r.actions.length?recentOf(r.actions,snap):undefined;if(rc)r={...r,recent:rc}
  if(snap.expiredProposal)r={...r,reply:R.join([R.PROPOSAL_EXPIRED,r.reply])}
  return r}finally{SNAP_CTX=prevCtx}}
function stepInner(state:State,intent0:Intent,snap:Snapshot):StepResult{
 // la scheda del modello sotto 0.8 non vale: nessuna azione indovinata (il testo resta, per la risposta fissa)
 const intent:Intent=intent0.source==='haiku'&&!(intent0.confidence>=0.8)?{kind:'other',text:String((intent0 as any).text??''),confidence:0,source:'haiku'}:intent0
 // 04/11 (prova avversaria): «annulla» con una domanda o una proposta aperta e nessuna scrittura recente la CHIUDE (prima: «Posso annullare solo…
 // Non ho toccato nulla» e la domanda/proposta ripetuta); con una scrittura recente annulla quella e la domanda non si ripete
 if(intent.kind==='undo'&&state.kind!=='idle'&&state.kind!=='names_ctx'){
  const after:State=state.kind==='propose'&&state.ctxSec?{kind:'names_ctx',menuId:state.menuId,secId:state.ctxSec}:IDLE
  const recentWrite=snap.lastWriteAt!==undefined&&snap.now-snap.lastWriteAt<=HISTORY_MS
  if(!recentWrite)return res(state.kind==='propose'?R.PROPOSAL_DROPPED:R.NO_CHANGE,after)
  if(state.kind!=='propose')return res('',after,{undo:true}) // proposta + scrittura recente: SPEC §7.6, annulla la scrittura e la proposta resta (sotto)
 }
 if(state.kind==='propose'){const r=answerPropose(state,intent,snap);if(r){const {wrote:_w,...o}=r;return o}}
 if(state.kind==='ask_confirm'){const prev=state.prev??IDLE,keep=asKeep(prev)
  if(intent.kind==='yes')return finish(command(state.intent,snap,keep),keep,snap)
  if(intent.kind==='no')return finish(res(R.NO_CHANGE),keep,snap)
  return stepInner(prev,intent,snap)}
 if(state.kind==='ask_menu'||state.kind==='ask_dish'||state.kind==='ask_pdf'||state.kind==='ask_section'||state.kind==='ask_price'||state.kind==='ask_formula_price'||state.kind==='ask_create'){
  // 04/11: «tutti e due» con 3 opzioni non è una risposta: si ripete la domanda dicendo quante sono (mai «tutti»)
  if(intent.kind==='other'&&'options' in state&&state.options.length>1&&R.allCountMismatch(plain(intent.text),state.options.length))return res(R.join([R.allCountAgain(state.options.length),askText(state,snap)]),state)
  const r=answerAsk(state,intent,snap);if(r){const {wrote:_w,...o}=r as Cmd;return o}
  // un «sì» che non risponde alla domanda la ripete (§7.22)
  if(intent.kind==='yes')return res(askText(state,snap),state)
  const prev=prevState(state)
  // ask_section / ask_price sopravvivono a un comando nuovo come la proposta: si ripetono in coda (§7.22)
  if(state.kind==='ask_section'||state.kind==='ask_price'||state.kind==='ask_formula_price'){
   // 06/11 (rev. 6 B2): catena «A che prezzo metto A?» → B → C: il comando gira sulla BASE della catena (il primo stato che non è una di queste
   // domande) e la catena resta intera, con la domanda di adesso ripetuta (prima la domanda successiva rispondeva al posto suo e A spariva)
   const chain:(Ask&{prev?:State})[]=[];let base:State=state
   while(base.kind==='ask_section'||base.kind==='ask_price'||base.kind==='ask_formula_price'){chain.push(base as Ask&{prev?:State});base=base.prev??IDLE}
   const out=stepInner(base,intent,snap)
   if(out.state.kind==='idle'||out.state.kind==='propose'||out.state.kind==='names_ctx'){let tail:State|undefined=out.state.kind==='idle'?undefined:out.state
    for(let i=chain.length-1;i>=0;i--){const st={...chain[i]!} as Ask&{prev?:State};if(tail)st.prev=tail;else delete st.prev;tail=st}
    return{...out,state:tail!,reply:R.join([out.reply,askText(state,snap)])}}
   return out}
  // non è una risposta: la domanda decade, torna lo stato di prima (proposta / sottomenu appena svuotato) e il messaggio è un comando
  return stepInner(prev,intent,snap)}
 const keep:Keep=asKeep(state)
 const cmd=intent.source==='haiku'&&WRITES.has(intent.kind)?gated(intent,snap,keep):command(intent,snap,keep)
 return finish(cmd,keep,snap)}
