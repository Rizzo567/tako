// rev10-c — esplorazione (stampa conversazioni; nessuna attesa). Si lancia con REV10C_EXPLORE=1.
import {afterAll,describe,it,vi} from 'vitest'
import {readFileSync,writeFileSync,appendFileSync} from 'node:fs'
vi.hoisted(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-07T16:00:00Z'))})
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
import {closeHarness} from '../eval/route-harness.js'
import {runConversation} from '../../apps/server/src/bot-v3/harness.js'
afterAll(()=>closeHarness())
const PF=()=>JSON.parse(readFileSync(new URL('../fixtures/portofranco-1106.json',import.meta.url),'utf8'))
const items=(w:any)=>{const o:Record<string,any>={};for(const m of w.menus)for(const s of m.sections)for(const i of s.items)o[m.name+' › '+s.name+' › '+i.name]=(i.price)+(i.available===false?' F':'')+(i.hidden?' H':'');return o}
const diff=(a:any,b:any)=>{const A=items(a),B=items(b),out:string[]=[];for(const k of Object.keys(A))if(!(k in B))out.push('- '+k+' '+A[k]);else if(A[k]!==B[k])out.push('~ '+k+' '+A[k]+'→'+B[k]);for(const k of Object.keys(B))if(!(k in A))out.push('+ '+k+' '+B[k]);return out}
const OUT=process.env.REV10C_OUT||'/tmp/rev10c.txt'
const CASES:[string,any[]][]=JSON.parse(process.env.REV10C_CASES?readFileSync(process.env.REV10C_CASES,'utf8'):'[]')
describe.runIf(process.env.REV10C_EXPLORE)('esplora',()=>{
 it('casi',async()=>{writeFileSync(OUT,'')
  for(const [m,msgs] of CASES){const r=await runConversation(msgs,m==='pf'?PF():'victoria')
   let s='\n######## ['+m+'] '+JSON.stringify(msgs)+'\n'
   let i=-1;msgs.forEach((x)=>{if(x&&typeof x==='object'&&'wait' in x){s+='   (… '+x.wait+' minuti)\n';return};i++;s+='>> '+JSON.stringify(x)+'\n<< '+String(r.replies[i]).replace(/\n+/g,' ⏎ ')+'\n   state: '+JSON.stringify(r.states[i]??null).slice(0,200)+'\n';const d=diff(r.menus[i],r.menus[i+1]);if(d.length)s+='   Δ '+d.join(' | ')+'\n'})
   appendFileSync(OUT,s)}},600000)})
