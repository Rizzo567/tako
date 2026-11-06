// 04/11 (prova avversaria): i piatti si trovavano solo dall'inizio del nome: «togli la puttanesca» (c'è «Spaghetti alla puttanesca»),
// «la norma è finita», «la totò a 11» → «Non trovo nel menu …» (falso). Ora anche per parola interna significativa; più piatti → «quale?».
// «a/costa/prezzo/da» (o prima di «euro») diventa numero; nello scritto niente cambia. Webhook vero, DB finto, lettore solo regole.
import {afterAll,describe,expect,it,vi} from 'vitest'
vi.hoisted(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-04T13:00:00Z'))})
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
import {closeHarness} from '../eval/route-harness.js'
import {runConversation} from '../../apps/server/src/bot-v2/harness.js'
import {findDish} from '../../apps/server/src/bot-v2/engine.js'
afterAll(()=>closeHarness())
const sec=(w:any,menu:string,s:string)=>w.menus.find((m:any)=>m.name===menu).sections.find((x:any)=>x.name===s).items.map((i:any)=>i.name+(i.available===false?'(finito)':'')+':'+i.price)
describe('piatto trovato per parola interna',()=>{
 it('«togli la puttanesca» e «la norma è finita» dopo l\'elenco di Luisa: chiede «Intendi …?», «sì» scrive',async()=>{
  const r=await runConversation(['svuota menu pranzo','I primi sono penne alla norma, gnocchi allo zola, spaghetti alla puttanesca','togli la puttanesca','sì','la norma è finita','sì'],'victoria')
  expect(r.replies[2]).toContain('Intendi *Spaghetti alla puttanesca*');expect(sec(r.menus[3],'Menu Giorno','Primi')).toHaveLength(3)
  expect(r.replies[3]).toContain('Eliminato: *Spaghetti alla puttanesca*');expect(sec(r.menus[4],'Menu Giorno','Primi')).toEqual(['Penne alla norma:0','Gnocchi allo zola:0'])
  expect(r.replies[4]).toContain('Intendi *Penne alla norma*');expect(r.replies[4]).toContain('finito');expect(sec(r.menus[5],'Menu Giorno','Primi')).toEqual(['Penne alla norma:0','Gnocchi allo zola:0'])
  expect(sec(r.menus[6],'Menu Giorno','Primi')).toEqual(['Penne alla norma(finito):0','Gnocchi allo zola:0'])})
 it('«la totò a 11» chiede «Intendi *Paccheri alla Totò* … a 11 €?», «sì» scrive; «metti la carbonara a 12» con due carbonare → chiede quale',async()=>{
  const r=await runConversation(['la totò a 11','sì','metti la carbonara a 12'],'victoria')
  expect(r.replies[0]).toContain('Intendi *Paccheri alla Totò* (Alla carta › Primi piatti) a *11 €*?');expect(JSON.stringify(r.menus[1])).toBe(JSON.stringify(r.menus[0]))
  expect(r.replies[1]).toContain('*Paccheri alla Totò*: ora costa 11,00 €');expect(sec(r.menus[2],'Alla carta','Primi piatti')).toContain('Paccheri alla Totò:11')
  expect(r.replies[2]).toContain('Quale *Carbonara* metto a 12 €?');expect(JSON.stringify(r.menus[3])).toBe(JSON.stringify(r.menus[2]))})
 it('revisione: «togli di mare» (parola generica) = «Non trovo»; «togli lo speck» chiede, «no» non toglie niente',async()=>{
  const r=await runConversation(['togli di mare','togli lo speck','no'],'victoria')
  expect(r.replies[0]).toContain('Non trovo');expect(r.replies[1]).toContain('Intendi *Strozzapreti zucchine e speck*')
  expect(JSON.stringify(r.menus[3])).toBe(JSON.stringify(r.menus[0]))})
 it('parole generiche o corte non bastano; il nome dall\'inizio vince come prima',()=>{
  const it_=(name:string)=>({id:name,name,price:0,menu:'M',section:'S'}) as any
  const items=[it_('Spaghetti alla carbonara'),it_('Pasta al pesto'),it_('Penne alla norma'),it_('Insalata di mare'),it_('Polpo rucola e patate')]
  expect(findDish('carbonara',items,true).map(i=>i.name)).toEqual(['Spaghetti alla carbonara'])
  expect(findDish('norma',items,true).map(i=>i.name)).toEqual(['Penne alla norma'])
  expect(findDish('mare',items,true)).toEqual([])
  expect(findDish('patate',items,true)).toEqual([]);expect(findDish('pesto',items,true).map(i=>i.name)).toEqual(['Pasta al pesto'])
  expect(findDish('alla',items,true)).toEqual([]);expect(findDish('carbonara',items)).toEqual([]) /* senza `inner` come prima */;expect(findDish('penne',items).map(i=>i.name)).toEqual(['Penne alla norma'])})
})
