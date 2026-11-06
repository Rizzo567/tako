// 04/11 (prova avversaria): subito dopo aver scritto un prezzo, la correzione «no, 14» / «anzi 14» / «scusa volevo dire 14» dava «Non ho capito»;
// alla conferma «Metto *Completo* … a 16,90 €?» anche «no, 15». Ora: entro 10 minuti dall'UNICO prezzo scritto (piatto o opzione) lo corregge;
// alla conferma propone la cifra nuova (serve ancora il sì).
// «a/costa/prezzo/da» (o prima di «euro») diventa numero; nello scritto niente cambia. Webhook vero, DB finto, lettore solo regole.
import {afterAll,describe,expect,it,vi} from 'vitest'
vi.hoisted(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-04T13:00:00Z'))})
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
import {closeHarness} from '../eval/route-harness.js'
import {runConversation} from '../../apps/server/src/bot-v2/harness.js'
import {correctionPrice} from '../../apps/server/src/bot-v2/reader.js'
afterAll(()=>closeHarness())
const formula=(w:any,menu:string,name:string)=>w.menus.find((m:any)=>m.name===menu).formulas.find((f:any)=>f.name===name).price
const price=(w:any,name:string)=>w.menus.flatMap((m:any)=>m.sections.flatMap((s:any)=>s.items)).find((i:any)=>i.name===name)?.price
describe('correzione del prezzo appena scritto',()=>{
 it('opzione: 13 → «no, 14» → «anzi 14,50» → «annulla» torna a 14',async()=>{
  const r=await runConversation(['cambia prezzo menu giorno','completo','13','no, 14','anzi 14,50','annulla'],'victoria')
  expect(r.replies[3]).toContain('da 13 € a *14 €*');expect(formula(r.menus[4],'Menu Giorno','Completo')).toBe(14)
  expect(formula(r.menus[5],'Menu Giorno','Completo')).toBe(14.5);expect(formula(r.menus[6],'Menu Giorno','Completo')).toBe(14)})
 it('piatto alla carta: tiramisù a 6 → «scusa volevo dire 7»; «la carbonara di mare a 15» poi «no 16»',async()=>{
  const r=await runConversation(['nei dolci della carta metti il tiramisù','6','scusa volevo dire 7','metti le linguine alla carbonara di mare a 15','no 16'],'victoria')
  expect(price(r.menus[3],'Tiramisù')).toBe(7);expect(r.replies[2]).toContain('*Tiramisù*: ora costa 7,00 €')
  expect(price(r.menus[5],'Linguine alla carbonara di mare')).toBe(16)})
 it('alla conferma «Metto Completo a 16,90?» «no, 15» = proposta a 15; «sì» la scrive',async()=>{
  const r=await runConversation(['metti il menu giorno a 16,90','completo','no, 15','sì'],'victoria')
  expect(r.replies[2]).toContain('Metto *Completo* del *Menu Giorno* a 15 €?');expect(formula(r.menus[3],'Menu Giorno','Completo')).toBe(12)
  expect(formula(r.menus[4],'Menu Giorno','Completo')).toBe(15)})
 it('niente prezzo scritto prima, oltre 10 minuti, o dopo un elenco: nessuna scrittura',async()=>{
  const a=await runConversation(['no, 14'],'victoria');expect(JSON.stringify(a.menus[1])).toBe(JSON.stringify(a.menus[0]))
  const b=await runConversation(['cambia prezzo menu giorno','completo','13',{wait:11},'no, 14'],'victoria');expect(formula(b.menus[4],'Menu Giorno','Completo')).toBe(13)
  const c=await runConversation(['cambia prezzo menu giorno','completo','13','i primi del menu giorno sono carbonara, gricia','no, 14'],'victoria');expect(formula(c.menus[5],'Menu Giorno','Completo')).toBe(13)
  const d=await runConversation(['cambia prezzo menu giorno','tutti','15','no, 14'],'victoria');expect(formula(d.menus[4],'Menu Giorno','Solo primo')).toBe(15)})
 it('regola pura',()=>{
  expect(correctionPrice('no, 14')).toBe(14);expect(correctionPrice('anzi 14 euro')).toBe(14);expect(correctionPrice('scusa volevo dire 14,50')).toBe(14.5)
  expect(correctionPrice('no a 15')).toBe(15);expect(correctionPrice('14')).toBeNull();expect(correctionPrice('no')).toBeNull();expect(correctionPrice('no, sono 3 piatti')).toBeNull()})
})

describe('revisione: vale solo il turno subito prima',()=>{
 it('«metti la birra 33 cl a 4» → «mandami il menu cena» → «no, 14»: la birra resta a 4, risposta di sempre',async()=>{
  const r=await runConversation(['metti la birra 33 cl a 4','mandami il menu cena','no, 14'],'victoria')
  expect(price(r.menus[1],'Birra 33 cl')).toBe(4);expect(price(r.menus[3],'Birra 33 cl')).toBe(4);expect(r.replies[2]).toContain('*Non ho capito*') // 06/11: la risposta cita il testo («no, 14»), il prezzo non cambia
  expect(JSON.stringify(r.menus[3])).toBe(JSON.stringify(r.menus[2]))})
 it('«ciao» o «lascia stare» in mezzo: dimenticato; subito dopo: corregge',async()=>{
  const a=await runConversation(['metti la birra 33 cl a 4','ciao','no, 5'],'victoria');expect(price(a.menus[3],'Birra 33 cl')).toBe(4)
  const b=await runConversation(['metti la birra 33 cl a 4','no, 5'],'victoria');expect(price(b.menus[2],'Birra 33 cl')).toBe(5)})
})
