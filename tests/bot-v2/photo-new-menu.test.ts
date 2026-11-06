// 06/11 (decisione Manuel): foto del foglio con un TITOLO che non è un Menu del locale («Menu di Natale») → il bot offre di crearlo nuovo coi piatti
// letti («nuovo»), con la struttura dedotta dal foglio (prezzi sotto ai piatti = alla carta; «Completo 45» = opzioni; prezzo nel titolo = prezzo unico;
// niente prezzi = la domanda a numeri di v244). Conferma sempre prima di scrivere; «giorno»/«cena» riscrivono quel Menu come prima.
// Webhook vero, DB finto, Opus finto, lettore delle frasi a regole.
import {afterAll,describe,expect,it,vi} from 'vitest'
import {readFileSync} from 'node:fs'
vi.hoisted(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-06T15:00:00Z'))})
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
vi.mock('../../apps/server/src/lib/image-store.ts',()=>({passthroughImage:(b:Buffer)=>b,downscaleOversizedImage:async(b:Buffer)=>b,saveImageBuffer:async()=>({url:'/uploads/26050ecd-2e55-4057-a4c5-bff2b449cd47/finto.jpg'})}))
import {closeHarness} from '../eval/route-harness.js'
import {runConversation} from '../../apps/server/src/bot-v2/harness.js'
import {PHOTO_NEW_EXPIRED} from '../../apps/server/src/bot-v2/replies.js'
afterAll(()=>closeHarness())
const JPG=new Uint8Array(readFileSync(new URL('../fixtures/foto-foglio-320.jpg',import.meta.url)))
const P=(caption='')=>({photo:{caption,bytes:JPG}})
const opus=(sheet:unknown)=>{const calls:any[]=[];return{calls,handler:async(_u:string,init:any)=>{const b=JSON.parse(init.body)
 if(b.model!=='claude-opus-5-5')return new Response(JSON.stringify({error:{message:'test: solo Opus'}}),{status:503,headers:{'content-type':'application/json'}})
 calls.push(b);return new Response(JSON.stringify({type:'message',stop_reason:'end_turn',usage:{input_tokens:1,output_tokens:1},content:[{type:'text',text:JSON.stringify(sheet)}]}),{status:200,headers:{'content-type':'application/json'}})}}}
type D=[string,number|null]
const sheet=(title:string|null,secs:[string,D[]][],o:{menu_prices?:{label:string|null,price:number}[],doubts?:string[]}={})=>({is_menu:true,title,doubts:o.doubts??[],menu_prices:o.menu_prices??[],sections:secs.map(([name,d])=>({name,dishes:d.map(([n,price])=>({name:n,price}))}))})
const CARTA=sheet('Menu di Natale',[['Antipasti',[['Tagliere di Natale',14],['Insalata di mare',12]]],['Primi',[['Lasagne',12],['Tortellini in brodo',11],['Risotto allo zafferano',null]]]])
const NOPRICE=sheet('Menu di Natale',[['Antipasti',[['Tagliere di Natale',null]]],['Primi',[['Lasagne',null],['Tortellini in brodo',null]]],['Secondi',[['Arrosto',null]]]])
const M=(w:any,name:string)=>w.menus.find((m:any)=>m.name===name)
const secs=(w:any,menu:string)=>M(w,menu).sections.map((s:any)=>[s.name,s.items.map((i:any)=>i.name+':'+i.price)])
const others=(w:any,except:string)=>JSON.stringify(w.menus.filter((m:any)=>m.name!==except).map((m:any)=>[m.name,m.pricing,m.sections.map((s:any)=>[s.name,s.items.map((i:any)=>i.name+':'+i.price)])]))

describe('foto col titolo nuovo → Menu nuovo (v2)',()=>{
 it('prezzi sotto ai piatti: «nuovo» → conferma alla carta coi sottomenu del foglio → «sì» crea il Menu nascosto coi piatti e i prezzi; senza prezzo detto',async()=>{
  const o=opus(CARTA),r=await runConversation([P(),'nuovo','sì'],'victoria',{anthropic:o.handler})
  expect(o.calls).toHaveLength(1)
  // 06/11 sera (Manuel): conferma UNICA: il riepilogo arriva con la foto; «nuovo» lo ripete, «sì» crea
  expect(r.replies[0]).toContain('Il titolo è «Menu di Natale», ma qui non c\'è un Menu con quel nome: lo creo nuovo.');expect(r.replies[0]).toContain('*Creo il Menu di Natale*');expect(r.replies[0]).toContain('Ci metto subito i 5 piatti letti dal foglio.');expect(r.replies[0]).toContain('rispondi «giorno», «cena» o «alla carta».')
  expect(M(r.menus[1],'Menu di Natale')).toBeFalsy()
  expect(r.replies[1]).toContain('*Creo il Menu di Natale*');expect(r.replies[1]).toContain('Sottomenu: Antipasti e Primi.');expect(r.replies[1]).toContain('Alla carta');expect(r.replies[1]).toContain('Ci metto subito i 5 piatti letti dal foglio.\n\nVa bene?')
  expect(M(r.menus[2],'Menu di Natale')).toBeFalsy()
  const w=r.menus[3],m=M(w,'Menu di Natale');expect(m).toBeTruthy();expect(m.active).toBe(false);expect(m.pricing).not.toBe('fisso')
  expect(secs(w,'Menu di Natale')).toEqual([['Antipasti',['Tagliere di Natale:14','Insalata di mare:12']],['Primi',['Lasagne:12','Tortellini in brodo:11']]])
  expect(others(w,'Menu di Natale')).toBe(others(r.menus[0],'Menu di Natale'))
  expect(r.replies[2]).toContain('*Menu di Natale creato*');expect(r.replies[2]).toContain('*Dal foglio ho messo:*\n\n*Antipasti*\n• Tagliere di Natale 14 €\n• Insalata di mare 12 €\n\n*Primi*\n• Lasagne 12 €\n• Tortellini in brodo 11 €')
  expect(r.replies[2]).toContain('*Senza prezzo, non messi:*\n• Risotto allo zafferano');expect(r.replies[2]).not.toContain('Ora scrivimi i piatti');expect(r.replies[2]).toContain('«elimina il Menu di Natale»')
  expect(r.states[2]!.kind).toBe('idle')})
 it('prezzi del menu sul foglio («45», «Solo primo 20») → opzioni a prezzo fisso, piatti senza prezzo',async()=>{
  const o=opus(sheet('Menu di Natale',[['Primi',[['Lasagne',null]]],['Secondi',[['Arrosto',null]]]],{menu_prices:[{label:null,price:45},{label:'Solo primo',price:20}]}))
  const r=await runConversation([P(),'nuovo','sì'],'victoria',{anthropic:o.handler})
  expect(r.replies[1]).toContain('*Completo* 45 €');expect(r.replies[1]).toContain('*Solo primo* 20 €');expect(r.replies[1]).not.toContain('Come lo facciamo')
  const m=M(r.menus[3],'Menu di Natale');expect(m.pricing).toBe('fisso');expect(m.formulas.map((f:any)=>[f.name,f.price])).toEqual([['Completo',45],['Solo primo',20]])
  expect(secs(r.menus[3],'Menu di Natale')).toEqual([['Primi',['Lasagne:0']],['Secondi',['Arrosto:0']]]);expect(r.replies[2]).toContain('• Lasagne\n');expect(r.replies[2]).not.toContain('Lasagne 0')})
 it('senza prezzi: «nuovo» → «Come lo facciamo?» → «2» copia le opzioni del Menu Giorno ma tiene i sottomenu del foglio; «come il menu giorno» qui NON riscrive il Menu Giorno',async()=>{
  const o=opus(NOPRICE),r=await runConversation([P(),'nuovo','come il menu giorno','sì'],'victoria',{anthropic:o.handler})
  expect(r.replies[1]).toContain('*Creo il Menu di Natale*\n\nCome lo facciamo?');expect(r.replies[1]).toContain('2. Come il *Menu Giorno*: Completo 12 €')
  expect(r.states[1]!.kind).toBe('ask_create')
  expect(r.replies[2]).toContain('Sottomenu:\n• Antipasti\n• Primi\n• Secondi');expect(r.replies[2]).toContain('*Completo* 12 €');expect(r.replies[2]).toContain('Ci metto subito i 4 piatti letti dal foglio.')
  expect(others(r.menus[2],'Menu di Natale')).toBe(others(r.menus[0],'Menu di Natale')) // Menu Giorno intatto
  const m=M(r.menus[4],'Menu di Natale');expect(m.pricing).toBe('fisso');expect(m.formulas.map((f:any)=>f.price)).toEqual([12,9,10])
  expect(secs(r.menus[4],'Menu di Natale')).toEqual([['Antipasti',['Tagliere di Natale:0']],['Primi',['Lasagne:0','Tortellini in brodo:0']],['Secondi',['Arrosto:0']]])})
 it('«1» poi la cifra: prezzo unico',async()=>{
  const o=opus(NOPRICE),r=await runConversation([P(),'nuovo','1','45','sì'],'victoria',{anthropic:o.handler})
  expect(r.replies[2]).toContain('Quanto costa il *Menu di Natale* completo?');expect(r.replies[3]).toContain('*Completo* 45 €');expect(r.replies[3]).toContain('Ci metto subito i 4 piatti')
  expect(M(r.menus[5],'Menu di Natale').formulas.map((f:any)=>f.price)).toEqual([45])})
 it('«giorno» alla stessa domanda riscrive il Menu Giorno come prima (nessun Menu nuovo)',async()=>{
  const o=opus(CARTA),r=await runConversation([P(),'giorno'],'victoria',{anthropic:o.handler})
  expect(r.replies[1]).toContain('*Menu Giorno aggiornato dalla foto*');expect(M(r.menus[2],'Menu di Natale')).toBeFalsy()
  expect(secs(r.menus[2],'Menu Giorno').slice(0,2)).toEqual([['Antipasti',['Tagliere di Natale:0','Insalata di mare:0']],['Primi',['Lasagne:12','Tortellini in brodo:11','Risotto allo zafferano:0'].map(x=>x.replace(/:\d+$/,':0'))]])})
 it('il nome del titolo («natale», «crea il menu di natale») vale come «nuovo»',async()=>{
  const o=opus(CARTA),r=await runConversation([P(),'natale','no'],'victoria',{anthropic:o.handler})
  expect(r.replies[1]).toContain('*Creo il Menu di Natale*');expect(r.replies[2]).not.toContain('creato');expect(M(r.menus[3],'Menu di Natale')).toBeFalsy()
  const o2=opus(CARTA),r2=await runConversation([P(),'crea il menu di natale','sì'],'victoria',{anthropic:o2.handler})
  expect(r2.replies[1]).toContain('Ci metto subito i 5 piatti');expect(secs(r2.menus[3],'Menu di Natale')[1]).toEqual(['Primi',['Lasagne:12','Tortellini in brodo:11']])})
 it('«nuovo» dopo 10 minuti: la foto è scaduta, si dice',async()=>{
  const o=opus(CARTA),r=await runConversation([P(),{wait:11},'nuovo'],'victoria',{anthropic:o.handler})
  expect(r.replies[1]).toBe(PHOTO_NEW_EXPIRED);expect(M(r.menus[2],'Menu di Natale')).toBeFalsy()})
 it('prezzo nel titolo («Menu di Natale 45 €») = prezzo unico; «MENÙ DI NATALE 2026» = Menu di Natale; didascalia «ecco il menu di natale» senza titolo',async()=>{
  const o=opus(sheet('Menu di Natale 45 €',[['Primi',[['Lasagne',null]]]])),r=await runConversation([P(),'nuovo'],'victoria',{anthropic:o.handler})
  expect(r.replies[0]).toContain('Il titolo è «Menu di Natale»');expect(r.replies[1]).toContain('*Completo* 45 €')
  const o2=opus(sheet('MENÙ DI NATALE 2026',[['Primi',[['Lasagne',null]]]])),r2=await runConversation([P()],'victoria',{anthropic:o2.handler})
  expect(r2.replies[0]).toContain('Il titolo è «Menu di Natale»')
  const o3=opus(sheet(null,[['Primi',[['Lasagne',12]]]])),r3=await runConversation([P('ecco il menu di natale'),'nuovo'],'victoria',{anthropic:o3.handler})
  expect(r3.replies[0]).toContain('Il titolo è «Menu di Natale»');expect(r3.replies[1]).toContain('*Creo il Menu di Natale*')})
 it('titolo di un Menu che c\'è già: si scrive subito come prima; foglio senza titolo né didascalia: «Per quale Menu è?» senza «nuovo»',async()=>{
  const o=opus(sheet('Menu Giorno',[['Primi',[['Lasagne',null]]]])),r=await runConversation([P()],'victoria',{anthropic:o.handler})
  expect(r.replies[0]).toContain('*Menu Giorno aggiornato dalla foto*');expect(r.replies[0]).not.toContain('nuovo')
  const o2=opus(sheet(null,[['Primi',[['Lasagne',null]]]])),r2=await runConversation([P()],'victoria',{anthropic:o2.handler})
  expect(r2.replies[0]).toContain('Per quale Menu è?');expect(r2.replies[0]).not.toContain('nuovo')
  // titolo generico («Menù di oggi», «MENU FISSO»): non è un Menu nuovo, si chiede quale come prima
  for(const t of ['Menù di oggi','MENU FISSO','Menu della casa']){const o3=opus(sheet(t,[['Primi',[['Lasagne',null]]]])),r3=await runConversation([P()],'victoria',{anthropic:o3.handler});expect(r3.replies[0]).not.toContain('nuovo');expect(r3.replies[0]).toContain('Per quale Menu è?')}})
 it('foglio SENZA titolo: «nuovo» chiede il nome; «crea il menu di natale» lo crea coi piatti del foglio; col titolo, «crea il menu delle feste» usa il nome detto',async()=>{
  const o=opus(sheet(null,[['Primi',[['Lasagne',12],['Tortellini in brodo',11]]]])),r=await runConversation([P(),'nuovo','crea il menu di natale','sì'],'victoria',{anthropic:o.handler})
  expect(r.replies[0]).toContain('Per quale Menu è?');expect(r.replies[1]).toContain('*Il foglio non ha un titolo*');expect(r.replies[2]).toContain('*Creo il Menu di Natale*');expect(r.replies[2]).toContain('Ci metto subito i 2 piatti')
  expect(secs(r.menus[4],'Menu di Natale')).toEqual([['Primi',['Lasagne:12','Tortellini in brodo:11']]])
  const o2=opus(CARTA),r2=await runConversation([P(),'crea il menu delle feste come il menu cena','sì'],'victoria',{anthropic:o2.handler})
  expect(r2.replies[1]).toContain('*Creo il Menu delle Feste*');expect(r2.replies[1]).toContain('*Completo*');expect(r2.replies[1]).toContain('Sottomenu: Antipasti e Primi.');expect(r2.replies[1]).toContain('Ci metto subito i 5 piatti')
  expect(M(r2.menus[3],'Menu delle Feste').pricing).toBe('fisso');expect(secs(r2.menus[3],'Menu delle Feste')).toEqual([['Antipasti',['Tagliere di Natale:0','Insalata di mare:0']],['Primi',['Lasagne:0','Tortellini in brodo:0','Risotto allo zafferano:0']]]);expect(M(r2.menus[3],'Menu di Natale')).toBeFalsy()})
 it('un altro messaggio in mezzo fa decadere il foglio (come prima): «nuovo» dopo non crea nulla',async()=>{
  const o=opus(CARTA),r=await runConversation([P(),'mandami il menu cena','nuovo'],'victoria',{anthropic:o.handler})
  expect(r.replies[1]).toContain('PDF');expect(M(r.menus[3],'Menu di Natale')).toBeFalsy();expect(r.replies[2]).not.toContain('Creo il Menu')})
})
