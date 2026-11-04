/** Bot titolare v2 — tutti i testi fissi (formato v164). Il motore compone solo con queste funzioni: niente stringhe inline.
 * Regole: niente emoji, mai la parola del lessico vietato (test v1), «Menu» con la maiuscola. Modulo puro. */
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

export const UNDO_TAIL='Per tornare come prima scrivi *annulla* entro 10 minuti.'
export const NEW_DISHES_HINT='Ora scrivimi i piatti nuovi, per esempio «nei primi inserisci carbonara, lasagne».'
export const sectionHint=(sec:string)=>'Ora scrivimi i piatti nuovi, per esempio «nei '+firstWord(sec)+' inserisci '+exampleFor(sec)+'».'

// ---------- blocchi ----------
export type BlockItem={name:string,isNew:boolean}
export const sectionBlock=(name:string,items:BlockItem[])=>star(name)+'\n'+(items.length?items.map(i=>'• '+i.name+(i.isNew?' (nuovo)':'')).join('\n'):'• nessun piatto')
export const updatedTitle=(menu:string)=>hasMenuWord(menu)?'*'+menuTitle(menu)+' aggiornato*':'Menu *'+menu.trim()+'* aggiornato'
export const clearedTitle=(menu:string)=>hasMenuWord(menu)?'*'+menuTitle(menu)+' svuotato*':'Menu *'+menu.trim()+'* svuotato'
export const deletedLine=(names:string[])=>(names.length===1?'Eliminato: ':'Eliminati: ')+names.map(star).join(', ')+'.'
export const removedLine=(names:string[])=>(names.length===1?'Tolto: ':'Tolti: ')+names.map(star).join(', ')+'.'
export const join=(parts:(string|null|undefined|false)[])=>parts.filter((x):x is string=>!!x&&!!x.trim()).join('\n\n')

// ---------- svuota ----------
export function menuClearedBody(n:number,sections:string[],fixed:boolean){
 const what=n===1?'l’unico piatto':(/^(?:8|11)/.test(String(n))?'tutti gli ':'tutti i ')+n+' piatti'
 return 'Ho eliminato '+what+'. '+(sections.length?'I sottomenu ('+andList(sections)+')':'I sottomenu')+(fixed?' e i prezzi fissi restano':' restano')+' come sono.'}
export const menuAlreadyEmpty=(menu:string)=>'Il '+menuLabel(menu)+' è già vuoto: nessun piatto, non ho cambiato nulla. Scrivimi i piatti nuovi, per esempio «nei primi inserisci carbonara, lasagne».'
export const sectionsAlreadyEmpty=(secs:string[],menu:string)=>'I '+(secs.length<=1?secs.map(star).join(''):secs.slice(0,-1).map(star).join(', ')+' e i '+star(secs[secs.length-1]!))+' del '+menuLabel(menu)+' sono già vuoti: non ho cambiato nulla. '+sectionHint(secs[0]??'primi')
export const unknownSection=(words:string[],menu:string,secs:string[])=>'Nel '+menuLabel(menu)+' non c’è il sottomenu '+andList(words.map(w=>star(cap(w))))+(secs.length?' (ci sono '+andList(secs.map(star))+')':'')+'. Non ho cambiato nulla.'
export const cap=(x:string)=>x.charAt(0).toLocaleUpperCase('it')+x.slice(1)

// ---------- Menu ----------
export const askMenu=(menus:string[])=>{const ls=menus.map(m=>'nel '+menuLabel(m));return cap(orList(ls))+'?'}
export const menuNotFound=(menus:string[])=>'Non trovo questo Menu: ci sono '+andList(menus.map(menuLabel))+'. Scrivimi il nome del Menu. Non ho cambiato nulla.'
export const oneMenuAtATime=(menus:string[])=>'Una cosa alla volta: nello stesso messaggio ci sono il '+menus.slice(0,2).map(menuLabel).join(' e il ')+'. Non ho cambiato nulla. Scrivimi prima per uno, poi per l’altro.'

// ---------- proposta ----------
export const PENDING_HEAD='*Attenzione*: questi piatti che mi hai mandato prima NON li ho ancora scritti:'
export const proposalHeadOne=(sec:string,menu:string)=>'Ho capito così, nei '+star(sec)+' del '+menuLabel(menu)+':'
export const proposalHead=(menu:string)=>'Ho capito così, nel '+menuLabel(menu)+':'
export const removeLine=(names:string[])=>'Tolgo '+andList(names)+'.'
export const pendingBlock=(sec:string,menu:string,names:string[])=>star(sec)+' del '+menuLabel(menu)+'\n'+names.map(n=>'• '+n).join('\n')
export const bulletList=(names:string[])=>names.map(n=>'• '+n).join('\n')
export const CONFIRM_GUESSED='Va bene? *Non li ho ancora scritti*: rispondi *sì* e li scrivo, oppure riscrivimi i piatti separati da una virgola.'
export const CONFIRM_REPLACE='Va bene? *Non li ho ancora scritti*: rispondi *sì* e li scrivo, oppure scrivimi cosa correggere.'
export const CONFIRM_AGAIN='Rispondi *sì* per scriverli, *no* per lasciare stare, oppure riscrivimeli separati da una virgola.'
export const CONFIRM_DELETE='Va bene? *Non li ho ancora eliminati*: rispondi *sì* e li elimino, *no* per lasciare stare.'
export const deleteProposal=(menu:string,names:string[])=>'Vuoi eliminare '+(names.length===1?'questo piatto':'questi '+names.length+' piatti')+' del '+menuLabel(menu)+'?\n'+bulletList(names)
export const doubtLine=(d:{one:string,parts:string[]})=>'Un dubbio: *'+d.one+'* è un piatto solo o sono '+(d.parts.length===2?'due':d.parts.length)+' piatti separati ('+d.parts.join(', ')+')?\nRispondi *1* se è un piatto solo, *'+d.parts.length+'* se sono separati.'
export const DOUBT_FIRST='Non ho ancora scritto niente: prima dimmi questo.'
export const DOUBT_AGAIN='Non ho capito la risposta.'
export const DOUBT_OK='Ok.'
export const PROPOSAL_DROPPED='Ok, lascio stare: non ho scritto niente.'
export const VOICE_YES_ASK='Dal vocale non sono sicuro che sia un sì: non ho scritto niente. Scrivi *sì* per confermare, *no* per lasciare stare.'
export const droppedFromProposal=(names:string[])=>'Ok, tolgo '+andList(names.map(star))+' dalla proposta.'
export const PROPOSAL_MERGED='Ok, l’ho aggiunto alla proposta.'
export const ONE_PROPOSAL='Prima finiamo i piatti che mi hai già mandato, poi passiamo all’altro Menu. Non ho cambiato nulla.'
export const PROPOSAL_EMPTY='Ok, nella proposta non resta niente: non ho scritto niente.'

// ---------- scrittura ----------
export const alreadyThere=(items:{name:string,sec:string}[],menu:string)=>{const xs=items.map(i=>star(i.name)+' ('+i.sec+')');return (xs.length===1?xs[0]+' è già nel ':andList(xs)+' sono già nel ')+menuLabel(menu)+': non ho cambiato nulla.'}
export const notPlaced=(names:string[],secs:string[])=>'Non ho messo '+andList(names.map(star))+': dimmi in quale sottomenu'+(secs.length?' ('+orList(secs.map(star))+')':'')+', per esempio «nei '+firstWord(secs[0]??'primi')+' inserisci '+(names[0]??'').toLowerCase()+'».'
export const unknownSecNames=(names:string[],word:string,menu:string,secs:string[])=>'Non ho messo '+andList(names.map(star))+': nel '+menuLabel(menu)+' non c’è il sottomenu *'+cap(word)+'*'+(secs.length?' (ci sono '+andList(secs.map(star))+')':'')+'. Dimmi in quale metterl'+(names.length>1?'i':'o')+'.'
export const needPrice=(names:string[],menu:string)=>'Nel '+menuLabel(menu)+' i piatti nuovi vogliono il prezzo: non ho messo '+andList(names.map(star))+'. Scrivimeli col prezzo, per esempio «'+(names[0]??'carbonara').toLowerCase()+' 12 euro».'
export const NOTHING_TO_DO='Non ho cambiato nulla.'

// ---------- piatti (togli / sostituisci) ----------
export const dishTypo=(name:string,menu:string,sec?:string)=>'Intendi *'+name+'* ('+menu+(sec?' › '+sec:'')+')? Rispondi *sì* per toglierlo, oppure riscrivimi il nome del piatto. Non ho ancora cambiato niente.'
export const dishWhich=(said:string,opts:{name:string,menu:string,section?:string}[])=>'Quale *'+cap(said)+'* tolgo?\n'+opts.map((h,k)=>(k+1)+'. *'+h.name+'* ('+h.menu+(h.section?' › '+h.section:'')+')').join('\n')+'\n\nRispondi col numero.'
export const dishNotFound=(names:string[],menu:string|null)=>'Non trovo '+(menu?'nel '+menuLabel(menu)+' ':'nel menu ')+andList(names.map(star))+': non ho cambiato niente. Scrivimi il nome come è in carta.'
export const sameDish=(names:string[])=>'È già così: '+andList(names.map(star))+' resta com’è. Non ho cambiato nulla.'
export const swapNeedsPrice=(menu:string)=>'Nel '+menuLabel(menu)+' il piatto nuovo vuole il prezzo: scrivimelo, per esempio «togli la carbonara e metti la gricia a 12 euro». Non ho cambiato nulla.'
export const NO_CHANGE='Ok, non ho cambiato niente.'

// ---------- PDF ----------
export const pdfReady=(menus:string[])=>menus.length===1?'Ecco il PDF da stampare: '+menuLabel(menus[0]!)+'. Contiene il menu pubblicato in questo momento.':'Ecco i PDF da stampare: '+andList(menus.map(menuLabel))+'. Contengono il menu pubblicato in questo momento.'
export const pdfOtherHint=(other:string)=>' Se ti serve un altro Menu scrivimi il nome, per esempio '+pdfEx(other)+'.'
export const askPdf=(menus:string[])=>'Quale menu ti mando in PDF?\n'+menus.map((m,k)=>(k+1)+'. '+menuTitle(m)).join('\n')+'\n\nRispondi col numero o col nome, per esempio *'+menuTitle(menus[0]??'Menu Giorno')+'*. Per averli tutti scrivi *tutti*.'
export const pdfEmpty=(menu:string)=>'Il '+menuLabel(menu)+' adesso è vuoto: non ha piatti da stampare.'
export const ALL_EMPTY='I Menu adesso sono vuoti: non hanno piatti da stampare.'

// ---------- alla carta ----------
export const priceSet=(name:string,price:number)=>'*'+name+'*: ora costa '+price.toFixed(2).replace('.',',')+' €.'
export const priceWhich=(said:string,opts:{name:string,menu:string,section?:string}[])=>'Quale *'+cap(said)+'*?\n'+opts.map((h,k)=>(k+1)+'. *'+h.name+'* ('+h.menu+(h.section?' › '+h.section:'')+')').join('\n')+'\n\nRiscrivimi il nome intero del piatto. Non ho cambiato niente.'
export const availabilitySet=(names:string[],available:boolean)=>andList(names.map(star))+(available?(names.length===1?' è di nuovo disponibile.':' sono di nuovo disponibili.'):(names.length===1?' segnato finito.':' segnati finiti.'))

// ---------- risposte fisse ----------
export const NO_IDLE='Ok, non ho cambiato niente. Se vuoi tornare indietro sull’ultima modifica scrivi *annulla*.'
/** Esempi con il nome di un Menu VERO del locale (mai un Menu inventato: la cronologia non deve leggerci un Menu). */
const pdfEx=(menu?:string)=>'«mandami il '+(menu?(hasMenuWord(menu)?'':'menu ')+plain(menuTitle(menu)):'menu')+'»'
export const greeting=(menu?:string)=>'Ciao! Dimmi cosa cambio nel menu, per esempio «i primi sono carbonara, lasagne» oppure '+pdfEx(menu)+'.'
export const THANKS='Prego! Se ti serve altro scrivimi pure.'
export const notUnderstood=(menu?:string)=>'Non ho capito. Scrivimi per esempio «i primi sono carbonara, lasagne» oppure '+pdfEx(menu)+'.'
export const NOTHING_PENDING='Non ho niente da confermare in questo momento. '+'Dimmi cosa cambio nel menu, per esempio «i primi sono carbonara, lasagne».'

// ---------- 30/10 sera: contratto esteso ----------
export const UNDO_EXPIRED='Non c’è niente da annullare: l’ultima modifica è di più di 10 minuti fa.'
export const askSection=(names:string[],secs:string[])=>'In quale sottomenu metto '+andList(names.map(star))+'?\n'+secs.map((s,k)=>(k+1)+'. '+s).join('\n')+'\n\nRispondi col numero o col nome del sottomenu.'
export const askPrice=(name:string,sec:string)=>'A che prezzo metto '+star(name)+' nei '+star(sec)+'? Scrivimi per esempio «'+name.toLowerCase()+' 12».'
/** v1 `deleteMenuQuestion` (decisione Manuel 29/10). */
export function deleteMenuQuestion(menu:string,items:number,sections:string[],fixed:boolean){
 const piatti=items===1?'1 piatto':items+' piatti'
 return 'Vuoi *svuotare* il '+menuLabel(menu)+' o *eliminarlo* definitivamente?\n\n'
  +(items===0?'*svuota* = il Menu è già senza piatti: non cambierebbe niente.\n' // 04/11: niente «tolgo tutti i 0 piatti»
   :'*svuota* = tolgo '+(items===1?'il piatto':'tutti i '+piatti)+(sections.length?', restano i sottomenu '+andList(sections.map(star)):'')+(fixed?(sections.length?' e i prezzi fissi':', restano i prezzi fissi'):'')+'.\n')
  +'*elimina* = sparisce il Menu intero'+(sections.length||items?', con '+[sections.length?'sottomenu':'',items?piatti:''].filter(Boolean).join(' e '):'')+'.\n\n'
  +'Rispondi *svuota* oppure *elimina*. Se non vuoi cambiare niente scrivi *no*.'}
export const menuDeleted=(menu:string,items:number,sections:string[])=>(hasMenuWord(menu)?'*'+menuTitle(menu)+' eliminato*':'Menu *'+menu.trim()+'* eliminato')+'\n\nHo eliminato il Menu intero'+(sections.length?' con i sottomenu ('+andList(sections)+')':'')+(items?(sections.length?' e ':' con ')+(items===1?'1 piatto':items+' piatti'):'')+'.'
export const ALL_NOT_POSSIBLE='Questo non lo faccio su tutti i Menu insieme: scrivimi prima per uno, poi per l’altro. Non ho cambiato nulla.'

// ---------- §7 (30/10 notte) ----------
export const eliminatedLine=(names:string[])=>(names.length===1?'Eliminato: ':'Eliminati: ')+names.map(star).join(', ')+'.'
export const keptLine=(names:string[])=>'Restano: '+andList(names.map(star))+'.'
export const sessionGuide=(menu:string)=>'Ok, il '+menuLabel(menu)+': scrivimi i piatti per portata, per esempio «i primi sono carbonara, lasagne». I sottomenu che non nomini restano come sono.'
export const FIXED_NO_PRICE='I piatti del Menu a prezzo fisso non hanno un prezzo: il prezzo è delle opzioni.'
export const restoreNotFound=(name:string,sec:string)=>'Non trovo '+star(cap(name))+' fra i piatti tolti: scrivimi «nei '+firstWord(sec)+' inserisci '+name.toLowerCase()+'».'
// 04/11: creazione di un Menu dalla chat («crea il menu di Natale con antipasti, primi, secondi e dolci a 45 euro») e visibilità ai clienti.
const eurC=(n:number)=>(Number.isInteger(n)?String(n):n.toFixed(2).replace('.',','))+' €'
const formulasLineC=(fs:{name:string,price:number}[])=>fs.map(f=>'*'+f.name+'* '+eurC(f.price)).join(', ')
export const CREATE_NEED_NAME='Come si chiama il Menu nuovo? Per esempio «crea il menu di Natale con antipasti, primi, secondi e dolci».'
export const menuExists=(name:string)=>'Il '+menuLabel(name)+' c’è già. Per riempirlo scrivimi i piatti, per esempio «nei primi del '+menuTitle(name)+' metti carbonara, lasagne».'
export const askCreateSections=(name:string)=>'Con quali sottomenu creo il '+menuLabel(name)+'? Scrivili separati da virgola, per esempio «antipasti, primi, secondi, dolci».'
export const whichMenuLike=(names:string[])=>'Come quale Menu? '+orList(names)+'.'
export const confirmCreateMenu=(name:string,sections:string[],formulas:{name:string,price:number}[]|null)=>'Creo il '+menuLabel(name)+' con i sottomenu '+andList(sections)+(formulas&&formulas.length?', a prezzo fisso: '+formulasLineC(formulas):', alla carta (ogni piatto col suo prezzo)')+'.\nResta nascosto ai clienti finché non scrivi «pubblica il '+menuTitle(name)+'».\n\nVa bene? Rispondi *sì* per crearlo, *no* per lasciare stare.'
export const menuCreated=(name:string,sections:string[],formulas:{name:string,price:number}[]|null)=>'*'+menuTitle(name)+' creato*\n\nSottomenu: '+andList(sections)+'.'+(formulas&&formulas.length?'\nPrezzo fisso: '+formulasLineC(formulas)+'.':'\nAlla carta: ogni piatto col suo prezzo.')+'\n\nÈ nascosto ai clienti. Ora scrivimi i piatti, per esempio «'+(/^[aeiouàèéìòù]/i.test(sections[0]??'')?'negli ':'nei ')+(sections[0]??'primi').toLocaleLowerCase('it')+' del '+menuTitle(name)+' metti …». Quando è pronto scrivi «pubblica il '+menuTitle(name)+'».'
export const menuVisibilitySet=(name:string,value:boolean,items:number)=>value?'*'+menuTitle(name)+' pubblicato*: ora i clienti lo vedono'+(items?'':' (per ora senza piatti)')+'. Per nasconderlo scrivi «nascondi il '+menuTitle(name)+'».':'*'+menuTitle(name)+' nascosto*: i clienti non lo vedono più. Per rimetterlo scrivi «pubblica il '+menuTitle(name)+'».'
export const menuVisibilitySame=(name:string,value:boolean)=>value?'Il '+menuLabel(name)+' è già visibile ai clienti.':'Il '+menuLabel(name)+' è già nascosto ai clienti.'
export const deleteMenuAgain='Non ho ancora cambiato niente: per togliere solo i piatti scrivi *svuota*, per eliminare il Menu intero scrivi *elimina*. Se non vuoi cambiare niente scrivi *no*.'
export const alreadyAvailable=(name:string)=>star(name)+' non era segnato finito: è già disponibile, non ho cambiato nulla. Quale piatto è tornato?'
export const alreadySoldOut=(name:string)=>star(name)+' è già segnato finito: non ho cambiato nulla.'
export const availWhich=(said:string,opts:{name:string,menu:string,section?:string}[])=>'Quale *'+cap(said)+'*?\n'+opts.map((h,k)=>(k+1)+'. *'+h.name+'* ('+h.menu+(h.section?' › '+h.section:'')+')').join('\n')+'\n\nRispondi col numero, oppure *tutti*. Non ho ancora cambiato niente.'
export const availabilityWhere=(items:{name:string,menu:string,section?:string}[],available:boolean)=>andList(items.map(h=>star(h.name)+' ('+h.menu+(h.section?' › '+h.section:'')+')'))+(available?(items.length===1?' è di nuovo disponibile.':' sono di nuovo disponibili.'):(items.length===1?' segnato finito.':' segnati finiti.'))
export const WHICH_SPLIT='Quale piatto divido? Scrivimi per esempio «fagiolini e patate sono due piatti».'
export const WHICH_JOIN='Quali piatti unisco? Scrivimi per esempio «fagiolini e patate è un piatto solo».'
export const whatToInsert=(sec:string,menu:string)=>'Cosa inserisco nei '+star(sec)+' del '+menuLabel(menu)+'? Scrivimi i piatti, per esempio «'+exampleFor(sec)+'».'

// ---------- §7.25–28 ----------
export const PROPOSAL_EXPIRED='La proposta di prima è scaduta: non ho scritto niente.'
export const CONFIRM_TAIL='Rispondi *sì* per farlo, *no* per lasciare stare. Non ho ancora cambiato niente.'
export const confirmRemove=(items:{name:string,section?:string,menu:string}[])=>'Tolgo '+andList(items.map(i=>star(i.name)+(i.section?' dai '+star(i.section):'')+' del '+menuLabel(i.menu)))+'? Rispondi *sì* per toglierl'+(items.length>1?'i':'o')+', *no* per lasciare stare.'
export const confirmClearSecs=(secs:string[],menu:string,names:string[])=>'Svuoto i '+andList(secs.map(star))+' del '+menuLabel(menu)+' (tolgo '+andList(names)+')? '+CONFIRM_TAIL
export const confirmPrice=(name:string,price:number)=>'Metto '+star(name)+' a '+price.toFixed(2).replace('.',',')+' €? '+CONFIRM_TAIL
export const confirmAvailability=(names:string[],available:boolean)=>(available?'Segno '+andList(names.map(star))+' di nuovo disponibil'+(names.length>1?'i':'e'):'Segno '+andList(names.map(star))+' finit'+(names.length>1?'i':'o'))+'? '+CONFIRM_TAIL
export const confirmGeneric=(preview:string)=>'Ho capito così:\n\n'+preview+'\n\n'+CONFIRM_TAIL
export const restoredLine=(names:string[])=>(names.length===1?'Rimesso: ':'Rimessi: ')+names.map(star).join(', ')+'.'
export const NUMBER_NO_DOUBT='Non ho capito il numero: rispondi *sì* per scriverli, *no* per lasciare stare, oppure riscrivimi i piatti.'
export const WAITING='Va bene, aspetto. Quando vuoi scrivimi i piatti.'
export const waitingFor=(sec:string,menu:string)=>'Va bene, aspetto i piatti dei '+star(sec)+' del '+menuLabel(menu)+'.'
// ---------- §7.29–33 ----------
const eur=(n:number)=>(Number.isInteger(n)?String(n):n.toFixed(2).replace('.',','))+' €'
export const confirmClearMenu=(menu:string,n:number)=>'Svuoto tutto il '+menuLabel(menu)+' ('+(n===1?'l’unico piatto':'tutti i '+n+' piatti')+')? Rispondi *sì* per svuotarlo, *no* per lasciare stare.'
export const confirmMove=(names:string[],from:string,to:string,fromMenu:string,toMenu:string)=>'Sposto '+andList(names.map(star))+(fromMenu===toMenu?' dai '+star(from)+' ai '+star(to)+' del '+menuLabel(toMenu):' dal '+menuLabel(fromMenu)+' al '+menuLabel(toMenu)+(from===to?'':' (nei '+star(to)+')'))+'? Rispondi *sì* per spostarl'+(names.length>1?'i':'o')+', *no* per lasciare stare.'
export const WHICH_MOVE='Quali piatti sposto? Scrivimi per esempio «sposta tagliata nei primi».'
export const movedLine=(names:string[])=>(names.length===1?'Spostato: ':'Spostati: ')+names.map(star).join(', ')+'.'
export const presenceNo=(name:string,menu:string|null)=>'No, '+(menu?'nel '+menuLabel(menu):'nel menu')+' non c’è '+star(cap(name))+'.'
export const presenceYes=(hits:{name:string,section?:string,menu:string}[],more:boolean)=>'Sì: '+hits.map(h=>star(h.name)+(h.section?' nei '+star(h.section):'')+' del '+menuLabel(h.menu)).join('; ')+(more?'; e altri':'')+'.'
export const presenceSoldOut=(name:string,section:string|undefined,menu:string)=>star(name)+' c’è'+(section?' nei '+star(section):'')+' del '+menuLabel(menu)+', ma è segnato *finito*.'
export const formulasLine=(menu:string,fs:{name:string,price:number}[])=>menuLabel(menu)+': '+fs.map(f=>star(f.name)+' '+eur(f.price)).join(', ')+'.'
export const noFormulas=(menu:string)=>'Il '+menuLabel(menu)+' non ha prezzi fissi: ogni piatto ha il suo prezzo.'
export const sectionList=(sec:string,menu:string,names:string[])=>star(sec)+' del '+menuLabel(menu)+':\n'+(names.length?names.map(n=>'• '+n).join('\n'):'• nessun piatto')
export const confirmFormula=(f:string,menu:string,price:number)=>'Metto '+star(f)+' del '+menuLabel(menu)+' a '+eur(price)+'? Rispondi *sì* per cambiarlo, *no* per lasciare stare.'
export const askFormula=(menu:string,fs:{name:string,price:number}[])=>'Quale opzione del '+menuLabel(menu)+'?\n'+fs.map((f,k)=>(k+1)+'. '+f.name+' '+eur(f.price)).join('\n')+'\n\nRispondi col numero o col nome.'
export const formulaSet=(f:string,menu:string,before:number,price:number)=>star(f)+' del '+menuLabel(menu)+': da '+eur(before)+' a *'+eur(price)+'*.'
// ---------- §7.38 prezzo delle opzioni senza cifra, «tutti» ----------
export const askFormulaPrice=(f:string,menu:string,now:number)=>'A che prezzo metto '+star(f)+' del '+menuLabel(menu)+' (ora '+eur(now)+')? Scrivimi per esempio «16» o «16,50».'
export const askFormulaPriceAll=(menu:string,fs:{name:string,price:number}[])=>'A che prezzo metto tutte le opzioni del '+menuLabel(menu)+' ('+fs.map(f=>star(f.name)+' '+eur(f.price)).join(', ')+')? Scrivimi per esempio «16» o «16,50».'
export const confirmFormulaAll=(fs:string[],menu:string,price:number)=>'Metto '+andList(fs.map(star))+' del '+menuLabel(menu)+' a '+eur(price)+'? Rispondi *sì* per cambiarli, *no* per lasciare stare.'
// ---------- §7.34 ----------
export const RENAME_DASHBOARD='I nomi dei Menu e dei sottomenu si cambiano dalla dashboard: qui cambio solo i piatti.'
export const NO_YESTERDAY='Non posso tornare al menu di ieri: scrivimi i piatti di oggi, per esempio «i primi sono carbonara, lasagne».'
export const recentList=(blocks:{sec:string,names:string[]}[])=>'Oggi hai messo:\n\n'+blocks.map(b=>star(b.sec)+'\n'+b.names.map(n=>'• '+n).join('\n')).join('\n\n')
export const menuNow=(menu:string,blocks:{sec:string,names:string[]}[])=>'Adesso nel '+menuLabel(menu)+':\n\n'+blocks.map(b=>star(b.sec)+'\n'+(b.names.length?b.names.map(n=>'• '+n).join('\n'):'• nessun piatto')).join('\n\n')
// ---------- §7.35–37 ----------
export const spellLine=(pairs:{said:string,fixed:string}[])=>'Ho letto '+andList(pairs.map(x=>'«'+x.said+'» come '+star(x.fixed)))+'. Va bene? Rispondi *sì*, oppure *così com\'è* per '+(pairs.length>1?'scriverli esattamente come li hai scritti.':'scriverlo esattamente come l\'hai scritto.')
export const OFF_TOPIC_TAIL='Qui cambio i piatti del menu: per esempio «i primi sono carbonara, lasagne».'
export const OFF_TOPIC:[RegExp,string][]=[
 [/\b(?:scont\w*|offert\w*|promo\w*|promozion\w*)\b/,'Gli sconti e le offerte si fanno dalla dashboard.'],
 [/\b(?:foto\w*|immagin\w*)\b/,'Le foto dei piatti si caricano dalla dashboard.'],
 [/\b(?:orari\w*|apertur\w*|chius[oaie]|chiudiamo|apriamo)\b/,'Orari e giorni di apertura si cambiano dalla dashboard.'],
 [/\b(?:ingles\w*|traduzion\w*|tradurr\w*|tradu\w*)\b/,'Le traduzioni le fa la dashboard in automatico.'],
 [/\b(?:prenotazion\w*|prenot\w*|tavol\w*)\b/,'Le prenotazioni si vedono nella dashboard.'],
 [/\b(?:descrizion\w*|ingredient\w*|allergen\w*)\b/,'Descrizioni e allergeni si scrivono dalla dashboard.']]
export const alreadyWritten=(menu:string,blocks:{sec:string,names:string[]}[])=>'È già scritto nel '+menuLabel(menu)+': '+blocks.map(b=>star(b.sec)+' '+b.names.map(n=>'• '+n).join(' ')).join(' ')+'. Vuoi cambiare qualcosa?'
// ---------- 04/11 (decisione Manuel): foto del foglio col menu → Opus legge, il Menu viene svuotato e riscritto subito ----------
/** Esito della foto: elenco per sottomenu (prezzi solo nei menu alla carta), dubbi di lettura e piatti senza prezzo in coda, «annulla» per tornare indietro. */
export const photoMenuApplied=(menu:string,blocks:{sec:string,rows:{name:string,price:number|null}[]}[],o:{fixed:boolean,doubts:string[],missing:string[]})=>
 menuLabel(menu).replace(/^Menu \*/,'*Menu ').replace(/\*$/,'*')+' *aggiornato dalla foto*\n\n'+
 blocks.map(b=>star(b.sec)+'\n'+b.rows.map(r=>'• '+r.name+(!o.fixed&&r.price!==null?' '+eurC(r.price):'')).join('\n')).join('\n\n')+
 (o.doubts.length?'\n\n*Non ero sicuro di:*\n'+o.doubts.map(d=>'• '+d).join('\n')+'\nSe ho sbagliato scrivimi la correzione, per esempio «tagliere a 12,50» o «togli le patate».':'')+
 (o.missing.length?'\n\n*Senza prezzo, non messi:* '+andList(o.missing.map(star))+'. Scrivimi «'+(o.missing[0]??'piatto')+' a 9» e li aggiungo.':'')+
 '\n\nPer tornare come prima scrivi *annulla*.'
export const PHOTO_MENU_FAILED='*Non sono riuscito a leggere il foglio.* Il menu non è cambiato. Rifai la foto dritta e con più luce, oppure scrivimi i piatti.'
export const PHOTO_MENU_EMPTY='*Ho letto il foglio ma non ho trovato piatti.* Il menu non è cambiato. Rifai la foto più da vicino, oppure scrivimi i piatti.'
// revisione 3 04/11 (Manuel): titolo non trovato o ambiguo → la lettura resta in sospeso come per il foglio senza titolo: basta il nome del Menu
export const photoMenuWhich=(words:string[])=>'*Ho letto il foglio* ma non so per quale Menu è. Rispondi '+orList(words.map(w=>'«'+w+'»'))+'.'
export const photoMenuNotFound=(title:string,words:string[])=>'*Ho letto il foglio* con il titolo «'+title+'», ma qui non c\'è un Menu con quel nome. Per quale Menu è? Rispondi '+orList(words.map(w=>'«'+w+'»'))+'.'
// 04/11 (foto parziale, decisione Manuel): foglio senza titolo = solo i sottomenu scritti; «aggiungi questi…» = aggiunta
/** riga in coda alla foto parziale: quali sottomenu ho riscritto (o a cui ho aggiunto) e quali non ho toccato */
export const photoPartialLine=(menu:string,done:string[],untouched:string[],add:boolean)=>
 (add?'Ho aggiunto i piatti del foglio a quelli che c’erano già nei '+andList(done.map(star))+' del '+menuLabel(menu)+'.':'Ho aggiornato solo '+(done.length===1?'i ':'')+andList(done.map(star))+' del '+menuLabel(menu)+'.')+
 (untouched.length?' '+andList(untouched.map(star))+' non li ho toccati.':'')
/** foglio senza titolo e senza didascalia col nome del Menu: la risposta col nome basta (niente seconda foto) */
export const photoAskMenu=(words:string[])=>'*Ho letto il foglio*. Per quale Menu è? Rispondi '+orList(words.map(w=>'«'+w+'»'))+'.'
/** 04/11 (Manuel): prezzi del menu sul foglio NON scritti, una riga per voce (Menu senza opzioni: una riga sola) */
export function photoPricesIgnored(menu:string,xs:{label:string|null,price:number,why:'none'|'unknown'|'twice'|'range'}[]):string[]{
 const what=(x:{label:string|null,price:number})=>'«'+(x.label?x.label+' ':'')+eur(x.price)+'»'
 const none=xs.filter(x=>x.why==='none'),out:string[]=[]
 if(none.length===1&&none[0]!.label===null)out.push('Sul foglio c’è il prezzo '+eur(none[0]!.price)+' accanto al titolo, ma il '+menuLabel(menu)+' non ha un’opzione Completo: non l’ho scritto.')
 else if(none.length)out.push('Sul foglio '+(none.length===1?'c’è '+what(none[0]!):'ci sono '+andList(none.map(what)))+', ma il '+menuLabel(menu)+' non ha opzioni di prezzo: '+(none.length===1?'non l’ho scritto.':'non li ho scritti.'))
 for(const x of xs){if(x.why==='unknown')out.push('Sul foglio c’è '+what(x)+' ma il '+menuLabel(menu)+' non ha quest’opzione: non l’ho scritto.')
  else if(x.why==='twice')out.push('Sul foglio c’è anche '+what(x)+' per la stessa opzione: non l’ho scritto.')
  else if(x.why==='range')out.push('Sul foglio c’è '+what(x)+': mi sembra un prezzo strano per il menu, non l’ho scritto. Se è giusto scrivimelo.')}
 return out}
export const PHOTO_PROPOSAL_DROPPED='La proposta di prima è annullata: non l’ho scritta.'
/** «tutti e due» quando le opzioni sono 3 (04/11): non scelgo a caso */
export const allCountAgain=(n:number)=>'Le possibilità sono '+n+': non ho cambiato niente. Rispondi col numero, oppure scrivi *tutti* se le vuoi tutte.'
/** «tutti e due», «entrambi», «tutti e tre»: quante cose dice; null se non dice un numero */
export function allCount(p:string):number|null{const m=p.match(/^(?:(?:tutti|tutte)\s+e\s+(due|tre|quattro|cinque)|(entramb[ie]))$/);if(!m)return null;return m[2]?2:({due:2,tre:3,quattro:4,cinque:5} as Record<string,number>)[m[1]!]!}
export const allCountMismatch=(p:string,options:number)=>{const n=allCount(p);return n!==null&&n!==options}
/** «ripristina il menu di prima» (04/11): il Menu torna com'era prima dell'ultima foto / dell'ultimo menu intero */
export const menuRestored=(menu:string)=>'*Ripristinato.* Il '+menuLabel(menu)+' è tornato com’era prima dell’ultima foto del foglio (o dell’ultimo menu intero). Gli altri Menu non cambiano.\n\n'+UNDO_TAIL
/** 04/11 (revisione): piatto trovato solo per una parola del nome → si chiede, mai una scrittura da sola */
export const priceTypo=(name:string,menu:string,sec:string|undefined,price:number)=>'Intendi *'+name+'* ('+menu+(sec?' › '+sec:'')+') a *'+eurC(price)+'*? Rispondi *sì* per cambiarlo, *no* per lasciare stare. Non ho ancora cambiato niente.'
export const availTypo=(name:string,menu:string,sec:string|undefined,available:boolean)=>'Intendi *'+name+'* ('+menu+(sec?' › '+sec:'')+')? Rispondi *sì* per segnarlo '+(available?'di nuovo disponibile':'finito')+', oppure riscrivimi il nome del piatto. Non ho ancora cambiato niente.'
