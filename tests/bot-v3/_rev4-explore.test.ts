// Revisione 4 (vocali + testi): banco esplorativo. Casi da REV4_CASES (JSON). Stampa risposte intere e differenze di menu. Non asserisce nulla.
import {describe,it,vi} from 'vitest'
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
import {readFileSync,writeFileSync} from 'node:fs'

const items=(w:any)=>{const o:Record<string,string>={};for(const m of w?.menus??[])for(const s of m.sections??[])for(const i of s.items)o[m.name+' / '+s.name+' / '+i.name]=`${i.price}${i.available===false?' FINITO':''}${i.hidden?' NASCOSTO':''}`;return o}
const diff=(a:any,b:any)=>{const x=items(a),y=items(b),out:string[]=[];for(const k of new Set([...Object.keys(x),...Object.keys(y)]))if(x[k]!==y[k])out.push(`${k}: ${x[k]??'—'} → ${y[k]??'—'}`);const mn=(w:any)=>(w?.menus??[]).map((m:any)=>m.name).join(',');if(mn(a)!==mn(b))out.push('MENU: '+mn(a)+' → '+mn(b));return out}

describe('rev4 explore',()=>{it.skipIf(!process.env.REV4_CASES)('casi (REV4_CASES=file.json)',async()=>{
 const {runConversation}=await import('../../apps/server/src/bot-v3/harness.ts')
 const {segment,tidy}=await import('../../apps/server/src/bot-v3/segment.ts')
 const cases:any[]=JSON.parse(readFileSync(process.env.REV4_CASES!,'utf8'))
 let out=''
 for(const c of cases){
  const calls:any[]=c.reader?structuredClone(c.reader):null;const seen:string[]=[]
  const reader=calls?{readPlan:async(text:string)=>{seen.push(text);const s=calls.shift();return s??[{kind:'other',text,confidence:0.9,source:'haiku'}]}}:undefined
  out+=`\n##### ${c.name}\n`
  for(const m of c.msgs){if(typeof m==='string'||m.voice){const v=typeof m!=='string',t=v?m.voice:m,td=tidy(t,{voice:v});out+=` ${v?'VOCE':'SCRITTO'} «${t}» → pezzi ${JSON.stringify(segment(td,{voice:v}))}\n`}}
  const r=await runConversation(c.msgs,'victoria',reader?{reader:reader as any}:{})
  let k=0;c.msgs.forEach((m:any)=>{if(typeof m!=='string'&&'wait' in m)return;const i=k++;out+=` --- [${i}] ${typeof m==='string'?'«'+m+'»':'🎤«'+m.voice+'»'}\n${(r.replies[i]??'').split('\n').map(l=>'   | '+l).join('\n')}\n   menu: ${JSON.stringify(diff(r.menus[i],r.menus[i+1]))}  stato: ${r.states[i]?.kind}\n`})
  if(seen.length)out+=`   (reader chiamato ${seen.length}: ${seen.map(s=>'«'+s+'»').join(' ')})\n`}
 writeFileSync(process.env.REV4_OUT!,out)},900000)})
