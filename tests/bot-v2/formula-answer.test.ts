// 04/11 (chat di Manuel su Victoria, 10:50): «cambia prezzo menu giorno» → «Quale opzione?» → «completo» → il bot rispondeva «Non ho capito»
// (la risposta non era letta dalle regole, finiva a Haiku e con poca fiducia il motore perdeva il testo). Ora: l'opzione per nome o numero è
// una regola; «mettilo a 12 euro» alla domanda sul prezzo è una regola; il motore v2 non cambia. Webhook vero, DB finto, lettore SOLO regole (niente Haiku).
import {afterAll,describe,expect,it,vi} from 'vitest'
vi.hoisted(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-04T09:50:00Z'))})
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
import {closeHarness} from '../eval/route-harness.js'
import {runConversation} from '../../apps/server/src/bot-v2/harness.js'
afterAll(()=>closeHarness())
const formula=(w:any,menu:string,name:string)=>w.menus.find((m:any)=>m.name===menu).formulas.find((f:any)=>f.name===name).price

describe('«cambia prezzo menu giorno» → opzione per nome → prezzo con parole intorno',()=>{
 // §7.38 (v223): la cifra data in risposta alla domanda sul prezzo si scrive subito, con «annulla» (nessuna seconda conferma)
 it('completo → chiede il prezzo; «mettilo a 12 euro» → scritto subito con «annulla»; nessun «Non ho capito»',async()=>{
  const r=await runConversation(['cambia prezzo menu giorno','completo','mettilo a 12 euro','annulla'],'victoria');const before=formula(r.menus[0],'Menu Giorno','Completo')
  expect(r.replies[0]).toContain('Quale opzione del *Menu Giorno*?');expect(r.states[0]!.kind).toBe('ask_menu')
  expect(r.replies[1]).toContain('A che prezzo metto *Completo* del *Menu Giorno*');expect(r.replies[1]).not.toContain('Non ho capito');expect(r.states[1]!.kind).toBe('ask_formula_price')
  expect(r.replies[2]).toContain('*Completo* del *Menu Giorno*: da '+before+' € a *12 €*');expect(r.replies[2]).not.toContain('Non ho capito');expect(formula(r.menus[3],'Menu Giorno','Completo')).toBe(12)
  expect(formula(r.menus[4],'Menu Giorno','Completo')).toBe(before)})
 it('«2», «il solo secondo», «a 11 euro» rispondono alla stessa domanda; «tutti» resta come prima',async()=>{
  const r=await runConversation(['cambia prezzo menu giorno','2','9,50','cambia prezzo menu giorno','il solo secondo','a 11 euro'],'victoria')
  expect(r.replies[1]).toContain('A che prezzo metto *Solo primo*');expect(formula(r.menus[3],'Menu Giorno','Solo primo')).toBe(9.5)
  expect(r.replies[4]).toContain('A che prezzo metto *Solo secondo*');expect(r.replies[5]).not.toContain('Non ho capito');expect(formula(r.menus[6],'Menu Giorno','Solo secondo')).toBe(11)
  const t=await runConversation(['cambia prezzo menu giorno','tutti'],'victoria');expect(t.replies[1]).toMatch(/A che prezzo|tutte le opzioni/i)})
 it('una parola che non è un\'opzione non è una risposta: la domanda decade e il messaggio è un comando (come prima)',async()=>{
  const r=await runConversation(['cambia prezzo menu giorno','mandami il menu cena'],'victoria')
  expect(r.replies[1]).toContain('PDF');expect(r.states[1]!.kind).not.toBe('ask_menu')})
})
