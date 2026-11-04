// 04/11 (prova avversaria): «togli l'insalata mista» → «Quale? 1. Giorno 2. Cena 3. Alla carta» → «tutti e due» la toglieva da TRE Menu.
// Ora «tutti e due» / «entrambi» vale solo con 2 opzioni; con 3 il bot ripete la domanda dicendo quante sono. «tutti» resta tutti.
// «a/costa/prezzo/da» (o prima di «euro») diventa numero; nello scritto niente cambia. Webhook vero, DB finto, lettore solo regole.
import {afterAll,describe,expect,it,vi} from 'vitest'
vi.hoisted(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-04T13:00:00Z'))})
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
import {closeHarness} from '../eval/route-harness.js'
import {runConversation} from '../../apps/server/src/bot-v2/harness.js'
import {readRules} from '../../apps/server/src/bot-v2/reader.js'
afterAll(()=>closeHarness())
const cont=(w:any)=>w.menus.map((m:any)=>m.sections.filter((s:any)=>s.name==='Contorni').flatMap((s:any)=>s.items.map((i:any)=>i.name)).includes('Insalata mista'))
describe('«tutti e due» con 3 opzioni',()=>{
 it('ripete la domanda («Le possibilità sono 3»), niente tolto; poi «2» toglie solo quella del Menu Cena',async()=>{
  const r=await runConversation(['togli l\'insalata mista','tutti e due','2'],'victoria')
  expect(r.replies[1]).toContain('Le possibilità sono 3');expect(r.replies[1]).toContain('Quale *Insalata mista* tolgo?');expect(r.states[1]!.kind).toBe('ask_dish')
  expect(cont(r.menus[2])).toEqual(cont(r.menus[0]));expect(cont(r.menus[3])).toEqual(cont(r.menus[0]).map((x:boolean,i:number)=>i===1?false:x))})
 it('«entrambi» con 3 opzioni idem; «tutti» le toglie tutte come prima; con 2 opzioni «tutti e due» le toglie entrambe',async()=>{
  const r=await runConversation(['togli l\'insalata mista','entrambi','tutti'],'victoria')
  expect(r.replies[1]).toContain('Le possibilità sono 3');expect(r.replies[2]).toContain('Eliminato: *Insalata mista*')
  expect(cont(r.menus[3]).filter(Boolean)).toEqual([])
  const S:any={menus:[],sections:[],items:[],history:[],now:0,lexicon:null}
  expect(readRules('tutti e due',S,{kind:'ask_dish',text:'{}',word:'x',options:['a','b'],forced:{}})?.kind).toBe('all')
  expect(readRules('tutti e due',S,{kind:'ask_dish',text:'{}',word:'x',options:['a','b','c'],forced:{}})?.kind).toBe('other')
  expect(readRules('tutti e tre',S,{kind:'ask_dish',text:'{}',word:'x',options:['a','b','c'],forced:{}})?.kind).toBe('all')})
})
