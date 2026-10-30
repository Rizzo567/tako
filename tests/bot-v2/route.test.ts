// Motore v2 (docs/bot-v2/SPEC.md): integrazione nel webhook vero (aggancio botEngine='v2' → bot-v2/route.ts) con un lettore scriptato
// (intent costruiti a mano: il test non dipende dal lettore deterministico né da Haiku). Scrittura/annulla/PDF come v1, stato salvato
// per telefono in tako_whatsapp_proposals (30 minuti), niente «Ci sto lavorando…», errore del lettore → risposta fissa e menu intatto.
import {afterAll,afterEach,describe,expect,it,vi} from 'vitest'
vi.hoisted(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-10-30T09:00:00Z'))})
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
// motore vero, con un ritocco per test (`hook.step`) dove il contratto esteso non è ancora nel motore
const hook=vi.hoisted(()=>({step:null as null|((real:(...a:any[])=>any,...a:any[])=>any),busy:false,queued:0}))
// fila dei messaggi per numero: `hook.busy` simula un vocale ancora in lavorazione; `hook.queued` conta i messaggi messi in fila
vi.mock('../../apps/server/src/lib/whatsapp-turn-queue.ts',async(orig)=>{const m:any=await orig();return{...m,turnsBusy:async(...a:any[])=>hook.busy||m.turnsBusy(...a),enqueueTurn:async(...a:any[])=>{hook.queued++;return m.enqueueTurn(...a)}}})
vi.mock('../../apps/server/src/bot-v2/engine.ts',async(orig)=>{const m:any=await orig();return{...m,step:(...a:any[])=>hook.step?hook.step(m.step,...a):m.step(...a)}})
import {closeHarness,S,phone,dbMock} from '../eval/route-harness.js'
import {runConversation} from '../../apps/server/src/bot-v2/harness.js'
import {V2_FAILED,pdfFailedIn,budgetedFetch,wantsLexicon,v2Limits} from '../../apps/server/src/bot-v2/route.js'
import {HaikuReader} from '../../apps/server/src/bot-v2/haiku.js'
import {copy} from '../../apps/server/src/lib/twilio-menu-copy.js'
import type {Intent,Reader,Snapshot,State} from '../../apps/server/src/bot-v2/types.js'

afterAll(()=>closeHarness())
afterEach(()=>{hook.step=null;hook.busy=false;hook.queued=0;v2Limits.budgetMs=8_000;v2Limits.firstMs=6_000;v2Limits.retryAfterMs=2_000})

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

/** lettore che registra lo snapshot ricevuto e risponde con lo script */
function recorder(){const snaps:Snapshot[]=[];const reader:Reader={async read(text,snap,state){snaps.push(structuredClone(snap));const f=script[text];return f?{...(await f(snap,state)),confidence:1,source:'rules'} as Intent:{kind:'other',text,confidence:1,source:'rules'}}};return{reader,snaps}}

describe('v2 route: seconda revisione (SPEC §7.28)',()=>{
 it('6) Haiku: niente secondo tentativo dopo ~3 s; tentativi falliti contati (429 → limited)',async()=>{let t=0;const calls:any[]=[],meter:any[]=[]
  const slow429=async(u:string,i:RequestInit)=>{calls.push(u);t+=4000;return new Response('{}',{status:429})}
  const fetch=budgetedFetch(slow429,(e:any)=>{meter.push(e)},{now:()=>t})
  const r=new HaikuReader({key:'k',fetch,sleep:async()=>{},meter:(e:any)=>{meter.push(e)}})
  const snap:any={menus:[],sections:[],items:[],history:[],now:0,lexicon:null}
  const out=await r.read('boh',snap,{kind:'idle'})
  expect(out.kind).toBe('other');expect(out.confidence).toBe(0)
  expect(calls.length).toBe(1)
  expect(meter).toEqual([expect.objectContaining({limited:true,prompt:0,completion:0})])
  // primo tentativo rapido (500) → il secondo parte, e anche lui si conta
  t=0;calls.length=0;meter.length=0
  const fast500=async(u:string)=>{calls.push(u);t+=200;return new Response('{}',{status:500})}
  await new HaikuReader({key:'k',fetch:budgetedFetch(fast500,(e:any)=>{meter.push(e)},{now:()=>t}),sleep:async()=>{}}).read('boh',snap,{kind:'idle'})
  expect(calls.length).toBe(2);expect(meter.map(m=>m.limited)).toEqual([false,false])
  // limiti dal vivo (QA v211): 8 s in tutto, primo tentativo 6 s, secondo solo se il primo è sotto i 2 s
  expect(v2Limits).toEqual({budgetMs:8_000,firstMs:6_000,retryAfterMs:2_000})
  const sigs:number[]=[];t=0;const timed=async(_u:string,i:RequestInit)=>{sigs.push(t);t+=2500;void i;return new Response('{}',{status:503})}
  const spy=vi.spyOn(AbortSignal,'timeout');calls.length=0
  await new HaikuReader({key:'k',fetch:budgetedFetch(timed,undefined,{now:()=>t}),sleep:async()=>{}}).read('boh',snap,{kind:'idle'})
  expect(spy.mock.calls.map(c=>c[0])).toEqual([6000]) // primo tentativo tagliato a 6 s dal route; il secondo si ferma prima di partire
  expect(sigs.length).toBe(1) // 2,5 s > 2 s: nessun secondo tentativo
  spy.mockRestore()
  // primo rapido (1 s): il secondo tentativo ha solo il resto degli 8 s
  t=0;const spy2=vi.spyOn(AbortSignal,'timeout');const quick=async()=>{t+=1000;return new Response('{}',{status:503})}
  await new HaikuReader({key:'k',fetch:budgetedFetch(quick,undefined,{now:()=>t}),sleep:async()=>{}}).read('boh',snap,{kind:'idle'})
  expect(spy2.mock.calls.map(c=>c[0])).toEqual([6000,7000]);spy2.mockRestore()})
 it('6) tetto complessivo del lettore: scaduto → «other» (nessuna azione), non l’errore fisso',async()=>{v2Limits.budgetMs=30
  const reader:Reader={read:()=>new Promise(()=>{})}
  const r=await runConversation(['svuota i primi della cena'],'victoria',{reader})
  expect(r.replies[0]).not.toBe(V2_FAILED);expect(r.replies[0]!.length).toBeGreaterThan(0)
  expect(all(r.menus[1])).toBe(all(r.menus[0]))})
 it('7) con turni in coda per il numero anche il testo v2 va in fila (e passa comunque da v2)',async()=>{const {reader,seen}=scripted(script);hook.busy=true
  const r=await runConversation(['svuota i primi della cena'],'victoria',{reader})
  expect(hook.queued).toBe(1)
  expect(seen.map(x=>x.text)).toEqual(['svuota i primi della cena'])
  expect(visible(r.menus[1],'Menu Cena','Primi')).toEqual([])
  expect(r.replies[0]).toMatch(/Menu Cena/)})
 it('12) lessico solo con una «e» fra due parole di cibo o una risposta a un dubbio, letto nella transazione',async()=>{
  expect(wantsLexicon('i contorni sono fagiolini e patate',{kind:'idle'})).toBe(true)
  expect(wantsLexicon('svuota il menu cena e mandami il pdf',{kind:'idle'})).toBe(false)
  expect(wantsLexicon('togli la carbonara e metti la gricia',{kind:'idle'})).toBe(false)
  expect(wantsLexicon('sono separati',{kind:'idle'})).toBe(true)
  expect(wantsLexicon('2',{kind:'propose',menuId:'m',lists:[],clearIds:[],doubts:[{secId:'s',one:'a e b',parts:['a','b']}]})).toBe(true)
  const {reader,snaps}=recorder()
  await runConversation(['i contorni sono fagiolini e patate','mandami il menu cena'],'victoria',{reader})
  expect(snaps[0]!.lexicon?.names).toContain('Zucchine trifolate')
  expect(snaps[1]!.lexicon).toBeNull()})
 it('8) res.recent salvato con `at` e passato al motore per 10 minuti',async()=>{const {reader,snaps}=recorder()
  const removed=[{name:'Tagliolini cozze e pomodori',secId:'s',menuId:'m',price:0}]
  hook.step=(real,state,intent,snap)=>{const r=real(state,intent,snap);return intent.kind==='clear'?{...r,recent:{removed,created:[]}}:r}
  await runConversation(['svuota i primi della cena','ciao',{wait:11},'ciao'],'victoria',{reader})
  expect(snaps[0]!.recent).toBeUndefined()
  expect(snaps[1]!.recent).toEqual({removed,created:[],at:expect.any(Number)})
  expect(snaps[2]!.recent).toBeUndefined()})
 it('10) proposta scaduta (31 min) → Snapshot.expiredProposal=true una volta; lo stato è idle',async()=>{const {snaps,reader}=recorder()
  const prop:State={kind:'propose',menuId:'m',lists:[{secId:'s',names:['Carbonara']}],clearIds:[],doubts:[]}
  hook.step=(real,state,intent,snap)=>{const r=real(state,intent,snap);return intent.kind==='clear'?{...r,state:prop}:r}
  await runConversation(['svuota i primi della cena',{wait:31},'ciao','ciao'],'victoria',{reader})
  expect(snaps[1]!.expiredProposal).toBe(true)
  expect(snaps[2]!.expiredProposal).toBeUndefined()
  // senza scadenza: niente avviso
  const b=recorder();hook.step=(real,state,intent,snap)=>{const r=real(state,intent,snap);return intent.kind==='clear'?{...r,state:prop}:r}
  await runConversation(['svuota i primi della cena',{wait:5},'ciao'],'victoria',{reader:b.reader})
  expect(b.snaps[1]!.expiredProposal).toBeUndefined()})})

/** Pool del DB come nell'edge (packages/db client.ts `max:1`): finché la transazione del webhook è aperta, il `db` GLOBALE aspetta. */
function poolOfOne(o:{failUsage?:boolean}={}){const d:any=dbMock.db,origTx=d.transaction,origEx=d.execute;let open=0;const waiters:(()=>void)[]=[]
 const sqlOf=(q:any)=>{let t='';const p:any[]=[];for(const c of q?.queryChunks??[])if(Array.isArray(c?.value))t+=c.value.join('');else{t+='$';p.push(c)}return{t,p}}
 /** righe scritte sulla transazione del turno (`tx`) e sul `db` globale */const inTx:{t:string,p:any[]}[]=[],global:{t:string,p:any[]}[]=[]
 d.transaction=async(fn:any)=>{open++;try{return await origTx((tx:any)=>fn({execute:(q:any)=>{const x=sqlOf(q);if(o.failUsage&&x.t.startsWith('INSERT INTO tako_whatsapp_ai_usage'))return Promise.reject(new Error('permission denied for table tako_whatsapp_ai_usage'));inTx.push(x);return tx.execute(q)}}))}finally{open--;if(!open)waiters.splice(0).forEach(w=>w())}}
 d.execute=async(q:any)=>{if(open)await new Promise<void>(r=>waiters.push(r));global.push(sqlOf(q));return origEx(q)}
 const rows=(list:typeof inTx,table:string)=>list.filter(x=>x.t.startsWith('INSERT INTO '+table))
 const diag=()=>rows(inTx,'tako_whatsapp_errors').filter(x=>x.p[0]==='v2_diag').map(x=>JSON.parse(String(x.p[3])))
 return{diag,usage:()=>rows(inTx,'tako_whatsapp_ai_usage'),errors:()=>rows(inTx,'tako_whatsapp_errors').filter(x=>x.p[0]!=='v2_diag'),globalWrites:()=>[...rows(global,'tako_whatsapp_ai_usage'),...rows(global,'tako_whatsapp_errors')],restore(){d.transaction=origTx;d.execute=origEx}}}
const haikuOk=(intent:Record<string,unknown>)=>new Response(JSON.stringify({content:[{type:'text',text:JSON.stringify(intent)}],usage:{input_tokens:100,output_tokens:20},stop_reason:'end_turn'}),{status:200,headers:{'content-type':'application/json'}})
const OTHER={kind:'other',menu:null,menus:[],sections:[],all_sections:false,keep:[],lists:[],replace:false,out:[],in:[],names:[],n:null,phrase:null,how:'none',name:null,price:null,available:null,confidence:0.9}
const settle=()=>new Promise(r=>setTimeout(r,30))

describe('v2 route: tempi del lettore di produzione (dal vivo v213: sempre ~10 s, nessuna riga d’uso)',()=>{
 it('(a) frase letta dalle regole: nessuna chiamata Haiku, risposta subito',async()=>{const pool=poolOfOne(),calls:string[]=[]
  try{const t0=performance.now();const r=await runConversation(['Contorni'],'victoria',{anthropic:async u=>{calls.push(u);return haikuOk(OTHER)}});const ms=performance.now()-t0
   expect(calls).toEqual([]);expect(ms).toBeLessThan(200);expect(r.replies[0]!.length).toBeGreaterThan(0)}finally{pool.restore()}})
 it('(b) frase per Haiku, risposta in 300 ms: un fetch, ~300 ms, uso registrato (dopo la transazione, mai atteso dentro)',async()=>{const pool=poolOfOne(),calls:string[]=[]
  try{const t0=performance.now();const r=await runConversation(['aumenta tutti i primi di 1 euro'],'victoria',{anthropic:async u=>{calls.push(u);await new Promise(z=>setTimeout(z,300));return haikuOk(OTHER)}});const ms=performance.now()-t0
   expect(calls.length).toBe(1);expect(ms).toBeGreaterThan(280);expect(ms).toBeLessThan(1500);expect(r.replies[0]!.length).toBeGreaterThan(0)
   // riga dei consumi già a fine turno, sulla transazione del turno (mai sul db globale): modello, 1 richiesta, token veri
   expect(pool.usage().length).toBe(1);expect(pool.usage()[0]!.p.slice(1,5)).toEqual(['claude-haiku-5-5',1,100,20])
   expect(pool.diag()).toEqual([expect.objectContaining({source:'haiku',kind:'other',hasKey:true,attempts:1,usage:1,errors:0,flushErrors:[],stage:'done'})])
   await settle();expect(pool.globalWrites()).toEqual([])}finally{pool.restore()}})
 it('(c) Haiku che non risponde: tagliato dal budget, «other» senza azioni, tentativo contato',async()=>{const pool=poolOfOne(),calls:string[]=[]
  v2Limits.budgetMs=400;v2Limits.firstMs=300
  try{const t0=performance.now();const r=await runConversation(['aumenta tutti i primi di 1 euro'],'victoria',{anthropic:(u,i)=>{calls.push(u);return new Promise((_,rej)=>i.signal?.addEventListener('abort',()=>rej(i.signal.reason)))}});const ms=performance.now()-t0
   expect(calls.length).toBe(1);expect(ms).toBeGreaterThan(280);expect(ms).toBeLessThan(1500)
   expect(r.replies[0]).not.toBe(V2_FAILED);expect(all(r.menus[1])).toBe(all(r.menus[0]))
   // tentativo fallito contato (1 richiesta, 0 token) e guasto registrato, entrambi sulla transazione del turno
   expect(pool.usage().length).toBe(1);expect(pool.usage()[0]!.p.slice(1,6)).toEqual(['claude-haiku-5-5',1,0,0,0])
   expect(pool.errors().map(e=>e.p[0])).toEqual(['job_failed']);expect(String(pool.errors()[0]!.p[3])).toMatch(/haiku v2: timeout/)
   expect(pool.diag()).toEqual([expect.objectContaining({source:'haiku',kind:'other',hasKey:true,attempts:1,usage:1,errors:1,stage:'done'})])
   await settle();expect(pool.globalWrites()).toEqual([])}finally{pool.restore()}})
 it('(d) 429: conta come limitato (rate_limited), riga a fine turno',async()=>{const pool=poolOfOne()
  try{await runConversation(['aumenta tutti i primi di 1 euro'],'victoria',{anthropic:async()=>{await new Promise(z=>setTimeout(z,2100));return new Response('{}',{status:429})}})
   expect(pool.usage().length).toBe(1);expect(pool.usage()[0]!.p.slice(1,6)).toEqual(['claude-haiku-5-5',0,0,0,1])
   expect(pool.globalWrites()).toEqual([])}finally{pool.restore()}})})

describe('v2 route: diagnostica temporanea v2_diag (v215)',()=>{
 it('una riga per turno anche dalle regole; mai la chiave',async()=>{const pool=poolOfOne()
  try{await runConversation(['Contorni'],'victoria',{anthropic:async()=>haikuOk(OTHER)})
   const d=pool.diag();expect(d).toEqual([expect.objectContaining({source:'rules',kind:'other',hasKey:true,attempts:0,usage:0,stage:'done'})])
   expect(JSON.stringify(pool.diag())).not.toContain('eval-anthropic-key')}finally{pool.restore()}})
 it('senza chiave: hasKey false, nessun tentativo, il fallimento si conta',async()=>{const pool=poolOfOne()
  try{await runConversation(['aumenta tutti i primi di 1 euro'],'victoria',{reader:undefined,anthropic:undefined})
   // (lettore di default dei test = FakeReader: niente Haiku; qui serve solo che la riga ci sia e dica hasKey:false)
   expect(pool.diag()[0]).toEqual(expect.objectContaining({hasKey:false,attempts:0,stage:'done'}))}finally{pool.restore()}})
 it('insert dei consumi che fallisce: l’errore finisce nella diag, il turno risponde',async()=>{const pool=poolOfOne({failUsage:true})
  try{const r=await runConversation(['aumenta tutti i primi di 1 euro'],'victoria',{anthropic:async()=>haikuOk(OTHER)})
   expect(r.replies[0]!.length).toBeGreaterThan(0)
   expect(pool.diag()[0]!.flushErrors).toEqual([expect.stringMatching(/^usage: permission denied for table tako_whatsapp_ai_usage/)])}finally{pool.restore()}})})
