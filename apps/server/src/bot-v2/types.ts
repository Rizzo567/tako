/** Bot titolare v2 — contratto fra lettore (reader/haiku), motore (engine) e integrazione (route). Vedi docs/bot-v2/SPEC.md.
 * Modulo puro: niente node:*, niente DB. Chi cambia questo file avvisa l'orchestratore. */
import type {MenuAction,MenuRef,SectionRef} from '../lib/twilio-menu-ai.js'
import type {RuleMenu} from '../lib/owner-brain-svuota.js'
import type {Lexicon,SplitRule} from '../lib/dish-split.js'

export type MenuPick={id:string}|{alias:string}|null
/** Pezzi di un elenco come li ha scritti il titolare, già divisi (virgole / dish-split). `doubts` = pezzi da chiedere «1 o 2?». */
/** `section:''` = sottomenu non detto (decide il motore). `doubts[].at` = posizione del pezzo dubbio fra i `names` (prima del nome n° at; assente = in fondo). */
export type ListPart={section:string,names:string[],doubts?:{one:string,parts:string[],at?:number}[]}
export type Intent=(
 |{kind:'clear',menu:MenuPick,sections:string[]|'all',/** «tutto tranne X, Y»: piatti da tenere */keep?:string[]}
 |{kind:'list',menu:MenuPick,lists:ListPart[],replace:boolean,guessed?:boolean,/** 04/11 «aggiungi anche X» con una proposta aperta: X si aggiunge alla proposta */add?:true}
 |{kind:'swap',menu:MenuPick,out:string[],in:string[],/** piatto nuovo con confini indovinati o dubbio («la gricia e le lasagne»): il motore propone invece di scrivere (§7.26) */guessed?:boolean}
 |{kind:'rename',menu:MenuPick,name:string,newName:string,/** «rinomina X in Y a 12»: prezzo nuovo insieme al nome (solo alla carta) */price?:number,/** rev. v251: letta da «chiamalo/si deve chiamare» (anche telefonare): prima sì/no */confirm?:true} // 07/11 (Ale): «rinomina X in Y», «cambia il nome di X in Y»: stesso piatto (foto, descrizione, posizione restano)
 |{kind:'rename_group',menu:MenuPick,from:string,to:string,/** parola detta: «sottomenu/sezione/categoria» = section, «menu» = menu, «titolo/gruppo» = group, nessuna = any */scope:'section'|'menu'|'group'|'any',/** rev. v251 B3: letta senza «rinomina/cambia il nome»: prima sì/no */confirm?:true} // 08/11 (Manuel): «rinomina il sottomenu X in Y» (sottomenu vero, titolo automatico della pagina o Menu)
 |{kind:'restore',menu:MenuPick,names:string[]}                                // «rimetti X» (piatto tolto/nascosto da poco)
 |{kind:'remove',menu:MenuPick,names:string[]}
 |{kind:'delete_menu',menu:MenuPick}                                          // «elimina il menu pranzo»: il Menu intero (sempre con conferma)
 |{kind:'create_menu',name:string,sections:string[],price:number|null,like:MenuPick|null,/** 06/11 flusso a domande: «a prezzo fisso» senza cifra, «alla carta» */fixed?:boolean,carta?:boolean,formulas?:{name:string,price:number,/** 04/11 «come il menu X»: nota e sottomenu (per nome) dell'opzione copiata */note?:string|null,secs?:string[]}[]} // 04/11 «crea il menu di Natale con antipasti, primi… a 45 euro» / «come il menu giorno» (sempre con conferma; nasce nascosto)
 |{kind:'menu_visible',menu:MenuPick,value:boolean}
 |{kind:'menu_order',menu:MenuPick,/** 1 = primo; 'last' = in fondo */position:number|'last'}            // 06/11 «sposta il menu di natale in prima posizione»                            // 04/11 «pubblica / nascondi il menu di Natale»
 |{kind:'pdf',menu:MenuPick|'all'|{ids:string[]}}                             // {ids} = più Menu detti («menu giorno e menu cena»)
 |{kind:'undo'}|{kind:'yes'}|{kind:'no'}|{kind:'number',n:number}|{kind:'join'}|{kind:'split'}
 |{kind:'as_written'}                                                          // §7.35 «così com'è», «lascia così»: scrivi i nomi come li ho scritti
 |{kind:'all'}                                                                 // «tutti» come risposta a una domanda con opzioni
 |{kind:'correction',phrase:string,how:'join'|'split',n?:number|null}        // n = «sono tre piatti»
 |{kind:'price',name:string,price:number,menu:MenuPick}
 |{kind:'availability',name:string,available:boolean,menu?:MenuPick}
 |{kind:'move_dish',menu:MenuPick,/** piatto detto; assente = il piatto appena creato (snap.recent) */name?:string,section:string} // 08/11 (Manuel, Panuzza's): «panino vegetariano mettilo negli smash burger», «sposta X nei Y»: azione `move` sullo stesso piatto
 |{kind:'price_shift',menu:MenuPick,section:string,/** euro, con segno: −1 = «abbassa di un euro» */delta:number} // 08/11: «abbassa tutti i panini di un euro» (sempre con conferma)
 |{kind:'plan_revert',/** azioni che rimettono i passi NON voluti del piano appena eseguito */actions:MenuAction[],lines:string[]} // 08/11: «volevo fare solo la 1 e la 3» subito dopo il piano (sempre con conferma; mai dal modello)
 |{kind:'move_recent',section?:string,menu?:MenuPick,/** rev. v251: «mettilo/spostala» (un piatto solo) */one?:true}                            // §7.31 «no erano i primi», «era il menu pranzo»: sposta i piatti appena scritti
 |{kind:'ask_info',what:'presence'|'formulas'|'section'|'recent'|'menu',name?:string,section?:string,menu:MenuPick} // recent = «quali piatti ho messo oggi?» // §7.32 domande di lettura, nessuna azione
 |{kind:'formula_price',menu:MenuPick,formula:string|null,price:number}        // §7.33 prezzo di un'opzione del Menu fisso (sempre con conferma); §7.38 `price:0` = prezzo non detto («voglio cambiare i prezzi del menu pranzo»: si chiede), `formula:'*'` = tutte le opzioni
 |{kind:'other',text:string}
)&{confidence:number,source:'rules'|'haiku'}

/** 08/11: passi del piano appena scritto, con le azioni che li disfano (valori di prima) */
export type LastPlan={at:number,steps:{line:string,undo:MenuAction[],back:string}[]}
export type Doubt={secId:string,one:string,parts:string[]}
export type State=
 |{kind:'idle'}
 /** `confirm` = i confini erano indovinati o la proposta toglie piatti: serve il «sì» anche dopo l'ultimo dubbio. */
 |{kind:'propose',menuId:string,lists:{secId:string,names:string[]}[],clearIds:string[],doubts:Doubt[],ctxSec?:string,confirm?:boolean,/** §7.35: nome corretto → nome come scritto dal titolare */original?:Record<string,string>}
 /** `text` NON è il testo del titolare: è la scheda parcheggiata, `JSON {v2:1,intent,prev}` (prev = proposta/names_ctx da ripristinare). Il route non la rilegge col lettore. */
 |{kind:'ask_menu',text:string,options:string[]}
 |{kind:'ask_dish',text:string,word:string,options:string[],forced:Record<string,string>}
 |{kind:'ask_pdf',options:string[]}
 /** «In quale sottomenu metto X?» (piatto senza portata riconoscibile): `names` da inserire, `options` = sottomenu del Menu */
 |{kind:'ask_section',menuId:string,names:string[],options:string[],prev?:State}
 /** alla carta: «A che prezzo metto X nei Y?» */
 |{kind:'ask_price',menuId:string,secId:string,name:string,prev?:State}
 /** §7.38 Menu fisso: «A che prezzo metto *Completo* del *Menu Giorno*?» (`formula:'*'` = tutte le opzioni) */
 |{kind:'ask_formula_price',menuId:string,formula:string,prev?:State}
 /** §7.25 (engine): scheda di Haiku che scriverebbe → si chiede conferma; «sì» esegue `intent`, «no» lo scarta */
 |{kind:'ask_confirm',intent:Intent,question:string,prev?:State}
 /** 04/11 «Con quali sottomenu creo il Menu X?» */
 |{kind:'ask_create',intent:Extract<Intent,{kind:'create_menu'}>,/** 06/11: a che punto è il dialogo guidato (senza = sottomenu, com'era) */stage?:'kind'|'price'|'sections',prev?:State}
 |{kind:'names_ctx',menuId:string,secId:string}
/** Stato salvato per telefono: `at` = ultimo aggiornamento (scade in 30 min); `lastWriteAt` per la finestra di «annulla». */
/** Piatti toccati dalle ultime scritture (per «rimettilo», «separati» da solo…): mai riletti dal testo delle risposte. */
export type Recent={removed:{name:string,secId:string,menuId:string,price:number,at?:number}[],created:{name:string,secId:string,menuId:string,/** istante della scrittura: serve a riconoscere l'ultimo gruppo scritto */at?:number}[],at:number,/** 06/11 (rev. 8 B1): la scrittura ha fatto anche ALTRO oltre a togliere (prezzi, elenchi…, es. il «sì» a un piano): «rimetti X» non può valere «annulla» intero */mixed?:true}
export type Saved={state:State,at:number,lastWriteAt?:number,recent?:Recent,/** Menu di cui si sta parlando (ultimo Menu su cui il bot ha agito o chiesto), per i messaggi senza Menu */ctxMenuId?:string,ctxAt?:number,
 /** 04/11: foglio letto da una foto SENZA titolo né Menu in didascalia, in attesa di «giorno»/«cena» (10 minuti). Solo il route lo usa: il motore lo ignora. */
 photo?:PendingPhoto,
 /** 04/11: ultimo prezzo scritto (un piatto o un'opzione), per «no, 14» / «anzi 14» entro 10 minuti */lastPrice?:LastPrice,
 /** 08/11 (v3): ultimo piano eseguito, per «volevo fare solo la 1 e la 3» entro 10 minuti */lastPlan?:LastPlan}
export type LastPrice={at:number,menuId:string,dish?:string,formula?:string}
export type PendingPhoto={at:number,/** 06/11 (Manuel): titolo del foglio (o Menu in didascalia) che NON è un Menu del locale, già in forma «Menu …»: «nuovo» lo crea coi piatti del foglio; `titlePrice` = prezzo scritto nel titolo («Menu di Natale 45 €») */title?:string,titlePrice?:number,sections:{name:string,dishes:{name:string,price:number|null}[]}[],doubts:string[],/** come scrivere il foglio alla risposta: titolo non trovato/ambiguo → 'whole', senza titolo → 'partial', didascalia di aggiunta → 'add' */mode?:PhotoMode,
 /** 04/11: prezzi del menu scritti sul foglio («Completo 16,90»): alla risposta vanno sulle opzioni del Menu */menuPrices?:{label:string|null,price:number}[],
 /** righe salvate prima della revisione 3 04/11: `add:true` = 'add', niente = 'partial' (si leggono con `pendingMode`) */add?:boolean}
export type PhotoMode='whole'|'partial'|'add'
/** modalità della lettura in sospeso, anche per le righe salvate col vecchio campo `add` */
export const pendingMode=(p:Pick<PendingPhoto,'mode'|'add'>):PhotoMode=>p.mode==='whole'||p.mode==='partial'||p.mode==='add'?p.mode:p.add?'add':'partial'

export type Snapshot={menus:RuleMenu[],sections:SectionRef[],items:MenuRef[],history:{role:'owner'|'bot',text:string,at:number}[],now:number,lexicon:Lexicon|null,/** 03/11: turno da vocale (trascrizione): un «sì» letto dal modello non scrive la proposta, si chiede per testo */voice?:true,/** 06/11: l'ordine dei Menu è già manuale (design.manualOrder) */manualOrder?:true,/** 08/11: titoli scelti dal titolare per i gruppi automatici della pagina (design.groupLabels: titolo automatico → titolo mostrato; il titolo automatico di un sottomenu è `SectionRef.pub`) */groupLabels?:Record<string,string>,/** ultima scrittura del bot per questo numero (finestra «annulla» 10 min) */lastWriteAt?:number,/** dal Saved: Menu di contesto se più recente di 10 min (vince sulla cronologia; la cronologia si legge SOLO dai turni del titolare) */ctxMenuId?:string,/** dal Saved, se più recente di 10 min */recent?:Recent,/** il route lo mette a true quando una proposta è scaduta (31 min) prima di questo messaggio: il motore lo dice */expiredProposal?:boolean,
 /** 08/11 (v3): l'ultimo piano eseguito (10 min): per ogni passo, le azioni che lo rimettono com'era («volevo fare solo la 1 e la 3») */lastPlan?:LastPlan,
 /** dal Saved, se più recente di 10 min: ultimo prezzo scritto (lo usa solo il lettore per «no, 14») */lastPrice?:LastPrice}
export type StepResult={actions:MenuAction[],reply:string,state:State,learn:SplitRule[],/** origine delle regole imparate (default 'clarify') */learnOrigin?:'correction'|'clarify',
 /** richiesta di PDF da soddisfare dal route (il motore non firma link) */pdf?:{menuIds:string[]},
 /** «annulla»: il route ripristina l'ultima scrittura e antepone le sue righe a `reply` (che può contenere la proposta ripetuta) */undo?:true,
 /** Menu su cui si è agito o chiesto: il route lo salva come `Saved.ctxMenuId` */ctxMenuId?:string,
 /** piatti tolti/creati da QUESTA scrittura: il route li salva in `Saved.recent` */recent?:Omit<Recent,'at'>}
export type Reader={read(text:string,snap:Snapshot,state:State):Promise<Intent>}
