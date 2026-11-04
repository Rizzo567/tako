// Seconda revisione 04/11: due residui. (1) «Intendi X a N €?» (ricerca per parola interna) deve conservare la proposta aperta, come togli/finito.
// (2) «no, 14» non corregge un prezzo scritto prima di una foto che non ha scritto nulla.
import {afterAll,describe,expect,it,vi} from 'vitest'
import {readFileSync} from 'node:fs'
vi.hoisted(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-04T15:00:00Z'))})
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
vi.mock('../../apps/server/src/lib/image-store.ts',()=>({passthroughImage:(b:Buffer)=>b,downscaleOversizedImage:async(b:Buffer)=>b,saveImageBuffer:async()=>({url:'/uploads/x/finto.jpg'})}))
import {closeHarness} from '../eval/route-harness.js'
import {runConversation} from '../../apps/server/src/bot-v2/harness.js'
afterAll(()=>closeHarness())
const JPG=new Uint8Array(readFileSync(new URL('../fixtures/foto-foglio-320.jpg',import.meta.url)))
const M=(w:any,name:string)=>w.menus.find((m:any)=>m.name===name)
const item=(w:any,name:string)=>{for(const m of w.menus)for(const s of m.sections)for(const i of s.items)if(i.name===name)return i;return null}
const sec=(w:any,menu:string,s:string)=>M(w,menu).sections.find((x:any)=>x.name===s).items.map((i:any)=>i.name)
const opus=(answer:unknown)=>async(_u:string,init:any)=>{const b=JSON.parse(init.body);if(b.model!=='claude-opus-5-5')return new Response(JSON.stringify({error:{message:'solo Opus'}}),{status:503})
 return new Response(JSON.stringify({type:'message',stop_reason:'end_turn',usage:{input_tokens:1,output_tokens:1},content:[{type:'text',text:JSON.stringify(answer)}]}),{status:200,headers:{'content-type':'application/json'}})}

describe('«Intendi X a N €?» conserva la proposta aperta',()=>{
 it('proposta → «la totò a 11» → sì → sì scrive ancora la proposta',async()=>{
  const r=await runConversation(['i secondi del menu giorno sono pollo, manzo','la totò a 11','sì','sì'],'victoria')
  expect(r.replies[1]).toMatch(/Intendi \*Paccheri alla Totò\*/);expect(r.states[1]!.kind).toBe('ask_confirm')
  expect(item(r.menus[3],'Paccheri alla Totò').price).toBe(11)
  expect(sec(r.menus[4],'Menu Giorno','Secondi')).toEqual(['Pollo','Manzo']);expect(r.replies[3]).not.toContain('Non ho niente da confermare')})
})

describe('«no, 14» dopo una foto che non scrive',()=>{
 it('«la caprese a 12» → foto con titolo sconosciuto → «no, 14»: la caprese resta a 12',async()=>{
  const r=await runConversation(['la caprese a 12',{photo:{caption:'',bytes:JPG}},'no, 14'],'victoria',{anthropic:opus({is_menu:true,title:'Menu Brunch',doubts:[],sections:[{name:'Primi',dishes:[{name:'Pasta',price:9}]}]})})
  expect(item(r.menus[1],'Caprese').price).toBe(12);expect(r.replies[1]).toContain('Menu Brunch')
  expect(item(r.menus[3],'Caprese').price).toBe(12);expect(r.replies[2]).not.toMatch(/14 €/)})
})
