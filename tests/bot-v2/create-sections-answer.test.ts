// 04/11 (prova avversaria): «Con quali sottomenu creo il Menu X?» → «solo primi» / «primi secondi dolci» (senza virgole) davano «Non ho capito»;
// alla conferma della creazione «no, anche i dolci» perdeva la proposta. Ora rispondono.
// «a/costa/prezzo/da» (o prima di «euro») diventa numero; nello scritto niente cambia. Webhook vero, DB finto, lettore solo regole.
import {afterAll,describe,expect,it,vi} from 'vitest'
vi.hoisted(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-04T13:00:00Z'))})
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
import {closeHarness} from '../eval/route-harness.js'
import {runConversation} from '../../apps/server/src/bot-v2/harness.js'
afterAll(()=>closeHarness())
const M=(w:any,name:string)=>w.menus.find((m:any)=>m.name===name)
const secs=(w:any,name:string)=>M(w,name)?.sections.map((s:any)=>s.name)
describe('sottomenu alla creazione',()=>{
 it('«solo primi» e «primi secondi dolci» rispondono a «Con quali sottomenu…?»',async()=>{
  // 06/11 flusso a domande: «crea il menu X» nudo → prima «Come lo facciamo?» («alla carta»), poi i sottomenu
  const r=await runConversation(['crea il menu degustazione','alla carta','solo primi','sì','crea il menu bimbi','alla carta','primi secondi dolci','sì'],'victoria')
  expect(r.replies[0]).toContain('Come lo facciamo');expect(r.replies[2]).toContain('*Creo il Menu Degustazione*\n\nSottomenu: Primi.');expect(secs(r.menus[4],'Menu Degustazione')).toEqual(['Primi'])
  expect(r.replies[6]).toContain('Sottomenu:\n• Primi\n• Secondi\n• Dolci');expect(secs(r.menus[8],'Menu Bimbi')).toEqual(['Primi','Secondi','Dolci'])})
 it('alla conferma «no, anche i dolci» = stessa proposta con Dolci; «sì» la crea',async()=>{
  const r=await runConversation(['crea il menu del weekend','alla carta','primi e secondi','no, anche i dolci','sì'],'victoria')
  expect(r.replies[3]).toContain('*Creo il Menu del Weekend*\n\nSottomenu:\n• Primi\n• Secondi\n• Dolci');expect(M(r.menus[4],'Menu del Weekend')).toBeFalsy()
  expect(secs(r.menus[5],'Menu del Weekend')).toEqual(['Primi','Secondi','Dolci'])})
 it('«mandami il menu cena» o «annulla» alla domanda non diventano sottomenu (come prima)',async()=>{
  const r=await runConversation(['crea il menu degustazione','mandami il menu cena'],'victoria')
  expect(r.replies[1]).toContain('PDF');expect(r.menus[2].menus.length).toBe(r.menus[0].menus.length)})
})
