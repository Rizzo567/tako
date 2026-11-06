// Revisione 2: lettore Haiku VERO (HaikuPlanReader + parsePlan) con l'API Anthropic finta di runConversation({anthropic}).
import {it,vi} from 'vitest'
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
const flat=(w:any)=>{const o:Record<string,string>={};for(const m of w.menus)for(const s of m.sections)for(const i of s.items)o[m.name+' › '+s.name+' › '+i.name]=JSON.stringify({p:i.price,a:i.available});return o}
const diff=(a:any,b:any)=>{const x=flat(a),y=flat(b),out:string[]=[];for(const k of new Set([...Object.keys(x),...Object.keys(y)]))if(x[k]!==y[k])out.push(`  ${k}: ${x[k]??'—'} → ${y[k]??'—'}`);return out}
const blank={menu:null,menus:[],sections:[],all_sections:false,keep:[],section:null,what:'none',formula:null,lists:[],replace:false,out:[],in:[],names:[],n:0,phrase:'',how:'join',name:'',price:0,available:true,confidence:0.95}
const st=(x:any)=>({...blank,...x})
const resp=(steps:any[])=>new Response(JSON.stringify({content:[{type:'text',text:JSON.stringify({steps,confidence:0.95})}],usage:{input_tokens:10,output_tokens:10},stop_reason:'end_turn'}),{status:200,headers:{'content-type':'application/json'}})
const CASES:{id:string,msgs:string[],plans:Record<string,any[]>}[]=[
 {id:'H-invalid-step-fallback',msgs:['togli caprese e bruschetta e mandami tutto','cena'],plans:{'togli caprese e bruschetta e mandami tutto':[st({kind:'remove',names:['caprese']}),st({kind:'remove',names:['']}),st({kind:'pdf',menu:'Alla carta'})]}},
 {id:'H-valid-same-msg',msgs:['togli caprese e bruschetta e mandami tutto'],plans:{'togli caprese e bruschetta e mandami tutto':[st({kind:'remove',names:['caprese','bruschetta']}),st({kind:'pdf',menu:'Alla carta'})]}},
 {id:'H-negative-price',msgs:['quella roba della bruschetta a -7 e mandami il menu alla carta'],plans:{'quella roba della bruschetta a -7 e mandami il menu alla carta':[st({kind:'price',name:'bruschetta',price:-7}),st({kind:'pdf',menu:'Alla carta'})]}},
 {id:'H-7-steps',msgs:['quella roba: tanti prezzi'],plans:{'quella roba: tanti prezzi':['bruschetta','caprese','marinara','margherita','tonno','wurstel','siciliana'].map((n,i)=>st({kind:'price',name:n,price:5+i}))}},
 {id:'H-13-steps',msgs:['quella roba: tanti prezzi'],plans:{'quella roba: tanti prezzi':Array.from({length:13},(_,i)=>st({kind:'price',name:'bruschetta',price:5+i}))}},
 {id:'H-menu-inesistente',msgs:['quella roba della bruschetta a 7 e mandami il menu brunch'],plans:{'quella roba della bruschetta a 7 e mandami il menu brunch':[st({kind:'price',name:'bruschetta',price:7}),st({kind:'pdf',menu:'Brunch'})]}},
{id:'H-other-text-intero',msgs:['ok perfetto, quella roba della bruschetta a 7 e poi quella cosa di ieri sulla caprese'],plans:{'ok perfetto, quella roba della bruschetta a 7 e poi quella cosa di ieri sulla caprese':[st({kind:'price',name:'bruschetta',price:7}),st({kind:'other',confidence:0.3})]}},
]
it('haiku vero',async()=>{const {runConversation}=await import('../../apps/server/src/bot-v3/harness.js')
 for(const c of CASES){const seen:string[]=[]
  const r=await runConversation(c.msgs,'victoria',{anthropic:async(_u:string,init:any)=>{const b=JSON.parse(init.body);const t=String(b.messages[0].content);const k=Object.keys(c.plans).find(k=>t.includes(k));seen.push(k??'?');return resp(k?c.plans[k]!:[st({kind:'other',confidence:0.9})])}})
  let out=`\n######## ${c.id}\n`;c.msgs.forEach((m,k)=>{out+=`>> ${m}\n${r.replies[k]}\n[stato ${r.states[k]?.kind}]\n[menu]${diff(r.menus[k],r.menus[k+1]).join('\n')||' invariato'}\n`});out+=`[chiamate Haiku ${seen.length}: ${seen.join(' | ')}]\n`;process.stdout.write(out)}},120000)
