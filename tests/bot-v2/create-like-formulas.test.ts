// 04/11 (prova avversaria): «crea il menu di natale come il menu cena» copiava le opzioni SENZA i sottomenu che comprendono (Completo =
// Primi+Secondi+Contorni) e senza nota; «come il menu cena a 40» perdeva il 40; «a 35» + «come il menu cena» teneva solo il Completo.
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
/** opzioni come [nome, prezzo, nota, nomi dei sottomenu] */
const opts=(w:any,name:string)=>{const m=M(w,name);return m.formulas.map((f:any)=>[f.name,f.price,f.note,(f.sectionIds??[]).map((id:string)=>m.sections.find((s:any)=>s.id===id)?.name)])}
describe('«crea … come il menu X» copia le opzioni per intero',()=>{
 it('opzioni con nota e sottomenu rimappati sui sottomenu nuovi',async()=>{
  const r=await runConversation(['crea il menu di natale come il menu cena','sì'],'victoria')
  expect(opts(r.menus[2],'Menu di Natale')).toEqual([['Completo',16.9,'Un primo + un secondo con contorno',['Primi','Secondi','Contorni']],['Solo primo',12,'Un primo',['Primi']],['Solo secondo',14,'Un secondo con contorno',['Secondi','Contorni']]])
  const nat=M(r.menus[2],'Menu di Natale'),cena=M(r.menus[2],'Menu Cena');expect(nat.sections.map((s:any)=>s.id)).not.toEqual(cena.sections.map((s:any)=>s.id))})
 it('«come il menu cena a 40»: Completo a 40, le altre copiate (detto nella proposta)',async()=>{
  const r=await runConversation(['crea il menu di natale come il menu cena a 40','sì'],'victoria')
  expect(r.replies[0]).toContain('Prezzo fisso:\n• *Completo* 40 €\n• *Solo primo* 12 €\n• *Solo secondo* 14 €')
  expect(opts(r.menus[2],'Menu di Natale').map((x:any)=>[x[0],x[1]])).toEqual([['Completo',40],['Solo primo',12],['Solo secondo',14]])})
 it('«fai un nuovo menu di pasqua a 35» → «come il menu cena»: struttura e opzioni copiate, Completo a 35',async()=>{
  const r=await runConversation(['fai un nuovo menu di pasqua a 35','come il menu cena','sì'],'victoria')
  expect(opts(r.menus[3],'Menu di Pasqua')).toEqual([['Completo',35,'Un primo + un secondo con contorno',['Primi','Secondi','Contorni']],['Solo primo',12,'Un primo',['Primi']],['Solo secondo',14,'Un secondo con contorno',['Secondi','Contorni']]])})
 it('senza «come»: «con primi e secondi a 45» resta un solo Completo come prima',async()=>{
  const r=await runConversation(['crea il menu di natale a 45 euro con primi e secondi','sì'],'victoria')
  expect(opts(r.menus[2],'Menu di Natale')).toEqual([['Completo',45,null,[]]])})
})
