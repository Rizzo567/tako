// Corpus di accettazione del motore v3 (docs/bot-v3/SPEC.md §6): TUTTI i casi del corpus v2 (tests/bot-v2/corpus) + i casi misti del v3
// (tests/bot-v3/corpus) attraverso `runConversation` di apps/server/src/bot-v3/harness.ts. Copia del runner v2; `script` con un array = piano del
// lettore Haiku finto (`FakePlanReader`). I casi sono in tests/bot-v2/corpus/*.json (formato:
// tests/bot-v2/corpus-README.md). Il runner NON dipende dal codice v1: gira ogni conversazione su `runConversation` di
// apps/server/src/bot-v2/harness.ts con `FakeReader(script)` al posto di Haiku e confronta lo stato del menu dopo ogni passo.
// `-t corpus-schema` = solo la validazione dei JSON (sempre eseguibile, anche senza motore).
import {afterAll,describe,expect,it,vi} from 'vitest'
import {existsSync,readFileSync,readdirSync} from 'node:fs'
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)

// ---------------- formato ----------------
type Sections=Record<string,string[]>
type Expect={sections?:Sections,has?:Sections,hasNot?:Sections,keep?:string[],untouched?:string[],same?:boolean,ordered?:boolean,
 reply?:string[],notReply?:string[],pdf?:boolean,noModel?:boolean,prices?:Record<string,number>,available?:Record<string,boolean>,menuAbsent?:string[],menuPresent?:string[]}
type Step={m:string,expect?:Expect,added?:boolean,wait?:number,voice?:boolean,note?:string,uncertain?:string,changedFromV1?:string}
type Case={id:string,source:string,start:string,script?:Record<string,any>,steps:Step[],final?:Omit<Expect,'same'|'reply'|'notReply'|'pdf'|'noModel'>,
 changedFromV1?:string,uncertain?:string,note?:string,at?:string,caseInsensitive?:boolean}
const STEP_KEYS=new Set(['m','expect','added','wait','voice','note','uncertain','changedFromV1'])
const CASE_KEYS=new Set(['id','source','start','script','steps','final','changedFromV1','uncertain','note','at','caseInsensitive'])
const EXPECT_KEYS=new Set(['sections','has','hasNot','keep','untouched','same','ordered','reply','notReply','pdf','noModel','prices','available','menuAbsent','menuPresent'])
const FINAL_KEYS=new Set(['sections','has','hasNot','keep','untouched','ordered','prices','available','menuAbsent','menuPresent'])
const INTENT_KINDS=new Set(['clear','list','swap','remove','restore','delete_menu','pdf','undo','yes','no','number','join','split','all','correction','price','availability','move_recent','ask_info','formula_price','as_written','other'])
const SEP=' › '

const DIR=new URL('../bot-v2/corpus/',import.meta.url),DIR3=new URL('./corpus/',import.meta.url),ROOT=new URL('../../',import.meta.url)
const files=[...readdirSync(DIR).filter(f=>f.endsWith('.json')&&!f.startsWith('_')).sort().map(f=>[f,DIR] as const),...readdirSync(DIR3).filter(f=>f.endsWith('.json')&&!f.startsWith('_')).sort().map(f=>[f,DIR3] as const)]
const corpus:{file:string,cases:Case[]}[]=files.map(([f,d])=>({file:(d===DIR3?'v3/':'')+f.replace(/\.json$/,''),cases:JSON.parse(readFileSync(new URL(f,d),'utf8')).cases}))
const FIX:Record<string,any>={...JSON.parse(readFileSync(new URL('_fixtures.json',DIR),'utf8')),...JSON.parse(readFileSync(new URL('_fixtures.json',DIR3),'utf8'))}

// ---------------- fixture → documento menu (stessa costruzione di victoria() nei test v1) ----------------
function fromStruct(struct:any[]){let n=0;const id=(p:string)=>p+'-5555-4555-8555-'+String(++n).padStart(12,'0')
 return{menus:struct.map(m=>{const sections=m.sections.map((s:any)=>({id:id('7c000000'),name:s.name,items:s.items.map(([nm,price,h]:[string,number,boolean?])=>({id:id('5c000000'),name:nm,price,...(h?{hidden:true}:{})}))}))
  return{id:id('6c000000'),name:m.name,type:m.type,...(m.pricing==='fisso'?{pricing:'fisso',formulas:(m.formulas??[]).map((f:any)=>({id:id('5d000000'),name:f.name,price:f.price,note:f.note??null,sectionIds:(f.secs??[]).map((i:number)=>sections[i].id),translations:{}}))}:{}),sections}}),design:{}}}
function startMenu(start:string):any{
 if(start==='victoria')return fromStruct(JSON.parse(readFileSync(new URL('tests/fixtures/victoria-struttura-1029.json',ROOT),'utf8')))
 const f=FIX[start];if(!f)throw new Error('fixture sconosciuta: '+start)
 // fixture v3: una base più qualche piatto («victoria-plus»)
 if(f.base){const w=startMenu(f.base);for(const a of f.add??[]){const sec=w.menus.find((m:any)=>m.name===a.menu)?.sections.find((x:any)=>x.name===a.section);if(!sec)throw new Error('fixture '+start+': sottomenu assente '+a.menu+' › '+a.section);for(const [nm,price] of a.items)sec.items.push({id:'5c000000-5555-4555-8555-9'+String(sec.items.length+1).padStart(10,'0')+String(w.menus.indexOf(w.menus.find((m:any)=>m.name===a.menu))%10),name:nm,price})}return w}
 if(f.file){const j=JSON.parse(readFileSync(new URL(f.file,ROOT),'utf8'));return f.format==='workspace'?j:fromStruct(j)}
 return fromStruct(f.menus)}

// ---------------- lettura del menu ----------------
const norm=(s:string,ci=false)=>{const x=s.normalize('NFC').replace(/[’‘`]/g,"'").replace(/\s+/g,' ').trim();return ci?x.toLowerCase():x}
const menuOf=(w:any,name:string)=>(w?.menus??[]).find((m:any)=>m.name===name)
function secOf(w:any,key:string){const [m,s]=key.split(SEP);return menuOf(w,m!)?.sections?.find((x:any)=>x.name===s)}
const visible=(w:any,key:string):string[]|null=>{const s=secOf(w,key);return s?s.items.filter((i:any)=>!i.hidden).map((i:any)=>String(i.name)):null}
function itemOf(w:any,key:string){const p=key.split(SEP),d=p.pop()!;const s=secOf(w,p.join(SEP));return s?.items.find((i:any)=>!i.hidden&&norm(i.name)===norm(d))}
const menuVisible=(w:any,name:string)=>JSON.stringify((menuOf(w,name)?.sections??[]).map((s:any)=>[s.name,s.items.filter((i:any)=>!i.hidden).map((i:any)=>[i.name,i.price,i.available!==false])]))
const allVisible=(w:any)=>JSON.stringify((w?.menus??[]).map((m:any)=>[m.name,menuVisible(w,m.name)]))
const isPdf=(r:string)=>/whatsapp-pdf|https?:\/\/\S+\.pdf\b/i.test(r)
function rx(s:string){return s.startsWith('(?i)')?new RegExp(s.slice(4),'iu'):new RegExp(s,'u')}

/** Confronto di un'attesa sullo stato `w` (dopo il passo), `prev` (prima del passo), `w0` (partenza). Ritorna le differenze leggibili. */
function check(e:Expect,ctx:{w:any,prev:any,w0:any,reply?:string,sources?:string[],ci:boolean}):string[]{
 const out:string[]=[],{w,prev,w0,ci}=ctx,N=(xs:string[])=>xs.map(x=>norm(x,ci))
 for(const [k,want] of Object.entries(e.sections??{})){const got=visible(w,k);if(!got){out.push(`${k}: sottomenu assente`);continue}
  const a=N(got),b=N(want);const ok=e.ordered?JSON.stringify(a)===JSON.stringify(b):JSON.stringify([...a].sort())===JSON.stringify([...b].sort())
  if(!ok)out.push(`${k}: atteso [${want.join(' | ')}] / ottenuto [${got.join(' | ')}]`)}
 for(const [k,want] of Object.entries(e.has??{})){const got=visible(w,k);if(!got){out.push(`${k}: sottomenu assente`);continue};const a=N(got);for(const x of want)if(!a.includes(norm(x,ci)))out.push(`${k}: manca «${x}» / ottenuto [${got.join(' | ')}]`)}
 for(const [k,bad] of Object.entries(e.hasNot??{})){const got=visible(w,k);if(!got)continue;const a=N(got);for(const x of bad)if(a.includes(norm(x,ci)))out.push(`${k}: non doveva esserci «${x}» / ottenuto [${got.join(' | ')}]`)}
 for(const k of e.keep??[]){const a=visible(w,k),b=visible(w0,k);if(JSON.stringify(a)!==JSON.stringify(b))out.push(`${k}: doveva restare com'era [${(b??[]).join(' | ')}] / ottenuto [${(a??[]).join(' | ')}]`)}
 for(const m of e.untouched??[]){if(m==='*'){if(allVisible(w)!==allVisible(w0))out.push('il menu doveva essere quello di partenza');continue}
  if(menuVisible(w,m)!==menuVisible(w0,m))out.push(`${m}: doveva restare quello di partenza`)}
 if(e.same&&allVisible(w)!==allVisible(prev))out.push('nessun piatto doveva cambiare in questo passo')
 for(const [k,p] of Object.entries(e.prices??{})){const it=itemOf(w,k);if(!it)out.push(`${k}: piatto assente`);else if(Number(it.price)!==p)out.push(`${k}: prezzo atteso ${p} / ottenuto ${it.price}`)}
 for(const [k,v] of Object.entries(e.available??{})){const it=itemOf(w,k);if(!it)out.push(`${k}: piatto assente`);else if((it.available!==false)!==v)out.push(`${k}: disponibile atteso ${v} / ottenuto ${it.available!==false}`)}
 for(const m of e.menuAbsent??[])if(menuOf(w,m))out.push(`Menu «${m}» doveva essere eliminato`)
 for(const m of e.menuPresent??[])if(!menuOf(w,m))out.push(`Menu «${m}» doveva esserci`)
 if(ctx.reply!==undefined){const r=ctx.reply
  for(const s of e.reply??[])if(!rx(s).test(r))out.push(`risposta senza /${s}/`)
  for(const s of e.notReply??[])if(rx(s).test(r))out.push(`risposta con /${s}/ (non doveva)`)
  if(e.pdf===true&&!isPdf(r))out.push('attesa una risposta col PDF')
  if(e.pdf===false&&isPdf(r))out.push('PDF inatteso')
  if(e.noModel&&(ctx.sources??[]).some(s=>s!=='rules'))out.push(`passo letto dal modello (${ctx.sources!.join(',')}), atteso il lettore deterministico`)}
 return out}

// ---------------- schema ----------------
function sectionKeysOf(e:any):string[]{return [...Object.keys(e.sections??{}),...Object.keys(e.has??{}),...Object.keys(e.hasNot??{}),...(e.keep??[])]}
function itemKeysOf(e:any):string[]{return [...Object.keys(e.prices??{}),...Object.keys(e.available??{})]}
function schemaErrors(c:Case,file:string):string[]{const err:string[]=[],P=`${file}/${c.id}`
 for(const k of Object.keys(c))if(!CASE_KEYS.has(k))err.push(`${P}: campo sconosciuto «${k}»`)
 if(!c.id||!c.source)err.push(`${P}: id e source obbligatori`)
 if(!Array.isArray(c.steps)||!c.steps.length)err.push(`${P}: steps vuoto`)
 let w0:any;try{w0=startMenu(c.start)}catch(e){err.push(`${P}: ${(e as Error).message}`);return err}
 const menus=new Set(w0.menus.map((m:any)=>m.name)),secs=new Set(w0.menus.flatMap((m:any)=>m.sections.map((s:any)=>m.name+SEP+s.name)))
 const created=new Set<string>([...c.steps.flatMap((s:any)=>[...(s.expect?.menuPresent??[]),...(s.expect?.menuAbsent??[])]),...(c.final?.menuPresent??[]),...(c.final?.menuAbsent??[])].filter((m:string)=>!menus.has(m))) // Menu creati dalla chat (corpus «crea menu» v227), come nel corpus v2
 const chkE=(e:any,where:string,keys:Set<string>)=>{if(!e)return
  for(const k of Object.keys(e))if(!keys.has(k))err.push(`${P} ${where}: attesa sconosciuta «${k}»`)
  for(const k of sectionKeysOf(e))if(!secs.has(k)&&!created.has(k.split(SEP)[0]!))err.push(`${P} ${where}: sottomenu «${k}» non esiste nella fixture ${c.start}`)
  for(const k of itemKeysOf(e)){const p=k.split(SEP);p.pop();if(!secs.has(p.join(SEP))&&!created.has(p[0]!))err.push(`${P} ${where}: sottomenu del piatto «${k}» non esiste`)}
  for(const m of [...(e.untouched??[]).filter((x:string)=>x!=='*'),...(e.menuAbsent??[]),...(e.menuPresent??[])])if(!menus.has(m)&&!created.has(m))err.push(`${P} ${where}: Menu «${m}» non esiste`)
  for(const s of [...(e.reply??[]),...(e.notReply??[])]){if(typeof s!=='string')err.push(`${P} ${where}: regex non stringa`);else try{rx(s)}catch{err.push(`${P} ${where}: regex non valida /${s}/`)}}
  for(const [k,v] of Object.entries(e.sections??{}))if(!Array.isArray(v))err.push(`${P} ${where}: ${k} non è una lista`)}
 c.steps?.forEach((s,i)=>{if(typeof s.m!=='string'||!s.m.trim())err.push(`${P} passo ${i}: m vuoto`)
  for(const k of Object.keys(s))if(!STEP_KEYS.has(k))err.push(`${P} passo ${i}: campo sconosciuto «${k}»`)
  if(s.wait!==undefined&&!(s.wait>0))err.push(`${P} passo ${i}: wait non valido`)
  chkE(s.expect,'passo '+i,EXPECT_KEYS)})
 chkE(c.final,'final',FINAL_KEYS)
 for(const [t,intent] of Object.entries(c.script??{})){for(const x of Array.isArray(intent)?intent:[intent])if(!INTENT_KINDS.has(x?.kind))err.push(`${P} script «${t}»: kind non valido`)
  if(!c.steps.some(s=>s.m===t))err.push(`${P} script «${t}»: nessun passo con questo testo`)}
 for(const k of ['changedFromV1','uncertain','note'] as const)if(c[k]!==undefined&&typeof c[k]!=='string')err.push(`${P}: ${k} deve essere testo`)
 if(file==='chat-vere'){if(JSON.stringify(c).match(/"num"\s*:/))err.push(`${P}: campo num vietato`);if(!c.at)err.push(`${P}: manca «at» (giorno e ora della chat vera)`)}
 return err}

describe('corpus-schema',()=>{
 it('JSON validi, coerenti con lo schema e con le fixture',()=>{
  const errs:string[]=[],ids=new Set<string>()
  for(const {file,cases} of corpus){expect(Array.isArray(cases),file).toBe(true)
   for(const c of cases){if(ids.has(c.id))errs.push(`id doppio ${c.id}`);ids.add(c.id);errs.push(...schemaErrors(c,file))}}
  expect(errs).toEqual([])})
 it('chat vere: tutte le sessioni, solo i messaggi (niente numeri)',()=>{
  const cv=corpus.find(x=>x.file==='chat-vere')!.cases,real=`${process.env.HOME}/.config/tako-webapp/bot-rl-20261029/replay-real-1030.json`
  expect(cv.length).toBeGreaterThanOrEqual(28)
  if(!existsSync(real))return // fuori dal repo: controllo solo dove c'è
  const sess=JSON.parse(readFileSync(real,'utf8')) as {start:string,msgs:string[]}[]
  const got=new Map(cv.map(c=>[c.source.replace(/^replay-real-1030 /,''),c.steps.filter(s=>!s.added).map(s=>s.m)]))
  for(const s of sess)expect(got.get(s.start),s.start).toEqual(s.msgs)
  expect(sess.reduce((a,s)=>a+s.msgs.length,0)).toBe(164)})
 it('conteggio per gruppo',()=>{const rows=corpus.map(({file,cases})=>`${file.padEnd(17)} ${String(cases.length).padStart(4)} casi  ${String(cases.filter(c=>c.changedFromV1||c.steps.some(s=>s.changedFromV1)).length).padStart(3)} changedFromV1  ${String(cases.filter(c=>c.uncertain||c.steps.some(s=>s.uncertain)).length).padStart(3)} incerti`)
  console.log('corpus v2→v3\n'+rows.join('\n')+`\ntotale ${corpus.reduce((a,x)=>a+x.cases.length,0)} casi`);expect(rows.length).toBe(files.length)})})

// ---------------- conversazioni ----------------
type Mods={runConversation:(m:any[],menu:any,o?:any)=>Promise<{replies:string[],menus:any[],states:any[]}>,FakePlanReader:new(x:any)=>{readPlan:(t:string,s:any,st:any)=>Promise<any[]>}}
async function engine():Promise<Mods|null>{try{
 const h:any=await import('../../apps/server/src/bot-v3/harness.ts')
 const p:any=await import('../../apps/server/src/bot-v3/haiku.ts')
 return typeof h.runConversation==='function'&&typeof p.FakePlanReader==='function'?{runConversation:h.runConversation,FakePlanReader:p.FakePlanReader}:null}catch{return null}}
const mods=await engine()
const summary=new Map<string,{ok:number,tot:number,fails:string[]}>()
afterAll(()=>{if(!summary.size)return;const lines=[...summary].map(([f,s])=>`${f.padEnd(17)} ${s.ok}/${s.tot}`+(s.fails.length?'\n   '+s.fails.slice(0,40).join('\n   '):''))
 console.log('corpus v2→v3 — esito\n'+lines.join('\n'))})
const toMs=(at?:string)=>{if(!at)return Date.parse('2026-10-30T09:00:00Z');const m=at.match(/^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d)/);if(!m)return Date.parse('2026-10-30T09:00:00Z')
 const utc=Date.UTC(+m[1]!,+m[2]!-1,+m[3]!,+m[4]!,+m[5]!),off=utc<Date.UTC(2026,9,25,1)?2:1;return utc-off*3600_000} // Europe/Rome: ora legale fino al 25/10/2026

async function runCase(c:Case,M:Mods,v3=false):Promise<string[]>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(toMs(c.at))
 const script=c.script??{},calls:{text:string,source:string}[]=[]
 // il v3 legge PRIMA con le regole (segmentatore + regole v2) e chiama il lettore solo se non bastano: qui il lettore finto è a piano se lo
 // script ha un array (passi di Haiku), altrimenti il FakeReader v2 (regole → script → other) adattato
 // nel v3 le regole girano prima (rulesTurn): il lettore finto è SOLO lo script (un passo o un piano), mai una seconda passata di regole
 const fakeP=new M.FakePlanReader(Object.fromEntries(Object.entries(script).map(([k,v])=>[k,(Array.isArray(v)?v:[v]).map((x:any)=>({confidence:0.95,...x,source:'haiku'}))])))
 const reader={readPlan:async(t:string,s:any,st:any)=>{const steps=await fakeP.readPlan(t,s,st);for(const i of steps)calls.push({text:norm(t),source:i?.source??'?'});return steps}}
 // i vocali del corpus v2 viaggiano come testo (come nel runner v2: il banco finto non allega il PDF ai vocali); solo i casi v3 usano il percorso vocale vero
 const msgs:any[]=[];for(const s of c.steps){if(s.wait)msgs.push({wait:s.wait});msgs.push(s.voice&&v3?{voice:s.m}:s.m)}
 const w0=startMenu(c.start),r=await M.runConversation(msgs,c.start==='victoria'?'victoria':structuredClone(w0),{reader})
 const out:string[]=[],ci=!!c.caseInsensitive
 c.steps.forEach((s,i)=>{if(!s.expect)return
  const d=check(s.expect,{w:r.menus[i+1],prev:r.menus[i],w0:r.menus[0],reply:r.replies[i]??'',sources:calls.filter(x=>x.text===norm(s.m)).map(x=>x.source),ci})
  for(const x of d)out.push(`passo ${i+1} «${s.m.slice(0,60)}»: ${x}`)
  if(d.length)out.push(`   risposta: ${(r.replies[i]??'').replace(/\n/g,' ⏎ ').slice(0,300)}`)})
 if(c.final)for(const x of check(c.final as Expect,{w:r.menus[r.menus.length-1],prev:r.menus[r.menus.length-2],w0:r.menus[0],ci}))out.push('finale: '+x)
 return out}

for(const {file,cases} of corpus)describe('corpus '+file,()=>{
 const sum={ok:0,tot:0,fails:[] as string[]};summary.set(file,sum)
 for(const c of cases)(mods?it:it.skip)(`${c.id} — ${c.source}`.slice(0,150),async()=>{sum.tot++
  const d=await runCase(c,mods!,file.startsWith('v3/'));if(d.length)sum.fails.push(`${c.id}: ${d[0]}`);else sum.ok++
  expect(d,`${c.id}\n${d.join('\n')}`).toEqual([])},60000)})
