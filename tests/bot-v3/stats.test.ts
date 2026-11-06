// Confronto v2 ↔ v3 sugli STESSI casi (corpus v2, casi misti v3, coppie «A e B»): esiti, chiamate al modello (finto), tempo per messaggio.
// Non è un test di accettazione: parte con BOT_V3_STATS=1 e scrive una tabella (BOT_V3_STATS_OUT, default /tmp/bot-v3-stats.md).
import {it,vi} from 'vitest'
import {readFileSync,readdirSync,writeFileSync} from 'node:fs'
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)

const SEP=' › ',ROOT=new URL('../../',import.meta.url),DIR2=new URL('../bot-v2/corpus/',import.meta.url),DIR3=new URL('./corpus/',import.meta.url)
const norm=(s:string,ci=false)=>{const x=s.normalize('NFC').replace(/[’‘`]/g,"'").replace(/\s+/g,' ').trim();return ci?x.toLowerCase():x}
const menuOf=(w:any,name:string)=>(w?.menus??[]).find((m:any)=>m.name===name)
function secOf(w:any,key:string){const [m,s]=key.split(SEP);return menuOf(w,m!)?.sections?.find((x:any)=>x.name===s)}
const visible=(w:any,key:string):string[]|null=>{const s=secOf(w,key);return s?s.items.filter((i:any)=>!i.hidden).map((i:any)=>String(i.name)):null}
function itemOf(w:any,key:string){const p=key.split(SEP),d=p.pop()!;const s=secOf(w,p.join(SEP));return s?.items.find((i:any)=>!i.hidden&&norm(i.name)===norm(d))}
const menuVisible=(w:any,name:string)=>JSON.stringify((menuOf(w,name)?.sections??[]).map((s:any)=>[s.name,s.items.filter((i:any)=>!i.hidden).map((i:any)=>[i.name,i.price,i.available!==false])]))
const allVisible=(w:any)=>JSON.stringify((w?.menus??[]).map((m:any)=>[m.name,menuVisible(w,m.name)]))
const isPdf=(r:string)=>/whatsapp-pdf|https?:\/\/\S+\.pdf\b/i.test(r)
const rx=(s:string)=>s.startsWith('(?i)')?new RegExp(s.slice(4),'iu'):new RegExp(s,'u')
function check(e:any,ctx:{w:any,prev:any,w0:any,reply?:string,sources?:string[],ci:boolean}):string[]{
 const out:string[]=[],{w,prev,w0,ci}=ctx,N=(xs:string[])=>xs.map(x=>norm(x,ci))
 for(const [k,want] of Object.entries(e.sections??{}) as [string,string[]][]){const got=visible(w,k);if(!got){out.push(k+': assente');continue};const a=N(got),b=N(want);if(JSON.stringify([...a].sort())!==JSON.stringify([...b].sort()))out.push(k+': diverso')}
 for(const [k,want] of Object.entries(e.has??{}) as [string,string[]][]){const got=visible(w,k);if(!got){out.push(k+': assente');continue};const a=N(got);for(const x of want)if(!a.includes(norm(x,ci)))out.push(k+': manca '+x)}
 for(const [k,bad] of Object.entries(e.hasNot??{}) as [string,string[]][]){const got=visible(w,k);if(!got)continue;const a=N(got);for(const x of bad)if(a.includes(norm(x,ci)))out.push(k+': c’è '+x)}
 for(const k of e.keep??[]){if(JSON.stringify(visible(w,k))!==JSON.stringify(visible(w0,k)))out.push(k+': cambiato')}
 for(const m of e.untouched??[]){if(m==='*'){if(allVisible(w)!==allVisible(w0))out.push('menu cambiato');continue};if(menuVisible(w,m)!==menuVisible(w0,m))out.push(m+': cambiato')}
 if(e.same&&allVisible(w)!==allVisible(prev))out.push('cambiato nel passo')
 for(const [k,p] of Object.entries(e.prices??{}) as [string,number][]){const it=itemOf(w,k);if(!it||Number(it.price)!==p)out.push(k+': prezzo')}
 for(const [k,v] of Object.entries(e.available??{}) as [string,boolean][]){const it=itemOf(w,k);if(!it||(it.available!==false)!==v)out.push(k+': disponibilità')}
 for(const m of e.menuAbsent??[])if(menuOf(w,m))out.push(m+': doveva sparire')
 for(const m of e.menuPresent??[])if(!menuOf(w,m))out.push(m+': doveva esserci')
 if(ctx.reply!==undefined){const r=ctx.reply;for(const s of e.reply??[])if(!rx(s).test(r))out.push('senza /'+s+'/');for(const s of e.notReply??[])if(rx(s).test(r))out.push('con /'+s+'/')
  if(e.pdf===true&&!isPdf(r))out.push('manca PDF');if(e.pdf===false&&isPdf(r))out.push('PDF inatteso')}
 return out}
function fromStruct(struct:any[]){let n=0;const id=(p:string)=>p+'-5555-4555-8555-'+String(++n).padStart(12,'0')
 return{menus:struct.map(m=>{const sections=m.sections.map((s:any)=>({id:id('7c000000'),name:s.name,items:s.items.map(([nm,price,h]:[string,number,boolean?])=>({id:id('5c000000'),name:nm,price,...(h?{hidden:true}:{})}))}))
  return{id:id('6c000000'),name:m.name,type:m.type,...(m.pricing==='fisso'?{pricing:'fisso',formulas:(m.formulas??[]).map((f:any)=>({id:id('5d000000'),name:f.name,price:f.price,note:f.note??null,sectionIds:(f.secs??[]).map((i:number)=>sections[i].id),translations:{}}))}:{}),sections}}),design:{}}}
const FIX:Record<string,any>={...JSON.parse(readFileSync(new URL('_fixtures.json',DIR2),'utf8')),...JSON.parse(readFileSync(new URL('_fixtures.json',DIR3),'utf8'))}
function startMenu(start:string):any{
 if(start==='victoria')return fromStruct(JSON.parse(readFileSync(new URL('tests/fixtures/victoria-struttura-1029.json',ROOT),'utf8')))
 const f=FIX[start];if(!f)throw new Error('fixture '+start)
 if(f.base){const w=startMenu(f.base);for(const a of f.add??[]){const sec=w.menus.find((m:any)=>m.name===a.menu)?.sections.find((x:any)=>x.name===a.section);for(const [nm,price] of a.items)sec.items.push({id:'5c000000-5555-4555-8555-9'+String(sec.items.length+1).padStart(10,'0')+'0',name:nm,price})}return w}
 if(f.file){const j=JSON.parse(readFileSync(new URL(f.file,ROOT),'utf8'));return f.format==='workspace'?j:fromStruct(j)}
 return fromStruct(f.menus)}
const toMs=(at?:string)=>{if(!at)return Date.parse('2026-10-30T09:00:00Z');const m=at.match(/^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d)/);if(!m)return Date.parse('2026-10-30T09:00:00Z');const utc=Date.UTC(+m[1]!,+m[2]!-1,+m[3]!,+m[4]!,+m[5]!),off=utc<Date.UTC(2026,9,25,1)?2:1;return utc-off*3600_000}

type Engine={name:string,run:(msgs:any[],start:string,script:Record<string,any>,calls:{n:number})=>Promise<{replies:string[],menus:any[]}>}
async function engines():Promise<Engine[]>{
 const h2:any=await import('../../apps/server/src/bot-v2/harness.ts'),h3:any=await import('../../apps/server/src/bot-v3/harness.ts')
 const {FakeReader}:any=await import('../../apps/server/src/bot-v2/haiku.ts'),{FakePlanReader}:any=await import('../../apps/server/src/bot-v3/haiku.ts')
 const one=(script:Record<string,any>)=>Object.fromEntries(Object.entries(script).map(([k,v])=>[k,{confidence:0.95,...(Array.isArray(v)?v[0]:v),source:'haiku'}]))
 const many=(script:Record<string,any>)=>Object.fromEntries(Object.entries(script).map(([k,v])=>[k,(Array.isArray(v)?v:[v]).map((x:any)=>({confidence:0.95,...x,source:'haiku'}))]))
 return[
  {name:'v2',run:async(msgs,start,script,calls)=>{const fake=new FakeReader(one(script));const reader={read:async(t:string,s:any,st:any)=>{const i=await fake.read(t,s,st);if(i?.source!=='rules')calls.n++;return i}}
   const r=await h2.runConversation(msgs.map(m=>typeof m==='string'?m:'voice' in m?m.voice:m),start==='victoria'?'victoria':structuredClone(startMenu(start)),{reader});return{replies:r.replies,menus:r.menus}}},
  {name:'v3',run:async(msgs,start,script,calls)=>{const fake=new FakePlanReader(many(script));const reader={readPlan:async(t:string,s:any,st:any)=>{calls.n++;return fake.readPlan(t,s,st)}}
   const r=await h3.runConversation(msgs,start==='victoria'?'victoria':structuredClone(startMenu(start)),{reader});return{replies:r.replies,menus:r.menus}}}]}

;(process.env.BOT_V3_STATS?it:it.skip)('stats v2 ↔ v3',async()=>{
 const files=[...readdirSync(DIR2).filter(f=>f.endsWith('.json')&&!f.startsWith('_')).map(f=>['v2:'+f.replace(/\.json$/,''),DIR2,f] as const),...readdirSync(DIR3).filter(f=>f.endsWith('.json')&&!f.startsWith('_')).map(f=>['v3:'+f.replace(/\.json$/,''),DIR3,f] as const)]
 const E=await engines(),rows:string[]=[],tot:Record<string,{ok:number,n:number,calls:number,msgs:number,ms:number}>={}
 const groups:{group:string,cases:any[]}[]=[]
 for(const [g,d,f] of files)groups.push({group:g,cases:JSON.parse(readFileSync(new URL(f,d),'utf8')).cases})
 // gruppi aggregati: corpus v2 intero, casi misti v3
 const agg=(g:string)=>g.startsWith('v2:')?'corpus v2 (675)':'casi misti v3'
 for(const e of E)for(const k of ['corpus v2 (675)','casi misti v3'])tot[e.name+'|'+k]={ok:0,n:0,calls:0,msgs:0,ms:0}
 for(const {group,cases} of groups)for(const c of cases)for(const e of E){
  vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(toMs(c.at))
  const msgs:any[]=[];for(const s of c.steps){if(s.wait)msgs.push({wait:s.wait});msgs.push(s.voice&&e.name==='v3'&&group.startsWith('v3:')?{voice:s.m}:s.m)} // i vocali del corpus v2 come testo (banco finto senza PDF sui vocali), come nel runner
  const calls={n:0},t0=performance.now();let r:any;try{r=await e.run(msgs,c.start,c.script??{},calls)}catch(err){r=null}
  const ms=performance.now()-t0,T=tot[e.name+'|'+agg(group)]!;T.n++;T.calls+=calls.n;T.msgs+=c.steps.length;T.ms+=ms
  if(!r)continue
  let bad=0;const w0=r.menus[0]
  c.steps.forEach((s:any,i:number)=>{if(!s.expect)return;if(check(s.expect,{w:r.menus[i+1],prev:r.menus[i],w0,reply:r.replies[i]??'',ci:!!c.caseInsensitive}).length)bad++})
  if(c.final&&check(c.final,{w:r.menus[r.menus.length-1],prev:r.menus[r.menus.length-2],w0,ci:!!c.caseInsensitive}).length)bad++
  if(!bad)T.ok++}
 rows.push('| motore | gruppo | casi superati | messaggi | passati al modello | ms per messaggio |','|---|---|---|---|---|---|')
 for(const [k,T] of Object.entries(tot)){const [e,g]=k.split('|');rows.push(`| ${e} | ${g} | ${T.ok}/${T.n} (${Math.round(100*T.ok/T.n)}%) | ${T.msgs} | ${T.calls} (${Math.round(100*T.calls/T.msgs)}%) | ${(T.ms/T.msgs).toFixed(1)} |`)}
 // coppie «A e B» = «A» poi «B» (stesse coppie di property.test.ts) su entrambi i motori
 const PAIRS:[string,string][]=[['togli il merluzzo in umido','mandami il menu giorno'],['il merluzzo in umido è finito','mandami il menu giorno'],['il merluzzo in umido è finito','togli la bruschetta'],['togli la bruschetta','togli la caprese'],['nel menu cena togli gnocchi sorrentina metti rigatoni','mandami il menu cena'],['togli il merluzzo in umido dal menu giorno','togli le zucchine trifolate dal menu cena'],['mandami il menu giorno','togli la caprese'],['togli la tagliata','mandami il menu cena']]
 const JOINERS=[' e ',', poi ','\n','. ',', ']
 rows.push('','| motore | coppie «A e B» con lo stesso menu finale di «A» poi «B» |','|---|---|')
 for(const e of E){let ok=0,n=0;for(const [a,b] of PAIRS)for(const j of JOINERS){n++;const c={n:0};const seq=await e.run([a,b],'victoria',{},c),one=await e.run([a+j+b],'victoria',{},c);if(allVisible(one.menus.at(-1))===allVisible(seq.menus.at(-1))&&(/pdf/i.test(one.replies[0]!)===seq.replies.some(r=>/pdf/i.test(r))))ok++}
  rows.push(`| ${e.name} | ${ok}/${n} (${Math.round(100*ok/n)}%) |`)}
 // dimensioni di prompt e schema verso Haiku (caratteri): quanto in più legge il modello col piano
 const H2:any=await import('../../apps/server/src/bot-v2/haiku.ts'),H3:any=await import('../../apps/server/src/bot-v3/haiku.ts')
 rows.push('','| verso Haiku | v2 | v3 |','|---|---|---|',`| regole fisse (caratteri) | ${H2.SYSTEM_RULES.length} | ${H3.PLAN_RULES.length} |`,`| schema JSON (caratteri) | ${JSON.stringify(H2.INTENT_SCHEMA).length} | ${JSON.stringify(H3.PLAN_SCHEMA).length} |`,`| max_tokens risposta | ${H2.HAIKU_MAX_TOKENS} | ${H3.HAIKU_PLAN_MAX_TOKENS} |`)
 const dest=process.env.BOT_V3_STATS_OUT||'/tmp/bot-v3-stats.md';writeFileSync(dest,rows.join('\n'));console.log(rows.join('\n'))},900000)
