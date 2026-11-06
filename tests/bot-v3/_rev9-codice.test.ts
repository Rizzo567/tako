// 06/11 pomeriggio: le asserzioni qui sotto documentano il comportamento PRIMA delle correzioni (tutte cambiate in v246): banco storico, gira solo con REV9_RUN=1
// Revisione 9 (06/11, revisione statica del codice v3 + aggiunte v244/v245): una prova riprodotta per ogni difetto del rapporto
// docs/bot-v3/revisione-2026-11-06/review-9-codice.md. Le asserzioni DOCUMENTANO il comportamento attuale (sbagliato): quando un difetto
// viene corretto la prova diventa rossa e va girata sull'esito giusto (scritto nel commento «atteso: …»). Webhook vero, DB finto, nessuna rete.
import {afterAll,describe,expect,it,vi} from 'vitest'
import {readFileSync} from 'node:fs'
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
vi.mock('../../apps/server/src/lib/image-store.ts',()=>({passthroughImage:(b:Buffer)=>b,downscaleOversizedImage:async(b:Buffer)=>b,saveImageBuffer:async()=>({url:'/uploads/26050ecd-2e55-4057-a4c5-bff2b449cd47/finto.jpg'})}))
import {closeHarness} from '../eval/route-harness.js'
import {runConversation,victoriaMenu} from '../../apps/server/src/bot-v3/harness.js'
import {segment} from '../../apps/server/src/bot-v3/segment.js'
import {photoNewTitle,ruleMenusOf} from '../../apps/server/src/bot-v2/route.js'
import {readCreateMenu} from '../../apps/server/src/bot-v2/reader.js'
import {menusIn} from '../../apps/server/src/lib/owner-brain-svuota.js'
import {workspaceSchema} from '../../apps/server/src/lib/menu-workspace-contract.js'
afterAll(()=>closeHarness())

const PF_PATH=new URL('../fixtures/portofranco-1106.json',import.meta.url)
const JPG=new Uint8Array(readFileSync(new URL('../fixtures/foto-foglio-320.jpg',import.meta.url)))
const S=(o:any)=>({confidence:0.9,source:'haiku',menu:null,...o})
/** lettore finto a piano: un elenco di passi per chiamata; finito l'elenco → `other` a fiducia 0 (come un modello fallito) */
const planReader=(calls:any[][]=[])=>{const q=structuredClone(calls);return{readPlan:async(text:string)=>{const s=q.shift();return s?s.map(S):[{kind:'other',text,confidence:0,source:'haiku'}]}}}
const opus=(sheet:unknown)=>async(_u:string,init:any)=>{const b=JSON.parse(init.body);if(b.model!=='claude-opus-5-5')return new Response('{}',{status:503})
 return new Response(JSON.stringify({type:'message',stop_reason:'end_turn',usage:{input_tokens:1,output_tokens:1},content:[{type:'text',text:JSON.stringify(sheet)}]}),{status:200,headers:{'content-type':'application/json'}})}
const sheet=(title:string|null,secs:[string,[string,number|null][]][])=>({is_menu:true,title,doubts:[],menu_prices:[],sections:secs.map(([name,d])=>({name,dishes:d.map(([n,price])=>({name:n,price}))}))})
const P=(caption='')=>({photo:{caption,bytes:JPG}})
const price=(w:any,menu:string,dish:string)=>w.menus.find((m:any)=>m.name===menu)?.sections.flatMap((s:any)=>s.items).find((i:any)=>i.name===dish)?.price
const names=(w:any,menu:string)=>w.menus.find((m:any)=>m.name===menu)?.sections.flatMap((s:any)=>s.items.map((i:any)=>i.name))
const where=(w:any,dish:string)=>w.menus.flatMap((m:any)=>m.sections.flatMap((s:any)=>s.items.filter((i:any)=>i.name===dish).map(()=>m.name+' / '+s.name)))
const T=60000

describe('BLOCCANTI',()=>{
 it.skipIf(!process.env.REV9_RUN)('B1 emoji prima di un taglio: i pezzi slittano di un carattere → «a 15» diventa «a 1» e si scrive',async()=>{
  // segment.ts:34 `flat` lavora per code point (Array.from), il taglio usa indici UTF-16: ogni emoji sposta i tagli di 1
  expect(segment('perfetto 🙏🙏 togli la caprese e mandami il menu cena')).toEqual(['perfetto 🙏','\ude4f togli la capre','mandami il menu cena']) // atteso: ['perfetto 🙏🙏','togli la caprese','mandami il menu cena'] (o la cortesia tolta)
  const r=await runConversation(['ok 👌 la bruschetta a 15 e mandami il menu cena'],'victoria',{reader:planReader() as any})
  expect(r.replies[0]).toContain('*Bruschetta*: ora costa 1,00 €.') // atteso: 15,00 €
  expect(price(r.menus[1],'Alla carta','Bruschetta')).toBe(1) // atteso: 15
  const v=await runConversation([{voice:'ok 👌 la bruschetta a 15 e mandami il menu cena'}],'victoria',{reader:planReader() as any})
  expect(v.replies[0]).toContain('1. *Bruschetta* a 1 €') // atteso: «*Bruschetta* a 15 €»
 },T)
 it.skipIf(!process.env.REV9_RUN)('B2 foto col titolo «Cena di Natale» / «Menu Pranzo di Natale»: riscrive SUBITO il Menu Cena / Giorno (non offre il Menu nuovo)',async()=>{
  const r=await runConversation([P()],'victoria',{reader:planReader() as any,anthropic:opus(sheet('Cena di Natale',[['Primi',[['Lasagne',15]]],['Secondi',[['Cappone',20]]]]))})
  expect(r.replies[0]).toContain('*Menu Cena aggiornato dalla foto*') // atteso: «Il titolo è «Cena di Natale»… Lo creo nuovo…? Rispondi *nuovo*. Se invece è per un Menu che c'è già, rispondi «cena»…»
  expect(names(r.menus[1],'Menu Cena')).toEqual(['Lasagne','Cappone']) // atteso: Menu Cena intatto (i 10 piatti di prima)
  const g=await runConversation([P()],'victoria',{reader:planReader() as any,anthropic:opus(sheet('Menu Pranzo di Natale',[['Primi',[['Lasagne',15]]]]))})
  expect(g.replies[0]).toContain('*Menu Giorno aggiornato dalla foto*') // atteso: offerta del Menu nuovo
  // causa: menusIn riconosce l'alias del pasto dentro il titolo dell'evento
  const menus=ruleMenusOf(workspaceSchema.parse(await victoriaMenu()))
  expect(menusIn('Cena di Natale',menus).map(m=>m.name)).toEqual(['Menu Cena'])
 },T)
 it.skipIf(!process.env.REV9_RUN)('B3 vocale + «sì» letto dal modello su una proposta: il v3 SCRIVE (il v2 chiede la conferma scritta)',async()=>{
  const r=await runConversation(['svuota i contorni del menu cena. nei contorni del menu cena metti patate al forno e insalata mista',{voice:'eh vabbè dai fallo pure'}],'victoria',{reader:planReader([[{kind:'yes'}]]) as any})
  expect(r.states[0]?.kind).toBe('propose')
  expect(r.replies[1]).toContain('Eliminato: *Zucchine trifolate*.') // atteso (come v2): «*Serve una conferma scritta* Dal vocale non sono sicuro che sia un sì: non ho scritto niente.»
  expect(names(r.menus[2],'Menu Cena')).not.toContain('Zucchine trifolate') // atteso: menu invariato
 },T)
})

describe('ALTI',()=>{
 it.skipIf(!process.env.REV9_RUN)('A1 vocale con prezzo in lettere: il v2 scrive 12 / 7,50, il v3 non capisce o chiede dove mettere il piatto «Bruschetta a sette e cinquanta»',async()=>{
  const r=await runConversation([{voice:'la caprese a dodici euro'}],'victoria',{reader:planReader() as any})
  expect(r.replies[0]).toContain('*Non ho capito*') // atteso: «*Caprese*: ora costa 12,00 €.» (v2)
  const b=await runConversation([{voice:'metti la bruschetta a sette e cinquanta'},'cena'],'victoria',{reader:planReader() as any})
  expect(b.replies[0]).toContain('Nel *Menu Giorno* o nel *Menu Cena*?') // atteso: «*Bruschetta*: ora costa 7,50 €.» (v2)
  expect(b.replies[1]).toContain('In quale sottomenu metto *Bruschetta a sette e cinquanta*?') // atteso: nessun piatto nuovo
 },T)
 it.skipIf(!process.env.REV9_RUN)('A2 «no, 14» / «anzi 14» subito dopo un prezzo: il v2 corregge, il v3 «Non ho capito» (lastPrice non letto né salvato)',async()=>{
  const r=await runConversation(['la caprese a 12','no, 14'],'victoria',{reader:planReader() as any})
  expect(price(r.menus[1],'Alla carta','Caprese')).toBe(12)
  expect(r.replies[1]).toContain('*Non ho capito*') // atteso: «*Caprese*: ora costa 14,00 €.»
  expect(price(r.menus[2],'Alla carta','Caprese')).toBe(12) // atteso: 14
 },T)
 it.skipIf(!process.env.REV9_RUN)('A3 piano v3 aperto + foto: il piano (e la coda) spariscono in silenzio; il «sì» dopo → «Non c’è niente da confermare»',async()=>{
  const r=await runConversation([{voice:'togli la caprese e mandami il menu cena'},P(),'sì'],'victoria',{reader:planReader() as any,anthropic:opus(sheet('Menu Giorno',[['Primi',[['Lasagne',null]]]]))})
  expect(r.states[0]?.kind).toBe('ask_plan')
  expect(r.replies[1]).toContain('*Menu Giorno aggiornato dalla foto*');expect(r.replies[1]).not.toMatch(/Lascio stare|non l’ho fatto/) // atteso: «Lascio stare quello che ti avevo elencato (non l’ho fatto).»
  expect(r.replies[2]).toContain('*Non c’è niente da confermare*') // il piano non è stato né fatto né detto perso
 },T)
 it.skipIf(!process.env.REV9_RUN)('A4 piano: il Menu DESCRITTO non è quello ESEGUITO (elenco/svuota senza Menu dopo un passo che fissa il contesto)',async()=>{
  const r=await runConversation(['qwerty asdfgh zxcvb','sì'],'victoria',{reader:planReader([[{kind:'availability',name:'merluzzo in umido',available:false},{kind:'list',lists:[{section:'Dolci',names:['tiramisù a 5']}],replace:false}]]) as any})
  expect(r.replies[0]).toContain('2. Nei *Dolci* del *Menu Giorno* (quello di cui parliamo) aggiungo: tiramisù a 5') // atteso: «… del Menu *Alla carta* …»
  expect(where(r.menus[2],'Tiramisù')).toEqual(['Alla carta / Dolci'])
  const c=await runConversation(['qwerty asdfgh zxcvb','sì'],'victoria',{reader:planReader([[{kind:'price',name:'tagliolini cozze e pomodori',price:13},{kind:'clear',sections:['Dolci']}]]) as any})
  expect(c.replies[0]).toContain('Svuoto i *Dolci* del *Menu Cena* (quello di cui parliamo; al sì ti chiedo conferma)') // atteso: «… del Menu *Alla carta* …»
  expect(c.replies[1]).toContain('Vuoi eliminare questi 9 piatti del Menu *Alla carta*?')
 },T)
 it.skipIf(!process.env.REV9_RUN)('A5 piano aperto + «va bene, togli anche X» / «ok, …»: «va bene/ok» tolti come cortesia → il piano cade e si fa solo X',async()=>{
  for(const yes of ['va bene','ok']){
   const r=await runConversation([{voice:'togli la caprese e mandami il menu cena'},yes+', togli anche la bruschetta'],'victoria',{reader:planReader() as any})
   expect(r.replies[1]).toContain('Lascio stare quello che ti avevo elencato (non l’ho fatto).') // atteso: piano fatto (Caprese tolta, PDF Cena) + Bruschetta tolta
   expect(names(r.menus[2],'Alla carta')).toContain('Caprese');expect(names(r.menus[2],'Alla carta')).not.toContain('Bruschetta')}
 },T)
})

describe('MEDI',()=>{
 it.skipIf(!process.env.REV9_RUN)('M1 omonimi: il piano promette «ti chiedo quale al sì», al sì non chiede (scrive l’unico a prezzo, o «riscrivimi il nome intero» con 4 piatti tutti «Hummus»)',async()=>{
  const v=await runConversation(['qwerty asdfgh zxcvb','sì'],'victoria',{reader:planReader([[{kind:'price',name:'insalata mista',price:5},{kind:'pdf',menu:{alias:'cena'}}]]) as any})
  expect(v.replies[0]).toContain('*Insalata mista* a 5 € (ce n’è più di uno: ti chiedo quale al sì)')
  expect(v.replies[1]).not.toMatch(/Quale/);expect(price(v.menus[2],'Alla carta','Insalata mista')).toBe(5) // atteso: promessa coerente (niente «ti chiedo quale» se il v2 non chiederà)
  const pf=JSON.parse(readFileSync(PF_PATH,'utf8'))
  const p=await runConversation(['qwerty asdfgh zxcvb','sì'],pf,{reader:planReader([[{kind:'price',name:'hummus',price:6},{kind:'remove',names:['arrosticini']}]]) as any})
  expect(p.replies[0]).toContain('*Hummus* a 6 € (ce n’è più di uno: ti chiedo quale al sì)')
  expect(p.replies[1]).toContain('Riscrivimi il nome intero del piatto.') // atteso: una domanda «quale?» fra i 4 (o il passo fuori dal piano con la nota): i 4 si chiamano tutti «Hummus»
 },T)
 it.skipIf(!process.env.REV9_RUN)('M2 `\\b` dopo «ù»: «menù» non è riconosciuto in didascalia, in «pubblica il menù …» e in «chiamalo menù festa»',async()=>{
  expect(photoNewTitle(null,'ecco il menù di natale',{byTitle:0,byCaption:0,partial:false})).toBeNull() // atteso: {name:'Menu di Natale',price:null} (come con «menu»)
  expect(photoNewTitle(null,'ecco il menu di natale',{byTitle:0,byCaption:0,partial:false})).toEqual({name:'Menu di Natale',price:null})
  const r=await runConversation(['nascondi il menu cena ai clienti','pubblica il menù cena ai clienti'],'victoria',{reader:planReader() as any})
  expect(r.replies[1]).toContain('*Non ho capito*') // atteso: «*Menu Cena pubblicato*» (come senza accento)
  const c=await runConversation(['crea il menu di natale con primi e secondi a 45','chiamalo menù festa','sì'],'victoria',{reader:planReader() as any})
  expect(c.replies[2]).toContain('*Menu Menù Festa creato*') // atteso: «*Menu Festa creato*»
  // la didascalia «ecco il menù» non è una «parola di menu» (MENU_CAPTION): un errore di lettura non si dice
  expect(/\b(?:menu|menù|cambio|cambia|cambiamo|nuovo|nuova|sostituisci|sostituisco|foglio|aggiorna|aggiorno|pranzo|cena|giorno|sera)\b/i.test('ecco il menù')).toBe(false) // copia di route.ts:290; atteso: true
 },T)
 it.skipIf(!process.env.REV9_RUN)('M3 «crea il menu di natale con primi e secondi alla carta»: «alla carta» finisce nel nome del sottomenu e si chiede com’è fatto',async()=>{
  const snap:any={menus:ruleMenusOf(workspaceSchema.parse(await victoriaMenu()))}
  expect(readCreateMenu('crea il menu di natale con primi e secondi alla carta',snap)).toMatchObject({sections:['Primi','Secondi alla carta']}) // atteso: sections ['Primi','Secondi'], carta:true
  expect(readCreateMenu('crea il menu di natale con primi e secondi alla carta',snap)?.carta).toBeUndefined()
 },T)
 it.skipIf(!process.env.REV9_RUN)('M4 comando con «?» seguito da una domanda: il «?» separatore va sul pezzo-comando e nessuno dei due si legge',async()=>{
  expect(segment('togli la caprese? c\'è il tiramisù?')).toEqual(['togli la caprese?','c\'è il tiramisù?']) // atteso: ['togli la caprese','c\'è il tiramisù?']
  const r=await runConversation(['togli la caprese? c\'è il tiramisù?'],'victoria',{reader:planReader() as any})
  expect(r.replies[0]).toContain('Le parti «togli la caprese?» e «c\'è il tiramisù?» non le ho capite') // atteso: Caprese tolta + risposta sul tiramisù
 },T)
 it.skipIf(!process.env.REV9_RUN)('M5 due cose diverse sullo stesso piatto quando una è una PROPOSTA: prezzo scritto e, nella stessa risposta, proposta di eliminarlo',async()=>{
  const r=await runConversation(['svuota i dolci, poi metti la torta della nonna a 5'],'victoria',{reader:planReader() as any})
  expect(price(r.menus[1],'Alla carta','Torta della Nonna')).toBe(5)
  expect(r.replies[0]).toMatch(/Vuoi eliminare questi 9 piatti[\s\S]*• Torta della Nonna/) // atteso: §1.18 «mi dici due cose diverse su *Torta della Nonna*» (o la torta fuori dallo svuota)
 },T)
 it.skipIf(!process.env.REV9_RUN)('M6 la domanda vista dal titolare finisce in coda dietro una proposta: la sua risposta breve («cena») diventa un PDF',async()=>{
  const r=await runConversation(['svuota i primi e mandami il menu','togli la tagliata e svuota i contorni','cena'],'victoria',{reader:planReader() as any})
  expect(r.replies[0]).toContain('Nel *Menu Giorno* o nel *Menu Cena*?')
  expect(r.replies[1]).not.toContain('Nel *Menu Giorno* o nel *Menu Cena*?');expect(r.replies[1]).toContain('(Ho altre 3 domande in sospeso: te le faccio dopo.)')
  expect(r.replies[2]).toContain('Nel PDF c’è il *Menu Cena*') // atteso: «cena» risponde a «svuotare i Primi: Giorno o Cena?» (o la domanda viva resta quella vista)
  expect(r.replies[2]).toContain('(Ho altre 3 domande in sospeso: te le faccio dopo.)') // la coda non avanza
 },T)
})

describe('BASSI',()=>{
 it.skipIf(!process.env.REV9_RUN)('L1 «Questa parte non l’ho fatta.: rispondi col numero» (punteggiatura rotta)',async()=>{
  const r=await runConversation(['qwerty asdfgh zxcvb','sì'],'victoria',{reader:planReader([[{kind:'availability',name:'insalata mista',available:false},{kind:'remove',names:['caprese']}]]) as any})
  expect(r.replies[1]).toContain('Questa parte non l’ho fatta.: rispondi col numero') // atteso: «Questa parte non l’ho fatta: rispondi col numero…»
 },T)
 it.skipIf(!process.env.REV9_RUN)('L2 «Riprendo: … (ti chiedo quale) (al sì ti chiedo conferma).» doppie parentesi',async()=>{
  const r=await runConversation(['svuota i primi, mandami il menu e svuota i contorni','cena','giorno'],'victoria',{reader:planReader() as any})
  expect(r.replies[2]).toContain('Riprendo: Svuoto i *Contorni* del Menu da dirmi (ti chiedo quale) (al sì ti chiedo conferma).') // atteso: una parentesi sola, minuscola dopo «Riprendo:»
 },T)
 it.skipIf(!process.env.REV9_RUN)('L3 vocale non capito col piano aperto: manca «Ho sentito: «…»» (regex ancorata a inizio risposta)',async()=>{
  const r=await runConversation([{voice:'togli la caprese e mandami il menu cena'},{voice:'qwerty asdfgh zxcvb'}],'victoria',{reader:planReader() as any})
  expect(r.replies[1]).toMatch(/^Lascio stare[\s\S]*\*Non ho capito\*/);expect(r.replies[1]).not.toContain('Ho sentito') // atteso: «Ho sentito: «qwerty asdfgh zxcvb»»
 },T)
 it.skipIf(!process.env.REV9_RUN)('L4 piano scaduto + «sì»: due titoli («Non ho fatto niente» + «Non c’è niente da confermare»)',async()=>{
  const r=await runConversation([{voice:'togli la caprese e mandami il menu cena'},{wait:11},'sì'],'victoria',{reader:planReader() as any})
  expect(r.replies[1]).toMatch(/^\*Non ho fatto niente\*[\s\S]*\*Non c’è niente da confermare\*/) // atteso: solo il primo blocco
 },T)
 it.skipIf(!process.env.REV9_RUN)('L5 la nota «domanda scaduta» va DOPO la riga d’azione («Rispondi col nome del Menu.»)',async()=>{
  const r=await runConversation(['svuota i primi e mandami il menu',{wait:11},'svuota i contorni'],'victoria',{reader:planReader() as any})
  expect(r.replies[1]).toMatch(/Rispondi col nome del Menu\.\n\nLa domanda su «il PDF del menu» che ti avevo promesso è scaduta/) // atteso: nota prima della domanda (addNote)
 },T)
 it.skipIf(!process.env.REV9_RUN)('L6 «è» al posto di «e» fra due comandi non taglia (le regole non leggono, decide il modello)',()=>{
  expect(segment('togli la caprese è mandami il menu cena')).toEqual(['togli la caprese è mandami il menu cena']) // atteso: ['togli la caprese','mandami il menu cena'] quando dopo «è» c'è un verbo di comando
 })
})
