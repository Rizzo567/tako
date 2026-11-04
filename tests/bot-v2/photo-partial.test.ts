// 04/11 (decisione Manuel, caso reale: foto con scritto solo «Contorni: …» → «rimandala con menu giorno» → la seconda foto cancellava Primi e Secondi).
// Regola: foglio col TITOLO = Menu intero (come prima); foglio SENZA titolo = solo i sottomenu scritti, gli altri intatti; senza titolo né Menu in
// didascalia → «Per quale Menu è?» e la risposta basta; «aggiungi questi…» = aggiunge ai piatti che ci sono. Sottomenu equivalenti («Primi piatti»
// = «Primi»), mai doppioni. Webhook vero, DB finto, Opus finto, lettore delle frasi solo regole.
import {afterAll,describe,expect,it,vi} from 'vitest'
import {readFileSync} from 'node:fs'
vi.hoisted(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-04T13:00:00Z'))})
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
vi.mock('../../apps/server/src/lib/image-store.ts',()=>({passthroughImage:(b:Buffer)=>b,downscaleOversizedImage:async(b:Buffer)=>b,saveImageBuffer:async()=>({url:'/uploads/26050ecd-2e55-4057-a4c5-bff2b449cd47/finto.jpg'})}))
import {closeHarness} from '../eval/route-harness.js'
import {runConversation} from '../../apps/server/src/bot-v2/harness.js'
import {equivalentSection} from '../../apps/server/src/lib/menu-replace.js'
import {PHOTO_PROPOSAL_DROPPED} from '../../apps/server/src/bot-v2/replies.js'
afterAll(()=>closeHarness())
const JPG=new Uint8Array(readFileSync(new URL('../fixtures/foto-foglio-320.jpg',import.meta.url)))
const P=(caption:string)=>({photo:{caption,bytes:JPG}})
/** Opus finto: risponde col foglio dato; le chiamate al lettore delle frasi (Haiku) falliscono → resta il lettore a regole */
const opus=(sheet:unknown)=>async(_u:string,init:any)=>{const b=JSON.parse(init.body)
 if(b.model!=='claude-opus-5-5')return new Response(JSON.stringify({error:{message:'test: solo Opus'}}),{status:503,headers:{'content-type':'application/json'}})
 return new Response(JSON.stringify({type:'message',stop_reason:'end_turn',usage:{input_tokens:1,output_tokens:1},content:[{type:'text',text:JSON.stringify(sheet)}]}),{status:200,headers:{'content-type':'application/json'}})}
const sheet=(title:string|null,secs:[string,string[]][])=>({is_menu:true,title,doubts:[],sections:secs.map(([name,d])=>({name,dishes:d.map(n=>({name:n,price:null}))}))})
const M=(w:any,name:string)=>w.menus.find((m:any)=>m.name===name)
const secs=(w:any,menu:string)=>M(w,menu).sections.map((s:any)=>[s.name,s.items.map((i:any)=>i.name)])
const all=(w:any)=>JSON.stringify(w.menus.map((m:any)=>[m.name,m.sections.map((s:any)=>[s.name,s.items.map((i:any)=>i.id+i.name+':'+i.price)])]))
const SECONDI=['Merluzzo in umido','Cotoletta di nodino','Lonza alla griglia con rucola e pomodori']
const CONTORNI=sheet(null,[['Contorni',['Patate al forno','Spinaci']]])

describe('foto del foglio: intero col titolo, parziale senza',()=>{
 it('col titolo «Menu Giorno» = Menu intero (come prima): Primi e Secondi svuotati; «annulla» rimette tutto',async()=>{
  const r=await runConversation([P(''),'annulla'],'victoria',{anthropic:opus(sheet('Menu Giorno',[['Contorni',['Patate al forno','Spinaci']]]))})
  expect(secs(r.menus[1],'Menu Giorno')).toEqual([['Contorni',['Patate al forno','Spinaci']],['Primi',[]],['Secondi',[]]])
  expect(r.replies[0]).not.toContain('non li ho toccati')
  expect(all(r.menus[2])).toBe(all(r.menus[0]))})
 it('senza titolo, didascalia «menu giorno»: solo i Contorni; Primi e Secondi intatti, ordine invariato; «annulla» rimette i Contorni',async()=>{
  const r=await runConversation([P('menu giorno'),'annulla'],'victoria',{anthropic:opus(CONTORNI)})
  expect(secs(r.menus[1],'Menu Giorno')).toEqual([['Primi',[]],['Secondi',SECONDI],['Contorni',['Patate al forno','Spinaci']]])
  expect(r.replies[0]).toContain('Ho aggiornato solo i *Contorni* del *Menu Giorno*.\nNon ho toccato *Primi* e *Secondi*.')
  expect(r.replies[0]).toContain('scrivi *annulla*')
  expect(JSON.stringify(r.menus[1].menus.filter((m:any)=>m.name!=='Menu Giorno'))).toBe(JSON.stringify(r.menus[0].menus.filter((m:any)=>m.name!=='Menu Giorno')))
  expect(all(r.menus[2])).toBe(all(r.menus[0]))})
 it('parziale: un piatto con lo stesso nome tiene il suo id',async()=>{
  const r=await runConversation([P('menu giorno')],'victoria',{anthropic:opus(sheet(null,[['Contorni',['Insalata mista','Patate']]]))})
  const id0=M(r.menus[0],'Menu Giorno').sections[2].items.find((i:any)=>i.name==='Insalata mista').id
  expect(M(r.menus[1],'Menu Giorno').sections[2].items.map((i:any)=>i.id)[0]).toBe(id0)})
 it('senza titolo né didascalia: «Per quale Menu è?» → «giorno» basta (niente seconda foto), parziale; «annulla» torna indietro',async()=>{
  const r=await runConversation([P(''),'giorno','annulla'],'victoria',{anthropic:opus(CONTORNI)})
  expect(r.replies[0]).toContain('Per quale Menu è?\n\nRispondi «giorno», «cena» o «alla carta».');expect(all(r.menus[1])).toBe(all(r.menus[0]))
  expect(secs(r.menus[2],'Menu Giorno')).toEqual([['Primi',[]],['Secondi',SECONDI],['Contorni',['Patate al forno','Spinaci']]])
  expect(r.replies[1]).toContain('Ho aggiornato solo i *Contorni* del *Menu Giorno*')
  expect(all(r.menus[3])).toBe(all(r.menus[0]))})
 it('«è per il menu cena» / «Menu Giorno» rispondono; un altro messaggio fa decadere la lettura (nessun effetto), dopo 10 minuti anche',async()=>{
  const a=await runConversation([P(''),'è per il menu cena'],'victoria',{anthropic:opus(CONTORNI)})
  expect(secs(a.menus[2],'Menu Cena').map((x:any)=>x[0])).toEqual(['Primi','Secondi','Contorni']);expect(secs(a.menus[2],'Menu Cena')[2][1]).toEqual(['Patate al forno','Spinaci'])
  const b=await runConversation([P(''),'mandami il menu cena','giorno'],'victoria',{anthropic:opus(CONTORNI)})
  expect(b.replies[1]).toContain('PDF');expect(all(b.menus[3])).toBe(all(b.menus[0]));expect(b.replies[2]).not.toContain('aggiornato')
  const c=await runConversation([P(''),{wait:11},'giorno'],'victoria',{anthropic:opus(CONTORNI)})
  expect(all(c.menus[2])).toBe(all(c.menus[0]))
  const d=await runConversation([P(''),'svuota il menu cena'],'victoria',{anthropic:opus(CONTORNI)})
  expect(d.replies[1]).toContain('svuotato');expect(secs(d.menus[2],'Menu Giorno')).toEqual(secs(d.menus[0],'Menu Giorno'))})
 it('«aggiungi questi al menu giorno» (anche col titolo) = aggiunge ai Contorni che ci sono, niente doppioni; «annulla» li toglie',async()=>{
  const r=await runConversation([P('aggiungi questi al menu giorno'),'annulla'],'victoria',{anthropic:opus(sheet('Menu Giorno',[['Contorni',['Spinaci','Insalata mista']]]))})
  expect(secs(r.menus[1],'Menu Giorno')).toEqual([['Primi',[]],['Secondi',SECONDI],['Contorni',['Carote prezzemolate','Fagiolini lessi','Insalata mista','Spinaci']]])
  expect(r.replies[0]).toContain('Ho aggiunto i piatti del foglio a quelli che c’erano già nei *Contorni* del *Menu Giorno*.')
  expect(all(r.menus[2])).toBe(all(r.menus[0]))})
 it('«solo i contorni» in didascalia col titolo = parziale',async()=>{
  const r=await runConversation([P('solo i contorni del menu giorno')],'victoria',{anthropic:opus(sheet('Menu Giorno',[['Contorni',['Spinaci']]]))})
  expect(secs(r.menus[1],'Menu Giorno')).toEqual([['Primi',[]],['Secondi',SECONDI],['Contorni',['Spinaci']]])})
})

describe('sottomenu equivalenti: mai doppioni',()=>{
 it('«Primi piatti» / «Secondi piatti» sul foglio vanno in Primi / Secondi',async()=>{
  const r=await runConversation([P('')],'victoria',{anthropic:opus(sheet('Menu Giorno',[['Primi piatti',['Carbonara']],['Secondi piatti',['Pollo']],['CONTORNI',['PATATE AL FORNO']]]))})
  expect(secs(r.menus[1],'Menu Giorno')).toEqual([['Primi',['Carbonara']],['Secondi',['Pollo']],['Contorni',['Patate al forno']]])})
 it('regola pura: solo la coda generica «piatti» e singolare/plurale; i qualificatori distinguono',()=>{
  const S=(...n:string[])=>n.map(name=>({name}))
  expect(equivalentSection(S('Primi','Secondi','Contorni'),'Primi piatti')?.name).toBe('Primi')
  // un qualificatore distingue: «Secondi di carne» ≠ «Secondi», «Secondi di pesce» ≠ «Secondi di carne» (revisione 04/11)
  expect(equivalentSection(S('Primi','Secondi'),'Secondi di carne')).toBeUndefined()
  expect(equivalentSection(S('Secondi di carne'),'Secondi di pesce')).toBeUndefined()
  expect(equivalentSection(S('Antipasti di mare'),'Antipasti di terra')).toBeUndefined()
  expect(equivalentSection(S('Secondi di carne','Dolci'),'Secondi di carne piatti')?.name).toBe('Secondi di carne')
  expect(equivalentSection(S('Primi piatti','Dolci'),'Primi')?.name).toBe('Primi piatti')
  expect(equivalentSection(S('Primi','Dolci'),'Dolce')?.name).toBe('Dolci')
  expect(equivalentSection(S('Secondi di pesce','Secondi di carne'),'Secondi')).toBeUndefined()
  expect(equivalentSection(S('Antipasti di terra','Antipasti di mare'),'Antipasti di mare')?.name).toBe('Antipasti di mare')
  expect(equivalentSection(S('Primi'),'Pizze')).toBeUndefined()})
})

describe('qualificatori diversi = sottomenu diversi (revisione 04/11, come v227)',()=>{
 const CARNE_MARE={menus:[{id:'6c000000-5555-4555-8555-000000000001',name:'Alla carta',type:'main',sections:[
  {id:'7c000000-5555-4555-8555-000000000002',name:'Antipasti di mare',items:[{id:'5c000000-5555-4555-8555-000000000003',name:'Cozze',price:9}]},
  {id:'7c000000-5555-4555-8555-000000000004',name:'Secondi di carne',items:[{id:'5c000000-5555-4555-8555-000000000005',name:'Tagliata',price:20}]}]}],design:{}}
 const opusP=(secs:[string,[string,number][]][],title:string|null)=>opus({is_menu:true,title,doubts:[],sections:secs.map(([name,d])=>({name,dishes:d.map(([n,p])=>({name:n,price:p}))}))})
 it('foglio col titolo e 4 sottomenu → 4 sottomenu separati',async()=>{
  const r=await runConversation([P('')],CARNE_MARE as any,{anthropic:opusP([['Antipasti di terra',[['Salumi',10]]],['Antipasti di mare',[['Polpo',12]]],['Secondi di carne',[['Filetto',22]]],['Secondi di pesce',[['Orata',18]]]],'Alla carta')})
  expect(secs(r.menus[1],'Alla carta').map((x:any)=>x[0]).sort()).toEqual(['Antipasti di mare','Antipasti di terra','Secondi di carne','Secondi di pesce'])
  expect(secs(r.menus[1],'Alla carta').find((x:any)=>x[0]==='Secondi di pesce')[1]).toEqual(['Orata'])})
 it('foglio senza titolo «Secondi di pesce: Orata, Branzino» non tocca «Secondi di carne»',async()=>{
  const r=await runConversation([P('alla carta')],CARNE_MARE as any,{anthropic:opusP([['Secondi di pesce',[['Orata',18],['Branzino',17]]]],null)})
  expect(secs(r.menus[1],'Alla carta')).toEqual([['Antipasti di mare',['Cozze']],['Secondi di carne',['Tagliata']],['Secondi di pesce',['Orata','Branzino']]])})
})

describe('foto con una proposta in sospeso',()=>{
 it('la risposta dice che la proposta di prima è annullata (non in silenzio)',async()=>{
  const r=await runConversation(['i secondi del menu giorno sono pollo, manzo',P('menu cena'),'sì'],'victoria',{anthropic:opus(sheet('Menu Cena',[['Primi',['Risotto']]]))})
  expect(r.replies[1].startsWith(PHOTO_PROPOSAL_DROPPED)).toBe(true);expect(secs(r.menus[3],'Menu Giorno')).toEqual(secs(r.menus[0],'Menu Giorno'))})
 it('revisione: il foglio NON si scrive (titolo sconosciuto) → nessuna frase, la proposta resta viva e «sì» la scrive',async()=>{
  const r=await runConversation(['i primi del menu cena sono carbonara, gricia',P(''),'sì'],'victoria',{anthropic:opus(sheet('Menu Natale',[['Primi',['Risotto']]]))})
  expect(r.states[0]!.kind).toBe('propose');expect(r.replies[1]).not.toContain(PHOTO_PROPOSAL_DROPPED);expect(r.replies[1]).toContain('Menu Natale')
  expect(secs(r.menus[3],'Menu Cena')[0]).toEqual(['Primi',['Carbonara','Gricia']])})
 it('revisione: foglio senza titolo → domanda (proposta viva); «giorno» scrive il foglio e allora dice che la proposta è annullata; «sì» dopo non scrive',async()=>{
  const r=await runConversation(['i primi del menu cena sono carbonara, gricia',P(''),'giorno','sì'],'victoria',{anthropic:opus(CONTORNI)})
  expect(r.replies[1]).not.toContain(PHOTO_PROPOSAL_DROPPED);expect(r.states[1]!.kind).toBe('propose')
  expect(r.replies[2].startsWith(PHOTO_PROPOSAL_DROPPED)).toBe(true);expect(secs(r.menus[3],'Menu Giorno')[2]).toEqual(['Contorni',['Patate al forno','Spinaci']])
  expect(secs(r.menus[4],'Menu Cena')).toEqual(secs(r.menus[0],'Menu Cena'))})
 it('«carta» risponde a «Per quale Menu è?» (= Alla carta)',async()=>{
  const r=await runConversation([P(''),'carta'],'victoria',{anthropic:opus({is_menu:true,title:null,doubts:[],sections:[{name:'Dolci',dishes:[{name:'Tiramisù',price:5}]}]})})
  expect(secs(r.menus[2],'Alla carta').find((x:any)=>x[0]==='Dolci')[1]).toEqual(['Tiramisù'])})
})
