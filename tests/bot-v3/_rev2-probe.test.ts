import {it,vi} from 'vitest'
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
const flat=(w:any)=>{const o:Record<string,string>={};for(const m of w.menus)for(const s of m.sections)for(const i of s.items)o[m.name+' › '+s.name+' › '+i.name+' #'+i.id.slice(-4)]=JSON.stringify({p:i.price,a:i.available,h:i.hidden});return o}
const diff=(a:any,b:any)=>{const x=flat(a),y=flat(b),out:string[]=[];for(const k of new Set([...Object.keys(x),...Object.keys(y)]))if(x[k]!==y[k])out.push(`${k}: ${x[k]??'—'} → ${y[k]??'—'}`);return out}
const MSGS=(process.env.PROBE??'').split('||').filter(Boolean)
it('probe',async()=>{const {runConversation}=await import('../../apps/server/src/bot-v3/harness.js')
 for(const m of MSGS){const calls:string[]=[];const reader={readPlan:async(t:string)=>{calls.push(t);return[{kind:"other",text:t,confidence:Number(process.env.CONF??0.9),source:"haiku"}]}}
  const r=await runConversation([m.startsWith('V:')?{voice:m.slice(2)}:m],'victoria',{reader} as any)
  process.stdout.write(`\n### «${m}» model=${calls.length} state=${r.states[0]?.kind}\n${r.replies[0]}\nDIFF:${diff(r.menus[0],r.menus[1]).join('\n')}\n`)}},120000)
