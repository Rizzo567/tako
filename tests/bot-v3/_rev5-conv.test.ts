// Revisione 5 (nomi di piatto e promesse del piano): conversazioni esplorative. Casi in REV5_CASES (file .json), uscita in REV5_OUT. Non asserisce.
import {it,vi} from 'vitest'
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
import {readFileSync,writeFileSync} from 'node:fs'
const PF='/private/tmp/claude-501/-Users-manuel-Documents-brain/9f7b8be9-79ce-4df7-86a5-577799703111/scratchpad/pf-draft.json'
const items=(w:any)=>{const o:Record<string,string>={};for(const m of w?.menus??[])for(const s of m.sections??[])for(const i of s.items){let k=m.name+' / '+s.name+' / '+i.name;while(k in o)k+='+';o[k]=`${i.price}${i.available===false?' FINITO':''}${i.hidden?' NASCOSTO':''}`};return o}
const diff=(a:any,b:any)=>{const x=items(a),y=items(b),out:string[]=[];for(const k of new Set([...Object.keys(x),...Object.keys(y)]))if(x[k]!==y[k])out.push(`${k}: ${x[k]??'—'} → ${y[k]??'—'}`);return out}
const S=(o:any)=>({confidence:0.9,source:'haiku',menu:null,...o})
it.skipIf(!process.env.REV5_CASES)('rev5 conv (REV5_CASES=file.json)',async()=>{
 const {runConversation}=await import('../../apps/server/src/bot-v3/harness.ts')
 const cases:any[]=JSON.parse(readFileSync(process.env.REV5_CASES!,'utf8'))
 const pf=JSON.parse(readFileSync(PF,'utf8'))
 let out=''
 for(const c of cases){
  const calls:any[]=c.reader?structuredClone(c.reader):[];const seen:string[]=[]
  const reader={readPlan:async(text:string)=>{seen.push(text);const s=calls.shift();return s?s.map(S):[{kind:'other',text,confidence:0,source:'haiku'}]}}
  out+=`\n##### ${c.name}  [${c.menu}]\n`
  const r=await runConversation(c.msgs,c.menu==='pf'?structuredClone(pf):'victoria',{reader:reader as any})
  let k=0;c.msgs.forEach((m:any)=>{if(typeof m!=='string'&&'wait' in m)return;const i=k++;out+=` --- [${i}] ${typeof m==='string'?'«'+m+'»':'🎤«'+m.voice+'»'}\n${(r.replies[i]??'').split('\n').map(l=>'   | '+l).join('\n')}\n   menu: ${JSON.stringify(diff(r.menus[i],r.menus[i+1]))}  stato: ${r.states[i]?.kind}\n`})
  out+=`   (reader chiamato ${seen.length})\n`}
 writeFileSync(process.env.REV5_OUT!,out)},900000)
