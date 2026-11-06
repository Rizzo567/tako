/** SOLO TEST (vitest). Conversazione col motore v3 (copia di ../bot-v2/harness.ts) attraverso il webhook vero (routes/twilio-menu.ts → aggancio → bot-v2/route.ts),
 * sullo stesso DB finto di tests/eval/route-harness.ts (locale QA finto, numero finto, `settings:{botEngine:'v3'}`), Twilio finto,
 * nessuna rete. Stessa forma di `play()` dei test v1: `menus[0]` = menu di partenza, `menus[i+1]` = menu pubblicato dopo il messaggio i.
 *
 * Mock: il file di test dichiara (come i test v1, sono «hoisted» solo lì):
 *   vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
 *   vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
 *   vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
 * (percorsi relativi a tests/bot-v3/). Nessun import statico del server qui: i moduli si caricano dopo i mock.
 * Fuori da `apps/server/src` (tests/…) si importa per URL calcolato, così `tsc -p apps/server` non esce dal rootDir. */
import {vi} from 'vitest'
import type {Reader} from '../bot-v2/types.js'
import type {State3 as State} from './types.js'

export type EvalMenu={menus:any[],design?:Record<string,unknown>}
/** Un messaggio scritto del titolare, un vocale (`voice` = trascrizione già pronta, Whisper finto), oppure minuti che passano (orologio finto). */
export type Message=string|{voice:string}|{wait:number}|{photo:{caption:string,bytes:Uint8Array,type?:string}}
export type Conversation={replies:string[],menus:any[],states:State[]}

const ROOT='../../../../'
const at=(p:string)=>new URL(ROOT+p,import.meta.url).href
const load=(p:string):Promise<any>=>import(/* @vite-ignore */at(p))
const realFetch=globalThis.fetch

/** Copia della struttura di Victoria (tests/fixtures/victoria-struttura-1029.json), id deterministici come `victoria()` dei test v1. */
export async function victoriaMenu():Promise<EvalMenu>{
 const {readFileSync}=await import('node:fs'),STRUCT=JSON.parse(readFileSync(new URL(ROOT+'tests/fixtures/victoria-struttura-1029.json',import.meta.url),'utf8')) as any[]
 let n=0;const id=(p:string)=>p+'-5555-4555-8555-'+String(++n).padStart(12,'0')
 return{menus:STRUCT.map(m=>{const sections=m.sections.map((s:any)=>({id:id('7c000000'),name:s.name,items:s.items.map(([nm,price,h]:[string,number,boolean?])=>({id:id('5c000000'),name:nm,price,...(h?{hidden:true}:{})}))}))
  return{id:id('6c000000'),name:m.name,type:m.type,...(m.pricing==='fisso'?{pricing:'fisso',formulas:m.formulas.map((f:any)=>({id:id('5d000000'),name:f.name,price:f.price,note:f.note,sectionIds:f.secs.map((i:number)=>sections[i].id),translations:{}}))}:{}),sections}}),design:{}}}

/** Gira la conversazione. `replies[i]` / `states[i]` = risposta e stato salvato dopo l'i-esimo messaggio (scritto o vocale; le attese non contano).
 * `opts.reader` = lettore (default `FakeReader` del modulo lettore: regole + mappa vuota); `opts.settings` si aggiunge a `{botEngine:'v3'}`. */
export async function runConversation(messages:Message[],menu:'victoria'|EvalMenu,opts:{reader?:Reader,settings?:Record<string,unknown>,/** false = il locale non può servire il PDF (prova/spento) */pdf?:boolean,
 /** lettore di PRODUZIONE (regole → Haiku) con l'API Anthropic finta: riceve ogni chiamata (url, init) e risponde; chiave finta impostata */anthropic?:(url:string,init:any)=>Promise<Response>}={}):Promise<Conversation>{
 if(!vi.isFakeTimers())vi.useFakeTimers({toFake:['Date']})
 const RH=await load('tests/eval/route-harness.ts'),{brainSql,resetBrainTables}=await load('tests/eval/adapters/new-bot.ts')
 const {_lexiconCache}=await import('../lib/dish-lexicon.js'),{workspaceSchema}=await import('../lib/menu-workspace-contract.js'),route=await import('./route.js')
 Object.assign(process.env,{JWT_SECRET:process.env.JWT_SECRET&&process.env.JWT_SECRET.length>=16?process.env.JWT_SECRET:'j'.repeat(48),WEB_ORIGIN:process.env.WEB_ORIGIN||'https://takoitalia.com'})
 // mai una chiamata vera: senza `opts.anthropic` niente chiave (un lettore Haiku deve fallire, non uscire in rete)
 if(opts.anthropic)process.env.ANTHROPIC_API_KEY='eval-anthropic-key';else delete process.env.ANTHROPIC_API_KEY
 const reader:any=opts.reader??(opts.anthropic?null:await defaultReader())
 const start=structuredClone(menu==='victoria'?await victoriaMenu():menu)
 RH.installNet(null,realFetch,opts.anthropic?{setConversation(){},async handle(u:string,i:any){return{response:await opts.anthropic!(u,i),tokens:0,ms:0}}}:null);resetBrainTables();_lexiconCache.clear();route.setV3Reader(reader)
 // il locale serve il PDF (attivo, non in prova): nel DB finto del route manca la riga
 const extraSql=(t:string,p:unknown[])=>t.startsWith('SELECT active,settings FROM restaurants')?[{active:opts.pdf!==false,settings:{timezone:'Europe/Rome'}}]:brainSql(t,p)
 const states:State[]=[]
 const live=()=>{const x=RH.S.proposals.get(RH.phone);return x&&x.exp>Date.now()?x.command:null}
 try{
  const run=await RH.createRouteBot({name:'v3',settings:{botEngine:'v3',...(opts.settings??{})},extraSql,afterTurn:(i:number)=>{const c=live();states[i]=(c?.kind==='v3'||c?.kind==='v2')?structuredClone(c.saved.state):{kind:'idle'}}})
   .run({id:'bot-v3',family:'manuel',menu:'v3',turns:messages.map(m=>typeof m==='string'?{text:m}:'voice' in m?{voice:m.voice}:'photo' in m?{photo:m.photo}:{wait:m.wait}),changes:[]},structuredClone(start),{restaurant:'Victoria (copia)'})
  return{replies:run.turns.map((t:any)=>String(t.reply).replace(/^Sono l.*?persona\.\s*/s,'')),menus:[workspaceSchema.parse(structuredClone(start)),...run.turns.map((t:any)=>t.menuAfter)],states}}
 finally{route.setV3Reader(null);if(opts.anthropic)delete process.env.ANTHROPIC_API_KEY}}

/** Lettore finto a piano senza regole: nel v3 le regole girano PRIMA (rulesTurn); un FakeReader v2 le rifarebbe e maschererebbe i casi in cui il v2 legge «cortesia» un messaggio con comandi. */
async function defaultReader():Promise<any>{const {FakePlanReader}=await import('./haiku.js');return new FakePlanReader()}
