// revisore 10-A (07/11): difetti riprodotti sulle funzioni v249 (ordine dei Menu, foto col titolo nuovo, «Non ho capito») e sulle novità del 07/11
// (rinomina, «suota», «petto»). Ogni test ROSSO descrive il comportamento giusto per il ristoratore. Webhook vero, DB finto, nessuna rete.
import {afterAll,describe,expect,it,vi} from 'vitest'
import {readFileSync} from 'node:fs'
vi.hoisted(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-07T16:00:00Z'))})
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
vi.mock('../../apps/server/src/lib/image-store.ts',()=>({passthroughImage:(b:Buffer)=>b,downscaleOversizedImage:async(b:Buffer)=>b,saveImageBuffer:async()=>({url:'/uploads/26050ecd-2e55-4057-a4c5-bff2b449cd47/finto.jpg'})}))
import {closeHarness} from '../eval/route-harness.js'
import {runConversation} from '../../apps/server/src/bot-v3/harness.js'
import {visibleSectionOrder} from '../../apps/web/src/lib/menu-category-pages.ts'
import {RENAME_DASHBOARD,NOTHING_PENDING} from '../../apps/server/src/bot-v2/replies.js'
afterAll(()=>closeHarness())
const PF=()=>JSON.parse(readFileSync(new URL('../fixtures/portofranco-1106.json',import.meta.url),'utf8'))
const JPG=new Uint8Array(readFileSync(new URL('../fixtures/foto-foglio-320.jpg',import.meta.url)))
const P=(caption='')=>({photo:{caption,bytes:JPG}})
const opus=(sheet:unknown)=>async(_u:string,init:any)=>{const b=JSON.parse(init.body)
 if(b.model!=='claude-opus-5-5')return new Response(JSON.stringify({error:{message:'test: solo Opus'}}),{status:503,headers:{'content-type':'application/json'}})
 return new Response(JSON.stringify({type:'message',stop_reason:'end_turn',usage:{input_tokens:1,output_tokens:1},content:[{type:'text',text:JSON.stringify(sheet)}]}),{status:200,headers:{'content-type':'application/json'}})}
const sheet=(title:string|null,secs:[string,[string,number|null][]][])=>({is_menu:true,title,doubts:[],menu_prices:[],sections:secs.map(([name,d])=>({name,dishes:d.map(([n,price])=>({name:n,price}))}))})
const items=(w:any)=>{const o:Record<string,any>={};for(const m of w.menus)for(const s of m.sections)for(const i of s.items)o[m.name+' › '+s.name+' › '+i.name]={price:i.price,available:i.available!==false,hidden:!!i.hidden};return o}
const order=(w:any)=>w.menus.map((m:any)=>m.name)
const same=(a:any,b:any)=>JSON.stringify(items(a))===JSON.stringify(items(b))
const NATALE=()=>opus(sheet('Menu di Natale',[['Primi',[['Lasagne',12],['Tortellini in brodo',11]]],['Secondi',[['Cappone',20]]]]))
const NATALE_NP=()=>opus(sheet('Menu di Natale',[['Primi',[['Lasagne',null]]],['Secondi',[['Cappone',null]]]]))

describe('ordine dei Menu (v249)',()=>{
 // BLOCCANTE — readMenuOrder (reader.ts:604-610): basta «menu» + un verbo («metti/sposta») + una posizione; il resto della frase (un piatto) non conta
 for(const msg of ['metti la carbonara al primo posto nel menu cena','nei dolci del menu cena metti il tiramisù per ultimo','nel menu giorno metti le lasagne in cima ai primi','sposta la tagliata nel menu cena in fondo'])
  it('una frase sulla posizione di un PIATTO non sposta il Menu: «'+msg+'»',async()=>{
   const r=await runConversation([msg],'victoria')
   expect(order(r.menus[1])).toEqual(order(r.menus[0]));expect(r.menus[1].design?.manualOrder).not.toBe(true);expect(r.replies[0]).not.toContain('spostato*')})
 // ALTO — applyStructAction move_menu (twilio-menu-structure.ts:76) accende design.manualOrder fotografando solo l'ordine dei Menu; la dashboard
 // (selection.ts dropOps → manualOrderSnapshot) fotografa anche l'ordine dei sottomenu: senza, la pagina pubblica cambia l'ordine dei sottomenu di tutti i Menu
 it('«sposta il menu cena in cima»: i sottomenu restano nell’ordine che vedevano i clienti',async()=>{
  const r=await runConversation(['sposta il menu cena in cima'],'victoria')
  expect(r.menus[1].design?.manualOrder).toBe(true)
  for(const m0 of r.menus[0].menus){const m1=r.menus[1].menus.find((x:any)=>x.id===m0.id)
   expect(visibleSectionOrder(m1.sections,true),m0.name).toEqual(visibleSectionOrder(m0.sections,false))}})
 // MEDIO — menuMoved (replies.ts:209) non guarda se il Menu è nascosto
 it('un Menu nascosto spostato in cima non «è il primo che vedono i clienti»',async()=>{
  const r=await runConversation(['nascondi il menu drinks','sposta il menu drinks in prima posizione'],'victoria')
  expect(r.menus[2].menus[0].name).toBe('Drinks');expect(r.replies[1]).not.toContain('il primo che vedono i clienti')})
 // MEDIO — readMenuOrder vuole la parola «menu» e solo le posizioni fino a «sesto»: richieste chiare finiscono in «Non ho capito»
 it('«sposta drinks in cima» (PortoFranco, il Menu si chiama DRINKS) sposta il Menu',async()=>{
  const r=await runConversation(['sposta drinks in cima'],PF());expect(r.menus[1].menus[0].name).toBe('DRINKS')})
})

describe('rinomina (07/11)',()=>{
 // BLOCCANTE — readRename, ramo «X si chiama Y» (reader.ts:628): qualunque frase con «si chiama» dopo un piatto in carta diventa togli X + metti «resto della frase»
 for(const msg of ['la margherita si chiama come la regina','la bufala si chiama così per la mozzarella','la caprese si chiama ancora caprese?'])
  it('chiacchiera/domanda con «si chiama» non toglie il piatto né crea un nome inventato: «'+msg+'»',async()=>{
   const r=await runConversation([msg],'victoria');expect(same(r.menus[1],r.menus[0])).toBe(true)})
 // BLOCCANTE — readRename non controlla che il nome nuovo sia già in carta (reader.ts:631-632): lo swap riscrive il prezzo del piatto che c'è già, senza dirlo
 it('«rinomina la caprese in bruschetta» (la Bruschetta c’è già, 6 €): niente prezzo cambiato in silenzio, si chiede',async()=>{
  const r=await runConversation(['rinomina la caprese in bruschetta'],'victoria');const w=items(r.menus[1])
  expect(w['Alla carta › Antipasti di terra › Bruschetta'].price).toBe(6);expect(w['Alla carta › Antipasti di terra › Caprese']).toBeTruthy()})
 // ALTO — cmdOther (engine.ts:713): RENAME_DISH solo se c'è la parola «piatto»; altrimenti RENAME_DASHBOARD («i nomi dei Menu… qui cambio solo i piatti»),
 // falso e fuorviante quando si parla di un piatto
 for(const msg of ['cambia il nome della caprese','puoi cambiare il nome alla bruschetta?','nel menu cena rinomina l insalata mista in insalata verde','rinomina la tagliata in tagliata di manzo','rinomina la caprese in caprese di bufala a 12'])
  it('rinomina di un PIATTO che il bot non risolve: mai «si fa dalla dashboard / qui cambio solo i piatti»: «'+msg+'»',async()=>{
   const r=await runConversation([msg],'victoria');expect(r.replies[0]).not.toBe(RENAME_DASHBOARD)})
 it('«nel menu cena rinomina l’insalata mista in insalata verde»: il Menu detto risolve l’omonimo e la rinomina si fa',async()=>{
  const r=await runConversation(['nel menu cena rinomina l insalata mista in insalata verde'],'victoria');const w=items(r.menus[1])
  expect(w['Menu Cena › Contorni › Insalata verde']).toBeTruthy();expect(w['Menu Cena › Contorni › Insalata mista']).toBeUndefined();expect(w['Menu Giorno › Contorni › Insalata mista']).toBeTruthy()})
})

describe('nomi: «Corretto» (piatto di Victoria) dopo una scrittura su Alla carta',()=>{
 // ALTO — dishHits (bot-v2/engine.ts:516-526, contesto prima di tutto, rev6 A1): nel Menu di contesto vale anche il nome vicino («sorbetto» per «corretto»),
 // prima del nome ESATTO in un altro Menu → «Quale Corretto metto a 3 €? 1. Sorbetto al limone 2. Sorbetto alla vodka» (il Corretto vero non c'è)
 it('«corretto a 3» dopo «la caprese a 12»: il Corretto (Drinks › Caffetteria) va a 3 €, o almeno è fra le scelte',async()=>{
  const r=await runConversation(['la caprese a 12','corretto a 3'],'victoria')
  expect(r.replies[1]).not.toContain('Sorbetto');expect(items(r.menus[2])['Drinks › Caffetteria › Corretto'].price).toBe(3)})
})

describe('foto col titolo nuovo a conferma unica (v249)',()=>{
 // BLOCCANTE — photoFollowUp (route.ts:495-496) → photoAnswerMenu (route.ts:442-449): nel riepilogo unico «sì/va bene» sono parole di riempimento, così
 // «va bene, alla carta» (il riepilogo stesso dice «Alla carta: ogni piatto col suo prezzo») e «sì, per la cena» RISCRIVONO un Menu esistente col foglio
 for(const msg of ['va bene, alla carta','sì, per la cena'])
  it('«'+msg+'» al riepilogo del Menu di Natale non sostituisce un Menu esistente (crea, o chiede)',async()=>{
   const r=await runConversation([P(),msg],'victoria',{anthropic:NATALE()})
   expect(r.replies[0]).toContain('*Creo il Menu di Natale*')
   const keep=(w:any)=>Object.fromEntries(Object.entries(items(w)).filter(([k])=>!k.startsWith('Menu di Natale')))
   expect(JSON.stringify(keep(r.menus[2]))).toBe(JSON.stringify(items(r.menus[0])))})
 // MEDIO — foglio senza prezzi: il riepilogo offre «3 (alla carta)» e anche «alla carta» come Menu esistente; «alla carta» va sul Menu esistente e risponde
 // «Ho letto il foglio ma i piatti non hanno il prezzo… il menu non è cambiato» (falso rispetto alla domanda fatta)
 it('foglio senza prezzi, risposta «alla carta» = struttura alla carta del Menu nuovo (come «3»)',async()=>{
  const r=await runConversation([P(),'alla carta'],'victoria',{anthropic:NATALE_NP()})
  expect(r.replies[0]).toContain('*3* (alla carta)');expect(r.replies[1]).toContain('*Creo il Menu di Natale*');expect(r.replies[1]).not.toContain('non hanno il prezzo')})
 // MEDIO — dopo 10 minuti la foto e la conferma decadono senza dirlo: «sì» → «Non c’è niente da confermare», «giorno» → «Non ho capito»
 it('«sì» 11 minuti dopo il riepilogo: si dice che la foto è scaduta, non «niente da confermare»',async()=>{
  const r=await runConversation([P(),{wait:11},'sì'],'victoria',{anthropic:NATALE()})
  expect(r.replies[1]).not.toContain(NOTHING_PENDING.split('\n')[0]);expect(r.replies[1]).toMatch(/scadut/)})
 // MEDIO — titolo che contiene il nome di un Menu («Cena di Natale») o locale senza Menu fisso e foglio senza prezzi (PortoFranco): resta la domanda
 // «Rispondi *nuovo*»; il «sì» (risposta naturale a «Lo creo nuovo…?») → «Non c’è niente da confermare»
 it('«Lo creo nuovo…? Rispondi nuovo» → «sì» non è «niente da confermare»',async()=>{
  const r=await runConversation([P(),'sì'],PF(),{anthropic:NATALE_NP()})
  expect(r.replies[0]).toContain('Lo creo nuovo');expect(r.replies[1]).not.toContain(NOTHING_PENDING.split('\n')[0])})
})

describe('«Non ho capito» parlante (v249)',()=>{
 // MEDIO — notUnderstoodAbout (bot-v3/replies.ts:222-230) promette «cambiare i prezzi delle opzioni» per ogni Menu, anche alla carta (senza opzioni)
 it('per il Menu Alla carta non promette «i prezzi delle opzioni»',async()=>{
  const r=await runConversation(['fai il menu alla carta più bello'],'victoria')
  expect(r.replies[0]).toContain('«fai il menu alla carta più bello»');expect(r.replies[0]).not.toContain('prezzi delle opzioni')})
})
