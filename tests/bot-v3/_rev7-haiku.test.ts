// Revisione 7: il MODELLO VERO (Haiku 5.5, lettore a piano del v3) end-to-end sui messaggi liberi. Non è un test di accettazione e non asserisce:
// gira solo con REV7_LIVE=1 e legge la chiave da ~/.config/tako-webapp/anthropic.env (mai stampata, mai scritta). Rete solo verso api.anthropic.com.
//   REV7_LIVE=1 npx vitest run tests/bot-v3/_rev7-haiku.test.ts                       → e2e sul corpus (tests/bot-v3/corpus/_rev7-corpus.json)
//   REV7_LIVE=1 REV7_MODE=variants REV7_IDS=V08,P05,… REV7_VARIANTS=base,v1 npx vitest run tests/bot-v3/_rev7-haiku.test.ts → varianti di PLAN_RULES
// Uscita JSON in REV7_OUT (default /tmp/rev7-*.json). Tetto di chiamate condiviso fra i lanci: file REV7_BUDGET (default /tmp/rev7-calls.txt), max 400.
import {it,vi} from 'vitest'
import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {homedir} from 'node:os'
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)

const realFetch=globalThis.fetch
const ROOT=new URL('../../',import.meta.url)
const MODE=process.env.REV7_MODE||'e2e',LIMIT=400,BUDGET=process.env.REV7_BUDGET||'/tmp/rev7-calls.txt'
const loadKey=()=>{const t=readFileSync(homedir()+'/.config/tako-webapp/anthropic.env','utf8'),m=t.match(/^\s*(?:export\s+)?ANTHROPIC_API_KEY\s*=\s*["']?([^"'\s]+)/m);if(!m)throw new Error('chiave assente');return m[1]!}
let used=existsSync(BUDGET)?Number(readFileSync(BUDGET,'utf8'))||0:0
const spend=()=>{if(used>=LIMIT)throw new Error('rev7: tetto di '+LIMIT+' chiamate raggiunto');used++;writeFileSync(BUDGET,String(used))}

/** Varianti del system del piano (solo il primo blocco, come `planRequestBody`): `base` = PLAN_RULES com'è. */
const VARIANTS:Record<string,(base:string)=>string>={
 base:b=>b,
 // v1: regole mirate ai difetti visti nel giro e2e (rapporto, «Prompt: proposte con prova»); in coda alla sezione del piano
 v1:b=>b+`

Prezzi, domande e conferme:
- Piatto NUOVO con prezzo in un elenco o in una sostituzione: il prezzo resta attaccato al nome, in cifre («nei dolci metti il tiramisù a 5 e la panna cotta a 4,50» → names=["tiramisù a 5","panna cotta a 4,50"]; «togli X e metti gli gnocchi al ragù a undici» → in=["gnocchi al ragù a 11"]). Mai un passo "price" in più per lo stesso piatto nuovo, mai il prezzo solo nel campo price di un "list"/"swap".
- "price" solo per un piatto che c'è già in carta («il caffè da domani costa 1,60», «il polpo a 19»).
- Domande: «quanto costa X?», «c'è X?» → "ask_info" what="presence", name=X; «i prezzi dei burger», «cosa c'è nei primi» → "ask_info" what="section", section = il sottomenu. Sono domande chiare: confidence alta.
- "yes" SOLO se lo stato in sospeso non è «nessuno»: senza niente in sospeso «ok perfetto, poi…» / «va bene, allora…» non è un passo.
- «X è finito, al suo posto metti Y» = UN passo "swap" (non "availability" + "swap").
- Nei nomi non aggiungere parole che il titolare non ha detto («la margherita» → "margherita", mai "Pizza Margherita").`,
 // v2: v1 + nome come in carta quando il piatto è chiaramente quello
 v2:b=>VARIANTS.v1!(b)+`
- Piatto GIÀ in carta (togli, prezzo, finito): se è chiaramente uno dei piatti della lista qui sotto anche se detto in breve («il prosecco» → "BOLLICINE PROSECCO", «la lugana» → "BIANCO FERMI LUGANA"), scrivi il nome come è in carta; se potrebbe essere più di uno, scrivilo come l'ha detto il titolare.`,
 // v3: v1 + vocali senza punteggiatura
 v3:b=>VARIANTS.v1!(b)+`
- I vocali arrivano senza punteggiatura: ogni verbo («togli», «metti», «finito», «mandami») o prezzo («a sette») chiude una richiesta («togli la caprese la bruschetta a sette finito il fritto misto» = remove caprese, price bruschetta 7, availability fritto misto). I numeri in lettere sono cifre («dodici e cinquanta» = 12,50).`,
 // v4: v3 + Menu «la carta», «la pizza X», opzioni solo nei Menu a prezzo fisso (dai residui di v3)
 v4:b=>VARIANTS.v3!(b)+`
- «la carta», «il menu alla carta» = il Menu che si chiama così (menu="Alla carta" se c'è), mai "tutti".
- «la pizza X», «la pinsa X», «il panino X»: se in carta c'è X, il piatto è X (senza la parola pizza/pinsa/panino) ed è un piatto GIÀ in carta.
- "formula_price" solo per i Menu «(prezzo fisso)»; in un Menu «(alla carta)» il prezzo di «menu completo», «menù del giorno»… è un passo "price" sul piatto con quel nome.`,
}

type Call={turn:number,ms:number,status:number,inTok:number,cacheRead:number,cacheWrite:number,outTok:number,stop:string,steps:any[]|null,err?:string}
const compact=(s:any)=>{const o:any={k:s.kind,c:s.confidence};for(const f of ['menu','menus','sections','all_sections','keep','section','what','formula','lists','replace','out','in','names','n','phrase','how','name','price','available']){const v=s[f];if(v===null||v===undefined||v===false||v===''||(Array.isArray(v)&&!v.length)||(f==='how'&&v==='none')||(f==='what'&&v==='none'))continue;o[f]=v};return o}
async function liveCall(init:any,variant:string|null,calls:Call[],K:string,turn:number):Promise<Response>{
 const b=JSON.parse(String(init.body));if(variant!==null)b.system[0].text=variant
 spend();const t0=performance.now();let res:Response
 try{res=await realFetch('https://api.anthropic.com/v1/messages',{method:'POST',headers:{'x-api-key':K,'anthropic-version':'2023-06-01','content-type':'application/json'},body:JSON.stringify(b),signal:init.signal})}
 catch(e){calls.push({turn,ms:Math.round(performance.now()-t0),status:0,inTok:0,cacheRead:0,cacheWrite:0,outTok:0,stop:'',steps:null,err:String((e as any)?.name||e)});throw e}
 const txt=await res.text(),ms=Math.round(performance.now()-t0);let data:any={};try{data=JSON.parse(txt)}catch{}
 const u=data?.usage??{},content=(Array.isArray(data?.content)?data.content:[]).filter((x:any)=>x?.type==='text').map((x:any)=>x.text).join('')
 let steps:any[]|null=null;try{steps=(JSON.parse(content).steps as any[]).map(compact)}catch{}
 calls.push({turn,ms,status:res.status,inTok:Number(u.input_tokens)||0,cacheRead:Number(u.cache_read_input_tokens)||0,cacheWrite:Number(u.cache_creation_input_tokens)||0,outTok:Number(u.output_tokens)||0,stop:String(data?.stop_reason??''),steps,...(res.ok?{}:{err:String(data?.error?.type??res.status)})})
 return new Response(txt,{status:res.status,headers:{'content-type':'application/json'}})}

const plainS=(s:string)=>s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'')
/** giudizio automatico del piano (poi riletto a mano): kinds nell'ordine fra le alternative, parole chiave e prezzi presenti nei passi */
function judge(c:any,steps:any[]|null){if(!steps)return{kinds:'(nessuna lettura)',ok:false,why:'invalido'}
 const kinds=steps.map(s=>s.k).join(','),alts=String(c.want).split('/').map((x:string)=>x.trim())
 const kOk=alts.includes(kinds),blob=plainS(JSON.stringify(steps.filter(s=>s.k!=='other')))
 const miss=(c.keys as string[]).filter(k=>!blob.includes(plainS(k))),prices=steps.map(s=>s.price).filter((p:any)=>typeof p==='number')
 const pMiss=(c.prices as number[]).filter(p=>!prices.some((q:number)=>Math.abs(q-p)<0.001))
 return{kinds,ok:kOk&&!miss.length&&!pMiss.length,why:[kOk?'':'kinds',miss.length?'nomi:'+miss.join('|'):'',pMiss.length?'prezzi:'+pMiss.join('|'):''].filter(Boolean).join(' ')}}

const flat=(w:any)=>{const o:Record<string,string>={};for(const m of w.menus)for(const s of m.sections)for(const i of s.items)o[m.name+' › '+s.name+' › '+i.name]=JSON.stringify({p:i.price,a:i.available,h:i.hidden});return o}
const diff=(a:any,b:any)=>{if(!a||!b)return[];const x=flat(a),y=flat(b),out:string[]=[];for(const k of new Set([...Object.keys(x),...Object.keys(y)]))if(x[k]!==y[k])out.push(`${k}: ${x[k]??'—'} → ${y[k]??'—'}`)
 const fx=JSON.stringify(a.menus.map((m:any)=>[m.name,m.formulas?.map((f:any)=>[f.name,f.price])])),fy=JSON.stringify(b.menus.map((m:any)=>[m.name,m.formulas?.map((f:any)=>[f.name,f.price])]));if(fx!==fy)out.push('formule: '+fx+' → '+fy);return out}
const pf=()=>JSON.parse(readFileSync(new URL('tests/fixtures/portofranco-1106.json',ROOT),'utf8'))
const corpus=()=>{const all:any[]=JSON.parse(readFileSync(new URL('tests/bot-v3/corpus/_rev7-corpus.json',ROOT),'utf8')),ids=process.env.REV7_IDS?.split(',').map(s=>s.trim()).filter(Boolean);return ids?.length?all.filter(c=>ids.includes(c.id)):all}

it.skipIf(!process.env.REV7_LIVE||MODE!=='e2e')('rev7 e2e: Haiku vero sul corpus',async()=>{
 const K=loadKey(),{runConversation}=await import('../../apps/server/src/bot-v3/harness.ts'),{PLAN_RULES}=await import('../../apps/server/src/bot-v3/haiku.js'),out:any[]=[]
 const sys=process.env.REV7_VARIANT?VARIANTS[process.env.REV7_VARIANT]!(PLAN_RULES):null // e2e con una variante del prompt (stesso motore)
 for(const c of corpus()){const calls:Call[]=[]
  const r=await runConversation([c.voice?{voice:c.text}:c.text,'sì'],c.menu==='victoria'?'victoria':pf(),{anthropic:async(_u:string,init:any)=>{const t=String(JSON.parse(String(init.body)).messages[0].content);return liveCall(init,sys,calls,K,/«sì»$/.test(t.trim())?2:1)}})
  const first=calls.filter(x=>x.turn===1),last=first[first.length-1]
  out.push({...c,rules:!first.length,calls,judge:first.length?judge(c,last!.steps):null,reply1:r.replies[0],state1:r.states[0]?.kind,diff1:diff(r.menus[0],r.menus[1]),reply2:r.replies[1],state2:r.states[1]?.kind,diff2:diff(r.menus[1],r.menus[2])})
  writeFileSync(process.env.REV7_OUT||'/tmp/rev7-e2e.json',JSON.stringify({used,cases:out},null,1))}},3_600_000)

// Riproduzioni SENZA rete (lettore finto con il piano esatto letto da Haiku nel giro e2e): REV7_REPRO=1
it.skipIf(!process.env.REV7_REPRO)('rev7 riproduzioni col piano di Haiku',async()=>{
 const {runConversation,victoriaMenu}=await import('../../apps/server/src/bot-v3/harness.ts'),{FakePlanReader}=await import('../../apps/server/src/bot-v3/haiku.js')
 const v=await victoriaMenu(),id=(n:string)=>v.menus.find((m:any)=>m.name===n).id,out:string[]=[]
 const CASES:{id:string,msgs:string[],plan:any[]}[]=[
  {id:'R-formule',msgs:['il completo della cena portalo a diciassette e il solo primo a dodici e cinquanta','sì','sì'],plan:[{kind:'formula_price',menu:{id:id('Menu Cena')},formula:'completo',price:17},{kind:'formula_price',menu:{id:id('Menu Cena')},formula:'solo primo',price:12.5}]},
  {id:'R-formule-prezzi-giorno',msgs:['solo secondo del giorno a 10,50 e solo primo a 9,50 xx','sì','sì'],plan:[{kind:'formula_price',menu:{id:id('Menu Giorno')},formula:'solo secondo',price:10.5},{kind:'formula_price',menu:{id:id('Menu Giorno')},formula:'solo primo',price:9.5}]},
  {id:'R-formule-menu-diversi',msgs:['completo cena 17 e completo giorno 13 xx','sì','sì'],plan:[{kind:'formula_price',menu:{id:id('Menu Cena')},formula:'completo',price:17},{kind:'formula_price',menu:{id:id('Menu Giorno')},formula:'completo',price:13}]},
  {id:'R-pdf-tutti',msgs:['oggi è finito il fritto misto mandami tutti i menu','sì'],plan:[{kind:'availability',name:'Fritto misto con verdure',available:false},{kind:'pdf',menu:'all'}]},
 ]
 for(const c of CASES){const r=await runConversation(c.msgs,'victoria',{reader:new FakePlanReader({[c.msgs[0]!]:c.plan}) as any})
  out.push('#### '+c.id);c.msgs.forEach((m,k)=>out.push('>> '+m,r.replies[k]!,'[stato '+r.states[k]?.kind+'] '+diff(r.menus[k],r.menus[k+1]).join(' ; ')))}
 writeFileSync(process.env.REV7_OUT||'/tmp/rev7-repro.txt',out.join('\n'))},120000)

it.skipIf(!process.env.REV7_LIVE||MODE!=='variants')('rev7 varianti di PLAN_RULES',async()=>{
 const K=loadKey(),{victoriaMenu}=await import('../../apps/server/src/bot-v3/harness.ts'),{workspaceSchema}=await import('../../apps/server/src/lib/menu-workspace-contract.js')
 const {catalogOf,ruleMenusOf}=await import('../../apps/server/src/bot-v2/route.js'),{HaikuPlanReader,PLAN_RULES}=await import('../../apps/server/src/bot-v3/haiku.js')
 const snapOf=(w0:any)=>{const w=workspaceSchema.parse(w0),{refs,sections}=catalogOf(w);return{menus:ruleMenusOf(w),sections,items:refs,history:[],now:Date.now(),lexicon:null} as any}
 const snaps={victoria:snapOf(await victoriaMenu()),portofranco:snapOf(pf())} as Record<string,any>
 const names=(process.env.REV7_VARIANTS||'base').split(','),out:any[]=[]
 for(const v of names){const sys=VARIANTS[v]!(PLAN_RULES)
  for(const c of corpus()){const calls:Call[]=[],errs:string[]=[]
   const reader=new HaikuPlanReader({key:'x',fetch:(_u,init)=>liveCall(init,sys,calls,K,1),onError:e=>errs.push(e)})
   const t0=performance.now(),plan=await reader.readPlan(c.text,snaps[c.menu],{kind:'idle'}),ms=Math.round(performance.now()-t0)
   const last=calls[calls.length-1]
   out.push({variant:v,id:c.id,text:c.text,want:c.want,ms,calls,errs,parsed:plan.map((s:any)=>s.kind+(s.kind==='other'?'('+s.confidence+')':'')).join(','),judge:judge(c,last?.steps??null)})
   writeFileSync(process.env.REV7_OUT||'/tmp/rev7-variants.json',JSON.stringify({used,rows:out},null,1))}}},3_600_000)
