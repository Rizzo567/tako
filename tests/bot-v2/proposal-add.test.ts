// 04/11 (prova avversaria): con la proposta «Secondi del Menu Giorno: Pollo, Manzo (tolgo Merluzzo…)» aperta, «aggiungi anche la tagliata»
// SOSTITUIVA la proposta con la sola Tagliata e il «sì» scriveva solo quella (Pollo e Manzo persi in silenzio). Ora la Tagliata si aggiunge.
import {afterAll,describe,expect,it,vi} from 'vitest'
vi.hoisted(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-04T13:00:00Z'))})
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
import {closeHarness} from '../eval/route-harness.js'
import {runConversation} from '../../apps/server/src/bot-v2/harness.js'
afterAll(()=>closeHarness())
const sec=(w:any,menu:string,s:string)=>w.menus.find((m:any)=>m.name===menu).sections.find((x:any)=>x.name===s).items.map((i:any)=>i.name)

describe('«aggiungi anche X» con una proposta aperta',()=>{
 it('si aggiunge alla proposta (stesso sottomenu, «Tolgo …» resta); «sì» scrive tutto',async()=>{
  const r=await runConversation(['i secondi del menu giorno sono pollo, manzo','aggiungi anche la tagliata','sì'],'victoria')
  expect(r.replies[1]).toContain('Tolgo Merluzzo in umido');expect(r.replies[1]).toMatch(/• Pollo\n• Manzo\n• Tagliata/)
  expect(sec(r.menus[3],'Menu Giorno','Secondi')).toEqual(['Pollo','Manzo','Tagliata'])})
 it('«metti pure le scaloppine» e «nei contorni metti anche le patate» (altro sottomenu) si aggiungono',async()=>{
  const r=await runConversation(['i secondi del menu giorno sono pollo, manzo','metti pure le scaloppine','nei contorni metti anche le patate','sì'],'victoria')
  expect(sec(r.menus[4],'Menu Giorno','Secondi')).toEqual(['Pollo','Manzo','Scaloppine'])
  expect(sec(r.menus[4],'Menu Giorno','Contorni')).toEqual(['Carote prezzemolate','Fagiolini lessi','Insalata mista','Patate'])})
 it('un elenco nuovo per lo stesso sottomenu («i secondi sono orata, branzino») sostituisce come prima',async()=>{
  const r=await runConversation(['i secondi del menu giorno sono pollo, manzo','i secondi del menu giorno sono orata, branzino','sì'],'victoria')
  expect(sec(r.menus[3],'Menu Giorno','Secondi')).toEqual(['Orata','Branzino'])})
})
