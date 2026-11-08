// Revisione indipendente v251 (08/11 sera): ogni riproduzione del revisore diventa un test. Panuzza's (v3) e Victoria (v2 e v3).
import {afterAll,describe,expect,it,vi} from 'vitest'
vi.hoisted(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-08T18:00:00Z'))})
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
import {readFileSync} from 'node:fs'
import {closeHarness} from '../eval/route-harness.js'
import {runConversation as run3} from '../../apps/server/src/bot-v3/harness.js'
import {runConversation as run2} from '../../apps/server/src/bot-v2/harness.js'
import {FakePlanReader} from '../../apps/server/src/bot-v3/haiku.js'
import {applyStructAction} from '../../apps/server/src/lib/twilio-menu-structure.js'
afterAll(()=>closeHarness())
const panuzza=()=>JSON.parse(readFileSync(new URL('../fixtures/panuzza-pubblicato-0811.json',import.meta.url),'utf8'))
const byName=(w:any)=>{const o:Record<string,any>={};for(const m of w.menus)for(const s of m.sections)for(const i of s.items)o[i.name]={id:i.id,price:i.price,available:i.available!==false,sec:s.name,menu:m.name};return o}
const secs=(w:any)=>JSON.stringify(w.menus.map((m:any)=>[m.name,m.sections.map((s:any)=>s.name)]))+JSON.stringify(w.design?.groupLabels??null)
const V=(m:string)=>({voice:m})
const same=(a:any,b:any)=>JSON.stringify(a)===JSON.stringify(b)
const PLAN='porchetta a 9 e salamella artigianale a 10'
/** il piano di quel messaggio come lo legge il modello (le regole non lo dividono) */
const PL:Record<string,any[]>={[PLAN]:[{kind:'price',name:'Porchetta di Ariccia IGP',price:9,menu:null},{kind:'price',name:'Salamella artigianale',price:10,menu:null}]}
const rd=(more:Record<string,any[]>={})=>new FakePlanReader({...PL,...more})

describe('B1 · consenso: i rinvii e «vai + altro» non eseguono il piano',()=>{
 for(const t of ['fallo dopo','procedi dopo','falla più tardi','vai avanti dopo pranzo','fallo domani','aspetta, procedi dopo'])
  for(const voice of [true,false])it((voice?'a voce':'scritto')+' «'+t+'» col piano aperto: niente scritture, il piano resta',async()=>{
   const r=await run3([voice?V(PLAN):PLAN,voice?V(t):t],panuzza(),{reader:rd()});expect(r.states[0]?.kind).toBe('ask_plan')
   expect(same(r.menus[2],r.menus[0])).toBe(true);expect(r.states[1]?.kind).toBe('ask_plan')})
 it('anche se il modello legge il rinvio come «sì»',async()=>{
  const reader=rd({'fallo dopo':[{kind:'yes'}],'procedi più tardi':[{kind:'yes'}]})
  const r=await run3([V(PLAN),V('fallo dopo'),V('procedi più tardi')],panuzza(),{reader});expect(same(r.menus[3],r.menus[0])).toBe(true)})
 it('il modello non capisce («other») un consenso con altro: niente scritture',async()=>{
  const r=await run3([V(PLAN),V('procedi ma prima chiama il fornitore')],panuzza(),{reader:rd()});expect(same(r.menus[2],r.menus[0])).toBe(true)})
 it('«vai col doppio a 13» col piano aperto = come prima: «Intendi *Smash burger doppio* a 13 €?», niente scritture',async()=>{
  const reader=rd({'vai col doppio a 13':[{kind:'price',name:'doppio',price:13,menu:null,confidence:0.9}]})
  const r=await run3([V(PLAN),V('vai col doppio a 13')],panuzza(),{reader})
  expect(r.replies[1]).toContain('Intendi *Smash burger doppio*');expect(r.replies[1]).toContain('13 €');expect(same(r.menus[2],r.menus[0])).toBe(true)})
 it('puro consenso («procedi», «vai», «esegui») esegue il piano mostrato',async()=>{
  for(const t of ['procedi','vai','esegui']){const r=await run3([V(PLAN),V(t)],panuzza(),{reader:rd()});const w=byName(r.menus[2]);expect(w['Porchetta di Ariccia IGP'].price,t).toBe(9);expect(w['Salamella artigianale'].price).toBe(10)}})
 it('zero passi dal modello col piano aperto: nessun crash, niente scritture',async()=>{
  const base=rd(),reader={readPlan:async(t:string,a:any,b:any)=>t===PLAN?base.readPlan(t,a,b):[]} as any
  const r=await run3([V(PLAN),V('mah vediamo un attimo')],panuzza(),{reader});expect(r.states[0]?.kind).toBe('ask_plan');expect(r.replies[1]).toBeTruthy();expect(same(r.menus[2],r.menus[0])).toBe(true)})
})

describe('B2 · «chiamalo/chiamarla» = anche telefonare',()=>{
 it('nomi «nuovi» di tempo o vaghi: nessuna rinomina (v3 e v2)',async()=>{
  for(const [run,menu,msgs] of [[run3,'victoria',['la caprese devi chiamarla domani mattina',V('il merluzzo chiamalo domani')]],[run2,'victoria',['la caprese devi chiamarla domani mattina','il merluzzo chiamalo domani']],[run3,'panuzza',[V('Lo smash burger doppio chiamalo pure come vuoi'),'la porchetta chiamala dopo pranzo']]] as const){
   const r=await (run as any)(msgs,menu==='panuzza'?panuzza():'victoria');for(let k=1;k<r.menus.length;k++)expect(same(r.menus[k],r.menus[0]),JSON.stringify(msgs[k-1])).toBe(true)}})
 it('«il doppio chiamalo Double»: prima sì/no, al «sì» rinomina; «no» lascia stare',async()=>{
  const r=await run3([V('il doppio chiamalo Double'),'sì'],panuzza());expect(r.replies[0]).toContain('Rinomino *Smash burger doppio*');expect(same(r.menus[1],r.menus[0])).toBe(true);expect(byName(r.menus[2])['Double']).toBeDefined()
  const n=await run3(['lo smash burger doppio chiamalo Double','no'],panuzza());expect(n.replies[0]).toContain('Rinomino *Smash burger doppio*');expect(same(n.menus[2],n.menus[0])).toBe(true)})
})

describe('B3 · «si chiamerà» non è un comando; rinomina di struttura senza «rinomina» = sì/no',()=>{
 it('futuro «si chiamerà»: niente scritture',async()=>{
  const r=await run3(['Smash burger si chiamerà presto in un altro modo',V('il triplo si chiamerà Monster'),'Patatine fritte si chiamerà Patatine'],panuzza());for(const k of [1,2,3])expect(same(r.menus[k],r.menus[0])).toBe(true)})
 it('«il sottomenu nuggets si deve chiamare Nuggets di pollo» (v3) e «il menu cena si deve chiamare Cena di pesce» (v2): conferma, poi scrive',async()=>{
  const r=await run3(['il sottomenu nuggets si deve chiamare Nuggets di pollo','sì'],panuzza());expect(r.replies[0]).toContain('*Serve una conferma*');expect(secs(r.menus[1])).toBe(secs(r.menus[0]));expect(secs(r.menus[2])).toContain('Nuggets di pollo')
  const v=await run2(['il menu cena si deve chiamare Cena di pesce','sì'],'victoria');expect(v.replies[0]).toContain('*Serve una conferma*');expect(secs(v.menus[1])).toBe(secs(v.menus[0]));expect(secs(v.menus[2])).toContain('Cena di pesce')})
 it('con «rinomina» / «cambia il nome» scrive subito anche sul v2 (M7)',async()=>{
  const v=await run2(['rinomina il menu cena in Cena di pesce'],'victoria');expect(secs(v.menus[1])).toContain('Cena di pesce')})
})

describe('A4 · un ingrediente non è il piatto intero',()=>{
 it('«togli la cipolla e la porchetta a 9», «la cipolla è finita e …» (piano): lo Smash Burger Singolo resta',async()=>{
  for(const t of ['togli la cipolla e la porchetta a 9','la cipolla è finita e la porchetta a 9']){
   const r=await run3([V(t),'sì'],panuzza());const w=byName(r.menus[2]),k=Object.keys(w).find(n=>n.startsWith('Smash Burger Singolo'))!
   expect(k,t).toBeDefined();expect(w[k].available).toBe(true);expect(w['Porchetta di Ariccia IGP'].price).toBe(9);expect(r.replies[0]).toMatch(/cipolla/)}})
 it('«togli la vodka …»: il piano dice «il piatto intero»; «togli la rucola …»: «Tolgo uno fra …», mai «Tolgo *Rucola*»',async()=>{
  const a=await run3([V('togli la vodka e la caprese a 12')],'victoria');expect(a.replies[0]).toContain('Tolgo il piatto intero *Sorbetto alla vodka*');expect(same(a.menus[1],a.menus[0])).toBe(true)
  const b=await run3([V('togli la rucola e la caprese a 12')],'victoria');expect(b.replies[0]).toMatch(/Tolgo uno fra \*/);expect(b.replies[0]).not.toContain('Tolgo *Rucola*')})
 it('scritto «togli la cipolla»: nessun piatto per una parola fra parentesi',async()=>{
  const r=await run3(['togli la cipolla','sì'],panuzza());expect(same(r.menus[2],r.menus[0])).toBe(true)})
})

describe('A5/A6 · v2 Victoria: spostamenti come prima',()=>{
 for(const [eng,run] of [['v2',run2],['v3',run3]] as const)for(const t of ['no mettili nei secondi','spostali nei secondi'])
  it(eng+': «nel menu giorno nei primi metti carbonara, amatriciana» → «'+t+'» = sposto i piatti appena scritti (conferma)',async()=>{
   const r=await (run as any)(['nel menu giorno nei primi metti carbonara, amatriciana',t,'sì'],'victoria')
   expect(r.replies[1]).toContain('Sposto *Carbonara* e *Amatriciana* dai *Primi* ai *Secondi*');const w=byName(r.menus[3]);expect(w['Carbonara'].sec).toBe('Secondi');expect(w['Amatriciana'].sec).toBe('Secondi')})
 for(const [eng,run] of [['v2',run2],['v3',run3]] as const)
  it(eng+': col Menu detto e il piatto non in quel Menu non è uno spostamento («carbonara mettila nei primi del menu giorno», «Patate al forno vanno nei contorni del menu giorno»)',async()=>{
   const r=await (run as any)(['la carbonara mettila nei primi del menu giorno','Patate al forno vanno nei contorni del menu giorno'],'victoria')
   for(const k of [0,1])expect(r.replies[k]).not.toMatch(/Spostato|Sposto/);for(const k of [1,2])expect(same(r.menus[k],r.menus[0])).toBe(true)})
})

describe('M9 · traduzioni alla rinomina',()=>{
 const w=()=>({menus:[{id:'m',name:'Menu',translations:{},sections:[{id:'s',name:'Primi',translations:{en:{name:'First courses'}},items:[{id:'i',name:'Caprese',description:'pomodoro e mozzarella',translations:{en:{name:'Caprese',description:'tomato and mozzarella',sourceFingerprint:'v1:x',approved:true},fr:{name:'Caprese',description:'tomate',approved:false}}}]}]}],design:{}})
 it('svuota solo il nome tradotto: descrizione, impronta e «approvata» restano',()=>{
  const d:any=w();applyStructAction(d,{kind:'rename',id:'i',name:'Caprese di bufala'});const t=d.menus[0].sections[0].items[0].translations
  expect(t.en).toEqual({name:'',description:'tomato and mozzarella',sourceFingerprint:'v1:x',approved:true});expect(t.fr).toEqual({name:'',description:'tomate',approved:false})})
 it('un cambio di sole maiuscole/spazi non svuota niente',()=>{
  const d:any=w();applyStructAction(d,{kind:'rename',id:'i',name:'CAPRESE '});expect(d.menus[0].sections[0].items[0].translations.en.name).toBe('Caprese')
  applyStructAction(d,{kind:'rename_section',sectionId:'s',name:'primi'});expect(d.menus[0].sections[0].translations.en.name).toBe('First courses')})
})

describe('M10 e bassi',()=>{
 it('omonimi alla rinomina: «Quale *Insalata mista* rinomino?»',async()=>{
  const r=await run2(['rinomina insalata mista in insalata di stagione'],'victoria');expect(r.replies[0]).toMatch(/^Quale \*Insalata mista\* rinomino\?/)})
 it('«Quali piatti sposto?» con un esempio dal menu del locale',async()=>{
  const r=await run3(['spostali nei panini'],panuzza());expect(r.replies[0]).toMatch(/^Quali piatti sposto\?/);expect(r.replies[0]).not.toContain('tagliata')})
 it('«alza il volume di 2», «abbassa di un euro», «aumenta la margherita di un euro»: mai «Non trovo questo Menu» / «Sottomenu non trovato»',async()=>{
  const r=await run2(['alza il volume di 2','abbassa di un euro','aumenta la margherita di un euro'],'victoria')
  for(const x of r.replies)expect(x).not.toMatch(/Non trovo questo Menu|Sottomenu non trovato/);expect(r.replies[2]).toContain('prezzo nuovo');for(const k of [1,2,3])expect(same(r.menus[k],r.menus[0])).toBe(true)})
 it('«annulla» di uno spostamento: «di nuovo negli *Smash burger*»',async()=>{
  const r=await run3(['sposta il doppio nei panini','sì','annulla'],panuzza());expect(r.replies[2]).toContain('di nuovo negli *Smash burger*')})
})

// ---- ri-revisione v251 (ultimo giro) ----
import {fillTranslationsFromCache,menuTextKey} from '../../apps/server/src/lib/menu-text-translations.js'
describe('R1 · spostare i piatti appena scritti = stesso piatto (azione move), «annulla» in una riga',()=>{
 it('Panuzza: vegetariano creato, segnato finito, «mettilo negli smash burger» → sì: stesso id, ancora finito; «annulla» → di nuovo nei Panini',async()=>{
  const r=await run3(['nei panini aggiungi panino vegetariano a 9','vegetariano è finito','mettilo negli smash burger','sì','annulla'],panuzza())
  const k=Object.keys(byName(r.menus[1])).find(n=>/vegetariano/i.test(n))!,id=byName(r.menus[1])[k].id
  expect(byName(r.menus[2])[k].available).toBe(false);expect(same(r.menus[3],r.menus[2])).toBe(true)
  expect(byName(r.menus[4])[k]).toMatchObject({id,sec:'Smash burger',available:false,price:9})
  expect(byName(r.menus[5])[k]).toMatchObject({id,sec:'Panini',available:false});expect(r.replies[4]).toContain('di nuovo nei *Panini*');expect(r.replies[4]).not.toMatch(/tolto \(era stato aggiunto\)|di nuovo in carta/)})
 for(const [eng,run] of [['v2',run2],['v3',run3]] as const)it(eng+' Victoria: «la carbonara è finita» poi «no mettili nei secondi» → sì: la carbonara resta finita, stessi piatti',async()=>{
  const r=await (run as any)(['nel menu giorno nei primi metti carbonara, amatriciana','la carbonara è finita','no mettili nei secondi','sì'],'victoria')
  const b=byName(r.menus[2]),a=byName(r.menus[4]);expect(a['Carbonara']).toMatchObject({id:b['Carbonara'].id,sec:'Secondi',available:false});expect(a['Amatriciana'].id).toBe(b['Amatriciana'].id)})
 it('«mettilo nei secondi» (singolare) con due piatti appena scritti: chiede quale, non sposta niente',async()=>{
  const r=await run2(['nel menu giorno nei primi metti carbonara, amatriciana','mettilo nei secondi','sì'],'victoria')
  expect(r.replies[1]).toMatch(/^Quale piatto sposto/);for(const k of [2,3])expect(same(r.menus[k],r.menus[1])).toBe(true)})
})
describe('R2 · un rinvio non esegue mai il piano, anche se il modello dice «sì»',()=>{
 for(const t of ['domani','più tardi lo fai','fallo alle 18','procedi quando chiudo','fai tutto quando arrivo','vai tra mezz\'ora','ok, a fine servizio','sì quando ho finito'])
  it('«'+t+'»',async()=>{
   const r=await run3([V(PLAN),V(t)],panuzza(),{reader:rd({[t]:[{kind:'yes'}]})})
   expect(same(r.menus[2],r.menus[0])).toBe(true);expect(r.states[1]?.kind).toBe('ask_plan');expect(r.replies[1]).toContain('lo tengo da parte')})
 it('solo un rinvio letto dalle regole o non letto («non ora», «aspetta che finisco il servizio»): il piano resta da parte',async()=>{
  for(const t of ['non ora','aspetta che finisco il servizio']){const r=await run3([V(PLAN),V(t)],panuzza(),{reader:rd()});expect(r.states[1]?.kind,t).toBe('ask_plan');expect(r.replies[1]).toContain('lo tengo da parte');expect(same(r.menus[2],r.menus[0])).toBe(true)}})
 it('dopo il rinvio, «sì» esegue',async()=>{const r=await run3([V(PLAN),V('fallo dopo'),'sì'],panuzza(),{reader:rd()});expect(byName(r.menus[3])['Porchetta di Ariccia IGP'].price).toBe(9)})
})
describe('R3 · M9: il nome di una traduzione approvata si riempie dalla cache, il resto non si tocca',()=>{
 it('fillTranslationsFromCache',()=>{
  const e={name:'Caprese di bufala',description:'pomodoro e mozzarella',translations:{en:{name:'',description:'tomato and mozzarella (hand written)',approved:true,sourceFingerprint:'v1:x'}} as any}
  const n=fillTranslationsFromCache([e],['en'],new Map([[menuTextKey('Caprese di bufala')+':en','Buffalo caprese'],[menuTextKey('pomodoro e mozzarella')+':en','tomato and mozzarella']]))
  expect(n).toBe(1);expect(e.translations.en).toEqual({name:'Buffalo caprese',description:'tomato and mozzarella (hand written)',approved:true,sourceFingerprint:'v1:x'})})
})
describe('R4 · bassi',()=>{
 it('«la porchetta chiamala al fornitore» non è una rinomina',async()=>{
  const r=await run3(['la porchetta chiamala al fornitore','sì'],panuzza());expect(r.replies[0]).not.toContain('Rinomino');for(const k of [1,2])expect(same(r.menus[k],r.menus[0])).toBe(true)})
 it('v2: «annulla» coi valori («*Caprese* di nuovo 10 €»)',async()=>{
  const r=await run2(['caprese a 12','annulla'],'victoria');expect(r.replies[1]).toContain('*Caprese* di nuovo 10 €')})
})
