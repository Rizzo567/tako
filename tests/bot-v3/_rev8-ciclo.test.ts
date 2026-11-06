// Revisione 8 (ciclo di vita degli stati: piano, coda «1 di N», scadenze, «annulla», stati v2, foto in sospeso, Menu di contesto, recenti).
// Banco NON asserente: casi in tests/bot-v3/corpus/_rev8-*.json (o REV8_CASES=file1,file2), uscita in REV8_OUT. Gira solo con REV8_RUN=1.
// Copia di bot-v3/harness.ts `runConversation` con due aggiunte: stato salvato COMPLETO dopo ogni turno (coda pending, foto, contesto)
// e turni «dash» (modifica dalla dashboard). Lettore finto a mappa (FakePlanReader: frase → passi) o a sequenza; Opus finto per le foto.
import {afterAll,it,vi} from 'vitest'
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
vi.mock('../../apps/server/src/lib/image-store.ts',()=>({passthroughImage:(b:Buffer)=>b,downscaleOversizedImage:async(b:Buffer)=>b,saveImageBuffer:async()=>({url:'/uploads/26050ecd-2e55-4057-a4c5-bff2b449cd47/finto.jpg'})}))
import {readFileSync,writeFileSync,readdirSync} from 'node:fs'
import {closeHarness} from '../eval/route-harness.js'
afterAll(()=>closeHarness())

const PF='/private/tmp/claude-501/-Users-manuel-Documents-brain/9f7b8be9-79ce-4df7-86a5-577799703111/scratchpad/pf-draft.json'
const JPG=new Uint8Array(readFileSync(new URL('../fixtures/foto-foglio-320.jpg',import.meta.url)))
const items=(w:any)=>{const o:Record<string,string>={};for(const m of w?.menus??[])for(const s of m.sections??[])for(const i of s.items){let k=m.name+' / '+s.name+' / '+i.name;while(k in o)k+='+';o[k]=`${i.price}${i.available===false?' FINITO':''}${i.hidden?' NASCOSTO':''}`};return o}
const menusOf=(w:any)=>(w?.menus??[]).map((m:any)=>m.name+(m.hidden?'(nascosto)':''))
const diff=(a:any,b:any)=>{const x=items(a),y=items(b),out:string[]=[];for(const k of new Set([...Object.keys(x),...Object.keys(y)]))if(x[k]!==y[k])out.push(`${k}: ${x[k]??'—'} → ${y[k]??'—'}`)
 const ma=menusOf(a),mb=menusOf(b);if(JSON.stringify(ma)!==JSON.stringify(mb))out.push('MENU: '+ma.join(',')+' → '+mb.join(','));return out}
const S=(o:any)=>({confidence:0.9,source:'haiku',...o})
const opus=(sheet:unknown)=>async(_u:string,init:any)=>{const b=JSON.parse(init.body)
 if(b.model!=='claude-opus-5-5')return new Response(JSON.stringify({error:{message:'test: solo Opus'}}),{status:503,headers:{'content-type':'application/json'}})
 return new Response(JSON.stringify({type:'message',stop_reason:'end_turn',usage:{input_tokens:1,output_tokens:1},content:[{type:'text',text:JSON.stringify(sheet)}]}),{status:200,headers:{'content-type':'application/json'}})}
const sheetOf=(s:any)=>({is_menu:true,title:s.title??null,doubts:[],menu_prices:s.menu_prices??[],sections:s.sections.map(([name,d]:[string,[string,number|null][]])=>({name,dishes:d.map(([n,price])=>({name:n,price}))}))})

/** stato salvato in breve: tipo, passi del piano, coda (testo della prima riga di ogni domanda), foto, contesto */
function brief(c:any,menus:any[]):string{
 if(!c)return 'RIGA ASSENTE (idle, niente contesto)'
 const sv=c.saved;if(!sv)return 'kind='+c.kind
 const st=sv.state,mn=(id?:string)=>menus.find((m:any)=>m.id===id)?.name??id
 let s=`[${c.kind}] ${st.kind}`
 if(st.kind==='ask_plan')s+=`(${st.steps.length} passi: ${st.steps.map((x:any)=>x.kind).join(',')}${st.prev?'; prev='+st.prev.kind:''})`
 if(st.kind==='ask_create')s+=`(stage=${st.stage??'sections'}, ${st.intent?.name})`
 if(st.kind==='ask_confirm')s+=`(${st.intent?.kind})`
 if(st.kind==='ask_price')s+=`(${st.name}${st.prev?'; prev='+st.prev.kind:''})`
 if(st.kind==='ask_section')s+=`(${st.names?.join('|')})`
 if(st.kind==='ask_menu'||st.kind==='ask_dish'){try{const o=JSON.parse(st.text);s+=`(${o.intent?.kind}${o.mode?' mode='+o.mode:''}${o.prev?'; prev='+o.prev.kind:''})`}catch{}}
 if(st.kind==='propose')s+=`(${st.lists?.length} liste, clear ${st.clearIds?.length}, dubbi ${st.doubts?.length})`
 if(sv.pending?.length)s+=` | coda ${sv.pending.length}: `+sv.pending.map((p:any)=>'«'+String(p.question??'').split('\n')[0].slice(0,60)+'»').join(' ; ')
 if(sv.photo)s+=` | foto(${sv.photo.title??'senza titolo'})`
 if(sv.ctxMenuId)s+=` | ctx=${mn(sv.ctxMenuId)}`
 if(sv.recent)s+=` | recent(-${sv.recent.removed?.length??0}/+${sv.recent.created?.length??0})`
 if(sv.lastPrice)s+=` | lastPrice=${sv.lastPrice.dish??sv.lastPrice.formula}`
 return s}

async function run(c:any,pf:any){
 if(!vi.isFakeTimers())vi.useFakeTimers({toFake:['Date']})
 const RH:any=await import('../eval/route-harness.ts'),{brainSql,resetBrainTables}:any=await import('../eval/adapters/new-bot.ts')
 const {_lexiconCache}=await import('../../apps/server/src/lib/dish-lexicon.js'),{workspaceSchema}=await import('../../apps/server/src/lib/menu-workspace-contract.js'),route=await import('../../apps/server/src/bot-v3/route.js'),{victoriaMenu}=await import('../../apps/server/src/bot-v3/harness.ts')
 Object.assign(process.env,{JWT_SECRET:'j'.repeat(48),WEB_ORIGIN:'https://takoitalia.com'})
 const anth=c.sheet?opus(sheetOf(c.sheet)):null
 if(anth)process.env.ANTHROPIC_API_KEY='eval-anthropic-key';else delete process.env.ANTHROPIC_API_KEY
 const seen:string[]=[];const map=new Map<string,any[]>(Object.entries(c.reader??{}).map(([k,v]:[string,any])=>[k.trim().toLowerCase(),Array.isArray(v)?v:[v]]));const seq:any[][]=structuredClone(c.seq??[])
 const reader={readPlan:async(text:string)=>{seen.push(text);const a=map.get(text.trim().toLowerCase());if(a)return a.map(S);const s=seq.shift();if(s)return s.map(S);return[{kind:'other',text,confidence:c.zero?0:0.9,source:'haiku'}]}}
 const start=structuredClone(c.menu==='pf'?pf:await victoriaMenu())
 RH.installNet(null,globalThis.fetch,anth?{setConversation(){},async handle(u:string,i:any){return{response:await anth(u,i),tokens:0,ms:0}}}:null);resetBrainTables();_lexiconCache.clear();route.setV3Reader(reader as any)
 const extraSql=(t:string,p:unknown[])=>t.startsWith('SELECT active,settings FROM restaurants')?[{active:true,settings:{timezone:'Europe/Rome'}}]:brainSql(t,p)
 const saved:any[]=[]
 try{
  const r=await RH.createRouteBot({name:'v3',settings:{botEngine:'v3'},extraSql,afterTurn:(i:number,cmd:any)=>{saved[i]=cmd}})
   .run({id:'rev8',family:'manuel',menu:'v3',turns:c.msgs.map((m:any)=>typeof m==='string'?{text:m}:'voice' in m?{voice:m.voice}:'photo' in m?{photo:{caption:m.photo.caption??'',bytes:JPG}}:'dash' in m?{dash:m.dash}:{wait:m.wait}),changes:[]},structuredClone(start),{restaurant:'Victoria (copia)'})
  return{replies:r.turns.map((t:any)=>String(t.reply).replace(/^Sono l.*?persona\.\s*/s,'')),menus:[workspaceSchema.parse(structuredClone(start)),...r.turns.map((t:any)=>t.menuAfter)],saved,seen}}
 finally{route.setV3Reader(null);delete process.env.ANTHROPIC_API_KEY}}

it.skipIf(!process.env.REV8_RUN)('rev8 ciclo di vita (REV8_RUN=1, REV8_OUT=file)',async()=>{
 const dir=new URL('./corpus/',import.meta.url)
 const files=process.env.REV8_CASES?process.env.REV8_CASES.split(','):readdirSync(dir).filter(f=>/^_rev8-.*\.json$/.test(f)).sort().map(f=>new URL(f,dir).pathname)
 const pf=JSON.parse(readFileSync(PF,'utf8'))
 const only=process.env.REV8_ONLY?new RegExp(process.env.REV8_ONLY):null
 let out='',n=0
 for(const f of files){const cases:any[]=JSON.parse(readFileSync(f,'utf8'))
  for(const c of cases){if(only&&!only.test(c.name))continue;n++
   out+=`\n##### ${c.name}  [${c.menu??'victoria'}]${c.why?'  — '+c.why:''}\n`
   try{const r=await run(c,pf);let k=0
    c.msgs.forEach((m:any)=>{if(typeof m!=='string'&&('wait' in m||'dash' in m)){out+=` ... ${'wait' in m?'attesa '+m.wait+' min':'dashboard '+JSON.stringify(m.dash)}\n`;return};const i=k++
     const lbl=typeof m==='string'?'«'+m+'»':'voice' in m?'🎤«'+m.voice+'»':'📷('+(m.photo.caption??'')+')'
     out+=` --- [${i}] ${lbl}\n${(r.replies[i]??'').split('\n').map(l=>'   | '+l).join('\n')}\n   menu: ${JSON.stringify(diff(r.menus[i],r.menus[i+1]))}\n   stato: ${brief(r.saved[i],r.menus[i+1]?.menus??[])}\n`})
    out+=`   (lettore chiamato ${r.seen.length}${r.seen.length?': '+r.seen.map(s=>'«'+s+'»').join(' '):''})\n`}
   catch(e){out+='   ERRORE '+String((e as any)?.stack??e).slice(0,500)+'\n'}}}
 writeFileSync(process.env.REV8_OUT??'/dev/stdout',`casi: ${n}\n`+out)},1800000)
