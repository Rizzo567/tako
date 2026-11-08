// revisore 10-A (07/11): copertura verde (comportamenti provati e giusti) sulle stesse funzioni dei difetti.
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


describe('copertura verde',()=>{
 it('ordine: terzo posto, poi annulla fuori finestra non tocca; piano aperto: lo dice e sposta',async()=>{
  const r=await runConversation(['sposta il menu drinks al terzo posto'],'victoria');expect(order(r.menus[1])[2]).toBe('Drinks');expect(r.replies[0]).toContain('posto 3 su 4')
  const r2=await runConversation([{voice:'togli la caprese e mandami il menu cena'},'sposta il menu cena in cima'],'victoria');expect(r2.replies[1]).toContain('Lascio stare');expect(order(r2.menus[2])[0]).toBe('Menu Cena')})
 it('ordine: menu inesistente → «Non ho capito», nessuna scrittura',async()=>{
  const r=await runConversation(['sposta il menu di natale in prima posizione'],'victoria');expect(order(r.menus[1])).toEqual(order(r.menus[0]));expect(r.menus[1].design?.manualOrder).not.toBe(true)})
 it('rinomina: forme diverse, Menu fisso, PortoFranco, nel piano a voce, poi prezzo sul nome nuovo',async()=>{
  for(const m of ['cambia il nome alla caprese in caprese di bufala','cambia il nome del piatto caprese in caprese di bufala',{voice:'rinomina la caprese in caprese di bufala'}]){const r=await runConversation([m as any,'caprese di bufala a 12'],'victoria')
   expect(items(r.menus[1])['Alla carta › Antipasti di terra › Caprese']).toBeUndefined();expect(items(r.menus[2])['Alla carta › Antipasti di terra › Caprese di bufala'].price).toBe(12)}
  const f=await runConversation(['rinomina il merluzzo in umido in merluzzo al forno'],'victoria');expect(items(f.menus[1])['Menu Giorno › Secondi › Merluzzo al forno'].price).toBe(0)
  const pf=await runConversation(['rinomina gli arrosticini in arrosticini di pecora'],PF());expect(Object.keys(items(pf.menus[1])).some(k=>k.endsWith('Arrosticini di pecora'))).toBe(true)
  const pl=await runConversation([{voice:'togli la bruschetta e rinomina la caprese in caprese di bufala'},'sì'],'victoria');expect(pl.replies[0]).toContain('2. ');const w=items(pl.menus[2]);expect(w['Alla carta › Antipasti di terra › Bruschetta']).toBeUndefined();expect(w['Alla carta › Antipasti di terra › Caprese di bufala'].price).toBe(10)
  const ch=await runConversation(['la bruschetta adesso si chiama bruschetta al pomodoro, e la caprese a 12'],'victoria');expect(items(ch.menus[1])['Alla carta › Antipasti di terra › Bruschetta al pomodoro'].price).toBe(6)})
 it('rinomina: niente falsi positivi su «cambia X con Y», «rinomina il menu…», «come si chiama… in inglese», «si chiama così perché…»',async()=>{
  // 08/11 (decisione Manuel): «rinomina il menu giorno in menu pranzo» ora rinomina il Menu (prima: dashboard): è uscito da questa lista ed è controllato a parte
  const r=await runConversation(['cambia la caprese con la bruschetta','come si chiama la caprese in inglese?','la caprese si chiama così perché viene da capri','la romana si chiama romana perché è di roma'],'victoria')
  for(let i=1;i<=4;i++)expect(same(r.menus[i],r.menus[0])).toBe(true)
  const m=await runConversation(['rinomina il menu giorno in menu pranzo'],'victoria');expect((m.menus[1] as any).menus.map((x:any)=>x.name)).toContain('Menu pranzo')})
 it('«suota/svota» a voce e scritto = svuota; «petto/coscia» scritti come detti',async()=>{
  const a=await runConversation([{voice:'suota i contorni del menu cena'}],'victoria');expect(Object.keys(items(a.menus[1])).filter(k=>k.startsWith('Menu Cena › Contorni'))).toEqual([])
  const b=await runConversation([{voice:'svota il menu giorno'}],'victoria');expect(Object.keys(items(b.menus[1])).filter(k=>k.startsWith('Menu Giorno'))).toEqual([])
  const c=await runConversation(['nei secondi del menu cena metti petto di pollo e coscia di pollo'],'victoria');expect(items(c.menus[1])['Menu Cena › Secondi › Petto di pollo']).toBeTruthy();expect(c.replies[0]).not.toMatch(/ho letto/i)})
 it('«nascondi X» = togli (anche due piatti), annulla rimette; «corretto a 3» resta il piatto Corretto; «rosticini» → si chiede ARROSTICINI',async()=>{
  const r=await runConversation(['nascondi la caprese','annulla','nascondimi la bruschetta e la caprese'],'victoria')
  expect(items(r.menus[1])['Alla carta › Antipasti di terra › Caprese']).toBeUndefined();expect(items(r.menus[2])['Alla carta › Antipasti di terra › Caprese']).toBeTruthy()
  expect(items(r.menus[3])['Alla carta › Antipasti di terra › Bruschetta']).toBeUndefined()
  const c=await runConversation(['corretto a 3'],'victoria');expect(items(c.menus[1])['Drinks › Caffetteria › Corretto'].price).toBe(3)
  const pf=await runConversation(['rosticini finiti'],PF());expect(pf.replies[0]).toContain('Intendi *ARROSTICINI*');expect(same(pf.menus[1],pf.menus[0])).toBe(true)})
 it('foto: «no»/«annulla» lasciano stare; «natale»/«nuovo» poi «sì» creano coi piatti; «sì» a voce crea; «crea il menu delle feste» rinomina il nuovo',async()=>{
  for(const m of ['no','annulla']){const r=await runConversation([P(),m],'victoria',{anthropic:NATALE()});expect(same(r.menus[2],r.menus[0])).toBe(true);expect(r.replies[1]).toContain('Lascio stare')}
  for(const m of ['natale','nuovo']){const r=await runConversation([P(),m,'sì'],'victoria',{anthropic:NATALE()});expect(items(r.menus[3])['Menu di Natale › Secondi › Cappone'].price).toBe(20)}
  const v=await runConversation([P(),{voice:'sì'}],'victoria',{anthropic:NATALE()});expect(items(v.menus[2])['Menu di Natale › Primi › Lasagne'].price).toBe(12)
  const f=await runConversation([P(),'crea il menu delle feste','sì'],'victoria',{anthropic:NATALE()});expect(items(f.menus[3])['Menu delle Feste › Primi › Lasagne'].price).toBe(12)})
 it('foto: piano aperto → resta «nuovo», il «sì» fa il piano; un altro comando fa decadere la foto; «1» → prezzo unico → crea',async()=>{
  const r=await runConversation([{voice:'togli la caprese e mandami il menu cena'},P(),'sì'],'victoria',{anthropic:NATALE()});expect(r.replies[1]).toContain('Rispondi *nuovo*');expect(items(r.menus[3])['Alla carta › Antipasti di terra › Caprese']).toBeUndefined();expect(r.menus[3].menus.some((m:any)=>m.name==='Menu di Natale')).toBe(false)
  const o=await runConversation([P(),'la caprese a 12','sì'],'victoria',{anthropic:NATALE()});expect(o.menus[3].menus.some((m:any)=>m.name==='Menu di Natale')).toBe(false)
  const u=await runConversation([P(),'1','45','sì'],'victoria',{anthropic:NATALE_NP()});const m=u.menus[4].menus.find((x:any)=>x.name==='Menu di Natale');expect(m.formulas[0].price).toBe(45)})
 it('«Non ho capito» parlante: cita il testo, nomina il piatto/Menu del messaggio, a voce mostra la trascrizione; col bot occupato resta la domanda',async()=>{
  const r=await runConversation(['fai l insalata mista più grande',{voice:'colora il menu cena di rosso'}],'victoria')
  expect(r.replies[0]).toContain('Con *Insalata mista* posso');expect(r.replies[1]).toContain('Ho sentito');expect(r.replies[1]).toContain('Con il *Menu Cena* posso')
  const b=await runConversation(['svuota i primi','colora il menu cena di rosso'],'victoria');expect(b.replies[1]).not.toContain('posso:');expect(b.replies[1]).toContain('Nel *Menu Giorno* o nel *Menu Cena*?')})
})
