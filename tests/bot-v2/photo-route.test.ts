// 04/11 (decisione Manuel): foto del foglio col menu attraverso il webhook vero col motore v2. Opus finto (risposta JSON costruita a mano),
// DB finto, scritture vere del server: il Menu viene svuotato e riscritto subito, «annulla» lo rimette; foto di un piatto → flusso di sempre.
import {afterAll,describe,expect,it,vi} from 'vitest'
import {readFileSync} from 'node:fs'
vi.hoisted(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-04T09:00:00Z'))})
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
// la foto con didascalia-piatto segue il flusso di v1 (allegato al piatto): archivio immagini finto, niente file su disco
vi.mock('../../apps/server/src/lib/image-store.ts',()=>({passthroughImage:(b:Buffer)=>b,downscaleOversizedImage:async(b:Buffer)=>b,saveImageBuffer:async()=>({url:'/uploads/26050ecd-2e55-4057-a4c5-bff2b449cd47/finto.jpg'})}))
import {closeHarness,S,phone} from '../eval/route-harness.js'
import {runConversation} from '../../apps/server/src/bot-v2/harness.js'
import {captionIsDish} from '../../apps/server/src/bot-v2/route.js'
import {PHOTO_MENU_FAILED} from '../../apps/server/src/bot-v2/replies.js'
import {copy} from '../../apps/server/src/lib/twilio-menu-copy.js'

afterAll(()=>closeHarness())
const JPG=new Uint8Array(readFileSync(new URL('../fixtures/foto-foglio-320.jpg',import.meta.url)))
const M=(w:any,name:string)=>w.menus.find((m:any)=>m.name===name)
const sec=(w:any,menu:string,s:string)=>M(w,menu).sections.find((x:any)=>x.name===s).items.map((i:any)=>i.name+':'+i.price)
const all=(w:any)=>JSON.stringify(w.menus.map((m:any)=>[m.name,m.sections.map((s:any)=>[s.name,s.items.map((i:any)=>i.name+':'+i.price)])]))
const others=(w:any,except:string)=>JSON.stringify(w.menus.filter((m:any)=>m.name!==except).map((m:any)=>[m.name,m.sections.map((s:any)=>[s.name,s.items.map((i:any)=>i.name+':'+i.price)])]))

/** API Anthropic finta: Opus risponde col JSON dato (o con un errore HTTP); ogni altra chiamata (Haiku del lettore) è vietata nel test. */
function opus(answer:unknown|{status:number}){const calls:any[]=[]
 const handler=async(_u:string,init:any)=>{const b=JSON.parse(init.body)
  if(b.model!=='claude-opus-5-5')return new Response(JSON.stringify({error:{message:'test: solo Opus'}}),{status:503,headers:{'content-type':'application/json'}})
  calls.push(b);if(answer&&typeof answer==='object'&&'status' in (answer as any))return new Response(JSON.stringify({error:{message:'overloaded'}}),{status:(answer as any).status,headers:{'content-type':'application/json'}})
  return new Response(JSON.stringify({type:'message',stop_reason:'end_turn',usage:{input_tokens:1500,output_tokens:300},content:[{type:'text',text:JSON.stringify(answer)}]}),{status:200,headers:{'content-type':'application/json'}})}
 return{handler,calls}}
const GIORNO={is_menu:true,title:'Menu Giorno',doubts:[],sections:[
 {name:'Primi',dishes:[{name:'Pasta al sugo',price:11},{name:'Linguine allo scoglio',price:14},{name:'Spaghetti con cozze',price:null}]},
 {name:'Secondi',dishes:[{name:'Scaloppine',price:null},{name:'Tagliata di manzo',price:null}]},
 {name:'Contorni',dishes:[{name:'Insalata',price:null},{name:'Funghi misti',price:null},{name:'Peperoni',price:null}]}]}
const CARTA={is_menu:true,title:'Alla carta',doubts:['tagliere: prezzo 12,3 (12,30?)'],sections:[
 {name:'Antipasti',dishes:[{name:'Tagliere di salumi e formaggi',price:12.3},{name:'Bruschette miste',price:6.5}]},
 {name:'Secondi',dishes:[{name:'Gamberoni gratinati',price:18},{name:'Frittata di zucchine',price:null}]}]}

describe('foto del foglio col menu (v2)',()=>{
 it('menu a prezzo fisso: svuotato e riscritto subito, prezzi del foglio ignorati, altri Menu intatti, «annulla» rimette tutto',async()=>{
  const o=opus(GIORNO)
  const r=await runConversation([{photo:{caption:'',bytes:JPG}},'annulla'],'victoria',{anthropic:o.handler})
  expect(o.calls).toHaveLength(1);const c=o.calls[0]
  expect(c.messages[0].content[0].type).toBe('image');expect(c.messages[0].content[0].source.media_type).toBe('image/jpeg');expect(c.messages[0].content[1].text).toContain('«Menu Giorno», «Menu Cena», «Alla carta»')
  expect(c.output_config.format.type).toBe('json_schema')
  const w1=r.menus[1]
  expect(sec(w1,'Menu Giorno','Primi')).toEqual(['Pasta al sugo:0','Linguine allo scoglio:0','Spaghetti con cozze:0'])
  expect(sec(w1,'Menu Giorno','Secondi')).toEqual(['Scaloppine:0','Tagliata di manzo:0'])
  expect(sec(w1,'Menu Giorno','Contorni')).toEqual(['Insalata:0','Funghi misti:0','Peperoni:0'])
  expect(M(w1,'Menu Giorno').pricing).toBe('fisso');expect(M(w1,'Menu Giorno').formulas.map((f:any)=>f.price)).toEqual(M(r.menus[0],'Menu Giorno').formulas.map((f:any)=>f.price))
  expect(others(w1,'Menu Giorno')).toBe(others(r.menus[0],'Menu Giorno'))
  expect(r.replies[0]).toContain('*Menu Giorno aggiornato dalla foto*');expect(r.replies[0]).toContain('*Primi*\n• Pasta al sugo\n• Linguine allo scoglio\n• Spaghetti con cozze')
  expect(r.replies[0]).not.toContain('€');expect(r.replies[0]).not.toContain('Senza prezzo');expect(r.replies[0]).not.toContain('Non ero sicuro');expect(r.replies[0]).toContain('scrivi *annulla*')
  // copia di sicurezza del «menu intero» + versione salvata (per «ripristina il menu di prima» e lo Storico)
  expect(S.versions.some(v=>v.label.startsWith('WhatsApp: copia prima del menu intero #'))).toBe(true)
  // «annulla» (pila v1/v2) rimette il Menu Giorno com'era
  expect(all(r.menus[2])).toBe(all(r.menus[0]));expect(r.replies[1]).toContain('Annullato')})

 it('seconda foto senza una sezione: il sottomenu vuoto creato dalla prima sparisce; i sottomenu delle opzioni di prezzo restano anche vuoti',async()=>{
  const CENA_SHEET={is_menu:true,title:'Menu Giorno',doubts:[],sections:[{name:'Antipasti',dishes:[{name:'Tagliere',price:null}]},{name:'Primi',dishes:[{name:'Orecchiette',price:null}]},{name:'Secondi',dishes:[{name:'Lonza',price:null}]},{name:'Contorni',dishes:[{name:'Patate',price:null}]}]}
  const o1=opus(CENA_SHEET),r1=await runConversation([{photo:{caption:'menu pranzo',bytes:JPG}}],'victoria',{anthropic:o1.handler})
  expect(M(r1.menus[1],'Menu Giorno').sections.map((s:any)=>[s.name,s.items.length])).toEqual([['Antipasti',1],['Primi',1],['Secondi',1],['Contorni',1]])
  // stessa partenza (menu[1]) → foto con solo Primi/Secondi: Antipasti (vuoto, non del Completo) sparisce; Contorni (nel Completo) resta vuoto
  const o2=opus({...GIORNO,sections:GIORNO.sections.filter(s=>s.name!=='Contorni')}),r2=await runConversation([{photo:{caption:'menu pranzo',bytes:JPG}}],r1.menus[1],{anthropic:o2.handler})
  expect(M(r2.menus[1],'Menu Giorno').sections.map((s:any)=>[s.name,s.items.length])).toEqual([['Primi',3],['Secondi',2],['Contorni',0]])
  expect(r2.replies[0]).not.toContain('Antipasti')})
 it('menu alla carta: prezzi scritti, piatto senza prezzo non messo (ma detto), dubbi in coda; poi «tagliere a 12,50» corregge come sempre',async()=>{
  const o=opus(CARTA)
  const r=await runConversation([{photo:{caption:'',bytes:JPG}}],'victoria',{anthropic:o.handler})
  const w1=r.menus[1]
  expect(M(w1,'Alla carta').sections.map((s:any)=>[s.name,s.items.length]).filter((x:any)=>x[1]>0)).toEqual([['Antipasti',2],['Secondi',1]])
  expect(sec(w1,'Alla carta','Antipasti')).toEqual(['Tagliere di salumi e formaggi:12.3','Bruschette miste:6.5']);expect(sec(w1,'Alla carta','Secondi')).toEqual(['Gamberoni gratinati:18'])
  expect(r.replies[0]).toContain('• Tagliere di salumi e formaggi 12,30 €');expect(r.replies[0]).toContain('• Bruschette miste 6,50 €')
  expect(r.replies[0]).toContain('*Non ero sicuro di:*\n• tagliere: prezzo 12,3 (12,30?)')
  expect(r.replies[0]).toContain('*Senza prezzo, non messi:*\n• Frittata di zucchine\n\nScrivimi «Frittata di zucchine a 9»')
  expect(others(w1,'Alla carta')).toBe(others(r.menus[0],'Alla carta'))})

 it('didascalia col nome di un piatto: nessuna lettura Opus, flusso «foto del piatto» di sempre, menu intatto',async()=>{
  const o=opus(GIORNO)
  const r=await runConversation([{photo:{caption:'Spaghetti alla carbonara',bytes:JPG}}],'victoria',{anthropic:o.handler})
  expect(o.calls).toHaveLength(0);expect(all(r.menus[1])).toBe(all(r.menus[0]));expect(r.replies[0]).not.toContain('aggiornato dalla foto')
  expect(captionIsDish('spaghetti alla carbonara',[{name:'Spaghetti alla carbonara'}])).toBe(true)
  expect(captionIsDish('cambio menu giorno',[{name:'Menu giorno'}])).toBe(false);expect(captionIsDish('',[{name:'x'}])).toBe(false)})

 it('foto di un piatto senza didascalia: Opus dice «non è un menu» → la domanda di sempre «per quale piatto è?»',async()=>{
  const o=opus({is_menu:false,title:null,sections:[],doubts:[]})
  const r=await runConversation([{photo:{caption:'',bytes:JPG}}],'victoria',{anthropic:o.handler})
  expect(o.calls).toHaveLength(1);expect(r.replies[0]).toContain(copy.photoAsk);expect(all(r.menus[1])).toBe(all(r.menus[0]))
  expect(S.proposals.get(phone)?.command?.kind).toBe('photo')})

 it('titolo sconosciuto senza didascalia → chiede il Menu, niente scritto; con la didascalia «cambio menu cena» va nel Menu Cena',async()=>{
  const o=opus({...GIORNO,title:'Menu Pasqua'})
  const r=await runConversation([{photo:{caption:'',bytes:JPG}},{photo:{caption:'cambio menu cena',bytes:JPG}}],'victoria',{anthropic:o.handler})
  expect(r.replies[0]).toContain('Il titolo è «Menu Pasqua»');expect(r.replies[0]).toContain('lo creo nuovo.');expect(r.replies[0]).toContain('*Creo il Menu Pasqua*');expect(r.replies[0]).toContain('rispondi «giorno», «cena» o «alla carta».');expect(all(r.menus[1])).toBe(all(r.menus[0]))
  expect(sec(r.menus[2],'Menu Cena','Primi')).toEqual(['Pasta al sugo:0','Linguine allo scoglio:0','Spaghetti con cozze:0']);expect(r.replies[1]).toContain('*Menu Cena aggiornato dalla foto*')})

 it('Opus giù (529): senza didascalia la foto segue il flusso «foto del piatto» di sempre; con «cambio menu giorno» dice che non ha letto il foglio; menu intatto',async()=>{
  const o=opus({status:529})
  const r=await runConversation([{photo:{caption:'',bytes:JPG}},{photo:{caption:'cambio menu giorno',bytes:JPG}}],'victoria',{anthropic:o.handler})
  expect(r.replies[0]).toContain(copy.photoAsk);expect(r.replies[0]).not.toContain(PHOTO_MENU_FAILED)
  expect(r.replies[1]).toContain(PHOTO_MENU_FAILED);expect(all(r.menus[2])).toBe(all(r.menus[0]))})

 it('senza chiave Anthropic la foto segue il flusso di sempre (nessuna chiamata)',async()=>{
  const r=await runConversation([{photo:{caption:'',bytes:JPG}}],'victoria')
  expect(r.replies[0]).toContain(copy.photoAsk)})
})
