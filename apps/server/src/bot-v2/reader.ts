/** Bot titolare v2 · lettore DETERMINISTICO (SPEC §1.3, §3): testo → `Intent` senza modello, oppure `null` (= non sono sicuro: passa a Haiku).
 * Regola d'oro: mai indovinare. Ogni ramo riconosce una forma nota delle frasi vere dei titolari; tutto il resto torna null.
 * Riusa i pezzi buoni del v1 (menusIn, sectionClearParse, parseInsert/splitNamesX, pdfIntent, parseCorrection, doubtAnswer) in sola lettura.
 * Modulo puro: niente node:*, niente DB, niente rete.
 *
 * Scelte dove il capitolato lascia spazio (documentate anche nel resoconto):
 * - «Menù cena» (solo il nome di un Menu, nessun verbo) → `{kind:'other'}` con confidence 1: NON è una richiesta di PDF e non si chiede a
 *   Haiku di indovinare. Con `ask_pdf` / `ask_menu` aperti, invece, il nome del Menu è la risposta (vedi sotto).
 * - Risposte a `ask_menu` / `ask_dish` / `ask_section` col nome (del Menu, del piatto, del sottomenu) → `{kind:'number',n}` = posizione (1…)
 *   fra le `options` dello stato; «tutti/entrambi» → `{kind:'all'}`. Risposte a `ask_pdf` (nome, numero o «tutti») → direttamente
 *   `{kind:'pdf',menu}`. `ask_price`: «8», «8 euro», «otto», «8,50» → `{kind:'price',name:<piatto dello stato>,price,menu:{id}}`.
 * - Numeri: «1», «due», «sono due contorni», «sono due piatti», «2 grazie» → `{kind:'number'}` (anche quando c'è la parola «piatti»: il
 *   numero è più preciso di `split`). «separati/divisi/a parte» → split; «insieme/uniti/è un piatto solo» → join.
 * - `ListPart.section === ''` = sottomenu NON detto («Inserisci A, B, C»): decide il motore (names_ctx / portata dal nome / domanda).
 * - Svuotamento + elenco nello stesso messaggio («elimina i primi e inserisci A, B») → `list` con `replace:true`; i sottomenu svuotati senza
 *   nomi nuovi compaiono come `{section, names:[]}` (replace con elenco vuoto = svuota quel sottomenu).
 * - «elimina il menu pranzo» (il Menu intero, deleteMenuIntent v1) → `{kind:'delete_menu'}`; «svuota/togli tutti i piatti» resta `clear`.
 * - «Tutti» senza una domanda con opzioni aperta → null.
 */
import {plain,type SectionRef,type MenuRef} from '../lib/twilio-menu-ai.js'
import {menusIn,politeStrip,fixMealWords,shorthand,clearIntent,deleteMenuIntent,parseInsert,sectionClearParse,stripMenuPrice,sameName,secMatch,type RuleMenu,type InsertParse} from '../lib/owner-brain-svuota.js'
import {doubtAnswer,parseCorrection,LOCUTIONS} from '../lib/dish-split.js'
import {pdfIntent,wordNumber} from '../lib/twilio-menu-nlu.js'
import {foodish} from '../lib/food-words.js'
import {sameSection} from '../lib/twilio-menu-structure.js'
import {dishCourse} from '../lib/owner-brain-sera.js'
import type {Intent,MenuPick,ListPart,Snapshot,State} from './types.js'
import {allCountMismatch} from './replies.js'

type Dist<T>=T extends unknown?Omit<T,'confidence'|'source'>:never
/** Intent senza `confidence`/`source` (le aggiunge `rule`). */
export type IntentBody=Dist<Intent>
/** Confidenza degli Intent letti dalle regole: sempre 1 (il lettore deterministico o è sicuro o torna null). */
export const readerConfidence=1
const rule=(x:IntentBody):Intent=>({...x,confidence:readerConfidence,source:'rules'}) as Intent

// ---------------- parole ----------------
const KIND='(?:piatt[oi]|contorn[oi]|prim[oi]|second[oi]|dolc[ei]|antipast[oi])'
const NUMW:Record<string,number>={uno:1,due:2,tre:3,quattro:4,cinque:5}
const COURSES=['primi','primo','secondi','secondo','contorni','contorno','dolci','dolce','dessert','antipasti','antipasto','pizze','insalate','panini','bevande','zuppe','minestre']
/** 06/11 (rev. 6 A12): nomi della stessa portata («nei dolci» col sottomenu DESSERTS, «negli antipasti» con STARTERS): gruppi di parole `plain` */
export const COURSE_SYN:string[][]=[['dolci','dolce','dessert','desserts'],['antipasti','antipasto','starters','starter'],['panini','panino','sandwich','sandwiches'],['bevande','bevanda','drinks','drink','bibite'],['contorni','contorno','sides','side']]
/** Il sottomenu fra `secs` che è un sinonimo della portata `w` (una sola parola), oppure null. */
export function courseSynonym<T extends {name:string}>(w:string,secs:T[]):T|null{const k=plain(w),g=COURSE_SYN.find(x=>x.includes(k));if(!g)return null
 const hits=secs.filter(s=>{const n=plain(s.name).replace(/^(?:il|lo|la|i|gli|le)\s+/,'');return g.includes(n)&&n!==k});return hits.length===1?hits[0]!:null}
const NEG=/\b(?:non|nun)\s+(?:(?:li|le|lo|la|ci|mi|piu)\s+)?(?:togli|lev|nascond|svuot|elimin|cancell|rimuov|mett|inser|aggiung)/
const CLEAR_V=/\b(?:svuot\w*|togli\w*|toglie\w*|lev[ai]\w*|levare|nascond\w*|rimuov\w*|elimin\w*|elim[nu]\w*|cancell\w*|sgombr\w*)\b/
const STRONG_INSERT=/\b(?:inser(?:isc|ic|is|isci|iamo|ire|ite)\w*|ag+iung\w*)\b/
const INSERT_V=/\b(?:inser(?:isc|ic|is|isci|iamo|ire|ite)\w*|ag+iung\w*|metti|mettici|mettete|mettiamo|mettere|mettimi)\b/
/** Altri comandi dentro un elenco: prezzi, esaurito, foto, aumenti… → non è un elenco (Haiku). */
const OTHER=/\b(?:euro|prezz(?:o|i|ario|ari)|cost(?:a|ano|are|ava|avano|o|i|era|erebbe)|finit\w*|esaurit\w*|disponibil\w*|foto|rinomin\w*|spost\w*|evidenz\w*|promo\w*|scont\w*|alz\w*|abbass\w*|aument\w*|diminu\w*)\b|€/
const QUESTION=/^(?:(?:ma|e|allora|senti|scusa|ok)\s+)*(?:cosa|che cosa|quali?|quant\w*|come(?!\s+(?:prim[oi]|second[oi]|contorn[oi]|dolc[ei]|antipast[oi])\b)|dove|perche|mi dici|dimmi|posso|si puo|si potrebbe|potrei|vorrei sapere|sai|sapresti|e possibile|c e|ci sono|hai|abbiamo)\b/
const DAILY=/\b(?:oggi|stasera|stassera|stamattina|stamani|domani)\b/
// 29/10 (v1): un numero DENTRO il nome non è un prezzo («strozzapreti ai 4 formaggi»)
const NAME_NUM=/\b\d+\s+(?:formaggi|stagioni|gusti|cereali|salumi|sapori|carni|verdure|pomodori|pepi|pz|pezzi|cl|ml|gr|g)\b/g
const hasDigits=(p:string)=>/\d/.test(p.replace(NAME_NUM,' '))
/** Parole che non sono mai piatti (risposte, domande, parole dei Menu a prezzo fisso). */
const NOT_DISH=/\b(?:completo|solo primo|solo secondo|solo contorno|formula|formule|capisc\w*|capit[oa]|senso|aiut\w*|grazie|ciao|tutto|niente|nulla|uguali|uguale|annull\w*|aspett\w*|scusa|sbagliat\w*|cosa|quale|quali|perche|mandami|manda|invia\w*|fammi|vedere|stamp\w*|pdf|link|anzi|volevo|boh|ok|okay|no|si|sono|giusti|giusto|buoni|buone|bene|perfett\w*|menu)\b/
const esc=(s:string)=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
const cap=(s:string)=>s.charAt(0).toLocaleUpperCase('it')+s.slice(1)

// ---------------- Menu ----------------
const ALIAS:[RegExp,string][]=[[/\b(?:stasera|stassera|sera|serale)\b/,'sera'],[/\bcena\b/,'cena'],[/\b(?:pranzo|mezzogiorno|mezzo giorno)\b/,'pranzo'],[/\bgiorno\b/,'giorno']]
/** Menu detto nel testo: uno solo (nome, pasto o prezzo del Completo, `menusIn`) → `{id}`; altrimenti la parola del pasto → `{alias}`;
 * altrimenti null (decide il motore col contesto). */
export function pickMenu(text:string,menus:RuleMenu[]):MenuPick{
 const f=fullMenu(text,menus);if(f)return{id:f.id}
 const ms=menusIn(text,menus);if(ms.length===1)return{id:ms[0]!.id}
 const p=plain(fixMealWords(text));for(const [re,a] of ALIAS)if(re.test(p))return{alias:a}
 // «oggi …», «di oggi» (v1 DAILY): il Menu del giorno
 if(/\boggi\b/.test(p))return{alias:'giorno'}
 return null}
const mkey=(n:string)=>plain(n).replace(/^menu\s+(?:del\s+|di\s+|della\s+)?/,'').trim()
/** SPEC §7.17: Menu detti PER INTERO nel testo; fra nomi annidati («Cena» / «Cena di Natale») vince il più lungo solo se detto tutto.
 * Uno solo → quello; nessuno o più → null (vale `menusIn`). */
export function fullMenu<T extends {name:string}>(text:string,menus:T[]):T|null{
 const p=' '+plain(fixMealWords(text))+' '
 const c=menus.filter(m=>{const k=mkey(m.name);return k.length>=3&&k!=='menu'&&p.includes(' '+k+' ')})
 const best=c.filter(m=>!c.some(o=>o!==m&&mkey(o.name)!==mkey(m.name)&&(' '+mkey(o.name)+' ').includes(' '+mkey(m.name)+' ')))
 return best.length===1?best[0]!:null}
const menuOf=(pick:MenuPick,menus:RuleMenu[])=>pick&&'id' in pick?menus.find(m=>m.id===pick.id)??null:null
/** Sottomenu fra cui cercare: quelli del Menu detto; senza Menu detto quelli dei Menu a prezzo fisso (un nome per sottomenu), dove vanno gli
 * elenchi del giorno — i sottomenu della carta («Formaggi») altrimenti spezzano i nomi («gnocchi ai formaggi»). Le portate comuni (primi,
 * dolci…) restano riconosciute anche fuori da questi sottomenu (`section` = la parola detta). */
function sectionsFor(pick:MenuPick,snap:Snapshot,all=false):SectionRef[]{
 const m=menuOf(pick,snap.menus);if(m)return snap.sections.filter(s=>s.menu===m.name)
 const fixed=snap.sections.filter(s=>snap.menus.find(x=>x.name===s.menu)?.pricing==='fisso'),pool=fixed.length&&!all?fixed:[...fixed,...snap.sections.filter(s=>!fixed.includes(s))]
 const seen=new Set<string>(),out:SectionRef[]=[]
 for(const s of pool){const k=plain(s.name);if(seen.has(k))continue;seen.add(k);out.push(s)}
 return out}
const itemsFor=(pick:MenuPick,snap:Snapshot):MenuRef[]=>{const m=menuOf(pick,snap.menus);return m?snap.items.filter(r=>r.menu===m.name):snap.items}
/** Il testo senza le parole che nominano un Menu («nel menù pranzo da 12», «menu cena», «a pranzo», «stasera»). */
export function stripMenus(text:string,menus:RuleMenu[]):string{
 let s=stripMenuPrice(fixMealWords(text),menus)
 const keys=menus.map(m=>plain(m.name).replace(/^menu\s+(?:del\s+|di\s+|della\s+)?/,'')).filter(k=>k.length>=3&&k!=='menu')
 const MEAL='(?:pranzo|cena|sera|serale|stasera|mezzogiorno|giorno|del giorno'+(keys.length?'|'+keys.map(esc).join('|'):'')+')'
 s=s.replace(new RegExp('(?:^|\\s)(?:(?:nel|del|dal|al|per|il|in|sul|nella|dalla|della)\\s+)?men[uù]\\s+(?:(?:del|di|della|dello|dei)\\s+)?'+MEAL+'(?=$|[\\s,.;:!?])','gi'),' ')
 // 06/11 (rev. 6 B6): anche «nel pranzo» / «alla cena»
 s=s.replace(/(?:^|\s)(?:a|per|di|da|della|del|nel|nella|al|alla)\s+(?:pranzo|cena|mezzogiorno)(?=$|[\s,.;:!?])/gi,' ').replace(/(?:^|\s)(?:stasera|stassera|oggi)(?=$|[\s,.;:!?])/gi,' ')
 // la parola del pasto in testa («pranzo togli …») e «menu» rimasto da solo («da 12 …» → «menu da 12» → «menu»)
 s=s.replace(/^\s*(?:pranzo|cena|sera|mezzogiorno)(?=$|[\s,.;:!?])/i,' ').replace(/(?:^|\s)(?:(?:nel|del|dal|al|per|il|in)\s+)?men[uù](?=$|[\s,.;:!?])/gi,' ')
 return s.replace(/\s+/g,' ').replace(/^[\s,;:.]+|[\s,;:.]+$/g,'').trim()}

// ---------------- risposte brevi ----------------
const YES=/^(?:s[iì]+|si si|ok+|okay|okey|oki|va bene|va benissimo|benissimo|esatto|esattamente|giusto|giusto cosi|perfetto|certo|confermo|conferma|confermato|confermo tutto|corretto|corretta|tutto corretto|e corretto|procedi|vai|vai pure|fai pure|fallo pure|d accordo|fallo|scrivi|scrivili|tutto giusto|va bene cosi|tutto ok|tutto bene|(?:si|ok|okay) (?:grazie|va bene|va bene cosi|esatto|perfetto|confermo|certo|giusto|corretto|vai|vai pure|fai pure|scrivi|scrivili|procedi|fallo|tutto giusto|tutto corretto))$/ // 06/11 (chat di Ale): «Corretto» al piano è un sì
const NO=/^(?:no+|nono|no no|no grazie|niente|no niente|lascia stare|lascia perdere|lascia|non fare niente|non farlo|anzi no|no lascia stare|no lascia perdere|non scrivere|no non scrivere|non scrivere niente)$/
const NUM=new RegExp('^(?:no\\s+)?(?:sono\\s+)?(?:il\\s+|la\\s+|numero\\s+)?(\\d|uno|due|tre|quattro|cinque)(?:\\s+'+KIND+')?(?:\\s+(?:separat\\w*|divers\\w*|distint\\w*|divis\\w*))?(?:\\s+(?:grazie|per favore))?$')
const JOIN=new RegExp('^(?:(?:e|sono)\\s+)?(?:insieme|uniti|unito|unite|unita|tutto insieme|stanno insieme|vanno insieme|un piatto solo|piatto unico|un unico piatto|(?:un|uno|una) (?:solo |unico )?'+KIND+'(?: solo| unico)?)$')
const SPLIT=new RegExp('^(?:(?:(?:i|gli|le)\\s+)?'+KIND+'\\s+)?(?:(?:sono|vanno)\\s+)?(?:separat\\w*|divis\\w*|a parte|distint\\w*|piatti separati|due piatti diversi)$')
/** Risposte di una parola o quasi: sì, no, numero, insieme, separati. */
export function shortAnswer(p:string):IntentBody|null{
 if(!p)return null
 if(YES.test(p))return{kind:'yes'}
 if(NO.test(p))return{kind:'no'}
 const m=p.match(NUM);if(m){const n=NUMW[m[1]!]??Number(m[1]);if(n>=1&&n<=9)return{kind:'number',n}}
 if(JOIN.test(p))return{kind:'join'}
 if(SPLIT.test(p))return{kind:'split'}
 const d=doubtAnswer(p);if(d==='one')return{kind:'join'};if(d==='split')return{kind:'split'}
 return null}
const CHIT=/^(?:(?:ciao|salve|buongiorno|buon giorno|buonasera|buona sera|buon pomeriggio|buonanotte|grazie|ok|okay|perfetto|benissimo|ottimo|va bene)(?:\s+(?:mille|tante|ancora|grazie|ciao|a te|tutto|cosi|allora))*|tutti|me|a me|in che senso|che vuol dire|cioe|mi capisci(?:\s+(?:ora|adesso))?|(?:ma\s+)?mi hai capito|come funzioni|come funziona|come si usa|chi sei|cosa sai fare|cosa puoi fare|che sai fare)$/
/** attese: «un attimo», «arrivo», «ora te li mando», «ci penso» (il motore risponde «aspetto») */
const WAIT=/^(?:(?:ok|allora|si|scusa)\s+)?(?:un attimo|un momento|un secondo|un minuto|aspetta(?:\s+un\s+(?:attimo|momento|secondo|minuto))?|attendi|arrivo|(?:ora|adesso|dopo|tra poco|fra poco|poi)\s+te\s+(?:li|le|lo|la)\s+(?:mando|scrivo|dico|giro)|te\s+(?:li|le|lo|la)\s+(?:mando|scrivo|dico)\s+(?:dopo|tra poco|fra poco|subito)|dopo|piu tardi|tra poco|fra poco|ci penso(?:\s+io)?|ci devo pensare|fammi pensare|vediamo|devo vedere)(?:\s+grazie)?$/
/** «voglio cambiare il nome del menu pranzo in …», «rinomina il menu …», «cambia nome al sottomenu …» */
const RENAME=/\b(?:rinomin\w*|(?:cambi\w*|modific\w*|sistem\w*)\s+(?:il\s+|l\s+)?nome\s+(?:del|della|dei|al|alla|ai|a|di)\b|nome\s+(?:del|al|della)\s+(?:menu|sottomenu|sezione|categoria)\b|(?:menu|sottomenu|sezione|categoria)\s+(?:\w+\s+){0,3}(?:si\s+)?(?:chiam\w*|rinomin\w*))/
const UNDO=/^(?:no\s+)?(?:annull\w*(?:\s+(?:tutto|l ultima(?:\s+(?:modifica|cosa))?|quello che hai fatto|la modifica|ti ho detto|ho detto))?(?:\s+annull\w*)?|torna(?:re)? indietro|torna come prima|rimetti (?:tutto )?come (?:prima|era)|ripristina(?: tutto)?|disfa\w*)$/

// ---------------- risposte a uno stato in sospeso ----------------
const MEAL_W=/^(?:pranzo|cena|sera|serale|stasera|mezzogiorno|giorno)$/
const FILLER=new Set(['il','lo','la','l','i','gli','le','quello','quella','quelli','quelle','del','della','di','nel','per','e','ok','allora','si','menu','numero','grazie','va','bene','pure'])
const ALL=/^(?:tutti|tutte|tutti e due|tutte e due|tutti e tre|entrambi|entrambe|tutti i menu|tutti quanti|tutte quante|tutti tutti)$/
/** «8», «8 euro», «8,50 €», «otto», «otto euro», «a 8» → prezzo; null se non è solo un prezzo. */
export function onlyPrice(p:string,raw:string):number|null{
 const r=raw.trim().replace(/€/g,' euro ').replace(/\s+/g,' ').trim().toLowerCase()
 const m=r.match(/^(?:(?:a|al prezzo di|costa|prezzo)\s+)?(\d{1,4}(?:[.,]\d{1,2})?)\s*(?:euro|eur)?(?:\s+(?:grazie|per favore))?$/)
 if(m){const v=Number(m[1]!.replace(',','.'));return v>0?v:null}
 const w=p.match(/^(?:(?:a|costa)\s+)?([a-z]+)(?:\s+euro)?(?:\s+e\s+([a-z]+))?(?:\s+grazie)?$/);if(!w)return null
 const a=wordNumber(w[1]!);if(!a)return null
 if(!w[2])return a
 const c=wordNumber(w[2]!);return c&&c<100?a+c/100:null}
const AS_WRITTEN=/^(?:(?:no|si|ok|va bene|allora)\s+)*(?:(?:scrivil[oaie]|mettil[oaie]|lascial[oaie]|tienil[oaie]|lascia|tieni|scrivi|metti|va bene|e giusto|va)\s+)?(?:(?:cosi|proprio)\s+)?(?:cosi\s+com\s*e|com\s*e|cosi|come\s+(?:l\s*)?(?:ho|li ho|le ho|l ho)\s+scritt[oaie](?:\s+io)?|come\s+te\s+(?:l\s*)?ho\s+scritt[oaie]|come\s+scritt[oaie]|com\s+era\s+scritt[oaie])(?:\s+(?:grazie|per favore|io))?$/
const KEEP_REST=/^(?:(?:e|ok|si|no)\s+)?(?:(?:il resto|gli altri|le altre|tutto il resto|tutti gli altri|tutte le altre|gli altri piatti|il resto dei piatti|quelli di prima|gli altri sottomenu)\s+(?:resta|restano|rimane|rimangono|lasciali|lascia|lo lasci|li lasci|va bene|vanno bene|sono giusti|e giusto)(?:\s+(?:uguale|uguali|cosi|come (?:prima|sono|e|era|erano)|com e|com erano|invariat\w*))?|basta cosi|va bene cosi|ok cosi|cosi va bene|cosi e giusto|cosi e perfetto|e tutto|nient altro|niente altro)(?:\s+grazie)?$/
const MOVE=/^(?:(?:no|ok|si|allora)\s+)?(?:(?:sono|vanno|va|mettili|mettile|mettilo|mettila|spostali|spostale|spostalo|spostala|mettili tutti|mettile tutte)\s+)(?:(?:nei|negli|nelle|nel|nella|tra i|tra le|fra i|in|i|gli|le|dei|degli|delle)\s+)?([a-z]+)(?:\s+grazie)?$/
/** Scheda parcheggiata dal motore in `ask_menu.text` (`{v2:1,intent,prev,mode?}`); null se non è JSON. */
function parkedMode(text:string):string|null{try{const j=JSON.parse(text);return j&&typeof j==='object'&&typeof j.mode==='string'?j.mode:null}catch{return null}}
/** «no, 14», «anzi 14 euro», «scusa volevo dire 14,50», «no a 15», «ops 16» → la cifra; null se il messaggio non è solo una correzione di prezzo */
export function correctionPrice(t:string):number|null{
 const r=t.toLowerCase().replace(/€/g,' euro ').replace(/[!.]+\s*$/,'').replace(/\s+/g,' ').trim()
 const m=r.match(/^(?:no|anzi|scusa|scusami|scusate|pardon|ops|oops|sbagliato|errore)\b[\s,]*(?:(?:no|anzi|scusa|ho sbagliato|sbagliato|volevo dire|intendevo|era|è|e|a|metti|mettilo|mettila|facciamo|fai|fallo|diciamo)[\s,]+)*(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:euro|eur)?$/)
 if(!m)return null;const v=Number(m[1]!.replace(',','.'));return v>0&&Number.isFinite(v)?v:null}
/** Posizioni delle opzioni (nomi) che corrispondono a `q` già normalizzato (`plain`): nome intero, inizio del nome, o senza «solo»
 * («primo» = «Solo primo»). Usata per la risposta a «Quale opzione?» e per i prezzi del menu scritti sulla foto (route). */
export function formulaHits(q:string,names:string[]):number[]{
 return names.map((name,i)=>{const n=name?plain(name):'';return n&&(n===q||n.startsWith(q+' ')||q===n.replace(/^solo /,''))?i:-1}).filter(i=>i>=0)}
function stateAnswer(t:string,p:string,snap:Snapshot,state:State):Intent|null{
 // 04/11 (prova avversaria): «tutti e due» / «entrambi» con 3 opzioni toglieva l'Insalata mista da TRE Menu. Il numero detto deve tornare con
 // le opzioni della domanda; altrimenti non è una risposta (il motore ripete la domanda dicendo quante sono). «tutti» resta tutti.
 if((state.kind==='ask_menu'||state.kind==='ask_dish'||state.kind==='ask_section'||state.kind==='ask_pdf')&&allCountMismatch(p,state.options.length))return rule({kind:'other',text:t})
 // 04/11 (prova avversaria): alla conferma «Metto *Completo* … a 16,90 €?» un «no, 15» = stessa proposta a 15 (si richiede il sì)
 if(state.kind==='ask_confirm'&&state.intent.kind==='formula_price'){const v=correctionPrice(t);if(v!==null){const {confirmed:_c,...base}=state.intent as any;return rule({...base,price:v,confidence:1,source:'rules'} as Intent)}}
 // 04/11 (prova di Manuel): alla proposta «Creo il Menu X…?», «no, si chiama menu festa» / «chiamalo menu festa» = stessa creazione col nome giusto
 if(state.kind==='ask_confirm'&&state.intent.kind==='create_menu'){const m=t.match(/(?:si\s+chiama|chiamal[oa]|chiamiamol[oa]|il\s+nome\s+e|nome|col\s+nome|dal\s+nome|intitolal[oa])\s*[:]?\s+(.+?)\s*$/i)
  if(m){let nm=m[1]!.replace(/[«»"“”']/g,'').replace(/^(?:il\s+|lo\s+)?/i,'').trim();if(nm&&!/\d/.test(nm)){const name=createMenuName(nm); // rev. 9 M2: «chiamalo menù festa» = «Menu Festa»
 const {confirmed:_c,...base}=state.intent as any;return rule({...base,name,confidence:1,source:'rules'} as any)}}} // nome nuovo = proposta nuova, da confermare
 // 04/11 «Con quali sottomenu creo il Menu X?» → elenco di parole separate da virgola/«e» → scheda completa; «no» lascia stare
 if(state.kind==='ask_create'){if(NO.test(p))return rule({kind:'no'})
  // 06/11 flusso a domande (decisione Manuel): ogni risposta è letta nel suo contesto, con numero, parola o frase intera; una frase di creazione completa ricomincia
  if(state.stage&&state.stage!=='sections'){const again=readCreateMenu(t,snap);if(again)return again
   const fixedMenus=snap.menus.filter(m=>(m as any).pricing==='fisso'),num=(x:string)=>Number(x.replace(',','.')),NUM=/^\s*(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:euro|eur|€)?\s*$/
   if(state.stage==='kind'){
    {const lk=t.match(LIKE);if(lk){const ms=menusIn(lk[1]!,snap.menus);if(ms.length===1)return rule({...state.intent,like:{id:ms[0]!.id}})}}
    // rev. 8 M6: «la prima / la seconda / la terza» = 1 / 2 / 3
    const pk=p.replace(/^(?:la|il|l|numero|opzione)\s+/,'').replace(/^prima$/,'1').replace(/^second[oa]$/,'2').replace(/^terz[oa]$/,'3').replace(/^primo$/,'1')
    const n1=/^(?:1|uno|un\s+prezzo(?:\s+unico)?|prezzo\s+unico|unico|tutto\s+compreso|(?:a\s+)?prezzo\s+fisso|fisso)(?:\s*[,:]?\s*(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:euro|eur|€)?)?$/i.exec(pk==='1'?'1':t.trim())
    if(n1)return rule({...state.intent,fixed:true,...(n1[1]?{price:num(n1[1])}:{})})
    const nLike=fixedMenus.length?/^(?:2|due|second[oa]|come\s+(?:il\s+|quello\s+del\s+)?(?:menu\s+)?(?:del\s+)?giorno|come\s+gli\s+altri|completo|con\s+le\s+opzioni|opzioni|divis[oa](?:\s+.*)?|come\s+il\s+menu\s+fisso)$/i:null
    if(nLike&&(nLike.test(p)||nLike.test(pk)))return rule({...state.intent,like:{id:fixedMenus[0]!.id}})
    const nCarta=fixedMenus.length?/^(?:3|tre|terz[oa]|alla\s+carta|carta|a\s+la\s+carta|ogni\s+piatto(?:\s+col\s+suo\s+prezzo)?|prezzi\s+singoli|senza\s+prezzo\s+fisso|singoli)$/i:/^(?:2|due|second[oa]|alla\s+carta|carta|a\s+la\s+carta|ogni\s+piatto(?:\s+col\s+suo\s+prezzo)?|prezzi\s+singoli|senza\s+prezzo\s+fisso|singoli)$/i
    if(nCarta.test(p)||nCarta.test(pk))return rule({...state.intent,carta:true})
    const bare=NUM.exec(t);if(bare&&(num(bare[1]!)>=10||/[.,]|euro|eur|€/.test(t)))return rule({...state.intent,fixed:true,price:num(bare[1]!)}) // «45» = prezzo unico; rev. 8 M6: «4» non è un prezzo (numero fuori dalle scelte: si richiede)
    if(/^\d$/.test(pk))return rule({kind:'number',n:Number(pk)})
    // un elenco di sottomenu risponde intanto a quella domanda (la struttura si richiede dopo)
   }
   if(state.stage==='price'){const bare=NUM.exec(t);if(bare&&num(bare[1]!)>0)return rule({...state.intent,fixed:true,price:num(bare[1]!)})
    const lk=t.match(LIKE);if(lk){const ms=menusIn(lk[1]!,snap.menus);if(ms.length===1)return rule({...state.intent,like:{id:ms[0]!.id}})}
    if(/^(?:come\s+(?:il\s+)?(?:menu\s+)?giorno|come\s+gli\s+altri)$/i.test(p)&&fixedMenus.length)return rule({...state.intent,like:{id:fixedMenus[0]!.id}})}
  }
  // 04/11 revisione: solo un elenco di portate plausibili è la risposta («antipasti, primi, dolci»); «annulla», «sì», «mandami il menu cena»,
  // «togli la gricia» NON sono sottomenu: la domanda decade e il messaggio segue le regole di sempre. «come il menu giorno» = copia la struttura.
  {const lk=t.match(LIKE);if(lk){const ms=menusIn(lk[1]!,snap.menus);if(ms.length===1)return rule({...state.intent,like:{id:ms[0]!.id}})}}
  if(/\b(?:annull\w*|men[uù]|mandam\w*|manda|invia\w*|stamp\w*|pdf|togli\w*|metti\w*|aspett\w*|ciao|non|come|quali|cosa|dammi|svuot\w*|elimin\w*|cancell\w*)\b/.test(p)||/^(?:s[iì]|ok|va bene|no)\b/.test(p))return null
  // 04/11 (prova avversaria): anche «solo primi» e «primi secondi dolci» (senza virgole, solo portate note)
  const t2=t.replace(/^\s*(?:solo|soltanto|solamente|sono)\s+/i,'').trim()
  let secs=sectionWords(t2);const known=(w:string)=>{const k=plain(w);return COURSES.includes(k)||COURSES.includes(k.replace(/[oe]$/,'i'))||snap.sections.some(x=>secMatch(x.name,k))}
  if(secs.length===1&&!known(secs[0]!)){const ws=plain(t2).split(' ').filter(w=>!/^(?:e|ed|i|gli|le|poi|con)$/.test(w));if(ws.length>=2&&ws.every(known))secs=ws.map(cap)}
  if(secs.length&&(secs.every(known)||secs.length>=2))return rule({...state.intent,sections:secs});return null}
 // 04/11 (prova avversaria): alla conferma «Creo il Menu X con i sottomenu Primi e Secondi…?» «no, anche i dolci» = stessa proposta con Dolci in più
 if(state.kind==='ask_confirm'&&state.intent.kind==='create_menu'){const m=p.match(/^(?:no\s+)?(?:(?:aggiungi|metti|mettici)\s+)?(?:anche|pure)\s+(.+)$/)
  if(m){const add=sectionWords(m[1]!),known=(w:string)=>{const k=plain(w);return COURSES.includes(k)||COURSES.includes(k.replace(/[oe]$/,'i'))}
   if(add.length&&add.every(known)){const {confirmed:_c,...base}=state.intent as any,have:string[]=base.sections??[];return rule({...base,sections:[...have,...add.filter(x=>!have.some(h=>plain(h)===plain(x)))],confidence:1,source:'rules'} as Intent)}}}
 // «Vuoi svuotare il Menu X o eliminarlo?»: «svuota» → clear, «elimina/eliminalo/sì elimina» → delete_menu, mai Haiku
 if(state.kind==='ask_menu'&&parkedMode(state.text)==='delete_menu'&&state.options[0]){const id=state.options[0]
  const q=p.replace(/^(?:(?:si|ok|allora|no)\s+)+/,'').replace(/\s+(?:grazie|per favore)$/,'')
  if(/^(?:svuota\w*|svuotal\w*|svuotarl\w*)(?:\s+(?:pure|solo|tutto|il menu))*$/.test(q))return rule({kind:'clear',menu:{id},sections:'all'})
  if(/^(?:elimina\w*|eliminal\w*|cancella\w*|cancellal\w*)(?:\s+(?:pure|tutto|il menu|definitivamente|del tutto))*$/.test(q))return rule({kind:'delete_menu',menu:{id}})}
 // 04/11 (chat Manuel su Victoria: «cambia prezzo menu giorno» → «Quale opzione?» → «completo» → «Non ho capito»): il nome dell'opzione
 // o il suo numero = posizione fra le opzioni della domanda, mai Haiku. Le opzioni sono le formule del Menu parcheggiato (id o nome).
 if(state.kind==='ask_menu'&&parkedMode(state.text)==='formula'&&state.options.length){
  const menu=snap.menus.find(m=>{const fs=(m.formulas??[]) as {id?:string,name:string}[];return fs.length>0&&state.options.every(o=>fs.some(f=>(f.id??f.name)===o))})
  if(menu){const fs=(menu.formulas??[]) as {id?:string,name:string}[],q=p.replace(/^(?:(?:si|ok|allora|no|il|lo|la|quello|quella|numero|opzione|l)\s+)+/,'').replace(/\s+(?:grazie|per favore)$/,'').trim()
   const num=q.match(/^(\d)$/);if(num&&state.options[Number(num[1])-1])return rule({kind:'number',n:Number(num[1])})
   if(q&&q.split(' ').length<=3){const hits=formulaHits(q,state.options.map(o=>fs.find(x=>(x.id??x.name)===o)?.name??''))
    if(hits.length===1)return rule({kind:'number',n:hits[0]!+1})}}}
 if(state.kind==='propose'){
  // §7.35: con nomi corretti nella proposta, «così com'è» / «lascia così» = scrivili come li ha scritti il titolare
  if(state.original&&Object.keys(state.original).length&&AS_WRITTEN.test(p))return rule({kind:'as_written'})
  if(KEEP_REST.test(p))return rule({kind:'yes'})
  // «no sono 3: pasta al pesto, rigatoni, sugo» / «no, a, b, c» = l'elenco giusto per il sottomenu della proposta
  {const m=t.match(/^\s*no\b[^,:]*?(?:sono\s+\w+\s*)?[:,]\s*(.+)$/i)
   if(m&&/,/.test(m[1]!)&&state.lists.length===1){const sec=snap.sections.find(x=>x.id===state.lists[0]!.secId)
    const l=sec?readList('inserisci '+m[1]!,snap,{id:state.menuId},{loose:true,ctxSection:sec.name}):null
    if(sec&&l&&l.lists.length===1&&!l.lists[0]!.section)return rule({kind:'list',menu:{id:state.menuId},lists:[{...l.lists[0]!,section:sec.name}],replace:true,...(l.guessed?{guessed:true}:{})})}}
  // «fagiolini e patate insieme», «i contorni sono separati»: risposta al dubbio col nome del pezzo davanti
  if(state.doubts.length){const one=plain(state.doubts[0]!.one),q=p.replace(new RegExp('^(?:(?:i|gli|le)\\s+)?'+KIND+'\\s+(?:sono|e)\\s+'),'')
   if(q.startsWith(one+' ')){const a=shortAnswer(q.slice(one.length+1).replace(/^(?:sono|e|vanno|va|stanno)\s+/,'').trim()==='insieme'?'insieme':q.slice(one.length+1).replace(/^(?:vanno|va|stanno)\s+/,'').trim());if(a&&(a.kind==='join'||a.kind==='split'||a.kind==='number'))return rule(a)}}
  const m=p.match(MOVE);if(m){const w=m[1]!,menu=snap.menus.find(x=>x.id===state.menuId),secs=snap.sections.filter(x=>!menu||x.menu===menu.name)
   const sec=secs.find(x=>secMatch(x.name,w));if(sec||COURSES.includes(w))return rule({kind:'list',menu:null,lists:[{section:sec?.name??w,names:[]}],replace:false})}
  // §7.27: «Contorni» / «nei contorni» da soli (senza verbo) non spostano la proposta
  {const m2=p.match(/^(?:(?:nei|negli|nelle|nel|nella|i|gli|le)\s+)?([a-z]+)$/);if(m2&&(COURSES.includes(m2[1]!)||snap.sections.some(x=>x.menu===snap.menus.find(y=>y.id===state.menuId)?.name&&secMatch(x.name,m2[1]!))))return rule({kind:'other',text:t})}}
 if(state.kind==='ask_price'){const v=onlyPrice(p,t);if(v!==null)return rule({kind:'price',name:state.name,price:v,menu:{id:state.menuId}})
  // 06/11 (rev. 6 A4): «0», «0 euro», «senza prezzo», «niente», «gratis» = senza prezzo (piatti compresi nel Menu)
  if(/^(?:(?:a|lo metto a|mettilo a|mettila a)\s+)?(?:0(?:[.,]0{1,2})?|zero)(?:\s*(?:euro|eur))?$|^(?:senza(?:\s+(?:il\s+)?prezzo)?|niente(?:\s+prezzo)?|nessun\s+prezzo|gratis|gratuit[oa]|compres[oa](?:\s+nel\s+(?:menu|prezzo))?|non\s+ha\s+prezzo|e\s+compres[oa])$/.test(p.replace(/€/g,'').trim()))return rule({kind:'price',name:state.name,price:0,menu:{id:state.menuId}})}
 // §7.38 «A che prezzo metto *Completo* del *Menu Giorno*?» → «16», «16,50 euro», «a 16»
 // 04/11: anche «mettilo a 12 euro», «facciamo 12,50», «lo metto a 16»: via le parole intorno, resta la cifra
 if(state.kind==='ask_formula_price'){const q=t.trim().replace(/^(?:(?:s[iì]|ok|allora|e|no|va bene)[\s,]+)*(?:(?:mettil[oaie]|mettiamol[oaie]|metti|mettiamo|lo metto|la metto|lo mettiamo|lo metti|facciamo|fai|diciamo|mettiamoci|mettici|sarebbe|allora)\s+)?/i,'')
  const v=onlyPrice(plain(q),q);if(v!==null)return rule({kind:'formula_price',menu:{id:state.menuId},formula:state.formula,price:v})}
 if((state.kind==='ask_menu'||state.kind==='ask_dish'||state.kind==='ask_section')&&ALL.test(p))return rule({kind:'all'})
 if(state.kind==='ask_section'){
  const opts=state.options.map(id=>snap.sections.find(s=>s.id===id))
  const said=p.replace(/^(?:(?:nei|negli|nelle|nel|nella|in|tra|fra|i|gli|le|il|la|sono|vanno|va|mettili|mettile|mettilo|mettila|ok|si)\s+)+/,'').trim()
  if(said&&said.split(' ').length<=3){const hits=opts.map((s,i)=>s&&secMatch(s.name,said)?i:-1).filter(i=>i>=0);if(hits.length===1)return rule({kind:'number',n:hits[0]!+1})}}
 if(state.kind==='ask_pdf'||state.kind==='ask_menu'){
  const opts=state.options.map(id=>snap.menus.find(m=>m.id===id)).filter((m):m is RuleMenu=>!!m)
  // «tutti» = tutte le opzioni della domanda (non tutti i Menu del locale)
  if(state.kind==='ask_pdf'&&ALL.test(p))return rule({kind:'pdf',menu:state.options.length===1?{id:state.options[0]!}:{ids:[...state.options]}})
  const num=p.match(/^(?:il |la |numero |nel |quello )?(\d)$/)
  if(num&&state.kind==='ask_pdf'){const id=state.options[Number(num[1])-1];if(id)return rule({kind:'pdf',menu:{id}})}
  // breve: il nome del Menu (o la parola del pasto) e poco altro
  const rest=plain(stripMenus(t,snap.menus)).split(' ').filter(w=>w&&!FILLER.has(w)&&!MEAL_W.test(w))
  if(!rest.length||(rest.length<=2&&/^(?:pdf|mandamelo|mandami|manda|stampa|stampare|da)$/.test(rest[0]!))){
   const hit=menusIn(t,opts);let m=hit.length===1?hit[0]:undefined
   if(!m){const part=opts.filter(o=>plain(o.name).split(' ').some(x=>x.length>=4&&x!=='menu'&&p.split(' ').includes(x)));if(part.length===1)m=part[0]}
   if(m)return state.kind==='ask_pdf'?rule({kind:'pdf',menu:{id:m.id}}):rule({kind:'number',n:state.options.indexOf(m.id)+1})}}
 if(state.kind==='ask_dish'){
  const opts=state.options.map(id=>snap.items.find(r=>r.id===id))
  if(p.split(' ').length<=8&&!CLEAR_V.test(p)&&!INSERT_V.test(p)){
   const said=p.replace(/^(?:(?:intendevo|volevo dire|si|no|quello|quella|il|la|lo|i|gli|le|l)\s+)+/,'').trim()
   const hits=opts.map((r,i)=>r&&said.length>=3&&(sameName(r.name,said)||plain(r.name)===said)?i:-1).filter(i=>i>=0)
   if(hits.length===1)return rule({kind:'number',n:hits[0]!+1})
   // 04/11 (prova avversaria): «menu giorno», «quella della cena», «quello del pranzo» = l'opzione in quel Menu (prima: PDF e domanda persa)
   if(!hits.length&&p.split(' ').length<=6){const ms=snap.menus.filter(m=>opts.some(r=>r?.menu===m.name)),named=menusIn(t,ms)
    const rest=plain(stripMenus(t,snap.menus)).split(' ').filter(w=>w&&!FILLER.has(w)&&!MEAL_W.test(w)&&!/^(?:quello|quella|quelli|quelle|dal|dalla|nel|nella|sul|sulla|alla|carta|giorno|sera)$/.test(w))
    if(named.length===1&&!rest.length){const idx=opts.map((r,i)=>r?.menu===named[0]!.name?i:-1).filter(i=>i>=0);if(idx.length===1)return rule({kind:'number',n:idx[0]!+1})}
    // 06/11 (rev. 6 A2): «quello degli starters», «nelle pinse», «della pizzeria» = l'opzione in quel sottomenu
    {const m=p.match(/^(?:(?:quell[oaie]|quest[oaie]|il|lo|la|l|i|gli|le)\s+)?(?:degli|dei|delle|del|della|dello|nei|negli|nelle|nel|nella|in|tra i|fra i|tra le)\s+(.+)$/)
     if(m){const w=m[1]!.trim(),by=(f:(sec:string)=>boolean)=>opts.map((r,i)=>r?.section&&f(r.section)?i:-1).filter(i=>i>=0)
      let idx=by(sec=>plain(sec)===w||secMatch(sec,w));if(!idx.length)idx=by(sec=>!!courseSynonym(w,[{name:sec}]));if(idx.length===1)return rule({kind:'number',n:idx[0]!+1})}}}}}
 return null}

// ---------------- nomi detti (togli / sostituisci / prezzo / esaurito) ----------------
const ART=/^(?:(?:il|lo|la|i|gli|le|un|uno|una|dei|degli|delle|del|della|dello|anche|pure(?!\s+di\b)|poi)\s+|l['’]\s*)/i // 07/11: «pure di patate» = purè
function cleanName(s:string):string{let x=s.replace(/[«»"“”*_]/g,' ').replace(/\s+/g,' ').trim()
 for(let i=0;i<4;i++){const y=x.replace(ART,'').trim();if(y===x)break;x=y}
 return x.replace(/[\s,;:.!]+$/,'').replace(/\s+(?:grazie|per favore|perfavore|subito)$/i,'').trim()}
const isItem=(name:string,items:MenuRef[])=>items.some(r=>sameName(r.name,name))
/** anche l'inizio del nome di un piatto in carta («orecchiette» = Orecchiette con zucca, SPEC §7.11): solo per trovare i confini */
const isItemOrStart=(name:string,items:MenuRef[])=>{const q=plain(name);return q.length>=3&&(isItem(name,items)||items.some(r=>plain(r.name).startsWith(q+' ')))}
/** Pezzi di un elenco di piatti GIÀ in carta: virgole; la «e» divide solo se il nome intero non è un piatto e ogni parte lo è. */
function splitKnown(s:string,items:MenuRef[]):string[]{
 return s.split(/\s*[,;]\s*/).map(cleanName).filter(Boolean).flatMap(x=>{
  if(isItem(x,items)||!/\s(?:e|ed)\s/i.test(x))return[x]
  const parts=x.split(/\s+(?:e|ed)\s+/i).map(cleanName).filter(Boolean)
  if(parts.length>1&&parts.every(y=>isItem(y,items)))return parts
  if(parts.length>1&&!items.some(r=>plain(r.name).startsWith(plain(x)))&&parts.every(y=>isItemOrStart(y,items)))return parts
  // «la tagliata di manzo con rucola e grana e le orata al forno»: confini sulle «e» dove ogni pezzo è un piatto in carta
  const ws=x.split(/\s+/),part=(a:number):string[]|null=>{const rest=ws.slice(a).join(' ');if(isItem(cleanName(rest),items))return[cleanName(rest)]
   for(let k=a+1;k<ws.length-1;k++)if(/^(?:e|ed)$/i.test(ws[k]!)){const left=cleanName(ws.slice(a,k).join(' '));if(isItem(left,items)){const r=part(k+1);if(r)return[left,...r]}}
   return null}
  return part(0)??[x]})}
const badName=(n:string)=>{const p=plain(n);return p.length<3||hasDigits(p)||NOT_DISH.test(p)||COURSES.includes(p)||/\btutt[ieoa]\b/.test(p)||p.split(' ').length>9}

const OUT_V='(?:nascondi|nascondimi|togli|toglimi|toglici|togliere|leva|levami|levaci|levare|elimina|eliminare|eliminami|cancella|cancellare|rimuovi|rimuovere|via|butta)'
const IN_V='(?:metti|mettici|mettimi|mettiamo|mettere|inserisci|aggiungi|fai)'
const PREPS="(?:di|del|della|dello|dei|degli|delle|dell'|dell’|d')"
/** «togli X metti Y», «metti Y al posto di X», «cambia X con Y», «al posto di X (metti) Y», «X no, metti Y». */
/** Più sostituzioni di fila («togli cotoletta metti polpette contorni togli spinaci metti fagiolini»): una clausola per verbo «togli». */
function readSwap(s:string,items:MenuRef[]):{out:string[],in:string[],weak?:boolean}|null{
 const one=readSwap1(s,items);if(one)return one
 const cuts=[...s.matchAll(new RegExp('(?:^|\\s)(?='+OUT_V+'\\s)','gi'))].map(m=>m.index!+(m[0].length?1:0))
 if(cuts.length<2)return null
 const out:string[]=[],inn:string[]=[]
 for(let i=0;i<cuts.length;i++){let c=s.slice(cuts[i],cuts[i+1]??s.length).trim()
  // coda «… contorni» / «… e nei contorni» prima della clausola dopo: la portata non è parte del piatto
  c=c.replace(new RegExp('(?:\\s+(?:e|poi|mentre|,))*(?:\\s+(?:nei|negli|nelle|nel|i|gli|le|ai|per i|per le))?\\s+(?:'+COURSES.join('|')+')\\s*[,;]?$','i'),'').replace(/[\s,;]+(?:e|poi)?$/i,'')
  const r=readSwap1(c,items);if(!r)return null;out.push(...r.out);inn.push(...r.in)}
 return{out,in:inn}}
function readSwap1(s:string,items:MenuRef[]):{out:string[],in:string[],weak?:boolean}|null{
 const p=plain(s)
 if(new RegExp('(?:^|\\s)(?:'+COURSES.join('|')+')\\s+invece\\b').test(p))return null
 let out:string|null=null,inn:string|null=null,m:RegExpMatchArray|null,weak=false
 if((m=s.match(new RegExp('^'+OUT_V+'\\s+(.+?)\\s*(?:,\\s*|\\s+e\\s+|\\s+)(?:poi\\s+|ci\\s+|al suo posto\\s+)?'+IN_V+'\\s+(.+)$','i')))){out=m[1]!;inn=m[2]!}
 else if((m=s.match(new RegExp('^'+IN_V+'\\s+(.+?)\\s+(?:al posto|invece)\\s+'+PREPS+'\\s*(.+)$','i')))){inn=m[1]!;out=m[2]!}
 else if((m=s.match(/^(?:cambia|sostituisci|scambia|rimpiazza)\s+(.+?\s+con\s+.+)$/i))){
  // «sostituisci orecchiette con zucca con gnocchi al pomodoro»: il «con» giusto è quello dopo un piatto in carta; altrimenti il primo
  const body=m[1]!,ws=body.split(/\s+/),at=ws.map((w,i)=>w.toLowerCase()==='con'&&i>0&&i<ws.length-1?i:-1).filter(i=>i>=0)
  const hit=[...at].reverse().find(i=>isItem(cleanName(ws.slice(0,i).join(' ')),items))??at[0]!
  out=ws.slice(0,hit).join(' ');inn=ws.slice(hit+1).join(' ')}
 else if((m=s.match(new RegExp('^(?:al posto|invece)\\s+'+PREPS+'\\s*(.+?)\\s*,?\\s+'+IN_V+'\\s+(.+)$','i')))){out=m[1]!;inn=m[2]!}
 else if((m=s.match(new RegExp('^(?:al posto|invece)\\s+'+PREPS+'\\s*(.+)$','i')))){
  // confine senza verbo: X = il pezzo più lungo che è un piatto in carta («al posto della lasagna rigatoni»), oppure la virgola
  const body=m[1]!,c=body.split(/\s*,\s*/)
  if(c.length===2){out=c[0]!;inn=c[1]!}
  else{const ws=body.split(/\s+/);for(let k=ws.length-1;k>=1;k--){const left=ws.slice(0,k).join(' ');if(isItem(cleanName(left),items)){out=left;inn=ws.slice(k).join(' ');break}}
   // «al posto del nodino la tagliata»: l'articolo a metà apre il piatto nuovo
   if(out===null){const k=ws.findIndex((w,i)=>i>=1&&/^(?:il|lo|la|i|gli|le|un|una)$/i.test(w));if(k>=1&&k<ws.length-1){out=ws.slice(0,k).join(' ');inn=ws.slice(k).join(' ')}}}}
 else if((m=s.match(new RegExp('^(.+?)\\s+no\\s*,?\\s+'+IN_V+'\\s+(.+)$','i')))){out=m[1]!;inn=m[2]!}
 // «lasagne no, cannelloni» (anche dopo «anzi»): X no, Y = sostituzione
 else if((m=s.match(/^(.+?)\s+no\s*,\s*(?:(?:ma|metti|mettici)\s+)?(.+)$/i))&&!/\s(?:no|non)\s/i.test(' '+m[2]!+' ')){out=m[1]!;inn=m[2]!;weak=true}
 if(out===null||inn===null)return null
 const vIn=new RegExp('\\b(?:'+OUT_V.slice(3,-1)+'|'+IN_V.slice(3,-1)+'|cambia|sostituisci)\\b','i')
 if(vIn.test(inn)||vIn.test(out))return null // più comandi nella stessa frase: non si indovina
 const outs=splitKnown(out,items),ins=inn.split(/\s*[,;]\s*/).map(cleanName).filter(Boolean)
 if(!outs.length||!ins.length||[...outs,...ins].some(badName))return null
 return{out:outs,in:ins.map(cap),...(weak?{weak:true}:{})}}

const FIN='(?:finit[oaie]|esaurit[oaie]|terminat[oaie])'
const IS='(?:e|è|é|e\'|sono)'
/** «la carbonara è finita / non è più disponibile» → false; «la carbonara è tornata / di nuovo disponibile» → true. */
function readAvailability(s:string):{name:string,available:boolean}|null{
 const tries:[RegExp,boolean][]=[
  [new RegExp('^(.+?)\\s+'+IS+'\\s+(?:gi[aà]\\s+)?'+FIN+'$','i'),false],
  [new RegExp('^(.+?)\\s+'+FIN+'$','i'),false],
  [new RegExp('^(?:'+IS+'\\s+)?'+FIN+'\\s+(.+)$','i'),false],
  [new RegExp('^(.+?)\\s+non\\s+'+IS+'\\s+pi[uù]\\s+disponibil\\w*$','i'),false],
  [new RegExp('^(.+?)\\s+non\\s+c\\s*[\'’]?\\s*(?:e|è)\\s+pi[uù]$','i'),false],
  [new RegExp('^(.+?)\\s+'+IS+'\\s+(?:tornat[oaie]|di nuovo disponibil\\w*|ancora disponibil\\w*|disponibil\\w* di nuovo|tornat[oaie] disponibil\\w*)$','i'),true],
  [new RegExp('^(?:'+IS+'\\s+)?tornat[oaie]\\s+(.+)$','i'),true]]
 for(const [re,available] of tries){const m=s.match(re);if(!m)continue;const name=cleanName(m[1]!);if(badName(name))return null;return{name,available}}
 return null}

/** «la carbonara a 12», «carbonara 12», «porta il tiramisù a 6 euro», «la carbonara costa 12». */
function readPrice(s:string):{name:string,price:number}|null{
 // 08/11 (Manuel a voce: «Porchetta, Porchetta mettila a 9 euro», «Forchetta, mettila 9 euro», «il doppio mettilo a 12,50»): il nome ripetuto vale una volta;
 // «X (,) mettilo/mettila/portalo (a) N» = «X a N»
 s=s.replace(/^(\S+(?:\s+\S+){0,3}?)[,\s]+\1(?=[,\s])/i,'$1').replace(/^(.+?)[,\s]+(?:mettil[oaie]|mettimel[oaie]|portal[oaie]|portamel[oaie])\s+(?=(?:a\s+)?\d)/i,'$1 ')
 if(/^(?:nei|negli|nelle|nel|nella|tra|fra|in)\s/i.test(s)||INSERT_V.test(plain(s).replace(/^(?:metti|mettimi)\b/,'')))return null
 const m=s.match(/^(?:(?:porta|metti|mettimi|fai|cambia|imposta|aggiorna)\s+)?(?:(?:il\s+)?prezzo\s+(?:di|del|della|dello|dei|delle|degli|dell')\s*)?(.+?)\s+(?:(?:a|al prezzo di|costa|costano|viene|vengono|e|è|=|:)\s+)?(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:euro|eur|€)?$/i)
 if(!m)return null
 const name=cleanName(m[1]!),p=plain(name),price=Number(m[2]!.replace(',','.'))
 if(/[,;:]/.test(name)||/\b(?:nei|negli|nelle|nel|nella|dei|degli|delle|mettil\w*|mettel\w*|rimett\w*|riaggiung\w*|portal\w*|portel\w*|fall\w*|fail\w*|cambial\w*|lo|li|gli|questo|questa|quello|quella)\b/.test(p))return null
 if(!(price>0)||badName(name)||/\b(?:menu|da|completo|solo|formula|aument\w*|alz\w*|abbass\w*|diminu\w*|scont\w*|tutt\w*|prezz\w*|euro)\b/.test(p)||p.split(' ').length>6)return null
 return{name,price}}

const PRICE_END=/\s+(?:a\s+)?\d{1,3}(?:[.,]\d{1,2})?\s*(?:euro|eur|€)?$/i
/** Piatti tolti dall'ultima scrittura (`snap.recent.removed`, ultimi 10 minuti). */
function lastRemoved(snap:Snapshot):string[]{
 // SPEC: dal `Saved.recent` (piatti tolti dall'ultima scrittura, ultimi 10 min), mai dal testo delle risposte del bot
 const r=snap.recent;if(!r||snap.now-r.at>10*60*1000)return[]
 return [...new Set(r.removed.map(x=>x.name))]}

/** SPEC §7.26: il piatto nuovo di uno swap passa da dish-split come un elenco (sottomenu del piatto tolto): «la gricia e le lasagne» →
 * 2 nomi o dubbio; la coda «nei secondi» è il sottomenu, non il nome. Dubbio o confine indovinato → pezzo intero + `guessed` (proposta). */
function splitIn(ins:string[],outs:string[],snap:Snapshot,pick:MenuPick,items:MenuRef[]):{in:string[],guessed:boolean}{
 const hit=items.find(r=>outs.some(o=>sameName(r.name,o)||plain(r.name).startsWith(plain(o)+' ')||plain(r.name)===plain(o)))
 const ctxSection=hit?.sectionId?snap.sections.find(x=>x.id===hit.sectionId)?.name:undefined
 const out:string[]=[];let guessed=false
 for(const piece of ins){const l=readList('inserisci '+piece,snap,pick,{loose:true,...(ctxSection?{ctxSection}:{})})
  if(!l){out.push(cap(piece.replace(/\s+(?:nei|negli|nelle|nel|nella|tra i|tra le|fra i)\s+\S+$/i,'')));if(/\s(?:e|ed)\s/i.test(piece))guessed=true;continue}
  // senza virgole la «e» nel piatto nuovo è sempre da confermare («la gricia e le lasagne», «polpette e salsiccia»)
  // (non le locuzioni «pasta e fagioli» né un nome già in carta o nel lessico del locale)
  // un piatto solo con la «e» dentro («polpette e salsiccia») o due piatti al posto di uno («togli il merluzzo metti la gricia e le lasagne»)
  {const q=plain(cleanName(piece.replace(/\s+(?:nei|negli|nelle|nel|nella|tra i|tra le|fra i)\s+\S+$/i,''))),known=LOCUTIONS.some(x=>q===x||q.includes(x))||isItem(q,snap.items)||(snap.lexicon?.names??[]).some(n=>plain(n)===q)
   const got=l.lists.reduce((a,x)=>a+x.names.length+(x.doubts?.length??0),0)
   if(l.guessed||(/\s(?:e|ed)\s/i.test(piece)&&!known&&(got===1||(ins.length===1&&got!==outs.length))))guessed=true}
  for(const x of l.lists){if(x.doubts?.length){guessed=true;const all=[...x.names];for(const d of [...x.doubts].sort((a,b)=>(b.at??0)-(a.at??0)))all.splice(d.at??all.length,0,d.one);out.push(...all.map(cap))}else out.push(...x.names.map(cap))}}
 return{in:out.length?out:ins.map(cap),guessed}}

// ---------------- §7.29–33 ----------------
const SECW=(snap:Snapshot)=>(w:string)=>COURSES.includes(w)||snap.sections.some(x=>secMatch(x.name,w))
const secName=(snap:Snapshot,w:string,menu?:MenuPick)=>{const m=menuOf(menu??null,snap.menus),secs=m?snap.sections.filter(x=>x.menu===m.name):sectionsFor(null,snap,true);return secs.find(x=>secMatch(x.name,w))?.name??cap(w)}
/** «no erano i primi», «erano secondi», «sono primi non secondi», «era il menu pranzo», «li ho messi nel menu sbagliato, era il pranzo». */
function readMoveRecent(t:string,snap:Snapshot):IntentBody|null{
 const p=plain(t).replace(/^(?:(?:no|scusa|anzi|ops|aspetta|ah)\s+)+/,'')
 const isSec=SECW(snap)
 let m=p.match(/^(?:erano|era|sono|vanno|andavano|andava|li volevo|le volevo|volevo)\s+(?:(?:nei|negli|nelle|nel|tra i|tra le|i|gli|le|dei|degli|delle|da|come)\s+)?([a-z]+)(?:\s+non\s+(?:(?:nei|negli|nelle|i|gli|le)\s+)?[a-z]+)?$/)
 if(m&&isSec(m[1]!))return{kind:'move_recent',section:secName(snap,m[1]!)}
 const tail=p.match(/\b(?:menu|sottomenu)\s+sbagliat\w*\s*,?\s*(?:(?:era|erano|e|va|vanno|andava|andavano)\s+)?(.+)$/)?.[1]??p.match(/^(?:era|erano|andava|andavano|volevo|li volevo)\s+(.+)$/)?.[1]
 if(tail){const rest=tail.replace(/^(?:(?:il|lo|la|i|gli|le|nel|nei|per il|per|del|dei|per la)\s+)+/,'')
  const w=rest.split(' ')
  if(w.length===1&&isSec(w[0]!))return{kind:'move_recent',section:secName(snap,w[0]!)}
  const pk=pickMenu(rest,snap.menus),left=plain(stripMenus(rest,snap.menus)).split(' ').filter(x=>x&&!FILLER.has(x)&&!MEAL_W.test(x))
  if(pk&&!left.length&&(/\bmenu\b/.test(p)||MEAL_W.test(w[0]!)||/^(?:pranzo|cena|sera|giorno|mezzogiorno|stasera)$/.test(rest)))return{kind:'move_recent',menu:pk}}
 return null}
/** «c'è la carbonara?», «avete il tiramisù?» (presence) · «quanto costa il menu pranzo?», «quanto viene il completo» (formulas) · «cosa c'è nei primi?» (section). */
function readAskInfo(t:string,snap:Snapshot):IntentBody|null{
 const pick=pickMenu(t,snap.menus),p=plain(t),isSec=SECW(snap),s=stripMenus(t,snap.menus).replace(/\s*\?+\s*$/,'')
 // 08/11 (Manuel a voce: «Cosa c'è nel menù stasera?», «No, in tutto il menù, cos'è che c'è?»): domanda sul Menu intero (sottomenu, prezzi, finiti), distinta da «cosa ho messo oggi»
 if(/^(?:(?:ma|e|allora|no|ok|senti|scusa)\s+)*(?:(?:in\s+)?tutto\s+il\s+menu\s+)?(?:cosa|che cosa|che|cos\s*e\s+che|cos\s*e)\s+(?:c\s*e|ce|ci\s+sono|abbiamo|avete)\s+(?:(?:oggi|stasera|adesso|ora)\s+)?(?:(?:nel|in|sul)\s+(?:tutto\s+il\s+)?(?:menu|carta)\b.*|in\s+tutto\s+il\s+menu|in\s+carta|oggi|stasera)$/.test(p)||/^(?:(?:ma|e|allora|no|ok)\s+)*(?:in\s+)?tutto\s+il\s+menu\s+(?:cosa|che cosa|cos\s*e\s+che|cos\s*e)\s+(?:c\s*e|ce|ci\s+sono)$/.test(p))
  return{kind:'ask_info',what:'menu',menu:pickMenu(t.replace(/\b(?:oggi|stasera)\b/gi,' '),snap.menus)}
 // §7.34 «quali piatti ho messo oggi?», «cosa ho inserito?»
 if(/^(?:(?:ma|e|allora|senti|scusa)\s+)*(?:quali|che|cosa|che cosa)\s+(?:piatti\s+)?(?:ho|abbiamo|hai)\s+(?:messo|inserito|aggiunto|scritto|cambiato|mess[oi])\b/.test(p)||/^(?:(?:ma|e|allora)\s+)*(?:cosa|che cosa|che)\s+(?:c\s*e|ce|abbiamo|avete)\s+(?:oggi|stasera|adesso|ora)?\s*(?:(?:nel|in|sul)\s+(?:menu|carta)\b.*|oggi|stasera)$/.test(p)||/^(?:(?:ma|e|allora)\s+)*(?:cosa|che cosa|che)\s+(?:c\s*e|ce)\s+(?:nel\s+)?menu\b/.test(p))
  return{kind:'ask_info',what:'recent',menu:pickMenu(t.replace(/\boggi\b/gi,' '),snap.menus)} // «oggi» qui è il giorno, non il Menu Giorno
 const FORM=new RegExp('\\b(?:completo|solo primo|solo secondo|solo contorno|formul\\w*|opzion\\w*'+[...new Set(snap.menus.flatMap(m=>(m.formulas??[]).map(f=>plain(f.name))))].filter(Boolean).map(x=>'|'+esc(x)).join('')+')\\b')
 // prezzi delle opzioni del Menu
 if(/^(?:(?:ma|e|allora|senti|scusa)\s+)*(?:quanto|quant[oa]|qual\s+e|quali\s+sono|qual\s+e\s+il|mi\s+dici|dimmi)\b/.test(p)&&/\b(?:cost\w*|prezz\w*|viene|vengono|quanto)\b/.test(p)&&(/\bmenu\b/.test(p)&&!!pick||FORM.test(p))&&!/\d/.test(p)){
  const rest=plain(stripMenus(t,snap.menus)).split(' ').filter(w=>w&&!FILLER.has(w)&&!MEAL_W.test(w)&&!/^(?:ma|e|allora|quanto|quanta|qual|quali|sono|e|costa|costano|viene|vengono|prezzo|prezzi|dimmi|mi|dici|i|il|dei|delle|del|la|le|gli|di|oggi|stasera|adesso|ora)$/.test(w)&&!FORM.test(w))
  if(rest.length<=1)return{kind:'ask_info',what:'formulas',menu:pick}}
 // 06/11 (rev. 7 A4): «quanto costa il wagyu?», «a quanto sta la carbonara», «i prezzi dei burger»: presenza (o sottomenu) col prezzo
 {const m=p.replace(/\s*\?+\s*$/,'').match(/^(?:(?:ma|e|allora|senti|scusa|ok|anzi|prima|intanto|aspetta|dimmi|mi\s+dici|sai\s+dirmi)\s+)*(?:quanto\s+(?:costa|costano|viene|vengono|sta|stanno|fa|fanno|lo fai|la fai|li fai|le fai)|a\s+quanto\s+(?:sta|stanno|e|sono|viene|vengono|lo|la|li|le)(?:\s+(?:metti|vendi|fai|teniamo|abbiamo))?|che\s+prezzo\s+(?:ha|hanno)|qual\s+e\s+il\s+prezzo\s+(?:del|della|dello|dei|degli|delle|di|dell)|(?:(?:dimmi|mi\s+dici|quali\s+sono|mandami|fammi\s+vedere)\s+)?(?:i\s+)?prezzi\s+(?:del|della|dello|dei|degli|delle|di|dell|nei|negli|nelle))\s+(.+)$/)
  if(m&&!/\d/.test(p)){const name=cleanName(stripMenus(m[1]!,snap.menus).replace(/^l\s+/i,'')),q=plain(name)
   if(q&&q.split(' ').length===1&&isSec(q))return{kind:'ask_info',what:'section',section:secName(snap,q,pick),menu:pick}
   // solo un nome che è (l'inizio di) un piatto in carta o tutte parole di un piatto: «quanto costa il wifi» resta al modello
   const ws=q.split(' ').filter(w=>w.length>=3),known=isItemOrStart(name,snap.items)||(ws.length>0&&snap.items.some(r=>{const n=plain(r.name).split(' ');return ws.every(w=>n.includes(w))}))
   if(q&&known&&!badName(name)&&q.split(' ').length<=6)return{kind:'ask_info',what:'presence',name,menu:pick}}}
 // cosa c'è nei primi / quali sono i secondi
 {const m=p.match(/^(?:(?:ma|e|allora|senti|scusa)\s+)*(?:cosa|che cosa|che)\s+(?:c\s*e|ce|ci sono|abbiamo|avete|hai messo|hai)\s+(?:(?:nei|negli|nelle|nel|tra i|fra i|tra le|come|di|in)\s+)?([a-z]+)\b/)??p.match(/^(?:(?:ma|e|allora)\s+)*(?:quali|che)\s+(?:sono\s+)?(?:(?:i|gli|le)\s+)?([a-z]+)\b(?:\s+(?:ci sono|abbiamo|avete|hai messo|di oggi|di stasera|del|della|nel|a|per|stasera|oggi|pranzo|cena|menu|giorno|sera|mezzogiorno|ce|c e)\b.*)?$/)
  if(m&&isSec(m[1]!))return{kind:'ask_info',what:'section',section:secName(snap,m[1]!,pick),menu:pick}}
 // c'è / avete
 {const m=s.match(/^(?:(?:ma|e|allora|senti|scusa)\s+)*(?:c\s*['’]?\s*[eèé]|ce|avete|abbiamo|hai|ci sono|c\s*['’]?\s*sono)\s+(?:ancora\s+)?(.+)$/i)
  if(m&&(/\?\s*$/.test(t)||/\bancora\b/.test(p))){const name=cleanName(m[1]!.replace(/\s+ancora$/i,'')),q=plain(name)
   if(q&&isSec(q.split(' ').pop()!)&&q.split(' ').length===1)return{kind:'ask_info',what:'section',section:secName(snap,q,pick),menu:pick}
   if(!badName(name)&&q.split(' ').length<=6)return{kind:'ask_info',what:'presence',name,menu:pick}}}
 return null}
/** «metti il menu pranzo a 15 euro», «il completo a 13», «solo primo a 10», «il menu giorno costa 14». */
function readFormulaPrice(t:string,snap:Snapshot):IntentBody|null{
 const p=plain(t),m=t.match(/(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:euro|eur|€)?\s*$/i);if(!m||/\?/.test(t))return null
 const price=Number(m[1]!.replace(',','.'));if(!(price>0))return null
 if(/\bda\s*$/i.test(t.slice(0,m.index).trim()+' ').valueOf()||/\bda\s+$/i.test(t.slice(0,m.index)))return null // «menu da 12» = il Menu dal prezzo
 const fnames=[...new Set(snap.menus.flatMap(x=>(x.formulas??[]).map(f=>f.name)).concat(['Completo','Solo primo','Solo secondo']))].sort((a,b)=>b.length-a.length)
 const formula=fnames.find(f=>new RegExp('\\b'+esc(plain(f))+'\\b').test(p))??null
 const said=/\bmenu\b/.test(p),pick=pickMenu(t,snap.menus)
 if(!formula&&!(said&&pick))return null
 // tolti Menu, opzione, prezzo e verbi non deve restare niente (altrimenti è un piatto: «nel menu pranzo la carbonara a 12»)
 let rest=plain(stripMenus(t.slice(0,m.index),snap.menus));if(formula)rest=rest.replace(new RegExp('\\b'+esc(plain(formula))+'\\b'),' ')
 const left=rest.split(' ').filter(w=>w&&!FILLER.has(w)&&!MEAL_W.test(w)&&!/^(?:metti|mettimi|porta|portalo|fai|cambia|imposta|aggiorna|alza|abbassa|prezzo|costa|viene|a|al|da|e|lo|con|il|la|del|dello|della|opzione|formula|menu|fisso|giornaliero)$/.test(w))
 if(left.length)return null
 return{kind:'formula_price',menu:pick,formula:formula?(snap.menus.flatMap(x=>(x.formulas??[]).map(f=>f.name)).find(f=>plain(f)===plain(formula))??formula):null,price}}
/** §7.38 «voglio cambiare i prezzi del menu pranzo», «cambia il prezzo del menu giorno», «cambiare il completo», «cambia tutti i prezzi del menu pranzo»:
 * prezzo non detto → `price:0` (il motore chiede l'opzione e poi la cifra); «tutti/tutte» senza opzione → `formula:'*'`. Mai con una cifra o un «?» nel testo. */
function readFormulaAsk(t:string,snap:Snapshot):IntentBody|null{
 const p=plain(t);if(/\d|\?/.test(t))return null
 const fnames=[...new Set(snap.menus.flatMap(x=>(x.formulas??[]).map(f=>f.name)).concat(['Completo','Solo primo','Solo secondo']))].sort((a,b)=>b.length-a.length)
 const formula=fnames.find(f=>new RegExp('\\b'+esc(plain(f))+'\\b').test(p))??null
 const pick=pickMenu(t,snap.menus),said=/\bmenu\b/.test(p),price=/\bprezz\w*\b/.test(p),verb=/\b(?:cambi\w*|modific\w*|aggiorn\w*|impost\w*|ritocc\w*|sistem\w*)\b/.test(p) // alza/aumenta/abbassa = variazione, non prezzo nuovo: al modello
 if(!(formula||(said&&pick)))return null
 if(!price&&!(formula&&verb))return null
 let rest=plain(stripMenus(t,snap.menus));if(formula)rest=rest.replace(new RegExp('\\b'+esc(plain(formula))+'\\b'),' ')
 const all=!formula&&/\btutt[ei]\b/.test(rest)
 const left=rest.split(' ').filter(w=>w&&!FILLER.has(w)&&!MEAL_W.test(w)&&!/^(?:voglio|vorrei|volevo|vorremmo|devo|dovrei|dovremmo|bisogna|bisognerebbe|serve|posso|possiamo|vogliamo|dobbiamo|cambia|cambiare|cambiamo|cambi|cambiato|modifica|modificare|modifichiamo|aggiorna|aggiornare|aggiorniamo|imposta|impostare|ritocca|ritoccare|sistema|sistemare|prezzo|prezzi|costo|costi|il|lo|la|i|gli|le|del|dello|della|dei|degli|delle|al|allo|alla|ai|un|una|opzione|opzioni|formula|formule|menu|fisso|giornaliero|tutti|tutte|tutto|e|a|di|da|per|me|mi|ci|nel|nella|nei|sul|sulla)$/.test(w))
 if(left.length)return null
 return{kind:'formula_price',menu:pick,formula:formula?(snap.menus.flatMap(x=>(x.formulas??[]).map(f=>f.name)).find(f=>plain(f)===plain(formula))??formula):all?'*':null,price:0}}
/** L'ultimo messaggio del titolare (10 min, prima di questo) ha svuotato un Menu intero. */
function afterWholeClear(raw:string,snap:Snapshot):boolean{
 const own=[...snap.history].filter(h=>h.role==='owner'&&snap.now-h.at<=10*60*1000).sort((a,b)=>b.at-a.at)
 const prev=own[0]&&plain(own[0].text)===plain(raw)?own[1]:own[0];if(!prev)return false
 const tc=stripMenuPrice(prev.text,snap.menus)||prev.text
 return clearIntent(tc,[...new Set(snap.sections.map(x=>x.name))])&&!sectionClearParse(tc,{menus:snap.menus,sections:snap.sections})}

// ---------------- elenchi ----------------
const FAKE_SEC='Zzsciolti'
/** Liste per sottomenu (virgole + dish-split, dubbi e confini indovinati riportati). null = non è un elenco sicuro. */
const PRICE_TAIL=/\s+((?:a\s+)?\d{1,3}(?:[.,]\d{1,2})?\s*(?:euro|eur|€)?)(?=\s*(?:[,;\n]|$|\s+(?:e|ed|nei|negli|nelle|nel|nella|in|mentre|poi)\s))/gi
const ENC='abcdefghij'
/** SPEC §7.4: il prezzo in coda a un piatto dell'elenco («la boscaiola a 9») resta nel nome; qui lo si maschera perché la lettura dell'elenco
 * non lo scambi per un comando di prezzo, poi lo si rimette identico. */
function maskPrices(text:string):{text:string,unmask:(n:string)=>string}{
 const orig=new Map<string,string>()
 const out=text.replace(PRICE_TAIL,(_all,tail:string)=>{const k='zzprz'+tail.replace(/\d/g,d=>ENC[Number(d)]!).replace(/[^a-j]/g,'x');orig.set(k,tail.trim());return ' '+k})
  // 06/11 (rev. 6 B7): il prezzo chiude il piatto: «la crostata a 5 e la panna cotta a 4» = due piatti (la «e» seguita dall'articolo non divideva)
  .replace(/(zzprz[a-jx]+)\s+(?:e|ed)\s+(?=(?:il|lo|la|i|gli|le|un|uno|una)\s|l['’])/gi,'$1, ') // solo con l'articolo: «… a 5 e metti la panna cotta» resta com'era
 return{text:out,unmask:n=>n.replace(/zzprz[a-jx]+/gi,k=>orig.get(k.toLowerCase())??k).replace(/\s+/g,' ').trim()}}
/** Parole da chiacchiera, non da elenco: verbi coniugati, pronomi clitici + verbo, avverbi di tempo, «come ieri». */
const CHAT_W=/\b(?:(?:lo|la|li|le|ne|ce|ve)\s+(?:decid\w*|fa|fanno|faccio|fai|facciamo|vediamo|vedo|metto|mettiamo|mett\w*|prepar\w*|cucin\w*|port\w*|cambi\w*|teng\w*|tien\w*|lasci\w*|sistem\w*|fac\w*|compr\w*|scegli\w*|dic\w*|dico|so|sa|sappiamo|vuol\w*|voglio)|decid\w*|vediamo|vedremo|penso|pensiamo|credo|forse|dopo|domani|ieri|piu tardi|fra poco|tra poco|come (?:ieri|sempre|prima|al solito|l altra volta|la settimana scorsa)|mia madre|mio padre|mia moglie|mio marito|non so|boh)\b/
/** Parole da cibo che `foodish` (v1) non conosce: street food, panini, pizzeria. */
const EXTRA_FOOD=new Set('panino panini piadina piadine toast tramezzino tramezzini hamburger burger cheeseburger kebab wrap focaccia focacce porchetta friarielli salamella crostone crostoni crostino crostini taco tacos nachos hot dog arrosticini olive fritte crocchette chips patatine bombetta bombette'.split(' '))
const foodOk=(n:string,known:string[])=>foodish(n,known)||plain(n).split(' ').some(w=>EXTRA_FOOD.has(w))
/** Pezzo fatto solo di giudizi/verbi/avverbi («buoni», «costano», «sono perfetti», «tutto ok»): mai un piatto. */
const JUDGE=/^(?:(?:sono|e|era|erano|sembrano|molto|tutto|tutti|tutte|piu|meno|ancora|gia|anche|cosi|ok|bene|male)\s+)*(?:buon\w*|bell\w*|perfett\w*|giust\w*|ottim\w*|cattiv\w*|brutt\w*|pochi|poche|troppi|troppe|tanti|tante|cost\w*|vann\w*|stann\w*|rest\w*|rimang\w*|uguali|uguale|finit\w*|pront\w*|fatt[oaie]|freschi|fresche|caldi|calde|fredd\w*|ok|bene|male|cosi)$/
const NUM_ONLY=/^(?:uno|una|due|tre|quattro|cinque|sei|sette|otto|nove|dieci|tanti|tante|pochi|poche|molti|molte)$/
/** 06/11 (rev. 7 B3): nomi che le regole non sanno leggere e che non sono piatti: parola generica o di struttura («primo», «pesce», «del giorno»),
 * un verbo / «che» / «quello», un prezzo in lettere («a nove»), una coda «negli amari». Con uno di questi l'elenco NON si legge (decide il modello). */
export const GENERIC_DISH=/^(?:(?:un|uno|una|il|lo|la|i|gli|le)\s+)?(?:prim[oi]|second[oi]|contorn[oi]|dolc[ei]|dessert|antipast[oi]|pesce|carne|piatt[oi]|portat[ae]|qualcosa|altro|altri|altre)$/
const JUNK_W=/\b(?:che|quell[oaie]|quest[oaie]|sembr\w*|mettil\w*|mettel\w*|mettiamo|mettete|abbiamo|avete|facciamo|fate|faccio|vuoi|voglio|vogliamo|piac\w*|serv[eo]no|ti|mi)\b/
const WORD_PRICE=/\ba\s+(?:uno|due|tre|quattro|cinque|sei|sette|otto|nove|dieci|undici|dodici|tredici|quattordici|quindici|sedici|diciassette|diciotto|diciannove|venti\w*|trenta\w*|quaranta\w*|cinquanta\w*)\b/
const DRINK_SEC=/^(?:amar[oi]|vin[oi]|birr[ae]|bibit[ae]|cocktails?|liquor[ei]|distillati|grappe|caffetteria|bevande|drinks?)$/
function junkName(q:string,snap:Snapshot):boolean{
 const b=q.replace(/\s+(?:a\s+)?(?:\d|zzprz).*$/,'') // il nome senza il prezzo in coda
 if(GENERIC_DISH.test(b)||/^(?:del|della|dello|dei|degli|delle|di)\s/.test(b)||JUNK_W.test(q)||WORD_PRICE.test(q))return true
 const t=q.match(/\s(?:nei|negli|nelle|nel|nella)\s+([a-z]+)$/);return !!t&&(COURSES.includes(t[1]!)||DRINK_SEC.test(t[1]!)||snap.sections.some(x=>secMatch(x.name,t[1]!))||!!courseSynonym(t[1]!,snap.sections))}
/** Prima coi sottomenu dei Menu a prezzo fisso; se non è un elenco e il Menu non è detto, di nuovo con tutti (la carta: «nelle classiche …»). */
function readList(text:string,snap:Snapshot,pick:MenuPick,o:{loose:boolean,ctxSection?:string,strictFood?:boolean}):{lists:ListPart[],guessed:boolean}|null{
 return readList0(text,snap,pick,o,false)??(menuOf(pick,snap.menus)?null:readList0(text,snap,pick,o,true))}
function readList0(text:string,snap:Snapshot,pick:MenuPick,o:{loose:boolean,ctxSection?:string,strictFood?:boolean},allSecs:boolean):{lists:ListPart[],guessed:boolean}|null{
 const mk=maskPrices(stripMenuPrice(text,snap.menus)||text),tc0=mk.text,p=plain(tc0)
 if(/\?/.test(tc0)||NEG.test(p)||OTHER.test(p)||hasDigits(p)||QUESTION.test(p)||CLEAR_V.test(p))return null
 const secs=sectionsFor(pick,snap,allSecs),known=snap.items.map(r=>r.name),lex={lexicon:snap.lexicon,ask:true}
 // «Le Classiche», «La Special»: il titolare scrive «nelle classiche», «nella special» → si legge il nome senza l'articolo
 let secsP=secs.map(x=>({...x,name:x.name.replace(/^(?:il|lo|la|i|gli|le)\s+|^l['’]\s*/i,'')||x.name}))
 // «Fuori menù»: la parola «menu» dentro il nome del sottomenu verrebbe tolta come parola di Menu → il nome si legge tutto attaccato
 let tc=tc0
 secsP=secsP.map(x=>{if(!/\bmenu\b/.test(plain(x.name)))return x;const glued=plain(x.name).replace(/\s+/g,'');const re=new RegExp(plain(x.name).split(' ').map(w=>w.replace(/u/g,'[uùú]').replace(/e/g,'[eèé]').replace(/a/g,'[aà]').replace(/o/g,'[oò]').replace(/i/g,'[iì]')).join('\\s+'),'gi');tc=tc.replace(re,glued);return{...x,name:glued}})
 // 06/11 (rev. 6 A12): «nei dolci» col sottomenu DESSERTS (nessun sottomenu «Dolci»): si legge col nome vero del sottomenu, dopo la preposizione
 tc=tc.replace(/(^|\s)(nei|negli|nelle|nel|nella|tra i|tra le|fra i)\s+([a-zà-ù]+)(?=$|[\s,:;])/gi,(all,sp:string,pre:string,w:string)=>{if(secsP.some(x=>plain(x.name)===plain(w)||secMatch(x.name,plain(w))))return all;const sy=courseSynonym(w,secsP);return sy?sp+pre+' '+sy.name:all})
 // «aggiungi panino con porchetta» col sottomenu «Panini»: una forma diversa dal nome (singolare) vale come sottomenu solo detta come tale
 // (dopo «nei/nel/come/i…», a inizio frase, dopo una virgola o prima dei due punti); altrimenti è dentro il nome del piatto
 {const W=tc.replace(/([,;:])/g,' $1 ').split(/\s+/).filter(Boolean).map(w=>/^[,;:]$/.test(w)?w:plain(w))
  secsP=secsP.filter(x=>{const k=plain(x.name);if(k.includes(' '))return true
   const occ=W.map((w,i)=>w!==k&&sameSection(x.name,w)?i:-1).filter(i=>i>=0);if(!occ.length&&!W.includes(k))return true
   const head=(i:number)=>i===0||/^(?:nei|negli|nelle|nel|nella|tra|fra|i|gli|le|come|per|in|ai|agli|alle|al|alla|,|;|:)$/.test(W[i-1]!)||W[i+1]===':'
   // 06/11 (rev. 6 B6): anche la forma esatta («SALAD») vale come sottomenu solo detta come tale: in mezzo al nome di un piatto («la caesar salad di
   // gamberi a 12») non spezza la frase in un elenco che sostituisce; in fondo alla frase resta com'era («carbonara e amatriciana primi»)
   const exact=W.map((w,i)=>w===k?i:-1).filter(i=>i>=0)
   return occ.some(head)||exact.some(i=>head(i)||i===W.length-1||!/^[a-z]/.test(W[i-1]!)||/^(?:oggi|stasera|domani|menu|pranzo|cena|giorno|sera|e|poi|anche|i|sono)$/.test(W[i-1]!))})}
 const ip=parseInsert(tc,secsP,snap.menus,known,lex)
 let guessed=!!ip.guessed
 const toPart=(l:InsertParse['lists'][number],section:string):ListPart=>({section,names:l.names,...(l.doubts?.length?{doubts:l.doubts.map(d=>({one:d.one,parts:d.parts,...(typeof d.at==='number'?{at:d.at}:{})}))}:{})})
 let lists:ListPart[]
 if(ip.lists.length){
  if(ip.loose.length)return null // nomi prima del sottomenu senza preposizione («carbonara e amatriciana primi»): non si indovina
  if(ip.lists.some(l=>!l.names.length&&!l.doubts?.length))return null
  lists=ip.lists.map(l=>toPart(l,l.secId?(secs.find(s=>s.id===l.secId)?.name??l.word):cap(l.word)))}
 else{
  if(!ip.loose.length||!o.loose)return null
  // nessun sottomenu detto: si rilegge con un sottomenu finto per avere anche i dubbi «1 piatto o 2?» (v1 li chiede solo dentro un sottomenu)
  // il sottomenu noto dallo stato (names_ctx / ctxSec) entra nel nome del sottomenu finto: così valgono i suoi indizi (Contorni: ogni ortaggio apre un piatto)
  const fname=FAKE_SEC+(o.ctxSection?' '+plain(o.ctxSection):''),fake:SectionRef={id:'__sciolti__',name:fname,menu:''},ip2=parseInsert(fname+' '+tc,[...secsP,fake],snap.menus,known,lex)
  const l=ip2.lists.find(x=>x.secId===fake.id);if(!l||ip2.lists.length!==1||ip2.loose.length)return null
  guessed=!!ip2.guessed;lists=[toPart(l,'')]}
 lists=lists.map(l=>({...l,names:l.names.map(mk.unmask),...(l.doubts?{doubts:l.doubts.map(d=>({...d,one:mk.unmask(d.one),parts:d.parts.map(mk.unmask)}))}:{})}))
 const said=lists.flatMap(l=>[...l.names,...(l.doubts??[]).map(d=>d.one)])
 // Ogni locale ha piatti che nessuna lista di parole conosce («cardi e cime», «verza e cavolo nero»): basta che nessun pezzo sia una
 // non-parola evidente (numero, giudizio, verbo, chiacchiera). Il controllo «è cibo» vale solo per gli elenchi senza verbo né virgole
 // letti dal contesto (§7.26, `strictFood`).
 if(!said.length||said.some(n=>{const q=plain(n).replace(/\s+(?:a\s+)?\d.*$/,'');return q.length<3||junkName(plain(n),snap)||NUM_ONLY.test(q)||NOT_DISH.test(q)||JUDGE.test(q)||CHAT_W.test(q)||/\b(?:mettil|mettel|portal|portel|fall|fail|toglil|toglel|leval|levil|rimettil|cambial|spostal|lascial|tienil)\w*\b/.test(q)||(o.strictFood&&!foodOk(q,known)&&!isItem(q,snap.items))}))return null
 return{lists,guessed}}
/** «i primi sono…», «oggi/stasera … primi …», «menu cena primi: …», elenco senza verbo = sostituzione; «nei primi inserisci/metti …» = aggiunta. */
function isReplace(text:string,snap:Snapshot,pick:MenuPick):boolean{
 const p=plain(fixMealWords(text)),secW=[...new Set([...COURSES,...snap.sections.map(s=>plain(s.name))])].map(esc).join('|')
 if(STRONG_INSERT.test(p)||/\banche\b/.test(p))return false
 if(new RegExp('\\b(?:'+secW+')\\b(?:\\s+\\w+){0,4}?\\s+sono\\b').test(p))return true
 if(DAILY.test(p))return true
 const prep=new RegExp('\\b(?:nei|negli|nelle|nel|nella|tra|fra|ai|agli|alle)\\s+(?:'+secW+')\\b').test(p)
 if(!INSERT_V.test(p))return !prep
 return !!(pick&&'id' in pick)&&!prep}

// ---------------- lettore ----------------
/** Lettore deterministico. null = non è una frase nota: decide Haiku. */
/** 03/11 (test dal vivo di Manuel): errori ricorrenti di Whisper sui comandi corti. «a nulla» = annulla; «in un giorno» con un prezzo = menu giorno;
 * «16 e 90» = 16,90; «mettimelo» = metti il. Vale anche per il testo (frasi che nessuno scrive). */
// ---------------- 04/11: creazione di un Menu e visibilità ai clienti ----------------
const SEC_STOP=/^(?:i|gli|le|il|la|lo|l|un|una|uno|dei|degli|delle|del|della|dello|con|e|ed|più|sottomenu|sezioni|portate|categorie|sezione|categoria)$/
/** «antipasti, primi, secondi e dolci» → ['Antipasti','Primi','Secondi','Dolci'] (1–3 parole per sottomenu, senza articoli). */
export function sectionWords(text:string):string[]{
 const out:string[]=[]
 for(const piece of text.replace(/[.;:!?]/g,',').split(/\s*(?:,|\s+e\s+|\s+ed\s+|\s+più\s+|\s+poi\s+)\s*/i)){
  const ws=piece.trim().split(/\s+/).filter(w=>w&&!SEC_STOP.test(plain(w)));if(!ws.length||ws.length>3)continue
  const name=cap(ws.join(' ').replace(/\s+/g,' '));if(!/\p{L}/u.test(name)||/\d/.test(name))continue
  if(!out.some(x=>plain(x)===plain(name)))out.push(name)}
 return out.slice(0,12)}
// 04/11 revisione: solo «crea…» è una creazione sicura; «imposta/prepara/apri il menu giorno a 15» erano cambi di prezzo e restano tali;
// «fai/vorrei/mi serve un menu…» creano solo con la parola «nuovo» («mi serve un menu per stasera» = PDF, come prima)
const CREATE_A=/^(?:crea(?:mi|re|te|ci|lo|la|iamo)?|creare)\s+(?:un\s+|uno\s+|il\s+|lo\s+|anche\s+(?:un\s+|il\s+)?)?(?:nuovo\s+)?men[uù]\s+(?:nuovo\s+)?(.+)$/i
const CREATE_B=/^(?:fai(?:mi)?|fammi|facciamo|aggiungi(?:mi)?|aggiungiamo|vorrei|voglio|mi serve|serve)\s+(?:un\s+|uno\s+|anche\s+un\s+)(?:nuovo\s+men[uù]|men[uù]\s+nuovo)\s+(.+)$/i
const CREATE_C=/^(?:un\s+)?nuovo\s+men[uù]\s+(.+)$/i
const NAMED=/^(?:che\s+si\s+chiam[ai]|chiamato|chiamalo|di\s+nome|dal\s+nome|col\s+nome|intitolato|nome)\s*[:]?\s+/i
const LIKE=/\s*(?:,\s*)?\b(?:come|uguale\s+a|uguale\s+al|identico\s+a|identico\s+al|copiando|copia\s+del|copia\s+di|con\s+(?:le\s+stesse|gli\s+stessi|la\s+stessa|lo\s+stesso)\s+(?:opzioni|sottomenu|portate|prezzi|prezzo|struttura|sezioni)\s+(?:del|di|dello|della))\s+(?:il\s+|al\s+)?(men[uù]\s+[^,]+?|[^,]+?)\s*$/i
const PRICE_ANY=/\s*(?:,\s*)?\b(?:a|al\s+prezzo\s+(?:fisso\s+)?(?:di|a)?|prezzo\s+fisso(?:\s+(?:di|a))?|al\s+costo\s+di|costo|costa|tutto\s+a|fisso\s+a|fisso)\s+(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:euro|eur|€)?(?:\s+a\s+(?:testa|persona))?(?=\s|,|$)/i
const PRICE_TAILD=/\s*(?:,\s*)?(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:euro|eur|€)(?:\s+a\s+(?:testa|persona))?\s*$/i
const WITH=/\s*(?:,\s*)?\bcon\s+(?:i\s+|gli\s+|le\s+|questi\s+|queste\s+)?(?:sottomenu|sezioni|portate|categorie)?\s*[:]?\s*(.+)$/i
const capName=(s:string)=>{const ws=s.replace(/\s+/g,' ').trim().split(' ');return ws.map((w,i)=>ws.length>1&&/^(?:di|del|della|dello|dei|degli|delle|e|ed|con|per|da|a|al|alla|in|il|lo|la|i|gli|le|l|un|una|the|of)$/i.test(w)?w.toLocaleLowerCase('it'):cap(w)).join(' ')}
/** «crea il menu di Natale con antipasti, primi, secondi e dolci a 45 euro» → {kind:'create_menu'}; null se non è una creazione. */
/** Nome del Menu nuovo da ciò che ha scritto il titolare (o dal titolo del foglio, 06/11): sempre «Menu …», «menù» → «Menu». */
export const createMenuName=(rest:string)=>{const r=rest.replace(/^men[uù](?=\s|$)/i,'Menu');return /^(?:drinks?|bevande|carta|alla carta)$/i.test(r)||/^menu\b/i.test(r)?capName(r):'Menu '+capName(r)}
export function readCreateMenu(text:string,snap:Snapshot):Extract<Intent,{kind:'create_menu'}>|null{
 const raw=text.replace(/[«»"“”']/g,'').trim();const explicit=raw.match(CREATE_A);let m=explicit??raw.match(CREATE_B)??raw.match(CREATE_C);if(!m)return null
 let rest=m[1]!.trim(),named=false
 if(NAMED.test(rest)){rest=rest.replace(NAMED,'').trim();named=true}
 let like:MenuPick|null=null,price:number|null=null,sections:string[]=[]
 // 04/11 (prova avversaria): il prezzo prima del «come…»: «come il menu cena a 40» perdeva il 40 dentro il nome del Menu da copiare
 const pr=rest.match(PRICE_ANY)??rest.match(PRICE_TAILD);if(pr){price=Number(pr[1]!.replace(',','.'));rest=(rest.slice(0,pr.index)+' '+rest.slice(pr.index!+pr[0].length)).replace(/\s+/g,' ').trim()}
 const lk=rest.match(LIKE);if(lk){const ms=menusIn(lk[1]!,snap.menus);if(ms.length===1)like={id:ms[0]!.id};else if(ms.length>1)like={alias:'giorno'};rest=rest.slice(0,lk.index).trim()}
 // 06/11: «crea il menu natale alla carta» / «… a prezzo fisso» (senza cifra): com'è fatto, detto subito. Rev. 9 M3: PRIMA di «con …», così
 // «crea il menu di natale con primi e secondi alla carta» dà i sottomenu Primi e Secondi (non «Secondi alla carta»)
 let carta=false,fixedSaid=false;{const ca=rest.match(/\s+(?:alla\s+carta|a\s+la\s+carta)\s*$/i);if(ca&&rest.slice(0,ca.index).trim()){carta=true;rest=rest.slice(0,ca.index).trim()}const fx=rest.match(/\s+(?:a\s+)?prezzo\s+fisso\s*$/i);if(fx&&rest.slice(0,fx.index).trim()){fixedSaid=true;rest=rest.slice(0,fx.index).trim()}}
 const wi=rest.match(WITH);if(wi){sections=sectionWords(wi[1]!);rest=rest.slice(0,wi.index).trim()}
 // «crea menu festa mettilo come menu del giorno»: il verbo appoggiato al «come…» non fa parte del nome
 rest=rest.replace(/\s+(?:mettil[oa]|fall[oa]|impostal[oa]|configural[oa]|fatt[oa]|strutturat[oa]|uguale|identic[oa]|e)$/i,'')
 rest=rest.replace(/^[\s,.:;-]+|[\s,.:;-]+$/g,'').replace(/\s+(?:per|di)\s*$/i,'').trim()
 if(!rest||/\d/.test(rest))return null
 // «nuovo menu cena», «fammi un nuovo menu giorno»: il Menu esiste → non è una creazione (frase lasciata com'era prima: Haiku/altre regole); solo «crea…» risponde «c'è già»
 if(!explicit&&menusIn(rest,snap.menus).length)return null
 const name=createMenuName(rest) // sempre «Menu …»: così valgono le frasi di sempre («nei primi del menu X», «metti il menu X a 60»); `named` resta per il futuro
 void named
 return{kind:'create_menu',name,sections,price:price!==null&&Number.isFinite(price)&&price>0?price:null,like,...(carta?{carta:true}:{}),...(fixedSaid?{fixed:true}:{}),confidence:1,source:'rules'}}
const SHOW=/^(?:pubblica(?:lo|la|mi)?|metti\s+on\s*line|attiva(?:mi|lo)?|rendi\s+visibile|fai\s+vedere|fa\s+vedere|mostra(?:mi|lo)?)\s+(?:ai\s+clienti\s+)?(?:il\s+|lo\s+)?(.+?)(?:\s+(?:ai\s+clienti|on\s*line|sul\s+sito|sul\s+menu\s+digitale))?$/i
const HIDE=/^(?:nascondi(?:lo|mi)?|metti\s+off\s*line|disattiva(?:lo)?|togli\s+dal\s+sito|togli\s+on\s*line|non\s+far\s+vedere|spegni)\s+(?:ai\s+clienti\s+)?(?:il\s+|lo\s+)?(.+?)(?:\s+(?:ai\s+clienti|dal\s+sito|on\s*line|sul\s+sito))?$/i
// 06/11 (test di Manuel): «sposta il menu di natale mettilo in prima posizione», «metti il menu cena per primo», «il menu giorno va in fondo», «menu drinks al terzo posto»
const ORD_WORD:Record<string,number>={prima:1,primo:1,seconda:2,secondo:2,terza:3,terzo:3,quarta:4,quarto:4,quinta:5,quinto:5,sesta:6,sesto:6,settima:7,settimo:7,ottava:8,ottavo:8,nona:9,nono:9,decima:10,decimo:10}
const POS_RE=/(?:\b(?:in|al|alla|nella|come|per)\s+)?(?:(prima|seconda|terza|quarta|quinta|sesta|settima|ottava|nona|decima)\s+(?:posizione|riga|fila)|(primo|secondo|terzo|quarto|quinto|sesto|settimo|ottavo|nono|decimo)\s+posto|\bper\s+(primo|ultimo)\b|\b(?:in\s+cima|all[’' ]?\s*inizio|in\s+alto|in\s+testa)\b|\b(?:in\s+fondo|alla\s+fine|in\s+coda|per\s+ultimo|in\s+ultima\s+posizione|all[’' ]?\s*ultimo\s+posto)\b|\b(?:posizione|posto)\s+(\d)\b)/i
const ORD_VERB=/\b(?:spost\w*|metti\w*|mettil[oa]|porta\w*|portal[oa]|muovi\w*|va|vada|deve\s+(?:andare|stare|essere)|mettere)\b/i
export function readMenuOrder(text:string,snap:Snapshot):Extract<Intent,{kind:'menu_order'}>|null{
 const raw=text.replace(/[«»"“”']/g,'').trim();if(!ORD_VERB.test(raw))return null
 const hasMenuWord=/men[uù](?=\s|$)/i.test(raw) // 07/11 (rev. A9): «sposta drinks in cima» vale se «drinks» è il nome intero di un Menu
 const pm=raw.match(POS_RE);if(!pm)return null
 const position:number|'last'=pm[1]?ORD_WORD[pm[1].toLowerCase()]!:pm[2]?ORD_WORD[pm[2].toLowerCase()]!:pm[3]?(pm[3].toLowerCase()==='primo'?1:'last'):pm[4]?Number(pm[4]):/fondo|fine|coda|ultim/i.test(pm[0])?'last':1
 const rest=raw.replace(POS_RE,' ').replace(new RegExp(ORD_VERB.source,'gi'),' ').replace(/\b(?:il|lo|la|e|poi|anche|ai\s+clienti|nel\s+sito|sul\s+sito|nella\s+lista|dei\s+menu|tra\s+i\s+menu)\b/gi,' ').replace(/\s+/g,' ').trim()
 const f=fullMenu(rest,snap.menus);const ms=f?[f]:(hasMenuWord||rest.split(' ').length<=2)?menusIn(rest,snap.menus):[];if(ms.length!==1)return null
 // 07/11 (rev. A1, bloccante): «metti la carbonara al primo posto nel menu cena» parla di un PIATTO: se oltre al Menu restano parole, non è l'ordine dei Menu
 const left=plain(stripMenus(rest,snap.menus)).replace(/\b(?:menu|il|lo|la|l|i|gli|le|di|del|della|dei|degli|delle|nel|nella|nei|al|ai|alla|per|in|e|ed|ok|allora|grazie|subito|pure|anche|ora|adesso|primo|ultimo|posto|posizione|lista|elenco|ordine|clienti|sito|quello|questo|lo|mettilo|mettila|ci|si|va|vada|deve|andare|stare|essere)\b/g,' ').replace(/\s+/g,' ').trim()
 const mw=new Set(plain(ms[0]!.name).split(' '));if(/\p{L}/u.test(left.split(' ').filter(w=>w&&!mw.has(w)).join(' ')))return null
 return{kind:'menu_order',menu:{id:ms[0]!.id},position,confidence:1,source:'rules'}}
/** «pubblica il menu di Natale» / «nascondi il menu cena» → {kind:'menu_visible'}. «mostra il menu X» vale solo se X è un Menu nascosto (altrimenti è un PDF o un piatto). */
export function readMenuVisible(text:string,snap:Snapshot):Extract<Intent,{kind:'menu_visible'}>|null{
 const raw=text.replace(/[«»"“”']/g,'').trim()
 for(const [re,value] of [[SHOW,true],[HIDE,false]] as const){const m=raw.match(re);if(!m)continue
  const what=m[1]!.trim();if(!/^men[uù](?=\s|$)/i.test(what))continue // rev. 9 M2: «\b» non vale dopo «ù» (senza flag u)
  const f=fullMenu(what,snap.menus);const ms=f?[f]:menusIn(what,snap.menus);if(ms.length!==1)continue
  // 04/11 revisione: «mostra(mi)/fai vedere il menu X» è una richiesta al bot (PDF, come prima); pubblica solo con «ai clienti» esplicito
  const menu=ms[0]!;if(value&&/^(?:mostra|fai?\s+vedere)/i.test(raw)&&!/ai\s+clienti/i.test(raw))continue
  return{kind:'menu_visible',menu:{id:menu.id},value,confidence:1,source:'rules'}}
 return null}
/** 08/11 (Manuel a voce su Panuzza's: «Il sottomenu chiamato Secondi e Panini voglio rinominarlo in Panini»): rinomina di un sottomenu, di un titolo automatico
 * della pagina pubblica o di un Menu. Forme: «rinomina (il sottomenu|la categoria|il menu) X in Y», «cambia il nome del sottomenu (da) X (in|a) Y»,
 * «(il sottomenu) X (voglio) rinominarlo/chiamalo Y», «il sottomenu X adesso si chiama Y». Senza la parola sottomenu/menu/categoria vale solo se X è il nome di
 * un sottomenu, di un titolo della pagina o di un Menu e NON di un piatto (quello è `readRename`). Una domanda non è un comando. Chi è X lo decide il motore. */
const RN_SCOPE='(sotto\\s*men[uù]|sezion[ei]|categori[ae]|grupp[oi]|titolo|men[uù])'
const RN_VERB='(?:rinomin(?:a|ami|are|arlo|arla|alo|ala|iamo)|cambi(?:a|ami|are|iamo)\\s+(?:il\\s+|anche\\s+il\\s+)?nome|cambiagli\\s+(?:il\\s+)?nome|modific(?:a|ami|are)\\s+(?:il\\s+)?nome)'
const RN_LEAD='(?:(?:ok|allora|senti|scusa|ciao|ascolta|poi|e)[\\s,]+)*(?:(?:io\\s+)?(?:voglio|vorrei|devo|dobbiamo|puoi|potresti|riesci\\s+a|mi\\s+serve)\\s+)?'
const RN_REF='(?:(?:che\\s+si\\s+chiama|chiamat[oa]|di\\s+nome)\\s+)?'
export function readStructRename(t:string,snap:Snapshot):Extract<Intent,{kind:'rename_group'}>|null{
 const s0=t.replace(/[«»"“”]/g,' ').replace(/[’']/g,' ').replace(/\s+/g,' ').trim();if(/\?\s*$/.test(s0))return null
 const s=s0.replace(/[.!\s]+$/,'').replace(/\s+(?:grazie|per\s+favore|perfavore)$/i,'').trim()
 const pats:RegExp[]=[
  new RegExp('^'+RN_LEAD+RN_VERB+'\\s+(?:(?:a|al|allo|alla|ai|del|dello|della|dei|di|il|lo|la|l)\\s+)?(?:'+RN_SCOPE+'\\s+)?'+RN_REF+'da\\s+(.+?)\\s+(?:a|in)\\s+(.+)$','i'),
  new RegExp('^'+RN_LEAD+RN_VERB+'\\s+(?:(?:a|al|allo|alla|ai|del|dello|della|dei|di|il|lo|la|l)\\s+)?(?:'+RN_SCOPE+'\\s+)?'+RN_REF+'(.+?)\\s+(?:in|come|con)\\s+(.+)$','i'),
  new RegExp('^'+RN_LEAD+'(?:(?:il|lo|la|l)\\s+)?(?:'+RN_SCOPE+'\\s+)?'+RN_REF+'(.+?)[,\\s]+(?:(?:io\\s+)?(?:lo\\s+|la\\s+)?(?:voglio|vorrei|devi|puoi|potresti|mi\\s+serve)\\s+)?(?:rinominar(?:lo|la)|rinominal[oa]|chiamal[oa]|chiamar(?:lo|la)|cambia(?:r)?gli\\s+(?:il\\s+)?nome|cambia(?:r)?le\\s+(?:il\\s+)?nome)\\s+(?:in\\s+|come\\s+|con\\s+)?(.+)$','i'),
  new RegExp('^'+RN_LEAD+'(?:(?:il|lo|la|l)\\s+)?'+RN_SCOPE+'\\s+'+RN_REF+'(.+?)\\s+(?:(?:ora|adesso|da\\s+oggi|d\\s*ora\\s+in\\s+poi|da\\s+adesso)\\s+si\\s+chiam(?:a|era)|(?:(?:ora|adesso|da\\s+oggi|da\\s+adesso)\\s+)?(?:si\\s+(?:deve|dovra|dovrà)\\s+chiamare|(?:deve|dovra|dovrà)\\s+chiamarsi))\\s+(.+)$','i'),
  // 08/11: «Secondi e panini si deve chiamare Panini» senza la parola sottomenu (vale solo se X è un sottomenu / titolo / Menu e non un piatto)
  new RegExp('^'+RN_LEAD+'()(?:(?:il|lo|la|l|i|gli|le)\\s+)?(.+?)\\s+(?:(?:ora|adesso|da\\s+oggi|da\\s+adesso)\\s+)?(?:si\\s+(?:deve|dovra|dovrà)\\s+chiamare|(?:deve|dovra|dovrà)\\s+chiamarsi)\\s+(.+)$','i')]
 for(const re of pats){const m=s.match(re);if(!m)continue
  const word=(m[1]??'').toLowerCase().replace(/\s+/g,''),scope:'section'|'menu'|'group'|'any'=!word?'any':/^men[uù]$/.test(word)?'menu':/^(?:titolo|grupp[oi])$/.test(word)?'group':'section'
  const ms=menusIn(s,snap.menus),pick:MenuPick=ms.length===1?{id:ms[0]!.id}:null
  const tail=/\s+(?:del|nel|dal|in|sul|per\s+il)\s+men[uù](?:\s+.*)?$/i
  let from=m[2]!.replace(tail,'').replace(/^(?:il|lo|la|l|i|gli|le)\s+/i,'').trim(),to=m[3]!.replace(tail,'').replace(/^(?:il|lo|la|l|i|gli|le)\s+/i,'').replace(/^(?:in|come)\s+/i,'').trim()
  if(!from||!to||plain(from).length<3||!plain(to)||plain(to).split(' ').length>8||plain(from)===plain(to)||vagueName(to))return null
  // il nome nuovo finisce dove comincia un'altra richiesta («…in Nuggets di pollo, poi porchetta a 9»): con virgole, cifre o verbi non è un nome → al segmentatore
  if(/[,;:]|\d/.test(to)||/\b(?:poi|anche|e\s+(?:poi|anche|metti|togli|la|il|lo|le|i|gli)|metti\w*|togli\w*|aggiung\w*|segna\w*|finit\w*|cambi\w*|rinomin\w*|elimin\w*|sposta\w*|nascond\w*|mandami|euro)\b/i.test(to))return null
  if(scope==='any'){const f=plain(from),labels=snap.groupLabels??{}
   const isStruct=snap.sections.some(x=>plain(x.name)===f||(!!x.pub&&(plain(x.pub)===f||plain(labels[x.pub]??'')===f)))||snap.menus.some(x=>plain(x.name)===f||plain(x.name)==='menu '+f)
   if(!isStruct||snap.items.some(r=>sameName(r.name,from)))return null}
  // rev. v251 B3: letta senza «rinomina» / «cambia il nome» («si deve chiamare», «chiamalo») → prima la conferma sì/no
  return{kind:'rename_group',menu:pick,from,to:to.charAt(0).toLocaleUpperCase('it')+to.slice(1),scope,...(!/rinomin|\bnome\b/i.test(s)?{confirm:true as const}:{}),confidence:1,source:'rules'}}
 return null}
/** 07/11 (Ale: «Riesci a cambiare il nome del piatto?»): «rinomina X in Y», «cambia (il) nome (a/di/del piatto) X in Y» = azione `rename` sullo stesso piatto
 * (foto, descrizione, allergeni e posizione restano; il motore risolve X con le stesse regole di «togli X»: omonimi → domanda, refuso → domanda).
 * Il separatore «in/con/come/a» giusto è quello dopo il nome in carta PIÙ LUNGO («rinomina la meringa con cioccolata calda in …»); se nessun pezzo è
 * in carta vince il primo «in». Un prezzo in coda a Y («… in caprese di bufala a 12») è il prezzo nuovo. Menu/sottomenu nel testo → null (→ dashboard).
 * Niente forma «X si chiama Y» (revisione 07/11: «la margherita si chiama come la regina» scriveva). Una domanda («…?») non è un comando. */
export function readRename(t:string,snap:Snapshot):IntentBody|null{
 const s0=t.replace(/[«»"“”']/g,'').replace(/^(?:(?:ok|allora|anzi|scusa|no)\b[\s,]*)+/i,'').trim();if(/\?\s*$/.test(s0))return null
 const ms=menusIn(s0,snap.menus),pick:MenuPick=ms.length===1?{id:ms[0]!.id}:null,s=(ms.length===1?stripMenus(s0,snap.menus):s0).replace(/[.!]+\s*$/,'').trim()
 if(/\b(?:menu|men[uù]|sottomenu|sezion\w*|categori\w*|portat\w*)\b/i.test(s))return null
 const m=s.match(/^(?:rinomin(?:a|ami|are|iamo)|(?:cambi(?:a|ami|are|iamo)|modific(?:a|ami|are)|correggi(?:mi)?)\s+(?:il\s+|l\s+)?nome\s+(?:a|al|allo|alla|all|del|dello|della|dell|dei|degli|delle|di|d))\s+(?:(?:il|lo|la|l|i|gli|le)\s+)?(?:piatto\s+)?(.+)$/i)
 const ws=m?m[1]!.split(/\s+/):[],pairs:{x:string,y:string,sep:string}[]=[]
 for(let i=1;i<ws.length-1;i++)if(/^(?:in|con|come|a)$/i.test(ws[i]!))pairs.push({x:cleanName(ws.slice(0,i).join(' ')),y:cleanName(ws.slice(i+1).join(' ')),sep:ws[i]!.toLowerCase()})
 // «la bruschetta adesso si chiama bruschetta al pomodoro»: solo con l'avverbio di tempo (07/11: «si chiama come la regina», «si chiama così…», «si chiama ancora X?» scrivevano)
 const sp=m?null:spokenRename(s,snap)
 if(sp)pairs.push({x:sp.x,y:sp.y,sep:'in'})
 else if(!m){const c=s.match(/^(?:(?:il|lo|la|l|i|gli|le)\s+)?(.+?)\s+(?:ora|adesso|da\s+oggi|d\s*ora\s+in\s+poi|da\s+adesso)\s+si\s+chiam(?:a|era)\s+(.+)$/i);if(!c||/^(?:come|cosi|così|ancora|sempre|perche|perché|gia|già)\b/i.test(c[2]!))return null;pairs.push({x:cleanName(c[1]!),y:cleanName(c[2]!),sep:'in'})}
 const scope=pick?snap.items.filter(r=>r.menu===ms[0]!.name):snap.items
 const ok=(p:{x:string,y:string})=>!!p.x&&!!p.y,inC=(p:{x:string})=>scope.some(r=>sameName(r.name,p.x)),longest=(xs:typeof pairs)=>[...xs].sort((p,q)=>q.x.length-p.x.length)[0]
 // «in» è il separatore della rinomina: se c'è, X è il pezzo prima di un «in» con un piatto in carta (il più lungo), altrimenti il primo «in»; senza «in», il più lungo in carta
 const ins=pairs.filter(p=>p.sep==='in'&&ok(p)),best=longest(ins.filter(inC))??ins[0]??longest(pairs.filter(p=>ok(p)&&inC(p)))??pairs.find(ok);if(!best)return null
 const pm=best.y.match(/^(.+?)\s+(?:a\s+)?(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:€|euro)?$/i),newName=cleanName(pm?pm[1]!:best.y),price=pm?Number(pm[2]!.replace(',','.')):undefined
 if(!newName||badName(newName)||plain(best.x).length<3||plain(best.x)===plain(newName)&&price===undefined)return null
 return{kind:'rename',menu:pick,name:best.x,newName,...(price!==undefined&&price>0?{price}:{}),...(sp?.confirm?{confirm:true}:{})}}
/** 08/11 (Manuel a voce su Panuzza's: «Il triplo adesso si deve chiamare Smash Monster», «Lo Smash Burger triplo devi rinominarlo Smash Monster»):
 * forme parlate della rinomina di un piatto. Sono comandi: «si deve chiamare», «deve chiamarsi» (rev. v251: «si chiamerà» NO, è un futuro), «devi/voglio rinominarlo (in) Y»,
 * «X rinominalo/chiamalo Y», «voglio che X si chiami Y». «X si chiama Y» senza «deve»/avverbio resta NON un comando (07/11). X deve essere un piatto in carta
 * (nome, oppure tutte le sue parole dentro il nome di un piatto: «il triplo» → Smash burger triplo); chi è davvero lo decide il motore (omonimi, refusi). */
const RN_SPOKEN:RegExp[]=[
 /^(?:(?:il|lo|la|l|i|gli|le)\s+)?(.+?)\s+(?:(?:ora|adesso|da\s+oggi|d\s*ora\s+in\s+poi|da\s+adesso|poi)\s+)?(?:si\s+(?:deve|dovra|dovrà)\s+chiamare|(?:deve|dovra|dovrà)\s+chiamarsi)\s+(.+)$/i,
 /^(?:(?:il|lo|la|l|i|gli|le)\s+)?(.+?)[,\s]+(?:(?:io\s+)?(?:lo|la|li|le)\s+)?(?:devi|puoi|potresti|voglio|vorrei|dobbiamo)\s+(?:rinominarl[oaie]|chiamarl[oaie])\s+(?:in\s+|come\s+)?(.+)$/i,
 /^(?:(?:il|lo|la|l|i|gli|le)\s+)?(.+?)[,\s]+(?:rinominal[oaie]|rinominamel[oaie]|chiamal[oaie])\s+(?:in\s+|come\s+)?(.+)$/i,
 /^(?:io\s+)?(?:voglio|vorrei)\s+che\s+(?:(?:il|lo|la|l|i|gli|le)\s+)?(.+?)\s+si\s+chiami\s+(.+)$/i]
/** rev. v251 B2: «chiamalo/chiamarla» vuol dire anche TELEFONARE; un «nome nuovo» fatto solo di parole di tempo o vaghe non è un nome */
const VAGUE_W=new Set('domani dopo stasera stamattina mattina domattina pomeriggio sera notte presto tardi piu più poi oggi adesso ora subito appena prima quando come vuoi vuole volete ti pare pare tu lei lui voi pure anche magari forse un attimo momento po per favore lunedi martedi mercoledi giovedi venerdi sabato domenica settimana prossima prossimo pranzo cena'.split(' '))
export const vagueName=(y:string)=>{const ws=plain(y).split(' ').filter(Boolean);return !ws.length||ws.every(w=>VAGUE_W.has(w))||/^(?:al|allo|alla|alle|agli|ai|all|dal|dallo|dalla|dai|dagli|dalle|che|per|a|da|con|di|del|della)$/.test(ws[0]!)} // rev. v251: «chiamala al fornitore» non è un nome
function spokenRename(s:string,snap:Snapshot):{x:string,y:string,confirm:boolean}|null{
 for(const re of RN_SPOKEN){const m=s.match(re);if(!m)continue
  const x=cleanName(m[1]!),y=cleanName(m[2]!);if(!x||!y||plain(x).length<3||vagueName(y))continue
  const ws=plain(x).split(' ').filter(w=>w.length>=3&&!/^(?:del|della|dei|delle|con|alla|allo)$/.test(w))
  if(snap.items.some(r=>sameName(r.name,x)||(ws.length>0&&ws.every(w=>plain(r.name).split(' ').includes(w)))))return{x,y,confirm:!/rinomin/i.test(s)}} // con «chiama*» (anche telefonare) sempre sì/no
 return null}
const MV_PREP='(?:nei|negli|nelle|nel|nella|nello|in|tra\s+i|tra\s+gli|tra\s+le|fra\s+i|fra\s+gli|fra\s+le|sotto|dentro|insieme\s+(?:ai|agli|alle))'
/** sottomenu detto («smash burger», «gli smash», «i panini»): il nome del sottomenu in carta, se ce n'è uno solo che combacia */
function sectionSaid(w0:string,snap:Snapshot):string|null{
 const w=plain(w0).replace(/^(?:i|gli|le|il|lo|la|l)\s+/,'').replace(/\s+(?:del|della|dei|nel)\s+men[uù].*$/,'').trim();if(!w)return null
 const names=[...new Set(snap.sections.map(x=>x.name))]
 const hit=names.filter(n=>plain(n)===w);if(hit.length)return hit[0]!
 const h2=names.filter(n=>secMatch(n,w)||sameSection(n,w)||(w.split(' ').length===1&&plain(n).split(' ')[0]===w));return h2.length===1?h2[0]!:null}
/** 08/11 (Manuel a voce su Panuzza's: «Panino vegetariano mettilo in smash burger», poi «Sì, ma ti ho chiesto di metterlo negli smash burger e non nei panini»):
 * spostare un piatto GIÀ in carta in un altro sottomenu. «sposta X nei Y», «X mettilo/spostalo nei Y», senza nome «mettilo/spostalo nei Y», «ti ho chiesto di
 * metterlo negli Y» (= il piatto appena creato). «metti X nei Y» resta un elenco (piatto nuovo). Y deve essere un sottomenu del locale. */
export function readMoveDish(t:string,snap:Snapshot):Extract<Intent,{kind:'move_dish'|'move_recent'}>|null{
 const s0=t.replace(/[«»"“”]/g,' ').replace(/[’']/g,' ').replace(/\s+/g,' ').trim();if(/\?\s*$/.test(s0))return null
 const s=s0.replace(/[.!\s]+$/,'').replace(/^(?:(?:s[iì]|no|ma|ok|allora|scusa|anzi|guarda|senti|e)[\s,]+)+/i,'').replace(/\s*,?\s+(?:e\s+)?non\s+(?:nei|negli|nelle|nel|nella|in|tra|fra)\s+.*$/i,'').trim()
 const ms=menusIn(s,snap.menus),pick:MenuPick=ms.length===1?{id:ms[0]!.id}:null
 const ART='(?:(?:il|lo|la|l|i|gli|le)\\s+)?'
 const named=[new RegExp('^(?:sposta(?:mi|re)?|spostiamo)\\s+'+ART+'(.+?)\\s+'+MV_PREP+'\\s+(.+)$','i'),new RegExp('^'+ART+'(.+?)[,\\s]+(?:(?:lo|la|li|le)\\s+)?(?:mettil[oaie]|mettimel[oaie]|spostal[oaie]|spostamel[oaie]|(?:devi|puoi|voglio|vorrei)\\s+(?:metterl[oaie]|spostarl[oaie])|va|vanno|deve\\s+andare|devono\\s+andare)\\s+'+MV_PREP+'\\s+(.+)$','i')]
 for(const re of named){const m=s.match(re);if(!m)continue;const name=cleanName(m[1]!),sec=sectionSaid(m[2]!,snap);if(!sec||!name||badName(name))continue
  // il nome deve essere un piatto in carta (o tutte le sue parole dentro un nome); mai un sottomenu
  const known=(n:string)=>{const ws=plain(n).split(' ').filter(w=>w.length>=3);return snap.items.some(r=>sameName(r.name,n)||(ws.length>0&&ws.every(w=>plain(r.name).split(' ').includes(w))))}
  if(!known(name)&&!known(name.replace(/^(?:panin[oi]|pizz[ae]|pins[ae]|burger|hamburger|piatto)\s+/i,'')))continue // «panino vegetariano» = Vegetariano nei Panini
  // rev. v251 A6: col Menu detto il piatto deve essere in QUEL Menu (altrimenti è un piatto nuovo: decide l'elenco, come prima)
  if(ms.length===1){const its=snap.items.filter(r=>r.menu===ms[0]!.name),ws=plain(name).split(' ').filter(w=>w.length>=3);if(!its.some(r=>sameName(r.name,name)||(ws.length>0&&ws.every(w=>plain(r.name).split(' ').includes(w)))))return null}
  return{kind:'move_dish',menu:pick,name,section:sec,confidence:1,source:'rules'}}
 const bare=s.match(new RegExp('^(?:(?:io\\s+)?ti\\s+ho\\s+(?:chiesto|detto)\\s+di\\s+|(?:io\\s+)?(?:volevo|dovevi|devi|lo\\s+volevo|la\\s+volevo)\\s+)?(?:mettil[oaie]|spostal[oaie]|metterl[oaie]|spostarl[oaie])\\s+'+MV_PREP+'\\s+(.+)$','i'))
 if(bare){const sec=sectionSaid(bare[1]!,snap);if(sec)return{kind:'move_recent',section:sec,...(pick?{menu:pick}:{}),...(/\b(?:mettil[oa]|spostal[oa]|metterl[oa]|spostarl[oa])\b/i.test(s)?{one:true as const}:{}),confidence:1,source:'rules'} as any} // rev. v251 A5: senza nome = i piatti appena scritti (con conferma), come prima
 return null}
const SHIFT_AMT='(\\d{1,3}(?:[.,]\\d{1,2})?|un|uno|una|mezzo|due|tre|quattro|cinque|dieci|venti|trenta|cinquanta)\\s*(euro|eur|€|centesimi|cent)?'
/** 08/11 (Manuel a voce: «Abbassa tutti i panini di un euro»): prezzi di un sottomenu più alti/bassi di un importo. Solo con «di N» (mai «a N» = prezzo nuovo)
 * e solo se il bersaglio è un sottomenu del locale; senza importo chiaro → l'intento con delta 0 (il motore spiega come si fa). */
export function readPriceShift(t:string,snap:Snapshot):Extract<Intent,{kind:'price_shift'}>|null{
 const p=plain(t).replace(/\s*\?+\s*$/,'').replace(/^(?:(?:ok|allora|poi|e|senti|scusa)\s+)+/,'')
 const m=p.match(new RegExp('^(abbass\\w*|diminu\\w*|cala|calami|scont\\w*|riduc\\w*|ridu\\w*|aument\\w*|alz\\w*)\\s+(?:(?:il\\s+prezzo|i\\s+prezzi)\\s+(?:di|del|dei|degli|delle|della)\\s+)?(?:di\\s+'+SHIFT_AMT+'\\s+)?(?:(?:a\\s+)?tutt[ieoa]\\s+)?(.+?)(?:\\s+di\\s+'+SHIFT_AMT+')?(?:\\s+(?:a\\s+testa|ciascuno|l\\s+uno|in\\s+piu|in\\s+meno))?$'))
 if(!m)return null
 const down=/^(?:abbass|diminu|cal|scont|ridu)/.test(m[1]!),amt=m[2]??m[5],unit=m[3]??m[6]
 const ms=menusIn(t,snap.menus),pick:MenuPick=ms.length===1?{id:ms[0]!.id}:null
 const target=plain(stripMenus(m[4]!,snap.menus)).replace(/^(?:(?:i|gli|le|il|lo|la|l|prezzi|prezzo|dei|degli|delle|del|di)\s+)+/,'').trim()
 // un sottomenu che non c'è ma è una portata («i dolci») o un piatto («la margherita») → il motore lo spiega; «il volume», «di un euro» → non è un prezzo
 const isDish=!!target&&snap.items.some(r=>sameName(r.name,target)||plain(r.name).split(' ').includes(target))
 const sec=sectionSaid(target,snap)??(amt&&target&&!/\d|\beuro\b/.test(target)&&(COURSES.includes(target)||isDish)?cap(target):null);if(!sec)return null
 if(!amt)return{kind:'price_shift',menu:pick,section:sec,delta:0,confidence:1,source:'rules'}
 let v=/^\d/.test(amt)?Number(amt.replace(',','.')):amt==='mezzo'?0.5:/^(?:un|uno|una)$/.test(amt)?1:(wordNumber(amt)??0)
 if(unit&&/^cent/.test(unit))v=v/100
 return{kind:'price_shift',menu:pick,section:sec,delta:down?-v:v,confidence:1,source:'rules'}}
/** `voice`=false (messaggio scritto): «12 e 14» resta com'è (due prezzi o due piatti, decide il resto del lettore/Haiku come prima); solo nei vocali diventa 12,14. */
export function voiceFix(s:string,voice=true):string{
 s=s.replace(/\ba\s+nulla\b/gi,'annulla').replace(/\bmettimel[oa]\b/gi,'metti il')
 // 07/11 (Luisa a voce, 17:40: «Suota menù cena.» → il bot chiedeva «svuotare o eliminare?»): «suota/svota/sfuota» = svuota
 s=s.replace(/\b(?:suot|svot|sfuot|zuot)(a|ami|are|ate|iamo|alo|ala|ali|ale)\b/gi,'svuot$1')
 // 07/11 (rev. B): «menucena», «menugiorno», «menucini» (Whisper per «menù cena») scritti attaccati
 s=s.replace(/\bmen[uù](giorno|cena|pranzo|sera|serale|drinks|carta|fisso|pizze|bevande)\b/gi,'menu $1').replace(/\bmenucin[iae]\b/gi,'menu cena')
 if(/\d/.test(s))s=s.replace(/\bin\s+un\s+giorno\b/gi,'menu giorno')
 // 04/11 (prova avversaria): Whisper scrive anche i prezzi in lettere («metti il menù giorno a sedici e novanta», «a diciotto euro»): solo nei
 // vocali e solo dopo «a / costa / prezzo» (non «da»: «la torta da due»; revisione 04/11) diventano cifre; mai nello scritto, mai dentro i nomi dei piatti
 if(voice)s=s.replace(/\b(a|costa|costano|prezzo)\s+([a-z]+)\s+euro\s+e\s+([a-z]+)(?=\s*[,.!?]?\s*$|\s*,)/gi,(m,pre:string,x:string,y:string)=>{const a=wordNumber(x.toLowerCase()),c=wordNumber(y.toLowerCase());return a&&a<1000&&c&&c>=10&&c<100?pre+' '+a+','+c+' euro':m}) // 07/11 (rev. B-N2): «dodici euro e cinquanta»
 if(voice)s=s.replace(/\b(a|costa|costano|prezzo)\s+([a-z]+)(?:\s+e\s+([a-z]+))?(?=\s+euro\b|\s*[,.!?]?\s*$|\s*,)/gi,(m,pre:string,x:string,y:string|undefined)=>{
  const a=wordNumber(x.toLowerCase());if(!a||a>=1000)return m
  if(y===undefined)return pre+' '+a
  const c=wordNumber(y.toLowerCase());return c&&c>=10&&c<100?pre+' '+a+','+c:m})
 // revisione 3 04/11: a voce la correzione «no, quattordici» / «anzi quattordici e cinquanta» / «scusa, quindici euro» (tutto il messaggio)
 if(voice)s=s.replace(/^(\s*(?:no|anzi|scusa|scusami)\b[\s,]*(?:(?:no|anzi|volevo dire|intendevo|era|a)[\s,]+)*)([a-z]+)(?:\s+e\s+([a-z]+))?(\s*(?:euro)?\s*[.!]?\s*)$/i,(m,pre:string,x:string,y:string|undefined,post:string)=>{
  const a=wordNumber(x.toLowerCase());if(!a||a>=1000)return m
  if(y===undefined)return pre+a+post
  const c=wordNumber(y.toLowerCase());return c&&c>=10&&c<100?pre+a+','+c+post:m})
 if(voice)s=s.replace(/\b(\d{1,3})\s+e\s+(\d{2})\b(?!\s*(?:piatt|port|prim|second|contorn|dolc|antipast|pizz))/gi,'$1,$2')
 return s}
// 04/11 (prova avversaria): «aggiungi anche la tagliata» con una proposta aperta = aggiunta alla proposta (il motore la unisce), non un elenco nuovo
// solo all'INIZIO del messaggio (dopo «sì/ok/e/allora»): «anche» dentro un elenco («amatriciana e anche lasagne») non è un'aggiunta (revisione 04/11)
const ADD_TOO=/^(?:(?:si|ok|e|allora|poi)\s+)*(?:aggiung\w*|(?:metti|mettici|mettimi|inserisci)\s+(?:anche|pure)|anche|pure)\b/
/** Segno `add` sull'elenco (senza «sostituisci») detto con una proposta aperta e che comincia con «aggiungi / anche / pure…». Vale per le
 * regole e per la scheda di Haiku (revisione 3 04/11: «anche la tagliata» letto da Haiku arrivava senza segno e sostituiva la proposta). */
export function withProposalAdd(r:Intent,text:string,state:State):Intent{
 return r.kind==='list'&&!r.replace&&!r.add&&state.kind==='propose'&&ADD_TOO.test(plain(String(text??'')))?{...r,add:true}:r}
// revisione 3 04/11: con una proposta aperta «anche la tagliata», «e pure la tagliata e il polpo» = «aggiungi anche …» (stesso esito)
const TOO_ONLY=/^(?:(?:si|sì|ok|e|allora|poi)[\s,]+)*(?:anche|pure)\s+(\S.*)$/i
export function readRules(text:string,snap:Snapshot,state:State):Intent|null{
 let r=readRules0(text,snap,state)
 if(!r&&state.kind==='propose'){const m=String(text??'').trim().match(TOO_ONLY);if(m){const r2=readRules0('aggiungi anche '+m[1]!,snap,state);if(r2&&r2.kind==='list'&&!r2.replace)r=r2}}
 // 07/11 (rev. B-A2): con la proposta aperta un nome di cibo nudo (1–4 parole, niente verbi né cifre) si aggiunge alla proposta («Catalogna lessa»)
 if(!r&&state.kind==='propose'&&!(state as any).doubts?.length){const raw=String(text??'').replace(/[«»"“”]/g,'').trim(),pw=plain(raw),ws=pw.split(' ').filter(Boolean)
  if(ws.length>=1&&ws.length<=4&&!/\d/.test(pw)&&!/[,;:?!]/.test(raw)&&!NOT_DISH.test(pw)&&!COURSES.includes(pw)&&foodOk(raw,snap.items.map(i=>i.name))&&!INSERT_V.test(pw)&&!new RegExp(OUT_V,'i').test(pw)){const r2=readRules0('aggiungi anche '+raw,snap,state);if(r2&&r2.kind==='list'&&!r2.replace)r=r2}}
 return r?withProposalAdd(r,text,state):r}
function readRules0(text:string,snap:Snapshot,state:State):Intent|null{
 const raw=voiceFix(String(text??'').replace(/[🎤]/gu,' ').replace(/\s+$/,'').trim(),!!snap.voice).replace(/\bpure\s+di\b/gi,'purè di');if(!plain(raw))return null // 07/11 (rev. B-PU): «pure di patate» senza accento = purè, non il riempitivo «pure»
 const t=politeStrip(fixMealWords(shorthand(raw))).trim()||raw,p=plain(t),p0=plain(raw)
 // 1) risposta allo stato in sospeso (prima di tutto)
 {const a=stateAnswer(t,p,snap,state);if(a)return a}
 // 1a) 04/11 (prova avversaria): «no, 14» / «anzi 14» / «scusa volevo dire 14» subito dopo aver scritto UN prezzo (piatto o opzione, 10 minuti)
 // = correggi quel prezzo; un'opzione con cifra plausibile si scrive subito (con «annulla»), altrimenti si conferma
 if((state.kind==='idle'||state.kind==='names_ctx')&&snap.lastPrice){const v=correctionPrice(t);if(v!==null){const lp=snap.lastPrice
  if(lp.formula)return rule({kind:'formula_price',menu:{id:lp.menuId},formula:lp.formula,price:v,...(v>=4&&v<=200?{confirmed:true}:{})} as Intent)
  if(lp.dish)return rule({kind:'price',name:lp.dish,price:v,menu:{id:lp.menuId}})}}
 // 1b) senza niente in sospeso: saluti, grazie, «ok/perfetto/va bene», «Tutti», «Me», domande sul bot → other (risposta fissa, mai Haiku)
 if((state.kind==='idle'||state.kind==='names_ctx')&&(CHIT.test(p0)||CHIT.test(p)||WAIT.test(p0)||WAIT.test(p)))return rule({kind:'other',text:raw})
 // saluti e grazie puri non rispondono a niente: other anche con una proposta/domanda aperta (il motore la ripete)
 if(/^(?:(?:ciao|salve|buongiorno|buon giorno|buonasera|buona sera|buonanotte|grazie)(?:\s+(?:mille|tante|ancora|ciao|grazie|a te))*)$/.test(p0))return rule({kind:'other',text:raw})
 // 2) risposte brevi: sì / no / numero / insieme / separati
 {const a=shortAnswer(p0)??shortAnswer(p);if(a)return rule(a)}
 // 2b) una sola parola di portata («Contorni», «i secondi») senza domanda aperta: niente da leggere, mai Haiku (§7.27)
 if(/^(?:(?:i|gli|le|nei|negli|nelle)\s+)?[a-z]+$/.test(p)){const w=p.split(' ').pop()!;if(COURSES.includes(w)||snap.sections.some(x=>plain(x.name)===w))return rule({kind:'other',text:raw})}
 // 3) annulla
 if(UNDO.test(p)||UNDO.test(p0))return rule({kind:'undo'})
 // 3-bis) 04/11: «crea il menu di Natale con antipasti, primi, secondi e dolci a 45 euro», «nuovo menu … come il menu giorno»; «pubblica / nascondi il menu X»
 {const c=readCreateMenu(t,snap);if(c)return rule(c)}
 {const o=readMenuOrder(t,snap);if(o)return rule(o)}
 {const v=readMenuVisible(t,snap);if(v)return rule(v)}
 // 3a) §7.34: «come ieri» (non si torna al menu di ieri) e rinomina di Menu/sottomenu (si fa dalla dashboard) → other, mai un piatto
 // 07/11 (Ale: «Riesci a cambiare il nome del piatto?»): «rinomina X in Y», «cambia il nome di X in Y», «X si chiama Y» con X in carta = togli X e metti Y allo stesso prezzo
 {const sr=readStructRename(t,snap);if(sr)return rule(sr)} // 08/11: sottomenu / titolo della pagina / Menu, prima della rinomina di un piatto
 {const rn=readRename(t,snap);if(rn)return rule(rn)}
 {const mv=readMoveDish(t,snap);if(mv)return rule(mv)} // 08/11: «X mettilo negli Y», «sposta X nei Y», «ti ho chiesto di metterlo negli Y»
 {const sh=readPriceShift(t,snap);if(sh)return rule(sh)} // 08/11: «abbassa tutti i panini di un euro»
 // 07/11 (Luisa a voce «Modifica contorni menù cena»): «modifica/cambia/aggiorna [i] <sottomenu> [del] menu X» senza piatti né cifre → other (il motore aspetta i piatti di quel sottomenu), mai il modello
 {const ms=menusIn(t,snap.menus);if(ms.length===1&&/^(?:(?:ok|allora|senti)\s+)?(?:modific\w*|cambi\w*|aggiorn\w*|sistem\w*|rifa\w*|rifacciamo|prepar\w*)\b/.test(p)&&!hasDigits(p)&&p.split(' ').length<=8){
  const rest=plain(stripMenus(t,snap.menus)).split(' ').filter(w=>w&&!/^(?:modific\w*|cambi\w*|aggiorn\w*|sistem\w*|rifa\w*|rifacciamo|prepar\w*|il|lo|la|i|gli|le|del|della|dei|di|al|nel|ok|allora|senti|mi|ci|oggi|stasera|per|favore|un|po|attimo)$/.test(w))
  if(rest.length&&rest.every(w=>COURSES.includes(w)||snap.sections.some(x=>x.menu===ms[0]!.name&&secMatch(x.name,w))))return rule({kind:'other',text:raw})}}
 if(/^(?:(?:ok|allora|no|anzi|scusa)\s+)*(?:(?:ri)?mett\w*\s+(?:tutto\s+)?|fai\s+|torna\s+|lascia\s+)?(?:come|com\s*era)\s+(?:ieri|l altro ieri|la settimana scorsa|l altra volta|sabato|domenica|lunedi|martedi|mercoledi|giovedi|venerdi)(?:\s+.{0,20})?$/.test(p)||RENAME.test(p))return rule({kind:'other',text:raw})
 // 3b) parole in testa da scartare («anzi togli la tagliata», «scusa, nei primi metti …»): si rilegge il resto con le stesse regole
 {const t2=t.replace(/^(?:(?:anzi|no|aspetta|scusa|ok|okay|allora|ah|eh|oh)\b[\s,!.;:-]*)+/i,'').trim()
  if(t2&&t2!==t&&plain(t2))return readRules(t2,snap,state)}
 // 3c) §7.31 ripensamento sulla portata o sul Menu dei piatti appena scritti
 {const mv=readMoveRecent(t,snap);if(mv)return rule(mv)}
 // 4) correzione della divisione («X e Y sono due piatti», «pasta e fagioli è un piatto solo»)
 {const c=parseCorrection(t);if(c){const ph=plain(c.phrase)
   if(COURSES.includes(ph)||/^(?:piatt[oi]|contorn[oi]|prim[oi]|second[oi])$/.test(ph))return rule({kind:c.kind==='join'?'join':'split'})
   return rule({kind:'correction',phrase:c.phrase,how:c.kind,...(c.n&&c.n>1?{n:c.n}:{})})}}
 // 5-) 06/11 (rev. 7 M9): «il pdf delle bevande», «mandami il menu del bere», «il menu delle bevande» = PDF del Menu delle bevande (Drinks)
 {const m=p.match(/^(?:(?:mandami|mandamelo|manda|mi mandi|inviami|invia|stampami|stampa|fammi vedere|dammi|vorrei|voglio)\s+)?(?:(?:il|lo|la)\s+)?(pdf|menu|carta|lista)(?:\s+(?:pdf|menu))?\s+(?:delle|dei|del|da|di)\s+(?:bevande|bere|bibite|drinks?)$/)
  if(m&&(m[1]!=='carta'&&m[1]!=='lista'||/^(?:mand|invi|stamp|fammi|dammi)/.test(p))){const ds=snap.menus.filter(x=>/\b(?:drinks?|bevande|bibite|bar|beverage)\b/.test(plain(x.name)));if(ds.length===1)return rule({kind:'pdf',menu:{id:ds[0]!.id}})}}
 // 5) PDF: «mandami (il) menu X», «pdf», «da stampare», «anteprima», «la carta», «la lista del menu X»
 {const menus=snap.menus,alias=(x:string)=>menusIn(x,menus).map(m=>m.id)
  const pi=pdfIntent(raw,menus,snap.items.map(r=>r.name),{alias})??(t!==raw?pdfIntent(t,menus,snap.items.map(r=>r.name),{alias}):null)
  if(pi){if('ask' in pi)return rule({kind:'pdf',menu:null})
   let ids=[...new Set(pi.menuIds)]
   {const f=fullMenu(raw,menus);if(f&&ids.length&&ids.every(id=>{const k=mkey(menus.find(m=>m.id===id)?.name??'');return id===f.id||(' '+k+' ').includes(' '+mkey(f.name)+' ')}))ids=[f.id]}
   if(ids.length===1)return rule({kind:'pdf',menu:{id:ids[0]!}})
   if(ids.length>1&&ids.length===menus.length)return rule({kind:'pdf',menu:'all'})
   return rule({kind:'pdf',menu:ids.length?{ids}:null})}}
 const pick=pickMenu(t,snap.menus)
 // 5a) §7.32 domande di lettura e §7.33 prezzo delle opzioni del Menu fisso
 {const q=readAskInfo(t,snap);if(q)return rule(q)}
 {const f=readFormulaPrice(t,snap)??readFormulaAsk(t,snap);if(f)return rule(f)}
 // 5b) «MENU», «stampa», «vorrei il menu», «mi serve il menu (cena)»: PDF (Menu detto o null)
 {const rest=plain(stripMenus(t,snap.menus)).split(' ').filter(w=>w&&!FILLER.has(w)&&!/^(?:vorrei|voglio|mi|serve|servirebbe|posso|potrei|avere|un|stampa\w*|per|favore)$/.test(w))
  if(/^(?:il\s+)?menu$/.test(p)||/^(?:stampa|stampalo|stampami|stampamelo|stampare)$/.test(p)||(/^(?:vorrei|voglio|mi serve|mi servirebbe|posso avere|potrei avere)\s+(?:il\s+|un\s+)?menu\b/.test(p)&&!rest.length))
   return rule({kind:'pdf',menu:pick&&'id' in pick?pick:null})}
 // 5c) «cambiamo il menu cena di stasera», «modifichiamo il menu pranzo» senza piatti: guida fissa del motore
 if(/^(?:cambiamo|modifichiamo|aggiorniamo|sistemiamo|rifacciamo|facciamo|cambia|modifica|aggiorna|sistema|rifai)\s+(?:il\s+|un\s+)?men[uù]\b/i.test(t)&&!plain(stripMenus(t.replace(/^\S+\s+/,''),snap.menus)).split(' ').some(w=>w&&!FILLER.has(w)&&!/^(?:di|stasera|oggi|domani|adesso|ora|un|po)$/.test(w)))return rule({kind:'other',text:raw})
 // 6) SPEC §7.19: solo il nome del Menu («Menù cena», «MENU GIORNO», «menu da 12») → PDF di quel Menu; con una proposta aperta su
 //    quel Menu → other (il motore ripete la proposta)
 if(menusIn(t,snap.menus).length&&!plain(stripMenus(t,snap.menus)).split(' ').some(w=>w&&!FILLER.has(w))){
  if(state.kind==='propose'&&pick&&'id' in pick&&pick.id===state.menuId)return rule({kind:'other',text:raw})
  return rule({kind:'pdf',menu:pick})}
 // 7) svuota: sottomenu («elimina i primi», «svuota i contorni del menu pranzo»), anche con l'elenco nuovo dopo; Menu intero
 const tc=stripMenuPrice(t,snap.menus)||t
 // 7a) «togli tutto tranne X, Y», «svuota il menu tranne la carbonara», «togli tutti i primi tranne la carbonara» → clear con keep
 {const m=tc.match(/^(.*?)\s*,?\s+(?:tranne|eccetto|salvo|a parte|meno che)\s+(.+)$/i)
  if(m&&!/\?/.test(t)&&!NEG.test(plain(tc))){const before=m[1]!,keep=splitKnown(m[2]!,itemsFor(pick,snap).length?itemsFor(pick,snap):snap.items)
   if(!keep.length||keep.some(badName)||INSERT_V.test(plain(m[2]!)))return null
   const sc=sectionClearParse(before,{menus:snap.menus,sections:snap.sections})
   if(sc&&!sc.insert.trim()){const secs=sectionsFor(pick,snap),names:string[]=[];for(const w of sc.words){const x=secs.find(y=>secMatch(y.name,w))?.name??cap(w);if(!names.includes(x))names.push(x)};return rule({kind:'clear',menu:pick,sections:names,keep})}
   const pb=plain(stripMenus(before,snap.menus))
   if(clearIntent(before,[...new Set(snap.sections.map(x=>x.name))])||/^(?:togli|leva|svuota|elimina|cancella|rimuovi)(?:\s+(?:tutto|tutti i piatti|il menu|tutto il menu))?$/.test(pb))return rule({kind:'clear',menu:pick,sections:'all',keep})
   return null}}
 // 7a') «svuota il menu cena e nei primi inserisci A», «togli tutti i piatti del pranzo, poi nei primi metti A e nei secondi B» (SPEC §7.5):
 //      sostituzione di TUTTO il Menu: sottomenu detti con i loro piatti, gli altri vuoti
 {const m=tc.match(/^(.*?)(?:\s*,\s*|\s+)(?:e\s+)?(?:poi\s+)?((?:nei|negli|nelle|nel|nella|in)\s+\S+\s+(?:inserisci|aggiungi|metti|mettici)\b.*)$/i)
  if(m&&clearIntent(m[1]!,[...new Set(snap.sections.map(x=>x.name))])&&!INSERT_V.test(plain(m[1]!))){const l=readList(m[2]!,snap,pick,{loose:false})
   if(l&&l.lists.every(x=>x.section)){const lists=[...l.lists];for(const y of sectionsFor(pick,snap))if(!lists.some(x=>plain(x.section)===plain(y.name)))lists.push({section:y.name,names:[]})
    return rule({kind:'list',menu:pick,lists,replace:true,...(l.guessed?{guessed:true}:{})})}
   return null}}
 // 7b) «togli tutto e metti solo A, B» (SPEC §7.5): sostituzione di tutto il Menu; sottomenu dalla portata se non detti, gli altri vuoti
 {const s0=stripMenus(tc,snap.menus),m=s0.match(/^(?:togli|leva|svuota|elimina|cancella)\s+tutto(?:\s+(?:il\s+)?menu)?\s*(?:,\s*|\s+e\s+(?:poi\s+)?|\s+)(?:metti|mettici|inserisci|aggiungi)\s+(?:solo\s+|soltanto\s+)?(.+)$/i)
  if(m){const l=readList('inserisci '+m[1]!,snap,pick,{loose:true});if(!l)return null
   const secs=sectionsFor(pick,snap),lists:ListPart[]=[]
   const add=(section:string,x:ListPart,names:string[])=>{const ex=lists.find(y=>y.section===section);if(ex)ex.names.push(...names);else lists.push({...x,section,names:[...names]})}
   for(const x of l.lists){if(x.section){add(x.section,x,x.names);continue}
    if(x.doubts?.length)return null
    for(const n of x.names){const c=dishCourse(n),sec=c?secs.find(y=>secMatch(y.name,plain(c))):undefined;add(sec?.name??c??'',{section:'',names:[]},[n])}}
   for(const y of secs)if(!lists.some(x=>plain(x.section)===plain(y.name)))lists.push({section:y.name,names:[]})
   return rule({kind:'list',menu:pick,lists,replace:true,...(l.guessed?{guessed:true}:{})})}}
 {const sc=sectionClearParse(tc,{menus:snap.menus,sections:snap.sections})
  if(sc){const secs=sectionsFor(pick,snap),names:string[]=[]
   for(const w of sc.words){const s=secs.find(x=>secMatch(x.name,w));const n=s?.name??cap(w);if(!names.includes(n))names.push(n)}
   if(!sc.insert.trim())return rule({kind:'clear',menu:pick,sections:names})
   const l=readList(sc.insert,snap,pick,{loose:true});if(!l)return null
   const lists:ListPart[]=[]
   for(const x of l.lists){const section=x.section||(names.length===1?names[0]!:'');if(!section)return null;const ex=lists.find(y=>y.section===section);if(ex){const off=ex.names.length;ex.names.push(...x.names);if(x.doubts)ex.doubts=[...(ex.doubts??[]),...x.doubts.map(d=>typeof d.at==='number'?{...d,at:d.at+off}:d)]}else lists.push({...x,section})}
   for(const n of names)if(!lists.some(x=>plain(x.section)===plain(n)))lists.push({section:n,names:[]})
   return rule({kind:'list',menu:pick,lists,replace:true,...(l.guessed?{guessed:true}:{})})}}
 // 06/11 (rev. 6 A5): «togli il menù primo + secondo» / «togli il menu completo» quando è il nome di un PIATTO in carta = togli quel piatto
 {const m=tc.match(new RegExp('(?:^|\\s)'+OUT_V+'\\s+(?:(?:il|lo|la|l)\\s+)?(men[uù]\\s.+)$','i'))
  if(m&&!/\?/.test(t)){const n=cleanName(m[1]!),its=itemsFor(pick,snap).length?itemsFor(pick,snap):snap.items;if(its.some(r=>!r.hidden&&(sameName(r.name,n)||plain(r.name)===plain(n))))return rule({kind:'remove',menu:pick,names:[n]})}}
 if(deleteMenuIntent(tc)){ // il Menu intero (il motore chiede sempre conferma)
  // 04/11 (prova avversaria): «elimina il menu di natale» senza un Menu di Natale chiedeva «Giorno o Cena?» → «cena» → «elimina» cancellava il
  // Menu Cena. Un nome detto che non è un Menu del locale = «non trovo questo Menu» (alias senza riscontro), mai la domanda fra gli altri
  // revisione 3 04/11: solo le parole prima di una virgola/punto, senza quelle di contesto («elimina il menu nuovo / appena creato / che ho
  // creato», «elimina il menu, non serve più»): senza un nome resta la richiesta senza Menu di prima (il motore usa il contesto)
  if(!pick){const m=plain(tc.split(/[,.;:!?]/)[0]!).match(/\bmenu\s+(?:(?:del|della|dello|dei|di|delle|degli|per|la|il)\s+)*([a-z][a-z ]*)$/),rest=m?m[1]!.split(' ').filter(w=>!/^(?:intero|tutto|completo|per|favore|grazie|definitivamente|pure|subito|ora|adesso|nuov[oaie]|appena|cread?[oaie]|creat[oaie]|fatt[oaie]|messo|messa|ultim[oaie]|che|ho|hai|abbiamo|avevo|avevamo|quell[oaie]|quest[oaie]|di|del|da|prima|precedente|vecchi[oaie]?|oggi|ieri|stamattina|stasera|li|lo|la|l|il|e|non|serve|servono|piu|mi|ci)$/.test(w)):[]
   if(rest.length)return rule({kind:'delete_menu',menu:{alias:rest.join(' ')}})}
  return rule({kind:'delete_menu',menu:pick})}
 if(clearIntent(tc,[...new Set(snap.sections.map(s=>s.name))])){
  if(INSERT_V.test(plain(tc)))return null // «svuota il menu e metti …»: Haiku
  return rule({kind:'clear',menu:pick,sections:'all'})}
 // da qui in poi: frasi su piatti nominati, sul testo senza le parole del Menu
 const s=stripMenus(t,snap.menus),ps=plain(s),items=itemsFor(pick,snap)
 const guard=!/\?/.test(t)&&!NEG.test(ps)&&!QUESTION.test(ps)
 // 8) sostituzione
 const sCourse=s.replace(/^(?:nei|negli|nelle|nel|nella|tra i|tra le|fra i|in)\s+(\S+)\s+(?=\S)/i,(all,w:string)=>COURSES.includes(plain(w))||snap.sections.some(x=>secMatch(x.name,plain(w)))?'':all)
 if(guard&&!/\btutt[ieoa]\b/.test(ps)&&!hasDigits(ps)){const sw=readSwap(sCourse,items.length?items:snap.items);if(sw){const si=splitIn(sw.in,sw.out,snap,pick,items.length?items:snap.items);return rule({kind:'swap',menu:pick,out:sw.out,in:si.in,...(si.guessed||sw.weak?{guessed:true}:{})})}}
 // 9) esaurito / tornato
 if(guard){const a=readAvailability(s);if(a){
  // 06/11 (rev. 6 A11): «sono finiti i churros, l'apple pie e la mini sacher»: più nomi (virgole) si leggono solo se ognuno è un piatto in carta
  // (il motore ne fa una disponibilità per piatto); altrimenti la frase non è letta (il v3 la passa al modello), mai «*A, B e C* non c'è»
  if(/,/.test(a.name)&&!isItem(a.name,snap.items)){const parts=a.name.split(/\s*,\s*|\s+(?:e|ed)\s+/i).map(x=>cleanName(x.replace(/^l\s+/i,''))).filter(Boolean)
   if(parts.length<2||!parts.every(x=>isItemOrStart(x,snap.items)))return null}
  return rule({kind:'availability',name:a.name,available:a.available,...(pick?{menu:pick}:{})})}}
 // 9b) «rimetti X», «metti di nuovo X» (SPEC §7.2): solo col nome; «rimettila» da sola → Haiku
 if(guard){const m=s.match(/^(?:rimetti|rimettimi|rimettici|rimettete|metti di nuovo|mettimi di nuovo|rimetti di nuovo|riaggiungi|riattiva|torna a mettere)\s+(.+)$/i)
  // il prezzo in coda resta nel nome («rimetti whisky a 6»: lo stacca il motore, come negli elenchi)
  if(m){const rem=lastRemoved(snap),names=splitKnown(m[1]!.replace(/\s+(?:di nuovo|nel menu|in carta)$/i,''),[...(items.length?items:snap.items),...rem.map(n=>({name:n} as MenuRef))])
   if(names.length&&!names.some(n=>badName(n.replace(PRICE_END,'')))){
    // il nome detto che corrisponde a un piatto tolto da poco diventa il suo nome intero (il prezzo in coda resta)
    const full=names.map(n=>{const tail=n.match(PRICE_END)?.[0]??'',b=n.slice(0,n.length-tail.length),hits=rem.filter(r=>sameName(r,b)||plain(r).startsWith(plain(b)+' '));return hits.length===1?hits[0]!+tail:n})
    return rule({kind:'restore',menu:pick,names:full})}}
  // «rimettilo/rimettila/rimettili» da soli: il piatto tolto per ultimo nella cronologia (risposte del bot «Tolto: *X*», «Eliminati: …»)
  if(/^(?:rimettil[oaie]|rimettimel[oaie]|rimettecel[oaie]|rimettiamol[oaie]|mettil[oaie] di nuovo)(?:\s+(?:dai|pure|per favore|grazie))?$/.test(ps)){const x=lastRemoved(snap),sing=/^(?:rimettil[oa]|rimettimel[oa]|rimettecel[oa]|rimettiamol[oa]|mettil[oa] di nuovo)\b/.test(ps);if(!state.kind.startsWith('ask_')&&x.length&&(sing?x.length===1:true))return rule({kind:'restore',menu:pick,names:x})}
  if(/^(?:rimett|rimettil|metti di nuovo)/.test(ps))return null}
 // 10) prezzo (alla carta)
 if(guard&&!INSERT_V.test(ps.replace(/^(?:metti|mettimi)\b/,''))){const pr=readPrice(s);if(pr)return rule({kind:'price',name:pr.name,price:pr.price,menu:pick})}
 // 11) togli X
 if(guard&&!hasDigits(ps)&&!OTHER.test(ps)&&!INSERT_V.test(ps)&&!/\btutt[ieoa]\b/.test(ps)){
  const m=s.match(new RegExp('^'+OUT_V+'\\s+(.+)$','i'))
  if(m){const names=splitKnown(m[1]!,items.length?items:snap.items);if(names.length&&!names.some(badName))return rule({kind:'remove',menu:pick,names})}}
 // 11b) «nei contorni le carote no», «le carote no» = togli X
 if(guard&&!hasDigits(ps)&&!INSERT_V.test(ps)){const m=sCourse.match(/^(.+?)\s*,?\s+no$/i)
  if(m&&!/^(?:ok|si|allora|e|ma|anzi|io|ah|eh|beh)$/i.test(m[1]!.trim())){const names=splitKnown(m[1]!,items.length?items:snap.items);if(names.length&&!names.some(badName)&&names.every(n=>foodish(n,snap.items.map(r=>r.name))||isItem(n,snap.items)))return rule({kind:'remove',menu:pick,names})}}
 // 11c) «nei primi inserisci» senza piatti: il motore chiede i piatti (names_ctx)
 {const m=ps.match(/^(?:(?:nei|negli|nelle|nel|nella|tra i|tra le|in)\s+([a-z]+)\s+(?:inserisci|aggiungi|metti|mettici|mettiamo)|(?:inserisci|aggiungi|metti|mettici)\s+(?:nei|negli|nelle|nel|nella|tra i|tra le|in)\s+([a-z]+))(?:\s+(?:qualcosa|dei piatti|i piatti|questi|questo))?$/)
  if(m){const w=(m[1]??m[2])!,sec=sectionsFor(pick,snap,true).find(x=>secMatch(x.name,w));if(sec||COURSES.includes(w))return rule({kind:'list',menu:pick,lists:[{section:sec?.name??cap(w),names:[]}],replace:false})}}
 // 11d) §7.30 subito dopo lo svuota del Menu intero: un elenco di soli piatti senza portata né virgole = proposta coi pezzi
 if(state.kind==='idle'&&!INSERT_V.test(p)&&!/[,;\n]/.test(t)&&afterWholeClear(raw,snap)){
  if(CHAT_W.test(p))return rule({kind:'other',text:raw})
  const l=readList('inserisci '+t,snap,pick,{loose:true,strictFood:true});if(l&&l.lists.every(x=>!x.section))return rule({kind:'list',menu:pick,lists:l.lists,replace:false,guessed:true})}
 // 12) elenchi
 {const loose=STRONG_INSERT.test(p)||/^(?:metti|mettici|mettimi)\b/.test(p)||state.kind==='names_ctx'||(state.kind==='propose'&&!!state.ctxSec)
  const ctxId=state.kind==='names_ctx'?state.secId:state.kind==='propose'?state.ctxSec:undefined,ctxSection=ctxId?snap.sections.find(x=>x.id===ctxId)?.name:undefined
  // §7.26: con il contesto (names_ctx / ctxSec) un elenco senza verbo né virgole è sempre una proposta, e non è un elenco se ha verbi, pronomi o avverbi di tempo
  const bare=!!ctxSection&&!INSERT_V.test(p)&&!/[,;\n]/.test(t)
  if(bare&&CHAT_W.test(p))return rule({kind:'other',text:raw})
  const l=readList(t,snap,pick,{loose,...(ctxSection?{ctxSection}:{}),...(bare?{strictFood:true}:{})});if(l)return rule({kind:'list',menu:pick,lists:l.lists,replace:l.lists.some(x=>!x.section)?false:isReplace(t,snap,pick),...(l.guessed||bare?{guessed:true}:{})})}
 // 13) SPEC §7.16: «i contorni sono quattro / buoni», «i secondi costano 15», «sono perfetti»: un giudizio, mai un elenco → other
 {const secW=[...new Set([...COURSES,...snap.sections.map(x=>plain(x.name))])].map(esc).join('|')
  if(new RegExp('^(?:(?:i|gli|le)\\s+)?(?:'+secW+')(?:\\s+\\w+){0,3}?\\s+(?:sono|costano|costa|vanno|stanno|erano)\\s+\\S').test(ps)||/^(?:sono|e|sembrano)\s+(?:perfett\w*|buon\w*|ok|giust\w*|bell\w*|tutti|quattro|tre|due|cinque|pochi|troppi)$/.test(ps))return rule({kind:'other',text:raw})}
 return null}
