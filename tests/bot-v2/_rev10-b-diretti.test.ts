// rev10-b (07/11): prove dirette col webhook vero su menu con descrizioni (PortoFranco). Lettore solo regole (FakeReader), nessuna rete.
import {afterAll,describe,expect,it,vi} from 'vitest'
vi.hoisted(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-07T11:00:00Z'))})
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
vi.mock('../../apps/server/src/lib/image-store.ts',()=>({passthroughImage:(b:Buffer)=>b,downscaleOversizedImage:async(b:Buffer)=>b,saveImageBuffer:async()=>({url:'/uploads/26050ecd-2e55-4057-a4c5-bff2b449cd47/finto.jpg'})}))
import {readFileSync} from 'node:fs'
import {closeHarness} from '../eval/route-harness.js'
import {runConversation} from '../../apps/server/src/bot-v2/harness.js'
afterAll(()=>closeHarness())
const PF=JSON.parse(readFileSync(new URL('../fixtures/portofranco-1106.json',import.meta.url),'utf8'))
const sec=(w:any,menu:string,s:string):any[]=>w.menus.find((m:any)=>m.name===menu)?.sections.find((x:any)=>x.name===s)?.items??[]

describe('rev10-b rinomina conserva il piatto',()=>{
 it('R10B-D-REN1 «rinomina gli arrosticini in arrosticini abruzzesi»: stessa descrizione, stessa posizione nel sottomenu',async()=>{
  const w=structuredClone(PF),items0=sec(w,'CENA','STARTERS').filter((i:any)=>!i.hidden),pos0=items0.findIndex((i:any)=>i.name==='ARROSTICINI')
  const r=await runConversation(['rinomina gli arrosticini in arrosticini abruzzesi'],w)
  console.log(r.replies[0])
  const items=sec(r.menus[1],'CENA','STARTERS').filter((i:any)=>!i.hidden),x=items.find((i:any)=>/^arrosticini abruzzesi$/i.test(i.name))
  expect(x,'piatto rinominato').toBeTruthy()
  expect(x.description).toBe(items0[pos0].description)
  expect(items.findIndex((i:any)=>i===x)).toBe(pos0)})
})

const JPG=new Uint8Array(readFileSync(new URL('../fixtures/foto-foglio-320.jpg',import.meta.url)))
const P=(caption='')=>({photo:{caption,bytes:JPG}})
const opus=(sheet:unknown)=>async(_u:string,init:any)=>{const b=JSON.parse(init.body)
 if(b.model!=='claude-opus-5-5')return new Response(JSON.stringify({error:{message:'test: solo Opus'}}),{status:503,headers:{'content-type':'application/json'}})
 return new Response(JSON.stringify({type:'message',stop_reason:'end_turn',usage:{input_tokens:1,output_tokens:1},content:[{type:'text',text:JSON.stringify(sheet)}]}),{status:200,headers:{'content-type':'application/json'}})}
const SICILIA={is_menu:true,title:'La nostra chef siciliana oggi propone',doubts:[],menu_prices:[],sections:[{name:'Primi',dishes:[{name:'Pasta alla norma',price:null},{name:'Busiate al pesto trapanese',price:null}]},{name:'Secondi',dishes:[{name:'Involtini di pesce spada',price:null}]},{name:'Contorni',dishes:[{name:'Caponata',price:null}]}]}
const M=(w:any,name:string)=>w.menus.find((m:any)=>m.name===name)
describe('rev10-b foto del foglio con titolo che non è un Menu',()=>{
 it('R10B-D-FOTO1 «La nostra chef siciliana oggi propone»: non propone un Menu con quel nome; chiede per quale Menu (giorno/cena)',async()=>{
  const r=await runConversation([P()],'victoria',{anthropic:opus(SICILIA)})
  console.log('FOTO1>',r.replies[0])
  expect(JSON.stringify(r.menus[1].menus.map((m:any)=>m.name))).toBe(JSON.stringify(r.menus[0].menus.map((m:any)=>m.name)))
  expect(r.replies[0]).not.toMatch(/Creo il Menu[^*\n]*(?:Chef|Propone)/i)
  expect(r.replies[0]).toMatch(/giorno|cena/i)})
 it('R10B-D-FOTO2 stessa foto, risposta «cena» → riscrive il Menu Cena coi piatti del foglio',async()=>{
  const r=await runConversation([P(),'cena'],'victoria',{anthropic:opus(SICILIA)})
  console.log('FOTO2>',r.replies[1])
  const cena=M(r.menus[2],'Menu Cena');expect(cena.sections.find((s:any)=>s.name==='Primi').items.filter((i:any)=>!i.hidden).map((i:any)=>i.name)).toEqual(['Pasta alla norma','Busiate al pesto trapanese'])
  expect(M(r.menus[2],'La nostra chef siciliana oggi propone')).toBeFalsy()})
 it('R10B-D-FOTO3 stessa foto con didascalia «menu cena» → scrive il Menu Cena',async()=>{
  const r=await runConversation([P('menu cena')],'victoria',{anthropic:opus(SICILIA)})
  console.log('FOTO3>',r.replies[0])
  const cena=M(r.menus[1],'Menu Cena');expect(cena.sections.find((s:any)=>s.name==='Secondi').items.filter((i:any)=>!i.hidden).map((i:any)=>i.name)).toEqual(['Involtini di pesce spada'])})
})
