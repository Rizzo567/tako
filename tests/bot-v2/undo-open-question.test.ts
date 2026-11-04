// 04/11 (prova avversaria): «annulla» con una domanda o una proposta aperta e nessuna scrittura recente rispondeva «Posso annullare solo le
// modifiche… Non ho toccato nulla» e ripeteva la domanda/proposta. Ora la chiude («Ok, …»). Con una scrittura recente: con una DOMANDA aperta
// annulla la scrittura e la domanda non si ripete; con una PROPOSTA aperta resta SPEC §7.6 (annulla la scrittura, la proposta resta).
// «a/costa/prezzo/da» (o prima di «euro») diventa numero; nello scritto niente cambia. Webhook vero, DB finto, lettore solo regole.
import {afterAll,describe,expect,it,vi} from 'vitest'
vi.hoisted(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-04T13:00:00Z'))})
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
import {closeHarness} from '../eval/route-harness.js'
import {runConversation} from '../../apps/server/src/bot-v2/harness.js'
afterAll(()=>closeHarness())
const all=(w:any)=>JSON.stringify(w.menus.map((m:any)=>[m.name,(m.formulas??[]).map((f:any)=>f.price),m.sections.map((s:any)=>[s.name,s.items.map((i:any)=>i.name)])]))
describe('«annulla» con una domanda o una proposta aperta',()=>{
 it('domanda sul prezzo, nessuna scrittura: «Ok, non ho cambiato niente», domanda chiusa; poi «14» non scrive',async()=>{
  const r=await runConversation(['cambia prezzo menu giorno','completo','annulla','14'],'victoria')
  expect(r.replies[2]).toBe('*Lascio stare*\n\nOk, non ho cambiato niente.');expect(r.states[2]!.kind).toBe('idle');expect(all(r.menus[4])).toBe(all(r.menus[0]))})
 it('proposta, nessuna scrittura: «Ok, lascio stare: non ho scritto niente.»; poi «sì» non scrive',async()=>{
  const r=await runConversation(['i secondi del menu giorno sono pollo, manzo','annulla','sì'],'victoria')
  expect(r.replies[1]).toContain('Lascio stare');expect(r.replies[1]).not.toContain('10 minuti');expect(all(r.menus[3])).toBe(all(r.menus[0]))})
 it('scrittura recente + domanda aperta: annulla la scrittura, la domanda non si ripete',async()=>{
  const r=await runConversation(['i primi del menu giorno sono carbonara, gricia','cambia prezzo menu giorno','annulla'],'victoria')
  expect(r.replies[2]).toContain('Annullato');expect(r.replies[2]).not.toContain('Quale opzione');expect(r.states[2]!.kind).toBe('idle');expect(all(r.menus[3])).toBe(all(r.menus[0]))})
 it('scrittura recente + proposta aperta: §7.6, annulla la scrittura e la proposta resta',async()=>{
  const r=await runConversation(['svuota menu pranzo','inserisci polenta e funghi','annulla'],'victoria')
  expect(r.replies[2]).toContain('Annullato');expect(r.states[2]!.kind).toBe('propose')})
})
