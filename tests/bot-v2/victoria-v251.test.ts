// 08/11 (correzioni v251 nate sul v3 di Panuzza's): il v2 di Victoria (una cosa per messaggio) non cambia niente di indesiderato. Route v2 vero (harness v2).
import {afterAll,describe,expect,it,vi} from 'vitest'
vi.hoisted(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-08T18:00:00Z'))})
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
import {closeHarness} from '../eval/route-harness.js'
import {runConversation} from '../../apps/server/src/bot-v2/harness.js'
afterAll(()=>closeHarness())
const items=(w:any)=>{const o:Record<string,any>={};for(const m of w.menus)for(const s of m.sections)for(const i of s.items)o[m.name+' › '+s.name+' › '+i.name]={id:i.id,price:i.price,available:i.available!==false};return o}
const same=(a:any,b:any)=>JSON.stringify(a)===JSON.stringify(b)

describe('v2 Victoria dopo v251',()=>{
 it('«sposta la caprese negli antipasti di mare»: stesso piatto spostato (azione move), «annulla» la rimette',async()=>{
  const r=await runConversation(['sposta la caprese negli antipasti di mare','annulla'],'victoria')
  const b=items(r.menus[0])['Alla carta › Antipasti di terra › Caprese'],a=items(r.menus[1])['Alla carta › Antipasti di mare › Caprese']
  expect(a).toEqual(b);expect(items(r.menus[1])['Alla carta › Antipasti di terra › Caprese']).toBeUndefined();expect(items(r.menus[2])['Alla carta › Antipasti di terra › Caprese']).toEqual(b)})
 it('prezzi relativi: Menu fisso → niente; alla carta → elenco e conferma, «no» = niente',async()=>{
  const r=await runConversation(['aumenta tutti i primi di 1 euro','abbassa tutti i dolci di un euro','no'],'victoria')
  for(const k of [1,2,3])expect(same(items(r.menus[k]),items(r.menus[0]))).toBe(true)
  expect(r.replies[1]).toContain('Abbasso di 1 € i piatti dei *Dolci*')})
 it('«cosa ho messo oggi?» resta l’elenco di oggi; «la caprese si chiama così» non scrive; «ok» dopo un elenco resta come prima (§7.37)',async()=>{
  const r=await runConversation(['nei dolci metti panna cotta a 5','cosa ho messo oggi?','la caprese si chiama così perché viene da capri','ok'],'victoria')
  expect(r.replies[1]).toMatch(/^\*Oggi hai messo\*/);for(const k of [2,3,4])expect(same(items(r.menus[k]),items(r.menus[1]))).toBe(true)
  expect(r.replies[3]).toMatch(/^\*È già scritto\*/)})
})
