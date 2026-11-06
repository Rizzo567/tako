// Revisione 1 (segmentatore): banco esplorativo. Stampa pezzi e effetto sul menu per ogni messaggio. Non asserisce nulla.
import {describe,it,vi} from 'vitest'
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
import {readFileSync} from 'node:fs'

const items=(w:any)=>{const o:Record<string,string>={};for(const m of w?.menus??[])for(const s of m.sections??[])for(const i of s.items)o[m.name+' / '+s.name+' / '+i.name]=`${i.price}${i.available===false?' FINITO':''}${i.hidden?' NASCOSTO':''}`;return o}
const diff=(a:any,b:any)=>{const x=items(a),y=items(b),out:string[]=[];for(const k of new Set([...Object.keys(x),...Object.keys(y)]))if(x[k]!==y[k])out.push(`${k}: ${x[k]??'—'} → ${y[k]??'—'}`);return out}
const CASES_FILE=process.env.REV1_CASES||new URL('./_rev1-cases.json',import.meta.url).pathname

describe('rev1 explore',()=>{it.skipIf(!process.env.REV1_CASES)('casi (REV1_CASES=file.json)',async()=>{
 const {segment,tidy}=await import('../../apps/server/src/bot-v3/segment.ts')
 const {runConversation}=await import('../../apps/server/src/bot-v3/harness.ts')
 const cases:any[]=JSON.parse(readFileSync(CASES_FILE,'utf8'))
 let out=''
 for(const c of cases){const msgs:any[]=Array.isArray(c)?c:[c]
  for(const m of msgs){if(typeof m==='string'||m.voice){const v=typeof m!=='string',t=v?m.voice:m,td=tidy(t,{voice:v})
   out+=`\n=== ${v?'VOCE':'SCRITTO'}: «${t}»\n tidy: «${td}»\n pezzi: ${JSON.stringify(segment(td,{voice:v}))}\n`}}
  let menu:any='victoria';if(process.env.REV1_EXTRA){const {victoriaMenu}=await import('../../apps/server/src/bot-v3/harness.ts');menu=await victoriaMenu();const sec=menu.menus.find((m:any)=>m.name==='Alla carta').sections.find((x:any)=>x.name==='Primi piatti');let k=900;for(const [n,pr] of JSON.parse(process.env.REV1_EXTRA))sec.items.push({id:'5c000000-5555-4555-8555-'+String(++k).padStart(12,'0'),name:n,price:pr})}
  const r=await runConversation(msgs,menu)
  r.replies.forEach((rep,i)=>{out+=` [${i}] risposta: ${rep.replace(/\n/g,' ⏎ ').slice(0,Number(process.env.REV1_W||500))}\n   menu: ${JSON.stringify(diff(r.menus[i],r.menus[i+1]))}\n`})
  if(process.env.REV1_V2){const {runConversation:v2}=await import('../../apps/server/src/bot-v2/harness.ts');const r2=await v2(msgs,'victoria')
   r2.replies.forEach((rep:string,i:number)=>{out+=` [v2 ${i}] risposta: ${rep.replace(/\n/g,' ⏎ ').slice(0,300)}\n   menu v2: ${JSON.stringify(diff(r2.menus[i],r2.menus[i+1]))}\n`})}}
 process.stdout.write(out+'\n')},600000)})
