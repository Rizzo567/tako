// 04/11 (prova avversaria): alla domanda «Quale *Insalata mista* tolgo? 1. (Menu Giorno › Contorni) 2. (Menu Cena …) 3. (Alla carta …)» la
// risposta col nome del Menu («menu giorno», «quella della cena») mandava il PDF di quel Menu e la domanda si perdeva. Ora sceglie l'opzione.
// «a/costa/prezzo/da» (o prima di «euro») diventa numero; nello scritto niente cambia. Webhook vero, DB finto, lettore solo regole.
import {afterAll,describe,expect,it,vi} from 'vitest'
vi.hoisted(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-04T13:00:00Z'))})
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
import {closeHarness} from '../eval/route-harness.js'
import {runConversation} from '../../apps/server/src/bot-v2/harness.js'
afterAll(()=>closeHarness())
const has=(w:any)=>w.menus.filter((m:any)=>m.sections.some((s:any)=>s.items.some((i:any)=>i.name==='Insalata mista'))).map((m:any)=>m.name)
describe('«Quale X tolgo?» → nome del Menu',()=>{
 for(const [said,gone] of [['menu giorno','Menu Giorno'],['quella della cena','Menu Cena'],['quello del pranzo','Menu Giorno'],['alla carta','Alla carta']] as const)
  it(`«${said}» toglie quella del ${gone}, niente PDF`,async()=>{
   const r=await runConversation(['togli l\'insalata mista',said],'victoria')
   expect(r.replies[1]).not.toContain('PDF');expect(r.replies[1]).toContain('Eliminato: *Insalata mista*')
   expect(has(r.menus[2])).toEqual(has(r.menus[0]).filter((n:string)=>n!==gone))})
 it('un comando vero («mandami il menu cena») resta un comando: la domanda decade, niente tolto',async()=>{
  const r=await runConversation(['togli l\'insalata mista','mandami il menu cena'],'victoria')
  expect(r.replies[1]).toContain('PDF');expect(has(r.menus[2])).toEqual(has(r.menus[0]))})
})
