// 04/11 revisione indipendente del candidato v228: frasi di sempre che le regole nuove (v226/v227) avevano cambiato. Devono tornare come a c680ace4.
// Webhook vero, DB finto, lettore SOLO regole (niente Haiku): dove prima la frase passava a Haiku, qui deve restare «Non ho capito» o altro, mai una scrittura nuova.
import {afterAll,describe,expect,it,vi} from 'vitest'
vi.hoisted(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-04T11:00:00Z'))})
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
import {closeHarness} from '../eval/route-harness.js'
import {runConversation} from '../../apps/server/src/bot-v2/harness.js'
import {readRules,voiceFix} from '../../apps/server/src/bot-v2/reader.js'
afterAll(()=>closeHarness())
const M=(w:any,name:string)=>w.menus.find((m:any)=>m.name===name)
const all=(w:any)=>JSON.stringify(w.menus.map((m:any)=>[m.name,m.active!==false,m.sections.map((s:any)=>[s.name,s.items.map((i:any)=>i.name+':'+i.price)])]))
const formula=(w:any,menu:string,name:string)=>M(w,menu).formulas.find((f:any)=>f.name===name).price

describe('«mostra(mi) / fai vedere il menu X» resta una richiesta al bot (PDF), non una pubblicazione',()=>{
 it('con il Menu Cena nascosto: mostrami → PDF e resta nascosto; «pubblica il menu cena» / «mostra il menu cena ai clienti» lo pubblicano',async()=>{
  const r=await runConversation(['nascondi il menu cena','mostrami il menu cena','fai vedere il menu cena','mostra il menu cena','pubblica il menu cena','nascondi il menu cena','mostra il menu cena ai clienti'],'victoria')
  expect(M(r.menus[1],'Menu Cena').active).toBe(false)
  for(const i of [1,2,3]){expect(r.replies[i]).toContain('PDF');expect(r.replies[i]).not.toContain('Menu Cena pubblicato*');expect(M(r.menus[i+1],'Menu Cena').active).toBe(false)}
  expect(r.replies[4]).toContain('*Menu Cena pubblicato*');expect(M(r.menus[5],'Menu Cena').active).not.toBe(false)
  expect(M(r.menus[6],'Menu Cena').active).toBe(false);expect(r.replies[6]).toContain('*Menu Cena pubblicato*');expect(M(r.menus[7],'Menu Cena').active).not.toBe(false)})
})

describe('«imposta/prepara/apri/fammi … menu …» non creano Menu',()=>{
 it('«imposta il menu giorno a 15» è un cambio prezzo dell\'opzione, «imposta il menu pranzo a 15 euro» idem (alias), «mi serve un menu per stasera» è un PDF',async()=>{
  const r=await runConversation(['imposta il menu giorno a 15','no','imposta il menu pranzo a 15 euro','no','mi serve un menu per stasera'],'victoria')
  expect(r.replies[0]).toContain('Quale opzione del *Menu Giorno*?');expect(r.replies[2]).toContain('Quale opzione del *Menu Giorno*?')
  expect(r.replies[0]).not.toMatch(/c'è già|Creo/);expect(r.replies[4]).toContain('PDF');expect(all(r.menus[5])).toBe(all(r.menus[0]))})
 it('«apri/prepara/fammi un menu cena con …» e «nuovo menu cena» non sono né creazioni né «c\'è già» (restano alle regole di sempre / Haiku)',()=>{
  const S:any={menus:[{id:'m1',name:'Menu Giorno',pricing:'fisso',formulas:[{name:'Completo',price:16}]},{id:'m2',name:'Menu Cena',pricing:'fisso',formulas:[{name:'Completo',price:16.9}]}],sections:[{id:'s1',name:'Primi',menu:'Menu Cena'}],items:[],history:[],now:Date.now(),lexicon:null}
  for(const t of ['apri il menu cena','prepara il menu cena con tagliatelle','fammi un menu cena con carbonara','nuovo menu cena','imposta menu cena a 30'])expect(readRules(t,S,{kind:'idle'})?.kind,t).not.toBe('create_menu')
  expect(readRules('crea il menu cena',S,{kind:'idle'})?.kind).toBe('create_menu') // → «c'è già» dal motore
  expect(readRules('crea il menu pranzo con primi e secondi',S,{kind:'idle'})?.kind).toBe('create_menu')
  expect(readRules('fammi un nuovo menu di natale con primi e dolci a 40',S,{kind:'idle'})?.kind).toBe('create_menu')
  expect(readRules('mi serve un menu per stasera',S,{kind:'idle'})?.kind).not.toBe('create_menu')})
 it('«crea il menu pranzo» col Menu Giorno presente → «c\'è già» (alias), nessun duplicato',async()=>{
  const r=await runConversation(['crea il menu pranzo con primi e secondi'],'victoria')
  expect(r.replies[0]).toMatch(/c.è già/);expect(r.menus[1].menus.length).toBe(r.menus[0].menus.length)})
})

describe('«Con quali sottomenu creo…?» accetta solo portate',()=>{
 it('annulla / sì / mandami il menu cena / togli la gricia non diventano sottomenu; «come il menu giorno» copia la struttura; «antipasti, primi e dolci» risponde',async()=>{
  // 06/11 flusso a domande: «crea il menu di pasqua» nudo → prima «Come lo facciamo?»; le risposte a quella domanda seguono le stesse regole (annulla/PDF la fanno decadere)
  const r=await runConversation(['crea il menu di pasqua','annulla','crea il menu di pasqua','mandami il menu cena','crea il menu di pasqua','come il menu giorno','no','crea il menu di pasqua','alla carta','antipasti, primi e dolci','no'],'victoria')
  expect(r.replies[0]).toContain('Come lo facciamo');expect(r.replies[1]).not.toMatch(/Annulla\b.*sottomenu|Creo/);expect(r.states[1]!.kind).not.toBe('ask_create')
  expect(r.replies[3]).toContain('PDF');expect(r.states[3]!.kind).not.toBe('ask_create')
  expect(r.replies[5]).toMatch(/\*Creo il Menu di Pasqua\*\n\nSottomenu:\n• Primi\n• Secondi\n• Contorni/)
  expect(r.replies[8]).toContain('Con quali sottomenu');expect(r.replies[9]).toMatch(/\*Creo il Menu di Pasqua\*\n\nSottomenu:\n• Antipasti\n• Primi\n• Dolci/)
  expect(r.menus[11].menus.length).toBe(r.menus[0].menus.length)})
})

describe('«12 e 14» scritto non diventa 12,14',()=>{
 it('voiceFix numerico solo per i vocali; «affettato misto 12 e 14» scritto non scrive un prezzo',async()=>{
  expect(voiceFix('la carbonara 12 e 50',true)).toBe('la carbonara 12,50');expect(voiceFix('la carbonara 12 e 50',false)).toBe('la carbonara 12 e 50')
  const r=await runConversation(['affettato misto 12 e 14'],'victoria')
  expect(all(r.menus[1])).toBe(all(r.menus[0]));expect(r.replies[0]).not.toMatch(/12,14/)
  const v=await runConversation([{voice:'metti il menù giorno a 16 e 90'},'1'],'victoria');expect(v.replies[0]).toContain('Quale opzione del *Menu Giorno*?');expect(v.replies[1]).toMatch(/Completo.*16,90 €/)})
})

describe('coda del prompt Whisper senza comandi eseguibili',()=>{
 it('niente «annulla» né «svuota» come frasi',async()=>{const {whisperTail,whisperServiceWords}=await import('../../apps/server/src/lib/twilio-menu-ai.js')
  expect(whisperTail).not.toMatch(/annulla|svuota/i);expect(whisperServiceWords).toMatch(/ANNULLA/);expect(whisperTail).toMatch(/16,90/)})
})

describe('prova dal telefono di Manuel 04/11 12:30',()=>{
 it('«crea menu festa mettilo come menu del giorno» = Menu Festa come il Menu Giorno; alla proposta «no, si chiama menu festa» cambia il nome',async()=>{
  const r=await runConversation(['crea menu festa mettilo come menu del giorno','no, si chiama menu della festa','sì'],'victoria')
  expect(r.replies[0]).toMatch(/\*Creo il Menu Festa\*\n\nSottomenu:\n• Primi\n• Secondi\n• Contorni/);expect(r.replies[0]).not.toContain('Mettilo')
  expect(r.replies[1]).toMatch(/\*Creo il Menu della Festa\*/);expect(r.replies[1]).not.toContain('Non ho capito')
  expect(M(r.menus[3],'Menu della Festa')).toBeTruthy();expect(M(r.menus[3],'Menu Festa')).toBeFalsy()})
})
