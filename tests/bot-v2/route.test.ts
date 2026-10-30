// Motore v2 (docs/bot-v2/SPEC.md): integrazione nel webhook vero (aggancio botEngine='v2' → bot-v2/route.ts) con un lettore scriptato
// (intent costruiti a mano: il test non dipende dal lettore deterministico né da Haiku). Scrittura/annulla/PDF come v1, stato salvato
// per telefono in tako_whatsapp_proposals (30 minuti), niente «Ci sto lavorando…», errore del lettore → risposta fissa e menu intatto.
import {afterAll,afterEach,describe,expect,it,vi} from 'vitest'
vi.hoisted(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-10-30T09:00:00Z'))})
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
// motore vero, con un ritocco per test (`hook.step`) dove il contratto esteso non è ancora nel motore
const hook=vi.hoisted(()=>({step:null as null|((real:(...a:any[])=>any,...a:any[])=>any)}))
vi.mock('../../apps/server/src/bot-v2/engine.ts',async(orig)=>{const m:any=await orig();return{...m,step:(...a:any[])=>hook.step?hook.step(m.step,...a):m.step(...a)}})
import {closeHarness,S,phone} from '../eval/route-harness.js'
import {runConversation} from '../../apps/server/src/bot-v2/harness.js'
import {V2_FAILED,pdfFailedIn} from '../../apps/server/src/bot-v2/route.js'
import {copy} from '../../apps/server/src/lib/twilio-menu-copy.js'
import type {Intent,Reader,Snapshot,State} from '../../apps/server/src/bot-v2/types.js'

afterAll(()=>closeHarness())
afterEach(()=>{hook.step=null})

type Script=Record<string,(snap:Snapshot,state:State)=>Omit<Intent,'confidence'|'source'>|Promise<never>>
/** Lettore finto: frase → scheda costruita a mano (con gli id veri dello snapshot). Registra lo stato ricevuto a ogni messaggio. */
function scripted(script:Script){const seen:{text:string,state:State}[]=[]
 const reader:Reader={async read(text,snap,state){seen.push({text,state:structuredClone(state)});const f=script[text];if(!f)return{kind:'other',text,confidence:1,source:'rules'};return{...(await f(snap,state)),confidence:1,source:'rules'} as Intent}}
 return{reader,seen}}
const menuId=(snap:Snapshot,name:string)=>snap.menus.find(m=>m.name===name)!.id
const M=(w:any,name:string)=>w.menus.find((m:any)=>m.name===name)
const visible=(w:any,menu:string,sec:string)=>M(w,menu).sections.find((s:any)=>s.name===sec).items.filter((i:any)=>!i.hidden).map((i:any)=>i.name)
const all=(w:any)=>JSON.stringify(w.menus.map((m:any)=>[m.name,m.sections.map((s:any)=>[s.name,s.items.map((i:any)=>i.name+':'+i.price+(i.hidden?':h':''))])]))
const CENA0=['Primi','Secondi','Contorni']

const script:Script={
 'svuota i primi della cena':snap=>({kind:'clear',menu:{id:menuId(snap,'Menu Cena')},sections:['Primi']}),
 'i primi sono carbonara, lasagne':snap=>({kind:'list',menu:{id:menuId(snap,'Menu Cena')},lists:[{section:'Primi',names:['Carbonara','Lasagne']}],replace:true}),
 'mandami il menu cena':snap=>({kind:'pdf',menu:{id:menuId(snap,'Menu Cena')}}),
 'annulla':()=>({kind:'undo'}),
 'rompiti':()=>Promise.reject(new Error('lettore giù')),
}

describe('v2 route: svuota → elenco → PDF → annulla',()=>{
 it('scrive come v1, manda il PDF firmato, «annulla» rimette il menu',async()=>{const {reader}=scripted(script)
  const r=await runConversation(['svuota i primi della cena','i primi sono carbonara, lasagne','mandami il menu cena','annulla'],'victoria',{reader})
  const w0=r.menus[0]
  expect(visible(w0,'Menu Cena','Primi').length).toBeGreaterThan(0)
  expect(visible(r.menus[1],'Menu Cena','Primi')).toEqual([])
  expect(visible(r.menus[1],'Menu Cena','Secondi')).toEqual(visible(w0,'Menu Cena','Secondi'))
  expect(visible(r.menus[2],'Menu Cena','Primi')).toEqual(['Carbonara','Lasagne'])
  // PDF: testo e link firmato (allegato), nessuna scrittura
  expect(r.replies[2]).toMatch(/Ecco il PDF da stampare: \*Menu Cena\*/)
  expect(r.replies[2]).toMatch(/https:\/\/takoitalia\.com\/api\/public\/whatsapp-pdf\/[^\s?]+\?k=[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/)
  expect(all(r.menus[3])).toBe(all(r.menus[2]))
  // annulla: torna il menu di prima dell'ultima scrittura (Primi vuoti), le altre sezioni intatte
  expect(all(r.menus[4])).toBe(all(r.menus[1]))
  expect(M(r.menus[4],'Menu Cena').sections.map((s:any)=>s.name)).toEqual(CENA0)
  // stessa storia delle revisioni di v1: versioni bozza+pubblicazione per ogni scrittura, poi l'annullamento
  expect(S.versions.map(v=>v.label)).toEqual(['WhatsApp: aggiornamento automatico','WhatsApp: pubblicazione automatica','WhatsApp: aggiornamento automatico','WhatsApp: pubblicazione automatica','WhatsApp: annullamento','WhatsApp: annullamento pubblicato'])
  for(const x of r.replies)expect(x).not.toMatch(/Ci sto lavorando/)
  expect(r.replies.every(x=>x.trim().length>0)).toBe(true)})})

describe('v2 route: stato per telefono',()=>{
 it('lo stato di step() si salva e torna al messaggio dopo',async()=>{const {reader,seen}=scripted(script)
  const r=await runConversation(['svuota i primi della cena',{wait:5},'ciao'],'victoria',{reader})
  expect(seen[0]!.state).toEqual({kind:'idle'})
  expect(r.states[0]!.kind).not.toBe('idle')
  expect(seen[1]!.state).toEqual(r.states[0])
  const row=S.proposals.get(phone);expect(row?.command?.kind).toBe('v2');expect(typeof row?.command?.saved?.lastWriteAt).toBe('number')})
 it('dopo 30 minuti lo stato è scaduto',async()=>{const {reader,seen}=scripted(script)
  const r=await runConversation(['svuota i primi della cena',{wait:31},'ciao'],'victoria',{reader})
  expect(r.states[0]!.kind).not.toBe('idle')
  expect(seen[1]!.state).toEqual({kind:'idle'})})})

describe('v2 route: errori',()=>{
 it('lettore giù → risposta fissa, menu e stato intatti, nessun «Ci sto lavorando…»',async()=>{const {reader}=scripted(script)
  const r=await runConversation(['rompiti'],'victoria',{reader})
  expect(r.replies[0]).toBe(V2_FAILED)
  expect(all(r.menus[1])).toBe(all(r.menus[0]))
  expect(S.versions).toEqual([])
  expect(r.states[0]).toEqual({kind:'idle'})
  expect(r.replies[0]).not.toMatch(/Ci sto lavorando/)})})

describe('v2 route: vocali',()=>{
 it('la trascrizione passa da v2 come un messaggio scritto (scrittura e PDF), senza mostrarla in chat come il cervello v1',async()=>{const {reader,seen}=scripted(script)
  const r=await runConversation([{voice:'svuota i primi della cena'},{voice:'mandami il menu cena'}],'victoria',{reader})
  expect(seen.map(s=>s.text)).toEqual(['svuota i primi della cena','mandami il menu cena'])
  expect(visible(r.menus[1],'Menu Cena','Primi')).toEqual([])
  expect(visible(r.menus[1],'Menu Cena','Secondi')).toEqual(visible(r.menus[0],'Menu Cena','Secondi'))
  expect(r.replies[1]).toMatch(/Ecco il PDF da stampare: \*Menu Cena\*/)
  expect(all(r.menus[2])).toBe(all(r.menus[1]))
  for(const x of r.replies){expect(x).not.toMatch(/Ho capito: «/);expect(x).not.toMatch(/Ci sto lavorando/)}
  expect(r.states[0]!.kind).not.toBe('idle')
  expect(seen[1]!.state).toEqual(r.states[0])})})

describe('v2 route: finestra «annulla» al motore',()=>{
 it('snap.lastWriteAt = ora dell\'ultima scrittura (record undo: di v1)',async()=>{const at:(number|undefined)[]=[]
  const reader:Reader={async read(text,snap,state){at.push(snap.lastWriteAt);return script[text]?{...(await script[text]!(snap,state)),confidence:1,source:'rules'} as Intent:{kind:'other',text,confidence:1,source:'rules'}}}
  await runConversation(['ciao','svuota i primi della cena','ciao'],'victoria',{reader})
  expect(at[0]).toBeUndefined();expect(at[1]).toBeUndefined();expect(typeof at[2]).toBe('number')})})

describe('v2 route: contratto esteso (revisione)',()=>{
 it('Menu di contesto: res.ctxMenuId salvato, passato al motore per 10 minuti; cronologia coi ruoli giusti',async()=>{
  const seen:{text:string,ctx?:string,history:{role:string,text:string}[]}[]=[];let cena=''
  hook.step=(real,state,intent,snap)=>{const r=real(state,intent,snap);cena=snap.menus.find((m:any)=>m.name==='Menu Cena').id;return intent.kind==='clear'?{...r,ctxMenuId:cena}:r}
  const reader:Reader={async read(text,snap,state){seen.push({text,ctx:snap.ctxMenuId,history:snap.history.map(h=>({role:h.role,text:h.text}))});const f=script[text];return f?{...(await f(snap,state)),confidence:1,source:'rules'} as Intent:{kind:'other',text,confidence:1,source:'rules'}}}
  await runConversation(['svuota i primi della cena','ciao',{wait:11},'ciao'],'victoria',{reader})
  expect(seen[0]!.ctx).toBeUndefined()
  expect(seen[1]!.ctx).toBe(cena)
  expect(seen[1]!.history.map(h=>h.role)).toEqual(['owner','bot'])
  expect(seen[1]!.history[0]!.text).toBe('svuota i primi della cena')
  expect(seen[1]!.history[1]!.text).toMatch(/Primi/)
  expect(seen[2]!.ctx).toBeUndefined()})
 it('«annulla» con proposta aperta: prima le righe del ripristino, poi la proposta ripetuta',async()=>{const {reader}=scripted(script)
  hook.step=(real,state,intent,snap)=>intent.kind==='undo'?{actions:[],reply:'PROPOSTA RIPETUTA',state:{kind:'idle'},learn:[],undo:true}:real(state,intent,snap)
  const r=await runConversation(['svuota i primi della cena','annulla'],'victoria',{reader})
  expect(r.replies[1]).toMatch(/^\*Annullato\.\*[\s\S]*com’era prima[\s\S]*\n\nPROPOSTA RIPETUTA$/)
  expect(all(r.menus[2])).toBe(all(r.menus[0]))})
 it('«annulla» senza proposta: solo le righe del ripristino',async()=>{const {reader}=scripted(script)
  const r=await runConversation(['svuota i primi della cena','annulla'],'victoria',{reader})
  expect(r.replies[1]).toMatch(/^\*Annullato\.\*/);expect(r.replies[1]).not.toMatch(/\n\n\s*$/)})
 it('PDF non disponibile: si sostituisce solo la riga del PDF, la proposta in coda resta',async()=>{const {reader}=scripted(script)
  hook.step=(real,state,intent,snap)=>{const r=real(state,intent,snap);return intent.kind==='pdf'?{...r,reply:r.reply+'\n\nPROPOSTA RIPETUTA'}:r}
  const r=await runConversation(['mandami il menu cena'],'victoria',{reader,pdf:false})
  expect(r.replies[0]).toBe(copy.pdfFailed+'\n\nPROPOSTA RIPETUTA')
  expect(r.replies[0]).not.toMatch(/whatsapp-pdf/)
  expect(pdfFailedIn('Ecco il PDF da stampare: *Menu Cena*.')).toBe(copy.pdfFailed)
  expect(pdfFailedIn('ALTRO')).toBe(copy.pdfFailed+'\n\nALTRO')})})
