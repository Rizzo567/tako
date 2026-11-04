// 04/11, terza revisione del candidato v2 (diff 8f6a49f9..b5934076). Webhook vero, DB finto, Opus finto, lettore delle frasi solo regole
// (o un lettore finto che simula Haiku). Ogni blocco: la frase che sbagliava e quelle vicine che devono restare come prima.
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
const P=(caption:string)=>({photo:{caption,bytes:JPG}})
const opus=(sheet:unknown)=>async(_u:string,init:any)=>{const b=JSON.parse(init.body)
 if(b.model!=='claude-opus-5-5')return new Response(JSON.stringify({error:{message:'test: solo Opus'}}),{status:503,headers:{'content-type':'application/json'}})
 return new Response(JSON.stringify({type:'message',stop_reason:'end_turn',usage:{input_tokens:1,output_tokens:1},content:[{type:'text',text:JSON.stringify(sheet)}]}),{status:200,headers:{'content-type':'application/json'}})}
const sheet=(title:string|null,secs:[string,string[]][])=>({is_menu:true,title,doubts:[],sections:secs.map(([name,d])=>({name,dishes:d.map(n=>({name:n,price:null}))}))})
const M=(w:any,name:string)=>w.menus.find((m:any)=>m.name===name)
const secs=(w:any,menu:string)=>M(w,menu).sections.map((s:any)=>[s.name,s.items.map((i:any)=>i.name)])
const dishes=(w:any,menu:string)=>M(w,menu).sections.flatMap((s:any)=>s.items.map((i:any)=>i.name))

describe('difetto 1: la didascalia è un\'aggiunta solo se la chiede',()=>{
 const CENA=sheet('Menu Cena',[['Primi',['Risotto']]])
 for(const caption of ['menu cena, vale anche per domani','ecco anche il menu cena'])
  it(`«${caption}» col titolo = Menu intero (sostituisce, i piatti di prima spariscono)`,async()=>{
   const r=await runConversation([P(caption)],'victoria',{anthropic:opus(CENA)})
   expect(dishes(r.menus[1],'Menu Cena')).toEqual(['Risotto']);expect(r.replies[0]).not.toContain('Ho aggiunto')})
 for(const [caption,menu] of [['aggiungi questi al menu cena','Menu Cena'],['aggiungi al menu giorno','Menu Giorno'],['anche questi nel menu giorno','Menu Giorno'],['primi da aggiungere al menu cena','Menu Cena']] as const)
  it(`«${caption}» = aggiunta (i piatti di prima restano)`,async()=>{
   const r=await runConversation([P(caption)],'victoria',{anthropic:opus(sheet(menu,[['Primi',['Risotto']]]))})
   const before=dishes(r.menus[0],menu),after=dishes(r.menus[1],menu)
   expect(after).toContain('Risotto');for(const d of before)expect(after).toContain(d)
   expect(r.replies[0]).toContain('Ho aggiunto i piatti del foglio')})
 it('«solo contorni» col titolo = parziale come prima',async()=>{
  const r=await runConversation([P('solo contorni')],'victoria',{anthropic:opus(sheet('Menu Giorno',[['Contorni',['Spinaci']]]))})
  expect(secs(r.menus[1],'Menu Giorno')).toEqual([['Primi',[]],['Secondi',secs(r.menus[0],'Menu Giorno')[1][1]],['Contorni',['Spinaci']]])})
})
