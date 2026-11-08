// 08/11 — Manuel a voce su Panuzza's (v3): «Il sottomenu chiamato Secondi e Panini voglio rinominarlo in Panini.» → il bot rispondeva «si fa dalla dashboard».
// Decisione Manuel: i nomi di sottomenu, Menu e titoli della pagina si cambiano anche dalla chat; «Secondi e panini» è un titolo AUTOMATICO della pagina pubblica
// (Smash burger + Panini): cambia solo il titolo (design.groupLabels), i sottomenu dentro restano.
import {afterAll,describe,expect,it,vi} from 'vitest'
vi.hoisted(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-08T18:00:00Z'))})
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
import {readFileSync} from 'node:fs'
import {closeHarness} from '../eval/route-harness.js'
import {runConversation} from '../../apps/server/src/bot-v3/harness.js'
import {macroCategoryGroups} from '../../apps/server/src/lib/menu-public-groups.js'
afterAll(()=>closeHarness())
const panuzza=()=>JSON.parse(readFileSync(new URL('../fixtures/panuzza-pubblicato-0811.json',import.meta.url),'utf8'))
const items=(w:any)=>{const o:Record<string,any>={};for(const m of w.menus)for(const s of m.sections)for(const i of s.items)o[s.id+' › '+i.name]={price:i.price,available:i.available!==false,hidden:!!i.hidden};return o}
const secNames=(w:any)=>w.menus.flatMap((m:any)=>m.sections.map((s:any)=>s.name))
const V=(m:string)=>({voice:m})

describe('rinomina di sottomenu / titoli / Menu dalla chat (08/11, Panuzza)',()=>{
 it('il gruppo automatico «Secondi e panini» contiene Smash burger e Panini',()=>{
  const g=macroCategoryGroups(panuzza().menus[0].sections as any[]).find(x=>x.section.name==='Secondi e panini')!
  const names=new Map(panuzza().menus[0].sections.map((s:any)=>[s.id,s.name]));expect([g.section,...g.children].map(s=>names.get(s.id))).toEqual(['Smash burger','Panini'])})
 it('a voce: «Il sottomenu chiamato Secondi e Panini voglio rinominarlo in Panini.» → titolo della pagina «Panini», sottomenu e piatti invariati',async()=>{
  const r=await runConversation([V('Il sottomenu chiamato Secondi e Panini voglio rinominarlo in Panini.')],panuzza() as any)
  expect(r.replies[0]).not.toContain('dashboard');expect(r.replies[0]).toContain('*Rinominato*');expect(r.replies[0]).toContain('*Panini*')
  expect((r.menus[1] as any).design.groupLabels).toEqual({'Secondi e panini':'Panini'})
  expect(secNames(r.menus[1])).toEqual(secNames(r.menus[0]));expect(JSON.stringify(items(r.menus[1]))).toBe(JSON.stringify(items(r.menus[0])))})
 it('scritto: «rinomina secondi e panini in panini», poi «rinomina il titolo panini in secondi e panini» torna il titolo automatico',async()=>{
  const r=await runConversation(['rinomina secondi e panini in panini','rinomina il titolo panini in secondi e panini'],panuzza() as any)
  expect((r.menus[1] as any).design.groupLabels).toEqual({'Secondi e panini':'Panini'})
  expect((r.menus[2] as any).design.groupLabels).toBeUndefined();expect(secNames(r.menus[2])).toEqual(secNames(r.menus[0]))})
 it('sottomenu vero: «rinomina il sottomenu nuggets in Nuggets di pollo», «cambia il nome del sottomenu da patatine fritte a Patatine»',async()=>{
  const r=await runConversation(['rinomina il sottomenu nuggets in Nuggets di pollo','cambia il nome del sottomenu da patatine fritte a Patatine'],panuzza() as any)
  expect(secNames(r.menus[1])).toContain('Nuggets di pollo');expect(secNames(r.menus[1])).not.toContain('Nuggets')
  expect(secNames(r.menus[2])).toContain('Patatine');expect(secNames(r.menus[2])).not.toContain('Patatine fritte')
  expect(r.replies[0]).toContain('Il sottomenu *Nuggets* ora si chiama *Nuggets di pollo*')
  expect(Object.keys(items(r.menus[2])).length).toBe(Object.keys(items(r.menus[0])).length)})
 it('nome già usato o uguale → nessuna scrittura; sottomenu inesistente → elenco',async()=>{
  const r=await runConversation(['rinomina il sottomenu nuggets in arrosticini','rinomina il sottomenu dolci in dessert','rinomina il sottomenu panini in panini'],panuzza() as any)
  for(const k of [1,2,3])expect(JSON.stringify(r.menus[k])).toBe(JSON.stringify(r.menus[0]))
  expect(r.replies[0]).toContain('C’è già un sottomenu');expect(r.replies[1]).toContain('*Non trovo questo sottomenu*');expect(r.replies[1]).toContain('Secondi e panini')})
 it('Menu: «rinomina il menu Menu in Menu Panuzza»',async()=>{
  const r=await runConversation(['rinomina il menu Menu in Menu Panuzza'],panuzza() as any)
  expect((r.menus[1] as any).menus[0].name).toBe('Menu Panuzza');expect(r.replies[0]).toContain('*Rinominato*')})
 it('la rinomina di un PIATTO resta quella di prima; «si chiama così perché…» non scrive',async()=>{
  const r=await runConversation(['rinomina salamella artigianale in salamella piccante','si chiama così perché è enorme'],panuzza() as any)
  const i1=items(r.menus[1]);expect(Object.keys(i1).some(k=>k.endsWith('› Salamella piccante'))).toBe(true);expect(Object.keys(i1).some(k=>k.endsWith('› Salamella artigianale'))).toBe(false)
  expect(secNames(r.menus[1])).toEqual(secNames(r.menus[0]));expect(JSON.stringify(r.menus[2])).toBe(JSON.stringify(r.menus[1]))})
 it('come si fa: «voglio cambiare il nome di un sottomenu» spiega (mai «dalla dashboard»)',async()=>{
  const r=await runConversation(['voglio cambiare il nome di un sottomenu'],panuzza() as any)
  expect(r.replies[0]).not.toContain('dashboard');expect(r.replies[0]).toContain('rinomina il sottomenu');expect(JSON.stringify(r.menus[1])).toBe(JSON.stringify(r.menus[0]))})
 it('v3 più richieste: «rinomina il sottomenu nuggets in Nuggets di pollo e la porchetta mettila a 9»',async()=>{
  const r=await runConversation(['rinomina il sottomenu nuggets in Nuggets di pollo, poi porchetta a 9','sì'],panuzza() as any)
  const last=r.menus[r.menus.length-1] as any;console.error('V3MULTI',JSON.stringify(r.replies))
  expect(secNames(last)).toContain('Nuggets di pollo');expect(Object.entries(items(last)).find(([k])=>k.endsWith('› Porchetta di Ariccia IGP'))![1].price).toBe(9)})
})
