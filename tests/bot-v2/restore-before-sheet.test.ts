// 04/11 (prova avversaria): dopo una foto del foglio «ripristina il menu di prima» rispondeva «Non ho capito» (nel v2 il comando non c'era),
// anche se è la frase che v1 insegna per tornare indietro. Ora rimette la copia di sicurezza di quel Menu (come v1), con «annulla».
import {afterAll,describe,expect,it,vi} from 'vitest'
import {readFileSync} from 'node:fs'
vi.hoisted(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-04T13:00:00Z'))})
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
vi.mock('../../apps/server/src/lib/image-store.ts',()=>({passthroughImage:(b:Buffer)=>b,downscaleOversizedImage:async(b:Buffer)=>b,saveImageBuffer:async()=>({url:'/uploads/26050ecd-2e55-4057-a4c5-bff2b449cd47/finto.jpg'})}))
import {closeHarness} from '../eval/route-harness.js'
import {runConversation} from '../../apps/server/src/bot-v2/harness.js'
afterAll(()=>closeHarness())
const JPG=new Uint8Array(readFileSync(new URL('../fixtures/foto-foglio-320.jpg',import.meta.url)))
const opus=(sheet:unknown)=>async(_u:string,init:any)=>{const b=JSON.parse(init.body)
 if(b.model!=='claude-opus-5-5')return new Response(JSON.stringify({error:{message:'test: solo Opus'}}),{status:503,headers:{'content-type':'application/json'}})
 return new Response(JSON.stringify({type:'message',stop_reason:'end_turn',usage:{input_tokens:1,output_tokens:1},content:[{type:'text',text:JSON.stringify(sheet)}]}),{status:200,headers:{'content-type':'application/json'}})}
const SHEET={is_menu:true,title:'Menu Giorno',doubts:[],sections:[{name:'Primi',dishes:[{name:'Lasagne',price:null}]},{name:'Secondi',dishes:[{name:'Pollo',price:null}]}]}
const all=(w:any)=>JSON.stringify(w.menus.map((m:any)=>[m.name,m.sections.map((s:any)=>[s.name,s.items.map((i:any)=>i.name)])]))
describe('«ripristina il menu di prima» nel v2',()=>{
 it('dopo la foto rimette il Menu Giorno; di nuovo → «già ripristinato»; «annulla» torna alla foto',async()=>{
  const r=await runConversation([{photo:{caption:'',bytes:JPG}},{wait:15},'ripristina il menu di prima','rimetti il menu di prima','annulla'],'victoria',{anthropic:opus(SHEET)})
  expect(all(r.menus[1])).not.toBe(all(r.menus[0]))
  expect(r.replies[1]).toContain('*Menu Giorno ripristinato*\n\nÈ tornato com’era');expect(all(r.menus[2])).toBe(all(r.menus[0]))
  expect(r.replies[2]).toContain('già ripristinato');expect(all(r.menus[3])).toBe(all(r.menus[0]))
  expect(r.replies[3]).toContain('Annullato');expect(all(r.menus[4])).toBe(all(r.menus[1]))})
 it('senza foto né menu intero prima: «Non trovo un menu di prima da ripristinare», niente cambia',async()=>{
  const r=await runConversation(['ripristina il menu di prima'],'victoria')
  expect(r.replies[0]).toContain('Non trovo un menu di prima');expect(all(r.menus[1])).toBe(all(r.menus[0]))})
})
