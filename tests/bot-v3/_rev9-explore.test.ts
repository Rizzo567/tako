// Revisione 9 — esplorazione (REV9_CASES=file.json, uscita REV9_OUT). Non asserisce.
import {it,vi} from 'vitest'
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
vi.mock('../../apps/server/src/lib/image-store.ts',()=>({passthroughImage:(b:Buffer)=>b,downscaleOversizedImage:async(b:Buffer)=>b,saveImageBuffer:async()=>({url:'/uploads/26050ecd-2e55-4057-a4c5-bff2b449cd47/finto.jpg'})}))
import {readFileSync,writeFileSync} from 'node:fs'
const PF='/private/tmp/claude-501/-Users-manuel-Documents-brain/9f7b8be9-79ce-4df7-86a5-577799703111/scratchpad/pf-draft.json'
const JPG=new Uint8Array(readFileSync(new URL('../fixtures/foto-foglio-320.jpg',import.meta.url)))
const items=(w:any)=>{const o:Record<string,string>={};for(const m of w?.menus??[])for(const s of m.sections??[])for(const i of s.items){let k=m.name+' / '+s.name+' / '+i.name;while(k in o)k+='+';o[k]=`${i.price}${i.available===false?' FINITO':''}${i.hidden?' NASCOSTO':''}`};for(const m of w?.menus??[]){o['§'+m.name]=JSON.stringify({p:m.pricing,f:(m.formulas??[]).map((f:any)=>f.name+'='+f.price),a:m.active,s:(m.sections??[]).map((s:any)=>s.name)})}return o}
const diff=(a:any,b:any)=>{const x=items(a),y=items(b),out:string[]=[];for(const k of new Set([...Object.keys(x),...Object.keys(y)]))if(x[k]!==y[k])out.push(`${k}: ${x[k]??'—'} → ${y[k]??'—'}`);return out}
const S=(o:any)=>({confidence:0.9,source:'haiku',menu:null,...o})
it.skipIf(!process.env.REV9_CASES)('rev9 explore',async()=>{
 const v3=await import('../../apps/server/src/bot-v3/harness.ts'),v2=await import('../../apps/server/src/bot-v2/harness.ts')
 const cases:any[]=JSON.parse(readFileSync(process.env.REV9_CASES!,'utf8'))
 const pf=JSON.parse(readFileSync(PF,'utf8'))
 let out=''
 for(const c of cases){
  for(const eng of (c.eng??['v3'])){
  const calls:any[]=c.reader?structuredClone(c.reader):[];const seen:string[]=[]
  const reader=eng==='v3'?{readPlan:async(text:string)=>{seen.push(text);const s=calls.shift();return s?s.map(S):[{kind:'other',text,confidence:0,source:'haiku'}]}}
   :{read:async(text:string,snap:any,state:any)=>{const rr=(await import('../../apps/server/src/bot-v2/reader.ts')).readRules(text,snap,state);if(rr)return rr;seen.push(text);const s=calls.shift();return s?S(s[0]):{kind:'other',text,confidence:0,source:'haiku'}}}
  const sheet=c.sheet
  const anthropic=sheet?async(_u:string,init:any)=>{const b=JSON.parse(init.body);if(b.model!=='claude-opus-5-5')return new Response('{}',{status:503});return new Response(JSON.stringify({type:'message',stop_reason:'end_turn',usage:{input_tokens:1,output_tokens:1},content:[{type:'text',text:JSON.stringify(sheet)}]}),{status:200,headers:{'content-type':'application/json'}})}:undefined
  const msgs=c.msgs.map((m:any)=>m&&typeof m==='object'&&'photo' in m?{photo:{caption:m.photo,bytes:JPG}}:m)
  out+=`\n##### ${c.name}  [${c.menu??'victoria'}] ${eng}\n`
  const t0=performance.now()
  const H:any=eng==='v3'?v3:v2
  const r=await H.runConversation(msgs,c.menu==='pf'?structuredClone(pf):'victoria',{reader:reader as any,...(anthropic?{anthropic}:{})})
  let k=0;c.msgs.forEach((m:any)=>{if(m&&typeof m==='object'&&'wait' in m)return;const i=k++;out+=` --- [${i}] ${typeof m==='string'?'«'+m+'»':'voice' in m?'🎤«'+m.voice+'»':'📷«'+m.photo+'»'}\n${(r.replies[i]??'').split('\n').map((l:string)=>'   | '+l).join('\n')}\n   menu: ${JSON.stringify(diff(r.menus[i],r.menus[i+1]))}  stato: ${JSON.stringify(r.states[i]).slice(0,300)}\n`})
  out+=`   (reader chiamato ${seen.length}: ${JSON.stringify(seen)}) ${Math.round(performance.now()-t0)}ms\n`}}
 writeFileSync(process.env.REV9_OUT!,out)},900000)
