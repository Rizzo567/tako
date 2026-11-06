import {it,vi} from 'vitest'
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
// revisione 3 (piega/coda): utilità. Solo stampa.
const flat=(w:any)=>{const m=new Map<string,any>();for(const mm of w?.menus??[])for(const s of mm.sections??[])for(const i of s.items)m.set(mm.name+'/'+s.name+'/'+i.name,{p:i.price,a:i.available!==false,h:!!i.hidden});return m}
const diff=(a:any,b:any)=>{const A=flat(a),B=flat(b),out:string[]=[];for(const [k,v] of A){const w=B.get(k);if(!w)out.push('- '+k);else if(JSON.stringify(v)!==JSON.stringify(w))out.push('~ '+k+' '+JSON.stringify(v)+'→'+JSON.stringify(w))}for(const k of B.keys())if(!A.has(k))out.push('+ '+k+' '+JSON.stringify(B.get(k)));const mA=(a?.menus??[]).map((m:any)=>m.name),mB=(b?.menus??[]).map((m:any)=>m.name);for(const n of mA)if(!mB.includes(n))out.push('MENU ELIMINATO '+n);return out}
async function show(label:string,msgs:any[]){
 const {runConversation}=await import('../../apps/server/src/bot-v3/harness.ts')
 const r=await runConversation(msgs,'victoria');let o='\n=== '+label+'\n';let k=0
 for(const m of msgs){if(typeof m==='object'&&'wait' in m){o+='  [wait '+m.wait+']\n';continue}
  o+='> '+(typeof m==='string'?m:'(voce) '+m.voice).replace(/\n/g,'⏎')+'\n'+r.replies[k]!.replace(/https?:\/\/\S+/g,'<url>').split('\n').map(l=>'   | '+l).join('\n')+'\n   Δ '+(diff(r.menus[k],r.menus[k+1]).join(' ; ')||'(niente)')+'\n   stato '+JSON.stringify(r.states[k]).slice(0,220)+'\n';k++}
 process.stdout.write(o);return r}
async function showV2(label:string,msgs:any[]){
 const {runConversation}=await import('../../apps/server/src/bot-v2/harness.ts')
 const r=await runConversation(msgs,'victoria');let o='\n=== [v2] '+label+'\n';let k=0
 for(const m of msgs){if(typeof m==='object'&&'wait' in m)continue;o+='> '+String(typeof m==='string'?m:m.voice).replace(/\n/g,'⏎')+'\n'+r.replies[k]!.replace(/https?:\/\/\S+/g,'<url>').split('\n').map((l:string)=>'   | '+l).join('\n')+'\n   Δ '+(diff(r.menus[k],r.menus[k+1]).join(' ; ')||'(niente)')+'\n';k++}
 process.stdout.write(o);return r}
const CASES:[string,any[],boolean?][]=[
['annulla con domanda viva',["togli la caprese e svuota i primi","annulla","cena"]],
['annulla dopo risposta da coda',["svuota i primi e togli la caprese","cena","annulla"]],
['proposta + ask_dish, sì',["svuota i dolci e togli la tagliata","sì"]],
['proposta + ask_dish, 1 poi sì',["svuota i dolci e togli la tagliata","1","sì"]],
['ask_dish + svuota primi, 1, cena',["togli la tagliata e svuota i primi","1","cena"]],
['ask_menu ereditata + togli caprese e cena',["svuota i primi","togli la caprese e cena"]],
['ask_dish ereditata + 1 e togli caprese',["togli la tagliata","1 e togli la caprese"]],
['ask_dish ereditata + togli caprese poi 1',["togli la tagliata","togli la caprese","1"]],
]
it('rev3 d',async()=>{for(const [l,m,v2] of CASES){await show(l,m);if(v2)await showV2(l,m)}},600000)
