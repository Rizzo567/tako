// 04/11 (decisione Manuel): i prezzi del MENU scritti sul foglio («Menu Giorno — Completo 16,90 / Solo primo 9», o un prezzo solo accanto al
// titolo) vanno sulle opzioni del Menu di destinazione, nella stessa scrittura dei piatti (stesso «annulla»). Webhook vero, DB finto, Opus finto.
import {afterAll,describe,expect,it,vi} from 'vitest'
import {readFileSync} from 'node:fs'
vi.hoisted(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-04T13:00:00Z'))})
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
vi.mock('../../apps/server/src/lib/image-store.ts',()=>({passthroughImage:(b:Buffer)=>b,downscaleOversizedImage:async(b:Buffer)=>b,saveImageBuffer:async()=>({url:'/uploads/26050ecd-2e55-4057-a4c5-bff2b449cd47/finto.jpg'})}))
import {closeHarness} from '../eval/route-harness.js'
import {runConversation} from '../../apps/server/src/bot-v2/harness.js'
import {matchSheetPrices} from '../../apps/server/src/bot-v2/route.js'
import {parsePhotoRead,PHOTO_SCHEMA,photoPrompt} from '../../apps/server/src/lib/menu-photo-read.js'
afterAll(()=>closeHarness())
const JPG=new Uint8Array(readFileSync(new URL('../fixtures/foto-foglio-320.jpg',import.meta.url)))
const P=(caption:string)=>({photo:{caption,bytes:JPG}})
const opus=(sheet:unknown)=>async(_u:string,init:any)=>{const b=JSON.parse(init.body)
 if(b.model!=='claude-opus-5-5')return new Response(JSON.stringify({error:{message:'test: solo Opus'}}),{status:503,headers:{'content-type':'application/json'}})
 return new Response(JSON.stringify({type:'message',stop_reason:'end_turn',usage:{input_tokens:1,output_tokens:1},content:[{type:'text',text:JSON.stringify(sheet)}]}),{status:200,headers:{'content-type':'application/json'}})}
const sheet=(title:string|null,prices:{label:string|null,price:number}[],secs:[string,string[]][]=[['Primi',['Risotto']]])=>({is_menu:true,title,doubts:[],menu_prices:prices,sections:secs.map(([name,d])=>({name,dishes:d.map(n=>({name:n,price:null}))}))})
const M=(w:any,name:string)=>w.menus.find((m:any)=>m.name===name)
const F=(w:any,menu:string)=>Object.fromEntries((M(w,menu).formulas??[]).map((f:any)=>[f.name,f.price]))
const dishes=(w:any,menu:string)=>M(w,menu).sections.flatMap((s:any)=>s.items.map((i:any)=>i.name))

describe('lettura: menu_prices nello schema e nel parse',()=>{
 it('schema obbligatorio, prompt con l\'esempio, parse pulito (massimo 6, prezzi non validi scartati, assente = vuoto)',()=>{
  expect(PHOTO_SCHEMA.required).toContain('menu_prices');expect(photoPrompt([])).toContain('Completo 16,90 / Solo primo 9');expect(photoPrompt([])).toMatch(/MAI i prezzi dei singoli piatti/)
  const base={is_menu:true,title:'Menu Giorno',doubts:[],sections:[{name:'Primi',dishes:[{name:'Risotto',price:null}]}]}
  const r=parsePhotoRead({...base,menu_prices:[{label:'  Completo ',price:16.9},{label:null,price:12},{label:'x',price:-1},{label:'y',price:'9'},{label:'z',price:99999},...Array.from({length:8},(_,i)=>({label:'o'+i,price:5}))]},{prompt:0,completion:0})
  expect(r.kind).toBe('menu');if(r.kind!=='menu')return
  expect(r.menuPrices.slice(0,2)).toEqual([{label:'Completo',price:16.9},{label:null,price:12}]);expect(r.menuPrices).toHaveLength(6)
  const n=parsePhotoRead(base,{prompt:0,completion:0});expect(n.kind==='menu'&&n.menuPrices).toEqual([])})
})

describe('abbinamento puro',()=>{
 const G={name:'Menu Giorno',formulas:[{id:'a',name:'Completo',price:12},{id:'b',name:'Solo primo',price:9},{id:'c',name:'Solo secondo',price:10}]}
 it('etichette, senza etichetta, sconosciuta, doppia, fuori soglia, uguale',()=>{
  const r=matchSheetPrices(G,[{label:null,price:16.9},{label:'primo',price:9.5},{label:'Primo + contorno',price:12},{label:'Completo',price:15},{label:'Solo secondo',price:500}])
  expect(r.set).toEqual([{formulaId:'a',name:'Completo',price:16.9,before:12},{formulaId:'b',name:'Solo primo',price:9.5,before:9}])
  expect(r.ignored.map(x=>x.why)).toEqual(['unknown','twice','range'])
  expect(matchSheetPrices(G,[{label:'Completo',price:12}])).toEqual({set:[],ignored:[]})
  expect(matchSheetPrices({name:'Alla carta',formulas:[]},[{label:null,price:16.9}]).ignored[0]!.why).toBe('none')
  expect(matchSheetPrices({name:'X',formulas:[{id:'u',name:'Degustazione',price:50}]},[{label:null,price:55}]).set[0]!.name).toBe('Degustazione')})
})

describe('foto col prezzo del menu',()=>{
 it('(a) «Completo 16,90» → Completo del Menu Giorno a 16,90, riga in risposta; (f) «annulla» rimette piatti e prezzo',async()=>{
  const r=await runConversation([P(''),'annulla'],'victoria',{anthropic:opus(sheet('Menu Giorno',[{label:'Completo',price:16.9}]))})
  expect(F(r.menus[1],'Menu Giorno')).toEqual({Completo:16.9,'Solo primo':9,'Solo secondo':10});expect(dishes(r.menus[1],'Menu Giorno')).toEqual(['Risotto'])
  expect(r.replies[0]).toContain('*Completo* del *Menu Giorno*: da 12 € a *16,90 €*.');expect(r.replies[0].trim().endsWith('scrivi *annulla*.')).toBe(true)
  expect(F(r.menus[2],'Menu Giorno')).toEqual(F(r.menus[0],'Menu Giorno'));expect(dishes(r.menus[2],'Menu Giorno')).toEqual(dishes(r.menus[0],'Menu Giorno'))})
 it('(b) prezzo senza etichetta → Completo',async()=>{
  const r=await runConversation([P('')],'victoria',{anthropic:opus(sheet('Menu Giorno',[{label:null,price:15}]))})
  expect(F(r.menus[1],'Menu Giorno').Completo).toBe(15)})
 it('(c) tre voci → tutte e tre; (f) «annulla» le rimette tutte',async()=>{
  const r=await runConversation([P(''),'annulla'],'victoria',{anthropic:opus(sheet('Menu Cena',[{label:'Completo',price:18},{label:'Solo primo',price:13},{label:'Solo secondo',price:15}]))})
  expect(F(r.menus[1],'Menu Cena')).toEqual({Completo:18,'Solo primo':13,'Solo secondo':15})
  expect(r.replies[0]).toContain('*Solo primo* del *Menu Cena*: da 12 € a *13 €*.')
  expect(F(r.menus[2],'Menu Cena')).toEqual(F(r.menus[0],'Menu Cena'));expect(dishes(r.menus[2],'Menu Cena')).toEqual(dishes(r.menus[0],'Menu Cena'))})
 it('(d) due voci; (e) etichetta sconosciuta ignorata e detta, le altre scritte',async()=>{
  const r=await runConversation([P('')],'victoria',{anthropic:opus(sheet('Menu Giorno',[{label:'Completo',price:13},{label:'Solo primo',price:9.5},{label:'Primo + contorno',price:12}]))})
  expect(F(r.menus[1],'Menu Giorno')).toEqual({Completo:13,'Solo primo':9.5,'Solo secondo':10})
  expect(r.replies[0]).toContain('Sul foglio c’è «Primo + contorno 12 €» ma il *Menu Giorno* non ha quest’opzione: non l’ho scritto.')})
 it('(g) Menu alla carta → riga in coda, nessun prezzo; prezzo 500 → ignorato con riga',async()=>{
  const r=await runConversation([P('')],'victoria',{anthropic:opus({...sheet('Alla carta',[{label:null,price:16.9}]),sections:[{name:'Dolci',dishes:[{name:'Tiramisù',price:5}]}]})})
  expect(r.replies[0]).toContain('Sul foglio c’è il prezzo 16,90 € accanto al titolo, ma il Menu *Alla carta* non ha un’opzione Completo: non l’ho scritto.')
  expect(M(r.menus[1],'Alla carta').formulas??[]).toEqual(M(r.menus[0],'Alla carta').formulas??[])
  const b=await runConversation([P('')],'victoria',{anthropic:opus(sheet('Menu Giorno',[{label:'Completo',price:500}]))})
  expect(F(b.menus[1],'Menu Giorno')).toEqual(F(b.menus[0],'Menu Giorno'));expect(b.replies[0]).toContain('«Completo 500 €»: mi sembra un prezzo strano')})
 it('(h) foto in sospeso (titolo non trovato) + «cena» → piatti e prezzi',async()=>{
  const r=await runConversation([P(''),'cena'],'victoria',{anthropic:opus(sheet('Menù di oggi',[{label:'Completo',price:19}]))})
  expect(F(r.menus[1],'Menu Cena')).toEqual(F(r.menus[0],'Menu Cena'))
  expect(F(r.menus[2],'Menu Cena').Completo).toBe(19);expect(dishes(r.menus[2],'Menu Cena')).toEqual(['Risotto']);expect(r.replies[1]).toContain('*Completo* del *Menu Cena*: da 16,90 € a *19 €*.')})
 it('(i) prezzo uguale → nessuna riga; foglio parziale e aggiunta scrivono anche il prezzo',async()=>{
  const r=await runConversation([P('')],'victoria',{anthropic:opus(sheet('Menu Giorno',[{label:'Completo',price:12}]))})
  expect(r.replies[0]).not.toContain('Completo');expect(F(r.menus[1],'Menu Giorno')).toEqual(F(r.menus[0],'Menu Giorno'))
  const p=await runConversation([P('menu giorno')],'victoria',{anthropic:opus(sheet(null,[{label:null,price:14}],[['Contorni',['Spinaci']]]))})
  expect(F(p.menus[1],'Menu Giorno').Completo).toBe(14);expect(p.replies[0]).toContain('Ho aggiornato solo')
  const a=await runConversation([P('aggiungi questi al menu giorno')],'victoria',{anthropic:opus(sheet('Menu Giorno',[{label:'Solo secondo',price:11}],[['Contorni',['Spinaci']]]))})
  expect(F(a.menus[1],'Menu Giorno')['Solo secondo']).toBe(11);expect(a.replies[0]).toContain('Ho aggiunto')})
})
