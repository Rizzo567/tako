// 06/11: le risposte al foglio in sospeso anche sul v3 (prima si perdevano): «giorno» riscrive quel Menu, «nuovo» crea il Menu col titolo del foglio,
// «ripristina il menu di prima» rimette la copia. Webhook vero, DB finto, Opus finto.
import {afterAll,describe,expect,it,vi} from 'vitest'
import {readFileSync} from 'node:fs'
vi.hoisted(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-06T15:00:00Z'))})
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
vi.mock('../../apps/server/src/lib/image-store.ts',()=>({passthroughImage:(b:Buffer)=>b,downscaleOversizedImage:async(b:Buffer)=>b,saveImageBuffer:async()=>({url:'/uploads/26050ecd-2e55-4057-a4c5-bff2b449cd47/finto.jpg'})}))
import {closeHarness} from '../eval/route-harness.js'
import {runConversation} from '../../apps/server/src/bot-v3/harness.js'
afterAll(()=>closeHarness())
const JPG=new Uint8Array(readFileSync(new URL('../fixtures/foto-foglio-320.jpg',import.meta.url)))
const P=(caption='')=>({photo:{caption,bytes:JPG}})
const opus=(sheet:unknown)=>async(_u:string,init:any)=>{const b=JSON.parse(init.body)
 if(b.model!=='claude-opus-5-5')return new Response(JSON.stringify({error:{message:'test: solo Opus'}}),{status:503,headers:{'content-type':'application/json'}})
 return new Response(JSON.stringify({type:'message',stop_reason:'end_turn',usage:{input_tokens:1,output_tokens:1},content:[{type:'text',text:JSON.stringify(sheet)}]}),{status:200,headers:{'content-type':'application/json'}})}
const sheet=(title:string|null,secs:[string,[string,number|null][]][])=>({is_menu:true,title,doubts:[],menu_prices:[],sections:secs.map(([name,d])=>({name,dishes:d.map(([n,price])=>({name:n,price}))}))})
const M=(w:any,name:string)=>w.menus.find((m:any)=>m.name===name)
const secs=(w:any,menu:string)=>M(w,menu).sections.map((s:any)=>[s.name,s.items.map((i:any)=>i.name+':'+i.price)])
const all=(w:any)=>JSON.stringify(w.menus.map((m:any)=>[m.name,m.sections.map((s:any)=>[s.name,s.items.map((i:any)=>i.name+':'+i.price)])]))

describe('foglio in sospeso sul v3',()=>{
 it('titolo nuovo: «nuovo» → conferma → «sì» crea il Menu coi piatti del foglio',async()=>{
  const r=await runConversation([P(),'nuovo','sì'],'victoria',{anthropic:opus(sheet('Menu di Natale',[['Primi',[['Lasagne',12],['Tortellini in brodo',11]]]]))})
  expect(r.replies[0]).toContain('lo creo nuovo.');expect(r.replies[0]).toContain('*Creo il Menu di Natale*');expect(r.replies[1]).toContain('*Creo il Menu di Natale*');expect(r.replies[1]).toContain('Ci metto subito i 2 piatti letti dal foglio.')
  expect(secs(r.menus[3],'Menu di Natale')).toEqual([['Primi',['Lasagne:12','Tortellini in brodo:11']]]);expect(r.replies[2]).toContain('*Dal foglio ho messo:*')})
 it('foglio senza titolo: «giorno» scrive il Menu Giorno; «ripristina il menu di prima» lo rimette',async()=>{
  const r=await runConversation([P(),'giorno','ripristina il menu di prima'],'victoria',{anthropic:opus(sheet(null,[['Primi',[['Lasagne',null]]]]))})
  expect(r.replies[0]).toContain('Per quale Menu è?');expect(r.replies[1]).toContain('*Menu Giorno*');expect(secs(r.menus[2],'Menu Giorno')[0]).toEqual(['Primi',['Lasagne:0']]);expect(r.replies[1]).toContain('Ho aggiornato solo i *Primi*')
  expect(all(r.menus[3])).toBe(all(r.menus[0]))})
})
