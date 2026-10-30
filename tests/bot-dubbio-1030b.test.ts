// 30/10 sera (decisione Manuel «qualsiasi dubbio il bot lo chiede al ristoratore»): i percorsi che indovinavano ancora — sostituzione
// del giorno, sessione «stasera…», messaggio per un altro Menu / con prezzi mentre una proposta aspetta, «separati» da solo.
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
const ORIG_CENA_CONTORNI=['Zucchine trifolate','Insalata mista','Patate al forno']
const LOST=/NON l’ho inserito/
describe('E1) sostituzione del giorno «stasera a cena contorni fagiolini e patate, …»: chiede, poi sostituisce',()=>{
 const msg='stasera a cena contorni fagiolini e patate, piselli in umido'
 it('domanda, niente scritto',async()=>{const r=await play([msg]);expect(r.replies[0]).toMatch(ASK);expect(r.replies[0]).toMatch(/Tolgo Zucchine trifolate/);expect(CENA(last(r),'Contorni')).toEqual(ORIG_CENA_CONTORNI)})
 for(const [ans,want] of [['2',['Fagiolini','Patate','Piselli in umido']],['separati',['Fagiolini','Patate','Piselli in umido']],['1',['Fagiolini e patate','Piselli in umido']],['insieme',['Fagiolini e patate','Piselli in umido']]] as const)
  it('«'+ans+'» → '+want.join(', '),async()=>{const r=await play([msg,ans]);expect([...CENA(last(r),'Contorni')].sort()).toEqual([...want].sort());expect(CENA(last(r),'Primi')).toEqual(CENA(r.menus[0],'Primi'))})
 it('«sì» col dubbio aperto non scrive',async()=>{const r=await play([msg,'sì']);expect(r.replies[1]).toMatch(ASK);expect(CENA(last(r),'Contorni')).toEqual(ORIG_CENA_CONTORNI)})
 it('senza dubbi scrive subito come prima',async()=>{const r=await play(['stasera a cena contorni piselli in umido, carote al burro']);expect(CENA(last(r),'Contorni')).toEqual(['Piselli in umido','Carote al burro'])})})
describe('E2) sessione «cambiamo il menu cena di stasera»: il dubbio si chiede prima di scrivere',()=>{
 const T=['cambiamo il menu cena di stasera','contorni fagiolini e patate, piselli in umido']
 it('domanda; nessuna scrittura',async()=>{const r=await play(T);expect(r.replies[1]).toMatch(ASK);expect(r.replies[1]).toMatch(/\(Fagiolini, Patate\)/);same(r,0,2)})
 it('«separati» poi «il resto resta uguale» → Fagiolini, Patate, Piselli',async()=>{const r=await play([...T,'separati','il resto resta uguale']);same(r,0,3);expect([...CENA(last(r),'Contorni')].sort()).toEqual(['Fagiolini','Patate','Piselli in umido']);expect(CENA(last(r),'Primi')).toEqual(CENA(r.menus[0],'Primi'))})
 it('«1» → un piatto',async()=>{const r=await play([...T,'1','il resto resta uguale']);expect([...CENA(last(r),'Contorni')].sort()).toEqual(['Fagiolini e patate','Piselli in umido'])})
 it('«sì» col dubbio aperto non chiude la sessione né scrive',async()=>{const r=await play([...T,'sì']);expect(r.replies[2]).toMatch(ASK);same(r,0,3)})
 it('la risposta si impara: la volta dopo non chiede',async()=>{const r=await play([...T,'1','il resto resta uguale','cambiamo il menu cena di stasera','contorni fagiolini e patate, piselli in umido','il resto resta uguale']);expect(r.replies[5]).not.toMatch(ASK);expect([...CENA(last(r),'Contorni')].sort()).toEqual(['Fagiolini e patate','Piselli in umido'])})})
describe('E3) proposta in attesa + messaggio per un altro Menu o con prezzi: letto come nuovo, la proposta non scritta si dice',()=>{
 const T=['Svuota menù pranzo','I contorni sono fagiolini e patate, piselli in umido, melanzane fritte con aglio']
 it('«nel menu cena i secondi sono …» → Secondi del Menu Cena sostituiti + avviso',async()=>{const r=await play([...T,'nel menu cena i secondi sono tagliata, orata al forno']);expect(CENA(last(r),'Secondi')).toEqual(['Tagliata','Orata al forno']);expect(r.replies[2]).toMatch(LOST);expect(r.replies[2]).not.toMatch(/Non ho ancora scritto niente/);expect(G(last(r),'Contorni')).toEqual([])})
 it('messaggio con un prezzo → al modello + avviso (mai «Non ho ancora scritto niente»)',async()=>{const r=await play([...T,'Spaghetti alla carbonara 13']);expect(r.replies[2]).toMatch(/MODELLO/);expect(r.replies[2]).toMatch(LOST);expect(G(last(r),'Contorni')).toEqual([])})
 it('la risposta al dubbio resta una risposta («2»)',async()=>{const r=await play([...T,'2']);expect(G(last(r),'Contorni')).toContain('Patate')})})
describe('E4) «separati» / «insieme» da soli dopo una scrittura',()=>{
 it('coppia imparata scritta unita → «separati» la divide (mai un «Patate» in più dal modello)',async()=>{const r=await play(['Svuota menù pranzo','I contorni sono fagiolini e patate, piselli in umido','1','svuota i contorni del menu pranzo','I contorni sono fagiolini e patate, piselli in umido','separati'])
  expect(r.replies[4]).not.toMatch(ASK);expect([...G(last(r),'Contorni')].sort()).toEqual(['Fagiolini','Patate','Piselli in umido'])})
 it('nessun piatto con la «e» appena scritto → chiede quale',async()=>{const r=await play(['Svuota menù pranzo','nei contorni inserisci piselli in umido, carote al burro','separati']);expect(r.replies[2]).toMatch(/Quale piatto devo dividere/);same(r,2,3)})
 it('«insieme» da solo → chiede quali',async()=>{const r=await play(['Svuota menù pranzo','nei contorni inserisci piselli in umido, carote al burro','insieme']);expect(r.replies[2]).toMatch(/Quali piatti devo unire/);same(r,2,3)})
 it('senza una scrittura prima resta al modello',async()=>{const r=await play(['separati']);expect(r.replies[0]).toMatch(/MODELLO/)})})
describe('R) revisione 30/10 sera',()=>{
 const T=['Svuota menù pranzo','I contorni sono fagiolini e patate, piselli in umido, melanzane fritte con aglio']
 for(const ans of ['2 contorni','sono 2 contorni separati','2 grazie'])
  it('«'+ans+'» risponde al dubbio della proposta',async()=>{const r=await play([...T,ans]);expect(r.replies[2]).not.toMatch(LOST);expect(G(last(r),'Contorni')).toContain('Patate');expect(G(last(r),'Contorni')).toContain('Fagiolini')})
 it('«1 contorno» = un piatto',async()=>{const r=await play([...T,'1 contorno']);expect(G(last(r),'Contorni')).toContain('Fagiolini e patate')})
 const S=['cambiamo il menu cena di stasera','contorni piselli in umido, carote al burro','il resto resta uguale']
 it('sessione già applicata: correzione con dubbio → domanda → «2» scrive',async()=>{const r=await play([...S,'anzi contorni fagiolini e patate e piselli in umido','2']);expect(r.replies[3]).toMatch(ASK);expect([...CENA(last(r),'Contorni')].sort()).toEqual(['Fagiolini','Patate','Piselli in umido'])})
 it('sessione già applicata: «1» scrive un piatto',async()=>{const r=await play([...S,'anzi contorni fagiolini e patate e piselli in umido','1']);expect([...CENA(last(r),'Contorni')].sort()).toEqual(['Fagiolini e patate','Piselli in umido'])})
 it('sessione: «tre» con un dubbio a due parti non vale come risposta',async()=>{const r=await play(['cambiamo il menu cena di stasera','contorni fagiolini e patate, piselli in umido','tre']);expect(r.replies[2]).toMatch(ASK);same(r,0,3)})
 it('sostituzione scritta unita (coppia imparata) poi «separati» → chiede quale, mai il modello',async()=>{const r=await play(['stasera a cena contorni fagiolini e patate, piselli in umido','1','stasera a cena contorni fagiolini e patate, carote al burro','separati'])
  expect(r.replies[2]).not.toMatch(ASK);expect(r.replies[3]).toMatch(/Quale piatto divido\? \*Fagiolini e patate\*/);same(r,3,4)})})
describe('R2) sessione applicata e sostituzioni: niente scritto a ipotesi',()=>{
 const S=['cambiamo il menu cena di stasera','contorni piselli in umido, carote al burro','il resto resta uguale']
 it('«i contorni invece fagiolini e patate, piselli in umido» → domanda sul dubbio, Primi intatti; «2» → Contorni sostituiti',async()=>{const r=await play([...S,'i contorni invece fagiolini e patate, piselli in umido','2'])
  expect(r.replies[3]).toMatch(ASK);expect(r.replies[3]).toMatch(/\*Fagiolini e patate\*/);expect(CENA(last(r),'Primi')).toEqual(CENA(r.menus[0],'Primi'));expect([...CENA(last(r),'Contorni')].sort()).toEqual(['Fagiolini','Patate','Piselli in umido'])})
 it('«contorni zucchine trifolate, piselli in umido» a sessione applicata sostituisce i Contorni (non aggiunge)',async()=>{const r=await play([...S,'contorni zucchine trifolate, piselli in umido']);expect([...CENA(last(r),'Contorni')].sort()).toEqual(['Piselli in umido','Zucchine trifolate'])})
 it('piatto da togliere trovato solo come refuso → «Intendi …?», niente tolto; «sì» esegue',async()=>{const r=await play(['menu cena togli fagiolini metti tagliatelle al ragù','sì'])
  expect(r.replies[0]).toMatch(/Intendi \*Tagliolini cozze e pomodori\*/);same(r,0,1);expect(CENA(last(r),'Primi')).toContain('Tagliatelle al ragù');expect(CENA(last(r),'Primi')).not.toContain('Tagliolini cozze e pomodori')})
 it('nome intero → la sostituzione resta diretta',async()=>{const r=await play(['menu cena togli gnocchi sorrentina metti tagliatelle al ragù']);expect(CENA(last(r),'Primi')).toContain('Tagliatelle al ragù');expect(CENA(last(r),'Primi')).not.toContain('Gnocchi sorrentina')})})
describe('R3) revisione 2: la sessione applicata non ruba i comandi',()=>{
 const S=['cambiamo il menu cena di stasera','contorni piselli in umido, carote al burro','il resto resta uguale']
 it('«i contorni anche zucchine trifolate» aggiunge',async()=>{const r=await play([...S,'i contorni anche zucchine trifolate']);expect([...CENA(last(r),'Contorni')].sort()).toEqual(['Carote al burro','Piselli in umido','Zucchine trifolate'])})
 it('«nei secondi oggi abbiamo anche la tagliata» non elimina i Secondi',async()=>{const r=await play([...S,'nei secondi oggi abbiamo anche la tagliata']);for(const x of CENA(r.menus[0],'Secondi'))expect(CENA(last(r),'Secondi')).toContain(x)})
 it('«nei contorni sostituisci le carote con le zucchine» non crea un piatto «Sostituisci…»',async()=>{const r=await play([...S,'nei contorni sostituisci le carote con le zucchine']);noDish(last(r),/sostituisci/i);expect(CENA(last(r),'Contorni')).toContain('Piselli in umido')})
 it('«nei secondi al posto del nodino la tagliata» non elimina gli altri Secondi',async()=>{const r=await play([...S,'nei secondi al posto del nodino la tagliata']);noDish(last(r),/posto/i);expect(CENA(last(r),'Secondi')).toContain('Impepata di cozze')})
 it('due refusi: «sì», «sì» → sostituzione scritta (mai la stessa domanda all’infinito)',async()=>{const r=await play(['menu cena togli le orechiette e i taglioni metti gricia','sì','sì'])
  expect(r.replies[0]).toMatch(/Intendi/);expect(r.replies[1]).toMatch(/Intendi/);expect(r.replies[1]).not.toBe(r.replies[0]);const p=CENA(last(r),'Primi');expect(p).toContain('Gricia');expect(p).not.toContain('Orecchiette broccoli e pancetta');expect(p).not.toContain('Tagliolini cozze e pomodori')})})
describe('R4) sessione: frasi che non sono elenchi non toccano il menu',()=>{
 const S=['cambiamo il menu cena di stasera','contorni piselli in umido, carote al burro','il resto resta uguale']
 for(const t of ['i contorni sono buoni?','nei contorni le carote sono finite','i secondi costano 15','i primi sono perfetti','nei primi nascondi gli gnocchi sorrentina'])
  it('«'+t+'» → nessun piatto eliminato o inventato',async()=>{const r=await play([...S,t]);for(const sec of ['Primi','Secondi','Contorni'])for(const x of CENA(r.menus[3],sec))expect(CENA(last(r),sec)).toContain(x);noDish(last(r),/^(?:Buoni|Costano|Perfetti|Carote sono finite)$/)})})
describe('R5) «senza X» / «X no» detti con una portata: si chiede, niente scritto',()=>{
 const S=['cambiamo il menu cena di stasera','contorni piselli in umido, carote al burro','il resto resta uguale']
 it('«nei contorni del menu cena senza le patate al forno» → domanda, Contorni intatti',async()=>{const r=await play(['nei contorni del menu cena senza le patate al forno']);expect(r.replies[0]).toMatch(/Vuoi togliere \*Patate al forno\*/);same(r,0,1)})
 for(const t of ['nei contorni senza le carote','nei contorni le carote no'])
  it('sessione applicata: «'+t+'» → domanda, nessun piatto nuovo',async()=>{const r=await play([...S,t]);expect(r.replies[3]).toMatch(/Vuoi togliere \*Carote\*/);same(r,3,4)})
 it('«pasta senza glutine» dentro un elenco resta un piatto',async()=>{const r=await play(['nel menu cena i primi sono pasta senza glutine, gnocchi sorrentina']);expect([...CENA(last(r),'Primi')].sort()).toEqual(['Gnocchi sorrentina','Pasta senza glutine'])})})
describe('R6) «insieme» da solo dopo una coppia divisa da una regola imparata',()=>{
 it('riunisce quella coppia',async()=>{const r=await play(['Svuota menù pranzo','I contorni sono fagiolini e patate, piselli in umido','2','svuota i contorni del menu pranzo','I contorni sono fagiolini e patate, piselli in umido','insieme'])
  expect(r.replies[4]).not.toMatch(ASK);expect(G(r.menus[5],'Contorni')).toContain('Patate');expect([...G(last(r),'Contorni')].sort()).toEqual(['Fagiolini e patate','Piselli in umido'])})})
describe('R7) dopo «svuota i contorni» (attesa dei piatti nuovi) la sostituzione per un altro Menu si legge',()=>{
 it('«stasera a cena contorni piselli in umido, carote al burro» → Contorni del Menu Cena sostituiti',async()=>{const r=await play(['svuota i contorni del menu pranzo','grazie','stasera a cena contorni piselli in umido, carote al burro'])
  expect(CENA(last(r),'Contorni')).toEqual(['Piselli in umido','Carote al burro']);expect(r.replies[2]).not.toMatch(/MODELLO/)})})
describe('L) chat vera di Luisa 30/10 18:41–18:52',()=>{
 it('«penne salsiccia con melanzane» fra virgole: scritto, nessun dubbio inventato',async()=>{const r=await play(['Svuota menù cena','I primi sono  penne salsiccia con melanzane, tagliatelle al tonno, gnocchi ai formaggi con rucola e zafferano'])
  expect(r.replies[1]).not.toMatch(ASK);expect(CENA(last(r),'Primi')).toEqual(['Penne salsiccia con melanzane','Tagliatelle al tonno','Gnocchi ai formaggi con rucola e zafferano'])})
 it('«penne salsiccia e melanzane» (seconda volta, senza «con») = un piatto',async()=>{const r=await play(['Svuota menù cena','I primi sono penne salsiccia e melanzane, tagliatelle al tonno, gnocchi ai formaggi con rucola'])
  expect(r.replies[1]).not.toMatch(ASK);expect(CENA(last(r),'Primi')).toEqual(['Penne salsiccia e melanzane','Tagliatelle al tonno','Gnocchi ai formaggi con rucola'])})
 it('due piatti con la virgola dimenticata restano un dubbio («pici cacio e pepe tonnarelli alla gricia»)',async()=>{const r=await play(['Svuota menù cena','I primi sono linguine al tonno, pici cacio e pepe tonnarelli alla gricia'])
  expect(r.replies[1]).toMatch(ASK)})
 const T=['Svuota menù cena','I contorni sono fagiolini e patate, spinaci lessi']
 it('PDF con la proposta in attesa: l’avviso; Menu Cena chiesto per nome → «è vuoto» + la domanda; «Menù cena» non perde la proposta; «2» scrive',async()=>{
  const r=await play([...T,'Mandami pdf','Mandami pdf menù giorno','Mandami pdf menù cena','Menù cena','2'])
  expect(r.replies[2]).toMatch(/Menu Cena\* adesso è vuoto/);expect(r.replies[2]).toMatch(/non li ho ancora scritti/);expect(r.replies[2]).toMatch(ASK)
  expect(r.replies[3]).toMatch(/Ecco il PDF/);expect(r.replies[3]).toMatch(ASK)
  expect(r.replies[4]).toMatch(/Menu Cena\* adesso è vuoto/);expect(r.replies[4]).toMatch(ASK)
  expect(r.replies[5]).toMatch(ASK);expect(r.replies[5]).not.toMatch(LOST)
  expect([...CENA(last(r),'Contorni')].sort()).toEqual(['Fagiolini','Patate','Spinaci lessi'])})})
describe('R8) replay mattina 30/10: «I primi sono …» dopo un messaggio in mezzo',()=>{
 it('dopo «svuota» già vuoto: i Primi si scrivono nel Menu di cui si parla',async()=>{const r=await play(['Svuota menù pranzo','Svuota menù pranzo','I primi sono linguine al tonno, penne pomodoro con salsiccia e melanzane, gnocchi ai formaggi con rucola e zafferano'])
  expect(G(last(r),'Primi')).toEqual(['Linguine al tonno','Penne pomodoro con salsiccia e melanzane','Gnocchi ai formaggi con rucola e zafferano'])})
 it('senza Menu nella conversazione: chiede quale',async()=>{const r=await play(['I primi sono linguine al tonno, gnocchi ai formaggi'])
  expect(r.replies[0]).toMatch(/Menu Giorno\* o nel \*Menu Cena|In quale Menu/)})
 it('sottomenu con piatti: proposta di sostituzione, niente scritto',async()=>{const r=await play(['menu cena','I primi sono linguine al tonno, gnocchi ai formaggi'])
  expect(r.replies[1]).toMatch(/Tolgo/);same(r,1,2)})})
describe('R9) catena di Luisa 28/10: la proposta non si perde mai',()=>{
 it('elimina/inserisci per tre portate senza «sì», poi «sì» → tutto scritto',async()=>{const r=await play(['Elimina  primi menù sera','Inserisci tagliolini cozze e pomodori  Gnocchi sorrentina orecchiette broccoli e pancetta','Elimina secondi menù sera','Inserisci impepata di cozze Fritto di anelli con verdure  Scaloppine al vino bianco Nodino alla griglia','Elimina tutti i contorni menù sera','Inserisci insalata mista zucchine trifolate patate al forno','Mandami menù sera','sì'])
  expect(r.replies.slice(2,7).join('\n')).not.toMatch(LOST);expect(r.replies[6]).toMatch(/non li ho ancora scritti/)
  expect(CENA(last(r),'Primi')).toEqual(['Tagliolini cozze e pomodori','Gnocchi sorrentina','Orecchiette broccoli e pancetta'])
  expect(CENA(last(r),'Secondi')).toEqual(['Impepata di cozze','Fritto di anelli con verdure','Scaloppine al vino bianco','Nodino alla griglia'])
  expect(CENA(last(r),'Contorni')).toEqual(['Insalata mista','Zucchine trifolate','Patate al forno'])})})
describe('R10) replay dal vivo 30/10 sera',()=>{
 const undo:Planner=c=>{const m=plainT(c.message);if(/^(?:no|annulla)$/.test(m))return P('change',[A('undo_last')],'Ok, annullo.');return P('chat',[],'MODELLO')}
 it('«No» senza niente in sospeso non annulla l’ultima modifica',async()=>{const r=await play(['Svuota menù pranzo','I secondi sono cotoletta di nodino, merluzzo gratinato','No'],undo)
  expect(r.replies[2]).toMatch(/non ho cambiato niente/);expect(G(last(r),'Secondi')).toEqual(['Cotoletta di nodino','Merluzzo gratinato'])})
 it('proposta del Menu Cena + «elimina primi menù pranzo»: la proposta resta',async()=>{const r=await play(['Elimina secondi menù sera','Inserisci impepata di cozze Fritto di anelli con verdure','Elimina primi menù pranzo','sì'])
  expect(r.replies[2]).toMatch(/NON li ho ancora scritti/);expect(CENA(last(r),'Secondi')).toEqual(['Impepata di cozze','Fritto di anelli con verdure'])})})
