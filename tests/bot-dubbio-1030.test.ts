// 30/10 (chat vera di Luisa 10:30–10:39, decisione Manuel «nel dubbio chiede»): ogni dubbio → domanda al ristoratore, mai indovinare.
// Il planner finto ripete la risposta che il modello vero ha dato dal vivo (o le varianti plausibili).
import {afterAll,describe,expect,it,vi} from 'vitest'
import {readFileSync} from 'node:fs'
vi.hoisted(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-10-30T09:00:00Z'))})
vi.mock('../apps/server/src/lib/onboarding-chat.js',async()=>(await import('./eval/route-harness.js')).onboardingMock)
vi.mock('../packages/db/src/index.ts',async()=>(await import('./eval/route-harness.js')).dbMock)
vi.mock('../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('./eval/route-harness.js')).storeMock)
import {closeHarness,createRouteBot,installNet} from './eval/route-harness.js'
import {brainSql,resetBrainTables} from './eval/adapters/new-bot.js'
import {createFakeHaiku,A,P,Q,code,secCode,type Planner,type FakeCtx} from './eval/fake-haiku.js'
import {ruleTurn,parseInsert,type RuleMenu} from '../apps/server/src/lib/owner-brain-svuota.js'
import {pdfIntent} from '../apps/server/src/lib/twilio-menu-nlu.js'
import {menusIn} from '../apps/server/src/lib/owner-brain-svuota.js'
import {splitPieces} from '../apps/server/src/lib/dish-split.js'
import {_lexiconCache} from '../apps/server/src/lib/dish-lexicon.js'
import {workspaceSchema} from '../apps/server/src/lib/menu-workspace-contract.js'
import {catalogOf} from '../apps/server/src/lib/owner-brain-eval.js'
import type {Conversation,EvalMenu,Turn} from './eval/types.js'

const realFetch=globalThis.fetch
afterAll(()=>closeHarness())
const plainT=(s:string)=>s.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim()

// ---------------- copia della struttura di Victoria ----------------
const STRUCT=JSON.parse(readFileSync(new URL('./fixtures/victoria-struttura-1029.json',import.meta.url),'utf8')) as any[]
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
describe('D1) «fagiolini e patate» nei Contorni: chiede, non divide',()=>{
 const msg='I contorni sono fagiolini e patate, piselli in umido, melanzane fritte con aglio'
 it('messaggio vero → domanda, nessun «Fagiolini» o «Patate» da soli',async()=>{const r=await play(['Svuota menù pranzo',msg])
  expect(r.replies[1]).toMatch(ASK);expect(r.replies[1]).toMatch(/fagiolini e patate/i);expect(G(r.menus[2],'Contorni')).not.toContain('Fagiolini');expect(G(r.menus[2],'Contorni')).not.toContain('Patate')})
 for(const [ans,want] of [['1',['Fagiolini e patate']],['insieme',['Fagiolini e patate']],['2',['Fagiolini','Patate']],['separati',['Fagiolini','Patate']]] as const)
  it('risposta «'+ans+'» → '+want.join(' + '),async()=>{const r=await play(['Svuota menù pranzo',msg,ans]);const c=G(last(r),'Contorni')
   for(const x of want)expect(c).toContain(x);expect(c).toContain('Piselli in umido');expect(c).toContain('Melanzane fritte con aglio');expect(c.length).toBe(2+want.length)})
 it('«Inserisci … fagiolini e patate …» dopo «svuota i contorni» → domanda',async()=>{const r=await play(['Svuota menù pranzo','svuota i contorni del menu pranzo','Inserisci piselli in umido, fagiolini e patate, melanzane fritte con aglio'])
  expect(r.replies[2]).toMatch(ASK);expect(G(r.menus[3],'Contorni')).not.toContain('Patate')})})
describe('D2) virgole scritte: il pezzo fra due virgole è un piatto',()=>{
 it('«penne pomodoro salsiccia e melanzane» → domanda (mai «Penne pomodoro» + «Salsiccia» + «Melanzane» scritti a indovinare); «1» = un piatto',async()=>{const r=await play(['Svuota menù pranzo','I primi sono linguine al tonno, gnocchi ai formaggi con rucola e zafferano, penne pomodoro salsiccia e melanzane','1'])
  expect(r.replies[1]).toMatch(ASK);expect(G(r.menus[2],'Primi')).toEqual([])
  expect(G(r.menus[3],'Primi')).toEqual(['Linguine al tonno','Gnocchi ai formaggi con rucola e zafferano','Penne pomodoro salsiccia e melanzane'])})
 it('con «con» → scritto subito, un piatto',async()=>{const r=await play(['Svuota menù pranzo','I primi sono linguine al tonno, penne pomodoro con salsiccia e melanzane, gnocchi ai formaggi con rucola e zafferano'])
  expect(G(r.menus[2],'Primi')).toEqual(['Linguine al tonno','Penne pomodoro con salsiccia e melanzane','Gnocchi ai formaggi con rucola e zafferano'])})
 it('virgola dimenticata davanti a un piatto «da solo» → si chiede, niente scritto',async()=>{const r=await play(['Svuota menù pranzo','I primi sono linguine al tonno, gnocchi ai formaggi lasagne alla bolognese'])
  expect(r.replies[1]).toMatch(ASK);expect(G(r.menus[2],'Primi')).toEqual([])})})
describe('D3) un altro elenco mentre un dubbio aspetta la risposta',()=>{
 it('i secondi si uniscono alla proposta dei contorni; la risposta scrive tutto',async()=>{const r=await play(['Svuota menù pranzo','I contorni sono fagiolini e patate, piselli in umido','I secondi sono cotoletta di nodino, merluzzo gratinato','2'])
  expect(r.replies[2]).toMatch(/Ho unito tutto/);expect(r.replies[2]).toMatch(ASK);expect(G(r.menus[3],'Secondi')).toEqual([])
  expect(G(last(r),'Secondi')).toEqual(['Cotoletta di nodino','Merluzzo gratinato']);expect(G(last(r),'Contorni')).toEqual(['Fagiolini','Patate','Piselli in umido'])})
 it('risposta «3» a una domanda «1 o 2» → si richiede, niente scritto',async()=>{const r=await play(['Svuota menù pranzo','I contorni sono fagiolini e patate, piselli in umido','3'])
  expect(r.replies[2]).toMatch(ASK);expect(G(r.menus[3],'Contorni')).toEqual([])})})
describe('D4) mattina vera di Luisa 30/10, rigiocata',()=>{
 it('svuota → primi (dubbio) → secondi (uniti) → 1 → contorni (dubbio) → insieme: menu giusto, nulla scritto a indovinare',async()=>{
  const r=await play(['Svuota menù pranzo','I primi sono linguine al tonno, gnocchi ai formaggi con rucola e zafferano, penne pomodoro salsiccia e melanzane','I secondi sono cotoletta di nodino, merluzzo gratinato, scaloppine pomodoro olive e capperi','1','I contorni sono fagiolini e patate, piselli in umido, melanzane fritte con aglio','insieme'])
  if(process.env.SHOW)r.replies.forEach((x,i)=>console.log('--- '+i+'\n'+x))
  expect(G(r.menus[3],'Primi')).toEqual([]);expect(G(r.menus[3],'Secondi')).toEqual([]);expect(r.replies[2]).toMatch(/Ho unito tutto/);expect(G(r.menus[5],'Contorni')).toEqual([])
  const w=last(r)
  expect(G(w,'Primi')).toEqual(['Linguine al tonno','Gnocchi ai formaggi con rucola e zafferano','Penne pomodoro salsiccia e melanzane'])
  expect(G(w,'Secondi')).toEqual(['Cotoletta di nodino','Merluzzo gratinato','Scaloppine pomodoro olive e capperi'])
  expect(G(w,'Contorni')).toEqual(['Fagiolini e patate','Piselli in umido','Melanzane fritte con aglio'])})
 it('la risposta resta imparata: domani «fagiolini e patate» non si richiede',async()=>{
  const r=await play(['Svuota menù pranzo','I contorni sono fagiolini e patate, piselli in umido','insieme','Svuota menù pranzo','I contorni sono fagiolini e patate, piselli in umido'])
  expect(r.replies[4]).not.toMatch(ASK);expect(G(r.menus[5],'Contorni')).toEqual(['Fagiolini e patate','Piselli in umido'])})})
const PC=['Svuota menù pranzo','I contorni sono fagiolini e patate, piselli in umido, melanzane fritte con aglio']
describe('R) revisione indipendente 30/10: mai scritto un pezzo non chiarito',()=>{
 for(const [lab,msg,sec] of [['primi','I primi sono linguine al tonno, pici cacio e pepe tonnarelli alla gricia, gnocchi','Primi'],['secondi','I secondi sono cotoletta di nodino, pollo arrosto salsiccia alla griglia, merluzzo','Secondi'],['contorni','I contorni sono spinaci, piselli in umido melanzane fritte con aglio','Contorni']] as const)
  it('R1 virgola dimenticata ('+lab+') → domanda, niente scritto',async()=>{const r=await play(['Svuota menù pranzo',msg]);expect(r.replies[1]).toMatch(ASK);expect(G(r.menus[2],sec)).toEqual([])})
 it('R2 elenco riscritto con «fagiolini e patate» mentre la proposta aspetta → ancora la domanda',async()=>{const r=await play([...PC,'fagiolini e patate, piselli in umido, melanzane fritte con aglio']);expect(r.replies[2]).toMatch(ASK);expect(G(r.menus[3],'Contorni')).toEqual([])})
 it('R2b elenco riscritto con virgola dimenticata → domanda, niente scritto',async()=>{const r=await play([...PC,'piselli in umido, spinaci melanzane fritte con aglio']);expect(G(r.menus[3],'Contorni')).toEqual([])})
 for(const yes of ['sì scrivi','ok va bene così','va bene scrivili','si mettili'])
  it('R3 «'+yes+'» col dubbio aperto → si richiede',async()=>{const r=await play([...PC,yes]);expect(r.replies[2]).toMatch(ASK);expect(G(r.menus[3],'Contorni')).toEqual([])})
 it('R4 correzione su un altro piatto → poi chiede il dubbio rimasto',async()=>{const r=await play(['Svuota menù pranzo','I contorni sono fagiolini e patate, piselli in umido e carote, melanzane fritte con aglio'])
  const ask1=r.replies[1]!;const other=/Piselli in umido e carote\* è un piatto/.test(ask1)?'fagiolini e patate sono due piatti':'piselli in umido e carote sono due piatti'
  const r2=await play(['Svuota menù pranzo','I contorni sono fagiolini e patate, piselli in umido e carote, melanzane fritte con aglio',other]);expect(r2.replies[2]).toMatch(ASK);expect(G(r2.menus[3],'Contorni')).toEqual([])})
 it('R5 «sono contorni» sposta anche il dubbio',async()=>{const r=await play(['Svuota menù pranzo','nei secondi inserisci tagliata, fagiolini e patate','sono contorni'])
  if(ASK.test(r.replies[1]!)){expect(r.replies[2]).toMatch(ASK);const r2=await play(['Svuota menù pranzo','nei secondi inserisci tagliata, fagiolini e patate','sono contorni','sì']);expect(G(last(r2),'Contorni')).toEqual([])}})
 it('R6 elenco a capo: l\'ordine resta quello scritto',async()=>{const r=await play(['Svuota menù pranzo','I contorni sono\nfagiolini e patate\npiselli in umido\nmelanzane fritte','1'])
  expect(G(last(r),'Contorni')).toEqual(['Fagiolini e patate','Piselli in umido','Melanzane fritte'])})
 it('R7 «inserisci anche fagiolini e patate» con la proposta aperta → dubbio, non diviso',async()=>{const r=await play(['Svuota menù pranzo','I contorni sono carote e piselli, spinaci','inserisci anche fagiolini e patate'])
  expect(r.replies[2]).not.toMatch(/• Fagiolini\n• Patate/);expect(G(r.menus[3],'Contorni')).toEqual([])})
 it('minore: «no sono 2» su 3 pezzi → si richiede',async()=>{const r=await play(['Svuota menù pranzo','I contorni sono fagiolini e patate e carote, spinaci','no sono 2']);expect(G(r.menus[3],'Contorni')).toEqual([])})
 it('minore: «risotto e insalata» fra virgole → domanda',async()=>{const r=await play(['Svuota menù pranzo','I primi sono linguine al tonno, risotto e insalata']);expect(r.replies[1]).toMatch(ASK);expect(G(r.menus[2],'Primi')).toEqual([])})
 it('stesso sottomenu «i contorni sono …» con la proposta aperta → elenco nuovo, niente perso',async()=>{const r=await play([...PC,'I contorni sono spinaci, carote, fagiolini']);expect(r.replies[2]).toMatch(/Spinaci/);const r2=await play([...PC,'I contorni sono spinaci, carote, fagiolini','sì']);expect(G(last(r2),'Contorni')).toEqual(['Spinaci','Carote','Fagiolini'])})})
describe('R2) seconda revisione 30/10',()=>{
 for(const t of ['i contorni sono giusti','i contorni sono buonissimi oggi','i contorni sono quattro','i contorni sono tre'])
  it('«'+t+'» con la proposta aperta → niente sostituito, niente scritto',async()=>{const r=await play([...PC,t,'sì']);expect(G(last(r),'Contorni')).toEqual([]);expect(r.replies[2]).toMatch(/Fagiolini e patate/)})
 it('«i secondi sono ottimi» → niente scritto',async()=>{const r=await play(['Svuota menù pranzo','I secondi sono cotoletta di nodino, pollo arrosto salsiccia alla griglia','i secondi sono ottimi','sì']);expect(G(last(r),'Secondi')).toEqual([])})
 for(const [t,want] of [['i contorni sono separati',['Fagiolini','Patate']],['fagiolini e patate insieme',['Fagiolini e patate']],['è un contorno solo',['Fagiolini e patate']],['i contorni sono due piatti',['Fagiolini','Patate']],['fagiolini e patate sono separati',['Fagiolini','Patate']]] as const)
  it('risposta «'+t+'» → '+want.join(' + '),async()=>{const r=await play([...PC,t]);const c=G(last(r),'Contorni');for(const x of want)expect(c).toContain(x);expect(c).toContain('Piselli in umido');expect(c).toContain('Melanzane fritte con aglio')})
 it('«piselli in umido» da solo col dubbio aperto → si richiede, niente perso',async()=>{const r=await play([...PC,'piselli in umido']);expect(r.replies[2]).toMatch(ASK);expect(G(r.menus[3],'Contorni')).toEqual([])})
 it('dopo una correzione i nomi hanno la maiuscola',async()=>{const r=await play(['Svuota menù pranzo','I contorni sono fagiolini e patate, piselli in umido e carote, melanzane fritte con aglio','piselli in umido e carote sono due piatti']);expect(r.replies[2]).toMatch(/• Piselli in umido\n• Carote/)})})
import {andVerdicts as AV0} from '../apps/server/src/lib/dish-split.js'
describe('L) banco dal vivo 30/10',()=>{
 it('«Zucchine» nel lessico non divide «tagliolini panna spek e zucchine» nei Primi',()=>{const W='tagliolini panna spek e zucchine'.split(' ');expect([...AV0(W,{section:'Primi',lexicon:{names:['Zucchine'],rules:[]}}).values()]).not.toContain('split')})
 it('nei Contorni «Zucchine» conosciuta divide ancora',()=>{const W='spinaci saltati e zucchine'.split(' ');expect([...AV0(W,{section:'Contorni',lexicon:{names:['Zucchine'],rules:[]}}).values()]).toContain('split')})})
