// Revisione 06/11 (lotto «motore v2»): i difetti dei revisori 6 (PortoFranco), 7 (Haiku), 8 (ciclo) e 9 (codice) che stanno nel motore,
// nel lettore e nei testi del v2. Ogni prova riproduce la conversazione del revisore (menu vero di PortoFranco o Victoria) e fallirebbe col codice di prima.
// Webhook vero, DB finto, lettore solo regole (FakeReader), nessuna rete.
import {afterAll,describe,expect,it,vi} from 'vitest'
vi.hoisted(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-06T11:00:00Z'))})
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
import {readFileSync} from 'node:fs'
import {closeHarness} from '../eval/route-harness.js'
import {runConversation} from '../../apps/server/src/bot-v2/harness.js'
import {readRules} from '../../apps/server/src/bot-v2/reader.js'
import {step} from '../../apps/server/src/bot-v2/engine.js'
import type {Snapshot,State} from '../../apps/server/src/bot-v2/types.js'
afterAll(()=>closeHarness())

const PF=JSON.parse(readFileSync(new URL('../fixtures/portofranco-1106.json',import.meta.url),'utf8'))
const pf=()=>structuredClone(PF)
/** piatti di un sottomenu: [{name,price,available,hidden}] */
const sec=(w:any,menu:string,s:string):any[]=>w.menus.find((m:any)=>m.name===menu)?.sections.find((x:any)=>x.name===s)?.items??[]
const one=(w:any,menu:string,s:string,name:string)=>sec(w,menu,s).filter((i:any)=>i.name===name)
const it1=(w:any,menu:string,s:string,name:string)=>{const xs=one(w,menu,s,name);expect(xs,menu+' › '+s+' › '+name).toHaveLength(1);return xs[0]}
const IDLE:State={kind:'idle'}
/** snapshot del lettore (come il route) sul menu di PortoFranco o di Victoria */
function snapOf(menus:any[]):Snapshot{const ms:any[]=[],ss:any[]=[],is:any[]=[]
 for(const m of menus){ms.push({id:m.id,name:m.name,pricing:m.pricing==='fisso'?'fisso':'carta',formulas:m.formulas??[]})
  for(const s of m.sections){ss.push({id:s.id,name:s.name,menu:m.name});for(const i of s.items)is.push({id:i.id,name:i.name,price:i.price,available:i.available!==false,hidden:!!i.hidden,menu:m.name,section:s.name,sectionId:s.id})}}
 return{menus:ms,sections:ss,items:is,history:[],now:Date.parse('2026-11-06T11:00:00Z'),lexicon:null}}
const VIC=JSON.parse(readFileSync(new URL('../fixtures/victoria-struttura-1029.json',import.meta.url),'utf8')) as any[]
function victoriaSnap():Snapshot{let n=0;const id=(p:string)=>p+'-'+(++n)
 return snapOf(VIC.map(m=>({id:id('m'),name:m.name,pricing:m.pricing,formulas:(m.formulas??[]).map((f:any)=>({name:f.name,price:f.price})),sections:m.sections.map((s:any)=>({id:id('s'),name:s.name,items:s.items.map(([nm,price]:[string,number])=>({id:id('i'),name:nm,price}))}))})))}
const body=(i:any)=>{if(!i)return i;const {confidence:_c,source:_s,...rest}=i;return rest}

describe('rev. 6 bloccanti (PortoFranco)',()=>{
 it('1 · B1 «nei desserts [metti] il tiramisù a 6» con TIRAMISÙ già lì = cambio di prezzo / «già in carta», mai un doppione',async()=>{
  const r=await runConversation(['nei desserts il tiramisù a 6','nei desserts metti il tiramisù a 6','negli starters metti gli arrosticini a 8 e le onion rings a 5,5','il tiramisù a 7'],pf())
  expect(it1(r.menus[1],'CENA','DESSERTS','TIRAMISÙ').price).toBe(6);expect(sec(r.menus[1],'CENA','DESSERTS').filter((i:any)=>/tiramis/i.test(i.name))).toHaveLength(1)
  expect(r.replies[0]).toContain('*TIRAMISÙ*: ora costa 6,00 €')
  expect(r.replies[1]).toContain('Già in carta');expect(JSON.stringify(r.menus[2])).toBe(JSON.stringify(r.menus[1]))
  expect(it1(r.menus[3],'CENA','STARTERS','ARROSTICINI').price).toBe(8);expect(it1(r.menus[3],'CENA','STARTERS','ONION RINGS').price).toBe(5.5);expect(sec(r.menus[3],'CENA','STARTERS')).toHaveLength(12)
  expect(it1(r.menus[4],'CENA','DESSERTS','TIRAMISÙ').price).toBe(7)})
 it('2 · B2 catena «A che prezzo metto…?»: un messaggio che non risponde si esegue, la domanda di adesso si ripete, nessun piatto perso',async()=>{
  const r=await runConversation(['nei dolci metti panna cotta, cannolo','mandami il menu cena','5','6'],'victoria')
  expect(r.replies[1]).toContain('PDF');expect(r.replies[1]).toContain('A che prezzo metto *Panna cotta*')
  expect(it1(r.menus[3],'Alla carta','Dolci','Panna cotta').price).toBe(5);expect(r.replies[2]).toContain('A che prezzo metto *Cannolo*')
  expect(it1(r.menus[4],'Alla carta','Dolci','Cannolo').price).toBe(6)})
 it('3 · B4 «la sprite a 4» / «la sprite è finita» (SPRITZ a una lettera): «Intendi *SPRITZ*?», niente scritto da solo',async()=>{
  const r=await runConversation(['la sprite a 4','sì','la sprite è finita'],pf())
  expect(r.replies[0]).toContain('Intendi *SPRITZ*');expect(JSON.stringify(r.menus[1])).toBe(JSON.stringify(r.menus[0]))
  expect(it1(r.menus[2],'DRINKS','COCKTAILS','SPRITZ').price).toBe(4)
  expect(r.replies[2]).toContain('Intendi *SPRITZ*');expect(it1(r.menus[3],'DRINKS','COCKTAILS','SPRITZ').available).not.toBe(false)})
 it('4 · B5 «togli la classica» → «rimettila»: torna la CLASSICA della Cena, la nascosta del Pranzo resta nascosta',async()=>{
  const r=await runConversation(['togli la classica','rimettila'],pf())
  expect(one(r.menus[1],'CENA','PINSE','CLASSICA')).toHaveLength(0)
  expect(it1(r.menus[2],'CENA','PINSE','CLASSICA').price).toBe(9.5);expect(it1(r.menus[2],'MENU PRANZO','PINSE','CLASSICA').hidden).toBe(true)})
 it('5 · B6 «nel pranzo la caesar salad di gamberi a 12» = prezzo della Caesar del pranzo, non «Tolgo le 4 insalate, metto Gamberi»',async()=>{
  const r=await runConversation(['nel pranzo la caesar salad di gamberi a 12'],pf())
  const s=sec(r.menus[1],'MENU PRANZO','SALAD');expect(s).toHaveLength(4);expect(s.find((i:any)=>/^CAESAR SALAD DI GAMBERI/.test(i.name)).price).toBe(12)
  expect(r.replies[0]).not.toContain('Tolgo')})
 it('6 · B7 «nei desserts metti la crostata a 5 e la panna cotta a 4» = due piatti',async()=>{
  const r=await runConversation(['nei desserts metti la crostata a 5 e la panna cotta a 4'],pf())
  expect(it1(r.menus[1],'CENA','DESSERTS','Crostata').price).toBe(5);expect(it1(r.menus[1],'CENA','DESSERTS','Panna cotta').price).toBe(4)})
 it('7 · B8 «Quale X? 1. CENA 2. PRANZO» non sposta il Menu di contesto: il togli dopo chiede, non toglie il piatto della Cena',async()=>{
  const r=await runConversation(['il pulled pork è finito','togli il chicken burger'],pf())
  expect(r.replies[0]).toContain('Quale *Pulled pork*');expect(r.replies[1]).toContain('Quale *Chicken burger*')
  expect(one(r.menus[2],'CENA','BURGER','CHICKEN BURGER')).toHaveLength(1)})
})

describe('rev. 6 alti (PortoFranco)',()=>{
 it('8 · A1 il Menu di contesto vale per prezzo e finito, e la risposta dice il Menu',async()=>{
  const r=await runConversation(['nel menu pranzo il pulled pork è finito','il chicken burger a 14','il doppio cheese burger è finito'],pf())
  expect(it1(r.menus[2],'MENU PRANZO','BURGER & SANDWICH','CHICKEN BURGER').price).toBe(14);expect(it1(r.menus[2],'CENA','BURGER','CHICKEN BURGER').price).toBe(14)
  expect(r.replies[1]).toContain('(MENU PRANZO › BURGER & SANDWICH)');expect(r.replies[1]).not.toContain('riscrivimi il nome intero')
  expect(it1(r.menus[3],'MENU PRANZO','BURGER & SANDWICH','DOPPIO CHEESE BURGER').available).toBe(false);expect(it1(r.menus[3],'CENA','BURGER','DOPPIO CHEESE BURGER').available).not.toBe(false)})
 it('9 · A2 «Quale X?» per i prezzi: numero, «tutti», «della cena», «quello degli starters»',async()=>{
  const a=await runConversation(['il pink a 6','tutti'],pf())
  expect(a.replies[0]).toContain('Quale *Pink* metto a 6 €?');expect(a.replies[0]).toContain('rispondi col numero, oppure *tutti*');expect(a.states[0]!.kind).toBe('ask_dish')
  expect(it1(a.menus[2],'CENA','Antipasti','Pink').price).toBe(6);expect(it1(a.menus[2],'CENA','TACOZ','PINK').price).toBe(6);expect(it1(a.menus[2],'CENA','TACOZ','Pink').price).toBe(6)
  const b=await runConversation(['il pulled pork a 14,5','della cena'],pf())
  expect(it1(b.menus[2],'CENA','BURGER','PULLED PORK').price).toBe(14.5);expect(it1(b.menus[2],'MENU PRANZO','BURGER & SANDWICH','PULLED PORK').price).toBe(13.5)
  const c=await runConversation(['l hummus a 6,5','quello degli starters'],pf())
  expect(it1(c.menus[2],'CENA','STARTERS','HUMMUS').price).toBe(6.5);expect(it1(c.menus[2],'CENA','Antipasti','Hummus').price).toBe(4.5)})
 it('10 · A3 il nome esatto vince sulla radice: FRESCA (non i Fresco), VEGAN (non VEGANA)',async()=>{
  const r=await runConversation(['la fresca a 15','togli il vegan'],pf())
  expect(it1(r.menus[1],'CENA','PIZZERIA','FRESCA').price).toBe(15);expect(it1(r.menus[1],'CENA','Antipasti','Fresco').price).toBe(6)
  expect(one(r.menus[2],'CENA','BURGER','VEGAN')).toHaveLength(0);expect(one(r.menus[2],'CENA','PIZZERIA','VEGANA')).toHaveLength(1)})
 it('11 · A4 sottomenu tutto a 0 € → il piatto nuovo nasce a 0; alla domanda del prezzo «0» e «senza prezzo» valgono',async()=>{
  const a=await runConversation(['nel menu pranzo nei primi metti pasta e patate'],pf())
  expect(it1(a.menus[1],'MENU PRANZO','Primi','Pasta e patate').price).toBe(0);expect(a.states[0]!.kind).toBe('idle')
  const b=await runConversation(['nei dolci metti panna cotta','0','nei dolci metti cannolo','senza prezzo'],'victoria')
  expect(it1(b.menus[2],'Alla carta','Dolci','Panna cotta').price).toBe(0);expect(it1(b.menus[4],'Alla carta','Dolci','Cannolo').price).toBe(0)})
 it('12 · A5 piatti che si chiamano «Menu …»: prezzo del piatto, mai «quale Menu?» vuoto; «togli il menù primo + secondo» toglie il piatto',async()=>{
  const r=await runConversation(['il menu completo a 16','nel menu pranzo togli il menù primo + secondo'],pf())
  expect(it1(r.menus[1],'MENU PRANZO','Formule','Menu Completo').price).toBe(16);expect(r.states[0]!.kind).toBe('idle');expect(r.replies[0]).not.toMatch(/^\?/)
  expect(one(r.menus[2],'MENU PRANZO','MENU DEL GIORNO','menù primo + secondo')).toHaveLength(0);expect(sec(r.menus[2],'MENU PRANZO','Primi')).toHaveLength(2)
  expect(r.replies[1]).not.toContain('svuotare')})
 it('13 · A6 «rimetti X» su un piatto finito → disponibile; su un piatto in carta → «è già in carta», mai «inserisci X»',async()=>{
  const r=await runConversation(['la margherita è finita','rimetti la margherita','rimetti il pittsburgh'],pf())
  expect(it1(r.menus[2],'CENA','PIZZE CLASSICHE','Margherita').available).not.toBe(false)
  expect(r.replies[2]).toContain('È già in carta');expect(r.replies[1]+r.replies[2]).not.toContain('inserisci')})
 it('14 · A11 «sono finiti i churros, l apple pie e la mini sacher» = tre finiti; con un nome che non c’è non dice «*A, B e C* non c’è»',async()=>{
  const r=await runConversation(['sono finiti i churros, l apple pie e la mini sacher','sono finiti i churros, le ciambelle e la mini sacher'],pf())
  for(const n of ['CHURROS','APPLE PIE','Mini Sacher'])expect(it1(r.menus[1],'CENA','DESSERTS',n).available).toBe(false)
  expect(r.replies[1]).not.toContain('non c’è nel menu');expect(JSON.stringify(r.menus[2])).toBe(JSON.stringify(r.menus[1]))})
 it('15 · A12 / 24 «nei dolci» e «nei dessert» = il sottomenu DESSERTS, mai «Non trovo questo Menu»',async()=>{
  const r=await runConversation(['nei dolci metti la crostata a 5','nei dessert metti il cannolo a 4'],pf())
  expect(r.replies[0]).not.toContain('Non trovo questo Menu');expect(it1(r.menus[1],'CENA','DESSERTS','Crostata').price).toBe(5)
  expect(it1(r.menus[2],'CENA','DESSERTS','Cannolo').price).toBe(4)})
})

describe('rev. 8 / rev. 9',()=>{
 it('16 · rev. 8 A11 lo stesso elenco con prezzi mandato due volte nel Menu alla carta: «già in carta», nessun doppione',async()=>{
  const r=await runConversation(['nei dolci metti tiramisù a 5','nei dolci metti tiramisù a 5'],'victoria')
  expect(one(r.menus[2],'Alla carta','Dolci','Tiramisù')).toHaveLength(1);expect(r.replies[1]).toContain('Già in carta')})
 it('17 · rev. 8 B1 «rimetti X» dopo una scrittura mista (recent.mixed) o dopo un prezzo: rimette solo X, mai l’«annulla» intero',async()=>{
  const r=await runConversation(['togli la caprese','la bruschetta a 7','rimetti la caprese'],'victoria')
  expect(it1(r.menus[3],'Alla carta','Antipasti di terra','Caprese').price).toBe(10);expect(it1(r.menus[3],'Alla carta','Antipasti di terra','Bruschetta').price).toBe(7)
  // motore puro: l'ultima scrittura (un piano: togli + prezzo) ha `mixed` → niente scorciatoia «annulla»
  const S=victoriaSnap(),cap=S.items.find(i=>i.name==='Caprese')!,now=S.now
  const snap:Snapshot={...S,items:S.items.filter(i=>i.id!==cap.id),lastWriteAt:now-1000,recent:{removed:[{name:'Caprese',secId:cap.sectionId!,menuId:S.menus.find(m=>m.name==='Alla carta')!.id,price:10}],created:[],at:now-1000,mixed:true}}
  const out=step(IDLE,{kind:'restore',menu:null,names:['caprese'],confidence:1,source:'rules'},snap)
  expect(out.undo).toBeUndefined();expect(out.actions.some(a=>a.kind==='create'&&(a as any).name==='Caprese')).toBe(true)
  const plainUndo=step(IDLE,{kind:'restore',menu:null,names:['caprese'],confidence:1,source:'rules'},{...snap,recent:{...snap.recent!,mixed:undefined}})
  expect(plainUndo.undo).toBe(true)})
 it('18 · rev. 9 M3 «crea il menu di natale con primi e secondi alla carta»: sottomenu Primi e Secondi, alla carta',()=>{
  expect(body(readRules('crea il menu di natale con primi e secondi alla carta',victoriaSnap(),IDLE))).toMatchObject({kind:'create_menu',name:'Menu di Natale',sections:['Primi','Secondi'],carta:true})})
 it('19 · rev. 9 M2 «menù» con l’accento: «pubblica il menù cena ai clienti», «chiamalo menù festa» = «Menu Festa»',async()=>{
  const S=victoriaSnap();expect(body(readRules('pubblica il menù cena ai clienti',S,IDLE))).toMatchObject({kind:'menu_visible',value:true})
  const r=await runConversation(['crea il menu di natale con primi e secondi alla carta','chiamalo menù festa','sì'],'victoria')
  expect(r.replies[1]).toContain('*Creo il Menu Festa*');expect(r.menus[3].menus.some((m:any)=>m.name==='Menu Festa')).toBe(true)})
})

describe('rev. 7 (Haiku) e aggiunte',()=>{
 it('20 · rev. 7 A4 «quanto costa il wagyu?» e «cosa c’è nei desserts» rispondono col prezzo',async()=>{
  const r=await runConversation(['quanto costa il wagyu?','cosa c’è nei desserts'],pf())
  expect(r.replies[0]).toContain('*WAGYU* 20 €');expect(r.replies[1]).toContain('TIRAMISÙ 5 €')
  expect(readRules('quanto costa il wifi',snapOf(PF.menus),IDLE)).toBeNull()})
 it('21 · rev. 7 B3 nomi generici, verbi, prezzi in lettere, «negli amari»: le regole non leggono (decide il modello), mai «Primo (nuovo)»',async()=>{
  const S=victoriaSnap()
  for(const t of ['metti un primo al menu giorno: risotto ai funghi','oggi abbiamo il pesce spada mettilo nei secondi di pesce a 18','fai tu metti quello che ti sembra meglio nei dolci','nei dolci metti il rum a 5 negli amari','nei secondi metti i nachos cheddar a nove'])expect(readRules(t,S,IDLE),t).toBeNull()
  const r=await runConversation(['metti un primo al menu giorno: risotto ai funghi'],'victoria')
  expect(JSON.stringify(r.menus[1])).toBe(JSON.stringify(r.menus[0]))})
 it('22 · rev. 6 A13 / rev. 7 M4 «la pizza margherita è finita», «togli la pinsa classica»: la parola del genere non fa parte del nome',async()=>{
  const r=await runConversation(['la pizza margherita è finita','togli la pinsa classica'],pf())
  expect(it1(r.menus[1],'CENA','PIZZE CLASSICHE','Margherita').available).toBe(false)
  expect(one(r.menus[2],'CENA','PINSE','CLASSICA')).toHaveLength(0)})
 it('23 · rev. 7 M9 «il pdf delle bevande», «mandami il menu del bere» = PDF del Menu DRINKS',()=>{
  const S=snapOf(PF.menus),d=S.menus.find(m=>m.name==='DRINKS')!.id
  for(const t of ['il pdf delle bevande','mandami il menu del bere','il menu delle bevande'])expect(body(readRules(t,S,IDLE)),t).toEqual({kind:'pdf',menu:{id:d}})})
 it('25 · rev. 8 M6 «Come lo facciamo?» + «4» = si ripete la domanda (mai un prezzo unico di 4 €); «la terza» = alla carta',async()=>{
  const r=await runConversation(['crea il menu degustazione','4','la terza'],'victoria')
  expect(r.states[1]!.kind).toBe('ask_create');expect(r.replies[1]).toContain('Come lo facciamo');expect(r.replies[1]).not.toContain('4 €')
  expect(r.replies[2]).toContain('Con quali sottomenu')})
})
