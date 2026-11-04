// 04/11 (prova avversaria): nei vocali Whisper scrive i prezzi anche in lettere. «metti il menù giorno a sedici e novanta» diventava un PIATTO
// («In quale sottomenu metto *A sedici e novanta*?» → «1» → piatto scritto nei Primi). Ora, solo nei vocali, la cifra in lettere dopo
// «a/costa/prezzo/da» (o prima di «euro») diventa numero; nello scritto niente cambia. Webhook vero, DB finto, lettore solo regole.
import {afterAll,describe,expect,it,vi} from 'vitest'
vi.hoisted(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-04T13:00:00Z'))})
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
import {closeHarness} from '../eval/route-harness.js'
import {runConversation} from '../../apps/server/src/bot-v2/harness.js'
import {voiceFix} from '../../apps/server/src/bot-v2/reader.js'
afterAll(()=>closeHarness())
const items=(w:any)=>JSON.stringify(w.menus.map((m:any)=>m.sections.map((s:any)=>s.items.map((i:any)=>i.name))))
const formula=(w:any,menu:string,name:string)=>w.menus.find((m:any)=>m.name===menu).formulas.find((f:any)=>f.name===name).price

describe('prezzi in lettere nei vocali',()=>{
 it('voiceFix: solo nei vocali, solo dopo a/costa/prezzo/da o prima di «euro»',()=>{
  expect(voiceFix('metti il menù giorno a sedici e novanta',true)).toBe('metti il menù giorno a 16,90')
  expect(voiceFix('metti il menu cena a diciotto euro',true)).toBe('metti il menu cena a 18 euro')
  expect(voiceFix('il completo del menu giorno a quindici',true)).toBe('il completo del menu giorno a 15')
  expect(voiceFix('la carbonara a dodici e cinquanta',true)).toBe('la carbonara a 12,50')
  expect(voiceFix('metti il menù giorno a sedici e novanta',false)).toBe('metti il menù giorno a sedici e novanta')
  expect(voiceFix('i primi sono pizza quattro formaggi e gnocchi',true)).toBe('i primi sono pizza quattro formaggi e gnocchi')
  expect(voiceFix('gran misto per due',true)).toBe('gran misto per due')})
 it('revisione: «da» non converte («la torta da due» resta un nome); lo scritto non cambia',async()=>{
  expect(voiceFix('nei dolci della carta metti la torta da due',true)).toBe('nei dolci della carta metti la torta da due')
  expect(voiceFix('nei dolci della carta metti la torta da due',false)).toBe('nei dolci della carta metti la torta da due')
  const r=await runConversation([{voice:'nei dolci della carta metti la torta da due'}],'victoria')
  expect(JSON.stringify(r.menus[1])).not.toMatch(/"Torta da"/)})
 it('«metti il menù giorno a sedici e novanta» a voce → quale opzione → «1» → Completo a 16,90 (nessun piatto nuovo)',async()=>{
  const r=await runConversation([{voice:'metti il menù giorno a sedici e novanta'},'1','sì'],'victoria')
  expect(r.replies[0]).toContain('Quale opzione del *Menu Giorno*?');expect(r.replies[1]).toMatch(/Completo.*16,90 €/)
  expect(formula(r.menus[3],'Menu Giorno','Completo')).toBe(16.9);expect(items(r.menus[3])).toBe(items(r.menus[0]))})
 it('«metti il menu cena a diciotto euro» e «il completo del menu giorno a quindici» a voce',async()=>{
  const r=await runConversation([{voice:'metti il menu cena a diciotto euro'},'completo','no',{voice:'il completo del menu giorno a quindici'}],'victoria')
  expect(r.replies[0]).toContain('Quale opzione del *Menu Cena*?');expect(r.replies[1]).toContain('a 18 €')
  expect(r.replies[3]).toContain('*Completo* del *Menu Giorno* a 15 €');expect(items(r.menus[4])).toBe(items(r.menus[0]))})
 it('scritto in lettere resta com\'era (nessun prezzo indovinato)',async()=>{
  const r=await runConversation(['metti il menu cena a diciotto euro'],'victoria')
  expect(r.replies[0]).not.toContain('18');expect(items(r.menus[1])).toBe(items(r.menus[0]))})
})
