// 30/10 sera (decisione Manuel «qualsiasi dubbio il bot lo chiede al ristoratore»): i percorsi che indovinavano ancora — sostituzione
// del giorno, sessione «stasera…», messaggio per un altro Menu / con prezzi mentre una proposta aspetta, «separati» da solo.
// Il planner finto ripete la risposta che il modello vero ha dato dal vivo (o le varianti plausibili).
import {afterAll,describe,expect,it,vi} from 'vitest'
import {readFileSync} from 'node:fs'
vi.hoisted(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-10-30T09:00:00Z'))})
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('./route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('./route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('./route-harness.js')).storeMock)
import {closeHarness,createRouteBot,installNet} from './route-harness.js'
import {brainSql,resetBrainTables} from './adapters/new-bot.js'
import {createFakeHaiku,A,P,Q,code,secCode,type Planner,type FakeCtx} from './fake-haiku.js'
import {ruleTurn,parseInsert,type RuleMenu} from '../../apps/server/src/lib/owner-brain-svuota.js'
import {pdfIntent} from '../../apps/server/src/lib/twilio-menu-nlu.js'
import {menusIn} from '../../apps/server/src/lib/owner-brain-svuota.js'
import {splitPieces} from '../../apps/server/src/lib/dish-split.js'
import {_lexiconCache} from '../../apps/server/src/lib/dish-lexicon.js'
import {workspaceSchema} from '../../apps/server/src/lib/menu-workspace-contract.js'
import {catalogOf} from '../../apps/server/src/lib/owner-brain-eval.js'
import type {Conversation,EvalMenu,Turn} from './types.js'

const realFetch=globalThis.fetch
afterAll(()=>closeHarness())
const plainT=(s:string)=>s.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim()

// ---------------- copia della struttura di Victoria ----------------
const STRUCT=JSON.parse(readFileSync(new URL('../fixtures/victoria-struttura-1029.json',import.meta.url),'utf8')) as any[]
let n=0;const id=(p:string)=>p+'-5555-4555-8555-'+String(++n).padStart(12,'0')
function victoria():EvalMenu{n=0
 return{menus:STRUCT.map(m=>{const sections=m.sections.map((s:any)=>({id:id('7c000000'),name:s.name,items:s.items.map(([nm,price,h]:[string,number,boolean?])=>({id:id('5c000000'),name:nm,price,...(h?{hidden:true}:{})}))}))
  return{id:id('6c000000'),name:m.name,type:m.type,...(m.pricing==='fisso'?{pricing:'fisso',formulas:m.formulas.map((f:any)=>({id:id('5d000000'),name:f.name,price:f.price,note:f.note,sectionIds:f.secs.map((i:number)=>sections[i].id),translations:{}}))}:{}),sections}}) as any,design:{}}}
const W0=workspaceSchema.parse(victoria()),CAT=catalogOf(W0)
const MENUS:RuleMenu[]=(W0.menus as any[]).map(m=>({id:m.id,name:m.name,pricing:m.pricing==='fisso'?'fisso':'carta',formulas:(m.formulas??[]).map((f:any)=>({id:f.id,name:f.name,price:Number(f.price)}))}))
const M=(w:any,name:string)=>w.menus.find((m:any)=>m.name===name)
const secItems=(w:any,menu:string,sec:string)=>M(w,menu).sections.find((s:any)=>s.name===sec).items.filter((i:any)=>!i.hidden).map((i:any)=>i.name)
const allItems=(w:any)=>JSON.stringify(w.menus.map((m:any)=>[m.name,m.sections.map((s:any)=>[s.name,s.items.map((i:any)=>i.name+':'+i.price+(i.hidden?':h':''))])]))
const shape=(w:any)=>JSON.stringify(w.menus.map((m:any)=>({name:m.name,pricing:m.pricing??null,formulas:(m.formulas??[]).map((f:any)=>[f.name,f.price]),sections:m.sections.map((s:any)=>s.name)})))


// ---------------- route ----------------
Object.assign(process.env,{JWT_SECRET:'j'.repeat(48),WEB_ORIGIN:'https://takoitalia.com'})
// il locale serve il PDF (attivo, non in prova): nel DB finto del route manca la riga
const sqlPdf=(t:string,p:unknown[])=>t.startsWith('SELECT active,settings FROM restaurants')?[{active:true,settings:{timezone:'Europe/Rome'}}]:brainSql(t,p)
const base:Planner=c=>{const m=plainT(c.message);if(/^(?:annulla|annulla l ultima)$/.test(m))return P('change',[A('undo_last')],'Ok, annullo.');return P('chat',[],'MODELLO')}
async function play(turns0:(Turn|string)[],planner:Planner=base,o:{slowMs?:number}={}){const turns=turns0.map(t=>typeof t==='string'?{text:t}:t) as Turn[]
 const fake=createFakeHaiku(planner),slow=o.slowMs?{...fake,handle:async(u:string,i:any)=>{await new Promise(r=>setTimeout(r,o.slowMs));return fake.handle(u,i)}}:fake
 installNet(null,realFetch,slow as any);resetBrainTables();_lexiconCache.clear();process.env.ANTHROPIC_API_KEY='eval-anthropic-key'
 const c:Conversation={id:'dubbio-1030',family:'manuel',menu:'victoria',turns,changes:[]}
 const run=await createRouteBot({name:'haiku',settings:{botBrain:true,botEngine:'haiku'},extraSql:sqlPdf}).run(c,structuredClone(victoria()),{restaurant:'Victoria (copia)'})
 return{replies:run.turns.map(t=>t.reply.replace(/^Sono l.*?persona\.\s*/s,'')),menus:[workspaceSchema.parse(victoria()),...run.turns.map(t=>t.menuAfter as any)] as any[]}}
const last=(r:{menus:any[]})=>r.menus[r.menus.length-1]
const CENA=(w:any,sec:string)=>secItems(w,'Menu Cena',sec)
const PDF_CENA=/Ecco il PDF da stampare: \*Menu Cena\*/
const SECS=CAT.sections.filter(s=>s.menu==='Menu Cena')


const same=(r:{menus:any[]},i:number,j:number)=>expect(allItems(r.menus[j])).toBe(allItems(r.menus[i]))
const formula=(w:any,menu:string,f:string)=>M(w,menu).formulas.find((x:any)=>x.name===f).price
const names=(w:any)=>w.menus.flatMap((m:any)=>m.sections.flatMap((s:any)=>s.items.filter((i:any)=>!i.hidden).map((i:any)=>i.name as string)))
const base0=names(workspaceSchema.parse(victoria()))
/** nessun piatto NUOVO (rispetto alla copia di partenza) col nome che combacia */
const noDish=(w:any,re:RegExp)=>{const fresh=names(w).filter((n:string)=>!base0.includes(n));expect(fresh.filter((n:string)=>re.test(n))).toEqual([])}

const avail=(w:any,menu:string,sec:string,name:string)=>M(w,menu).sections.find((s:any)=>s.name===sec).items.find((i:any)=>i.name===name).available!==false
const AV=(on:boolean,name:string):Planner=>c=>{const m=plainT(c.message);if(/finit/.test(m))return P('change',[A('set_available',{item:code(c,'Nodino alla griglia'),value:false})],'Ok.')
 return on?P('change',[A('set_available',{item:code(c,name),value:true})],'Ok.'):P('clarify',[A('set_available',{item:code(c,'Nodino alla griglia'),value:true})],'Intendi il Nodino alla griglia del Menu cena?',{item_refs:[code(c,'Nodino alla griglia'),code(c,'Cotoletta di nodino'),code(c,'Cotoletta di nodino con contorno')],clarify:{question:'Intendi il Nodino alla griglia del Menu cena?',item_refs:[code(c,'Nodino alla griglia'),code(c,'Cotoletta di nodino'),code(c,'Cotoletta di nodino con contorno')],missing:[]}})}


const G=(w:any,sec:string)=>secItems(w,'Menu Giorno',sec)
const ASK=/piatto solo o sono (?:due|\d) piatti separati/
// Rigioca le chat VERE dei titolari (file fuori dal repo: TAKO_REPLAY=…/replay-real-*.json) sul codice di adesso, dalla copia di Victoria.
// Stampa ogni risposta; il modello finto risponde «MODELLO» (= il server non l'ha gestito da solo). Nessun dato vero nel repo.
const FILE=process.env.TAKO_REPLAY
describe.skipIf(!FILE)('replay chat vere',()=>{
 it('tutte le sessioni',async()=>{const S=JSON.parse(readFileSync(FILE!,'utf8')) as {start:string,num:string,msgs:string[]}[],out:string[]=[]
  for(const s of S){const r=await play(s.msgs);out.push('### '+s.start+' '+s.num);s.msgs.forEach((m,i)=>{const rep=(r.replies[i]??'').replace(/\n+/g,' ⏎ ');out.push('> '+m.replace(/\n/g,' ⏎ ')+'\n  '+rep.slice(0,330))})}
  require('node:fs').writeFileSync(process.env.TAKO_REPLAY_OUT??'/dev/null',out.join('\n'))},600000)})
