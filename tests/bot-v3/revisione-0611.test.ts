// 06/11 pomeriggio — revisioni 6/7/8/9 (PortoFranco, Haiku vero, ciclo di vita, codice): casi corretti nel lotto v3 (route, segmentatore, piano, coda, foto).
// Webhook vero, DB finto, lettore a piano finto (FakePlanReader), Opus finto per le foto.
import {afterAll,describe,expect,it,vi} from 'vitest'
import {readFileSync} from 'node:fs'
vi.hoisted(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-06T16:00:00Z'))})
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
vi.mock('../../apps/server/src/lib/image-store.ts',()=>({passthroughImage:(b:Buffer)=>b,downscaleOversizedImage:async(b:Buffer)=>b,saveImageBuffer:async()=>({url:'/uploads/26050ecd-2e55-4057-a4c5-bff2b449cd47/finto.jpg'})}))
import {closeHarness} from '../eval/route-harness.js'
import {runConversation} from '../../apps/server/src/bot-v3/harness.js'
import {FakePlanReader} from '../../apps/server/src/bot-v3/haiku.js'
import {VOICE_YES_ASK,NOTHING_PENDING} from '../../apps/server/src/bot-v2/replies.js'
import {PLAN_LEFT} from '../../apps/server/src/bot-v3/replies.js'
afterAll(()=>closeHarness())
const PF=()=>JSON.parse(readFileSync(new URL('../fixtures/portofranco-1106.json',import.meta.url),'utf8'))
const JPG=new Uint8Array(readFileSync(new URL('../fixtures/foto-foglio-320.jpg',import.meta.url)))
const P=(caption='')=>({photo:{caption,bytes:JPG}})
const opus=(sheet:unknown)=>async(_u:string,init:any)=>{const b=JSON.parse(init.body)
 if(b.model!=='claude-opus-5-5')return new Response(JSON.stringify({error:{message:'test: solo Opus'}}),{status:503,headers:{'content-type':'application/json'}})
 return new Response(JSON.stringify({type:'message',stop_reason:'end_turn',usage:{input_tokens:1,output_tokens:1},content:[{type:'text',text:JSON.stringify(sheet)}]}),{status:200,headers:{'content-type':'application/json'}})}
const sheet=(title:string|null,secs:[string,[string,number|null][]][])=>({is_menu:true,title,doubts:[],menu_prices:[],sections:secs.map(([name,d])=>({name,dishes:d.map(([n,price])=>({name:n,price}))}))})
const items=(w:any)=>{const o:Record<string,any>={};for(const m of w.menus)for(const s of m.sections)for(const i of s.items)o[m.name+' › '+s.name+' › '+i.name]={price:i.price,available:i.available!==false,hidden:!!i.hidden};return o}
const menuIds=(w:any)=>w.menus.map((m:any)=>m.name)
const V=(m:string)=>({voice:m})

describe('revisione 9 — segmentatore e route v3',()=>{
 it('B1: un’emoji non sposta i tagli: «ok 👌 la bruschetta a 15 e mandami il menu cena» → 15 € e PDF',async()=>{
  const r=await runConversation(['ok 👌 la bruschetta a 15 e mandami il menu cena','perfetto 🙏🙏 togli la caprese e mandami il menu cena'],'victoria')
  expect(items(r.menus[1])['Alla carta › Antipasti di terra › Bruschetta'].price).toBe(15);expect(r.replies[0]).toContain('PDF')
  expect(items(r.menus[2])['Alla carta › Antipasti di terra › Caprese']).toBeUndefined();expect(r.replies[1]).not.toContain('non l’ho capita')})
 it('B3/A1: a voce il «sì» letto dal modello non scrive una proposta; i prezzi in lettere valgono',async()=>{
  const reader=new FakePlanReader({'eh vabbè dai fallo pure':[{kind:'yes'}]})
  const r=await runConversation(['svuota i contorni del menu cena. nei contorni del menu cena metti patate al forno e insalata mista',V('eh vabbè dai fallo pure'),V('la caprese a dodici euro')],'victoria',{reader})
  expect(r.replies[0]).toContain('Va bene?');expect(r.replies[1]).toContain(VOICE_YES_ASK);expect(JSON.stringify(items(r.menus[2])['Menu Cena › Contorni › Zucchine trifolate'])).toBe(JSON.stringify(items(r.menus[0])['Menu Cena › Contorni › Zucchine trifolate']))
  expect(items(r.menus[3])['Alla carta › Antipasti di terra › Caprese'].price).toBe(12)})
 it('A2: «no, 14» / «anzi 14» subito dopo un prezzo correggono (lastPrice sul v3)',async()=>{
  const r=await runConversation(['la caprese a 12','no, 14','il completo del menu giorno a 13','sì','anzi 14'],'victoria')
  expect(items(r.menus[2])['Alla carta › Antipasti di terra › Caprese'].price).toBe(14)
  const f=(w:any)=>w.menus.find((m:any)=>m.name==='Menu Giorno').formulas.find((x:any)=>x.name==='Completo').price
  expect(f(r.menus[4])).toBe(13);expect(f(r.menus[5])).toBe(14)})
 it('rev8 A3: lo stesso prezzo mandato due volte non svuota la pila «annulla»',async()=>{
  const r=await runConversation(['la caprese a 12','la caprese a 12','annulla'],'victoria')
  expect(items(r.menus[3])['Alla carta › Antipasti di terra › Caprese'].price).toBe(10);expect(r.replies[2]).toContain('Annullato')})
 it('A3/rev8 A4: una foto col piano aperto: se scrive lo dice, se chiede il piano resta e il «sì» lo esegue',async()=>{
  const r=await runConversation([V('togli la caprese e mandami il menu cena'),P(),'giorno'],'victoria',{anthropic:opus(sheet('Menu Giorno',[['Primi',[['Lasagne',null]]]]))})
  expect(r.replies[0]).toContain('1. ');expect(r.replies[1]).toContain(PLAN_LEFT);expect(r.replies[1]).toContain('*Menu Giorno aggiornato dalla foto*')
  const r2=await runConversation([V('togli la caprese e mandami il menu cena'),P(),'sì'],'victoria',{anthropic:opus(sheet(null,[['Primi',[['Lasagne',null]]]]))})
  expect(r2.replies[1]).toContain('Per quale Menu è?');expect(r2.replies[2]).not.toContain(NOTHING_PENDING);expect(items(r2.menus[3])['Alla carta › Antipasti di terra › Caprese']).toBeUndefined();expect(r2.replies[2]).toContain('PDF')})
 it('A4: il Menu descritto nel piano è quello eseguito',async()=>{
  const reader=new FakePlanReader({'merluzzo finito e nei dolci metti il tiramisù a 5':[{kind:'availability',name:'merluzzo in umido',available:false},{kind:'list',menu:null,lists:[{section:'Dolci',names:['tiramisù a 5']}]}]})
  const r=await runConversation([V('merluzzo finito e nei dolci metti il tiramisù a 5'),'sì'],'victoria',{reader})
  expect(r.replies[0]).toMatch(/2\. Nei \*Dolci\* del Menu \*Alla carta\*/);expect(items(r.menus[2])['Alla carta › Dolci › Tiramisù'].price).toBe(5)})
 it('A5: piano aperto + «va bene, togli anche la bruschetta» = sì + resto (a voce: piano esteso)',async()=>{
  const r=await runConversation([V('togli la caprese e mandami il menu cena'),V('va bene, togli anche la bruschetta'),'sì'],'victoria')
  expect(r.replies[1]).toContain('3. ');expect(r.replies[1]).not.toContain(PLAN_LEFT)
  const w=items(r.menus[3]);expect(w['Alla carta › Antipasti di terra › Caprese']).toBeUndefined();expect(w['Alla carta › Antipasti di terra › Bruschetta']).toBeUndefined();expect(r.replies[2]).toContain('PDF')})
 it('B2 (foto): «Cena di Natale» non riscrive il Menu Cena: offre il Menu nuovo',async()=>{
  const r=await runConversation([P()],'victoria',{anthropic:opus(sheet('Cena di Natale',[['Primi',[['Lasagne',15]]],['Secondi',[['Cappone',20]]]]))})
  expect(r.replies[0]).toContain('Il titolo è «Menu Cena di Natale»');expect(r.replies[0]).toContain('Rispondi *nuovo*');expect(JSON.stringify(items(r.menus[1]))).toBe(JSON.stringify(items(r.menus[0])))})
})

describe('revisione 7 — piano',()=>{
 it('B1: due prezzi di opzione dello stesso Menu → due conferme, una dopo l’altra',async()=>{
  const reader=new FakePlanReader({'il completo della cena a 17 e il solo primo a 12,50':[{kind:'formula_price',menu:{alias:'cena'},formula:'completo',price:17},{kind:'formula_price',menu:{alias:'cena'},formula:'solo primo',price:12.5}]})
  const r=await runConversation(['il completo della cena a 17 e il solo primo a 12,50','sì','sì','sì'],'victoria',{reader})
  const f=(w:any,n:string)=>w.menus.find((m:any)=>m.name==='Menu Cena').formulas.find((x:any)=>x.name===n).price
  expect(f(r.menus[4],'Completo')).toBe(17);expect(f(r.menus[4],'Solo primo')).toBe(12.5)})
 it('B2: «tutti i menu» nel piano resta tutti i Menu (e la frase è «di tutti i Menu»)',async()=>{
  const reader=new FakePlanReader({'togli il merluzzo dal menu giorno e mandami tutti i menu':[{kind:'remove',names:['merluzzo in umido'],menu:{alias:'giorno'}},{kind:'pdf',menu:'all'}]})
  const r=await runConversation([V('togli il merluzzo dal menu giorno e mandami tutti i menu'),'sì'],'victoria',{reader})
  expect(r.replies[0]).toContain('PDF di tutti i Menu');expect(r.replies[1]).toMatch(/Menu Giorno.*Menu Cena|tutti/s)})
 it('A2: un elenco con due piatti nuovi col prezzo non lascia la nota «non l’ho capita»',async()=>{
  const reader=new FakePlanReader({'mettimi tra i dolci il tiramisù a 5 e la panna cotta a 4,50':[{kind:'list',menu:null,lists:[{section:'Dolci',names:['tiramisù a 5','panna cotta a 4,50']}]}]})
  const r=await runConversation(['mettimi tra i dolci il tiramisù a 5 e la panna cotta a 4,50','sì'],'victoria',{reader})
  expect(r.replies[0]).not.toContain('non l’ho capita');expect(items(r.menus[2])['Alla carta › Dolci › Panna cotta'].price).toBe(4.5)})
 it('A7: un «sì» inventato dal modello a bot libero non è un passo',async()=>{
  const reader=new FakePlanReader({'ok perfetto, poi togli la caprese':[{kind:'yes',confidence:0.7},{kind:'remove',names:['caprese'],menu:null}]})
  const r=await runConversation(['ok perfetto, poi togli la caprese'],'victoria',{reader})
  expect(r.replies[0]).not.toContain('Confermo');expect(items(r.menus[1])['Alla carta › Antipasti di terra › Caprese']).toBeUndefined()})
 it('A8: «Non trovo il piatto» delle regole a bot libero → decide il modello',async()=>{
  const reader=new FakePlanReader({'toglimi dalla carta le capesante, non le facciamo più':[{kind:'remove',names:['capesante'],menu:null}]})
  const r=await runConversation(['toglimi dalla carta le capesante, non le facciamo più'],'victoria',{reader})
  expect(reader.calls).toHaveLength(1);expect(r.replies[0]).not.toContain('Non trovo')})
 it('A5 (rev6 A8): lo stesso nome in due Menu diversi non è un conflitto',async()=>{
  const reader=new FakePlanReader({'il chicken burger della cena a 15 e quello del pranzo a 14':[{kind:'price',name:'CHICKEN BURGER',price:15,menu:{alias:'cena'}},{kind:'price',name:'CHICKEN BURGER',price:14,menu:{alias:'pranzo'}}]})
  const r=await runConversation(['il chicken burger della cena a 15 e quello del pranzo a 14'],PF(),{reader})
  expect(r.replies[0]).not.toContain('due cose diverse');expect(r.replies[0]).toContain('1. ');expect(r.replies[0]).toContain('2. ')})
 it('rev6 A9: «nascondi il menu pranzo» nel piano è descritto, mai «Menu_visible»',async()=>{
  const pf=PF(),pranzo=pf.menus.find((m:any)=>/pranzo/i.test(m.name))
  const reader=new FakePlanReader({'nascondi il menu pranzo e togli gli arrosticini':[{kind:'menu_visible',menu:{id:pranzo.id},value:false},{kind:'remove',names:['arrosticini'],menu:null}]})
  const r=await runConversation([V('nascondi il menu pranzo e togli gli arrosticini')],pf,{reader})
  expect(r.replies[0]).toContain('Nascondo il');expect(r.replies[0]).not.toContain('Menu_visible')})
})

describe('revisione 8 — ciclo di vita',()=>{
 it('A5: «Come lo facciamo?» (crea menu) torna dopo un piano',async()=>{
  const r=await runConversation(['crea il menu di natale',V('togli la caprese e mandami il menu cena'),'sì','2'],'victoria')
  expect(r.replies[1]).toContain('in sospeso');expect(r.replies[2]).toContain('Come lo facciamo');expect(r.replies[3]).toContain('*Creo il Menu di Natale*')})
 it('A7: la domanda scavalcata torna com’era (mai «nel frattempo il menu è cambiato»)',async()=>{
  const r=await runConversation(['svuota i primi','mandami il menu giorno','cena'],'victoria')
  expect(r.replies[1]).toContain('Nel *Menu Giorno* o nel *Menu Cena*?');expect(r.replies[1]).not.toContain('nel frattempo');expect(r.replies[2]).toMatch(/Svuot|eliminare|Eliminati/)})
 it('A8: una risposta non capita ripete la stessa domanda, la coda non avanza',async()=>{
  const r=await runConversation(['svuota i primi, togli la tagliata, mandami il menu','carbonara','cena'],'victoria')
  expect(r.replies[0]).toContain('(1 di 2)');expect(r.replies[1]).toContain('Non ho capito');expect(r.replies[1]).toContain('Nel *Menu Giorno* o nel *Menu Cena*?');expect(r.replies[1]).not.toContain('Quale *Tagliata*')
  expect(r.replies[2]).toMatch(/Primi.*Menu Cena|Menu Cena.*Primi/s);expect(r.replies[2]).not.toContain('PDF')})
 it('A9: «annulla» che butta la coda lo dice',async()=>{
  const r=await runConversation(['togli la tagliata, togli le scaloppine e togli la caprese','annulla'],'victoria')
  expect(r.replies[1]).toContain('Annullato');expect(r.replies[1]).toContain('Lascio stare anche')})
 it('A10: «elimina il menu giorno» rimandato uguale ripete la domanda, il Menu resta',async()=>{
  const r=await runConversation(['elimina il menu giorno','elimina il menu giorno'],'victoria')
  expect(r.replies[1]).toContain('svuot');expect(menuIds(r.menus[2])).toContain('Menu Giorno')})
 it('A6: foto col titolo mentre «crea il menu» è aperto: «nuovo» funziona',async()=>{
  const r=await runConversation(['crea il menu di natale',P(),'nuovo','sì'],'victoria',{anthropic:opus(sheet('Menu di Natale',[['Primi',[['Lasagne',12]]]]))})
  expect(r.replies[1]).toContain('*Creo il Menu di Natale*');expect(r.replies[2]).toContain('*Creo il Menu di Natale*');expect(items(r.menus[4])['Menu di Natale › Primi › Lasagne'].price).toBe(12)})
 it('B1: «rimetti la caprese» dopo il «sì» a un piano rimette solo la Caprese (il prezzo confermato resta)',async()=>{
  const r=await runConversation([V('togli la caprese e la bruschetta a 7 e mandami il menu cena'),'sì','rimetti la caprese'],'victoria')
  const w=items(r.menus[3]);expect(w['Alla carta › Antipasti di terra › Bruschetta'].price).toBe(7);expect(w['Alla carta › Antipasti di terra › Caprese']).toBeTruthy()})
})

describe('lotto 2 — risposte parziali al piano, svuota+metti, «?», nomi col genere',()=>{
 it('rev6 A10: «solo la 2» / «tutte tranne la 3» / «la 2 no» riducono il piano, che resta da confermare',async()=>{
  const r=await runConversation([V('togli la caprese la bruschetta a 9 e il merluzzo in umido è finito'),'solo la 2','sì'],'victoria')
  expect(r.replies[0]).toContain('3. ');expect(r.replies[1]).toContain('Tengo solo un passo su 3');expect(r.replies[1]).toContain('1. ');expect(r.replies[1]).not.toContain('2. ')
  const w=items(r.menus[3]);expect(w['Alla carta › Antipasti di terra › Bruschetta'].price).toBe(9);expect(w['Alla carta › Antipasti di terra › Caprese']).toBeTruthy();expect(w['Menu Giorno › Secondi › Merluzzo in umido'].available).toBe(true)
  const r2=await runConversation([V('togli la caprese la bruschetta a 9 e il merluzzo in umido è finito'),'tutte tranne la 3','sì'],'victoria')
  expect(r2.replies[1]).toContain('Tengo solo 2 passi su 3');const w2=items(r2.menus[3]);expect(w2['Alla carta › Antipasti di terra › Caprese']).toBeUndefined();expect(w2['Alla carta › Antipasti di terra › Bruschetta'].price).toBe(9);expect(w2['Menu Giorno › Secondi › Merluzzo in umido'].available).toBe(true)
  const r3=await runConversation([V('togli la caprese la bruschetta a 9 e il merluzzo in umido è finito'),'la 2 no','sì'],'victoria')
  const w3=items(r3.menus[3]);expect(w3['Alla carta › Antipasti di terra › Bruschetta'].price).toBe(6);expect(w3['Alla carta › Antipasti di terra › Caprese']).toBeUndefined();expect(w3['Menu Giorno › Secondi › Merluzzo in umido'].available).toBe(false)
  const r4=await runConversation([V('togli la caprese la bruschetta a 9 e il merluzzo in umido è finito'),'solo la 7'],'victoria');expect(r4.replies[1]).toContain('*sì* o *no*')})
 it('rev6 B3: «svuota i primi e metti A, B» a voce = un elenco che sostituisce (mai i piatti nuovi cancellati dopo)',async()=>{
  const r=await runConversation([V('nel menu cena svuota i primi e metti lasagne e gricia'),'sì','sì'],'victoria')
  expect(r.replies[0]).toContain('metto solo');expect(r.replies[0]).not.toContain('2. ')
  const w=items(r.menus[3]);const primi=Object.keys(w).filter(k=>k.startsWith('Menu Cena › Primi › ')).map(k=>k.split(' › ')[2]).sort();expect(primi).toEqual(['Gricia','Lasagne'])})
 it('rev9 M4: «togli la caprese? c\'è il tiramisù?» = togli + domanda',async()=>{
  const r=await runConversation(['togli la caprese? c\'è il tiramisù?'],'victoria')
  expect(items(r.menus[1])['Alla carta › Antipasti di terra › Caprese']).toBeUndefined();expect(r.replies[0]).toMatch(/Tiramisù/)})
 it('rev6 A13 / rev7 M4: «la pizza margherita» si risolve sul nome in carta',async()=>{
  const pf=PF(),names=pf.menus.flatMap((m:any)=>m.sections.flatMap((s:any)=>s.items.map((i:any)=>i.name)));expect(names.some((n:string)=>/^margherita$/i.test(n))).toBe(true)
  const r=await runConversation([V('la pizza margherita è finita e togli gli arrosticini')],pf);expect(r.replies[0]).toMatch(/Segno finito: \*MARGHERITA\*/i);expect(r.replies[0]).not.toContain('non c’è')})
 it('rev9 M6: la coda dietro una proposta dice su cosa è la prima domanda',async()=>{
  const r=await runConversation(['svuota i primi e mandami il menu','togli la tagliata e svuota i contorni'],'victoria')
  expect(r.replies[1]).toMatch(/in sospeso, (?:su|la prima su) /)})
})

describe('chat di Ale 06/11 (v245) — correzioni v247',()=>{
 it('«Corretto» al piano vale «sì»',async()=>{
  const r=await runConversation([V('togli la caprese e mandami il menu cena'),'Corretto'],'victoria')
  expect(r.replies[0]).toContain('1. ');expect(items(r.menus[2])['Alla carta › Antipasti di terra › Caprese']).toBeUndefined();expect(r.replies[1]).toContain('PDF')})
 it('passo poco sicuro del modello con il nome che si risolve («degli rosticini a 6,50») → nel piano, non «non sono sicuro»',async()=>{
  const pf=PF(),reader=new FakePlanReader({'allora mi riesci a modificare il prezzo degli rosticini a 6,50 euro poi nascondimi i guacamole nachos e modificami le on your rings e mettili a 8 euro':[{kind:'price',name:'rosticini',price:6.5,confidence:0.6},{kind:'availability',name:'guacamole nachos',available:false,confidence:0.9},{kind:'price',name:'onion rings',price:8,confidence:0.9}]})
  const r=await runConversation([V('allora mi riesci a modificare il prezzo degli rosticini a 6,50 euro poi nascondimi i guacamole nachos e modificami le on your rings e mettili a 8 euro'),'sì'],pf,{reader})
  expect(r.replies[0]).toContain('*ARROSTICINI* a 6,50 €');expect(r.replies[0]).not.toContain('Non sono sicuro');expect(r.replies[0]).toContain('3. ')
  const w=items(r.menus[2]);const k=Object.keys(w).find(x=>/ARROSTICINI$/.test(x))!;expect(w[k].price).toBe(6.5)})
 it('scritto, un solo passo incerto: resta incerto (nessuna scrittura diretta)',async()=>{
  const pf=PF(),reader=new FakePlanReader({'rosticini 6,50':[{kind:'price',name:'rosticini',price:6.5,confidence:0.6}]})
  const r=await runConversation(['rosticini 6,50'],pf,{reader});const w=items(r.menus[1]);const k=Object.keys(w).find(x=>/ARROSTICINI$/.test(x))!;expect(w[k].price).not.toBe(6.5)})
})

describe('test di Manuel dal telefono (06/11 17:30) — v249',()=>{
 it('ordine dei Menu: «sposta il menu giorno in prima posizione», «metti il menu giorno per ultimo», «il menu cena va in cima»',async()=>{
  const r=await runConversation(['sposta il menu giorno mettilo in prima posizione','metti il menu giorno per ultimo','il menu cena va in cima'],'victoria')
  expect(r.replies[0]).toContain('*Menu Giorno spostato*');expect(r.replies[0]).toContain('il primo che vedono i clienti');expect(r.replies[0]).toContain('quello che decidi tu')
  expect(r.menus[1].menus[0].name).toBe('Menu Giorno');expect(r.menus[1].design.manualOrder).toBe(true)
  expect(r.menus[2].menus.at(-1).name).toBe('Menu Giorno');expect(r.replies[1]).not.toContain('quello che decidi tu')
  expect(r.menus[3].menus[0].name).toBe('Menu Cena')})
 it('«Non ho capito» dice cosa non ha capito e cosa sa fare con quel Menu / piatto',async()=>{
  const r=await runConversation(['colora il menu cena di rosso','fai la caprese più grande','abracadabra'],'victoria')
  expect(r.replies[0]).toContain('«colora il menu cena di rosso»');expect(r.replies[0]).toContain('Con il *Menu Cena* posso');expect(r.replies[0]).not.toContain('Scrivimi per esempio')
  expect(r.replies[1]).toContain('Con *Caprese* posso');expect(r.replies[2]).toContain('«abracadabra»');expect(r.replies[2]).toContain('Posso: aggiungere piatti')})
 it('foto col titolo nuovo e prezzi: UNA conferma sola (riepilogo + piatti), «sì» crea',async()=>{
  const r=await runConversation([P(),'sì'],'victoria',{anthropic:opus(sheet('Menu di Natale',[['Primi',[['Lasagne',12],['Tortellini in brodo',11]]],['Secondi',[['Cappone',20]]]]))})
  expect(r.replies[0]).toContain('lo creo nuovo.');expect(r.replies[0]).toContain('*Creo il Menu di Natale*');expect(r.replies[0]).toContain('Alla carta');expect(r.replies[0]).toContain('Ci metto subito i 3 piatti');expect(r.replies[0]).toContain('rispondi «giorno», «cena» o «alla carta»');expect(r.replies[0]).not.toContain('Rispondi *nuovo*')
  expect(items(r.menus[2])['Menu di Natale › Primi › Lasagne'].price).toBe(12);expect(items(r.menus[2])['Menu di Natale › Secondi › Cappone'].price).toBe(20);expect(r.replies[1]).toContain('*Dal foglio ho messo:*')})
 it('foto senza prezzi: riepilogo come il Menu Giorno con «1/3» per cambiare; «3» → alla carta; «sì» crea',async()=>{
  const r=await runConversation([P(),'sì'],'victoria',{anthropic:opus(sheet('Menu di Natale',[['Primi',[['Lasagne',null]]],['Secondi',[['Cappone',null]]]]))})
  expect(r.replies[0]).toContain('Lo faccio come il *Menu Giorno*');expect(r.replies[0]).toContain('*Completo* 12 €');const m=r.menus[2].menus.find((x:any)=>x.name==='Menu di Natale');expect(m.pricing).toBe('fisso');expect(items(r.menus[2])['Menu di Natale › Primi › Lasagne'].price).toBe(0)
  const r2=await runConversation([P(),'3','sì'],'victoria',{anthropic:opus(sheet('Menu di Natale',[['Primi',[['Lasagne',null]]]]))})
  expect(r2.replies[1]).toContain('Alla carta');expect(r2.replies[1]).not.toContain('Completo');const m2=r2.menus[3].menus.find((x:any)=>x.name==='Menu di Natale');expect(m2).toBeTruthy();expect(m2.pricing).not.toBe('fisso');expect(r2.replies[2]).toContain('Senza prezzo')})
 it('foto col titolo nuovo → «cena»: il foglio va sul Menu Cena, niente Menu nuovo, niente «lascio stare»',async()=>{
  const r=await runConversation([P(),'cena'],'victoria',{anthropic:opus(sheet('Menu di Natale',[['Primi',[['Lasagne',12]]]]))})
  expect(r.replies[1]).toContain('*Menu Cena aggiornato dalla foto*');expect(r.replies[1]).not.toContain('Lascio stare');expect(r.menus[2].menus.find((x:any)=>x.name==='Menu di Natale')).toBeFalsy();expect(r.states[1]!.kind).toBe('idle')})
})
