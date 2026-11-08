/** Bot titolare v2 — tutti i testi fissi (formato v164). Il motore compone solo con queste funzioni: niente stringhe inline.
 * Regole: niente emoji, mai la parola del lessico vietato (test v1), «Menu» con la maiuscola. Modulo puro.
 * Forma (decisione Manuel 04/11, «a volte mette testo disordinato, senza andare a capo»), uguale per tutte le risposte:
 * 1. prima riga = titolo breve in grassetto che dice l'esito (le domande cominciano con la domanda); mai due grassetti attaccati;
 * 2. riga vuota fra un blocco e l'altro (cosa ho fatto / elenco / dubbi / cosa fare ora), mai una frase incollata sotto un elenco;
 * 3. elenchi a puntini «•», uno per riga, quando le voci sono più di due (le domande con le opzioni restano numerate);
 * 4. l'ultima riga è l'azione, separata da una riga vuota;
 * 5. articoli giusti (`withArticle`: il/lo/la/l’/i/gli/le, anche con le preposizioni), frasi lunghe spezzate.
 * Il motore unisce i blocchi con una riga vuota (`join`) e riconosce `UNDO_TAIL` come blocco a sé: non cambiarne il testo. */
import {plain} from '../lib/twilio-menu-ai.js'
import {exampleFor} from '../lib/owner-brain-svuota.js'

/** «Menu Giorno» resta così; «Drinks» → «Menu Drinks». */
/** Nome del Menu come si scrive in una lista o in un esempio («Menu Giorno», «Alla carta»): mai «Menu» doppio. */
export const menuTitle=(name:string)=>{const n=name.trim();return /^men[uù]\b/i.test(n)?'Menu'+n.slice(4):n}
const hasMenuWord=(name:string)=>/^men[uù]\b/i.test(name.trim())
/** Come v1 `mLabel`: «*Menu Cena*» se il nome comincia con «Menu», altrimenti «Menu *Alla carta*». */
export const menuLabel=(name:string)=>hasMenuWord(name)?'*'+menuTitle(name)+'*':'Menu *'+name.trim()+'*'
export const andList=(xs:string[])=>xs.length<=1?xs.join(''):xs.slice(0,-1).join(', ')+' e '+xs[xs.length-1]
export const orList=(xs:string[])=>xs.length<=1?xs.join(''):xs.slice(0,-1).join(', ')+' o '+xs[xs.length-1]
const star=(x:string)=>'*'+x+'*'
const firstWord=(sec:string)=>plain(sec).split(' ')[0]||'primi'
export const cap=(x:string)=>x.charAt(0).toLocaleUpperCase('it')+x.slice(1)
/** Nome del Menu dentro un titolo in grassetto: «Menu Giorno», «Menu Alla carta» (niente grassetto annidato). */
const menuHead=(menu:string)=>hasMenuWord(menu)?menuTitle(menu):'Menu '+menu.trim()
/** Titolo dell'esito su un Menu: «*Menu Giorno aggiornato*», «*Menu Alla carta svuotato*». */
const menuDone=(menu:string,what:string)=>star(menuHead(menu)+' '+what)
const bullets=(xs:string[])=>xs.map(x=>'• '+x).join('\n')
/** Una o due voci in riga («Tolti: *A* e *B*.»), più di due a puntini sotto l'etichetta in grassetto («*Tolti:*\n• A\n• B\n• C»). */
const labeled=(one:string,many:string,names:string[])=>names.length>2?star(many+':')+'\n'+bullets(names):(names.length===1?one:many)+': '+andList(names.map(star))+'.'

// ---------- articoli ----------
export type Gender={pl:boolean,fem:boolean}
/** parole che la desinenza inganna (sottomenu e piatti comuni) */
const GENDER_EXC:Record<string,Gender>={pesce:{pl:false,fem:false},dolce:{pl:false,fem:false},pane:{pl:false,fem:false},latte:{pl:false,fem:false},caffe:{pl:false,fem:false},
 carne:{pl:false,fem:true},specialita:{pl:true,fem:true},bevande:{pl:true,fem:true},vini:{pl:true,fem:false},menu:{pl:false,fem:false}}
/** Genere e numero dalla prima parola: «-i» maschile plurale, «-e» femminile plurale (Pizze, Bevande), «-a» femminile, «-o» maschile;
 * parole straniere senza vocale finale (Dessert, Cocktail, Snack) = plurale maschile invariabile. */
export function gender(word:string):Gender{
 const w=plain(word).split(' ')[0]??'';const e=GENDER_EXC[w];if(e)return e
 if(/i$/.test(w))return{pl:true,fem:false}
 if(/e$/.test(w))return{pl:true,fem:true}
 if(/a$/.test(w))return{pl:false,fem:true}
 if(/o$/.test(w))return{pl:false,fem:false}
 return{pl:true,fem:false}}
const VOWEL=/^[aeiouh]/,LO=/^(?:s[^aeiou]|z|gn|ps|pn|x|y)/
/** Articolo determinativo: il/lo/la/l’/i/gli/le («gli Antipasti», «le Pizze», «lo Spumante», «l’Insalata»). */
export function article(word:string):string{
 const g=gender(word),w=plain(word)
 if(g.pl)return g.fem?'le':VOWEL.test(w)||LO.test(w)?'gli':'i'
 if(VOWEL.test(w))return 'l’'
 return g.fem?'la':LO.test(w)?'lo':'il'}
const PREP={di:'de',a:'a',da:'da',in:'ne',su:'su'} as const
/** Parola con l'articolo, anche unito alla preposizione: («antipasti», 'in') → «negli antipasti»; («Primi», 'da', bold) → «dai *Primi*». */
export function withArticle(word:string,prep?:keyof typeof PREP,bold=false):string{
 const a=article(word),w=bold?star(word):word
 if(!prep)return a==='l’'?a+w:a+' '+w
 const b=PREP[prep],p=a==='il'?b+'l':a==='i'?b+'i':a==='gli'?b+'gli':a==='l’'?b+'ll’':b+'l'+a
 return p.endsWith('’')?p+w:p+' '+w}
/** «vuoti/vuote/vuoto/vuota» per l'insieme dei sottomenu */
const agree=(stem:string,words:string[])=>{const gs=words.map(gender),pl=words.length>1||gs.some(g=>g.pl),fem=gs.every(g=>g.fem);return stem+(pl?(fem?'e':'i'):(fem?'a':'o'))}

export const UNDO_TAIL='Per tornare come prima scrivi *annulla* entro 10 minuti.'
export const NEW_DISHES_HINT='Ora scrivimi i piatti nuovi, per esempio «nei primi inserisci carbonara, lasagne».'
export const sectionHint=(sec:string)=>'Ora scrivimi i piatti nuovi, per esempio «'+withArticle(firstWord(sec),'in')+' inserisci '+exampleFor(sec)+'».'

// ---------- blocchi ----------
export type BlockItem={name:string,isNew:boolean}
export const sectionBlock=(name:string,items:BlockItem[])=>star(name)+'\n'+(items.length?items.map(i=>'• '+i.name+(i.isNew?' (nuovo)':'')).join('\n'):'• nessun piatto')
export const updatedTitle=(menu:string)=>menuDone(menu,'aggiornato')
export const clearedTitle=(menu:string)=>menuDone(menu,'svuotato')
export const deletedLine=(names:string[])=>labeled('Eliminato','Eliminati',names)
export const removedLine=(names:string[])=>labeled('Tolto','Tolti',names)
export const join=(parts:(string|null|undefined|false)[])=>parts.filter((x):x is string=>!!x&&!!x.trim()).join('\n\n')

// ---------- svuota ----------
export function menuClearedBody(n:number,_sections:string[],fixed:boolean){
 const what=n===1?'l’unico piatto':(/^(?:8|11)/.test(String(n))?'tutti gli ':'tutti i ')+n+' piatti'
 return 'Ho eliminato '+what+'. '+(fixed?'Sottomenu e prezzi fissi restano':'I sottomenu restano')+' come sono.'}
export const menuAlreadyEmpty=(menu:string)=>star('Il '+menuHead(menu)+' è già vuoto')+'\n\nNon ho cambiato nulla.\n\n'+NEW_DISHES_HINT
export const sectionsAlreadyEmpty=(secs:string[],menu:string)=>'*Niente da svuotare*\n\n'+cap(andList(secs.map(s=>withArticle(s,undefined,true))))+' del '+menuLabel(menu)+' '+(secs.length>1||gender(secs[0]??'primi').pl?'sono':'è')+' già '+agree('vuot',secs.length?secs:['primi'])+': non ho cambiato nulla.\n\n'+sectionHint(secs[0]??'primi')
const thereAre=(secs:string[])=>secs.length>2?'Ci sono:\n'+bullets(secs):'Ci sono '+andList(secs.map(star))+'.'
export const unknownSection=(words:string[],menu:string,secs:string[])=>'*Sottomenu non trovato*\n\nNel '+menuLabel(menu)+' non c’è il sottomenu '+andList(words.map(w=>star(cap(w))))+': non ho cambiato nulla.'+(secs.length?'\n\n'+thereAre(secs):'')

// ---------- Menu ----------
export const askMenu=(menus:string[])=>menus.length>2?'In quale Menu?\n'+menus.map((m,k)=>(k+1)+'. '+menuTitle(m)).join('\n')+'\n\nRispondi col numero o col nome.':cap(orList(menus.map(m=>'nel '+menuLabel(m))))+'?\n\nRispondi col nome del Menu.'
export const menuNotFound=(menus:string[])=>'*Non trovo questo Menu*\n\nNon ho cambiato nulla. '+(menus.length>2?'Ci sono:\n'+bullets(menus.map(menuTitle)):'Ci sono '+andList(menus.map(menuLabel))+'.')+'\n\nScrivimi il nome del Menu.'
export const oneMenuAtATime=(menus:string[])=>'*Una cosa alla volta*\n\nNello stesso messaggio ci sono il '+menus.slice(0,2).map(menuLabel).join(' e il ')+': non ho cambiato nulla.\n\nScrivimi prima per uno, poi per l’altro.'

// ---------- proposta ----------
export const PENDING_HEAD='*Attenzione: non li ho ancora scritti*\nSono i piatti che mi hai mandato prima.'
export const PENDING_HEAD_DELETE='*Attenzione: non li ho ancora eliminati*\nSono i piatti da togliere della richiesta di prima.' // 07/11 (rev. C-M3): uno svuota in attesa non è «piatti che mi hai mandato»
export const PROPOSAL_TITLE='*Ho capito così*'
/** proposta su un sottomenu: «Nei *Primi* del *Menu Giorno*:» e i piatti (dopo «Tolgo …»: «… metto:») */
export const proposalOne=(sec:string,menu:string,names:string[],afterRemove:boolean)=>cap(withArticle(sec,'in',true))+' del '+menuLabel(menu)+(afterRemove?' metto':'')+':\n'+bullets(names)
export const proposalHead=(menu:string)=>PROPOSAL_TITLE+'\n\nNel '+menuLabel(menu)+':'
export const removeLine=(names:string[])=>names.length>2?'*Tolgo:*\n'+bullets(names):'Tolgo '+andList(names)+'.'
export const pendingBlock=(sec:string,menu:string,names:string[])=>star(sec)+' del '+menuLabel(menu)+'\n'+names.map(n=>'• '+n).join('\n')
export const bulletList=(names:string[])=>names.map(n=>'• '+n).join('\n')
export const CONFIRM_GUESSED='Va bene? Non li ho ancora scritti.\n\nRispondi *sì* e li scrivo, oppure riscrivimi i piatti separati da una virgola.'
export const CONFIRM_REPLACE='Va bene? Non li ho ancora scritti.\n\nRispondi *sì* e li scrivo, oppure scrivimi cosa correggere.'
export const CONFIRM_AGAIN='Rispondi *sì* per scriverli, *no* per lasciare stare, oppure riscrivimeli separati da una virgola.'
export const CONFIRM_DELETE='Va bene? Non li ho ancora eliminati.\n\nRispondi *sì* e li elimino, *no* per lasciare stare.'
export const deleteProposal=(menu:string,names:string[])=>'Vuoi eliminare '+(names.length===1?'questo piatto':'questi '+names.length+' piatti')+' del '+menuLabel(menu)+'?\n'+bulletList(names)
export const doubtLine=(d:{one:string,parts:string[]})=>'Un dubbio: *'+d.one+'* è un piatto solo o sono '+(d.parts.length===2?'due':d.parts.length)+' piatti separati ('+d.parts.join(', ')+')?\n\nRispondi *1* se è un piatto solo, *'+d.parts.length+'* se sono separati.'
export const DOUBT_FIRST='*Prima dimmi questo*\n\nNon ho ancora scritto niente.'
export const DOUBT_AGAIN='*Non ho capito la risposta*'
export const DOUBT_OK='*Ok*'
export const PROPOSAL_DROPPED='*Lascio stare*\n\nNon ho scritto niente.'
export const VOICE_YES_ASK='*Serve una conferma scritta*\n\nDal vocale non sono sicuro che sia un sì: non ho scritto niente.'
export const droppedFromProposal=(names:string[])=>star(names.length>1?'Tolti dalla proposta':'Tolto dalla proposta')+'\n'+(names.length>2?bullets(names):andList(names)+'.')
export const PROPOSAL_MERGED='*Aggiunto alla proposta*'
export const ONE_PROPOSAL='*Una cosa alla volta*\n\nNon ho cambiato nulla: prima finiamo i piatti che mi hai già mandato, poi passiamo all’altro Menu.'
export const PROPOSAL_EMPTY='*Lascio stare*\n\nNella proposta non resta niente: non ho scritto niente.'

// ---------- scrittura ----------
export const alreadyThere=(items:{name:string,sec:string}[],menu:string)=>{const xs=items.map(i=>star(i.name)+' ('+i.sec+')')
 return '*Già in carta*\n\n'+(xs.length>2?'Sono già nel '+menuLabel(menu)+':\n'+bullets(items.map(i=>i.name+' ('+i.sec+')'))+'\n\nNon ho cambiato nulla.':(xs.length===1?xs[0]+' è già nel ':andList(xs)+' sono già nel ')+menuLabel(menu)+': non ho cambiato nulla.')}
/** «Non ho messo *A*: <resto>» oppure, con più di due piatti, «*Non ho messo:*» a puntini e il resto sotto (riga vuota in mezzo) */
const notPut=(names:string[],rest:string)=>names.length>2?'*Non ho messo:*\n'+bullets(names)+'\n\n'+cap(rest):'Non ho messo '+andList(names.map(star))+': '+rest
export const notPlaced=(names:string[],secs:string[])=>notPut(names,'dimmi in quale sottomenu'+(secs.length?' ('+orList(secs.map(star))+')':'')+'.')+'\n\nPer esempio «'+withArticle(firstWord(secs[0]??'primi'),'in')+' inserisci '+(names[0]??'').toLowerCase()+'».'
export const unknownSecNames=(names:string[],word:string,menu:string,secs:string[])=>notPut(names,'nel '+menuLabel(menu)+' non c’è il sottomenu *'+cap(word)+'*.')+(secs.length?'\n'+thereAre(secs):'')+'\n\nDimmi in quale metterl'+(names.length>1?'i':'o')+'.'
export const needPrice=(names:string[],menu:string)=>notPut(names,'nel '+menuLabel(menu)+' i piatti nuovi vogliono il prezzo.')+'\n\nScrivimel'+(names.length>1?'i':'o')+' col prezzo, per esempio «'+(names[0]??'carbonara').toLowerCase()+' 12 euro».'
export const NOTHING_TO_DO='*Non ho cambiato nulla*'

// ---------- piatti (togli / sostituisci) ----------
const where=(menu:string,sec?:string)=>'('+menu+(sec?' › '+sec:'')+')'
export const dishTypo=(name:string,menu:string,sec?:string)=>'Intendi *'+name+'* '+where(menu,sec)+'?\nNon ho ancora cambiato niente.\n\nRispondi *sì* per toglierlo, oppure riscrivimi il nome del piatto.'
export const dishWhich=(said:string,opts:{name:string,menu:string,section?:string}[])=>'Quale *'+cap(said)+'* tolgo?\n'+opts.map((h,k)=>(k+1)+'. *'+h.name+'* '+where(h.menu,h.section)).join('\n')+'\n\nRispondi col numero.'
export const dishNotFound=(names:string[],menu:string|null)=>{const w=menu?'nel '+menuLabel(menu):'nel menu'
 return star(names.length>1?'Non trovo i piatti':'Non trovo il piatto')+'\n\n'+(names.length>2?'Non ci sono '+w+':\n'+bullets(names)+'\n\nNon ho cambiato niente.':andList(names.map(star))+(names.length===1?' non c’è ':' non ci sono ')+w+': non ho cambiato niente.')+'\n\nScrivimi il nome come è in carta.'}
export const sameDish=(names:string[])=>'*È già così*\n\n'+andList(names.map(star))+' resta com’è: non ho cambiato nulla.'
export const swapNeedsPrice=(menu:string)=>'*Manca il prezzo*\n\nNel '+menuLabel(menu)+' il piatto nuovo vuole il prezzo: non ho cambiato nulla.\n\nScrivimelo, per esempio «togli la carbonara e metti la gricia a 12 euro».'
export const NO_CHANGE='*Lascio stare*\n\nOk, non ho cambiato niente.'

// ---------- PDF ----------
/** Ogni blocco del PDF nomina «PDF»: se il link non si può firmare il route (`pdfFailedIn`) toglie questi blocchi e mette la sua riga. */
export const pdfReady=(menus:string[])=>'*Ecco '+(menus.length===1?'il PDF':'i PDF')+' da stampare*\n\n'+(menus.length===1?'Nel PDF c’è il '+menuLabel(menus[0]!)+' come è pubblicato adesso.':menus.length>2?'Nel PDF ci sono questi Menu, come sono pubblicati adesso:\n'+bullets(menus.map(menuTitle)):'Nel PDF ci sono il '+menus.map(menuLabel).join(' e il ')+' come sono pubblicati adesso.')
export const pdfOtherHint=(other:string)=>'\n\nSe ti serve il PDF di un altro Menu scrivimi per esempio '+pdfEx(other)+'.'
export const askPdf=(menus:string[])=>'Quale menu ti mando in PDF?\n'+menus.map((m,k)=>(k+1)+'. '+menuTitle(m)).join('\n')+'\n\nRispondi col numero o col nome, oppure *tutti*.'
export const pdfEmpty=(menu:string)=>'*Niente da stampare*\n\nIl '+menuLabel(menu)+' adesso è vuoto: non ha piatti.'
export const ALL_EMPTY='*Niente da stampare*\n\nI Menu adesso sono vuoti: non hanno piatti.'

// ---------- alla carta ----------
const euro2=(price:number)=>price.toFixed(2).replace('.',',')+' €'
export const priceSet=(name:string,price:number)=>'*Prezzo cambiato*\n\n*'+name+'*: ora costa '+euro2(price)+'.'
/** 06/11 (rev. 6 A2): la domanda del prezzo sugli omonimi si risponde col numero o «tutti» (come il «finito»); `price` = il prezzo detto */
export const priceWhich=(said:string,opts:{name:string,menu:string,section?:string}[],price?:number)=>'Quale *'+cap(said)+'*'+(price!==undefined&&Number.isFinite(price)?' metto a '+eurC(price):'')+'?\n'+opts.map((h,k)=>(k+1)+'. *'+h.name+'* '+where(h.menu,h.section)).join('\n')+'\n\nNon ho ancora cambiato niente: rispondi col numero, oppure *tutti*.'
/** prezzo cambiato con il Menu e il sottomenu (il Menu di contesto ha scelto fra omonimi in più Menu) */
export const priceSetWhere=(items:{name:string,menu:string,section?:string}[],price:number)=>items.length===1?'*Prezzo cambiato*\n\n*'+items[0]!.name+'* '+where(items[0]!.menu,items[0]!.section)+': ora costa '+euro2(price)+'.':'*Prezzi cambiati*\n\nOra costano '+euro2(price)+':\n'+bullets(items.map(h=>h.name+' '+where(h.menu,h.section)))
export const pricesSet=(xs:{name:string,price:number}[])=>'*Prezzi cambiati*\n\n'+(xs.length>2?bullets(xs.map(x=>star(x.name)+': ora costa '+euro2(x.price))):xs.map(x=>star(x.name)+': ora costa '+euro2(x.price)+'.').join('\n'))
/** righe dei prezzi cambiati da un elenco (nomi già in carta) */
export const pricesChangedLine=(xs:{name:string,price:number}[])=>xs.length>2?'*Prezzi cambiati:*\n'+bullets(xs.map(x=>x.name+' '+eurC(x.price))):(xs.length===1?'Prezzo cambiato: ':'Prezzi cambiati: ')+andList(xs.map(x=>star(x.name)+' '+eurC(x.price)))+'.'
/** 06/11 (rev. 6 A6): «rimetti X» con X ancora in carta e disponibile */
export const alreadyInMenu=(items:{name:string,menu:string,section?:string}[])=>'*È già in carta*\n\n'+andList(items.map(h=>star(h.name)+' '+where(h.menu,h.section)))+(items.length>1?' sono':' è')+' nel menu e si '+(items.length>1?'possono':'può')+' ordinare: non ho cambiato nulla.'
/** 06/11 (rev. 6 A5): nessun Menu a prezzo fisso nel locale */
export const NO_FIXED_MENUS='*Niente prezzi fissi*\n\nNei tuoi Menu ogni piatto ha il suo prezzo.\n\nPer cambiare il prezzo di un piatto scrivimi per esempio «la carbonara a 12».'
const availHead=(n:number,available:boolean)=>available?(n===1?'*Di nuovo disponibile*':'*Di nuovo disponibili*'):(n===1?'*Segnato finito*':'*Segnati finiti*')
export const availabilitySet=(names:string[],available:boolean)=>availHead(names.length,available)+'\n\n'+(names.length>2?bullets(names):andList(names.map(star))+'.')
export const availabilityWhere=(items:{name:string,menu:string,section?:string}[],available:boolean)=>availHead(items.length,available)+'\n\n'+(items.length>2?bullets(items.map(h=>h.name+' '+where(h.menu,h.section))):andList(items.map(h=>star(h.name)+' '+where(h.menu,h.section)))+'.')

// ---------- risposte fisse ----------
export const NO_IDLE='*Ok, non ho cambiato niente*\n\nSe vuoi tornare indietro sull’ultima modifica scrivi *annulla*.'
/** Esempi con il nome di un Menu VERO del locale (mai un Menu inventato: la cronologia non deve leggerci un Menu). */
const pdfEx=(menu?:string)=>'«mandami il '+(menu?(hasMenuWord(menu)?'':'menu ')+plain(menuTitle(menu)):'menu')+'»'
const examples=(menu?:string)=>'\n• «i primi sono carbonara, lasagne»\n• '+pdfEx(menu)
export const greeting=(menu?:string)=>'*Ciao!*\n\nDimmi cosa cambio nel menu, per esempio:'+examples(menu)
export const THANKS='*Prego!*\n\nSe ti serve altro scrivimi pure.'
export const notUnderstood=(menu?:string)=>'*Non ho capito*\n\nScrivimi per esempio:'+examples(menu)
export const NOTHING_PENDING='*Non c’è niente da confermare*\n\nDimmi cosa cambio nel menu, per esempio «i primi sono carbonara, lasagne».'

// ---------- 30/10 sera: contratto esteso ----------
export const UNDO_EXPIRED='*Non posso annullare*\n\nL’ultima modifica è di più di 10 minuti fa.'
export const askSection=(names:string[],secs:string[])=>'In quale sottomenu metto '+andList(names.map(star))+'?\n'+secs.map((s,k)=>(k+1)+'. '+s).join('\n')+'\n\nRispondi col numero o col nome del sottomenu.'
export const askPrice=(name:string,sec:string)=>'A che prezzo metto '+star(name)+' '+withArticle(sec,'in',true)+'?\n\nScrivimi per esempio «'+name.toLowerCase()+' 12».'
/** v1 `deleteMenuQuestion` (decisione Manuel 29/10). */
export function deleteMenuQuestion(menu:string,items:number,sections:string[],fixed:boolean){
 const piatti=items===1?'1 piatto':items+' piatti'
 return 'Vuoi *svuotare* il '+menuLabel(menu)+' o *eliminarlo* definitivamente?\n\n'
  +(items===0?'*svuota* = il Menu è già senza piatti: non cambierebbe niente.\n' // 04/11: niente «tolgo tutti i 0 piatti»
   :'*svuota* = tolgo '+(items===1?'il piatto':'tutti i '+piatti)+(sections.length?', restano i sottomenu '+andList(sections.map(star)):'')+(fixed?(sections.length?' e i prezzi fissi':', restano i prezzi fissi'):'')+'.\n')
  +'*elimina* = sparisce il Menu intero'+(sections.length||items?', con '+[sections.length?'sottomenu':'',items?piatti:''].filter(Boolean).join(' e '):'')+'.\n\n'
  +'Rispondi *svuota* oppure *elimina*. Se non vuoi cambiare niente scrivi *no*.'}
export const menuDeleted=(menu:string,items:number,sections:string[])=>menuDone(menu,'eliminato')+'\n\nHo eliminato il Menu intero'+(sections.length||items?': '+[sections.length?(sections.length===1?'1 sottomenu':sections.length+' sottomenu'):'',items?(items===1?'1 piatto':items+' piatti'):''].filter(Boolean).join(' e '):'')+'.'
export const ALL_NOT_POSSIBLE='*Una cosa alla volta*\n\nQuesto non lo faccio su tutti i Menu insieme: non ho cambiato nulla.\n\nScrivimi prima per uno, poi per l’altro.'

// ---------- §7 (30/10 notte) ----------
export const eliminatedLine=(names:string[])=>labeled('Eliminato','Eliminati',names)
export const keptLine=(names:string[])=>labeled('Resta','Restano',names)
export const sessionGuide=(menu:string)=>'*Ok, dimmi i piatti*\n\nNel '+menuLabel(menu)+' i sottomenu che non nomini restano come sono.\n\nScrivimeli per portata, per esempio «i primi sono carbonara, lasagne».'
export const FIXED_NO_PRICE='*Prezzo non scritto*\nNel Menu a prezzo fisso i piatti non hanno un prezzo: il prezzo è delle opzioni.'
export const restoreNotFound=(name:string,sec:string)=>'*Non lo trovo fra i piatti tolti*\nPer rimettere '+star(cap(name))+' scrivimi «'+withArticle(firstWord(sec),'in')+' inserisci '+name.toLowerCase()+'».'
// 04/11: creazione di un Menu dalla chat («crea il menu di Natale con antipasti, primi, secondi e dolci a 45 euro») e visibilità ai clienti.
const eurC=(n:number)=>(Number.isInteger(n)?String(n):n.toFixed(2).replace('.',','))+' €'
/** «Sottomenu: Primi e Secondi.» oppure «Sottomenu:» con i puntini; «Prezzo fisso:» uguale (oppure la riga «Alla carta») */
const sectionsBlock=(sections:string[])=>sections.length>2?'Sottomenu:\n'+bullets(sections):'Sottomenu: '+andList(sections)+'.'
const formulasBlock=(fs:{name:string,price:number}[]|null)=>fs&&fs.length?(fs.length>2?'Prezzo fisso:\n'+bullets(fs.map(f=>star(f.name)+' '+eurC(f.price))):'Prezzo fisso: '+andList(fs.map(f=>star(f.name)+' '+eurC(f.price)))+'.'):'Alla carta: ogni piatto col suo prezzo.'
export const CREATE_NEED_NAME='Come si chiama il Menu nuovo?\n\nScrivimi per esempio «crea il menu di Natale con antipasti, primi, secondi e dolci».'
export const menuExists=(name:string)=>'*Menu già presente*\n\nIl '+menuLabel(name)+' c’è già.\n\nPer riempirlo scrivimi i piatti, per esempio «nei primi del '+menuTitle(name)+' metti carbonara, lasagne».'
export const askCreateSections=(name:string)=>'Con quali sottomenu creo il '+menuLabel(name)+'?\n\nScrivili separati da virgola, per esempio «antipasti, primi, secondi, dolci».'
/** 06/11 (decisione Manuel): «crea il menu X» senza dire com'è fatto → si chiede, con numeri e con l'esempio del locale; le domande già risposte si saltano */
export const askCreateKind=(name:string,like:{name:string,formulas:{name:string,price:number}[]}|null)=>'*Creo il '+menuHead(name)+'*\n\nCome lo facciamo? Rispondi col numero:\n'+(like
 ?'1. Un prezzo unico, tutto compreso (es. «45»)\n2. Come il '+menuLabel(like.name)+': '+like.formulas.map(f=>f.name+' '+eurC(f.price)).join(' / ')+'\n3. Alla carta: ogni piatto col suo prezzo'
 :'1. Un prezzo unico, tutto compreso (es. «45»)\n2. Alla carta: ogni piatto col suo prezzo')+'\n\nPuoi anche scrivermelo a parole, per esempio «come il menu giorno» o «alla carta».'
export const askCreatePrice=(name:string)=>'Quanto costa il '+menuLabel(name)+' completo?\n\nScrivimi la cifra, per esempio «45».'
export const whichMenuLike=(names:string[])=>'Come quale Menu?\n'+(names.length>2?bullets(names):orList(names)+'.')+'\n\nRiscrivimi la frase col nome del Menu.'
export const confirmCreateMenu=(name:string,sections:string[],formulas:{name:string,price:number}[]|null)=>'*Creo il '+menuHead(name)+'*\n\n'+sectionsBlock(sections)+'\n\n'+formulasBlock(formulas)+'\n\nResta nascosto ai clienti finché non scrivi «pubblica il '+menuTitle(name)+'».\n\nVa bene? Rispondi *sì* per crearlo, *no* per lasciare stare.'
export const menuCreated=(name:string,sections:string[],formulas:{name:string,price:number}[]|null)=>menuDone(name,'creato')+'\n\n'+sectionsBlock(sections)+'\n\n'+formulasBlock(formulas)+'\n\nÈ nascosto ai clienti: quando è pronto scrivi «pubblica il '+menuTitle(name)+'».\n\nOra scrivimi i piatti, per esempio «'+withArticle((sections[0]??'primi').toLocaleLowerCase('it'),'in')+' del '+menuTitle(name)+' metti …».'
export const menuVisibilitySet=(name:string,value:boolean,items:number)=>value?menuDone(name,'pubblicato')+'\n\nOra i clienti lo vedono'+(items?'':' (per ora senza piatti)')+'.\n\nPer nasconderlo scrivi «nascondi il '+menuTitle(name)+'».':menuDone(name,'nascosto')+'\n\nI clienti non lo vedono più.\n\nPer rimetterlo scrivi «pubblica il '+menuTitle(name)+'».'
export const menuMoved=(name:string,pos:number,total:number,wasAuto:boolean,hidden=false)=>menuDone(name,'spostato')+'\n\n'+(hidden?'È nascosto ai clienti: '+(pos<=1?'sarà il primo':pos>=total?'sarà l’ultimo':'sarà al posto '+pos+' su '+total)+' quando lo pubblichi («pubblica il '+menuTitle(name)+'»).':pos<=1?'Ora è il primo che vedono i clienti.':pos>=total?'Ora è l’ultimo.':'Ora è al posto '+pos+' su '+total+'.')+(wasAuto?'\n\nDa adesso l’ordine dei Menu è quello che decidi tu (prima seguiva l’ora del giorno). Per cambiarlo scrivimi per esempio «sposta il '+menuTitle(name)+' in fondo».':'')
export const menuVisibilitySame=(name:string,value:boolean)=>'*Non ho cambiato nulla*\n\nIl '+menuLabel(name)+(value?' è già visibile ai clienti.':' è già nascosto ai clienti.')
export const deleteMenuAgain='*Svuoto o elimino?*\n\nNon ho ancora cambiato niente.\n\nPer togliere solo i piatti scrivi *svuota*, per il Menu intero *elimina*, altrimenti *no*.'
export const alreadyAvailable=(name:string)=>'*Già disponibile*\n\n'+star(name)+' non era segnato finito: non ho cambiato nulla.\n\nQuale piatto è tornato?'
export const alreadySoldOut=(name:string)=>'*Già finito*\n\n'+star(name)+' era già segnato finito: non ho cambiato nulla.'
export const availWhich=(said:string,opts:{name:string,menu:string,section?:string}[])=>'Quale *'+cap(said)+'*?\n'+opts.map((h,k)=>(k+1)+'. *'+h.name+'* '+where(h.menu,h.section)).join('\n')+'\n\nNon ho ancora cambiato niente: rispondi col numero, oppure *tutti*.'
export const WHICH_SPLIT='Quale piatto divido?\n\nScrivimi per esempio «fagiolini e patate sono due piatti».'
export const WHICH_JOIN='Quali piatti unisco?\n\nScrivimi per esempio «fagiolini e patate è un piatto solo».'
export const whatToInsert=(sec:string,menu:string)=>'Cosa inserisco '+withArticle(sec,'in',true)+' del '+menuLabel(menu)+'?\n\nScrivimi i piatti, per esempio «'+exampleFor(sec)+'».'

// ---------- §7.25–28 ----------
export const PROPOSAL_EXPIRED='La proposta di prima è scaduta: non ho scritto niente.'
export const CONFIRM_HEAD='*Serve una conferma*'
export const CONFIRM_TAIL='Rispondi *sì* per farlo, *no* per lasciare stare.'
const NOT_YET='Non ho ancora cambiato niente.'
/** «*Serve una conferma*», la domanda (con «Non ho ancora cambiato niente.»), l'eventuale elenco, l'azione. */
const confirmMsg=(question:string,action:string,list?:string)=>CONFIRM_HEAD+'\n\n'+question+'\n'+NOT_YET+(list?'\n\n'+list:'')+'\n\n'+action
const dishWhere=(i:{name:string,section?:string,menu:string})=>star(i.name)+(i.section?' '+withArticle(i.section,'da',true):'')+' del '+menuLabel(i.menu)
export const confirmRemove=(items:{name:string,section?:string,menu:string}[])=>confirmMsg(items.length>2?'Tolgo questi '+items.length+' piatti?':'Tolgo '+andList(items.map(dishWhere))+'?','Rispondi *sì* per toglierl'+(items.length>1?'i':'o')+', *no* per lasciare stare.',items.length>2?bullets(items.map(i=>i.name+' '+where(menuTitle(i.menu),i.section))):undefined)
export const confirmClearSecs=(secs:string[],menu:string,names:string[])=>confirmMsg('Svuoto '+andList(secs.map(s=>withArticle(s,undefined,true)))+' del '+menuLabel(menu)+'?',CONFIRM_TAIL,removeLine(names))
export const confirmPrice=(name:string,price:number)=>confirmMsg('Metto '+star(name)+' a '+euro2(price)+'?',CONFIRM_TAIL)
export const confirmAvailability=(names:string[],available:boolean)=>confirmMsg(names.length>2?(available?'Segno di nuovo disponibili questi piatti?':'Segno finiti questi piatti?'):(available?'Segno '+andList(names.map(star))+' di nuovo disponibil'+(names.length>1?'i':'e'):'Segno '+andList(names.map(star))+' finit'+(names.length>1?'i':'o'))+'?',CONFIRM_TAIL,names.length>2?bullets(names):undefined)
export const confirmGeneric=(preview:string)=>CONFIRM_HEAD+'\n\nHo capito così:\n\n'+preview+'\n\n'+NOT_YET+'\n'+CONFIRM_TAIL
export const restoredLine=(names:string[])=>labeled('Rimesso','Rimessi',names)
export const NUMBER_NO_DOUBT='*Non ho capito il numero*'
export const WAITING='*Va bene, aspetto*\n\nQuando vuoi scrivimi i piatti.'
export const waitingFor=(sec:string,menu:string)=>'*Va bene, aspetto*\n\nAspetto i piatti '+withArticle(sec,'di',true)+' del '+menuLabel(menu)+'.'
// ---------- §7.29–33 ----------
const eur=(n:number)=>(Number.isInteger(n)?String(n):n.toFixed(2).replace('.',','))+' €'
export const confirmClearMenu=(menu:string,n:number)=>confirmMsg('Svuoto tutto il '+menuLabel(menu)+' ('+(n===1?'l’unico piatto':(/^(?:8|11)/.test(String(n))?'tutti gli ':'tutti i ')+n+' piatti')+')?','Rispondi *sì* per svuotarlo, *no* per lasciare stare.')
export const confirmMove=(names:string[],from:string,to:string,fromMenu:string,toMenu:string)=>{
 const route=fromMenu===toMenu?' '+withArticle(from,'da',true)+' '+withArticle(to,'a',true)+' del '+menuLabel(toMenu):' dal '+menuLabel(fromMenu)+' al '+menuLabel(toMenu)+(from===to?'':' ('+withArticle(to,'in',true)+')')
 return confirmMsg(names.length>2?'Sposto questi '+names.length+' piatti'+route+'?':'Sposto '+andList(names.map(star))+route+'?','Rispondi *sì* per spostarl'+(names.length>1?'i':'o')+', *no* per lasciare stare.',names.length>2?bullets(names):undefined)}
export const WHICH_MOVE='Quali piatti sposto?\n\nScrivimi per esempio «sposta tagliata nei primi».'
export const movedLine=(names:string[])=>labeled('Spostato','Spostati',names)
export const presenceNo=(name:string,menu:string|null)=>'*No*\n\n'+(menu?'Nel '+menuLabel(menu):'Nel menu')+' non c’è '+star(cap(name))+'.'
/** 06/11 (rev. 7 A4): col prezzo dei piatti alla carta («*WAGYU* 20 € nei *BURGER* del Menu *CENA*»); `price` assente o 0 = senza */
const presenceAt=(h:{name:string,section?:string,menu:string,price?:number|null})=>star(h.name)+(h.price&&h.price>0?' '+eur(h.price):'')+(h.section?' '+withArticle(h.section,'in',true):'')+' del '+menuLabel(h.menu)
export const presenceYes=(hits:{name:string,section?:string,menu:string,price?:number|null}[],more:boolean)=>'*Sì, c’è*\n\n'+(hits.length>1||more?bullets(hits.map(presenceAt))+(more?'\n• e altri':''):presenceAt(hits[0]!)+'.')
export const presenceSoldOut=(name:string,section:string|undefined,menu:string)=>'*C’è, ma è finito*\n\n'+star(name)+' è'+(section?' '+withArticle(section,'in',true):'')+' del '+menuLabel(menu)+', ma è segnato *finito*.'
export const formulasLine=(menu:string,fs:{name:string,price:number}[])=>star('Prezzi del '+menuHead(menu))+'\n\n'+(fs.length>2?bullets(fs.map(f=>star(f.name)+' '+eur(f.price))):andList(fs.map(f=>star(f.name)+' '+eur(f.price)))+'.')
export const noFormulas=(menu:string)=>'*Niente prezzi fissi*\n\nNel '+menuLabel(menu)+' ogni piatto ha il suo prezzo.'
export const sectionList=(sec:string,menu:string,names:(string|{name:string,price?:number|null})[])=>star(sec)+' del '+menuLabel(menu)+':\n'+(names.length?names.map(n=>typeof n==='string'?'• '+n:'• '+n.name+(n.price&&n.price>0?' '+eur(n.price):'')).join('\n'):'• nessun piatto')
export const confirmFormula=(f:string,menu:string,price:number)=>confirmMsg('Metto '+star(f)+' del '+menuLabel(menu)+' a '+eur(price)+'?','Rispondi *sì* per cambiarlo, *no* per lasciare stare.')
export const askFormula=(menu:string,fs:{name:string,price:number}[])=>'Quale opzione del '+menuLabel(menu)+'?\n'+fs.map((f,k)=>(k+1)+'. '+f.name+' '+eur(f.price)).join('\n')+'\n\nRispondi col numero o col nome.'
export const formulaSet=(f:string,menu:string,before:number,price:number)=>star(f)+' del '+menuLabel(menu)+': da '+eur(before)+' a *'+eur(price)+'*.'
/** titolo sopra le righe `formulaSet` (una o più opzioni cambiate insieme) */
export const formulasTitle=(n:number)=>n>1?'*Prezzi cambiati*':'*Prezzo cambiato*'
// ---------- §7.38 prezzo delle opzioni senza cifra, «tutti» ----------
export const askFormulaPrice=(f:string,menu:string,now:number)=>'A che prezzo metto '+star(f)+' del '+menuLabel(menu)+' (ora '+eur(now)+')?\n\nScrivimi per esempio «16» o «16,50».'
export const askFormulaPriceAll=(menu:string,fs:{name:string,price:number}[])=>'A che prezzo metto tutte le opzioni del '+menuLabel(menu)+'?\n'+bullets(fs.map(f=>star(f.name)+' '+eur(f.price)))+'\n\nScrivimi per esempio «16» o «16,50».'
export const confirmFormulaAll=(fs:string[],menu:string,price:number)=>confirmMsg(fs.length>2?'Metto tutte le opzioni del '+menuLabel(menu)+' a '+eur(price)+'?':'Metto '+andList(fs.map(star))+' del '+menuLabel(menu)+' a '+eur(price)+'?','Rispondi *sì* per cambiarli, *no* per lasciare stare.',fs.length>2?bullets(fs):undefined)
// ---------- §7.34 ----------
export const RENAME_DASHBOARD='*Si fa dalla dashboard*\n\nI nomi dei Menu e dei sottomenu si cambiano dalla dashboard: qui cambio solo i piatti.'
// 08/11 (Manuel, Panuzza's: «voglio che si possa fare anche questa cosa»): nomi di sottomenu, titoli della pagina e Menu si cambiano anche dalla chat
export const RENAME_STRUCT_HOW='*Il nome di un sottomenu si cambia così*\n\nScrivimi «rinomina il sottomenu <nome di adesso> in <nome nuovo>», per esempio «rinomina il sottomenu Primi in Primi piatti». Per un Menu: «rinomina il menu Pranzo in Pranzo veloce».'
export const sectionRenamed=(before:string,name:string,menu:string)=>'*Rinominato*\n\nIl sottomenu '+star(before)+' ora si chiama '+star(name)+' (nel '+menuLabel(menu)+').'
export const groupRenamed=(before:string,name:string,members:string[])=>'*Rinominato*\n\nNel menu digitale il titolo '+star(before)+' ora è '+star(name)+'.'+(members.length?'\n\nDentro restano '+(members.length===1?'il sottomenu ':'i sottomenu ')+andList(members.map(star))+'.':'')
export const groupReset=(before:string,title:string)=>'*Rinominato*\n\nNel menu digitale il titolo '+star(before)+' torna '+star(title)+'.'
export const menuRenamed=(before:string,name:string)=>'*Rinominato*\n\nIl '+menuLabel(before)+' ora si chiama '+star(name)+'.'
export const structSame=(what:'sottomenu'|'titolo'|'Menu',name:string)=>'*Si chiama già così*\n\n'+(what==='titolo'?'Nel menu digitale il titolo è già ':what==='Menu'?'Il Menu si chiama già ':'Il sottomenu si chiama già ')+star(name)+': non ho cambiato nulla.'
export const structTaken=(name:string,menu:string)=>'*C’è già un sottomenu con quel nome*\n\n'+star(name)+' c’è già nel '+menuLabel(menu)+': non ho cambiato nulla.\n\nScegli un nome diverso.'
export const menuTaken=(name:string)=>'*C’è già un Menu con quel nome*\n\n'+star(name)+' c’è già: non ho cambiato nulla.\n\nScegli un nome diverso.'
export const structNotFound=(said:string,names:string[])=>'*Non trovo questo sottomenu*\n\nNon trovo '+star(said)+': non ho cambiato nulla.'+(names.length?'\n\nCi sono:\n'+bullets(names):'')+'\n\nScrivimi «rinomina il sottomenu <nome di adesso> in <nome nuovo>».'
// 07/11 (Ale, 00:13: «Riesci a cambiare il nome del piatto?» → rispondeva dei Menu): il nome di un piatto si cambia con «rinomina X in Y»
export const renamed=(oldName:string,newName:string,menu:string,sec?:string)=>'*Rinominato*\n\n'+star(oldName)+' ora si chiama '+star(newName)+' '+where(menu,sec)+'.'
export const renameTaken=(oldName:string,taken:string,menu:string,sec?:string)=>'*C’è già un piatto con quel nome*\n\n'+star(taken)+' è già in carta '+where(menu,sec)+': non ho cambiato nulla.\n\nSe ne vuoi tenere uno solo scrivimi «togli '+oldName+'», oppure scegli un nome diverso.'
export const RENAME_DISH='*Il nome di un piatto si cambia così*\n\nScrivimi «rinomina <nome di adesso> in <nome nuovo>», per esempio «rinomina Tagliata in Tagliata di manzo»: il piatto resta lo stesso (prezzo, foto e descrizione compresi), cambia solo il nome.\n\nAnche i sottomenu e i Menu: «rinomina il sottomenu Primi in Primi piatti».'
export const NO_YESTERDAY='*Non posso tornare al menu di ieri*\n\nScrivimi i piatti di oggi, per esempio «i primi sono carbonara, lasagne».'
export const recentList=(blocks:{sec:string,names:string[]}[])=>'*Oggi hai messo*\n\n'+blocks.map(b=>star(b.sec)+'\n'+b.names.map(n=>'• '+n).join('\n')).join('\n\n')
export const menuNow=(menu:string,blocks:{sec:string,names:string[]}[])=>'Adesso nel '+menuLabel(menu)+':\n\n'+blocks.map(b=>star(b.sec)+'\n'+(b.names.length?b.names.map(n=>'• '+n).join('\n'):'• nessun piatto')).join('\n\n')
// ---------- §7.35–37 ----------
export const spellLine=(pairs:{said:string,fixed:string}[])=>'Ho letto'+(pairs.length>2?':\n'+bullets(pairs.map(x=>'«'+x.said+'» come '+star(x.fixed))):' '+andList(pairs.map(x=>'«'+x.said+'» come '+star(x.fixed)))+'.')+'\n\nVa bene? Rispondi *sì*, oppure *così com\'è* per '+(pairs.length>1?'scriverli esattamente come li hai scritti.':'scriverlo esattamente come l\'hai scritto.')
export const OFF_TOPIC_TAIL='Qui cambio i piatti del menu: per esempio «i primi sono carbonara, lasagne».'
const DASH='*Si fa dalla dashboard*\n\n'
export const OFF_TOPIC:[RegExp,string][]=[
 [/\b(?:scont\w*|offert\w*|promo\w*|promozion\w*)\b/,DASH+'Gli sconti e le offerte si fanno dalla dashboard.'],
 [/\b(?:foto\w*|immagin\w*)\b/,DASH+'Le foto dei piatti si caricano dalla dashboard.'],
 [/\b(?:orari\w*|apertur\w*|chius[oaie]|chiudiamo|apriamo)\b/,DASH+'Orari e giorni di apertura si cambiano dalla dashboard.'],
 [/\b(?:ingles\w*|traduzion\w*|tradurr\w*|tradu\w*)\b/,'*Ci pensa la dashboard*\n\nLe traduzioni le fa la dashboard in automatico.'],
 [/\b(?:prenotazion\w*|prenot\w*|tavol\w*)\b/,'*Si vede dalla dashboard*\n\nLe prenotazioni si vedono nella dashboard.'],
 [/\b(?:descrizion\w*|ingredient\w*|allergen\w*)\b/,DASH+'Descrizioni e allergeni si scrivono dalla dashboard.']]
export const alreadyWritten=(menu:string,blocks:{sec:string,names:string[]}[])=>'*È già scritto*\n\nNel '+menuLabel(menu)+' ci sono già:\n\n'+blocks.map(b=>star(b.sec)+'\n'+bullets(b.names)).join('\n\n')+'\n\nVuoi cambiare qualcosa?'
// ---------- 04/11 (decisione Manuel): foto del foglio col menu → Opus legge, il Menu viene svuotato e riscritto subito ----------
/** Esito della foto: elenco per sottomenu (prezzi solo nei menu alla carta), dubbi di lettura e piatti senza prezzo in coda, «annulla» per tornare indietro.
 * L'ultimo blocco è sempre «annulla»: il route ci infila prima le righe del foglio parziale e dei prezzi. */
export const photoMenuApplied=(menu:string,blocks:{sec:string,rows:{name:string,price:number|null}[]}[],o:{fixed:boolean,doubts:string[],missing:string[]})=>
 menuDone(menu,'aggiornato dalla foto')+'\n\n'+
 blocks.map(b=>star(b.sec)+'\n'+b.rows.map(r=>'• '+r.name+(!o.fixed&&r.price!==null?' '+eurC(r.price):'')).join('\n')).join('\n\n')+
 (o.doubts.length?'\n\n*Non ero sicuro di:*\n'+bullets(o.doubts)+'\n\nSe ho sbagliato scrivimi la correzione, per esempio «tagliere a 12,50» o «togli le patate».':'')+
 (o.missing.length?'\n\n*Senza prezzo, non messi:*\n'+bullets(o.missing)+'\n\nScrivimi «'+(o.missing[0]??'piatto')+' a 9» e l'+(o.missing.length>1?'i':'o')+' aggiungo.':'')+
 '\n\nPer tornare come prima scrivi *annulla*.'
export const PHOTO_MENU_FAILED='*Non sono riuscito a leggere il foglio*\n\nIl menu non è cambiato.\n\nRifai la foto dritta e con più luce, oppure scrivimi i piatti.'
export const PHOTO_MENU_EMPTY='*Ho letto il foglio ma non ho trovato piatti*\n\nIl menu non è cambiato.\n\nRifai la foto più da vicino, oppure scrivimi i piatti.'
/** foglio con piatti ma nessun prezzo (menu alla carta): niente da scrivere */
export const photoMenuNoPrices=(missing:string[])=>'*Ho letto il foglio ma i piatti non hanno il prezzo*\n\nIl menu non è cambiato. Ho letto senza prezzo:\n'+bullets(missing)+'\n\nScrivimi per esempio «'+missing[0]+' a 9».'
// revisione 3 04/11 (Manuel): titolo non trovato o ambiguo → la lettura resta in sospeso come per il foglio senza titolo: basta il nome del Menu
const answerWords=(words:string[])=>'Rispondi '+orList(words.map(w=>'«'+w+'»'))+'.'
export const photoMenuWhich=(words:string[])=>'*Ho letto il foglio*\n\nNon so per quale Menu è.\n\n'+answerWords(words)
export const photoMenuNotFound=(title:string,words:string[])=>'*Ho letto il foglio*\n\nIl titolo è «'+title+'», ma qui non c\'è un Menu con quel nome. Per quale Menu è?\n\n'+answerWords(words)
// 04/11 (foto parziale, decisione Manuel): foglio senza titolo = solo i sottomenu scritti; «aggiungi questi…» = aggiunta
/** riga in coda alla foto parziale: quali sottomenu ho riscritto (o a cui ho aggiunto) e quali non ho toccato */
export const photoPartialLine=(menu:string,done:string[],untouched:string[],add:boolean)=>
 (add?'Ho aggiunto i piatti del foglio a quelli che c’erano già '+andList(done.map(s=>withArticle(s,'in',true)))+' del '+menuLabel(menu)+'.':'Ho aggiornato solo '+andList(done.map(s=>withArticle(s,undefined,true)))+' del '+menuLabel(menu)+'.')+
 (untouched.length?(untouched.length>2?'\nNon ho toccato:\n'+bullets(untouched):'\nNon ho toccato '+andList(untouched.map(star))+'.'):'')
/** foglio senza titolo e senza didascalia col nome del Menu: la risposta col nome basta (niente seconda foto) */
// 06/11 (Manuel): titolo del foglio che non è un Menu del locale → si offre di crearlo nuovo coi piatti letti («nuovo»), oppure il Menu che c'è già
export const photoMenuNew=(title:string,words:string[],n:number)=>'*Ho letto il foglio*\n\nIl titolo è «'+title+'», ma qui non c\'è un Menu con quel nome.\n\nLo creo nuovo con '+(n===1?'l’unico piatto':(/^(?:8|11)/.test(String(n))?'gli ':'i ')+n+' piatti')+' del foglio? Rispondi *nuovo*.\n\nSe invece è per un Menu che c’è già, rispondi '+orList(words.map(w=>'«'+w+'»'))+'.'
export const photoNewHead=(title:string)=>'*Ho letto il foglio*\n\nIl titolo è «'+title+'», ma qui non c\'è un Menu con quel nome: lo creo nuovo.'
export const PHOTO_NEW_NAME='*Il foglio non ha un titolo*\n\nCome si chiama il Menu nuovo? Scrivimi per esempio «crea il menu di Natale» e ci metto i piatti letti.'
export const PHOTO_NEW_EXPIRED='*La foto di prima è scaduta*\n\nPassati 10 minuti non la tengo più: rimandamela e rispondi *nuovo*.'
/** riga nella conferma di creazione: i piatti del foglio entrano al «sì» */
export const photoNewConfirmLine=(n:number)=>'Ci metto subito '+(n===1?'l’unico piatto letto':(/^(?:8|11)/.test(String(n))?'gli ':'i ')+n+' piatti letti')+' dal foglio.'
/** coda alla creazione dalla foto: i piatti del foglio scritti nel Menu nuovo (prezzi solo alla carta), dubbi e piatti senza prezzo */
export const photoIntoNewMenu=(menu:string,blocks:{sec:string,rows:{name:string,price:number|null}[]}[],o:{fixed:boolean,doubts:string[],missing:string[]})=>
 (blocks.length?'*Dal foglio ho messo:*\n\n'+blocks.map(b=>star(b.sec)+'\n'+b.rows.map(r=>'• '+r.name+(!o.fixed&&r.price!==null?' '+eurC(r.price):'')).join('\n')).join('\n\n'):'*Dal foglio non ho messo nessun piatto*')+
 (o.doubts.length?'\n\n*Non ero sicuro di:*\n'+bullets(o.doubts)+'\n\nSe ho sbagliato scrivimi la correzione, per esempio «tagliere a 12,50» o «togli le patate».':'')+
 (o.missing.length?'\n\n*Senza prezzo, non messi:*\n'+bullets(o.missing)+'\n\nScrivimi «'+(o.missing[0]??'piatto')+' a 9» e l'+(o.missing.length>1?'i':'o')+' aggiungo.':'')+
 '\n\nPer toglierlo tutto scrivi «elimina il '+menuTitle(menu)+'».'
export const photoAskMenu=(words:string[])=>'*Ho letto il foglio*\n\nPer quale Menu è?\n\n'+answerWords(words)
/** 04/11 (Manuel): prezzi del menu sul foglio NON scritti, una riga per voce (Menu senza opzioni: una riga sola) */
export function photoPricesIgnored(menu:string,xs:{label:string|null,price:number,why:'none'|'unknown'|'twice'|'range'}[]):string[]{
 const what=(x:{label:string|null,price:number})=>'«'+(x.label?x.label+' ':'')+eur(x.price)+'»'
 const none=xs.filter(x=>x.why==='none'),out:string[]=[]
 if(none.length===1&&none[0]!.label===null)out.push('Il prezzo '+eur(none[0]!.price)+' accanto al titolo non l’ho scritto: il '+menuLabel(menu)+' non ha un’opzione Completo.')
 else if(none.length)out.push((none.length===1?what(none[0]!)+' non l’ho scritto':andList(none.map(what))+' non li ho scritti')+': il '+menuLabel(menu)+' non ha opzioni di prezzo.')
 for(const x of xs){if(x.why==='unknown')out.push(what(x)+' non l’ho scritto: il '+menuLabel(menu)+' non ha quest’opzione.')
  else if(x.why==='twice')out.push(what(x)+' non l’ho scritto: c’è già un prezzo per la stessa opzione.')
  else if(x.why==='range')out.push(what(x)+' non l’ho scritto: mi sembra un prezzo strano. Se è giusto scrivimelo.')}
 return out}
export const PHOTO_PROPOSAL_DROPPED='La proposta di prima è annullata: non l’ho scritta.'
/** «tutti e due» quando le opzioni sono 3 (04/11): non scelgo a caso */
export const allCountAgain=(n:number)=>star('Le possibilità sono '+n)+'\n\nNon ho cambiato niente. Rispondi col numero, oppure scrivi *tutti* se le vuoi tutte.'
/** «tutti e due», «entrambi», «tutti e tre»: quante cose dice; null se non dice un numero */
export function allCount(p:string):number|null{const m=p.match(/^(?:(?:tutti|tutte)\s+e\s+(due|tre|quattro|cinque)|(entramb[ie]))$/);if(!m)return null;return m[2]?2:({due:2,tre:3,quattro:4,cinque:5} as Record<string,number>)[m[1]!]!}
export const allCountMismatch=(p:string,options:number)=>{const n=allCount(p);return n!==null&&n!==options}
/** «ripristina il menu di prima» (04/11): il Menu torna com'era prima dell'ultima foto / dell'ultimo menu intero */
export const menuRestored=(menu:string)=>menuDone(menu,'ripristinato')+'\n\nÈ tornato com’era prima dell’ultima foto del foglio (o dell’ultimo menu intero).\nGli altri Menu non cambiano.\n\n'+UNDO_TAIL
/** 04/11 (revisione): piatto trovato solo per una parola del nome → si chiede, mai una scrittura da sola */
export const priceTypo=(name:string,menu:string,sec:string|undefined,price:number)=>'Intendi *'+name+'* '+where(menu,sec)+' a *'+eurC(price)+'*?\n'+NOT_YET+'\n\nRispondi *sì* per cambiarlo, *no* per lasciare stare.'
export const availTypo=(name:string,menu:string,sec:string|undefined,available:boolean)=>'Intendi *'+name+'* '+where(menu,sec)+'?\n'+NOT_YET+'\n\nRispondi *sì* per segnarlo '+(available?'di nuovo disponibile':'finito')+', oppure riscrivimi il nome del piatto.'
// ---------- 08/11 (Manuel, prove a voce su Panuzza's) ----------
/** rinomina di un piatto trovato per parola o per refuso: si chiede con il nome nuovo (mai «per toglierlo») */
export const renameTypo=(name:string,newName:string,menu:string,sec?:string)=>'Rinomino *'+name+'* '+where(menu,sec)+' in *'+newName+'*?\n'+NOT_YET+'\n\nRispondi *sì* per cambiare il nome, *no* per lasciare stare.'
export const moveTypo=(name:string,menu:string,sec:string|undefined,to:string)=>'Sposto *'+name+'* '+where(menu,sec)+' '+withArticle(cap(to),'in',true)+'?\n'+NOT_YET+'\n\nRispondi *sì* per spostarlo, *no* per lasciare stare.'
export const dishMoved=(name:string,from:string,to:string)=>'*Spostato*\n\n*'+name+'* ora è '+withArticle(cap(to),'in',true)+(from?' (prima '+withArticle(cap(from),'in',true)+')':'')+'.'
export const alreadyIn=(name:string,sec:string)=>'*È già lì*\n\n*'+name+'* è già '+withArticle(cap(sec),'in',true)+': non ho cambiato nulla.'
export const SHIFT_HOW='*Non lo so ancora fare così*\n\nScrivimi il sottomenu e quanto, per esempio «abbassa tutti i panini di un euro» o «aumenta i primi di 50 centesimi».'
const signed=(d:number)=>(d>0?'+':'−')+eur(Math.abs(d))
export const confirmShift=(sec:string,menu:string,d:number,rows:{name:string,from:number,to:number}[],kept:string[]=[])=>confirmMsg((d<0?'Abbasso':'Aumento')+' di '+eur(Math.abs(d))+' i piatti '+withArticle(cap(sec),'di',true)+' ('+menuTitle(menu)+')?',CONFIRM_TAIL,bullets(rows.map(r=>r.name+': '+eur(r.from)+' → '+eur(r.to)))+(kept.length?'\n\n'+(kept.length===1?'Resta com’è ':'Restano come sono ')+andList(kept.map(star))+' (andrebbe sotto 0,50 €).':''))
export const shiftDone=(sec:string,d:number,n:number)=>'*Prezzi cambiati*\n\n'+(n===1?'1 piatto ':n+' piatti ')+withArticle(cap(sec),'di',true)+': '+signed(d)+' ciascuno.'
export const shiftTooLow=(sec:string,names:string[])=>'*Non lo faccio*\n\nCon questo sconto '+andList(names.map(star))+' '+withArticle(cap(sec),'di',true)+' andrebbe'+(names.length>1?'ro':'')+' sotto 0,50 €: non ho cambiato nulla.'
export const confirmRevert=(lines:string[])=>confirmMsg('Rimetto com’era'+(lines.length>1?'no':'')+' '+(lines.length>1?'questi passi':'questo passo')+'?',CONFIRM_TAIL,bullets(lines))
export const revertDone=(lines:string[])=>'*Fatto*\n\n'+(lines.length>2?bullets(lines):lines.join('\n'))
/** 08/11: «cosa c'è nel menu?» = il Menu com'è adesso, per sottomenu, coi prezzi (alla carta) e i finiti */
export const menuFull=(menu:string,blocks:{sec:string,rows:{name:string,price:number|null,out:boolean}[]}[])=>'*Adesso nel '+menuHead(menu)+'*\n\n'+(blocks.length?blocks.map(b=>star(b.sec)+'\n'+b.rows.map(r=>'• '+r.name+(r.price!==null&&r.price>0?' '+eur(r.price):'')+(r.out?' (finito)':'')).join('\n')).join('\n\n'):'Non ci sono piatti.')
/** RENAME_DISH con un piatto vero del locale nell'esempio */
export const renameDishHow=(dish:string)=>RENAME_DISH.replace('«rinomina Tagliata in Tagliata di manzo»','«rinomina '+dish+' in '+dish+' speciale»')
export const SHIFT_ONE='*Per un piatto solo scrivimi il prezzo nuovo*\n\nPer esempio «carbonara a 12». «Abbassa di un euro» lo faccio per un sottomenu intero («abbassa tutti i panini di un euro»).'
/** rev. v251 B3: rinomina di sottomenu / titolo / Menu letta senza «rinomina»: prima la conferma */
export const confirmStructRename=(body:string)=>confirmMsg('Cambio questo nome?',CONFIRM_TAIL,body)
export const whichMoveFor=(dish:string,sec:string)=>'Quali piatti sposto?\n\nScrivimi per esempio «sposta '+dish+' '+withArticle(sec.toLocaleLowerCase('it'),'in')+'».'
export const whichOneMove=(names:string[],to:string)=>'Quale piatto sposto '+withArticle(cap(to),'in',true)+'? '+orList(names.map(star))+'.\n\nNon ho ancora cambiato niente: scrivimi «sposta '+names[0]!.toLocaleLowerCase('it')+' '+withArticle(to.toLocaleLowerCase('it'),'in')+'».'
