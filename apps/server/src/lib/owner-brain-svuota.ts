/** Regola d'uso 22/10/2026 (decisione Manuel dopo la prova con Gio, Victoria Bar). Modulo PURO: niente DB, niente rete, niente modello.
 * CORREZIONE 22/10 notte (Manuel, vincolante): per i piatti «nascondere» non esiste più → i piatti tolti si ELIMINANO definitivamente.
 * - «togli tutti i piatti del menu pranzo», «svuota il menu cena», «leva tutti i piatti…», «nascondi tutto» = ELIMINA tutti i piatti di quel
 *   Menu. Sottomenu, Menu e prezzi fissi restano; subito, nessuna domanda («annulla» 10 minuti li ricrea identici: snapshot dei Menu).
 * - «togli tutto il menu pranzo» / «elimina il menu pranzo» = il Menu intero, SOLO col «sì» scritto (deleteMenuIntent).
 * - «nei primi inserisci A, B, C», «nei secondi D e E», «contorni F» (anche tutto insieme, anche in vocale) = nel sottomenu del Menu di cui
 *   si parla: omonimo già lì → non si duplica (un vecchio piatto nascosto da prima torna nel menu), nuovo → creato senza prezzo (Menu a
 *   prezzo fisso). «Inserisci» NON tocca gli altri piatti (la sostituzione giornaliera «oggi a pranzo primi …» elimina i non nominati).
 * - Menu: quello detto nel messaggio («a cena», «menu del giorno», «pranzo» → il Menu del pranzo/giorno), altrimenti l'ultimo nominato
 *   nella conversazione; se resta ambiguo una domanda di una riga («Nel *Menu Giorno* o nel *Menu Cena*?»).
 * Invarianti (batteria avversaria 22/10): mai sottomenu o Menu eliminati/nascosti (senza il «sì»), mai piatti di altri Menu, mai «hidden» prodotto, ogni nome detto è inserito o
 * segnalato nella risposta, prezzi fissi intatti, «annulla» rimette esattamente com'era (undo generico della pubblicazione). */
import {plain,g9Prices,type MenuRef,type SectionRef,type MenuAction} from './twilio-menu-ai.js'
import {wordNumber} from './twilio-menu-nlu.js'
import {foodish} from './food-words.js'
import {sameSection} from './twilio-menu-structure.js'
import {namedMenus,dishCourse,singlePrice} from './owner-brain-sera.js'
import {isAffirmative} from './owner-brain-r.js'
import {splitPieces,doubtReadings,doubtQuestion,isContorniSection,isContornoWord,isStandaloneWord,doubtAnswer,parseCorrection,correctionPlan,correctionReply,ruleFromAnswer,lexKey,type Lexicon,type SplitRule} from './dish-split.js'

export type RuleMenu={id:string,name:string,pricing?:'carta'|'fisso',active?:boolean,formulas?:{name:string,price:number}[]}
export type Doubt={text:string,one:string,parts:string[],/** 29/10: posizione nell'elenco detto (prima del nome n° at) */at?:number}
/** 23/10: `split` = domanda «"X e Y": 1 piatto o 2?» su un pezzo dubbio (gli altri piatti del messaggio sono già scritti). */
/** `names.ctx` (28/10 sera, chat di Luisa): sottomenu appena svuotato («elimina secondi menù sera» → «Ora scrivimi i piatti nuovi»), il
 * prossimo «inserisci …» senza sottomenu va lì; non è una domanda (`RuleAsk.silent`). */
export type RuleWait={kind:'menu',text:string,options:string[],del?:boolean}|{kind:'names',menuId:string,secId:string,ctx?:boolean}|{kind:'propose',menuId:string,clearIds:string[],lists:{secId:string,names:string[]}[],doubts?:PropDoubt[],/** 30/10 sera: sottomenu appena svuotato mentre la proposta aspettava (il prossimo «inserisci …» va lì) */ctxSec?:string}|{kind:'split',menuId:string,items:(Doubt&{secId:string})[]}|{kind:'swap',text:string,word:string,options:string[]}
/** 30/10 (decisione Manuel «nel dubbio chiede»): pezzo dubbio dentro una proposta. Nella lista c'è `one` (intero); la risposta
 * «1/insieme» lo tiene, «2/separati» lo sostituisce con `parts`. Si chiede un dubbio alla volta, poi si scrive. */
export type PropDoubt={secId:string,one:string,parts:string[]}
export type RuleSection={secId:string,name:string,created:string[],shown:string[],already:string[]}
export type RuleReport={menu:string,fixed:boolean,cleared:string[],deleteWord:boolean,sections:RuleSection[],unknownSecs:{word:string,names:string[]}[],notPlaced:string[],notFound?:string[],kept?:string[],
 /** 23/10 (chat Luisa): sottomenu svuotati («elimina i primi»), non il Menu intero */
 clearedSecs?:{secId:string,name:string}[],
 /** 24/10: piatti tolti da una sostituzione «togli X metti Y» */
 swapOut?:string[],
 /** 24/10: piatti segnati finiti nella stessa frase della sostituzione */
 soldOut?:string[]}
export type RuleAsk={question:string,wait:RuleWait,silent?:boolean}
/** `learn` = regole di divisione da salvare nel lessico del locale (23/10); `ask` = domanda sul pezzo dubbio DOPO aver scritto il resto;
 * `fix` = correzione della divisione («coppa è un piatto a parte»), testo già pronto. */
export type RuleResult={kind:'delete_menu',menu:RuleMenu,items:number,sections:string[]}|{kind:'apply',menu:RuleMenu,actions:MenuAction[],report:RuleReport,ask?:RuleAsk|null,learn?:SplitRule[]}|{kind:'ask',question:string,wait:RuleWait,learn?:SplitRule[]}|{kind:'info',text:string,learn?:SplitRule[]}|{kind:'fix',actions:MenuAction[],reply:string,learn:SplitRule[]}
 /** 23/10: sottomenu di un Menu alla carta da svuotare: serve il «sì» (proposta di eliminazione con l'elenco). */
 |{kind:'confirm',menu:RuleMenu,actions:MenuAction[],question:string}

// ---------- Menu di cui si parla ----------
const LUNCH=/ (?:pranzo|pranzi|mezzogiorno|mezzo giorno) /,DINNER=/ (?:cena|cene|stasera|stassera|sera|serale) /
const isLunch=(m:{name:string})=>/\b(?:pranz\w*|giorno|mezzogiorno)\b/.test(plain(m.name)),isDinner=(m:{name:string})=>/\b(?:cen[ae]|sera\w*)\b/.test(plain(m.name))
/** Menu nominati nel testo: il nome («menu cena», «menu del giorno») o la parola del pasto («a pranzo» → il Menu del pranzo/giorno). */
export function menusIn<T extends {name:string}>(text:string,menus:T[]):T[]{
 text=fixMealWords(text) // 24/10: «mezzogirno», «pranzzo», «da 12 …» a inizio messaggio
 const direct=namedMenus(text,menus),byPrice=menusByPrice(text,menus)
 if(direct.length)return [...new Set([...direct,...byPrice])]
 const p=' '+plain(text)+' ',out:T[]=[]
 if(LUNCH.test(p))out.push(...menus.filter(isLunch))
 if(DINNER.test(p))out.push(...menus.filter(isDinner))
 // 23/10 (chat Luisa «nel menù pranzo da 12», «menù mezzogiorno da 12 euro»): il prezzo del Completo indica il Menu a prezzo fisso.
 // Se pasto e prezzo indicano Menu diversi restano entrambi (ambiguo → domanda); se coincidono, uno solo.
 if(byPrice.length&&out.length&&byPrice.some(m=>out.includes(m)))return out.filter(m=>byPrice.includes(m))
 out.push(...byPrice)
 return [...new Set(out)]}
/** 28/10 sera (audit): TUTTI i Menu nominati, anche misti nome/pasto («i primi della cena e i secondi del pranzo»). */
export function menusAll<T extends {name:string}>(text:string,menus:T[]):T[]{const t=fixMealWords(text),out=[...namedMenus(t,menus)],p=' '+plain(t)+' '
 if(LUNCH.test(p))out.push(...menus.filter(isLunch));if(DINNER.test(p))out.push(...menus.filter(isDinner));return [...new Set(out)]}
/** Due Menu nello stesso comando («… della cena e … del pranzo»), non un confronto o un «lascia stare l'altro». */
const twoMenuCommand=(text:string,ms:{name:string}[])=>ms.length>1&&/\b(?:e|ed)\b/.test(plain(text))&&!/\b(?:come|restano|resta|rimangono|lascia\w*|invece|uguale|uguali|tranne)\b/.test(plain(text))
const oneAtATime=(ms:{name:string}[])=>({kind:'info' as const,text:'Una cosa alla volta: nello stesso messaggio ci sono il '+ms.slice(0,2).map(m=>mLabel(m.name)).join(' e il ')+'. Non ho cambiato nulla. Scrivimi prima per uno, poi per l’altro, per esempio «elimina i primi della cena».'})
/** «menu da 12», «pranzo da 12 euro», «menù da 16,90 €»: il Menu a prezzo fisso il cui *Completo* costa quella cifra (se un Menu non ha
 * un'opzione «Completo», vale la sua opzione più cara). Serve una parola di Menu/pasto subito prima di «da N». */
const MENU_PRICE=/(?:^|[^a-zà-ù])(?:men[uù]|pranzo|cena|mezzogiorno|giorno|sera|fisso)\s+(?:[a-zà-ù']+\s+){0,2}?da\s+(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:euro|eur|€)?/gi
export function menusByPrice<T extends {name:string}>(text:string,menus:T[]):T[]{
 const out:T[]=[]
 for(const m of text.matchAll(MENU_PRICE)){const n=Number(m[1]!.replace(',','.'));if(!(n>0))continue
  for(const x of menus){const fs=((x as any).formulas??[]) as {name:string,price:number}[];if(!fs.length||(x as any).pricing==='carta')continue
   const comp=fs.find(f=>plain(f.name)==='completo')??[...fs].sort((a,b)=>b.price-a.price)[0]!;if(Math.abs(Number(comp.price)-n)<0.005&&!out.includes(x))out.push(x)}}
 return out}
/** Il testo senza «da N (euro)» detto come prezzo di un Menu (così «euro» e le cifre non sembrano un comando di prezzo). A capo e doppi
 * spazi restano: sono separatori tra piatti. */
export function stripMenuPrice(text:string,menus:{name:string}[]):string{
 return text.replace(MENU_PRICE,(all,n)=>{const v=Number(String(n).replace(',','.'));const hit=menus.some(x=>{const fs=((x as any).formulas??[]) as {name:string,price:number}[];if(!fs.length)return false;const comp=fs.find(f=>plain(f.name)==='completo')??[...fs].sort((a,b)=>b.price-a.price)[0]!;return Math.abs(Number(comp.price)-v)<0.005})
  return hit?all.replace(/\s*da\s+\d{1,3}(?:[.,]\d{1,2})?\s*(?:euro|eur|€)?\s*$/i,' '):all}).trim()}
/** Ultimo Menu nominato nella conversazione (turni più recenti prima): un turno del titolare con più Menu = ambiguo (null). */
export function contextMenu<T extends {name:string}>(turns:{role:string,text:string,at:number}[],menus:T[],recent?:number):T|null{
 const all=[...turns].sort((a,b)=>b.at-a.at),now=Date.now()
 // `recent` (23/10, batteria v181): solo gli ultimi N turni degli ultimi 10 minuti (mai il Menu di una conversazione di prima).
 // 28/10 sera: i 10 minuti contano da adesso, non dall'ultimo turno salvato.
 for(const t of recent?all.slice(0,recent).filter(x=>now-x.at<=10*60*1000):all){const m=menusIn(t.text,menus);if(m.length===1)return m[0]!;if(m.length>1&&t.role==='owner')return null}
 return null}
const mLabel=(n:string)=>/^men[uù]\b/i.test(n.trim())?'*'+n.trim()+'*':'Menu *'+n.trim()+'*'
const orList=(xs:string[])=>xs.length<=1?xs.join(''):xs.slice(0,-1).join(', ')+' o '+xs[xs.length-1]
const andList=(xs:string[])=>xs.length<=1?xs.join(''):xs.slice(0,-1).join(', ')+' e '+xs[xs.length-1]

// ---------- parole ----------
const COURSES=['primi','primo','secondi','secondo','contorni','contorno','dolci','dolce','dessert','antipasti','antipasto','pizze','pizza','insalate','insalatone','panini','bevande','frutta','piatti unici','piatto unico','zuppe','minestre']
const CLEAR_V=/\b(?:svuot\w*|togli\w*|toglie\w*|lev[ai]\w*|levare|levamo|levate|nascond\w*|rimuov\w*|elimin\w*|elim[nu]\w*|cancell\w*|cancel[ai]\w*|sgombr\w*)\b/ // 28/10 sera: anche «elimna», «cancela»
const INSERT_V=/\b(?:inser(?:isc|ic|is|isci|iamo|ire|ite)\w*|ag+iung\w*|metti|mettici|mettete|mettiamo|mettere|mettimi|ci vanno|ci va)\b/
const STRONG_INSERT=/\b(?:inser(?:isc|ic|is|isci|iamo|ire|ite)\w*|ag+iung\w*)\b/
const NOT_DISH=/\b(?:completo|solo primo|solo secondo|solo contorno|formula|formule|capisc\w*|capit[oa]|aiut\w*|grazie|ciao|zero|gratis|tutto|niente|nulla|prezz(?:o|i|ario|ari)|restan\w*|resta|rimang\w*|uguali|uguale|togli\w*|nascond\w*|lascia\w*|cambi\w*|elimin\w*|cancell\w*|annull\w*|aspett\w*|scusa|sbagliat\w*|prezz(?:o|i|ario|ari)|cost[ao]|costano|euro|finit\w*|esaurit\w*|svuot\w*|leva\w*|rimuov\w*|cosa|quale|quali|perche|come prima|com era|mandami|mandamelo|mandarmi|mandarlo|mandarla|manda|mandi|mandate|invia\w*|inviami|fammi|vedere|vedi|guarda\w*|stamp\w*|pdf|link|foto\w*|descrizion\w*|posto|suo|sua|anzi|volevo|dire|ieri|stess[oaie]|quell[oaie]|quest[oaie]|boh|dopo|mille|ecc|eccetera|attimo|penso|pensarci|oddio|casino|mamma mia|indietro|ripristin\w*|anull\w*|annul\w*|non|cosi|brav[oaie]|buon[ae]?(?:sera|giorno|notte|pomeriggio)|ok|okay|no|nessun\w*|so|sapere|chiam\w*|tempo|funzion\w*|spariti|sparit[oaie]|scompars\w*|troppi|troppo|pochi|perfett\w*|vuot[oaie]|mettil[oaie]|mettel[oaie]|ma|sono|anche|poi|stop|ferm\w*|basta|dove|domani|forse|dunque|insomma|prova|provo|proviamo|test|mancano|manca|c erano|erano|noo+|nono|nope|mannaggia|uffa|hmm+|mmm+|ahah\w*|lol|eccomi|pronto|vediamo|cazzo|sogno|assolutamente|neanche|controllo|ridammi|bravissim\w*)\b/
/** 24/10: parole di domanda («cosa c'è nei primi a pranzo», «quali secondi ci sono stasera») */
const QUESTION_W=/^(?:(?:ma|e|allora|senti|scusa|ok)\s+)*(?:cosa|che cosa|che|quali?|quant\w*|come|dove|perche|mi dici|dimmi|fammi vedere|mostrami|leggimi|c e|ci sono|hai|abbiamo)\b|\b(?:c e|ci sono|cosa)\b/
/** 28/10 sera: comandi che non sono un elenco di piatti (dopo «Ora scrivimi i piatti nuovi» senza «inserisci»). */
const CTX_OTHER=/\b(?:rimett\w*|mostr\w*|spost\w*|cambi\w*|rinomin\w*|mand\w*|invi\w*|manda\w*|dimmi|scriv\w*|vorrei|voglio|puoi|ricord\w*|annull\w*|anteprim\w*|stamp\w*|pdf|link|grazie|ok|perfetto|fatto|basta)\b/
/** 28/10 sera (audit): ipotesi e domande senza «?» */
const HEDGE=/^(?:(?:ma|e|allora|senti|scusa|ok|ciao)\s+)*(?:posso|si puo|si potrebbe|come (?:faccio|si fa|devo|posso)|sai|sapresti|potrei|vorrei sapere|e possibile|se (?:elimino|tolgo|metto|inserisco|aggiungo|cancello))\b|\b(?:non so come|ma non so|non ci riesco|vero|non costava|dice che|dicono che|ha detto che|hanno detto che)\b\s*$|\b(?:non so come|ma non so)\b/
/** 28/10 sera (audit): saluti e cortesie intorno al comando («buonasera elimina i primi… grazie mille») */
export function politeStrip(t:string):string{let x=t.trim()
 for(let i=0;i<4;i++){const y=x.replace(/^(?:ciao|buonasera|buona sera|buongiorno|buon giorno|buon pomeriggio|salve|allora|senti|dunque|ecco|comunque|per favore|perfavore|gentilmente|ok|okay)\b[\s,!.:;-]*/i,'');if(y===x||!y.trim())break;x=y}
 for(let i=0;i<4;i++){const y=x.replace(/[\s,!.;-]*\b(?:grazie(?: mille)?|ciao|per favore|perfavore|gentilissim[aoie]|un bacio|buona serata|buonanotte)[\s!.]*$/i,'');if(y===x||!y.trim())break;x=y}
 return x}
const DAILY=/\b(?:oggi|stasera|stassera|stamattina|domani|stamani)\b/
const NEG=/\b(?:non|nun)\s+(?:(?:li|le|lo|la|ci|mi|piu)\s+)?(?:togli|lev|nascond|svuot|elimin|cancell|rimuov|mett|inser|aggiung)/
/** Altri comandi nello stesso messaggio: prezzi, esaurito, foto, eliminazione di un piatto, rinomina → non è la regola (resta il resto). */
// 29/10 (QA dal vivo «Carote prezzemolate …» → al modello): «prezz…»/«cost…» solo come prezzo/costo, mai «prezzemolate», «costata», «costine»
const OTHER=/\b(?:euro|prezz(?:o|i|ario|ari)|cost(?:a|ano|are|ava|avano|o|i|era|erebbe)|finit\w*|esaurit\w*|foto|rinomin\w*|spost\w*|evidenz\w*|promo\w*|sconto|scont\w*|alz\w*|abbass\w*|aument\w*|diminu\w*)\b|€/
const PREP=new Set(['del','della','dello','dell','all','nell','sull','nei','negli','nelle','nel','nella','nello','tra','fra','in','i','gli','le','per','come','di','dei','delle','degli','ai','agli','alle','al','alla','sui','sugli','sulle','il','lo','la','l','da','dai','dagli','dalle','dal','dalla'])
const FILL=new Set(['inserici','agiungi','ehm','beh','mah','insomma','inserisci','inserire','inseriamo','inserite','aggiungi','aggiungere','aggiungiamo','aggiungete','aggiungo','metti','mettici','mettete','mettiamo','mettere','mettimi','rimetti','rimettici','rimettere','ci','vanno','va','anche','pure','poi','e','ed','solo','soltanto','invece','il','lo','la','l','i','gli','le','un','uno','una','di','oggi','stasera','per','favore','grazie','ok','allora','dai','adesso','ora','quindi','sono','abbiamo','c','ce','cioe','tipo','sotto','dentro','nei','negli','nelle','nel','nella','tra','fra','in','ai','agli','alle','al','alla','con','da','che','mentre','invece','piatti','piatto','questi','queste','seguenti','se','puoi','potresti','voglio','vorrei','bisogna','devi','dobbiamo','facciamo','fai','scrivi','scrivimi','metto','inserisco','no','aspetta','scusa','anzi','ecco','ciao','senti','guarda','ah','eh','dunque','perfetto','bene','benissimo','esatto','mi','raccomando','subito','tutti','tutte','questo','quello','cosa','cose','vorremmo','volevo','bisogna','serve','servono','mettere','ricorda'])
const SKIP=new Set(['niente','nulla','basta','ok','si','no','grazie','altro','tutto','tutti'])
// DEFAULT_PROTECT → LOCUTIONS in dish-split.ts (23/10, lista curata più ampia)
// Parola che apre il nome di un piatto (per i vocali senza virgole: «pasta alla carbonara linguine» = due piatti).
const HEAD=new Set(['carbonara','amatriciana','gricia','strozzapreti','cavatelli','pici','tonnarelli','maltagliati','garganelli','casarecce','farfalle','ziti','calamarata','conchiglie','gnocchetti','agnolotti','cappelletti','fregola','malloreddus','passatelli','tagliolini','spaghettoni','vermicelli','sedanini','scialatielli','mezzemaniche','caserecce','culurgiones','ravioloni','tortelli','lasagnette','crespelle','pasta','spaghetti','linguine','tagliatelle','pappardelle','fettuccine','penne','fusilli','rigatoni','paccheri','tortellini','tortelloni','ravioli','gnocchi','risotto','riso','lasagna','lasagne','orecchiette','trofie','bucatini','tortiglioni','cannelloni','maccheroni','mezze','minestrone','minestra','zuppa','vellutata','tagliata','cotoletta','cotolette','scaloppine','scaloppina','orata','branzino','salsiccia','salsicce','pollo','polpette','frittata','insalata','insalatona','nodino','filetto','bistecca','arrosto','hamburger','spezzatino','involtini','frittura','fritto','patate','patatine','parmigiana','bruschetta','bruschette','tiramisu','polenta','caprese','vitello','stinco','grigliata','calzone',
 // 29/10 (QA dal vivo «…Cotoletta di nodino lonza alla griglia…»): secondi che non fanno mai da condimento
 'lonza','arista','braciola','braciole','costata','merluzzo','baccala','sogliola','trota','impepata','saltimbocca','ossobuco','cotechino','trippa','tomini','salamella',
 'orzo','bombardoni','tonnarello','fiorentina','entrecote','arrosticini','gamberoni','scamponi','astice','tartare','costolette','guancia','stufato','frittura','crocchette','polenta','bresaola','mezzemaniche','pici','gnocchetti','grigliata','puntina','puntine','carne','pesce','scamorza','bistecche','spiedini','spiedino','salmone','tonno','calamari','seppie','polpo','petto','gambo','coscia','sovracoscia','filetti','ali','alette','lombata','controfiletto','fesa','reale','girello','rollè','rolle'])
const VEG=new Set(['zucchine','melanzane','peperoni','spinaci','carciofi','fagiolini','broccoli','cime','cicoria','funghi','verdure','cavolfiore','finocchi'])
const VEG_NEXT=/^(?:fritt\w*|grigliat\w*|al|alla|alle|trifolat\w*|ripien\w*|saltat\w*|lessat\w*|gratinat\w*|ripassat\w*|in|impanat\w*|arrost\w*)$/
const capW=(x:string)=>x.charAt(0).toLocaleUpperCase('it')+x.slice(1)
const ART=/^(?:il|lo|la|l|i|gli|le|un|uno|una)\s+/
const norm=(s:string)=>plain(s).replace(ART,'').trim()
const SIGSTOP=new Set(['al','alla','alle','allo','all','ai','agli','di','del','della','dello','dei','degli','delle','dell','con','e','ed','in','la','il','lo','l','le','i','gli','un','una','uno','da','nel','nella','sul','sulla','a'])
const sig=(s:string)=>plain(s).split(' ').filter(w=>w&&!SIGSTOP.has(w))
const stem=(w:string)=>w.length>4?w.replace(/[aeio]$/,''):w
const lev1=(a:string,b:string)=>{if(Math.abs(a.length-b.length)>1)return false;let i=0,j=0,e=0;while(i<a.length&&j<b.length){if(a[i]===b[j]){i++;j++;continue}if(++e>1)return false;if(a.length>b.length)i++;else if(b.length>a.length)j++;else{i++;j++}}return e+(a.length-i)+(b.length-j)<=1}
/** Stesso piatto (omonimo): nome uguale a meno di articoli, preposizioni, plurali o UNA lettera sbagliata per parola lunga.
 * «nodino di burro e salvia» = Nodino burro e salvia; «linguine» ≠ Linguine vongole e pomodorini (nome diverso → piatto nuovo). */
export function sameName(a:string,b:string):boolean{if(norm(a)===norm(b))return true;const x=sig(a),y=sig(b);if(!x.length||x.length!==y.length)return false
 return x.every((w,i)=>{const v=y[i]!;return w===v||stem(w)===stem(v)||(w.length>=5&&v.length>=5&&lev1(w,v))})}

// ---------- intenzioni ----------
/** Dopo «tutti i / tutto il …» c'è un gruppo che NON è il Menu intero («togli tutti i primi», «togli tutte le linguine»): non è la regola. */
const WHOLE_OK=new Set(['piatti','piatto','menu','quanto','quanti','cosa','cose','roba','quello','quella','quelli','quelle','e','dal','dalla','dai','del','della','dello','nel','nella','di','da','in','a','oggi','stasera','pranzo','cena','sera','giorno','carta','ma','ok','per','che','ci','c','quanto','subito','adesso','ora','li','le','i','gli','qui','dentro','fuori','presente','presenti','visibile','visibili','dalla'])
function notWholeMenu(p:string,secNames:string[]):boolean{
 for(const m of p.matchAll(/\btutt[oaie]\s+(?:quant[ieoa]\s+)?(?:i |gli |le |il |lo |la |l )?([a-z]+)/g)){const w=m[1]!;if(!WHOLE_OK.has(w))return true}
 // «togli tutto dai primi», «nascondi tutti i piatti dei secondi»
 return [...p.matchAll(/\b(?:dai|dagli|dalle|dei|degli|delle|nei|negli|nelle|tra i|tra le)\s+([a-z]+)/g)].some(m=>COURSES.includes(m[1]!)||secNames.some(s=>sameSection(s,m[1]!)))}
/** «svuota il menu cena», «togli tutto il menu di pranzo», «togli tutti i piatti del pranzo», «nascondi tutto», «leva tutti i piatti». */
export function clearIntent(text:string,secNames:string[]=[]):boolean{
 const p=plain(text);if(!p||NEG.test(p))return false
 if(/\b(?:finit\w*|esaurit\w*|disponibil\w*|prezz(?:o|i|ario|ari)|euro|foto|promo\w*|evidenz\w*|allergen\w*|descrizion\w*|nascost\w*|modific\w*|ultim[oaie]|indietro)\b|\b(?:hai|ho|abbiamo)\s+(?:fatto|messo|cambiato|aggiunto|inserito|scritto)\b|\bcom e(?:ra)?\b|\bcome prima\b/.test(p))return false
 // «svuota primi», «svuota i secondi della cena»: un sottomenu, non il Menu intero (resta il percorso di prima)
 if(/\bsvuot\w*\b/.test(p))return !p.split(' ').some(w=>COURSES.includes(w)||secNames.some(x=>plain(x).split(' ').length===1&&sameSection(x,w)))
 if(!CLEAR_V.test(p)||!/\btutt[oaie]\b/.test(p))return false
 // 28/10 sera (audit: «i primi … toglili tutti dal menu della sera» → proposta di svuotare TUTTO il Menu): con una portata detta no
 if(p.split(' ').some(w=>['primi','secondi','contorni','dolci','antipasti','pizze','insalate','panini','bevande'].includes(w)))return false
 if(/\btutt[oaie] e (?:due|tre|2|3)\b|\bentramb\w*/.test(p))return false
 return !notWholeMenu(p,secNames)}

/** Decisione Manuel 29/10 (supera la correzione del 22/10 sera): «togli/leva tutto il menu pranzo» = SVUOTA (via i piatti, restano
 * sottomenu e prezzi fissi). «elimina (tutto) il menu pranzo», «cancella il menù cena», «togli il menu di pranzo» = domanda «svuotarlo o
 * eliminarlo definitivamente?» (deleteMenuQuestion): il Menu intero sparisce solo con «elimina» scritto. «tutti i piatti del menu X»,
 * «svuota», «nascondi tutto», «togli tutto dal menu X», «… tranne …» restano lo svuotamento. */
export function deleteMenuIntent(text:string):boolean{const p=plain(text);if(!p||NEG.test(p))return false
 if(/\b(?:piatt\w*|tranne|eccetto|a parte|salvo|nascond\w*|svuot\w*|foto|prezz(?:o|i|ario|ari)|sottomenu|sezion\w*|categori\w*)\b/.test(p))return false
 if(/\b(?:togli\w*|toglie\w*|lev[ai]\w*|levare)\s+(?:(?:proprio|anche|pure)\s+)?tutto\s+(?:(?:il|l)\s+)?menu\b/.test(p))return false
 return /\b(?:togli\w*|toglie\w*|lev[ai]\w*|levare|elimin\w*|cancell\w*|rimuov\w*|butta\w*)\s+(?:(?:proprio|anche|pure|completamente|del tutto)\s+)?(?:tutto\s+)?(?:(?:il|l)\s+)?(?:intero\s+)?menu\b/.test(p)}
const delMenuResult=(m:RuleMenu,o:{sections:SectionRef[],refs:MenuRef[]}):RuleResult=>({kind:'delete_menu',menu:m,items:o.refs.filter(r=>r.menu===m.name).length,sections:o.sections.filter(s=>s.menu===m.name).map(s=>s.name)})
export function deleteMenuQuestion(r:{menu:RuleMenu,items:number,sections:string[]}):string{
 const piatti=r.items===1?'1 piatto':r.items+' piatti'
 return 'Vuoi *svuotare* il '+mLabel(r.menu.name)+' o *eliminarlo* definitivamente?\n\n'
  +'*svuota* = tolgo '+(r.items===1?'il piatto':'tutti i '+piatti)+(r.sections.length?', restano i sottomenu '+andList(r.sections.map(x=>'*'+x+'*')):'')+(r.menu.pricing==='fisso'?(r.sections.length?' e i prezzi fissi':', restano i prezzi fissi'):'')+'.\n'
  +'*elimina* = sparisce il Menu intero'+(r.sections.length||r.items?', con '+[r.sections.length?'sottomenu':'',r.items?piatti:''].filter(Boolean).join(' e '):'')+'.\n\n'
  +'Rispondi *svuota* oppure *elimina*. Se non vuoi cambiare niente scrivi *no*.'}

// ---------- lettura delle liste ----------
type Tok={w:string,raw:string}
// 23/10 (chat Luisa): il doppio spazio fra due parole è un separatore tra piatti (come la virgola).
// 29/10 (chat vera di Luisa «impepata di   cozze»): lo spazio doppio divide i piatti, ma mai subito dopo una preposizione o un articolo
const tokens=(text:string):Tok[]=>{const s=text.replace(/[🎤*_~`"“”«»]/gu,' ').replace(/(\S+)[ \t\u00a0]{2,}(?=\S)/g,(m0,w)=>/^(?:di|del|della|dello|dei|degli|delle|al|alla|allo|ai|agli|alle|con|e|ed|in|a|da|su|o|la|il|lo|le|i|gli|l')$/i.test(w)?w+' ':w+' ¦ ').replace(/[’`]/g,"'").replace(/\n+/g,' ⏎ ').replace(/([,;:.!?])/g,' $1 ').replace(/\s+/g,' ').trim()
 return s.split(' ').filter(Boolean).flatMap(raw=>{if(raw==='¦')return[{w:',',raw}];if(raw==='⏎')return[{w:';',raw}];if(/^[,;:.!?]$/.test(raw))return[{w:raw===':'?':':raw==='.'||raw==='!'||raw==='?'?';':raw,raw}];const parts=raw.split("'");return parts.map((x,i)=>({w:/^pur[eè]$/i.test(x)&&/è/i.test(x)?'puree':plain(x),raw:i<parts.length-1?x+"'":x})).filter(t=>t.w)})} // 28/10 sera: «purè» non è «pure»
/** Posizioni del testo che nominano un Menu («nel menu cena», «a pranzo», «per stasera»): non sono nomi di piatti. */
function menuSpans(t:Tok[],menus:{name:string}[]):Set<number>{const out=new Set<number>(),W=t.map(x=>x.w)
 const mark=(i:number,n:number)=>{let s=i;while(s>0&&PREP.has(W[s-1]!))s--;if(s>0&&W[s-1]==='menu')s--;while(s>0&&PREP.has(W[s-1]!))s--;for(let k=s;k<i+n;k++)out.add(k)}
 for(const m of menus){const ws=plain(m.name).split(' ').filter(Boolean),key=ws[0]==='menu'?ws.slice(1).filter(w=>!['del','della','di','dei'].includes(w)):ws
  for(let i=0;i<W.length;i++){if(ws.length&&ws.every((w,k)=>W[i+k]===w)){mark(i,ws.length);continue}
   if(W[i]==='menu'&&key.length){let j=i+1;while(['del','della','di','dei'].includes(W[j]??''))j++;if(key.every((w,k)=>W[j+k]===w)){mark(i,j-i+key.length)}}}}
 for(let i=0;i<W.length;i++){if(/^(?:pranzo|cena|stasera|stassera|sera|mezzogiorno|oggi|domani|stamattina)$/.test(W[i]!))mark(i,1)
  if(W[i]==='menu'&&!out.has(i)){out.add(i);let s=i;while(s>0&&PREP.has(W[s-1]!)){s--;out.add(s)}}}
 return out}
type Mention={i:number,n:number,secId:string|null,word:string}
const NOT_SEC_W=new Set(['prima','prime','seconda','seconde','primavera'])
/** Parole di sottomenu nel testo: i sottomenu del Menu (anche al singolare) e le portate comuni che nel Menu non ci sono. */
function mentions(t:Tok[],secs:SectionRef[],skip:Set<number>):Mention[]{const out:Mention[]=[],W=t.map(x=>x.w)
 const words=(n:string)=>plain(n).split(' ').filter(Boolean)
 for(let i=0;i<W.length;i++){if(skip.has(i))continue;const w=W[i]!
  const multi=secs.find(s=>{const ws=words(s.name);return ws.length>1&&ws.every((x,k)=>W[i+k]===x||(k===0&&sameSection(x,W[i+k]??'')))})
  if(multi){const n=words(multi.name).length;out.push({i,n,secId:multi.id,word:multi.name});i+=n-1;continue}
  // 28/10 sera (verifica): primo/secondo/contorno/dolce al SINGOLARE dentro un nome non sono un sottomenu (solo «nel secondo», «secondo:»)
  // 29/10 (banco liste: «stinco al forno con contorno  cotoletta…» → piatti finiti nei Contorni): «con contorno» è sempre parte del nome
  if(/^(?:contorno|contorni|insalata)$/.test(w)&&W[i-1]==='con')continue
  if(/^(?:primo|secondo|contorno|dolce|antipasto)$/.test(w)&&i>0&&!(/^(?:nel|nei|tra|fra|come|per|x|pranzo|cena|sera|stasera|oggi|giorno|menu|mezzogiorno)$/.test(W[i-1]??'')||[',',';',':'].includes(W[i-1]??'')||[',',';',':'].includes(W[i+1]??'')))continue
  // anche con una lettera sbagliata nei vocali («secodi», «contormi»): parole di almeno 5 lettere
  // 28/10 sera (chat di Luisa): «prima/seconda» non sono mai un sottomenu, nemmeno per sameSection: «Per tornare come prima scrivi
  // annulla» in fondo alla risposta del bot diventava l'ultimo sottomenu nominato (Primi) e l'«inserisci» seguente finiva nei Primi.
  if(NOT_SEC_W.has(w))continue
  const single=secs.filter(x=>words(x.name).length===1&&(sameSection(x.name,w)||(w.length>=5&&!PREP.has(w)&&!FILL.has(w)&&(lev1(plain(x.name),w)||lev1(plain(x.name).replace(/i$/,'o'),w)))))
  if(single.length){out.push({i,n:1,secId:single[0]!.id,word:single[0]!.name});continue}
  if(!COURSES.includes(w))continue
  // «nei primi» con un sottomenu «Primi piatti»: la prima parola basta se è l'unico del Menu
  const first=secs.filter(x=>words(x.name).length>1&&sameSection(words(x.name)[0]!,w))
  if(first.length===1){out.push({i,n:1,secId:first[0]!.id,word:first[0]!.name});continue}
  // portata che nel Menu non c'è: vale solo detta come sottomenu («nei dolci», «dolci:», a inizio frase), mai dentro un nome
  const prev=W[i-1]??'',next=W[i+1]??''
  if(i===0||[',',';',':'].includes(prev)||/^(?:nei|negli|nelle|tra|fra|come|per|i|gli|le|ai|agli|alle)$/.test(prev)||next===':')out.push({i,n:1,secId:null,word:w})}
 return out}
const SAUCE=new Set(['salsiccia','salsicce','tonno','salmone','pollo','polpo','calamari','seppie','gamberi','gamberoni','gamberetti','scampi','scamponi','astice','carne','pesce','polpette','vongole','cozze','funghi','porcini','speck','pancetta','guanciale','zucchine','melanzane','pomodoro','pomodorini','ragu','pesto','salmone'])
/** 30/10 sera (chat vere di Luisa «penne pomodoro salsiccia e melanzane» → «1», «penne salsiccia e melanzane»): un formato di pasta seguito solo da
 * ingredienti (nessun altro piatto) è un piatto solo, non un dubbio. */
const pastaDish=(name:string)=>{const ws=plain(name).split(' ').filter(Boolean);if(ws.length<3||!SHAPE.has(ws[0]!))return false
 const rest=ws.slice(1).filter(w=>!['e','ed','con','di','al','alla','allo','ai','agli','alle','del','della','dello','dei','degli','delle','in','a','o'].includes(w))
 return rest.length>0&&rest.every(w=>!SHAPE.has(w)&&!(HEAD.has(w)&&!SAUCE.has(w))&&(SAUCE.has(w)||foodish(w)))}
const SHAPE=new Set(['strozzapreti','cavatelli','pici','tonnarelli','maltagliati','garganelli','casarecce','caserecce','farfalle','ziti','calamarata','conchiglie','gnocchetti','fregola','malloreddus','tagliolini','spaghettoni','vermicelli','sedanini','scialatielli','mezzemaniche','pasta','spaghetti','linguine','tagliatelle','pappardelle','fettuccine','penne','pennette','fusilli','rigatoni','paccheri','tortellini','tortelloni','ravioli','gnocchi','orecchiette','trofie','bucatini','tortiglioni','maccheroni','risotto','riso'])
const isHead=(t:string[],k:number)=>HEAD.has(t[k]!)||(VEG.has(t[k]!)&&VEG_NEXT.test(t[k+1]??''))
/** Nomi dei piatti di un pezzo di testo: virgole/a capo dividono sempre; la «e» divide secondo dish-split.ts (lessico del locale,
 * locuzioni, indizi; 23/10), e nei vocali senza virgole un nuovo piatto comincia quando compare una parola che apre un piatto
 * («pasta alla carbonara linguine»). `ask`: i pezzi dubbi NON diventano nomi, tornano in `doubts` (si chiede «1 piatto o 2?»). */
export type SplitOpts={lexicon?:Lexicon|null,section?:string|null,ask?:boolean}
/** `guessed` (28/10 sera): almeno un confine tra piatti è stato indovinato da una parola che apre un piatto, senza virgola né a capo. */
export function splitNamesX(seg:Tok[],known:string[],o:SplitOpts={}):{names:string[],doubts:Doubt[],guessed:boolean}{
 const W=seg.map(x=>x.w),R=seg.map(x=>x.raw),lex:Lexicon={names:[...new Set([...known,...(o.lexicon?.names??[])])],rules:o.lexicon?.rules??[]}
 const out:string[]=[],doubts:Doubt[]=[],txt=(ix:number[])=>ix.map(x=>R[x]).join(' ').replace(/' /g,"'");let guessed=false
 // 30/10 (revisione): posizione del dubbio contata sui nomi che restano (i riempitivi «sono», «inserisci» poi spariscono)
 const atNow=()=>out.map(clean).filter(n=>!!n&&!SKIP.has(plain(n))).length
 // nei Contorni anche un ortaggio/contorno semplice apre un piatto nuovo («insalata funghi misti e peperoni» detto a voce)
 const ctn=isContorniSection(o.section),hd=(k:number)=>isHead(W,k)||(ctn&&isContornoWord(W[k]!))
 // 28/10 sera (chat di Luisa «impepata di cozze Fritto di anelli…  Scaloppine al vino bianco Nodino alla griglia»): una maiuscola a metà
 // pezzo dopo una parola piena in minuscolo (mai il Title Case «Insalata Mista») è il probabile inizio di un altro piatto. È solo un indizio: il confine risulta indovinato (`guessed`) e
 // l'elenco si fa confermare prima di scrivere.
 const capStart=(p:number[],j:number)=>j>0&&/^\p{Lu}\p{Ll}/u.test(R[p[j]!]??'')&&/^\p{Ll}/u.test(R[p[j-1]!]??'')&&!PREP.has(W[p[j-1]!]??'')&&!['e','ed','con','di','da','a','in'].includes(W[p[j-1]!]??'')
 const headCut=(p:number[])=>{for(const c of cuts(p))out.push(txt(c))}
 const cuts=(p:number[]):number[][]=>{const res:number[][]=[];let cut:number[]=[];for(let j=0;j<p.length;j++){const k=p[j]!
   // 28/10 sera (vocale «tagliata orata al forno e salsiccia»): due piatti che stanno in piedi da soli in fila = probabile confine (proposta)
   const sa=(x:number)=>isStandaloneWord(W[x]!),PART0=/^(?:fritt\w*|arrost\w*|grigliat\w*|bollit\w*|lessat\w*|impanat\w*|ripien\w*|gratinat\w*|saltat\w*|trifolat\w*|marinat\w*|affumicat\w*|stufat\w*|brasat\w*)$/,PART={test:(w:string)=>PART0.test(w)&&!(/^(?:fritt[oa]|grigliat[ao]|stufat[oa]|arrost[oa]|bollit[oa])$/.test(w)&&/^(?:di|misto|mista|misti|solo|sola|alla|al|della|del)$/.test(W[p[j+1]!]??''))} /* 29/10 (chat vera «parmigiana di melanzane fritto di anelli»): «fritto di/misto» apre un piatto */,OR=['o','oppure','od']
   if(OR.includes(W[p[j-1]!]??'')){/* «orata o branzino»: mai un confine */}
   // 30/10 sera (chat vera di Luisa «penne salsiccia con melanzane» → dubbio «Penne | Salsiccia con melanzane»): un formato di pasta da
   // solo non è un piatto, quello che segue è il suo condimento
   else if(cut.length===1&&j===1&&SHAPE.has(W[cut[0]!]!)&&SAUCE.has(W[k]!)){/* condimento della pasta */}
   else if(cut.length&&!PART.test(W[k]!)&&sa(k)&&cut.some(x=>sa(x)||hd(x))&&!PREP.has(W[p[j-1]!]??'')&&!['e','ed','con','di'].includes(W[p[j-1]!]??'')&&!known.some(n=>norm(n)===cut.map(x=>W[x]).concat(W[k]!).join(' '))){res.push(cut);cut=[];guessed=true}
   // 29/10: «… cacio e pepe la parmigiana»: un articolo seguito da una parola che apre un piatto apre un piatto nuovo
   else if(cut.length>=2&&/^(?:la|il|lo|le|i|gli)$/.test(W[k]!)&&p[j+1]!==undefined&&hd(p[j+1]!)&&!PREP.has(W[p[j-1]!]??'')&&!['e','ed','con','di','a','in','da'].includes(W[p[j-1]!]??'')&&cut.some(x=>hd(x))){res.push(cut);cut=[];guessed=true}
   else if(cut.length&&capStart(p,j)&&cut.some(x=>!FILL.has(W[x]!)&&!INSERT_V.test(W[x]!)&&!SKIP.has(W[x]!))){res.push(cut);cut=[];guessed=true}
   else if(cut.length&&!PART.test(W[k]!)&&hd(k)&&(cut.some(x=>hd(x))||cut.filter(x=>!FILL.has(W[x]!)&&!INSERT_V.test(W[x]!)&&!SKIP.has(W[x]!)&&!PREP.has(W[x]!)&&!/^(?:per|favore|allora|ok|ciao|buonasera|buongiorno|grazie|mille|poi|anche|metti|mettici|inserisci|aggiungi)$/.test(W[x]!)).length>=3)&&!PREP.has(W[p[j-1]!]??'')&&W[p[j-1]!]!=='e'&&W[p[j-1]!]!=='ed'&&W[p[j-1]!]!=='con'&&!known.some(n=>norm(n)===cut.map(x=>W[x]).concat(W[k]!).join(' '))){res.push(cut);cut=[];guessed=true}
   cut.push(k)}
  if(cut.length)res.push(cut);return res}
 // 29/10 (QA dal vivo «Merluzzo in umido Cotoletta di nodino lonza alla griglia con rucola e pomodori» → UN piatto): i confini indovinati
 // (maiuscola a metà, parola che apre un piatto) vengono PRIMA della «e» dubbia, che altrimenti teneva fermo tutto il pezzo.
 // 30/10 (chat vera di Luisa «I primi sono linguine al tonno, …, penne pomodoro salsiccia e melanzane» → proposta «Penne pomodoro»,
 // «Salsiccia», «Melanzane»): chi scrive le virgole le usa per dividere i piatti. Il pezzo fra due virgole resta UN piatto: i confini
 // indovinati non valgono. Se il pezzo sembra contenere più piatti, nel dubbio si chiede («1 piatto o 3?»), mai si indovina.
 const typedSep=seg.some(x=>x.raw===','||x.raw===';') // solo virgole/punto e virgola scritti: l'a capo no
 const flushPart=(ix:number[])=>{if(!ix.length)return
  if(typedSep){const g0=guessed,rs0=cuts(ix);guessed=g0
   // 30/10 (revisione: «pici cacio e pepe tonnarelli alla gricia» scritto come un piatto): un confine indovinato fra due virgole
   // non si scrive mai da solo, né diviso né unito: si chiede (o, se non si può chiedere, diventa una proposta da confermare).
   const rs=rs0
   if(rs.length>1){const one=clean(txt(ix)),parts=rs.flatMap(r=>{const Wr=r.map(k=>W[k]!);return splitPieces(Wr,{lexicon:lex,section:o.section??null},false).map(pc=>clean(txt(pc.ix.map(j=>r[j]!))))}).filter(Boolean)
    if(pastaDish(one)){out.push(one);return}
    if(o.ask&&one&&parts.length>1&&!SKIP.has(plain(one))){doubts.push({text:one,one,parts,at:atNow()});return}
    guessed=true;for(const pt of rs)out.push(clean(txt(pt)));return}
   flushOne(ix,true);return}
  const rs=cuts(ix);if(rs.length>1){for(const r of rs)flushOne(r);return};flushOne(ix)}
 const ctxS=()=>({lexicon:lex,section:o.section??null,commas:typedSep})
 const flushOne=(ix:number[],noCut=false)=>{if(!ix.length)return;const Wp=ix.map(k=>W[k]!)
  for(const pc of splitPieces(Wp,ctxS(),!!o.ask)){const abs=pc.ix.map(j=>ix[j]!)
   if(pc.doubt&&o.ask){const rd=doubtReadings(Wp,pc),one=clean(txt(rd.one.map(j=>ix[j]!))),parts=rd.parts.map(x=>clean(txt(x.map(j=>ix[j]!)))).filter(Boolean)
    if(pastaDish(one)){out.push(one);continue}
    if(one&&parts.length>1&&!SKIP.has(plain(one))){doubts.push({text:one,one,parts,at:atNow()});continue}}
   if(noCut)out.push(txt(abs));else headCut(abs)}}
 let cur:number[]=[]
 for(let k=0;k<W.length;k++){if(W[k]===','||W[k]===';'||W[k]===':'){flushPart(cur);cur=[];continue}cur.push(k)}
 flushPart(cur)
 // 29/10 (banco liste: 81 scritture dirette sbagliate su 1200): senza virgola, punto e virgola o a capo scritti, un elenco lungo
 // non si scrive mai subito: si propone («Ho capito così…») e serve il «sì». Lo spazio doppio è solo un indizio.
 // Rischiosi: lo spazio doppio usato come confine, oppure un nome di 4+ parole con dentro una parola che apre un piatto (o una maiuscola).
 {const typed=seg.some(x=>(x.w===','||x.w===';')&&x.raw!=='¦'),dbl=seg.some(x=>x.raw==='¦')
  const inner=out.map(clean).some(n=>{const ws=n.split(/\s+/),pw=ws.map(w=>plain(w));return ws.length>=4&&ws.some((w,i)=>i>0&&!PREP.has(pw[i-1]!)&&!['e','ed','con','di','o','a','in'].includes(pw[i-1]!)&&(HEAD.has(pw[i]!)||(/^\p{Lu}\p{Ll}/u.test(w)&&/^\p{Ll}/u.test(ws[i-1]!))))})
  const long=out.map(clean).some(n=>n.split(/\s+/).length>=8)
  if(!typed&&(dbl||inner||long))guessed=true}
 return{names:out.map(clean).filter(n=>!!n&&!SKIP.has(plain(n))),doubts,guessed}}
export function splitNames(seg:Tok[],known:string[],o:Omit<SplitOpts,'ask'>={}):string[]{return splitNamesX(seg,known,{...o,ask:false}).names}
const clean=(n:string)=>{let ws=n.replace(/\s+/g,' ').trim().split(' ').filter(Boolean)
 // «secodi inserisci orata»: un verbo d'inserimento dentro il nome = quello che c'è prima non è il piatto
 {const k=ws.map(w=>plain(w)).reduce((a,w,i)=>INSERT_V.test(w)?i:a,-1);if(k>=0)ws=ws.slice(k+1)}
 const fill=(x:string)=>FILL.has(plain(x))&&!/è/i.test(x) // 28/10 sera: «purè» non è il riempitivo «pure»
 while(ws.length&&fill(ws[0]!))ws.shift()
 while(ws.length&&(fill(ws[ws.length-1]!)||PREP.has(plain(ws[ws.length-1]!))))ws.pop()
 return ws.join(' ').replace(/' /g,"'").replace(/^l'\s*/i,'').trim()}

// 29/10 (banco liste): i pezzi dubbi tornano al loro posto nell'elenco, non in fondo
const inOrder=(names:string[],ds:{at?:number,names:string[]}[])=>{const out:string[]=[];for(let i=0;i<=names.length;i++){for(const d of ds)if((d.at??names.length)===i)out.push(...d.names);if(i<names.length)out.push(names[i]!)};return out}
export type InsertParse={lists:{secId:string|null,word:string,names:string[],doubts?:Doubt[]}[],loose:string[],guessed?:boolean}
/** Liste per sottomenu del testo (già tolte le parole del Menu): «nei primi inserisci A, B e C e nei secondi D», «inserisci A e B nei
 * primi», «primi: A, B; secondi: C». `loose` = nomi senza sottomenu detto. */
export function parseInsert(text:string,secs:SectionRef[],menus:{name:string}[],known:string[],so:{lexicon?:Lexicon|null,ask?:boolean}={}):InsertParse{
 const t=tokens(text),skip=menuSpans(t,menus),ms=mentions(t,secs,skip),W=t.map(x=>x.w)
 const keepTok=(k:number)=>!skip.has(k)&&!ms.some(m=>k>=m.i&&k<m.i+m.n)
 const seg=(a:number,b:number)=>{const ix:number[]=[];for(let k=a;k<b;k++)if(keepTok(k))ix.push(k);return ix.map(k=>t[k]!)}
 let guessed=false
 const namesOf=(x:Tok[],sec:string|null=null)=>{const r=splitNamesX(x,known,{lexicon:so.lexicon,section:sec,ask:false});if(r.guessed)guessed=true;return r.names}
 // 23/10: dentro un sottomenu i pezzi dubbi («funghi misti e peperoni» fuori dai Contorni) si chiedono (so.ask) invece di indovinarli
 const namesSec=(x:Tok[],m:Mention)=>{const r=splitNamesX(x,known,{lexicon:so.lexicon,section:m.word,ask:!!so.ask&&!!m.secId});if(r.guessed)guessed=true;return r}
 if(!ms.length){const loose=namesOf(seg(0,t.length));return{lists:[],loose,...(guessed?{guessed}:{})}}
 const verbBefore=t.slice(0,ms[0]!.i).some((x,k)=>!skip.has(k)&&INSERT_V.test(x.w)),before=verbBefore?namesOf(seg(0,ms[0]!.i)):[]
 // «inserisci A e B nei primi e C nei secondi»: i nomi stanno PRIMA del loro sottomenu (preposizione davanti alla parola).
 const prepBefore=(m:Mention)=>m.i>0&&/^(?:nei|negli|nelle|nel|nella|tra|fra|in|ai|agli|alle|al|alla|come|sotto|dentro)$/.test(W[m.i-1]!)||(m.i>1&&/^(?:i|gli|le)$/.test(W[m.i-1]!)&&/^(?:tra|fra|in)$/.test(W[m.i-2]!))
 const lists:InsertParse['lists']=[]
 const push=(m:Mention,names:string[],doubts:Doubt[]=[])=>{const l=lists.find(x=>x.secId===m.secId&&x.word===m.word);if(l){for(const n of names)if(!l.names.includes(n))l.names.push(n);if(doubts.length)l.doubts=[...(l.doubts??[]),...doubts]}else lists.push({secId:m.secId,word:m.word,names:[...names],...(doubts.length?{doubts:[...doubts]}:{})})}
 const pushSeg=(m:Mention,x:Tok[])=>{const r=namesSec(x,m);push(m,r.names,r.doubts)}
 if(before.length&&prepBefore(ms[0]!)){
  // stile «nomi → sottomenu»
  let start=0
  ms.forEach((m,j)=>{pushSeg(m,seg(start,m.i));start=m.i+m.n})
  // coda senza sottomenu dopo: «… nei secondi e anche C» → all'ultimo sottomenu detto
  pushSeg(ms[ms.length-1]!,seg(start,t.length))
  return{lists:lists.filter(l=>l.names.length||l.doubts?.length),loose:[],...(guessed?{guessed}:{})}}
 // stile «sottomenu → nomi»
 ms.forEach((m,j)=>{const end=j+1<ms.length?ms[j+1]!.i:t.length;pushSeg(m,seg(m.i+m.n,end))})
 // nomi prima del primo sottomenu senza preposizione davanti («carbonara e amatriciana primi»): restano senza sottomenu
 return{lists,loose:before,...(guessed?{guessed}:{})}}

// ---------- azioni ----------
type MenuInfo={menu:RuleMenu,secs:SectionRef[],items:MenuRef[]}
function findExisting(name:string,secId:string|null,items:MenuRef[]):MenuRef|null{
 const all=items.filter(r=>sameName(r.name,name));if(!all.length)return null
 const pick=(xs:MenuRef[])=>xs.find(r=>!r.hidden)??xs[0]??null
 return pick(all.filter(r=>r.sectionId===secId))??pick(all)}
// 29/10 (QA dal vivo «…con rucola e pomodori» → «rucola, e pomodori»: copiava la virgola di «Penne cremose con rucola, carne…»): solo parole intere
const accentize=(n:string,vocab:string[])=>{const acc=new Map(vocab.flatMap(v=>v.split(/[^\p{L}']+/u)).filter(w=>!!w&&plain(w)!==w.toLowerCase()).map(w=>[plain(w),w.toLowerCase()] as const));return n.split(' ').map(w=>acc.get(plain(w))??w).join(' ')}
// 28/10 sera (chat di Luisa «tagliolini» → «Fagiolini», «pancetta» → «paoletta»): il nome nuovo è quello scritto. Nessuna correzione dei
// refusi sul vocabolario del locale (che rinominava i piatti): solo abbreviazioni note, accenti del locale e iniziale maiuscola.
const newName=(said:string,vocab:string[])=>capW(accentize(expandAbbr(said).toLowerCase(),vocab))
/** Sottomenu del Menu adatto a un piatto senza sottomenu detto (portata dal nome). */
function courseSection(name:string,secs:SectionRef[]):SectionRef|null{const c=dishCourse(name);if(!c)return null;const f=secs.filter(s=>sameSection(s.name,c));return f.length===1?f[0]!:null}

export type InsertBuild={actions:MenuAction[],sections:RuleSection[],unknownSecs:{word:string,names:string[]}[],notPlaced:string[],touched:Set<string>,needsPrice:string[]}
/** Azioni dell'inserimento: omonimo → visibile (e disponibile), nuovo → creato a 0 € (prezzo fisso). Mai altri Menu, mai altri piatti. */
export function buildInsert(info:MenuInfo,parse:InsertParse,vocab:string[]):InsertBuild{
 const fixed=info.menu.pricing==='fisso',actions:MenuAction[]=[],sections:RuleSection[]=[],unknownSecs:InsertBuild['unknownSecs']=[],notPlaced:string[]=[],touched=new Set<string>(),needsPrice:string[]=[],newKeys=new Set<string>()
 const secOut=(s:SectionRef)=>{let x=sections.find(y=>y.secId===s.id);if(!x){x={secId:s.id,name:s.name,created:[],shown:[],already:[]};sections.push(x)}return x}
 const place=(name:string,sec:SectionRef|null)=>{
  const ex=findExisting(name,sec?.id??null,info.items)
  if(ex){if(touched.has(ex.id))return;touched.add(ex.id);const s=info.secs.find(z=>z.id===ex.sectionId)!;if(!s)return
   if(ex.hidden||ex.available===false){if(ex.hidden)actions.push({kind:'hidden',id:ex.id,value:false} as MenuAction);if(ex.available===false)actions.push({kind:'available',id:ex.id,value:true} as MenuAction);secOut(s).shown.push(ex.name)}
   else secOut(s).already.push(ex.name);return}
  const target=sec??courseSection(name,info.secs)??(info.secs.length===1?info.secs[0]!:null)
  if(!target){notPlaced.push(newName(name,vocab));return}
  const nm=newName(name,vocab),key=target.id+'|'+norm(nm);if(newKeys.has(key))return;newKeys.add(key)
  if(!fixed){needsPrice.push(nm);return}
  actions.push({kind:'create',sectionId:target.id,name:nm,price:0,description:null} as MenuAction);secOut(target).created.push(nm)}
 for(const l of parse.lists){if(!l.secId){const nm=l.names.map(n=>newName(n,vocab));const u=unknownSecs.find(x=>x.word===l.word);if(u)u.names.push(...nm);else unknownSecs.push({word:l.word,names:nm});continue}
  const s=info.secs.find(z=>z.id===l.secId)!;for(const n of l.names)place(n,s)}
 for(const n of parse.loose)place(n,null)
 return{actions,sections,unknownSecs,notPlaced,touched,needsPrice}}

/** Azioni dello svuotamento: ogni piatto del Menu ELIMINATO (anche i vecchi nascosti; tranne `keep`); sottomenu e Menu non si toccano mai. */
export function buildClear(info:MenuInfo,keep:Set<string>=new Set()):{actions:MenuAction[],names:string[]}{
 const all=info.items.filter(r=>!keep.has(r.id));return{actions:all.map(r=>({kind:'delete',id:r.id,soft:true}) as MenuAction),names:all.map(r=>r.name)}}

// ---------- turno intero ----------
export type RuleInput={text:string,menus:RuleMenu[],sections:SectionRef[],refs:MenuRef[],history:{role:string,text:string,at:number}[],
 /** risposta a una domanda della regola (Menu o nomi) */
 wait?:RuleWait|null,
 /** bozza di piatto in sospeso («In quale sottomenu metto X?») */
 draftName?:string|null,
 /** 23/10: lessico del locale (nomi attuali + storico + regole imparate) per la divisione con la «e» */
 lexicon?:Lexicon|null}
const infoOf=(m:RuleMenu,sections:SectionRef[],refs:MenuRef[]):MenuInfo=>({menu:m,secs:sections.filter(s=>s.menu===m.name),items:refs.filter(r=>r.menu===m.name)})
// 29/10 (chat vera di Luisa 10:47 «… strozzapreti ai 4 formaggi» → «Giorno o Cena?»): un numero DENTRO il nome non è un prezzo
const NAME_NUM=/\b\d+\s+(?:formaggi|stagioni|gusti|cereali|salumi|sapori|carni|verdure|pomodori|pepi|pz|pezzi|cl|ml|gr|g)\b/g
const hasDigits=(p:string)=>/\d/.test(p.replace(NAME_NUM,' '))
/** Indice (nelle parole) dove comincia la parte «inserisci» di un messaggio che svuota e inserisce insieme. */
function splitClearInsert(text:string,secNames:string[]):{clear:string,insert:string}{const ws=text.split(/(\s+)/),flat=ws.map(w=>plain(w))
 // si divide solo davanti a un verbo d'inserimento («… e nei primi inserisci …», «togli tutto e metti …»): mai su una parola di sottomenu
 // da sola («elimina tutti i primi» resta un comando su un sottomenu, non lo svuotamento del Menu)
 let v=-1;for(let i=0;i<ws.length;i++){const w=flat[i]!;if(w&&INSERT_V.test(w)){v=i;break}}
 if(v<0)return{clear:text,insert:''}
 const isSec=(w:string)=>COURSES.includes(w)||secNames.some(s=>plain(s).split(' ').length===1&&sameSection(s,w))
 const prevWord=(i:number)=>{let k=i-1;while(k>=0&&!flat[k]!.trim())k--;return k}
 let c=v,k=prevWord(c);if(k>=0&&isSec(flat[k]!)){c=k;let j=prevWord(c);while(j>=0&&PREP.has(flat[j]!)){c=j;j=prevWord(c)}}
 return{clear:ws.slice(0,c).join(''),insert:ws.slice(c).join('')}}

/** Il turno della regola: null = non è la regola (il messaggio va avanti come prima). */
export function ruleTurn(o:RuleInput):RuleResult|null{
 const text0=politeStrip(fixMealWords(shorthand(o.text.replace(/[🎤]/gu,' ')))).trim();if(!plain(text0))return null
 // 28/10 sera (audit): «posso aggiungere…», «come faccio a inserire…», «il completo costa 20 vero», «volevo… ma non so come» sono
 // domande o racconti, mai comandi: niente scrittura dalla regola (risponde il modello). Le attese in corso restano sotto.
 if(!o.wait&&HEDGE.test(plain(text0)))return null
 // 28/10 sera (verifica: «inserisci lasagna e svuota i secondi» → nomi spazzatura e Contorni eliminati): inserire e POI togliere nello
 // stesso messaggio non si indovina
 if(!o.wait&&/\b(?:inser\w*|aggiung\w*)\b.*\b(?:svuot\w*|togli\w*|elimin\w*|cancell\w*|lev[ai]\w*)\b/.test(plain(text0)))return{kind:'info',text:'Una cosa alla volta: non ho cambiato nulla. Scrivimi prima cosa togliere (per esempio «elimina i secondi del menu cena»), poi cosa inserire.'}
 // 28/10 sera (prova dal vivo: «c'è la carbonara nel menu cena?» → «Cosa vuoi cambiare?»): domanda sulla presenza di un piatto, risposta
 // dal menu (sola lettura). Solo per un nome di piatto, mai per un sottomenu («ci sono i primi?» resta al modello).
 // 30/10 sera (replay dal vivo della mattina del 30/10: «No» senza niente in sospeso → il modello ha annullato i Secondi appena scritti): un «no»
 // da solo non cambia mai niente
 if(!o.wait&&/^(?:no|nono|no no|no grazie|non|niente|no niente)$/.test(plain(text0)))return{kind:'info',text:'Ok, non ho cambiato niente. Se vuoi tornare indietro sull’ultima modifica scrivi *annulla*.'}
 if(!o.wait){const pr=presenceAnswer(text0,o);if(pr)return pr} // 24/10: refusi del pasto e «da 12 …»
 // 23/10 (chat Luisa): «menu pranzo da 12 (euro)» = il Menu, non un prezzo: si toglie «da 12 euro» prima di leggere il comando.
 const text=o.wait?.kind==='menu'?text0:stripMenuPrice(text0,o.menus)||text0,p=plain(text)
 const allSecNames=[...new Set(o.sections.map(s=>s.name))]
 const vocab=o.refs.map(r=>r.name)
 // 1) risposta alla domanda della regola
 if(o.wait?.kind==='menu'){const opts=o.menus.filter(m=>o.wait!.kind==='menu'&&(o.wait as any).options.includes(m.id)),num=p.match(/^(?:il |la |nel |numero )?(\d)$/)
  const part=opts.filter(m=>plain(m.name).split(' ').some(x=>x.length>=4&&x!=='menu'&&p.split(' ').includes(x)))
  const hit=num?opts[Number(num[1])-1]:menusIn(text,opts).length===1?menusIn(text,opts)[0]:part.length===1?part[0]:(()=>{const m=menusIn(text,o.menus);return m.length===1?m[0]:undefined})()
  // 28/10 sera (audit): vale come risposta solo un messaggio breve (nome del Menu, numero, «quello della sera»); un comando completo
  // («elimina il menu cena», «nel menu cena nei secondi inserisci tagliata») è un messaggio nuovo e la domanda decade.
  const tq=stripMenuPrice(text,o.menus)||text,pq=plain(tq),tk=tokens(tq),sk=menuSpans(tk,o.menus),extra=tk.filter((x,i)=>!sk.has(i)&&!PREP.has(x.w)&&!FILL.has(x.w)&&![',',';',':'].includes(x.w)&&!/^(?:menu|quello|quella|il|la|del|della|di|si|ok|allora|nel|numero|euro)$/.test(x.w))
  const command=CLEAR_V.test(pq)||INSERT_V.test(pq)||OTHER.test(pq)||/\?/.test(text)||extra.length>1
  if(hit&&!command){if((o.wait as any).del)return delMenuResult(hit,o);const sc=sectionClearParse(stripMenuPrice(o.wait.text,o.menus),o);return sc?runSectionClear(hit,sc,o):runOn(hit,o.wait.text,o,true)}
  if(!hit&&!command&&(COURTESY.test(p)||!p)){const ms=opts.length?opts:o.menus;return{kind:'ask',question:'Dimmi quale Menu: '+orList(ms.map(m=>mLabel(m.name)))+'?',wait:o.wait}}
  if(command)return ruleTurn({...o,wait:null})
  return null}
 if(o.wait?.kind==='swap')return swapAnswer(o,o.wait as SwapWait)
 if(o.wait?.kind==='names'){const w=o.wait,m=o.menus.find(x=>x.id===w.menuId),s=o.sections.find(x=>x.id===w.secId)
  // 28/10 sera (audit): cortesie/attese = la richiesta resta aperta; ripensamento subito dopo lo svuotamento = si spiega «annulla»
  if(m&&s&&(COURTESY.test(p)||(!p&&/[👍👌🙏]/u.test(text))))return{kind:'ask',question:'Ok! Quando vuoi scrivimi i piatti nuovi per i *'+s.name+'* del '+mLabel(m.name)+', per esempio «'+exampleFor(s.name)+'».',wait:w}
  {const pr=m&&s?presenceAnswer(text0,o):null;if(pr&&pr.kind==='info')return{kind:'ask',question:pr.text,wait:w}}
  if(m&&s&&w.ctx&&/^(?:anzi|scusa intendevo|intendevo|ho sbagliato menu|volevo dire)\b/.test(p))return{kind:'ask',question:'Ho già svuotato i *'+s.name+'* del '+mLabel(m.name)+'. Per rimetterli com’erano scrivi *annulla* (entro 10 minuti), poi dimmi il Menu giusto.',wait:w}
  if(m&&s&&w.ctx&&!INSERT_V.test(p)&&!CLEAR_V.test(p)&&!OTHER.test(p)&&!/\b(?:an+ul+\w*|ripristin\w*|rimett\w*)\b/.test(p)&&p.split(' ').length<=5&&NOT_DISH.test(p)&&!REGRET.test(p))return{kind:'ask',question:'Ok. Quando vuoi scrivimi i piatti nuovi per i *'+s.name+'* del '+mLabel(m.name)+', per esempio «'+exampleFor(s.name)+'». Se hai sbagliato scrivi *annulla*.',wait:w}
  if(m&&s&&w.ctx&&REGRET.test(p))return{kind:'ask',question:'Adesso i *'+s.name+'* del '+mLabel(m.name)+' sono vuoti. Per rimettere i piatti di prima scrivi *annulla* (entro 10 minuti), oppure scrivimi i piatti nuovi.',wait:w}
  // 28/10 sera (chat di Luisa): vale solo per QUEL Menu (un altro Menu detto = messaggio nuovo) e, se è il contesto di un sottomenu appena
  // svuotato, solo per un elenco di piatti (un altro comando senza «inserisci» non diventa un piatto).
  // 28/10 sera (verifica: «inserisci pescato del giorno» finiva nel Menu Giorno): un altro Menu conta solo detto davvero («nel menu …», «a pranzo»)
  const explicitM=/\bmen[uù]\b|^(?:a|per|nel|del)\s+(?:pranzo|cena)\b|\b(?:a|per)\s+(?:pranzo|cena|mezzogiorno)\b|\bstasera\b/i.test(text0)
  const said=explicitM?menusIn(text0,o.menus):[],otherMenu=said.length>0&&!said.some(x=>x.id===w.menuId),otherCmd=!!w.ctx&&!INSERT_V.test(p)&&CTX_OTHER.test(p)
  if(m&&s&&!otherMenu&&!otherCmd&&!OTHER.test(p)&&!hasDigits(p)&&!CLEAR_V.test(p)&&!/\?/.test(text)){const info=infoOf(m,o.sections,o.refs),toks=tokens(text),sk=explicitM?menuSpans(toks,o.menus):new Set<number>(),ms=mentions(toks,info.secs,sk)
   // 23/10 (chat Luisa «Lasagna strozzapreti con Zola e pistacchio  orecchiette con zucca»): virgole, doppio spazio e parole che aprono un
   // piatto dividono; un pezzo con la «e» dubbia si chiede («1 piatto o 2?»), gli altri si scrivono subito. Un sottomenu detto vale.
   // 28/10 sera: un confine indovinato (senza virgola) = proposta da confermare, nessuna scrittura.
   // un sottomenu detto che in questo Menu non c'è («nei dolci» nel Menu Cena): messaggio nuovo, mai nel sottomenu del contesto
   const rearm=(r:RuleResult|null):RuleResult|null=>{if(!r)return null;if(w.ctx&&r.kind==='apply'&&!r.ask)return{...r,ask:{question:'Cosa inserisco nei *'+s.name+'* del '+mLabel(m.name)+'?',wait:{...w,again:true} as RuleWait,silent:true}};return r}
   // dopo un primo inserimento il contesto resta, ma un piatto che per portata va chiaramente in un altro sottomenu non ci finisce in silenzio
   const elsewhere=(names:string[])=>!!(w as any).again&&names.some(n=>{const c=courseSection(n,info.secs);return !!c&&c.id!==s.id&&!findExisting(n,null,info.items)})
   if(!ms.some(x=>!x.secId)){let out:RuleResult|null=null
    if(ms.some(x=>x.secId)){const ip=parseInsert(text,info.secs,o.menus,vocab,{lexicon:o.lexicon,ask:true});if(ip.lists.length||ip.loose.length)out=applyResult(info,{lists:[...ip.lists,...(ip.loose.length?[{secId:s.id,word:s.name,names:ip.loose}]:[])],loose:[],...(ip.guessed?{guessed:true}:{})},null,vocab,text,o.lexicon??null)}
    else{const r=splitNamesX(toks.filter((x,i)=>!sk.has(i)),vocab,{lexicon:o.lexicon,section:s.name,ask:true})
     if((r.names.length||r.doubts.length)&&!elsewhere(r.names))out=applyResult(info,{lists:[{secId:s.id,word:s.name,names:r.names,...(r.doubts.length?{doubts:r.doubts}:{})}],loose:[],...(r.guessed?{guessed:true}:{})},null,vocab,text,o.lexicon??null)}
    if(out)return rearm(out)}}
  // non è la risposta (un altro comando, un altro Menu): si legge come un messaggio nuovo
  return ruleTurn({...o,wait:null})}
 // 23/10 sera: risposta alla proposta «Ho capito così …: • A • B — Va bene?». «sì» = applica; una correzione («funghi misti e peperoni sono
 // due piatti», «pasta e fagioli è un piatto solo») o un elenco nuovo = applicati sulla proposta; «no/annulla» = niente.
 if(o.wait?.kind==='propose'){const w=o.wait,m=o.menus.find(x=>x.id===w.menuId);if(!m)return null
  const info=infoOf(m,o.sections,o.refs),pp=plain(text),one=w.lists.length===1?info.secs.find(x=>x.id===w.lists[0]!.secId):undefined
  // 30/10 sera (replay delle chat vere: Luisa non risponde «sì» alla proposta e passa subito al sottomenu dopo → ogni proposta cadeva e a fine
  // serata non era scritto niente): un comando nuovo si esegue e la proposta in attesa RESTA, ripetuta; un elenco nuovo si unisce a lei.
  const LEAD='*Attenzione*: questi piatti che mi hai mandato prima NON li ho ancora scritti:'
  const carry=(r:RuleResult|null):RuleResult|null=>{if(!r)return null
   const secOf=(a:MenuAction)=>{const id=(a as any).id,it=id?o.refs.find(x=>x.id===id):undefined;return (it?.sectionId??(a as any).sectionId??null) as string|null}
   if(r.kind==='apply'){const touched=new Set(r.actions.map(secOf).filter((x):x is string=>!!x)),lists=w.lists.filter(l=>!touched.has(l.secId)&&l.names.length)
    if(!lists.length)return r
    const ctxSec=r.ask?.wait.kind==='names'&&(r.ask.wait as any).ctx&&info.secs.some(x=>x.id===(r.ask!.wait as any).secId)?(r.ask.wait as any).secId as string:undefined
    const rp=reProposal(info,{clearIds:w.clearIds.filter(id=>!r.actions.some(a=>(a as any).id===id)),doubts:(w.doubts??[]).filter(d=>!touched.has(d.secId))},lists,LEAD)
    if(rp.kind!=='ask')return r
    return{...r,ask:{question:rp.question,wait:{...(rp.wait as any),...(ctxSec&&rp.wait.kind==='propose'?{ctxSec}:{})}}}}
   if(r.kind==='ask'&&r.wait.kind==='propose'&&r.wait.menuId===w.menuId){const nw=r.wait,newSecs=new Set(nw.lists.map(l=>l.secId))
    const lists=[...w.lists.filter(l=>!newSecs.has(l.secId)),...nw.lists],doubts=[...(w.doubts??[]).filter(d=>!newSecs.has(d.secId)),...(nw.doubts??[])]
    const rp=reProposal(info,{clearIds:[...new Set([...w.clearIds,...nw.clearIds])],doubts},lists,'Non ho ancora scritto niente. Ho unito tutto in una proposta:')
    return rp.kind==='ask'&&rp.wait.kind==='propose'&&nw.ctxSec?{...rp,wait:{...rp.wait,ctxSec:nw.ctxSec}}:rp}
   // «elimina i primi» con i Primi già vuoti nel menu (erano solo nella proposta): li sta rifacendo; il resto della proposta resta
   if(r.kind==='ask'&&r.wait.kind==='names'&&(r.wait as any).ctx&&info.secs.some(x=>x.id===(r.wait as any).secId)){const sid=(r.wait as any).secId as string,lists=w.lists.filter(l=>l.secId!==sid&&l.names.length)
    if(!lists.length)return r
    const rp=reProposal(info,{clearIds:w.clearIds,doubts:(w.doubts??[]).filter(d=>d.secId!==sid)},lists,LEAD)
    return rp.kind==='ask'&&rp.wait.kind==='propose'?{kind:'ask',question:r.question+'\n\n'+rp.question,wait:{...rp.wait,ctxSec:sid}}:r}
   if(r.kind==='ask'&&r.wait.kind==='names'){const rp=reProposal(info,w,w.lists,LEAD);return rp.kind==='ask'?{...rp,question:r.question+'\n\n'+rp.question}:r}
   if(r.kind==='info'){const rp=reProposal(info,w,w.lists,LEAD);return rp.kind==='ask'?{...rp,question:r.text+'\n\n'+rp.question,...(r.learn?{learn:r.learn}:{})}:r}
   return r}
  // «inserisci …» senza sottomenu dopo aver svuotato un sottomenu mentre la proposta aspettava: va nel sottomenu svuotato
  if(w.ctxSec&&INSERT_V.test(pp)&&!CLEAR_V.test(pp)){const tk=tokens(text),hasSec=mentions(tk,info.secs,menuSpans(tk,o.menus)).some(x=>x.secId)
   if(!hasSec&&!menusIn(text0,o.menus).some(x=>x.id!==m.id))return carry(ruleTurn({...o,wait:{kind:'names',menuId:m.id,secId:w.ctxSec,ctx:true}}))}
  const namesOf=(t:string,sec:SectionRef)=>{const toks=tokens(t),sk=menuSpans(toks,o.menus);return splitNamesX(toks.filter((x,i)=>!sk.has(i)),vocab,{lexicon:o.lexicon,section:sec.name,ask:false})}
  // 30/10 (revisione): un elenco riscritto mentre la proposta aspetta non indovina i pezzi dubbi: restano interi e si chiedono
  const namesOfD=(t:string,sec:SectionRef)=>{const toks=tokens(t),sk=menuSpans(toks,o.menus),r=splitNamesX(toks.filter((x,i)=>!sk.has(i)),vocab,{lexicon:o.lexicon,section:sec.name,ask:true}),ds:PropDoubt[]=[]
   const names=inOrder(r.names.map(n=>newName(n,vocab)),r.doubts.map(d=>{const one=newName(d.one,vocab),g=guessNames(d,sec.name,o.lexicon??null),parts=(g.length>1?g:d.parts).map(n=>newName(n,vocab));if(parts.length>1)ds.push({secId:sec.id,one,parts});return{at:d.at,names:[one]}}))
   return{names,doubts:ds,guessed:r.guessed}}
  // 0) 30/10: dubbio aperto («Un dubbio: Fagiolini e patate è un piatto solo o sono due?»): «1/insieme» o «2/separati» lo risolve; finiti i
  // dubbi si scrive (la risposta vale come conferma dell'elenco mostrato). Si impara la risposta. «sì» da solo non basta: si richiede.
  if(w.doubts?.length&&/^(?:no\s+)?(?:sono\s+)?(\d|due|tre|quattro)(?:\s+piatti)?$/.test(pp)){const n=({due:2,tre:3,quattro:4} as Record<string,number>)[pp.replace(/^no\s+|^sono\s+|\s+piatti$/g,'').replace(/^sono\s+/,'')]??Number(pp.replace(/\D/g,''));if(n!==1&&n!==w.doubts[0]!.parts.length)return reProposal(info,w,w.lists,'Non ho ancora scritto niente.')}
  if(w.doubts?.length){const d=w.doubts[0]!
   // 30/10 (revisione 2): «i contorni sono separati», «fagiolini e patate insieme», «è un contorno solo» sono risposte al dubbio
   const KIND='(?:piatt[oi]|contorn[oi]|prim[oi]|second[oi]|dolc[ei]|antipast[oi])'
   const pa=pp.replace(new RegExp('^(?:(?:i|gli|le) )?'+KIND+' (?:sono|e) '),'').replace(new RegExp('^'+plain(d.one).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+' (?:sono |e |vanno |va )?'),'')
   // 30/10 sera (revisione): «2 contorni», «sono 2 contorni separati», «uno grazie» rispondono al dubbio
   const mN=pa.match(new RegExp('^(?:no\\s+)?(?:sono\\s+)?(\\d|uno|due|tre|quattro)(?:\\s+(?:piatti|'+KIND+'))?(?:\\s+(?:separat\\w*|divers\\w*|distint\\w*|divis\\w*))?(?:\\s+(?:grazie|per favore))?$')),nN=mN?(({uno:1,due:2,tre:3,quattro:4} as Record<string,number>)[mN[1]!]??Number(mN[1])):0
   if(mN&&nN!==1&&nN!==d.parts.length)return reProposal(info,w,w.lists,'Non ho ancora scritto niente.')
   const ans=(mN?(nN===1?'one':'split'):null)??doubtAnswer(text)??doubtAnswer(pa)??(/^(?:separat\w*|divis\w*|a parte|sono separati|sono due piatti|due piatti diversi|due piatti|piatti separati)$/.test(pa)?'split':new RegExp('^(?:insieme|unit[io]|e un piatto solo|un piatto|piatto solo|uno|(?:e )?un(?: solo)? '+KIND+'(?: solo)?|(?:e )?un '+KIND+' unico)$').test(pa)?'one':null)
   if(ans){const lists=resolveDoubt(w.lists,d,ans),rest=w.doubts.slice(1),learn=[ruleFromAnswer(d.one,d.parts,ans)]
    if(rest.length)return{...reProposal(info,{...w,doubts:rest},lists,'Ok.'),learn} as RuleResult
    const r=applyProposal(info,w,lists,vocab);return{...r,learn} as RuleResult}
  }
  // 1) correzione della divisione («X e Y sono due piatti», «… è un piatto solo»), anche dopo un «no»
  const corr=parseCorrection(text)
  if(corr){const ph=plain(corr.phrase);let hit=false
   const lists=w.lists.map(l=>{let names=[...l.names]
    if(corr.kind==='split'){names=names.flatMap(n=>{if(plain(n)!==ph&&!plain(n).includes(ph))return[n];hit=true;const parts=corr.phrase.split(/\s+(?:e|ed)\s+/i).map(x=>x.trim()).filter(Boolean);return parts.length>1?parts.map(x=>newName(x,vocab)):[n]})}
    else{if(names.some(n=>plain(n)===ph))hit=true;else for(let i=0;i+1<names.length;i++){if(plain(names[i]!+' e '+names[i+1]!)===ph){names.splice(i,2,newName(corr.phrase,vocab));hit=true;break}}}
    // la proposta era già così (già divisa / già unita): vale come conferma, si applica com'è
    if(corr.kind==='split'&&!hit){const parts=corr.phrase.split(/\s+(?:e|ed)\s+/i).map(x=>plain(x));for(let i=0;i+parts.length<=names.length;i++)if(parts.every((x,k)=>plain(names[i+k]!)===x)){hit=true;break}}
    return{...l,names}})
   // 30/10 (revisione): la correzione chiude solo il suo pezzo; un altro dubbio aperto si chiede ancora, niente scritto
   const rem=(w.doubts??[]).filter(d=>plain(d.one)!==ph&&lists.some(l=>l.secId===d.secId&&l.names.some(n=>plain(n)===plain(d.one))))
   if(hit&&rem.length){const parts=corr.phrase.split(/\s+(?:e|ed)\s+/i).map(x=>x.trim()).filter(Boolean);return{...reProposal(info,{...w,doubts:rem},lists,'Ok.'),learn:parts.length>1?[ruleFromAnswer(corr.phrase,parts,corr.kind==='split'?'split':'one')]:[]} as RuleResult}
   if(hit){const parts=corr.phrase.split(/\s+(?:e|ed)\s+/i).map(x=>x.trim()).filter(Boolean),r=applyProposal(info,w,lists,vocab),learn=parts.length>1?[ruleFromAnswer(corr.phrase,parts,corr.kind==='split'?'split':'one')]:[];return r.kind==='apply'?{...r,learn}:{...r,learn} as RuleResult}}
  // 2) «no sono 3: a, b, c» / «no, a, b, c» = l'elenco giusto
  {const mm=text.match(/^\s*no\b[^,:]*?(?:sono\s+\w+\s*)?[:,]\s*(.+)$/i);if(mm&&/,/.test(mm[1]!)&&one){const r=namesOfD(mm[1]!,one)
   if(r.names.length&&!r.guessed&&!r.names.some(n=>NOT_DISH.test(plain(n))))return r.doubts.length?reProposal(info,{...w,doubts:r.doubts},[{secId:one.id,names:r.names}],'Ho capito così:'):applyProposal(info,w,[{secId:one.id,names:r.names}],vocab)}}
  // 3) «rigatoni al sugo no», «no i rigatoni», «senza i rigatoni», «togli i rigatoni»: tolti dalla proposta, nuova proposta
  {const mm=pp.match(/^(?:(?:no|senza|togli|leva|tranne)\s+(?:il |lo |la |l |i |gli |le )?(.+?)|(.+?)\s+no)$/);const said=(mm?.[1]??mm?.[2])?.trim()
   if(said&&!/^(?:grazie|aspetta|non|niente|nulla|tutto|va bene)$/.test(said)){let hit=false;const lists=w.lists.map(l=>({...l,names:l.names.filter(n=>{const x=sameName(n,said)||plain(n)===said||plain(n).startsWith(said+' ');if(x)hit=true;return !x})})).filter(l=>l.names.length)
    if(hit)return lists.length?reProposal(info,w,lists,'Ok, tolto. Adesso è così:'):{kind:'info',text:'Ok, non scrivo niente.'}}}
  if(/^(?:no|annulla|lascia (?:stare|perdere)|niente|no grazie|non (?:farlo|fare niente)|anzi no)\b/.test(pp)&&!INSERT_V.test(pp))return{kind:'info',text:'Ok, non ho cambiato nulla.'}
  // 4) «sì» = applica. «sì ma…», «sì, metti anche…» = non si indovina: niente scritto, la proposta resta
  const yes=isAffirmative(text)||/^(?:s[iì]+|ok|okay|va bene|esatto|esattamente|giusto|perfetto|certo|confermo|d accordo)\b/.test(pp)
  const pq=pp.replace(/^(?:s[iì]+|ok|okay)\b/,''),more=/\b(?:ma|pero|tranne|invece|anche|togli\w*|senza|manca|oltre|no|non)\b/.test(pq)||/\b(?:metti|aggiungi|inserisci|mettici)\s+(?:anche\s+)?(?:il|la|lo|l|i|gli|le|un|una|dei|delle)\b/.test(pq)
  // 30/10 (revisione: «sì scrivi», «ok va bene così» col dubbio aperto scrivevano unito): col dubbio aperto il «sì» non basta
  if(yes&&w.doubts?.length&&pp.split(' ').length<=6)return reProposal(info,w,w.lists,'Non ho ancora scritto niente: prima dimmi questo.')
  if(yes&&!more&&pp.split(' ').length<=6)return applyProposal(info,w,w.lists,vocab)
  if(yes&&more)return reProposal(info,w,w.lists,'Non ho ancora scritto niente: con un «sì» scrivo esattamente questi.')
  // 5) un nuovo «inserisci …» per lo stesso sottomenu mentre la proposta aspetta: si uniscono, nessuno si perde
  if(one&&INSERT_V.test(pp)&&!CLEAR_V.test(pp)){const said=menusIn(text0,o.menus),toks=tokens(text),ms=mentions(toks,info.secs,menuSpans(toks,o.menus))
   if((!said.length||said.some(x=>x.id===m.id))&&!ms.some(x=>x.secId!==one.id)){const r=namesOfD(text,one);if(r.names.length&&!r.names.some(n=>NOT_DISH.test(plain(n)))){const names=[...w.lists[0]!.names];for(const n of r.names){const k=names.findIndex(y=>plain(y)===plain(n)||sameName(y,n));if(k>=0)names[k]=n;else names.push(n)} // 30/10 sera: lo stesso piatto riscritto sostituisce
     return reProposal(info,{...w,doubts:[...(w.doubts??[]),...r.doubts]},[{secId:one.id,names}],'Ho aggiunto alla proposta. Adesso è così:')}}}
  // 5b) 30/10 (chat vera di Luisa 10:32: «I secondi sono …» mentre i Primi aspettavano il «sì» → secondi ignorati): un elenco per un ALTRO
  // sottomenu dello stesso Menu, senza svuotare, si unisce alla proposta. Nessuno dei due si perde; una risposta conferma tutto.
  if(!CLEAR_V.test(pp)&&!hasDigits(pp)&&!/\?/.test(text)){const said=menusIn(text0,o.menus)
   if(!said.length||said.some(x=>x.id===m.id)){const ip=parseInsert(text,info.secs,o.menus,vocab,{lexicon:o.lexicon,ask:true})
    const add=ip.lists.filter(l=>l.secId&&(l.names.length||l.doubts?.length))
    const sameOnly=add.every(l=>w.lists.some(x=>x.secId===l.secId)),also=/\banche\b/.test(pp)
    // 30/10 (revisione 2: «i contorni sono giusti» scriveva «Giusti»): ogni nome nuovo deve essere cibo
    const allNames=add.flatMap(l=>[...l.names,...(l.doubts??[]).map(d=>d.one)]),foodOk=allNames.every(n=>!!findExisting(n,null,info.items)||foodish(n,vocab))
    // stesso sottomenu: solo «i contorni sono …» (elenco nuovo) o «… anche …» (si aggiunge); «inserisci» l'ha già visto il passo 5
    if(add.length&&foodOk&&!ip.loose.length&&ip.lists.every(l=>l.secId)&&(!sameOnly||(/\bsono\b/.test(pp)&&!INSERT_V.test(pp)))&&![...add.flatMap(l=>[...l.names,...(l.doubts??[]).map(d=>d.one)])].some(n=>NOT_DISH.test(plain(n)))){
     const lists=w.lists.map(l=>({...l,names:[...l.names]})),repl=also?new Set<string>():new Set(add.map(l=>l.secId!).filter(id=>w.lists.some(x=>x.secId===id)))
     for(const l of lists)if(repl.has(l.secId))l.names=[]
     const doubts=(w.doubts??[]).filter(d=>!repl.has(d.secId))
     for(const l of add){const ds=(l.doubts??[]).map(d=>{const one=newName(d.one,vocab),g=guessNames(d,info.secs.find(x=>x.id===l.secId)?.name??null,o.lexicon??null),parts=(g.length>1?g:d.parts).map(n=>newName(n,vocab));if(parts.length>1)doubts.push({secId:l.secId!,one,parts});return{at:d.at,names:[one]}})
      const names=inOrder(l.names.map(n=>newName(n,vocab)),ds),ex=lists.find(x=>x.secId===l.secId)
      if(ex){for(const n of names){const k=ex.names.findIndex(y=>plain(y)===plain(n)||sameName(y,n));if(k>=0)ex.names[k]=n;else ex.names.push(n)}}else lists.push({secId:l.secId!,names})}
     return reProposal(info,{...w,doubts},lists.filter(l=>l.names.length),repl.size?'Non ho ancora scritto niente. Ho aggiornato la proposta:':'Non ho ancora scritto niente. Ho unito tutto in una proposta:')}}}
  // 6) un altro comando: la proposta decade, il messaggio si legge come nuovo
  if(CLEAR_V.test(pp)||INSERT_V.test(pp)||sectionClearParse(text,o))return carry(ruleTurn({...o,wait:null}))
  // 30/10 (decisione Manuel «qualsiasi dubbio si chiede»; prima «Non ho ancora scritto niente» e il messaggio si perdeva): un messaggio per
  // un ALTRO Menu o con dei prezzi non risponde alla proposta: si legge come messaggio nuovo e il server dice quale proposta NON è scritta.
  {const said=menusIn(text0,o.menus),short=!!w.doubts?.length&&pp.split(' ').length<=6&&(pp.match(/\d+/g)??[]).length===1
   if((said.length&&!said.some(x=>x.id===m.id))||(hasDigits(pp)&&!/^\W*\d+\W*$/.test(text)&&!short))return carry(ruleTurn({...o,wait:null}))
   // 30/10 sera (chat vera di Luisa 18:47 «Menù cena» con la proposta del Menu Cena aperta → proposta persa, «Cosa vuoi cambiare?»): solo
   // il nome dello stesso Menu = la proposta resta e si rimostra
   if(said.length===1&&said[0]!.id===m.id){const tk=tokens(text0),sk=menuSpans(tk,o.menus),rest=tk.filter((x,i)=>!sk.has(i)&&!PREP.has(x.w)&&!FILL.has(x.w)&&![',',';',':','?','!'].includes(x.w)&&!/^(?:menu|il|la|del|di|ok|allora|si|e|per|quello|quella|stasera|cena|pranzo|mandami|manda|stampa|pdf|da|stampare)$/.test(x.w))
    if(!rest.length&&!CLEAR_V.test(pp)&&!INSERT_V.test(pp))return reProposal(info,w,w.lists,'Non ho ancora scritto niente: i piatti del '+mLabel(m.name)+' aspettano la tua risposta.')}}
  // «nei secondi», «sono secondi»: la proposta va in quel sottomenu (si rimostra, niente scritto); più sottomenu detti = si rispiega
  if(one){const tk=tokens(text),sk=menuSpans(tk,o.menus),ms=mentions(tk,info.secs,sk).filter(x=>x.secId),ids=[...new Set(ms.map(x=>x.secId!))]
   const rest=tk.filter((x,i)=>!sk.has(i)&&!ms.some(m=>i>=m.i&&i<m.i+m.n)&&!PREP.has(x.w)&&!FILL.has(x.w)&&!/^(?:sono|e|in|nei|negli|nelle|mettili|mettile|spostali|vanno|va|no|non|ma|li|le|i|gli)$/.test(x.w))
   if(ids.length===1&&ids[0]!==one.id&&!rest.length)return reProposal(info,{...w,doubts:w.doubts?.map(d=>({...d,secId:ids[0]!}))},[{secId:ids[0]!,names:w.lists[0]!.names}],'Ok, li sposto. Adesso è così:')
   if(ids.length&&!INSERT_V.test(pp)&&!CLEAR_V.test(pp))return reProposal(info,w,w.lists,'Non ho ancora scritto niente.')}
  // un numero da solo («due», «2») non è un piatto: si rispiega
  if(/^(?:sono\s+)?(?:uno|una|due|tre|quattro|cinque|sei|\d)(?:\s+piatti)?$/.test(pp)||/^\W*(?:ok|si|cosa|come)?\s*\?+\W*$/i.test(text.trim()))return reProposal(info,w,w.lists,'Non ho ancora scritto niente.')
  // 7) un elenco nuovo con le virgole = quello giusto; senza virgole (confini indovinati) = nuova proposta
  if(!OTHER.test(pp)&&!hasDigits(pp)&&!/\?/.test(text)&&one){const r=namesOfD(text,one)
   if(r.names.length&&r.doubts.length&&!r.names.some(n=>NOT_DISH.test(plain(n))))return reProposal(info,{...w,doubts:r.doubts},[{secId:one.id,names:r.names}],'Ho capito così:')
   // 30/10 (revisione 2): col dubbio aperto un nome solo non è l'elenco nuovo (si perdevano gli altri piatti): si richiede
   if(w.doubts?.length&&r.names.length<2)return reProposal(info,w,w.lists,'Non ho ancora scritto niente.')
   if(r.names.length&&!r.names.some(n=>NOT_DISH.test(plain(n)))){const fresh=r.names.filter(n=>!findExisting(n,null,info.items));if(fresh.length&&!fresh.some(n=>foodish(n,vocab)))return reProposal(info,w,w.lists,'Non ho ancora scritto niente.');if(fresh.some(n=>!foodish(n,vocab)))return reProposal(info,w,[{secId:one.id,names:r.names.map(n=>newName(n,vocab))}],'Ho capito così:');if(r.guessed)return reProposal(info,w,[{secId:one.id,names:r.names.map(n=>newName(n,vocab))}],'Ho capito così:');return applyProposal(info,w,[{secId:one.id,names:r.names}],vocab)}}
  // 8) risposte vaghe («non lo so», «boh», «?», «due»): la proposta resta, si rispiega
  if(!p||NOT_DISH.test(pp)&&pp.split(' ').length<=5||/^\?+$/.test(text.trim()))return reProposal(info,w,w.lists,'Non ho ancora scritto niente.')
  return null}
 // 23/10: risposta a «"funghi misti e peperoni": 1 piatto o 2?» (gli altri piatti del messaggio erano già scritti). Si impara la risposta.
 if(o.wait?.kind==='split'){const w=o.wait,it=w.items[0],ans=doubtAnswer(text),m=o.menus.find(x=>x.id===w.menuId),s=it?o.sections.find(x=>x.id===it.secId):undefined
  if(!ans||!it||!m||!s)return null
  const info=infoOf(m,o.sections,o.refs),learn=[ruleFromAnswer(it.one,it.parts,ans)],rest=w.items.slice(1)
  const next:RuleAsk|null=rest.length?{question:doubtQuestion(rest[0]!.text,rest[0]!.parts.length),wait:{...w,items:rest}}:null
  const r=applyResult(info,{lists:[{secId:s.id,word:s.name,names:ans==='one'?[it.one]:it.parts}],loose:[]},null,vocab,text)
  if(!r)return next?{kind:'ask',question:next.question,wait:next.wait,learn}:{kind:'info',text:'Ok, me lo ricordo.',learn}
  if(r.kind==='apply')return{...r,ask:next,learn}
  if(r.kind==='info')return next?{kind:'ask',question:r.text+'\n\n'+next.question,wait:next.wait,learn}:{...r,learn}
  return r}
 // 30/10 (banco QA: «separati» da solo dopo una scrittura diretta → il modello aggiungeva «Patate»): «separati», «sono due piatti»,
 // «insieme», «è un piatto solo» senza dire QUALE piatto. Se l'ultima risposta (≤30 minuti) ha scritto un solo piatto nuovo con la «e»,
 // è quello (si divide come la correzione detta per intero); altrimenti si chiede quale, mai il modello che indovina.
 {const bare=doubtAnswer(text0),pt=plain(text0)
  if(bare&&!/\d/.test(pt)&&!/^(?:uno|due|tre|quattro)$/.test(pt)){const now=Math.max(0,...o.history.map(t=>t.at)),lb=[...o.history].filter(t=>t.role==='bot'&&now-t.at<=30*60_000).sort((a,b)=>b.at-a.at)[0]?.text??''
   const fresh=[...new Set(lb.split('\n').map(l=>l.match(/^\s*•\s*(.+?)\s+\(nuovo\)\s*$/)?.[1]?.trim()).filter((x):x is string=>!!x))]
   const live=(n:string)=>/\s(?:e|ed)\s/i.test(n)&&o.refs.some(r=>!r.hidden&&sameName(r.name,n))
   // 30/10 sera (revisione): le sostituzioni e la sessione non segnano «(nuovo)»: lì ogni piatto con la «e» mostrato è un candidato, e si
   // chiede quale (mai dividerne uno vecchio a ipotesi)
   const wrote=/\baggiornato\*/.test(lb),shown=wrote?[...new Set(lb.split('\n').map(l=>l.match(/^\s*•\s*(.+?)(?:\s+\(nuovo\))?\s*$/)?.[1]?.trim()).filter((x):x is string=>!!x&&live(x)))]:[]
   const joined0=fresh.filter(live),joined=joined0.length?joined0:shown,auto=joined0.length===1
   // solo dopo una scrittura (la risposta di prima ha piatti «(nuovo)» o è un «… aggiornato»): dopo una domanda del modello resta a lui
   if(fresh.length||wrote){
   if(bare==='split'&&auto){const corr={kind:'split' as const,phrase:joined[0]!.toLowerCase(),n:null},said=menusIn(text,o.menus),pref=said.length===1?said[0]!.name:contextMenu(o.history,o.menus)?.name??null
    const plan=correctionPlan(corr,o.refs,o.sections,o.menus,pref,o.lexicon??null),learn=plan.rule?[plan.rule]:[],reply=correctionReply(corr,plan,o.menus.length)
    if(plan.actions.length)return{kind:'fix',actions:plan.actions,reply,learn}}
   // 30/10 sera (banco QA r8: coppia divisa da una regola imparata, poi «insieme» da solo): la coppia di piatti nuovi vicini che il locale
   // aveva insegnato a dividere è quella da riunire; più coppie o nessuna → si chiede
   if(bare==='one'){const rules=(o.lexicon?.rules??[]).filter(r=>r.kind==='split'&&r.parts.length===2),pairs:string[]=[]
    for(let i=0;i+1<fresh.length;i++){const a=lexKey(fresh[i]!),b=lexKey(fresh[i+1]!);if(rules.some(r=>r.parts[0]===a&&r.parts[1]===b))pairs.push(fresh[i]!.toLowerCase()+' e '+fresh[i+1]!.toLowerCase())}
    if(pairs.length===1){const corr={kind:'join' as const,phrase:pairs[0]!,n:1},said=menusIn(text,o.menus),pref=said.length===1?said[0]!.name:contextMenu(o.history,o.menus)?.name??null
     const plan=correctionPlan(corr,o.refs,o.sections,o.menus,pref,o.lexicon??null),learn=plan.rule?[plan.rule]:[],reply=correctionReply(corr,plan,o.menus.length)
     if(plan.actions.length)return{kind:'fix',actions:plan.actions,reply,learn}}}
   const ex=bare==='split'?(joined[0]??'fagiolini e patate'):'fagiolini e patate'
   return{kind:'info',text:bare==='split'?(joined.length?'Quale piatto divido? '+andList(joined.map(n=>'*'+n+'*'))+'. Scrivimi per esempio «'+ex.toLowerCase()+' sono due piatti».':'Quale piatto devo dividere? Scrivimi il nome intero, per esempio «'+ex.toLowerCase()+' sono due piatti».'):'Quali piatti devo unire? Scrivimi il nome intero, per esempio «'+ex+' è un piatto solo».'}}}}
 // 23/10: correzione della divisione («coppa è un piatto a parte», «funghi misti e peperoni sono due contorni», «pasta e fagioli è un
 // piatto solo»): divide/unisce il piatto nel menu (stessa sezione, subito dopo) e salva la regola nel lessico del locale.
 {const corr=parseCorrection(text),pc=corr?plain(corr.phrase):''
  if(corr&&!/\?\s*$/.test(text)&&!COURSES.includes(pc)&&!allSecNames.some(x=>sameSection(x,pc))&&!o.menus.some(m=>plain(m.name)===pc)){const said=menusIn(text,o.menus),pref=said.length===1?said[0]!.name:contextMenu(o.history,o.menus)?.name??null
   const plan=correctionPlan(corr,o.refs,o.sections,o.menus,pref,o.lexicon??null),learn=plan.rule?[plan.rule]:[],reply=correctionReply(corr,plan,o.menus.length)
   return plan.actions.length?{kind:'fix',actions:plan.actions,reply,learn}:{kind:'info',text:reply,learn}}}
 // 30/10 sera (revisione: «nei contorni del menu cena senza le patate al forno» → Contorni = solo «Patate al forno»; «nei contorni senza le
 // carote» → piatto «Senza le carote»; «le carote no» → piatto «Carote»): un «senza X» / «X no» detto con una portata e senza verbo non è un
 // elenco: si chiede, niente scritto
 if(!CLEAR_V.test(p)&&!INSERT_V.test(p)&&!/,/.test(text)){const CW='(?:primi|secondi|contorni|dolci|antipasti|primo|secondo|contorno|dolce|antipasto)',LEAD='^(?:(?:e|ma|allora|poi|oggi|stasera)\\s+)*(?:(?:nei|negli|nelle|i|gli|le)\\s+)?'+CW+'(?:\\s+(?:del|nel|di)\\s+(?:menu\\s+)?\\w+)?\\s+'
  const m=p.match(new RegExp(LEAD+'senza\\s+(?:(?:il|lo|la|l|i|gli|le)\\s+)?(.+)$'))??p.match(new RegExp(LEAD+'(?:(?:il|lo|la|l|i|gli|le)\\s+)?(.+?)\\s+no$'))
  if(m){const said=m[1]!.replace(/\b(?:del|nel|nei|dal|dai)\s+menu\s+\w+$/,'').trim();if(said&&said.split(' ').length<=6)return{kind:'info',text:'Non ho cambiato niente. Vuoi togliere *'+capW(said)+'*? Scrivimi «togli '+said+'» e lo tolgo.'}}}
 if(NEG.test(p)||/\?\s*$/.test(text)||/\b(?:annull\w*|com e(?:ra)?|come prima|come era|indietro|ripristin\w*)\b/.test(p))return null
 // 28/10 sera (audit: «domani inserisci la tagliata…» scritto subito): la programmazione non c'è, si dice prima di scrivere
 if(/^(?:(?:da|per|a partire da)\s+)?(?:domani|dopodomani|lunedi|martedi|mercoledi|giovedi|venerdi|sabato|domenica)\b|\b(?:per|da|a partire da)\s+(?:domani|dopodomani|lunedi|martedi|mercoledi|giovedi|venerdi|sabato|domenica|la settimana prossima)\b/.test(p)&&(INSERT_V.test(p)||CLEAR_V.test(p)))return{kind:'info',text:'Le modifiche che mi scrivi vanno online subito: non posso programmarle per un altro giorno. Non ho cambiato nulla. Quando vuoi farla, riscrivimela senza il giorno.'}
 // 23/10 (test «alla Luisa»: «Il primo del menu da 12 costa 9», «Il solo secondo a pranzo mettilo a 11» → domanda senza azioni): il prezzo di
 // un'OPZIONE di un Menu a prezzo fisso detto con il Menu (anche «da 12», «a pranzo») lo legge il server: subito, «annulla» come rete.
 // 24/10 (chat Manuel 18:09): «togli X metti Y» e simili = UNA sostituzione nel sottomenu di X (prima che l'inserimento perda «togli X»)
 {const sw=swapTurn(o);if(sw)return sw}
 {const f=formulaPrice(text,text0,o);if(f)return f}
 // «no aspetta tredici» subito dopo «Il *Completo* del *Menu Giorno* è già 12 €» / «*Completo* del *Menu Giorno*: da … a …»: quel prezzo.
 {const lb=[...o.history].filter(t=>t.role==='bot').sort((a,b)=>b.at-a.at)[0]?.text??'',fm=lb.match(/\*(Completo|Solo primo|Solo secondo)\* del \*([^*\n]+)\*/),rest=p.replace(/^(?:(?:no|anzi|aspetta|scusa|ok|allora|volevo dire|intendevo|mettilo|mettila|fallo|falla|a)\s+)*/,'').replace(/\s*euro$/,'').trim()
  if(fm&&rest&&/^(?:\d+(?:\s\d{1,2})?|[a-z]+(?:\s(?:e|virgola)\s[a-z]+)?)$/.test(rest)){const f=formulaPrice('il '+fm[1]!.toLowerCase()+' del '+fm[2]+' a '+rest,'il '+fm[1]!.toLowerCase()+' del '+fm[2]+' a '+rest,o);if(f)return f}}
 // 23/10 (chat Luisa «Menù mezzogiorno da 12 euro» da solo): solo il nome di un Menu = di quel Menu si parla; mai «a quale piatto metto 12 €?».
 {const ms=menusIn(text0,o.menus),t=tokens(text),sk=menuSpans(t,o.menus),rest=t.filter((x,i)=>!sk.has(i)&&!PREP.has(x.w)&&!FILL.has(x.w)&&![',',';',':'].includes(x.w)&&!/^(?:menu|ok|allora|si|euro|eur)$/.test(x.w))
  if(ms.length===1&&!rest.length&&!CLEAR_V.test(p)&&!INSERT_V.test(p)){const info=infoOf(ms[0]!,o.sections,o.refs),empty=info.secs.filter(x=>!info.items.some(r=>r.sectionId===x.id&&!r.hidden))
   return{kind:'info',text:'Ok, il '+mLabel(ms[0]!.name)+(empty.length?': '+(empty.length===1?'i *'+empty[0]!.name+'* sono vuoti':andList(empty.map(x=>'*'+x.name+'*'))+' sono vuoti'):'')+'. Cosa cambio? Per esempio «'+(empty.length?'nei '+plain(empty[0]!.name)+' inserisci lasagna, carbonara':'togli i primi')+'».'}}}
 // 2) bozza in sospeso («In quale sottomenu metto Nodino…?») + un Menu a prezzo fisso detto («nono devi guardare menu cena»)
 // 28/10 sera (dal vivo): «i contorni del menu cena sono buoni» non risponde a «In quale sottomenu metto…?»
 if(o.draftName&&!/\b(?:lascia\w*|stare|perdere|niente|no|annull\w*|basta|sono|e|era|erano|buon\w*|bell\w*)\b/.test(p)&&p.split(' ').length<=7&&!/\?/.test(text)){const ms=menusIn(text,o.menus);if(ms.length===1&&ms[0]!.pricing==='fisso'&&!hasDigits(p)){const info=infoOf(ms[0]!,o.sections,o.refs),ip=parseInsert(text,info.secs,o.menus,vocab),secId=ip.lists.find(l=>l.secId)?.secId??null
   return applyResult(info,{lists:secId?[{secId,word:'',names:[o.draftName]}]:[],loose:secId?[]:[o.draftName]},null,vocab,text)}}
 // «elimina il menu pranzo» / «togli tutto il menu pranzo»: eliminazione del Menu (con il sì), mai lo svuotamento
 if(deleteMenuIntent(text)){const ms=menusIn(text,o.menus);if(ms.length===1)return delMenuResult(ms[0]!,o)
  const c=ms.length>1?ms:o.menus;const a=askMenu(c,text) as any;a.question=a.question.replace(/^In quale Menu\?/,'Quale Menu elimino?');a.wait.del=true;return a}
 // 23/10 (chat Luisa «Nel menù pranzo da 12 elimina i primi», «Eliminare tutti i primi»): «primi/secondi/contorni/dolci…» sono SOTTOMENU,
 // mai nomi di piatti → tutti i piatti di quel sottomenu eliminati (Menu a prezzo fisso: subito, «annulla» 10 minuti; alla carta col «sì»).
 // Menu: quello detto (anche «pranzo», «mezzogiorno», «da 12»), altrimenti quello della conversazione, altrimenti l'unico che ha quel
 // sottomenu; se restano più Menu, UNA domanda («Nel Menu Giorno o nel Menu Cena?»). «… e inserisci A, B» = svuota e poi inserisce.
 {const scp=sectionClearParse(text,o)
  // Menu candidati: quelli con quel sottomenu PIENO (un sottomenu già vuoto non si propone), se nessuno è pieno quelli che lo hanno.
  if(scp){const hasS=(m:RuleMenu)=>o.sections.filter(x=>x.menu===m.name&&scp.words.some(w=>secMatch(x.name,w))),full=(m:RuleMenu)=>hasS(m).some(x=>o.refs.some(r=>r.sectionId===x.id)),anyFull=o.menus.some(full),has=(m:RuleMenu)=>anyFull?full(m):hasS(m).length>0
   const said=menusIn(text0,o.menus),all=menusAll(text0,o.menus)
   if(twoMenuCommand(text0,all)&&said.length<=1)return oneAtATime(all)
   if(said.length===1)return runSectionClear(said[0]!,scp,o)
   const saidH=said.filter(has);if(saidH.length===1)return runSectionClear(saidH[0]!,scp,o);if(saidH.length>1)return askMenu(saidH,text)
   // il Menu della conversazione vale anche se quel sottomenu è già vuoto (si dice «sono già vuoti», mai la domanda su altri Menu)
   const cm=contextMenu(o.history,o.menus,4);if(cm&&hasS(cm).length)return runSectionClear(cm,scp,o)
   const c=o.menus.filter(has);if(c.length===1)return runSectionClear(c[0]!,scp,o);if(c.length>1)return askMenu(c,text)
   return null}}
 const clr=clearIntent(text,allSecNames)||(()=>{const sp=splitClearInsert(text,allSecNames);return !!sp.insert&&clearIntent(sp.clear,allSecNames)})()
 // seguito senza verbo subito dopo una risposta della regola («e nei contorni patate al forno»): è ancora un inserimento
 const lastBot=[...o.history].filter(t=>t.role==='bot').sort((a,b)=>b.at-a.at)[0]?.text??''
 const follow=/(?:aggiornato|svuotato)\*/.test(lastBot)&&/^(?:e |ed |poi |anche |allora |ok |oggi |stasera |per oggi |quindi |adesso |ora )*(?:nei|negli|nelle|nel|tra i|tra le|per i|per le|come|i|gli|le)?\s*(?:primi|primo|secondi|secondo|contorni|contorno|dolci|dolce|antipasti|antipasto)\b/.test(p)
 const ins=(INSERT_V.test(p)||follow)&&!OTHER.test(p)&&!/\b(?:mettil[oaie]|mettel[oaie]|aggiungil[oaie]|inseriscil[oaie])\b/.test(p)
 // 30/10 sera (replay delle chat vere, mattina del 30/10: dopo «No» e «svuota» già vuoto, «I primi sono …» finiva al modello): «i primi sono
 // A, B» senza verbo = l'elenco di quel sottomenu nel Menu detto o di cui si parla; nessun Menu chiaro → si chiede quale; sottomenu con piatti
 // → proposta di sostituzione da confermare; sottomenu vuoto → come «inserisci».
 if(!clr&&!ins&&/^(?:(?:e|ok|allora|poi|ora|adesso|invece|oggi|stasera)\s+)*(?:i|gli|le)\s+(?:primi|secondi|contorni|dolci|antipasti)(?:\s+(?:di oggi|del giorno|di stasera|per stasera|del menu \w+))?\s+sono\b/.test(p)&&!hasDigits(p)&&!/\?/.test(text)&&!QUESTION_W.test(p.replace(/^.*?\bsono\b/,''))){
  const said=menusIn(text0,o.menus);if(said.length>1)return askMenu(said,text)
  const pick=said[0]??contextMenu(o.history,o.menus)
  const fits=(m:RuleMenu)=>{const ip=parseInsert(text,o.sections.filter(x=>x.menu===m.name),o.menus,vocab,{lexicon:o.lexicon,ask:true});return ip.lists.length>0&&ip.lists.every(l=>!!l.secId)&&!ip.loose.length?ip:null}
  const m=pick&&fits(pick)?pick:null
  if(!m){const c=o.menus.filter(x=>x.pricing==='fisso'&&fits(x));if(c.length===1)return sonoList(c[0]!,fits(c[0]!)!,o,vocab,text);if(c.length>1)return askMenu(c,text);return null}
  return sonoList(m,fits(m)!,o,vocab,text)}
 if(!clr&&!ins)return null
 // 24/10: «togli X e metti Y» non letto come sostituzione: mai inserire Y perdendo «togli X» (decide il resto del flusso)
 if(!clr&&CLEAR_V.test(p))return null
 // la sostituzione giornaliera («stasera a cena metti primi …») resta la sua strada
 // …ma solo con un Menu detto: subito dopo una risposta della regola «allora nei primi oggi mettiamo A e B» (vocale senza Menu) è il seguito
 // dell'inserimento (24/10, ripreso da 6a1af510: prima finiva al modello → niente scritto)
 if(!clr&&!STRONG_INSERT.test(p)&&DAILY.test(p)&&!(follow&&!menusIn(text,o.menus).length))return null
 if(!clr&&hasDigits(p))return null
 // Menu del messaggio, poi quello della conversazione
 const said=menusIn(text0,o.menus) // 24/10: anche «da 12 …» (tolto da `text`) indica il Menu
 if(said.length===1)return runOn(said[0]!,text,o,follow)
 if(said.length>1){const ask=said.filter(m=>clr||o.sections.some(s=>s.menu===m.name));return askMenu(ask.length?ask:said,text)}
 const ctx=contextMenu(o.history,o.menus)
 if(ctx)return runOn(ctx,text,o,follow,true)
 // nessun Menu: per svuotare, i Menu con piatti visibili; per inserire, i Menu a prezzo fisso con i sottomenu detti
 if(clr){const c=o.menus.filter(m=>o.refs.some(r=>r.menu===m.name));if(c.length===1)return runOn(c[0]!,text,o,false);if(!c.length)return{kind:'info',text:'Non c’è nessun piatto da togliere: il menu è già vuoto.'};return askMenu(c,text)}
 const fixed=o.menus.filter(m=>m.pricing==='fisso'),cands=fixed.filter(m=>{const ip=parseInsert(text,o.sections.filter(s=>s.menu===m.name),o.menus,vocab,{lexicon:o.lexicon});return ip.lists.length>0&&ip.lists.every(l=>!!l.secId)})
 if(cands.length===1)return runOn(cands[0]!,text,o,false)
 if(cands.length>1)return askMenu(cands,text)
 return null}
function sonoList(menu:RuleMenu,ip:InsertParse,o:RuleInput,vocab:string[],text:string):RuleResult|null{
 const info=infoOf(menu,o.sections,o.refs),said=(l:InsertParse['lists'][number])=>[...l.names,...(l.doubts??[]).map(d=>d.one)]
 if(ip.lists.some(l=>said(l).some(n=>NOT_DISH.test(plain(n))||!foodish(n,vocab)&&!o.refs.some(r=>sameName(r.name,n)))))return null
 const ids=new Set(ip.lists.map(l=>l.secId!)),clearIds=info.items.filter(r=>ids.has(r.sectionId??'')&&!r.hidden&&!ip.lists.some(l=>l.secId===r.sectionId&&said(l).some(n=>sameName(r.name,n)))).map(r=>r.id)
 if(!clearIds.length)return applyResult(info,ip,null,vocab,text,o.lexicon??null)
 return proposeFrom(info,{lists:ip.lists,loose:[],...(ip.guessed?{guessed:true}:{})},clearIds,vocab,o.lexicon??null)}
function askMenu(ms:RuleMenu[],text:string):RuleResult{const opts=ms.slice(0,4)
 const q=opts.length===2?'Nel '+mLabel(opts[0]!.name)+' o nel '+mLabel(opts[1]!.name)+'?':'In quale Menu? '+orList(opts.map(m=>mLabel(m.name)))+'?'
 return{kind:'ask',question:q,wait:{kind:'menu',text:text.slice(0,600),options:opts.map(m=>m.id)}}}
function runOn(menu:RuleMenu,text:string,o:RuleInput,answer:boolean,fromCtx=false):RuleResult|null{
 const info=infoOf(menu,o.sections,o.refs),secNames=info.secs.map(s=>s.name),vocab=o.refs.map(r=>r.name)
 const allNames=secNames.length?secNames:[...new Set(o.sections.map(s=>s.name))],sp=splitClearInsert(text,allNames)
 let clr=false,insText=text,clearText=text
 if(sp.insert.trim()&&sp.clear.trim()&&clearIntent(sp.clear,allNames)){clr=true;insText=sp.insert;clearText=sp.clear}
 else if(clearIntent(text,allNames)){clr=true;insText='';clearText=text}
 // «togli tutto tranne la carbonara»: i piatti detti dopo «tranne» restano
 let keepNames:string[]=[]
 if(clr){const m=clearText.match(/\b(?:tranne|eccetto|a parte|salvo|meno che|tranne che)\b(.*)$/i);if(m){keepNames=splitNames(tokens(m[1]!),vocab);clearText=clearText.slice(0,m.index)}}
 const p=plain(insText)
 let parse:InsertParse={lists:[],loose:[]}
 if(insText.trim()&&(INSERT_V.test(p)||clr||answer)){parse=parseInsert(insText,info.secs,o.menus,vocab,{lexicon:o.lexicon,ask:true})
  // «nei primi inserisci» senza nomi: si chiedono i nomi (una riga)
  if(!clr&&!parse.loose.length&&parse.lists.length===1&&!parse.lists[0]!.names.length&&!parse.lists[0]!.doubts?.length&&parse.lists[0]!.secId){const s=info.secs.find(x=>x.id===parse.lists[0]!.secId)!;return{kind:'ask',question:'Cosa inserisco nei *'+s.name+'* del '+mLabel(menu.name)+'? Scrivimi i piatti, per esempio «carbonara, lasagne».',wait:{kind:'names',menuId:menu.id,secId:s.id}}}
  parse={lists:parse.lists.filter(l=>l.names.length||l.doubts?.length||!l.secId),loose:parse.loose,...(parse.guessed?{guessed:true}:{})}}
 // 23/10 (chat Luisa «E inserisci» dopo «elimina i primi»): inserire senza dire il sottomenu = il sottomenu di cui si parlava
 // (ultimo messaggio del titolare che lo nomina, nello stesso Menu). Senza nomi: UNA domanda che chiede i piatti (con lo stato salvato).
 const lastBotT=[...o.history].filter(t=>t.role==='bot').sort((a,b)=>b.at-a.at)[0],justCleared=!!lastBotT&&Date.now()-lastBotT.at<=10*60*1000&&/Ora scrivimi i piatti nuovi|Cosa inserisco/.test(lastBotT.text) // 28/10 sera: solo entro 10 minuti
 const defSec=!clr&&!parse.lists.length&&(STRONG_INSERT.test(p)||justCleared&&INSERT_V.test(p))&&(menusIn(text,o.menus).some(m=>m.id===menu.id)||contextMenu(o.history,o.menus,4)?.id===menu.id)?contextSection(o.history,info,o.menus):null // solo «inserisci/aggiungi» (batteria v181: «metti tutto a zero» diventava un piatto)
 if(defSec&&!parse.loose.length&&INSERT_V.test(p)&&!/\?/.test(text))return{kind:'ask',question:'Cosa inserisco nei *'+defSec.name+'* del '+mLabel(menu.name)+'? Scrivimi i piatti, per esempio «lasagna, carbonara».',wait:{kind:'names',menuId:menu.id,secId:defSec.id}}
 if(defSec&&parse.loose.length){const toSec=parse.loose.filter(n=>!findExisting(n,null,info.items)&&(justCleared||!courseSection(n,info.secs)));if(toSec.length){parse={lists:[{secId:defSec.id,word:defSec.name,names:toSec}],loose:parse.loose.filter(n=>!toSec.includes(n)),...(parse.guessed?{guessed:true}:{})}}}
 // Menu preso dalla conversazione ma il sottomenu detto è di un ALTRO Menu («aggiungi il tiramisù nei dolci» dopo la cena): non è la regola
 if(fromCtx&&parse.lists.some(l=>!l.secId&&o.sections.some(x=>x.menu!==menu.name&&sameSection(x.name,l.word))))return null
 if(!clr){if(!parse.lists.length&&!parse.loose.length)return null
  // senza sottomenu detto si va avanti solo con un Menu a prezzo fisso detto, o con nomi che sono tutti piatti di questo Menu
  if(!parse.lists.length&&!(menusIn(text,o.menus).some(m=>m.id===menu.id)&&menu.pricing==='fisso')&&!parse.loose.every(n=>!!findExisting(n,null,info.items))&&!answer&&!defSec)return null}
 return applyResult(info,parse,clr?{deleteWord:/\b(?:elimin\w*|cancell\w*)\b/.test(plain(clearText)),keep:keepNames}:null,vocab,text,o.lexicon??null)}
function applyResult(info:MenuInfo,parse:InsertParse,clear:{deleteWord:boolean,keep?:string[]}|null,vocab:string[],text:string,lexicon:Lexicon|null=null):RuleResult|null{
 // un «nome» con dentro un verbo o una frase («restano uguali», «toglila», «aspetta») non è un piatto: decide il resto del flusso
 if([...parse.lists.flatMap(l=>[...l.names,...(l.doubts??[]).map(d=>d.one)]),...parse.loose].some(n=>NOT_DISH.test(plain(n))))return null
 // 23/10: pezzi dubbi («"funghi misti e peperoni": 1 piatto o 2?») → una domanda di una riga; tutto il resto si scrive subito
 const doubts=parse.lists.flatMap(l=>l.secId?(l.doubts??[]).map(d=>({...d,secId:l.secId!})):[])
 // 28/10 sera (verifica «nuovi buchi»: «Marco», «mannaggia», «sei bravissima» scritti come piatti): un nome NUOVO che non contiene nessuna
 // parola da cibo (né dei piatti del locale) non si scrive in silenzio: col verbo «inserisci» si fa confermare, senza verbo non è un elenco.
 {const fresh=[...parse.lists.flatMap(l=>l.names),...parse.loose].filter(n=>!findExisting(n,null,info.items))
  if(fresh.some(n=>!foodish(n,vocab))){if(!INSERT_V.test(plain(text))&&!fresh.some(n=>foodish(n,vocab)))return null;if(info.menu.pricing==='fisso'&&!parse.lists.some(l=>!l.secId))parse={...parse,guessed:true}}}
 // 23/10 sera (Manuel): con un pezzo dubbio niente «1 piatto o 2?»: UNA domanda che mostra la proposta intera (lettura più probabile).
 // 28/10 sera (chat di Luisa): lo stesso se i confini tra i piatti o i sottomenu sono indovinati (elenco senza virgole, piatti messi
 // per portata): nessuna scrittura finché il titolare non conferma.
 const gp=info.menu.pricing==='fisso'?guessedPlan(info,parse):null
 if(gp){const keepIds=new Set<string>();for(const n of clear?.keep??[]){const ex=findExisting(n,null,info.items);if(ex)keepIds.add(ex.id)}
  return proposeFrom(info,{lists:gp.lists,loose:[],guessed:parse.guessed},clear?info.items.filter(r=>!keepIds.has(r.id)).map(r=>r.id):[],vocab,lexicon,gp.unplaced)}
 const ask:RuleAsk|null=doubts.length?{question:doubtQuestion(doubts[0]!.text,doubts[0]!.parts.length),wait:{kind:'split',menuId:info.menu.id,items:doubts}}:null
 const b=buildInsert(info,parse,vocab)
 // Menu alla carta: un piatto nuovo vuole il prezzo → resta il percorso di prima (domanda del prezzo), salvo lo svuotamento
 if(b.needsPrice.length&&!clear)return null
 const keep=new Set(b.touched),notFound:string[]=[]
 for(const n of clear?.keep??[]){const ex=findExisting(n,null,info.items);if(ex)keep.add(ex.id);else notFound.push(newName(n,vocab))}
 const cl=clear?buildClear(info,keep):{actions:[],names:[]}
 // 28/10 sera (verifica: «togli tutto dal menu alla carta» eliminava 105 piatti subito): svuotare un Menu alla carta chiede il «sì»
 if(clear&&info.menu.pricing!=='fisso'&&cl.actions.length&&!b.actions.length)return{kind:'confirm',menu:info.menu,actions:cl.actions,question:'Elimino tutti i '+cl.actions.length+' piatti del '+mLabel(info.menu.name)+'? I sottomenu restano. Rispondi *sì* per eliminarli, oppure *no*.'}
 const actions=[...cl.actions,...b.actions]
 const report:RuleReport={menu:info.menu.name,fixed:info.menu.pricing==='fisso',cleared:cl.names,deleteWord:!!clear?.deleteWord,sections:b.sections,unknownSecs:b.unknownSecs,notPlaced:[...b.notPlaced,...b.needsPrice],notFound,kept:[...keep].filter(id=>!b.touched.has(id)).map(id=>info.items.find(r=>r.id===id)?.name??'').filter(Boolean)}
 if(!actions.length){
  if(ask)return{kind:'ask',question:(b.sections.length?ruleReply(report,info.items,[],false)+'\n\n':'')+ask.question,wait:ask.wait}
  if(clear&&!b.sections.length)return{kind:'info',text:'Il '+mLabel(info.menu.name)+' è già vuoto: nessun piatto, non ho cambiato nulla. Scrivimi i piatti nuovi, per esempio «nei primi inserisci carbonara, lasagne».'}
  return{kind:'info',text:ruleReply(report,info.items,[],false)}}
 return{kind:'apply',menu:info.menu,actions,report,ask}}

// ---------- «elimina i primi»: tutti i piatti di un sottomenu (23/10, chat Luisa) ----------
const SEC_WORDS=new Set(['primi','secondi','contorni','dolci','dessert','antipasti','pizze','insalate','insalatone','panini','zuppe','minestre','bevande','bibite','vini','birre','fritti','piatti unici','focacce','calzoni','taglieri','gelati','frutta'])
const SEC_FILL=new Set(['tutti','tutte','tutto','i','gli','le','il','lo','la','l','e','ed','anche','pure','piatti','piatto','dei','degli','delle','del','della','dello','dai','dagli','dalle','dal','dalla','nei','negli','nelle','nel','nella','di','da','in','menu','ok','allora','adesso','ora','oggi','per','favore','subito','quindi','poi','mi','ci','me','ce','vorrei','voglio','devi','puoi','bisogna','dobbiamo','grazie','ciao','sottomenu','sezione','categoria','quelli','quelle','dentro','presenti','attuali','vecchi','vecchie','che','ci','sono','stasera','pranzo','cena','sera','mezzogiorno','a','al','alla'])
/** Il nome di un sottomenu corrisponde alla parola detta («Primi» / «primi», «Primi piatti» / «primi»). */
export const secMatch=(name:string,w:string)=>{const n=plain(name);return n===w||sameSection(name,w)||(n.split(' ').length>1&&sameSection(n.split(' ')[0]!,w))}
/** «elimina i primi», «Eliminare tutti i primi», «togli i secondi del menu cena», «svuota i contorni», «leva tutti i piatti dei primi»
 * (+ «… e inserisci A, B»): le parole di sottomenu, la parte che toglie e quella che inserisce. null = un altro comando (piatti nominati,
 * prezzi, «tranne», domande, negazioni). Il Menu intero («togli tutti i piatti del menu») resta clearIntent. */
export function sectionClearParse(text:string,o:{menus:RuleMenu[],sections:SectionRef[]}):{words:string[],clear:string,insert:string}|null{
 const p=plain(text);if(!p||NEG.test(p)||/\?\s*$/.test(text)||!CLEAR_V.test(p)||OTHER.test(p)||hasDigits(p)||/\b(?:tranne|eccetto|a parte|salvo|meno che)\b/.test(p))return null
 const allSec=[...new Set(o.sections.map(x=>x.name))],sp=splitClearInsert(text,allSec),hasIns=!!sp.insert.trim()&&!!plain(sp.clear),clear=hasIns?sp.clear:text
 if(!CLEAR_V.test(plain(clear)))return null
 const t=tokens(clear),skip=menuSpans(t,o.menus),W=t.map(x=>x.w),words:string[]=[]
 for(let i=0;i<W.length;i++){if(skip.has(i))continue;const w=W[i]!;if([',',';',':'].includes(w)||CLEAR_V.test(w)||SEC_FILL.has(w))continue
  if(SEC_WORDS.has(w)||(w.length>=4&&allSec.some(x=>plain(x)===w))){ // solo il plurale/il nome intero: «elimina il primo piatto» non è un sottomenu
   if(!words.includes(w))words.push(w);continue}
  return null}
 return words.length?{words,clear,insert:hasIns?sp.insert:''}:null}
/** Sottomenu di cui si parla adesso: gli ultimi 2 scambi (titolare e bot, entro 10 minuti) che nominano un sottomenu di QUESTO Menu. */
function contextSection(history:{role:string,text:string,at:number}[],info:MenuInfo,menus:{name:string}[]):SectionRef|null{
 // 28/10 sera: i 10 minuti contano da ADESSO (prima dall'ultimo messaggio salvato: un contesto vecchio valeva ancora)
 const now=Date.now()
 for(const h of [...history].sort((a,b)=>b.at-a.at).slice(0,4).filter(x=>now-x.at<=10*60*1000)){const t=tokens(h.text),ms=mentions(t,info.secs,menuSpans(t,menus)).filter(m=>m.secId);if(!ms.length)continue
  // 28/10 sera (audit: «svuota il menu sera» → «(Primi, Secondi e Contorni)» → tutto nei Primi): più sottomenu nello stesso turno = nessun contesto
  if(new Set(ms.map(m=>m.secId)).size>1)return null
  return info.secs.find(x=>x.id===ms[ms.length-1]!.secId)??null}
 return null}
function runSectionClear(menu:RuleMenu,scp:{words:string[],clear:string,insert:string},o:RuleInput):RuleResult|null{
 const info=infoOf(menu,o.sections,o.refs),vocab=o.refs.map(r=>r.name),secs=info.secs.filter(x=>scp.words.some(w=>secMatch(x.name,w)))
 if(!secs.length){const said=scp.words.map(w=>'*'+capW(w)+'*');return{kind:'info',text:'Nel '+mLabel(menu.name)+' non c’è il sottomenu '+andList(said)+(info.secs.length?' (ci sono '+andList(info.secs.map(x=>'*'+x.name+'*'))+')':'')+': non ho cambiato nulla.'}}
 let parse:InsertParse={lists:[],loose:[]}
 if(scp.insert.trim()){parse=parseInsert(scp.insert,info.secs,o.menus,vocab,{lexicon:o.lexicon,ask:true})
  // nomi senza sottomenu detto = nel sottomenu appena svuotato (uno solo), altrimenti per portata
  const g=parse.guessed?{guessed:true}:{}
  if(parse.loose.length&&secs.length===1)parse={lists:[...parse.lists,{secId:secs[0]!.id,word:secs[0]!.name,names:parse.loose}],loose:[],...g}
  parse={lists:parse.lists.filter(l=>l.names.length||l.doubts?.length||!l.secId),loose:parse.loose,...g}}
 if([...parse.lists.flatMap(l=>[...l.names,...(l.doubts??[]).map(d=>d.one)]),...parse.loose].some(n=>NOT_DISH.test(plain(n))))return null
 const b=buildInsert(info,parse,vocab)
 if(b.needsPrice.length)return null // alla carta i piatti nuovi vogliono il prezzo: resta il percorso di prima
 const ids=new Set(secs.map(x=>x.id)),old=info.items.filter(r=>ids.has(r.sectionId??'')&&!b.touched.has(r.id))
 const dels=old.map(r=>({kind:'delete',id:r.id,soft:true}) as MenuAction),actions=[...dels,...b.actions]
 const doubts=parse.lists.flatMap(l=>l.secId?(l.doubts??[]).map(d=>({...d,secId:l.secId!})):[])
 if(menu.pricing==='fisso'){const gp=guessedPlan(info,parse);if(gp)return proposeFrom(info,{lists:gp.lists,loose:[],guessed:parse.guessed},old.map(r=>r.id),vocab,o.lexicon??null,gp.unplaced)}
 const ask:RuleAsk|null=doubts.length?{question:doubtQuestion(doubts[0]!.text,doubts[0]!.parts.length),wait:{kind:'split',menuId:menu.id,items:doubts}}:null
 if(!actions.length){
  if(ask)return{kind:'ask',question:ask.question,wait:ask.wait}
  // 28/10 sera (prova dal vivo): sottomenu già vuoto → stessa risposta, ma il sottomenu resta il contesto del prossimo «inserisci …»
  if(!old.length&&!b.sections.length&&secs.length===1&&menu.pricing==='fisso'&&!scp.insert.trim())return{kind:'ask',question:'I *'+secs[0]!.name+'* del '+mLabel(menu.name)+' sono già vuoti: non ho cambiato nulla. Scrivimi i piatti nuovi, per esempio «nei '+plain(secs[0]!.name).split(' ')[0]+' inserisci lasagna, carbonara».',wait:{kind:'names',menuId:menu.id,secId:secs[0]!.id,ctx:true}}
  if(!old.length&&!b.sections.length)return{kind:'info',text:(secs.length===1?'I *'+secs[0]!.name+'* del '+mLabel(menu.name)+' sono già vuoti':'I sottomenu '+andList(secs.map(x=>'*'+x.name+'*'))+' del '+mLabel(menu.name)+' sono già vuoti')+': non ho cambiato nulla. Scrivimi i piatti nuovi, per esempio «nei '+plain(secs[0]!.name).split(' ')[0]+' inserisci lasagna, carbonara».'}}
 // Menu alla carta: svuotare un sottomenu chiede il «sì» (proposta con l'elenco); a prezzo fisso è la sostituzione del giorno: subito.
 if(menu.pricing!=='fisso'){if(b.actions.length)return null
  return{kind:'confirm',menu,actions:dels,question:'Elimino '+(old.length===1?'il piatto':'tutti i '+old.length+' piatti')+' dei '+andList(secs.map(x=>'*'+x.name+'*'))+' del '+mLabel(menu.name)+'? Il sottomenu resta. Rispondi *sì* per eliminarli, oppure *no*.'}}
 const report:RuleReport={menu:menu.name,fixed:true,cleared:old.map(r=>r.name),deleteWord:true,sections:b.sections,unknownSecs:b.unknownSecs,notPlaced:[...b.notPlaced],clearedSecs:secs.map(x=>({secId:x.id,name:x.name}))}
 // 28/10 sera (chat di Luisa): «elimina secondi menù sera» da solo → «Ora scrivimi i piatti nuovi». Il sottomenu svuotato resta il contesto
 // (salvato col Menu e il numero, scade come ogni attesa): il prossimo «inserisci …» senza sottomenu va lì, mai per portata.
 const ctxAsk:RuleAsk|null=!ask&&!scp.insert.trim()&&secs.length===1?{question:'Cosa inserisco nei *'+secs[0]!.name+'* del '+mLabel(menu.name)+'?',wait:{kind:'names',menuId:menu.id,secId:secs[0]!.id,ctx:true},silent:true}:null
 return{kind:'apply',menu,actions,report,ask:ask??ctxAsk}}

// ---------- scrittura da telefono (23/10, «a prova di chiunque») ----------
/** Abbreviazioni comuni → parole intere, solo per la lettura delle regole (il modello riceve il messaggio originale). */
export function shorthand(t:string):string{return fixVerbs(t).replace(/(^|\s)x(?=\s)/gi,'$1per').replace(/\bnn\b/gi,'non').replace(/\bcmq\b/gi,'comunque').replace(/\btt\b/gi,'tutti').replace(/\bxk[eèé]\b/gi,'perché').replace(/\bqst[io]?\b/gi,'questi').replace(/\bvia tutt([ieoa])\b/gi,'togli tutt$1').replace(/\bleva(?:mi|ci)? via\b/gi,'togli').replace(/[A-Za-zÀ-ú]+/g,abbrOf)}
/** 28/10 sera (audit): verbi storpiati a inizio comando («insersci», «isnerisci», «aggingi», «in serisci», «mettece», «elimna»), «annula»,
 * «virgola»/«punto» detti a voce e la barra come separatori. Solo forme note o a una/due lettere da quelle giuste. */
const VERB_FIX:[RegExp,string][]=[[/\bin\s+se\s*ri?sci\b/gi,'inserisci'],[/\binse\s+risci\b/gi,'inserisci'],[/\bin\s+serisci\b/gi,'inserisci'],[/\ba\s+ggiungi\b/gi,'aggiungi'],[/\ban+ul+a\b/gi,'annulla']]
const lev2=(a:string,b:string)=>{const d=Array.from({length:a.length+1},(_,i)=>[i,...Array(b.length).fill(0)]);for(let j=1;j<=b.length;j++)d[0]![j]=j;for(let i=1;i<=a.length;i++)for(let j=1;j<=b.length;j++){d[i]![j]=Math.min(d[i-1]![j]+1,d[i]![j-1]+1,d[i-1]![j-1]+(a[i-1]===b[j-1]?0:1));if(i>1&&j>1&&a[i-1]===b[j-2]&&a[i-2]===b[j-1])d[i]![j]=Math.min(d[i]![j],d[i-2]![j-2]+1)}return d[a.length]![b.length]!}
export function fixVerbs(t:string):string{for(const [re,to] of VERB_FIX)t=t.replace(re,to)
 t=t.replace(/(\S)\s+\/\s+(\S)/g,'$1, $2').replace(/\s+punto\s*$/i,'').replace(/\s+(?:virgola|punto e virgola)\s+/gi,', ').replace(/\s+punto\s+(?=\S)/gi,', ')
 return t.replace(/[A-Za-zÀ-ú]+/g,w=>{const x=plain(w);if(x.length<5||x.length>11)return w
  if(/^(?:inserisci|aggiungi|elimina|mettici|cancella|inserire|aggiungere|eliminare)$/.test(x))return w
  if(/^(?:aggiunt|inserit|inserir|inseriment|aggiunger)/.test(x))return w
  for(const v of ['inserisci','aggiungi']){if(lev2(x,v)<=1)return v}
  if(/^(?:mettece|mettece|metteci|mettice)$/.test(x))return 'mettici'
  return w})}
/** Nomi abbreviati dei piatti più comuni («carbo», «amatri») → nome intero (solo parole intere, solo per piatti nuovi). */
const ABBR:[RegExp,string][]=[[/^carbo$/,'carbonara'],[/^amatri(?:cia)?$/,'amatriciana'],[/^matriciana$/,'amatriciana'],[/^parmi(?:gia)?$/,'parmigiana'],[/^tira(?:mi)?$/,'tiramisù'],[/^cotol(?:etta)?$/,'cotoletta'],[/^polpet$/,'polpette'],[/^lasagn$/,'lasagna'],[/^insal$/,'insalata']]
// 29/10 (QA dal vivo): la parola già intera («Cotoletta») resta com'è, maiuscola compresa: la maiuscola a metà elenco è l'indizio di un piatto nuovo.
const abbrOf=(w:string)=>{const x=plain(w);for(const [re,full] of ABBR)if(re.test(x)){if(x===plain(full))return w;return /^\p{Lu}/u.test(w)?full[0]!.toUpperCase()+full.slice(1):full};return w}
export const expandAbbr=(n:string)=>n.split(' ').map(abbrOf).join(' ')

// ---------- prezzo di un'opzione del Menu a prezzo fisso ----------
const euroF=(n:number)=>n.toFixed(2).replace('.',',')+' €'
function spokenPrice(text:string):number|null{const p=plain(text.replace(/(\d)\s*,\s*(\d{1,2})\b/g,'$1.$2'))
 const num=(w:string)=>/^\d+$/.test(w)?Number(w):(wordNumber(w)??null)
 const m=p.match(/\b(\d{1,3}|[a-z]+)\s+e\s+(mezzo|\d{1,2}|[a-z]+)(?:\s+(?:euro|centesimi))?\s*$/)??p.match(/\b(\d{1,3}|[a-z]+)\s+e\s+(mezzo|\d{1,2}|[a-z]+)\b/)
 if(!m)return null;const a=num(m[1]!);if(a===null||!(a>0))return null;if(m[2]==='mezzo')return a+0.5
 const b=num(m[2]!);if(b===null||b<0||b>99)return null;return Math.round((a+(b>=10?b/100:b/10))*100)/100}
function formulaPrice(text:string,text0:string,o:RuleInput):RuleResult|null{
 const p=plain(text);
 // 28/10 sera (audit): «costa 20 vero», «dimmi il prezzo», «mandami il menu col completo a 20», «il cliente dice che»: mai una scrittura
 if(/\?|-\s*\d/.test(text)||/\b(?:vero|dimmi|quanto|costava|dice|dicono|detto|chiede|chiedono|cliente|clienti)\b/.test(p)||INSERT_V.test(p)&&!/\b(?:metti|mettilo|mettila)\b/.test(p)||/\b(?:mand\w*|invia\w*)\b/.test(p)&&!/\b(?:metti\w*|porta\w*|fai|cambia\w*)\b/.test(p))return null
 {const all=menusAll(text0,o.menus).filter(m=>m.pricing==='fisso');if(twoMenuCommand(text0,all))return oneAtATime(all)}if(!/\b(?:cost(?:a|ano|are|ava|avano|o|i|era|erebbe)|mett\w*|port\w*|fai|fallo|falla|a|prezzo|euro)\b/.test(p)||/\b(?:alz\w*|abbass\w*|aument\w*|diminu\w*|scont\w*|di un euro|in piu|in meno)\b|%/.test(p))return null
 const fm=p.match(/\b(?:(solo) )?(primo|secondo|completo)\b/);if(!fm)return null
 const ms=menusIn(text0,o.menus).filter(m=>m.pricing==='fisso');if(ms.length!==1)return null
 const sp=spokenPrice(text);let nums=sp!==null?[sp]:[...text.replace(/(\d)\s*,\s*(\d{1,2})\b/g,'$1.$2').matchAll(/\d+(?:\.\d{1,2})?/g)].map(x=>Number(x[0]));if(!nums.length){const w=singlePrice(text)??g9Prices(text,false)[0]??null;if(w!==null)nums=[w]}if(nums.length!==1||!(nums[0]!>0)||nums[0]!>200)return null
 if(o.refs.some(r=>plain(r.name).length>=4&&(' '+p+' ').includes(' '+plain(r.name)+' ')))return null
 const m=ms[0]!,fs=(m.formulas??[]) as {name:string,price:number,id?:string}[],want=fm[2]==='completo'?'completo':'solo '+fm[2],f=fs.find(x=>plain(x.name)===want)??(fm[2]!=='completo'?fs.find(x=>plain(x.name).includes(fm[2]!)):undefined);if(!f||!(f as any).id)return null
 const price=Math.round(nums[0]!*100)/100
 if(Math.abs(Number(f.price)-price)<0.005)return{kind:'info',text:'Il *'+f.name+'* del '+mLabel(m.name)+' è già *'+euroF(price)+'*: non ho cambiato nulla.'}
 return{kind:'fix',actions:[{kind:'set_formula',menuId:m.id,menuName:m.name,formulaId:(f as any).id,isNew:false,name:f.name,price,before:Number(f.price)} as MenuAction],reply:'*'+f.name+'* del '+mLabel(m.name)+': da '+euroF(Number(f.price))+' a *'+euroF(price)+'*.',learn:[]}}

// ---------- proposta con la lettura più probabile (23/10 sera, Manuel: domande intelligenti) ----------
/** Il pezzo dubbio letto nel modo più probabile (stessa regola della divisione senza domanda). */
function guessNames(d:Doubt,section:string|null,lexicon:Lexicon|null):string[]{const W=plain(d.one).split(' ').filter(Boolean),pcs=splitPieces(W,{lexicon,section},false)
 // 28/10 sera: la lettura proposta usa anche gli indizi di confine senza virgola (parole che aprono un piatto, piatti «da soli»)
 const parts=(pcs.length>1?d.parts:[d.one]).flatMap(x=>{const r=splitNamesX(tokens(x),[],{lexicon,section,ask:false}).names;return r.length?r:[x]})
 return parts}
/** 28/10 sera: piano da far confermare quando la lettura indovina qualcosa: un pezzo dubbio, un confine senza virgola (`guessed`) o un
 * piatto NUOVO senza sottomenu detto (messo per portata). Ogni nome finisce in una lista col suo sottomenu; `unplaced` = senza sottomenu.
 * null = niente da indovinare (si scrive subito). Mai con un sottomenu sconosciuto (lo segnala la risposta normale). */
function guessedPlan(info:MenuInfo,parse:InsertParse):{lists:InsertParse['lists'],unplaced:string[]}|null{
 if(parse.lists.some(l=>!l.secId))return null
 const fresh=parse.loose.filter(n=>!findExisting(n,null,info.items))
 if(!parse.guessed&&!parse.lists.some(l=>l.doubts?.length)&&!fresh.length)return null
 const lists=parse.lists.map(l=>({...l,names:[...l.names]})),unplaced:string[]=[]
 const add=(secId:string,word:string,n:string)=>{let l=lists.find(x=>x.secId===secId);if(!l){l={secId,word,names:[]};lists.push(l)}if(!l.names.includes(n))l.names.push(n)}
 for(const n of parse.loose){const ex=findExisting(n,null,info.items),s=ex?info.secs.find(x=>x.id===ex.sectionId)??null:courseSection(n,info.secs)??(info.secs.length===1?info.secs[0]!:null)
  if(s)add(s.id,s.name,n);else unplaced.push(n)}
 return{lists,unplaced}}
function proposeFrom(info:MenuInfo,parse:InsertParse,clearIds:string[],vocab:string[],lexicon:Lexicon|null,unplaced:string[]=[]):RuleResult{
 // 30/10 (Manuel: «avrebbe dovuto chiedere fagiolini e patate sono separati o insieme?»): il pezzo dubbio NON si indovina: resta intero
 // nella proposta e si chiede esplicitamente «1 piatto o 2?».
 const pdoubts:PropDoubt[]=[]
 const lists=parse.lists.filter(l=>l.secId).map(l=>{const ds=(l.doubts??[]).map(d=>{const one=newName(d.one,vocab),g=guessNames(d,info.secs.find(x=>x.id===l.secId)?.name??null,lexicon),parts=(g.length>1?g:d.parts).map(n=>newName(n,vocab));if(parts.length>1)pdoubts.push({secId:l.secId!,one,parts});return{at:d.at,names:[one]}})
  return{secId:l.secId!,names:inOrder(l.names.map(n=>newName(n,vocab)),ds)}}).filter(l=>l.names.length)
 const ids=new Set(clearIds),secs=info.secs.filter(x=>info.items.some(r=>ids.has(r.id)&&r.sectionId===x.id))
 const head=lists.length===1&&!secs.some(x=>x.id!==lists[0]!.secId)?'Ho capito così, nei *'+info.secs.find(x=>x.id===lists[0]!.secId)!.name+'* del '+mLabel(info.menu.name)+':':'Ho capito così, nel '+mLabel(info.menu.name)+':'
 const out=[head]
 if(clearIds.length)out.push('Tolgo '+andList(info.items.filter(r=>ids.has(r.id)).map(r=>r.name))+'.')
 for(const l of lists){const sec=info.secs.find(x=>x.id===l.secId)!;out.push((lists.length>1||!head.includes('nei *')?'*'+sec.name+'*\n':'')+l.names.map(n=>'• '+n).join('\n'))}
 if(unplaced.length)out.push('Non so in quale sottomenu mettere '+andList(unplaced.map(n=>'*'+newName(n,vocab)+'*'))+': scrivimelo, per esempio «nei secondi inserisci '+newName(unplaced[0]!,vocab).toLowerCase()+'».')
 // nessun piatto da proporre (solo nomi senza sottomenu): una domanda, nessuna scrittura
 if(!lists.length)return{kind:'info',text:'Non ho cambiato nulla. '+out.slice(1).join(' ')}
 if(pdoubts.length){out.push(doubtLine(pdoubts[0]!));return{kind:'ask',question:out.join('\n\n'),wait:{kind:'propose',menuId:info.menu.id,clearIds,lists,doubts:pdoubts}}}
 out.push(parse.guessed?'Va bene? *Non li ho ancora scritti*: rispondi *sì* e li scrivo, oppure riscrivimi i piatti separati da una virgola.':'Va bene? *Non li ho ancora scritti*: rispondi *sì* e li scrivo, oppure scrivimi cosa correggere.')
 return{kind:'ask',question:out.join('\n\n'),wait:{kind:'propose',menuId:info.menu.id,clearIds,lists}}}
/** 30/10: la domanda esplicita su un pezzo dubbio. */
export const doubtLine=(d:{one:string,parts:string[]})=>'Un dubbio: *'+d.one+'* è un piatto solo o sono '+(d.parts.length===2?'due':d.parts.length)+' piatti separati ('+d.parts.join(', ')+')?\nRispondi *1* se è un piatto solo, *'+d.parts.length+'* se sono separati.'
/** 30/10: risolve il primo dubbio della proposta con la risposta («1/insieme» o «2/separati»). */
function resolveDoubt(lists:{secId:string,names:string[]}[],d:PropDoubt,ans:'one'|'split'){return lists.map(l=>l.secId!==d.secId?l:{...l,names:l.names.flatMap(n=>plain(n)===plain(d.one)?(ans==='one'?[n]:d.parts):[n])})}
/** 28/10 sera (audit): la stessa proposta mostrata di nuovo (dopo una risposta che non è sì/no), con una riga davanti. Nessuna scrittura. */
function reProposal(info:MenuInfo,w:{clearIds:string[],doubts?:PropDoubt[]},lists:{secId:string,names:string[]}[],lead:string):RuleResult{
 const ids=new Set(w.clearIds),out=[lead]
 // 30/10: i dubbi ancora aperti restano (solo quelli il cui piatto intero è ancora nella proposta)
 const doubts=(w.doubts??[]).filter(d=>lists.some(l=>l.secId===d.secId&&l.names.some(n=>plain(n)===plain(d.one))))
 if(w.clearIds.length)out.push('Tolgo '+andList(info.items.filter(r=>ids.has(r.id)).map(r=>r.name))+'.')
 for(const l of lists){const sec=info.secs.find(x=>x.id===l.secId);if(sec)out.push('*'+sec.name+'* del '+mLabel(info.menu.name)+'\n'+l.names.map(n=>'• '+n).join('\n'))}
 if(doubts.length){out.push(doubtLine(doubts[0]!));return{kind:'ask',question:out.join('\n\n'),wait:{kind:'propose',menuId:info.menu.id,clearIds:w.clearIds,lists,doubts}}}
 out.push('Rispondi *sì* per scriverli, *no* per lasciare stare, oppure riscrivimeli separati da una virgola.')
 return{kind:'ask',question:out.join('\n\n'),wait:{kind:'propose',menuId:info.menu.id,clearIds:w.clearIds,lists}}}
/** «c'è la carbonara (nel menu cena)?», «avete il tiramisù?», «c'è ancora la coppa a pranzo?» → risposta dal menu. null = non è questa domanda. */
function presenceAnswer(text:string,o:RuleInput):RuleResult|null{
 const p=plain(text),m=p.match(/^(?:(?:ma|e|allora|scusa|senti|ciao)\s+)*(?:c e|ci sono|avete|c e ancora|ci sono ancora)\s+(?:ancora\s+)?(.+)$/)
 // 28/10 sera (verifica): solo domande («?» o frase corta), mai annunci («abbiamo finito la coppa», «c'è un errore»)
 if(!m||CLEAR_V.test(p)||INSERT_V.test(p)||hasDigits(p)||!(/\?\s*$/.test(text)||p.split(' ').length<=6)||/\b(?:finit\w*|esaurit\w*|terminat\w*|nuovo|visto|manca\w*|mett\w*|errore|sbagli\w*|problem\w*|capit\w*|fatto|fai|solo|rimast\w*)\b/.test(p))return null
 const ms=menusAll(text,o.menus),t=tokens(m[1]!),sk=menuSpans(t,o.menus),said=swNameToks(t.filter((x,i)=>!sk.has(i)&&!['?','sera','pranzo','cena','stasera','oggi','mezzogiorno'].includes(x.w))).map(z=>z.raw).join(' ').replace(/\?+/g,'').trim()
 const ps=plain(said);if(!ps||ps.split(' ').length>6||COURSES.includes(ps)||o.sections.some(s=>sameSection(s.name,ps))||/\b(?:qualcuno|qualcosa|niente|problem\w*|modo|tempo|posto|menu)\b/.test(ps))return null
 const scope=o.refs.filter(r=>!ms.length||ms.some(x=>x.name===r.menu)),hits=scope.filter(r=>sameName(r.name,said)||(' '+plain(r.name)+' ').includes(' '+ps+' '))
 const where=(r:MenuRef)=>'nei *'+(r.section??'')+'* del '+mLabel(r.menu)
 const inM=ms.length===1?'nel '+mLabel(ms[0]!.name):'nel menu'
 if(!hits.length){const sc=courseSection(said,o.sections.filter(x=>ms.length!==1||x.menu===ms[0]!.name));return{kind:'info',text:'No, '+inM+' non c’è *'+said+'*.'+(sc?' Se vuoi aggiungerlo scrivimi per esempio «nei '+plain(sc.name).split(' ')[0]+' inserisci '+said.toLowerCase()+'».':'')}}
 const vis=hits.filter(r=>!r.hidden),av=vis.filter(r=>r.available!==false)
 if(!vis.length)return{kind:'info',text:'*'+hits[0]!.name+'* c’è, ma è nascosto: i clienti non lo vedono.'}
 if(!av.length)return{kind:'info',text:'*'+vis[0]!.name+'* c’è '+where(vis[0]!)+', ma è segnato *finito*. Se è tornato scrivimi «'+plain(vis[0]!.name)+' è tornato».'}
 return{kind:'info',text:'Sì: '+av.slice(0,3).map(r=>'*'+r.name+'* '+where(r)).join('; ')+(av.length>3?'; e altri':'')+'.'}}
/** Esempio di piatti adatto al sottomenu (mai «lasagna» nei Contorni). */
export const exampleFor=(sec:string)=>{const k=plain(sec);return /contorn|verdur/.test(k)?'patate al forno, insalata mista':/second/.test(k)?'tagliata, orata al forno':/dolc|dessert/.test(k)?'tiramisù, panna cotta':/antipast/.test(k)?'bruschette, tagliere':/pizz/.test(k)?'margherita, diavola':'lasagna, carbonara'}
/** 28/10 sera (audit): cortesie e attese dopo «Ora scrivimi i piatti nuovi» (la richiesta resta aperta) e ripensamenti (si spiega «annulla»). */
const COURTESY=/^(?:(?:ok(?:ay)?|va bene|bene|perfetto|ottimo|grazie(?: mille)?|si|certo|d accordo|aspetta|un attimo|un momento|attimo|tra poco|dopo|adesso|ora|subito|arrivo|ci penso|fammi pensare|ora te li (?:mando|scrivo)|adesso te li (?:mando|scrivo)|te li (?:mando|scrivo))\s*)+$/
const REGRET=/^(?:no|no no|ho sbagliato|scusa ho sbagliato|non volevo|no non volevo|no aspetta(?: non volevo)?|torna indietro|rimetti (?:tutto )?come prima|come prima|ripristina|errore|sbagliato)$/
function applyProposal(info:MenuInfo,w:{clearIds:string[]},lists:{secId:string,names:string[]}[],vocab:string[]):RuleResult{
 const b=buildInsert(info,{lists:lists.map(l=>({secId:l.secId,word:info.secs.find(x=>x.id===l.secId)?.name??'',names:l.names})),loose:[]},vocab)
 const old=info.items.filter(r=>w.clearIds.includes(r.id)&&!b.touched.has(r.id)),actions=[...old.map(r=>({kind:'delete',id:r.id,soft:true}) as MenuAction),...b.actions]
 if(!actions.length)return{kind:'info',text:'Il '+mLabel(info.menu.name)+' è già così: non ho cambiato nulla.'}
 const csecs=info.secs.filter(x=>old.some(r=>r.sectionId===x.id)),wholeMenu=info.items.length>0&&info.items.every(r=>w.clearIds.includes(r.id))
 const report:RuleReport={menu:info.menu.name,fixed:true,cleared:old.map(r=>r.name),deleteWord:true,sections:b.sections,unknownSecs:b.unknownSecs,notPlaced:[...b.notPlaced],...(csecs.length&&!wholeMenu?{clearedSecs:csecs.map(x=>({secId:x.id,name:x.name}))}:{})}
 return{kind:'apply',menu:info.menu,actions,report,ask:null}}

// ---------- domanda del modello «Vuoi aggiungere questi piatti nei Primi…?» senza azioni (23/10, chat Luisa) ----------
/** I piatti del messaggio del titolare per una domanda di aggiunta che nomina UN sottomenu (e il suo Menu): azioni pronte e la domanda
 * con l'elenco, così il «sì» le applica. null = non si capisce (la domanda diventa una domanda specifica). */
export function insertForQuestion(question:string,text:string,o:{menus:RuleMenu[],sections:SectionRef[],refs:MenuRef[],lexicon?:Lexicon|null,history?:{role:string,text:string,at:number}[]}):{actions:MenuAction[],question:string}|null{
 const qm=menusIn(question,o.menus),m=qm.length===1?qm[0]!:(()=>{const c=contextMenu(o.history??[],o.menus);return c})();if(!m||m.pricing!=='fisso')return null
 const info=infoOf(m,o.sections,o.refs),qt=tokens(question),qs=mentions(qt,info.secs,menuSpans(qt,o.menus)).filter(x=>x.secId);const secIds=[...new Set(qs.map(x=>x.secId))];if(secIds.length!==1)return null
 const sec=info.secs.find(x=>x.id===secIds[0])!,p=plain(text);if(OTHER.test(p)||hasDigits(p)||CLEAR_V.test(p)||/\?/.test(text))return null
 const vocab=o.refs.map(r=>r.name),toks=tokens(text),sk=menuSpans(toks,o.menus),names=splitNamesX(toks.filter((x,i)=>!sk.has(i)),vocab,{lexicon:o.lexicon,section:sec.name,ask:false}).names
 if(!names.length||names.some(n=>NOT_DISH.test(plain(n))||COURSES.includes(plain(n))||info.secs.some(x=>sameSection(x.name,n))))return null // 30/10 sera: «Contorni» non è un piatto
 const b=buildInsert(info,{lists:[{secId:sec.id,word:sec.name,names}],loose:[]},vocab);if(!b.actions.length)return null
 const list=b.actions.map(a=>'• '+(a.kind==='create'?(a as any).name:info.items.find(r=>r.id===(a as any).id)?.name??'')).filter(x=>x.length>2)
 return{actions:b.actions,question:'Aggiungo nei *'+sec.name+'* del '+mLabel(m.name)+':\n'+[...new Set(list)].join('\n')+'\n\nRispondi *sì* per aggiungerli, oppure riscrivimi i piatti.'}}

// ---------- risposta (formato strutturato v164) ----------
/** Testo della risposta: titolo per Menu, blocchi per sottomenu con un piatto per riga, note su ciò che non è entrato, «annulla». */
export function ruleReply(r:RuleReport,itemsBefore:MenuRef[],actions:MenuAction[],wrote=true,extra=''):string{
 const out:string[]=[],secNames=[...new Set(itemsBefore.map(i=>i.sectionId))]
 const visibleAfter=(secId:string)=>{const vis=itemsBefore.filter(i=>i.sectionId===secId&&!actions.some(a=>(a.kind==='delete'||a.kind==='hidden'&&(a as any).value)&&(a as any).id===i.id)&&(!i.hidden||actions.some(a=>a.kind==='hidden'&&(a as any).id===i.id&&!(a as any).value))).map(i=>i.name)
  return [...vis,...actions.filter(a=>a.kind==='create'&&a.sectionId===secId).map(a=>(a as any).name as string)]}
 void secNames
 const ins=r.sections.filter(s=>s.created.length||s.shown.length||s.already.length)
 const block=(secId:string,name:string)=>{const vis=visibleAfter(secId),created=new Set(r.sections.find(x=>x.secId===secId)?.created??[]);return '*'+name+'*\n'+(vis.length?vis.map(n=>'• '+n+(created.has(n)?' (nuovo)':'')).join('\n'):'• nessun piatto')}
 if(r.swapOut?.length){
  // 24/10: sostituzione «togli X metti Y»: titolo, i sottomenu toccati come sono adesso, cosa è stato tolto
  out.push('*'+(/^men[uù]\b/i.test(r.menu.trim())?r.menu.trim():'Menu '+r.menu.trim())+' aggiornato*')
  for(const x of r.sections)out.push(block(x.secId,x.name))
  out.push((r.swapOut.length===1?'Tolto: ':'Tolti: ')+r.swapOut.map(n=>'*'+n+'*').join(', ')+'.'+(r.soldOut?.length?' Finit'+(r.soldOut.length===1?'o':'i')+': '+r.soldOut.map(n=>'*'+n+'*').join(', ')+'.':''))}
 else if(r.clearedSecs?.length){
  // 23/10 (chat Luisa): sottomenu svuotati (± piatti nuovi): titolo, blocchi dei sottomenu toccati, piatti eliminati, invito a scrivere i nuovi.
  out.push('*'+(/^men[uù]\b/i.test(r.menu.trim())?r.menu.trim():'Menu '+r.menu.trim())+' aggiornato*')
  const done=new Set<string>();for(const c of r.clearedSecs){done.add(c.secId);out.push(block(c.secId,c.name))}
  for(const x of ins)if(!done.has(x.secId))out.push(block(x.secId,x.name))
  if(r.cleared.length)out.push('Eliminati: '+r.cleared.join(', ')+'.')
  if(!ins.some(x=>x.created.length||x.shown.length))out.push('Ora scrivimi i piatti nuovi, per esempio «nei '+plain(r.clearedSecs[0]!.name).split(' ')[0]+' inserisci lasagna, carbonara».')}
 else if(r.cleared.length&&!ins.length){
  out.push('*'+(/^men[uù]\b/i.test(r.menu.trim())?r.menu.trim():'Menu '+r.menu.trim())+' svuotato*')
  const secs=[...new Set(itemsBefore.map(i=>i.section??'').filter(Boolean))]
  out.push('Ho eliminato '+(r.kept?.length?(r.cleared.length===1?'1 piatto':r.cleared.length+' piatti'):r.cleared.length===1?'l’unico piatto':(/^(?:8|11)/.test(String(r.cleared.length))?'tutti gli ':'tutti i ')+r.cleared.length+' piatti')+'. '+(secs.length?'I sottomenu ('+andList(secs)+')':'I sottomenu')+(r.fixed?' e i prezzi fissi restano':' restano')+' come sono.')
  out.push('Eliminati: '+r.cleared.join(', ')+'.')
  out.push('Ora scrivimi i piatti nuovi, per esempio «nei primi inserisci carbonara, lasagne».')}
 else if(ins.length&&!wrote&&ins.every(x=>!x.created.length&&!x.shown.length)){const alr=ins.flatMap(x=>x.already.map(n=>'*'+n+'*'+' ('+x.name+')'))
  out.push((alr.length===1?alr[0]+' è già nel ':andList(alr)+' sono già nel ')+mLabel(r.menu)+': non ho cambiato nulla.')}
 else if(ins.length){
  out.push('*'+(/^men[uù]\b/i.test(r.menu.trim())?r.menu.trim():'Menu '+r.menu.trim())+' aggiornato*')
  if(r.cleared.length)out.push('Ho eliminato gli altri '+(r.cleared.length===1?'piatto':r.cleared.length+' piatti')+' del menu. Eliminati: '+r.cleared.join(', ')+'.')
  for(const s of ins){const vis=visibleAfter(s.secId),created=new Set(s.created)
   out.push('*'+s.name+'*\n'+(vis.length?vis.map(n=>'• '+n+(created.has(n)?' (nuovo)':'')).join('\n'):'• nessun piatto'))}
  }
 const secList=andList([...new Set(itemsBefore.map(i=>i.section??'').filter(Boolean))].map(x=>'*'+x+'*'))
 for(const u of r.unknownSecs)out.push('Non ho messo '+andList(u.names.map(n=>'*'+n+'*'))+': nel '+mLabel(r.menu)+' non c’è il sottomenu *'+capW(u.word)+'*'+(secList?' (ci sono '+secList+')':'')+'. Dimmi in quale metterl'+(u.names.length>1?'i':'o')+'.')
 if(r.kept?.length)out.push('Restano: '+andList(r.kept.map(n=>'*'+n+'*'))+'.')
 if(r.notFound?.length)out.push('Non trovo nel '+mLabel(r.menu)+' '+andList(r.notFound.map(n=>'*'+n+'*'))+': non l'+(r.notFound.length>1?'i':'o')+' ho toccat'+(r.notFound.length>1?'i':'o')+'.')
 if(r.notPlaced.length)out.push('Non ho messo '+andList(r.notPlaced.map(n=>'*'+n+'*'))+': dimmi in quale sottomenu'+(secList?' ('+secList.replace(/ e (?=\*[^*]+\*$)/,' o ')+')':'')+', per esempio «nei '+(plain([...new Set(itemsBefore.map(i=>i.section??'').filter(Boolean))][0]??'primi'))+' inserisci '+r.notPlaced[0]!.toLowerCase()+'».')
 if(extra)out.push(extra)
 if(wrote)out.push('Per tornare come prima scrivi *annulla* entro 10 minuti.')
 return out.join('\n\n')}

// ---------- sostituzione giornaliera letta dal server (bug 16:37 Victoria «trovo più sottomenu Primi») ----------
/** «stasera a cena metti primi: A e B, secondi C, contorni D» / «nel menu del giorno primi carbonara e pasta e fagioli»: Menu a prezzo
 * fisso DETTO nel messaggio + liste per sottomenu che sono tutte sottomenu di quel Menu, nessun altro comando. null = resta al modello. */
export function dailyReplaceParse(text:string,menus:RuleMenu[],sections:SectionRef[],refs:MenuRef[],lexicon:Lexicon|null=null):{menu:RuleMenu,lists:{secId:string,names:string[]}[],ask?:Extract<RuleResult,{kind:'ask'}>}|null{
 const p=plain(text);if(STRONG_INSERT.test(p)||OTHER.test(p)||hasDigits(p)||NEG.test(p)||CLEAR_V.test(p)||/\?/.test(text)||QUESTION_W.test(p)||HEDGE.test(p))return null // 28/10 sera: «potrei mettere la tagliata nei secondi…» sostituiva i Secondi
 const ms=menusIn(text,menus);if(ms.length!==1||ms[0]!.pricing!=='fisso')return null
 const m=ms[0]!,secs=sections.filter(s=>s.menu===m.name),ip=parseInsert(text,secs,menus,refs.map(r=>r.name),{lexicon,ask:true})
 if(!ip.lists.length||ip.loose.length||ip.lists.some(l=>!l.secId||!(l.names.length||l.doubts?.length)))return null
 const said=(l:InsertParse['lists'][number])=>[...l.names,...(l.doubts??[]).map(d=>d.one)]
 // 24/10 (batteria: «cosa c è nei primi a pranzo» → Primi ELIMINATI e piatto «A»): una domanda o un pezzo che non è un piatto non è mai una sostituzione
 if(ip.lists.some(l=>said(l).some(n=>plain(n).length<3||NOT_DISH.test(plain(n)))))return null
 // 28/10 sera: «i contorni del menu cena sono buoni» non è una sostituzione (nessun nome da cibo)
 const vocab=refs.map(r=>r.name);if(ip.lists.some(l=>said(l).some(n=>!foodish(n,vocab)&&!refs.some(r=>sameName(r.name,n)))))return null
 // 30/10 (decisione Manuel «qualsiasi dubbio si chiede»): un pezzo dubbio («contorni fagiolini e patate») o un confine indovinato non si
 // scrive: proposta della sostituzione (via i piatti di adesso dei sottomenu detti) con la domanda; la risposta scrive.
 if(ip.guessed||ip.lists.some(l=>l.doubts?.length)){const info=infoOf(m,sections,refs),ids=new Set(ip.lists.map(l=>l.secId!))
  const clearIds=info.items.filter(r=>ids.has(r.sectionId??'')&&!ip.lists.some(l=>l.secId===r.sectionId&&said(l).some(n=>sameName(r.name,n)))).map(r=>r.id)
  const r=proposeFrom(info,{lists:ip.lists,loose:[],...(ip.guessed?{guessed:true}:{})},clearIds,vocab,lexicon)
  if(r.kind==='ask')return{menu:m,lists:[],ask:r}}
 return{menu:m,lists:ip.lists.map(l=>({secId:l.secId!,names:l.names}))}}

// ---------- sostituzione in una frase (24/10, chat Manuel 18:09 «menu mezzogirno togli lasagna metti rigatoni») ----------
// «togli X (e) metti Y», «al posto della X (metti) Y», «invece della X fai Y», «cambia/sostituisci X con Y», «X no, metti Y»: UNA operazione
// letta dal server = X eliminato (annulla 10 minuti) + Y nel sottomenu di X, nello stesso Menu. X deve essere un piatto che c'è (nome
// intero, inizio del nome, plurale o refuso); più piatti con quel nome in Menu diversi e nessun Menu detto → UNA domanda (1. 2.), il
// numero/«sì»/il nome eseguono tutta la sostituzione. Prima: «togli X e metti Y» con il Menu detto inseriva Y e perdeva «togli X»;
// senza «nei <sottomenu>» il validatore rifiutava la creazione e chiedeva «intendi *X*?» su un nome esatto, poi il «sì» non faceva nulla.
/** Refusi delle parole del pasto («mezzogirno», «pranzzo», «stassera») e «da 12» a inizio messaggio = il Menu da 12. */
export function fixMealWords(text:string):string{
 const near=(w:string,t:string,max:number)=>{if(w===t)return true;if(Math.abs(w.length-t.length)>max)return false;const d:number[][]=[];for(let i=0;i<=w.length;i++){d[i]=[i];for(let j=1;j<=t.length;j++)d[i]![j]=i?Math.min(d[i-1]![j]!+1,d[i]![j-1]!+1,d[i-1]![j-1]!+(w[i-1]===t[j-1]?0:1)):j}return d[w.length]![t.length]!<=max}
 let out=text.replace(/[A-Za-zÀ-ÿ]+/g,w=>{const p=plain(w);if(p.length>=8&&p!=='mezzogiorno'&&/^mez/.test(p)&&near(p,'mezzogiorno',2))return 'mezzogiorno';if(p.length>=5&&p!=='pranzo'&&/^pr/.test(p)&&!/^(?:prezz|pront|prima|primi|primo|prend|prov|pran[zs]i)/.test(p)&&near(p,'pranzo',1))return 'pranzo';if(p.length>=6&&p!=='stasera'&&/^sta/.test(p)&&!/^(?:stas|stat|stam)/.test(p.slice(0,4))&&near(p,'stasera',1))return 'stasera';return w})
 out=out.replace(/^(\s*(?:(?:ok|allora|ehm|per|x)\s+)?)da\s+(\d{1,3}(?:[.,]\d{1,2})?)(\s*(?:euro|eur|€))?(?=\s)/i,'$1menu da $2$3')
 return out}
const SW_OUT=/^(?:togli\w*|toglie\w*|lev[ai]\w*|levare|elimin\w*|cancell\w*|rimuov\w*|via|butta\w*)$/
const SW_IN=/^(?:metti|mettici|mettiamo|mettete|mettere|mettimi|metto|aggiung\w*|agiung\w*|inser\w*|fai|facciamo|fate|faccio)$/
const SW_SUB=/^(?:cambia\w*|cambi|sostituisc\w*|sostituire|scambia\w*|rimpiazz\w*)$/
const SW_LEAD=new Set(['ok','allora','ehm','no','scusa','e','ed','poi','oggi','adesso','ora','quindi','dai','anche','senti','ciao','buongiorno','allora','per','favore','mi','raccomando','ah','ecco','vabbe','va','bene','si'])
const SW_ART=new Set(['il','lo','la','l','i','gli','le','un','uno','una','dei','degli','delle','del','della','dello','dell','di','d'])
const SW_STOP=/^(?:finit\w*|esaurit\w*|prezz(?:o|i|ario|ari)|euro|cost(?:a|ano|are|ava|avano|o|i|era|erebbe)|foto|rinomin\w*|spost\w*|evidenz\w*|promo\w*|scont\w*|alz\w*|abbass\w*|aument\w*|diminu\w*|nascond\w*|annull\w*|\d.*)$/
export type SwapWait={kind:'swap',text:string,word:string,options:string[],/** 30/10 sera: scelte già confermate (più domande di fila) */forced?:Record<string,string>}
type SwapCl={out:Tok[],in:Tok[]}
/** Clausole di sostituzione del testo (già senza parole del Menu). null = non è una sostituzione. */
function swapClauses(t:Tok[]):SwapCl[]|null{
 const W=t.map(x=>x.w),cls:SwapCl[]=[]
 let i=0
 const skipLead=()=>{while(i<W.length&&(SW_LEAD.has(W[i]!)||COURSES.includes(W[i]!)||(PREP.has(W[i]!)&&W[i+1]!=='posto')||W[i]==='a'||[',',';',':'].includes(W[i]!)))i++}
 // 28/10 (frasi nuove 010: «via lasagna e via arrosto, metti rigatoni e salsiccia»): «e via / , togli» continua l'elenco da togliere.
 const findIn=(from:number)=>{for(let k=from;k<W.length;k++){if(SW_IN.test(W[k]!))return k;if(SW_OUT.test(W[k]!)&&k>from&&!['e','ed',','].includes(W[k-1]!))return -1}return -1}
 const nextOut=(from:number)=>{for(let k=from;k<W.length;k++){if(SW_OUT.test(W[k]!)&&!(['e','ed',','].includes(W[k-1]??'')&&findIn(k+1)>k)||SW_SUB.test(W[k]!)||(W[k]==='al'&&W[k+1]==='posto')||(W[k]==='invece'&&k>from))return k}return W.length}
 const isSecW=(w:string)=>COURSES.includes(w)
 const trimTail=(a:number,b:number)=>{let e=b;while(e>a&&(SW_LEAD.has(W[e-1]!)||isSecW(W[e-1]!)||PREP.has(W[e-1]!)||[',',';',':','e','ed'].includes(W[e-1]!)))e--;return e}
 while(i<W.length){skipLead();if(i>=W.length)break
  let outA=-1,outB=-1,inA=-1,boundary=false
  if(SW_OUT.test(W[i]!)){outA=i+1;const k=findIn(outA);if(k<0)return cls.length?cls:null
   outB=k;while(outB>outA&&['e','ed',',',';','al','suo','posto','invece','ci','poi','anche'].includes(W[outB-1]!))outB--
   inA=k+1}
  else if(W[i]==='al'&&W[i+1]==='posto'||W[i]==='invece'){outA=i+(W[i]==='al'?2:1);const k=findIn(outA);if(k>=0){outB=k;inA=k+1}else{outB=-1;inA=-1;boundary=true}}
  else if(SW_SUB.test(W[i]!)){outA=i+1;boundary=true}
  else if(SW_IN.test(W[i]!)){// 28/10 (frasi nuove 004/008): «metti i ravioli al posto delle orecchiette», «metti le polpette invece della cotoletta»
   let k=-1;for(let j=i+1;j<W.length&&j<i+10;j++){if(W[j]==='al'&&W[j+1]==='posto'||W[j]==='invece'){k=j;break}if(SW_OUT.test(W[j]!)||SW_IN.test(W[j]!)||SW_SUB.test(W[j]!))break}
   if(k<0)return cls.length?cls:null
   const oA=k+(W[k]==='al'?2:1),oEnd=trimTail(oA,nextOut(oA));cls.push({out:t.slice(oA,oEnd),in:t.slice(i+1,trimTail(i+1,k))});i=oEnd;continue}
  else{// «X no (,) metti Y»
   const k=W.indexOf('no',i);if(k>i&&k<i+8&&(SW_IN.test(W[k+1]??'')||[',',';'].includes(W[k+1]??'')&&SW_IN.test(W[k+2]??''))){outA=i;outB=k;inA=k+(SW_IN.test(W[k+1]!)?2:3)}else return cls.length?cls:null}
  if(boundary){// confine da trovare dopo: «al posto di X Y», «cambia X con Y»
   const end=trimTail(outA,nextOut(outA+1));cls.push({out:t.slice(outA,end),in:[]});(cls[cls.length-1] as any).open=true;i=end;continue}
  const end=trimTail(inA,nextOut(inA));cls.push({out:t.slice(outA,outB),in:t.slice(inA,end)});i=end}
 return cls.length?cls:null}
const swNameToks=(x:Tok[])=>{let a=0,b=x.length;while(a<b&&(SW_ART.has(x[a]!.w)||SW_LEAD.has(x[a]!.w)||SW_OUT.test(x[a]!.w)))a++;while(b>a&&(SW_ART.has(x[b-1]!.w)||[',',';',':'].includes(x[b-1]!.w)))b--;return x.slice(a,b)}
/** Piatti esistenti con quel nome detto: nome intero → inizio del nome / parole contenute → refuso; il primo livello che trova vince. */
function swapFind(said:string,items:MenuRef[]):MenuRef[]{
 const s=sig(said);if(!s.length||said.length<3)return[]
 const ex=items.filter(r=>sameName(r.name,said));if(ex.length)return ex
 const wEq=(a:string,b:string)=>a===b||stem(a)===stem(b)||(a.length>=5&&b.length>=5&&lev1(a,b))
 const sub=items.filter(r=>{const n=sig(r.name);return s.every((w,k)=>n[k]!==undefined&&wEq(w,n[k]!))});if(sub.length)return sub
 const lev2=(a:string,b:string)=>{if(Math.abs(a.length-b.length)>2)return false;const d:number[][]=[];for(let i=0;i<=a.length;i++){d[i]=[i];for(let j=1;j<=b.length;j++)d[i]![j]=i?Math.min(d[i-1]![j]!+1,d[i]![j-1]!+1,d[i-1]![j-1]!+(a[i-1]===b[j-1]?0:1)):j}return d[a.length]![b.length]!<=2}
 return items.filter(r=>{const n=sig(r.name);return s.length<=n.length&&s.every((w,k)=>w===n[k]||(w.length>=7&&n[k]!.length>=7&&lev2(w,n[k]!))||(w.length>=5&&n[k]!.length>=5&&lev1(w,n[k]!)))})}
/** Pezzi di X: tutto il nome se è un piatto, altrimenti diviso su «e» / virgola dove ogni parte è un piatto. */
function swapOuts(x:Tok[],items:MenuRef[]):{said:string,hits:MenuRef[]}[]|null{
 const nt=swNameToks(x);if(!nt.length)return null
 const whole=nt.map(z=>z.raw).join(' ').replace(/' /g,"'"),h=swapFind(whole,items);if(h.length)return[{said:whole,hits:h}]
 for(let k=1;k<nt.length-1;k++)if(['e','ed',',',';'].includes(nt[k]!.w)){const a=swapOuts(nt.slice(0,k),items),b=swapOuts(nt.slice(k+1),items);if(a&&b)return[...a,...b]}
 return null}
/** Risultato della sostituzione (null = non è una sostituzione o non la so leggere: decide il resto del flusso). */
export function swapTurn(o:RuleInput,forced:Record<string,string>={}):RuleResult|null{
 const raw=fixMealWords(shorthand(o.text.replace(/[🎤]/gu,' '))).trim().replace(/\b(?:al|a)\s+(?:suo|loro)\s+posto\b/gi,' ').replace(/\s+/g,' ')
 const text=stripMenuPrice(raw,o.menus)||raw,p=plain(text)
 // 28/10 sera (audit): «… anzi no», due comandi nello stesso messaggio («… e aggiungi nei primi …», «… e nodino con bistecca»): non si indovina
 if(/\banzi\b|\bvolevo dire\b/.test(p))return null
 if(!/\b(?:togli\w*|toglie\w*|lev[ai]\w*|via|elimin\w*|cancell\w*|rimuov\w*|butta\w*|posto|invece|cambi\w*|sostituisc\w*|scambia\w*|rimpiazz\w*|no)\b/.test(p))return null
 if(NEG.test(p)||/\?\s*$/.test(text)||/\btutt[ieoa]\b/.test(p))return null
 // 30/10 sera (revisione: «i contorni invece fagiolini e patate, …» toglieva i Tagliolini e metteva «Patate» nei Primi): «<portata>
 // invece …» è l'elenco nuovo di quella portata, non «invece di X»
 if(new RegExp('(?:^|\\s)(?:'+COURSES.join('|')+')\\s+invece\\b').test(p))return null
 const said=menusIn(raw,o.menus),t0=tokens(text),skip=menuSpans(t0,o.menus),t=t0.filter((x,k)=>!skip.has(k)&&!['sera','pranzo','cena','mezzogiorno','stasera','giorno','x'].includes(x.w))
 const cls=swapClauses(t);if(!cls)return null
 // ambito: Menu detto → Menu della conversazione → Menu a prezzo fisso → tutti
 const ctxM=said.length?null:contextMenu(o.history,o.menus,4)
 const scopes:MenuRef[][]=said.length?[o.refs.filter(r=>said.some(m=>m.name===r.menu))]:[...(ctxM?[o.refs.filter(r=>r.menu===ctxM.name)]:[]),o.refs.filter(r=>o.menus.some(m=>m.name===r.menu&&m.pricing==='fisso')),o.refs]
 const vocab=o.refs.map(r=>r.name),pairs:{out:MenuRef[],in:string[]}[]=[],soldOut:string[]=[]
 for(const c of cls){let outT=c.out,inT=c.in
  if((c as any).open){// confine: «al posto di X Y», «cambia X con/in Y»: X = il pezzo più lungo che è un piatto
   const nt=outT;let cut=-1
   for(let k=nt.length-1;k>=1;k--){const sep=['con','in','metti','fai'].includes(nt[k]!.w);const left=sep?nt.slice(0,k):nt.slice(0,k),right=sep?nt.slice(k+1):nt.slice(k);if(!right.length)continue
    if(left.length&&scopes.some(sc=>swapOuts(left,sc))){cut=k;outT=left;inT=right;break}}
   if(cut<0)return null}
  // coda «… e l'arrosto è finito» / «, la cotoletta è esaurita»: il piatto (nome intero di un piatto dello stesso ambito) segnato finito
  {const L=inT.length,last=inT[L-1]?.w??'';if(/^(?:finit\w*|esaurit\w*|terminat\w*)$/.test(last)){let v=L-1;if(['e','sono','so'].includes(inT[v-1]?.w??''))v--
    for(let j=v-1;j>=1;j--)if(['e','ed',',',';'].includes(inT[j]!.w)){const said=swNameToks(inT.slice(j+1,v)).map(z=>z.raw).join(' ').replace(/' /g,"'");let hit:MenuRef[]=[]
     for(const sc of scopes){hit=sc.filter(r=>!r.hidden&&sameName(r.name,said));if(hit.length)break}
     if(hit.length===1){soldOut.push(hit[0]!.id);inT=inT.slice(0,j);break}}}}
  if(inT.some(x=>SW_STOP.test(x.w)||SW_OUT.test(x.w)||SW_IN.test(x.w)||SW_SUB.test(x.w)))return null
  {const ei=inT.findIndex(x=>x.w==='e'||x.w==='ed');if(ei>=0&&inT.slice(ei+1).some(x=>x.w==='con'||x.w==='in'))return null}
  let outs:{said:string,hits:MenuRef[]}[]|null=null
  for(const sc of scopes){outs=swapOuts(outT,sc);if(outs)break}
  if(!outs)return null
  const resolved:MenuRef[]=[]
  // 28/10 (frasi nuove 032: «togli spinaci e patate al forno metti insalata»): un piatto con omonimi in più Menu segue il Menu degli
  // altri piatti della stessa frase che hanno un solo riscontro.
  const anchor=[...new Set(outs.filter(x=>x.hits.length===1).map(x=>x.hits[0]!.menu))]
  for(const x of outs){let hits=x.hits
   if(hits.length>1&&anchor.length===1){const am=hits.filter(h=>h.menu===anchor[0]);if(am.length===1)hits=am}
   if(forced[plain(x.said)]){const f=o.refs.find(r=>r.id===forced[plain(x.said)]);if(f)hits=[f]}
   if(hits.length>1){const vis=hits.filter(h=>!h.hidden);if(vis.length===1)hits=vis}
   if(hits.length>1){const fx=hits.filter(h=>o.menus.some(m=>m.name===h.menu&&m.pricing==='fisso'));if(fx.length===1)hits=fx}
   if(hits.length>1){const opts=hits.slice(0,4)
    return{kind:'ask',question:'Quale *'+capW(x.said)+'* tolgo?\n'+opts.map((h,k)=>(k+1)+'. *'+h.name+'* ('+h.menu+(h.section?' › '+h.section:'')+')').join('\n')+'\n\nRispondi col numero.',wait:{kind:'swap',text:o.text.slice(0,600),word:plain(x.said),options:opts.map(h=>h.id),forced} as any}}
   // 30/10 sera (decisione Manuel «qualsiasi dubbio si chiede»): un piatto da togliere trovato solo come refuso («fagiolini» →
   // Tagliolini…) non si toglie a ipotesi: «Intendi *X*?», il «sì» esegue tutta la sostituzione
   {const h=hits[0]!,sw=sig(x.said),sn=sig(h.name);if(!forced[plain(x.said)]&&!sameName(h.name,x.said)&&!sw.every((w,k)=>sn[k]!==undefined&&(w===sn[k]||stem(w)===stem(sn[k]!))))
    return{kind:'ask',question:'Intendi *'+h.name+'* ('+h.menu+(h.section?' › '+h.section:'')+')? Rispondi *sì* per toglierlo, oppure riscrivimi il nome del piatto. Non ho ancora cambiato niente.',wait:{kind:'swap',text:o.text.slice(0,600),word:plain(x.said),options:[h.id],forced} as any}}
   resolved.push(hits[0]!)}
  const nt=swNameToks(inT);if(!nt.length)return null
  // 28/10 (frasi nuove 012: «mettimi il pollo arrosto» → «Pollo»): fino a 3 parole senza «e»/virgole è UN piatto, anche se una parola è
  // il nome di un altro piatto del menu.
  const ins=(nt.length<=3&&!nt.some(z=>['e','ed',',',';'].includes(z.w))?[capW(nt.map(z=>z.raw).join(' ').replace(/' /g,"'"))]:splitNames(nt,vocab,{lexicon:o.lexicon??null})).map(n=>n.trim()).filter(Boolean)
  if(!ins.length||ins.some(n=>NOT_DISH.test(plain(n))||n.split(' ').length>8||!foodish(n,vocab)&&!o.refs.some(r=>sameName(r.name,n))))return null
  pairs.push({out:resolved,in:ins})}
 // tutto nello stesso Menu (mai sostituzioni a cavallo di più Menu in un messaggio)
 const menuName=pairs[0]!.out[0]!.menu;if(pairs.some(pp=>pp.out.some(r=>r.menu!==menuName)))return null
 const menu=o.menus.find(m=>m.name===menuName);if(!menu)return null
 if(menu.pricing!=='fisso')return null // alla carta il piatto nuovo vuole il prezzo: resta il percorso del modello
 const info=infoOf(menu,o.sections,o.refs)
 const outIds=new Set(pairs.flatMap(pp=>pp.out.map(r=>r.id)))
 const lists:InsertParse['lists']=[]
 for(const pp of pairs){const n=pp.in.length,m=pp.out.length
  pp.in.forEach((name,k)=>{const r=pp.out[n===m?k:Math.min(k,m-1)]!,sec=info.secs.find(s=>s.id===r.sectionId);if(!sec)return;const l=lists.find(x=>x.secId===sec.id);if(l)l.names.push(name);else lists.push({secId:sec.id,word:sec.name,names:[name]})})}
 // Y uguale a X («cambia la lasagna con la lasagna»): niente (28/10 sera: prima eliminava e ricreava il piatto, perdendo foto e allergeni)
 if(pairs.every(pp=>pp.in.length===pp.out.length&&pp.in.every((n,k)=>sameName(n,pp.out[k]!.name))))return{kind:'info',text:'È già così: '+andList(pairs.flatMap(pp=>pp.out.map(r=>'*'+r.name+'*')))+' resta com’è. Non ho cambiato nulla.'}
 const b=buildInsert({...info,items:info.items.filter(r=>!outIds.has(r.id))},{lists,loose:[]},vocab)
 const dels=[...outIds].map(id=>({kind:'delete',id,soft:true}) as MenuAction)
 const outNames=[...outIds].map(id=>o.refs.find(r=>r.id===id)!.name)
 const secs=b.sections.length?b.sections:[...new Set(pairs.flatMap(pp=>pp.out.map(r=>r.sectionId!)))].map(id=>({secId:id,name:info.secs.find(s=>s.id===id)?.name??'',created:[],shown:[],already:[]}))
 for(const pp of pairs)for(const r of pp.out)if(!secs.some(s=>s.secId===r.sectionId))secs.push({secId:r.sectionId!,name:r.section??'',created:[],shown:[],already:[]})
 const report:RuleReport={menu:menu.name,fixed:true,cleared:[],deleteWord:false,sections:secs,unknownSecs:b.unknownSecs,notPlaced:b.notPlaced,swapOut:outNames}
 const sold=soldOut.filter(id=>!outIds.has(id)&&o.refs.find(r=>r.id===id)?.menu===menu.name).map(id=>({kind:'available',id,value:false}) as MenuAction)
 if(soldOut.length&&!sold.length)return null
 for(const id of soldOut){const r=o.refs.find(x=>x.id===id)!;if(!report.sections.some(x=>x.secId===r.sectionId))report.sections.push({secId:r.sectionId!,name:r.section??'',created:[],shown:[],already:[]})}
 if(sold.length)report.soldOut=sold.map(a=>o.refs.find(r=>r.id===(a as any).id)!.name)
 // 29/10 (QA dal vivo «sostituisci le scaloppine al vino bianco con scaloppine al limone» → il nuovo finiva in fondo): uno al posto di
 // uno = stesso posto nel sottomenu (si crea subito dopo il vecchio, poi il vecchio si toglie).
 const at=(a:MenuAction)=>{if(a.kind!=='create')return a;for(const pp of pairs){if(pp.in.length!==pp.out.length)continue;const k=pp.in.findIndex(n=>sameName(n,a.name)||plain(newName(n,vocab))===plain(a.name));const r=k>=0?pp.out[k]:undefined;if(r&&r.sectionId===a.sectionId)return{...a,afterId:r.id} as MenuAction}return a}
 return{kind:'apply',menu,actions:[...b.actions.map(at),...dels,...sold],report}}
/** Risposta alla domanda «Quale *X* tolgo? 1. … 2. …» della sostituzione: numero, nome del Menu/piatto, o «sì» con una sola opzione. */
export function swapAnswer(o:RuleInput,w:SwapWait):RuleResult|null{
 const p=plain(o.text),num=p.match(/^(?:il |la |numero |n )?(\d)$/)?.[1]??(/^(?:il |la )?prim[oa]\b/.test(p)?'1':/^(?:il |la )?second[oa]\b/.test(p)?'2':null)
 const opts=w.options.map(id=>o.refs.find(r=>r.id===id)).filter((r):r is MenuRef=>!!r)
 let pick:MenuRef|undefined=num?opts[Number(num)-1]:undefined
 if(!pick){const ms=menusIn(fixMealWords(o.text),o.menus);const by=opts.filter(r=>ms.some(m=>m.name===r.menu));if(by.length===1)pick=by[0]}
 if(!pick&&opts.length===1&&isAffirmative(o.text))pick=opts[0]
 if(!pick)return null
 return swapTurn({...o,text:w.text,wait:null},{...(w.forced??{}),[w.word]:pick.id})}
