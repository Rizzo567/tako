// RL 29/10: banco dal vivo sul QA (Haiku vero, frasi delle chat reali) → ogni errore trovato diventa un caso qui. Route vero, DB e modello finti.
// Il planner finto ripete la risposta che il modello vero ha dato dal vivo (o le varianti plausibili).
import {afterAll,describe,expect,it,vi} from 'vitest'
import {readFileSync} from 'node:fs'
vi.hoisted(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-10-29T09:00:00Z'))})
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
 installNet(null,realFetch,slow as any);resetBrainTables();process.env.ANTHROPIC_API_KEY='eval-anthropic-key'
 const c:Conversation={id:'rl-1029',family:'manuel',menu:'victoria',turns,changes:[]}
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

describe('RL1) «tornato» tra omonimi: vale l\'unico finito',()=>{
 it('modello chiede tra 3 nodini → torna il Nodino alla griglia, unico finito',async()=>{const r=await play(['nel menu cena il nodino alla griglia è finito','il nodino è tornato'],AV(false,''))
  expect(avail(r.menus[1],'Menu Cena','Secondi','Nodino alla griglia')).toBe(false);expect(avail(r.menus[2],'Menu Cena','Secondi','Nodino alla griglia')).toBe(true)})
 it('modello sceglie la Cotoletta di nodino (già disponibile) → corretto sul Nodino alla griglia',async()=>{const r=await play(['nel menu cena il nodino alla griglia è finito','il nodino è tornato'],AV(true,'Cotoletta di nodino'))
  expect(avail(r.menus[2],'Menu Cena','Secondi','Nodino alla griglia')).toBe(true)})
 it('nessuno finito → resta la domanda, niente scritto',async()=>{const r=await play(['il nodino è tornato'],AV(false,''));same(r,0,1)})})

const SCAL=['Scaloppine al vino bianco','Scaloppine al limone','Scaloppine al marsala','Scaloppine con funghi porcini e panna']
const ASK_SCAL=(value:boolean):Planner=>c=>{const refs=SCAL.map(n=>code(c,n));return P('clarify',[A('set_available',{item:code(c,'Scaloppine al vino bianco'),value})],'Quali Scaloppine?',{item_refs:refs,clarify:{question:'Quali Scaloppine?',item_refs:refs,missing:[]}})}
describe('RL2) Menu detto nel messaggio: solo i suoi piatti',()=>{
 it('«le scaloppine del menu sera sono finite» (modello chiede tra 4) → Scaloppine al vino bianco della Cena',async()=>{const r=await play(['le scaloppine del menu sera sono finite'],ASK_SCAL(false))
  expect(avail(r.menus[1],'Menu Cena','Secondi','Scaloppine al vino bianco')).toBe(false);expect(avail(r.menus[1],'Alla carta','Secondi di carne','Scaloppine al limone')).toBe(true)})
 it('modello sceglie Scaloppine al limone (carta) con «menu sera» detto → corretto sulla Cena',async()=>{const r=await play(['le scaloppine del menu sera sono finite'],c=>P('change',[A('set_available',{item:code(c,'Scaloppine al limone'),value:false})],'Ok.'))
  expect(avail(r.menus[1],'Menu Cena','Secondi','Scaloppine al vino bianco')).toBe(false);expect(avail(r.menus[1],'Alla carta','Secondi di carne','Scaloppine al limone')).toBe(true)})
 it('senza Menu detto resta la domanda, niente scritto',async()=>{const r=await play(['le scaloppine sono finite'],ASK_SCAL(false));same(r,0,1)})
 it('«finite» poi «sono tornate le scaloppine» → torna solo quella finita',async()=>{const r=await play(['le scaloppine del menu sera sono finite','sono tornate le scaloppine'],c=>/tornat/.test(plainT(c.message))?ASK_SCAL(true)(c):ASK_SCAL(false)(c))
  expect(avail(r.menus[2],'Menu Cena','Secondi','Scaloppine al vino bianco')).toBe(true)})})

describe('RL3) «annulla» a più passi',()=>{
 const CS=['Impepata di cozze','Fritto di anelli con verdure','Scaloppine al vino bianco','Nodino alla griglia']
 it('svuota, inserisci, annulla, annulla → Secondi di partenza',async()=>{const r=await play(['Elimina secondi menù sera','Inserisci tagliata, orata al forno','annulla','annulla'])
  expect(CENA(r.menus[1],'Secondi')).toEqual([]);expect(CENA(r.menus[2],'Secondi')).toEqual(['Tagliata','Orata al forno']);expect(CENA(r.menus[3],'Secondi')).toEqual([]);expect(CENA(r.menus[4],'Secondi')).toEqual(CS)})
 it('tre prezzi, tre annulla → tutto come prima; il quarto non tocca nulla',async()=>{const pl:Planner=c=>{const m=plainT(c.message);if(m==='annulla')return P('change',[A('undo_last')],'Ok.');const [,n,p]=m.match(/^(.+) a (\d+)$/)??[];return P('change',[A('set_price',{item:code(c,n!),price:Number(p)})],'Ok.')}
  const r=await play(['tagliata rucola e grana a 21','caprese a 11','bruschetta a 7','annulla','annulla','annulla','annulla'],pl)
  expect(allItems(r.menus[6])).toBe(allItems(r.menus[0]));same(r,6,7)})})

describe('RL4) «togli X» poi «metti/rimetti X»: torna subito com\'era',()=>{
 const AM=['Amari','Grappe','Whisky','Limoncello/Mirto/Liquirizia'],DR=(w:any)=>secItems(w,'Drinks','Amari e distillati')
 const price=(w:any,n:string)=>M(w,'Drinks').sections.find((s:any)=>s.name==='Amari e distillati').items.find((i:any)=>i.name===n)?.price
 for(const again of ['rimetti il whisky','Metti whisky','metti il whisky','rimettilo','ok rimetti whisky'])
  it('togli il whisky → '+again,async()=>{const r=await play(['togli il whisky',again]);expect(DR(r.menus[1])).toEqual(AM.filter(x=>x!=='Whisky'));expect(DR(r.menus[2])).toContain('Whisky');expect(price(r.menus[2],'Whisky')).toBe(5)})
 it('«rimetti whisky a 6» → prezzo detto',async()=>{const r=await play(['togli il whisky','rimetti whisky a 6']);expect(price(r.menus[2],'Whisky')).toBe(6)})
 it('«non rimettere il whisky» → niente',async()=>{const r=await play(['togli il whisky','non rimettere il whisky']);same(r,1,2)})
 it('Togli tartufo bianco → Metti tartufo bianco (Dolci alla carta)',async()=>{const r=await play(['Togli tartufo bianco','Metti tartufo bianco']);expect(secItems(r.menus[2],'Alla carta','Dolci')).toContain('Tartufo bianco')})
 it('eliminato due modifiche fa: «metti» non lo rimette di nascosto',async()=>{const r=await play(['togli il whisky','caffè a 2','metti whisky'],c=>/caff/.test(plainT(c.message))?P('change',[A('set_price',{item:code(c,'Caffè'),price:2})],'Ok.'):P('chat',[],'MODELLO'));expect(DR(r.menus[3])).not.toContain('Whisky')})})

// Chat vera di Luisa 28/10 11:09–11:13 (Menu Giorno): «Eliminare tutti i X dal menù pranzo» e poi la lista SENZA verbo né virgole.
describe('RL5) liste senza verbo né virgole dopo «elimina»: proposta giusta, mai un piatto unico',()=>{
 const G=(w:any,s:string)=>secItems(w,'Menu Giorno',s)
 const cases:[string,string,string,string[]][]=[
  ['Eliminare tutti I secondi dal menù pranzo','Merluzzo in umido Cotoletta di nodino lonza alla griglia con rucola e pomodori','Secondi',['Merluzzo in umido','Cotoletta di nodino','Lonza alla griglia con rucola e pomodori']],
  ['Eliminare tutti i primi dal menù pranzo','Linguine aglio olio peperoncino acciughe e pomodori Gnocchi sorrentina Strozzapreti broccoli e pancetta','Primi',['Linguine aglio olio peperoncino acciughe e pomodori','Gnocchi sorrentina','Strozzapreti broccoli e pancetta']],
  ['Eliminare tutti I contorni dal menù pranzo','Carote prezzemolate fagiolini lessi Insalata mista','Contorni',['Carote prezzemolate','Fagiolini lessi','Insalata mista']]]
 for(const [del,list,sec,want] of cases){
  it(list+' → proposta, poi «Si»',async()=>{const r=await play([del,list,'Si'])
   expect(G(r.menus[1],sec)).toEqual([]);expect(G(r.menus[2],sec)).toEqual([]);expect(r.replies[1]).toMatch(/Ho capito così/);for(const n of want)expect(r.replies[1]).toContain('• '+n+'\n')
   expect(G(r.menus[3],sec)).toEqual(want)})
  it('Inserisci '+list.slice(0,30)+'… → stessa proposta',async()=>{const r=await play([del,'Inserisci '+list,'Si']);expect(G(r.menus[3],sec)).toEqual(want)})}
 it('«prezzemolate», «costata», «costine» sono piatti, non prezzi',async()=>{const r=await play(['Eliminare tutti I secondi dal menù pranzo','inserisci costata di manzo, costine di maiale, patate prezzemolate'])
  expect(G(r.menus[2],'Secondi')).toEqual(['Costata di manzo','Costine di maiale','Patate prezzemolate'])})
 it('«Cotoletta» intera resta maiuscola, «cotol» si espande',async()=>{const r=await play(['Eliminare tutti I secondi dal menù pranzo','inserisci cotol alla milanese, Cotoletta di pollo'])
  expect(G(r.menus[2],'Secondi')).toEqual(['Cotoletta alla milanese','Cotoletta di pollo'])})
 it('una parola del locale con la virgola («rucola,») non sporca il nome nuovo',async()=>{const r=await play(['Eliminare tutti I secondi dal menù pranzo','inserisci tagliata con rucola e grana','sì'])
  expect(G(r.menus[3],'Secondi')).toEqual(['Tagliata con rucola e grana'])})})

describe('RL6) «sostituisci X con Y» nel Menu a prezzo fisso: Y al posto di X',()=>{
 it('scaloppine al vino bianco → scaloppine al limone, stesso posto',async()=>{const r=await play(['nel menu sera sostituisci le scaloppine al vino bianco con scaloppine al limone'])
  expect(CENA(r.menus[1],'Secondi')).toEqual(['Impepata di cozze','Fritto di anelli con verdure','Scaloppine al limone','Nodino alla griglia'])})
 it('merluzzo → baccalà nel pranzo, primo posto',async()=>{const r=await play(['nel menu pranzo sostituisci il merluzzo con il baccalà'])
  expect(secItems(r.menus[1],'Menu Giorno','Secondi')[0]).toMatch(/^Baccal/)})
 it('«toglimi le patatine fritte» → «rimetti patatine»: tornano a 4 €',async()=>{const r=await play(['toglimi le patatine fritte','rimetti patatine'])
  expect(secItems(r.menus[2],'Alla carta','Contorni')).toEqual(['Insalata verde','Insalata mista','Patatine fritte'])})})

describe('RL7) spazi multipli (chat vera di Luisa 28/10 19:21)',()=>{
 it('«Inserisci impepata di   cozze Fritto…» → Impepata di cozze resta intera',async()=>{const r=await play(['Elimina tutti I secondi menù sera','Inserisci impepata di   cozze Fritto di anelli con verdure Scaloppine al vino bianco Nodino alla griglia','Si'])
  expect(r.replies[1]).toContain('• Impepata di cozze\n');expect(CENA(r.menus[3],'Secondi')).toEqual(['Impepata di cozze','Fritto di anelli con verdure','Scaloppine al vino bianco','Nodino alla griglia'])})
 it('lo spazio doppio tra due piatti divide ancora',async()=>{const r=await play(['Elimina tutti I primi menù sera','inserisci lasagna  gnocchi al ragù'])
  expect(CENA(r.menus[2],'Primi').length+(/Ho capito così/.test(r.replies[1]!)?2:0)).toBeGreaterThanOrEqual(2);expect(r.replies[1]).not.toMatch(/Lasagna gnocchi/i)})})

// Pizzeria alla carta con sottomenu che cominciano con l'articolo (struttura SINTETICA, come quella vista dal vivo il 29/10).
function pizzeria():EvalMenu{n=0;const sec=(name:string,items:[string,number][])=>({id:id('7c000000'),name,items:items.map(([nm,price])=>({id:id('5c000000'),name:nm,price}))})
 return{menus:[{id:id('6c000000'),name:'MENÙ',type:'main',sections:[sec('Antipasti',[['PATATE FRITTE',3.5]]),sec('La Special',[['ZUCCA MATTA',17]]),sec('Le Classiche',[['MARGHERITA',7],['DIAVOLA',8.5]]),sec('Dolci',[['CREMA CATALANA',6.5]])]}] as any,design:{}}}
async function playOn(menu:()=>EvalMenu,turns:string[],planner:Planner){const fake=createFakeHaiku(planner);installNet(null,realFetch,fake as any);resetBrainTables();process.env.ANTHROPIC_API_KEY='eval-anthropic-key'
 const c:Conversation={id:'rl-1029-p',family:'manuel',menu:'victoria',turns:turns.map(t=>({text:t})) as Turn[],changes:[]}
 const run=await createRouteBot({name:'haiku',settings:{botBrain:true,botEngine:'haiku'},extraSql:sqlPdf}).run(c,structuredClone(menu()),{restaurant:'Pizzeria (sintetica)'})
 return{replies:run.turns.map(t=>t.reply),menus:[workspaceSchema.parse(menu()),...run.turns.map(t=>t.menuAfter as any)] as any[]}}
describe('RL8) sottomenu con l\'articolo nel nome («Le Classiche»)',()=>{
 const cls=(w:any)=>secItems(w,'MENÙ','Le Classiche')
 it('«aggiungi nelle classiche la boscaiola a 9» → in Le Classiche',async()=>{const r=await playOn(pizzeria,['aggiungi nelle classiche la boscaiola a 9'],c=>P('change',[A('create_item',{section:secCode(c,'Le Classiche'),name:'Boscaiola',price:9})],'Ok.'))
  expect(cls(r.menus[1])).toEqual(['MARGHERITA','DIAVOLA','Boscaiola'])})
 it('«nella special» → La Special',async()=>{const r=await playOn(pizzeria,['aggiungi nella special la zucca piccante a 15'],c=>P('change',[A('create_item',{section:secCode(c,'La Special'),name:'Zucca piccante',price:15})],'Ok.'))
  expect(secItems(r.menus[1],'MENÙ','La Special')).toEqual(['ZUCCA MATTA','Zucca piccante'])})
 it('un sottomenu che non c\'è («nelle gourmet») resta rifiutato',async()=>{const r=await playOn(pizzeria,['aggiungi nelle gourmet la boscaiola a 9'],c=>P('change',[A('create_item',{section:secCode(c,'Le Classiche'),name:'Boscaiola',price:9})],'Ok.'))
  expect(cls(r.menus[1])).toEqual(['MARGHERITA','DIAVOLA'])})
 it('«togli la zucca matta» → «rimetti la zucca matta»: torna a 17 €',async()=>{const r=await playOn(pizzeria,['togli la zucca matta','rimetti la zucca matta'],()=>P('chat',[],'MODELLO'))
  expect(secItems(r.menus[1],'MENÙ','La Special')).toEqual([]);expect(secItems(r.menus[2],'MENÙ','La Special')).toEqual(['ZUCCA MATTA'])})})

function street():EvalMenu{n=0;const sec=(name:string,items:[string,number][])=>({id:id('7c000000'),name,items:items.map(([nm,price])=>({id:id('5c000000'),name:nm,price}))})
 return{menus:[{id:id('6c000000'),name:'Menu',type:'main',sections:[sec('Panini',[['Salamella artigianale',8.5]]),sec('Patatine fritte',[['Patatine fritte standard',3.5]]),sec('Verdure',[]),sec('Fuori menù',[])]}] as any,design:{}}}
describe('RL9) sottomenu «Fuori menù» (la parola «menù» nel nome)',()=>{
 const fm=(w:any)=>secItems(w,'Menu','Fuori menù')
 for(const t of ['fuori menù: panino con porchetta e friarielli a 10','nel fuori menù aggiungi panino con porchetta e friarielli a 10','aggiungi nei fuori menu panino con porchetta e friarielli 10 euro'])
  it(t,async()=>{const r=await playOn(street,[t],c=>P('change',[A('create_item',{section:secCode(c,'Fuori menù'),name:'Panino con porchetta e friarielli',price:10})],'Ok.'))
   expect(fm(r.menus[1])).toEqual(['Panino con porchetta e friarielli'])})})

// Revisione indipendente 29/10: casi che NON devono scrivere sul piatto sbagliato.
describe('RL10) revisione: niente scritture fuori bersaglio',()=>{
 const DR=(w:any)=>secItems(w,'Drinks','Amari e distillati'),price=(w:any,menu:string,sec:string,n:string)=>M(w,menu).sections.find((s:any)=>s.name===sec).items.find((i:any)=>i.name===n)?.price
 for(const t of ['aggiungi il whisky torbato a 8','aggiungi il whisky irlandese negli amari e distillati','metti il whisky in evidenza','metti whisky torbato'])
  it('togli il whisky → «'+t+'»: mai «Whisky» rimesso di nascosto',async()=>{const r=await play(['togli il whisky',t]);expect(DR(r.menus[2])).not.toContain('Whisky')})
 it('«tornata e costa 20» col modello sull\'omonimo: il prezzo segue il piatto giusto',async()=>{const pl:Planner=c=>{const m=plainT(c.message);if(/finita/.test(m))return P('change',[A('set_available',{item:code(c,'Tagliata rucola e grana'),value:false})],'Ok.')
   return P('change',[A('set_available',{item:code(c,'Tagliata con funghi porcini e panna'),value:true}),A('set_price',{item:code(c,'Tagliata con funghi porcini e panna'),price:20})],'Ok.')}
  const r=await play(['la tagliata rucola e grana è finita','la tagliata è tornata e costa 20'],pl)
  expect(price(r.menus[2],'Alla carta','Secondi di carne','Tagliata con funghi porcini e panna')).toBe(24)})
 it('«finito» ripetuto: mai sull\'omonimo non nominato',async()=>{const T=['Tagliata rucola e grana','Tagliata con funghi porcini e panna']
  const pl:Planner=c=>{const refs=T.map(n=>code(c,n));return /grana/.test(plainT(c.message))?P('change',[A('set_available',{item:refs[0],value:false})],'Ok.'):P('clarify',[A('set_available',{item:refs[0],value:false})],'Quale tagliata?',{item_refs:refs,clarify:{question:'Quale tagliata?',item_refs:refs,missing:[]}})}
  const r=await play(['la tagliata rucola e grana è finita','la tagliata è finita'],pl);expect(avail(r.menus[2],'Alla carta','Secondi di carne','Tagliata con funghi porcini e panna')).toBe(true)})
 it('«Tagliata: 22» (listino) non apre una creazione',async()=>{const r=await play(['Tagliata: 22'],c=>P('change',[A('create_item',{section:secCode(c,'Secondi di carne'),name:'Tagliata',price:22})],'Ok.'))
  expect(secItems(r.menus[1],'Alla carta','Secondi di carne')).not.toContain('Tagliata')})
 it('dopo un annulla, «metti X» non rimette un piatto tolto due modifiche prima',async()=>{const r=await play(['togli il whisky','caffè a 2','annulla','metti whisky'],c=>{const m=plainT(c.message);if(/caff/.test(m))return P('change',[A('set_price',{item:code(c,'Caffè'),price:2})],'Ok.');if(m==='annulla')return P('change',[A('undo_last')],'Ok.');return P('chat',[],'MODELLO')})
  expect(DR(r.menus[4])).not.toContain('Whisky')})})

describe('RL11) ritocchi dopo il giro dal vivo v197',()=>{
 it('«togli il whisky» → «rimetti il whisky»: torna al suo posto',async()=>{const r=await play(['togli il whisky','rimetti il whisky']);expect(secItems(r.menus[2],'Drinks','Amari e distillati')).toEqual(['Amari','Grappe','Whisky','Limoncello/Mirto/Liquirizia'])})
 it('«Togli tartufo bianco» → «Metti tartufo bianco»: secondo posto nei Dolci',async()=>{const r=await play(['Togli tartufo bianco','Metti tartufo bianco']);expect(secItems(r.menus[2],'Alla carta','Dolci')[1]).toBe('Tartufo bianco')})
 it('modello chiede solo tra scaloppine ALLA CARTA con «menu sera» detto → Scaloppine al vino bianco della Cena',async()=>{const pl:Planner=c=>{const refs=['Tagliata con funghi porcini e panna','Scaloppine al limone','Scaloppine al marsala','Scaloppine con funghi porcini e panna'].map(n=>code(c,n))
   return P('clarify',[A('set_available',{item:refs[1],value:false})],'Quali Scaloppine?',{item_refs:refs,clarify:{question:'Quali Scaloppine?',item_refs:refs,missing:[]}})}
  const r=await play(['le scaloppine del menu sera sono finite'],pl);expect(avail(r.menus[1],'Menu Cena','Secondi','Scaloppine al vino bianco')).toBe(false);expect(avail(r.menus[1],'Alla carta','Secondi di carne','Scaloppine al limone')).toBe(true)})})

// Chat vera di Luisa 29/10 10:46–10:50 (Menu Giorno, bot v196): Primi mai inseriti («Giorno o Cena?»), «Parmigiana di melanzane fritto di
// anelli con verdure» scritto come piatto unico.
describe('RL12) chat vera di Luisa 29/10 mattina',()=>{
 const G=(w:any,s:string)=>secItems(w,'Menu Giorno',s)
 it('Primi già vuoti → «Inserisci penne all\'arrabbiata tagliolini panna spek e zucchine strozzapreti ai 4 formaggi»: nei Primi del Giorno',async()=>{
  const r=await play(['Elimina primi menù pranzo','Inserisci penne all\'arrabbiata tagliolini panna spek e zucchine strozzapreti ai 4 formaggi','Si'])
  expect(r.replies[1]).not.toMatch(/Menu Cena/);expect(G(r.menus[3],'Primi')).toEqual(["Penne all'arrabbiata",'Tagliolini panna spek e zucchine','Strozzapreti ai 4 formaggi'])})
 it('«Inserisci coppa alla griglia  parmigiana di melanzane fritto di anelli con verdure» → 3 piatti (proposta)',async()=>{
  const r=await play(['Elimina tutti I secondi menù pranzo','Inserisci coppa alla griglia  parmigiana di melanzane fritto di anelli con verdure','Si'])
  expect(G(r.menus[2],'Secondi')).toEqual([]);expect(G(r.menus[3],'Secondi')).toEqual(['Coppa alla griglia','Parmigiana di melanzane','Fritto di anelli con verdure'])})
 it('«Inserisci cavolfiore gratinato broccoli lessi peperoni fritti con aglio» → 3 contorni',async()=>{
  const r=await play(['Elimina tutti i contorni menù pranzo','Inserisci cavolfiore gratinato broccoli lessi peperoni fritti con aglio','Si'])
  expect(G(r.menus[3],'Contorni')).toEqual(['Cavolfiore gratinato','Broccoli lessi','Peperoni fritti con aglio'])})
 it('«pollo fritto» resta un piatto',async()=>{const r=await play(['Elimina tutti I secondi menù pranzo','inserisci pollo fritto, tagliata'])
  expect(G(r.menus[2],'Secondi')).toEqual(['Pollo fritto','Tagliata'])})})

// Chat vera 29/10 10:55 (…384): proposta dei Secondi in attesa del «sì», poi un altro comando → la proposta cade, ma lo si DICE.
describe('RL13) proposta lasciata cadere: avviso coi piatti',()=>{
 it('proposta Secondi → «Elimina tutti i contorni menu giorno»: Contorni svuotati + avviso, Secondi non scritti',async()=>{
  const r=await play(['Elimina tutti I secondi menù pranzo','Inserisci coppa alla griglia parmigiana di melanzane fritto di anelli con verdure','Elimina tutti i contorni menu giorno'])
  expect(r.replies[1]).toMatch(/Ho capito così/);expect(secItems(r.menus[3],'Menu Giorno','Contorni')).toEqual([]);expect(secItems(r.menus[3],'Menu Giorno','Secondi')).toEqual([])
  // 30/10 sera: la proposta non cade più: resta in attesa e si ripete (NON scritta), un «sì» dopo la scrive
  expect(r.replies[2]).toMatch(/NON li ho ancora scritti/);expect(r.replies[2]).toMatch(/Coppa alla griglia/)})
 it('…e il «sì» dopo la scrive',async()=>{const r=await play(['Elimina tutti I secondi menù pranzo','Inserisci coppa alla griglia parmigiana di melanzane fritto di anelli con verdure','Elimina tutti i contorni menu giorno','sì'])
  expect(secItems(r.menus[4],'Menu Giorno','Secondi').length).toBe(3);expect(secItems(r.menus[4],'Menu Giorno','Contorni')).toEqual([])})
 it('«sì» alla proposta: nessun avviso',async()=>{const r=await play(['Elimina tutti I secondi menù pranzo','Inserisci coppa alla griglia parmigiana di melanzane fritto di anelli con verdure','sì'])
  expect(r.replies[2]).not.toMatch(/NON l’ho inserito/);expect(secItems(r.menus[3],'Menu Giorno','Secondi').length).toBe(3)})
 it('«no» alla proposta: nessun avviso',async()=>{const r=await play(['Elimina tutti I secondi menù pranzo','Inserisci coppa alla griglia parmigiana di melanzane fritto di anelli con verdure','no'])
  expect(r.replies[2]).not.toMatch(/NON l’ho inserito/)})})

// Banco liste 29/10 (tests/eval/split-battery-1029.test.ts, nomi veri in un file privato): i casi tipo, con nomi sintetici.
describe('RL14) liste senza virgole: mai scritte subito, proposta giusta',()=>{
 const G=(w:any,s:string)=>secItems(w,'Menu Giorno',s)
 const cases:[string,string,string[]][]=[
  ['Secondi','gamberoni alla griglia  Stinco di maiale al forno con contorno  Cotoletta di pollo con contorno',['Gamberoni alla griglia','Stinco di maiale al forno con contorno','Cotoletta di pollo con contorno']],
  ['Primi','Rigatoni cacio e pepe la parmigiana',['Rigatoni cacio e pepe','Parmigiana']],
  ['Secondi','scaloppine al vino bianco fritto solo totani grigliata di pesce',['Scaloppine al vino bianco','Fritto solo totani','Grigliata di pesce']],
  ['Contorni','patatine fritte trevisana alla griglia patate al forno',['Patatine fritte','Trevisana alla griglia','Patate al forno']],
  ['Primi','orzo con gamberi e zucchine sedanini con crema di zucca e speck croccante',['Orzo con gamberi e zucchine','Sedanini con crema di zucca e speck croccante']]]
 for(const [sec,list,want] of cases)it(list,async()=>{const r=await play(['Eliminare tutti i '+sec.toLowerCase()+' dal menù pranzo','Inserisci '+list,'Si'])
  expect(G(r.menus[2],sec)).toEqual([]);expect(r.replies[1]).toMatch(/Ho capito così/);expect(G(r.menus[3],sec)).toEqual(want)})
 it('un piatto di 4+ parole senza virgole: si conferma, non si scrive subito',async()=>{const r=await play(['Eliminare tutti i secondi dal menù pranzo','Inserisci patata chips insalata mista'])
  expect(G(r.menus[2],'Secondi')).toEqual([]);expect(r.replies[1]).toMatch(/Ho capito così/)})
 it('con le virgole si scrive subito',async()=>{const r=await play(['Eliminare tutti i secondi dal menù pranzo','Inserisci coppa alla griglia, parmigiana di melanzane, fritto di anelli con verdure'])
  expect(G(r.menus[2],'Secondi')).toEqual(['Coppa alla griglia','Parmigiana di melanzane','Fritto di anelli con verdure'])})})

// 29/10 — modo d'uso deciso da Manuel per Luisa: «svuota il menu pranzo», poi «i primi sono …, i secondi sono …, i contorni sono …».
describe('RL15) «svuota il menu pranzo» + «i primi sono … i secondi sono … i contorni sono …»',()=>{
 const G=(w:any,s:string)=>secItems(w,'Menu Giorno',s)
 const P1=["Penne all'arrabbiata",'Tagliolini panna speck e zucchine','Strozzapreti ai 4 formaggi'],S1=['Coppa alla griglia','Parmigiana di melanzane','Fritto di anelli con verdure'],C1=['Cavolfiore gratinato','Broccoli lessi','Peperoni fritti con aglio']
 const msgs:[string,string][]=[
  ['una riga, virgole',"i primi sono penne all'arrabbiata, tagliolini panna speck e zucchine, strozzapreti ai 4 formaggi; i secondi sono coppa alla griglia, parmigiana di melanzane, fritto di anelli con verdure; i contorni sono cavolfiore gratinato, broccoli lessi, peperoni fritti con aglio"],
  ['a capo, senza virgole',"I primi sono penne all'arrabbiata tagliolini panna speck e zucchine strozzapreti ai 4 formaggi\nI secondi sono coppa alla griglia parmigiana di melanzane fritto di anelli con verdure\nI contorni sono cavolfiore gratinato broccoli lessi peperoni fritti con aglio"],
  ['una riga senza virgole',"i primi sono penne all'arrabbiata tagliolini panna speck e zucchine strozzapreti ai 4 formaggi i secondi sono coppa alla griglia parmigiana di melanzane fritto di anelli con verdure i contorni sono cavolfiore gratinato broccoli lessi peperoni fritti con aglio"],
  ['un piatto per riga',"Primi:\nPenne all'arrabbiata\nTagliolini panna speck e zucchine\nStrozzapreti ai 4 formaggi\nSecondi:\nCoppa alla griglia\nParmigiana di melanzane\nFritto di anelli con verdure\nContorni:\nCavolfiore gratinato\nBroccoli lessi\nPeperoni fritti con aglio"]]
 for(const [lab,m] of msgs)it(lab,async()=>{const r=await play(['svuota il menu pranzo',m,'sì'])
  expect([G(r.menus[1],'Primi'),G(r.menus[1],'Secondi'),G(r.menus[1],'Contorni')]).toEqual([[],[],[]])
  const fin=/Ho capito così/.test(r.replies[1]!)?r.menus[3]:r.menus[2]
  expect([G(fin,'Primi'),G(fin,'Secondi'),G(fin,'Contorni')]).toEqual([P1,S1,C1]);expect(allItems(fin).includes('Menu Cena')).toBe(true)})
 it('in tre messaggi separati',async()=>{const r=await play(['svuota il menu pranzo',"i primi sono penne all'arrabbiata, tagliolini panna speck e zucchine, strozzapreti ai 4 formaggi",'i secondi sono coppa alla griglia, parmigiana di melanzane, fritto di anelli con verdure','i contorni sono cavolfiore gratinato, broccoli lessi, peperoni fritti con aglio'])
  expect([G(r.menus[4],'Primi'),G(r.menus[4],'Secondi'),G(r.menus[4],'Contorni')]).toEqual([P1,S1,C1])})
 it('il Menu Cena non si tocca',async()=>{const r=await play(['svuota il menu pranzo',msgs[0]![1],'sì']);for(const s of ['Primi','Secondi','Contorni'])expect(CENA(r.menus[r.menus.length-1],s)).toEqual(CENA(r.menus[0],s))})})

// Decisione Manuel 29/10: «togli tutto il menu pranzo» = svuota; «elimina (tutto) il menu pranzo» = «svuotarlo o eliminarlo definitivamente?»
describe('RL16) togli tutto = svuota; elimina il menu = domanda svuota/elimina',()=>{
 const G=(w:any,s:string)=>secItems(w,'Menu Giorno',s)
 const empty=(w:any)=>expect([G(w,'Primi'),G(w,'Secondi'),G(w,'Contorni')]).toEqual([[],[],[]])
 const out:string[]=[]
 afterAll(()=>console.log('RL16 risposte:\n'+out.join('\n=====\n')))
 for(const t of ['togli tutto il menu pranzo','leva tutto il menu del pranzo','togli tutto il menù pranzo'])it(t+' → svuotato subito, sottomenu e Cena intatti',async()=>{const r=await play([t]);out.push(t+'\n→ '+r.replies[0])
  empty(r.menus[1]);expect(shape(r.menus[1])).toBe(shape(r.menus[0]));expect(r.replies[0]).toMatch(/svuotato/);expect(r.replies[0]).not.toMatch(/\?$/)
  for(const s of ['Primi','Secondi','Contorni'])expect(CENA(r.menus[1],s)).toEqual(CENA(r.menus[0],s))})
 for(const t of ['elimina tutto il menu pranzo','elimina il menu pranzo','cancella il menù del pranzo','togli il menu pranzo'])it(t+' → domanda, niente scritto',async()=>{const r=await play([t]);out.push(t+'\n→ '+r.replies[0])
  same(r,0,1);expect(r.replies[0]).toMatch(/Vuoi \*svuotare\* il \*Menu Giorno\* o \*eliminarlo\* definitivamente\?/);expect(r.replies[0]).toMatch(/\*Primi\*, \*Secondi\* e \*Contorni\*/)})
 for(const a of ['svuota','svuotalo','sì svuota','solo i piatti','la prima'])it('… → «'+a+'» = svuotato, Menu e sottomenu restano',async()=>{const r=await play(['elimina tutto il menu pranzo',a]);out.push('elimina tutto il menu pranzo → '+a+'\n→ '+r.replies[1])
  empty(r.menus[2]);expect(shape(r.menus[2])).toBe(shape(r.menus[0]))})
 for(const a of ['elimina','eliminalo','elimina definitivamente','sì eliminalo','definitivamente'])it('… → «'+a+'» = Menu eliminato',async()=>{const r=await play(['elimina tutto il menu pranzo',a]);expect(M(r.menus[2],'Menu Giorno')).toBeFalsy();expect(M(r.menus[2],'Menu Cena')).toBeTruthy()})
 for(const a of ['sì','ok','va bene','👍'])it('… → «'+a+'» da solo = richiede quale, niente scritto; poi «svuota» svuota',async()=>{const r=await play(['elimina tutto il menu pranzo',a,'svuota']);out.push('… → '+a+'\n→ '+r.replies[1])
  same(r,0,2);expect(r.replies[1]).toMatch(/scrivi \*svuota\*/);empty(r.menus[3]);expect(M(r.menus[3],'Menu Giorno')).toBeTruthy()})
 for(const a of ['no','annulla','lascia stare','grazie'])it('… → «'+a+'» = niente; poi «sì» non elimina',async()=>{const r=await play(['elimina tutto il menu pranzo',a,'sì']);same(r,0,3)})
 it('svuota → poi «i primi sono …» come sempre',async()=>{const r=await play(['elimina tutto il menu pranzo','svuota',"i primi sono lasagna, gnocchi al ragù"]);expect(G(r.menus[3],'Primi')).toEqual(['Lasagna','Gnocchi al ragù'])})
 it('svuota → «annulla» rimette tutto',async()=>{const r=await play(['elimina tutto il menu pranzo','svuota','annulla']);same(r,0,3)})
 it('alla carta: «elimina il menu alla carta» → «svuota» chiede ancora il sì (tanti piatti)',async()=>{const r=await play(['elimina il menu alla carta','svuota']);out.push('alla carta → svuota\n→ '+r.replies[1]);same(r,0,2);expect(r.replies[1]).toMatch(/sì/)})
})
