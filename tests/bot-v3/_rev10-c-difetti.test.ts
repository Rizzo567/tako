// rev10-c (07/11) — revisore avversario v3: difetti RIPRODOTTI. Ogni test è rosso sul codice attuale con l'attesa giusta per il ristoratore.
import {afterAll,describe,expect,it,vi} from 'vitest'
import {readFileSync} from 'node:fs'
vi.hoisted(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-07T16:00:00Z'))})
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
import {closeHarness} from '../eval/route-harness.js'
import {runConversation} from '../../apps/server/src/bot-v3/harness.js'
import {RENAME_DASHBOARD} from '../../apps/server/src/bot-v2/replies.js'
afterAll(()=>closeHarness())
const PF=()=>JSON.parse(readFileSync(new URL('../fixtures/portofranco-1106.json',import.meta.url),'utf8'))
const items=(w:any)=>{const o:Record<string,any>={};for(const m of w.menus)for(const s of m.sections)for(const i of s.items)o[m.name+' › '+s.name+' › '+i.name]={price:i.price,available:i.available!==false,hidden:!!i.hidden};return o}
const raw=(w:any,menu:string,name:string)=>w.menus.find((m:any)=>m.name===menu).sections.flatMap((s:any)=>s.items).find((i:any)=>i.name===name)
const V=(m:string)=>({voice:m})

describe('rev10-c BLOCCANTI — rinomina che scrive cose non chieste',()=>{
 it('B1: «rinomina gli arrosticini in onion rings» (onion rings già in carta) cambia il prezzo delle ONION RINGS 5→7,5',async()=>{
  const r=await runConversation(['rinomina gli arrosticini in onion rings'],PF()),w=items(r.menus[1])
  // giusto: nessuna scrittura (o una domanda): un altro piatto non cambia prezzo, gli arrosticini non spariscono
  expect(w['CENA › STARTERS › ONION RINGS']!.price).toBe(5);expect(w['CENA › STARTERS › ARROSTICINI']).toBeDefined()})
 it('B1-bis: «la caprese si chiama bruschetta» porta la Bruschetta da 6 a 10 € e toglie la Caprese',async()=>{
  const r=await runConversation(['la caprese si chiama bruschetta'],'victoria'),w=items(r.menus[1])
  expect(w['Alla carta › Antipasti di terra › Bruschetta']!.price).toBe(6);expect(w['Alla carta › Antipasti di terra › Caprese']).toBeDefined()})
 it('B2: «rinomina la meringa con cioccolata calda in meringa al cioccolato» toglie la MERINGA (piatto sbagliato) e crea «Cioccolata calda in meringa al cioccolato»',async()=>{
  const r=await runConversation(['rinomina la meringa con cioccolata calda in meringa al cioccolato'],'victoria'),w=items(r.menus[1])
  expect(w['Alla carta › Dolci › Meringa']).toBeDefined()
  expect(Object.keys(w).filter(k=>/in meringa/i.test(k))).toEqual([])})
 it('B2-bis (PortoFranco): «rinomina fish and chips con doppio filetto in fish and chips doppio» toglie FISH AND CHIPS (l’altro piatto)',async()=>{
  const r=await runConversation(['rinomina fish and chips con doppio filetto in fish and chips doppio'],PF()),w=items(r.menus[1])
  expect(w['CENA › MEAT & FISH › FISH AND CHIPS']).toBeDefined();expect(Object.keys(w).filter(k=>/Doppio filetto in/i.test(k))).toEqual([])})
})

describe('rev10-c ALTI',()=>{
 it('A1: la rinomina butta descrizione, traduzioni e posizione del piatto (ARROSTICINI di PortoFranco)',async()=>{
  const pf=PF(),before=raw(pf,'CENA','ARROSTICINI')
  const r=await runConversation(['rinomina gli arrosticini in arrosticini di agnello'],pf),after=raw(r.menus[1],'CENA','Arrosticini di agnello')
  expect(after).toBeDefined();expect(after.description).toBe(before.description)
  const sec=(w:any)=>w.menus.find((m:any)=>m.name==='CENA').sections.find((s:any)=>s.name==='STARTERS').items.map((i:any)=>i.name)
  expect(sec(r.menus[1])[0]).toBe('Arrosticini di agnello')}) // era il primo degli STARTERS, finisce in fondo
 it('A1-bis: rinominare un piatto FINITO lo rimette disponibile senza che nessuno l’abbia chiesto',async()=>{
  const r=await runConversation(['la margherita è finita','rinomina la margherita in margherita dop'],'victoria')
  expect(items(r.menus[2])['Alla carta › Pizze e calzoni › Margherita dop']!.available).toBe(false)})
 it('A2: rinomina di un PIATTO che le regole non fanno → «I nomi dei Menu e dei sottomenu si cambiano dalla dashboard: qui cambio solo i piatti» (fuorviante)',async()=>{
  const r=await runConversation(['rinomina il pulled pork in pulled pork bbq','rinomina gli arrosticini in arrosticini di agnello a 8','rinomina la caprese in caprese di bufala e mettila a 12'],PF())
  // pulled pork è in CENA e in PRANZO: giusto chiedere quale; col prezzo: farlo o spiegare come; mai la risposta sui Menu
  for(const x of r.replies)expect(x).not.toBe(RENAME_DASHBOARD)})
 it('A3: a voce «togli il negroni svuota le pinse» → il piano promette «Svuoto le PINSE del Menu DRINKS»; al «sì» «Sottomenu non trovato» (lo scritto chiede CENA o PRANZO)',async()=>{
  const r=await runConversation([V('togli il negroni svuota le pinse'),'sì'],PF())
  expect(r.replies[0]).not.toMatch(/PINSE\* del Menu \*DRINKS/);expect(r.replies[1]).not.toContain('Sottomenu non trovato')})
 it('A3-bis: a voce «il negroni a 8 nelle pinse metti la bufala a 12» → «Nei PINSE del Menu DRINKS aggiungo…», al sì non la mette',async()=>{
  const r=await runConversation([V('il negroni a 8 nelle pinse metti la bufala a 12'),'sì'],PF())
  expect(r.replies[0]).not.toMatch(/Menu \*DRINKS\* aggiungo/);expect(r.replies[1]).not.toContain('non c’è il sottomenu *PINSE*')})
 it('A4: «1 e 3» / «fai la 1 e la 3» al piano numerato buttano via il piano («Lascio stare… Non ho capito»)',async()=>{
  for(const ans of ['1 e 3','fai la 1 e la 3','la 1 e la 3']){
   const r=await runConversation([V('togli gli arrosticini togli le onion rings mandami il menu'),ans],PF())
   expect(r.replies[1],ans).not.toContain('Lascio stare');expect(r.states[1]!.kind,ans).toBe('ask_plan')}})
})

describe('rev10-c MEDI',()=>{
 it('M1: a voce «rinomina la caprese in caprese di bufala la caprese di bufala a 12» → «"caprese di bufala" non c’è in carta: questa parte non la faccio»; al sì resta a 10',async()=>{
  const r=await runConversation([V('rinomina la caprese in caprese di bufala la caprese di bufala a 12'),'sì'],'victoria')
  expect(r.replies[0]).not.toContain('non c’è in carta');expect(items(r.menus[2])['Alla carta › Antipasti di terra › Caprese di bufala']!.price).toBe(12)})
 it('M2: «Riprendo» dopo una scrittura: «Questa parte non l’ho fatta.: rispondi col numero» (frase rotta)',async()=>{
  const r=await runConversation(['il pulled pork a 15','togli gli arrosticini e mandami il menu'],PF())
  expect(r.replies[1]).toContain('Quale *Pulled pork*');expect(r.replies[1]).not.toContain('.:')})
 it('M3: piano a voce con «svuota» + PDF: al sì «Attenzione: non li ho ancora scritti. Sono i piatti che mi hai mandato prima» (falso: non ha mandato piatti)',async()=>{
  const r=await runConversation([V('togli la caprese svuota i contorni mandami il menu'),'sì'],'victoria')
  expect(r.replies[1]).toContain('Vuoi eliminare');expect(r.replies[1]).not.toContain('mi hai mandato prima')})
 it('M4: «Non ho capito» parla del Menu PRANZO quando il messaggio è sul piatto («il pulled pork del pranzo mettilo in evidenza»)',async()=>{
  const r=await runConversation(['il pulled pork del pranzo mettilo in evidenza'],PF())
  expect(r.replies[0]).toContain('Non ho capito');expect(r.replies[0]).toContain('PULLED PORK')})
})
