// 04/11 (prova avversaria): «elimina il menu di natale» senza un Menu di Natale chiedeva «Nel Menu Giorno o nel Menu Cena?» → «cena» →
// «elimina» → il Menu Cena veniva ELIMINATO. Ora un nome che non è un Menu del locale = «Non trovo questo Menu» (elenco dei Menu), niente domanda.
// «a/costa/prezzo/da» (o prima di «euro») diventa numero; nello scritto niente cambia. Webhook vero, DB finto, lettore solo regole.
import {afterAll,describe,expect,it,vi} from 'vitest'
vi.hoisted(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-04T13:00:00Z'))})
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
import {closeHarness} from '../eval/route-harness.js'
import {runConversation} from '../../apps/server/src/bot-v2/harness.js'
afterAll(()=>closeHarness())
const names=(w:any)=>w.menus.map((m:any)=>m.name)
describe('«elimina il menu X» con X che non c\'è',()=>{
 it('risponde che non c\'è (con i Menu del locale) e non chiede fra gli altri; «cena» dopo non elimina niente',async()=>{
  const r=await runConversation(['elimina il menu di natale','cena','elimina','cancella il menu della domenica per favore'],'victoria')
  expect(r.replies[0]).toContain('Non trovo questo Menu');expect(r.replies[0]).toContain('• Menu Cena');expect(r.states[0]!.kind).toBe('idle')
  expect(r.replies[3]).toContain('Non trovo questo Menu');expect(names(r.menus[4])).toEqual(names(r.menus[0]))})
 it('«elimina il menu» senza nome chiede ancora; «elimina il menu cena» chiede svuota/elimina come prima',async()=>{
  const r=await runConversation(['elimina il menu','no','elimina il menu cena','no'],'victoria')
  expect(r.replies[0]).toContain('Nel *Menu Giorno* o nel *Menu Cena*?');expect(r.replies[2]).toContain('Vuoi *svuotare* il *Menu Cena* o *eliminarlo*')
  expect(names(r.menus[4])).toEqual(names(r.menus[0]))})
})

describe('«elimina il menu X» con X vuoto',()=>{
 it('niente «tolgo tutti i 0 piatti»',async()=>{
  const r=await runConversation(['crea il menu di natale come il menu cena','sì','elimina il menu di natale','elimina'],'victoria')
  expect(r.replies[2]).not.toContain('0 piatti');expect(r.replies[2]).toContain('già senza piatti');expect(names(r.menus[4])).toEqual(names(r.menus[0]))})
})
