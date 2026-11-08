// Bot titolare v2 · lettore deterministico (SPEC §1.3, §3). Frasi vere dei titolari + varianti, sulla struttura di Victoria (29/10).
import {describe,expect,it,vi} from 'vitest'
import {readFileSync} from 'node:fs'
import {readRules,shortAnswer,pickMenu,voiceFix} from '../../apps/server/src/bot-v2/reader.js'
import {FakeReader,HaikuReader,RulesThenHaikuReader,haikuRequestBody,parseHaikuIntent,HAIKU_MODEL,HAIKU_TIMEOUT_MS} from '../../apps/server/src/bot-v2/haiku.js'
import type {Intent,Reader,Snapshot,State} from '../../apps/server/src/bot-v2/types.js'

const STRUCT=JSON.parse(readFileSync(new URL('../fixtures/victoria-struttura-1029.json',import.meta.url),'utf8')) as any[]
function victoria():Snapshot{let n=0;const id=(p:string)=>p+'-'+(++n)
 const menus:Snapshot['menus']=[],sections:Snapshot['sections']=[],items:Snapshot['items']=[]
 for(const m of STRUCT){const mid=id('m');menus.push({id:mid,name:m.name,pricing:m.pricing==='fisso'?'fisso':'carta',formulas:(m.formulas??[]).map((f:any)=>({name:f.name,price:f.price}))})
  for(const s of m.sections){const sid=id('s');sections.push({id:sid,name:s.name,menu:m.name})
   for(const [nm,price] of s.items)items.push({id:id('i'),name:nm,price,available:true,hidden:false,menu:m.name,section:s.name,sectionId:sid})}}
 return{menus,sections,items,history:[],now:Date.parse('2026-10-30T10:00:00Z'),lexicon:null}}
const S=victoria()
const GIORNO=S.menus.find(m=>m.name==='Menu Giorno')!.id,CENA=S.menus.find(m=>m.name==='Menu Cena')!.id,CARTA=S.menus.find(m=>m.name==='Alla carta')!.id
const IDLE:State={kind:'idle'}
const read=(t:string,st:State=IDLE)=>readRules(t,S,st)
/** confronto senza confidence/source (verificati a parte) */
const body=(i:Intent|null)=>{if(!i)return i;const {confidence,source,...rest}=i as any;return rest}
const expectRead=(t:string,want:object|null,st:State=IDLE)=>expect(body(read(t,st)),t).toEqual(want)

describe('svuota / elimina (frasi vere)',()=>{
 it.each([
  ['Svuota menù pranzo',{kind:'clear',menu:{id:GIORNO},sections:'all'}],
  ['Svuota menù cena',{kind:'clear',menu:{id:CENA},sections:'all'}],
  ['Svuota menù sera',{kind:'clear',menu:{id:CENA},sections:'all'}],
  ['togli tutti i piatti dal menu pranzo',{kind:'clear',menu:{id:GIORNO},sections:'all'}],
  ['Svuota i contorni',{kind:'clear',menu:null,sections:['Contorni']}],
  ['svuota i contorni del menu pranzo',{kind:'clear',menu:{id:GIORNO},sections:['Contorni']}],
  ['Nel menù pranzo da 12 elimina i primi',{kind:'clear',menu:{id:GIORNO},sections:['Primi']}],
  ['Eliminare tutti i primi dal menù pranzo',{kind:'clear',menu:{id:GIORNO},sections:['Primi']}],
  ['Elimina  primi menù sera',{kind:'clear',menu:{id:CENA},sections:['Primi']}],
  ['Elimina tutti I secondi menù sera',{kind:'clear',menu:{id:CENA},sections:['Secondi']}],
  ['nel menu pranzo togli i primi',{kind:'clear',menu:{id:GIORNO},sections:['Primi']}],
  ['togli anche i secondi e i contorni',{kind:'clear',menu:null,sections:['Secondi','Contorni']}],
  // varianti
  ['buonasera elimina i primi del menu cena grazie',{kind:'clear',menu:{id:CENA},sections:['Primi']}],
  ['svuota il menu della sera',{kind:'clear',menu:{id:CENA},sections:'all'}],
  ['nel menù mezzogirno elimina i secondi',{kind:'clear',menu:{id:GIORNO},sections:['Secondi']}],
 ] as const)('%s',(t,want)=>expectRead(t,want))
 it('svuota + inserisci = sostituzione del sottomenu',()=>{
  expectRead('elimina i primi e inserisci carbonara, amatriciana',{kind:'list',menu:null,lists:[{section:'Primi',names:['carbonara','amatriciana']}],replace:true})
  expectRead('elimina i primi del menu cena e nei secondi inserisci tagliata',{kind:'list',menu:{id:CENA},lists:[{section:'Secondi',names:['tagliata']},{section:'Primi',names:[]}],replace:true})})
 it('il Menu intero, comandi misti, negazioni → null (Haiku)',()=>{
  expectRead('elimina il menu pranzo',{kind:'delete_menu',menu:{id:GIORNO}})
  expectRead('cancella il menù cena',{kind:'delete_menu',menu:{id:CENA}})
  for(const t of ['svuota il menu cena e metti carbonara','inserisci lasagna e svuota i secondi','non togliere i primi','togli i primi?'])expectRead(t,null)})
})

describe('elenchi (frasi vere)',()=>{
 it('«I primi sono …» con le virgole = sostituzione, un pezzo per virgola',()=>{
  expectRead('I primi sono linguine al tonno, gnocchi ai formaggi con rucola e zafferano, penne pomodoro salsiccia e melanzane',
   {kind:'list',menu:null,lists:[{section:'Primi',names:['linguine al tonno','gnocchi ai formaggi con rucola e zafferano','penne pomodoro salsiccia e melanzane']}],replace:true})
  expectRead('I primi sono  penne salsiccia con melanzane, tagliatelle al tonno, gnocchi ai formaggi con rucola e zafferano',
   {kind:'list',menu:null,lists:[{section:'Primi',names:['penne salsiccia con melanzane','tagliatelle al tonno','gnocchi ai formaggi con rucola e zafferano']}],replace:true})})
 it('«I contorni sono …»: il pezzo con la «e» dubbia torna in doubts',()=>{
  expectRead('I contorni sono fagiolini e patate, piselli in umido, melanzane fritte con aglio',
   {kind:'list',menu:null,lists:[{section:'Contorni',names:['piselli in umido','melanzane fritte con aglio'],doubts:[{one:'fagiolini e patate',parts:['fagiolini','patate'],at:0}]}],replace:true})})
 it('«Inserisci …» senza virgole: confini indovinati (guessed), sottomenu non detto',()=>{
  const r=read('Inserisci tagliolini cozze e pomodori  Gnocchi sorrentina orecchiette broccoli e pancetta') as any
  expect(r.kind).toBe('list');expect(r.replace).toBe(false);expect(r.guessed).toBe(true);expect(r.lists).toHaveLength(1);expect(r.lists[0].section).toBe('')
  expect([...r.lists[0].names,...(r.lists[0].doubts??[]).map((d:any)=>d.one)].join(' | ')).toMatch(/tagliolini cozze e pomodori.*Gnocchi sorrentina.*orecchiette broccoli e pancetta/i)})
 it('«Inserisci …» con le virgole, nessun sottomenu detto',()=>{
  expectRead('Inserisci piselli in umido, fagiolini con patate, melanzane fritte con aglio',{kind:'list',menu:null,lists:[{section:'',names:['piselli in umido','fagiolini con patate','melanzane fritte con aglio']}],replace:false})})
 it('«Nei primi inserisci …» = aggiunta',()=>{
  expectRead('Nei primi inserisci pasta alla carbonara, linguine e tagliatelle',{kind:'list',menu:null,lists:[{section:'Primi',names:['pasta alla carbonara','linguine','tagliatelle']}],replace:false})})
 it('più sottomenu nello stesso messaggio, «mentre nei …»',()=>{
  expectRead('ok adesso nei primi metti pasta al pesto, linguine allo scoglio, rigatoni al sugo mentre nei secondi metti coscia di pollo, nodino con burro e salvia e coppa',
   {kind:'list',menu:null,lists:[{section:'Primi',names:['pasta al pesto','linguine allo scoglio','rigatoni al sugo']},{section:'Secondi',names:['coscia di pollo','nodino con burro e salvia','coppa']}],replace:false})
  expectRead('mentre nei contorni metti insalata, funghi misti e peperoni',
   {kind:'list',menu:null,lists:[{section:'Contorni',names:['insalata'],doubts:[{one:'funghi misti e peperoni',parts:['funghi misti','peperoni'],at:1}]}],replace:false})})
 it('«stasera a cena …» = sostituzione del giorno nel Menu Cena',()=>{
  expectRead('stasera a cena metti primi: risotto ai funghi porcini e pappardelle al cinghiale, secondi metti tagliata di manzo con rucola e grana e orata al forno, contorni patate al forno e insalata mista',
   {kind:'list',menu:{id:CENA},lists:[{section:'Primi',names:['risotto ai funghi porcini','pappardelle al cinghiale']},{section:'Secondi',names:['tagliata di manzo con rucola e grana','orata al forno']},{section:'Contorni',names:['patate al forno','insalata mista']}],replace:true})
  expectRead('stasera a cena contorni fagiolini e patate, piselli in umido',
   {kind:'list',menu:{id:CENA},lists:[{section:'Contorni',names:['piselli in umido'],doubts:[{one:'fagiolini e patate',parts:['fagiolini','patate'],at:0}]}],replace:true})})
 it('varianti',()=>{
  expectRead('primi: carbonara, amatriciana; secondi: tagliata',{kind:'list',menu:null,lists:[{section:'Primi',names:['carbonara','amatriciana']},{section:'Secondi',names:['tagliata']}],replace:true})
  expectRead('oggi a pranzo primi lasagna, carbonara',{kind:'list',menu:{id:GIORNO},lists:[{section:'Primi',names:['lasagna','carbonara']}],replace:true})
  expectRead('menu cena primi strozzapreti ai 4 formaggi, carbonara',{kind:'list',menu:{id:CENA},lists:[{section:'Primi',names:['strozzapreti ai 4 formaggi','carbonara']}],replace:true})
  expectRead('nel menu cena nei secondi inserisci tagliata, orata al forno',{kind:'list',menu:{id:CENA},lists:[{section:'Secondi',names:['tagliata','orata al forno']}],replace:false})})
 it('names_ctx: un elenco senza verbo e senza sottomenu va al motore (section vuota)',()=>{
  expectRead('carbonara, amatriciana',{kind:'list',menu:null,lists:[{section:'',names:['carbonara','amatriciana']}],replace:false},{kind:'names_ctx',menuId:CENA,secId:'x'})
  expectRead('carbonara, amatriciana',null)})
 it('non sono elenchi → null',()=>{
  for(const t of ['nei primi non mettere la carbonara','carbonara e amatriciana primi'])expectRead(t,null)
  expectRead('cosa c\'è nei primi a pranzo',{kind:'ask_info',what:'section',section:'Primi',menu:{id:GIORNO}})
  // SPEC §7.16: giudizi sui sottomenu = other, mai piatti
  for(const t of ['i contorni del menu cena sono buoni','i primi sono giusti','i contorni sono quattro','i contorni sono buoni','i secondi costano 15','sono perfetti'])expectRead(t,{kind:'other',text:t})})
})

describe('sostituzioni e «togli X»',()=>{
 it.each([
  ['menu mezzogirno togli lasagna metti rigatoni',{kind:'swap',menu:{id:GIORNO},out:['lasagna'],in:['Rigatoni']}],
  ['menu cena togli fagiolini metti tagliatelle al ragù',{kind:'swap',menu:{id:CENA},out:['fagiolini'],in:['Tagliatelle al ragù']}],
  ['al posto della lasagna metti rigatoni',{kind:'swap',menu:null,out:['lasagna'],in:['Rigatoni']}],
  ['al posto delle linguine allo scoglio penne all\'arrabbiata',{kind:'swap',menu:null,out:['linguine allo scoglio'],in:['Penne all\'arrabbiata']}],
  ['cambia lasagna con rigatoni',{kind:'swap',menu:null,out:['lasagna'],in:['Rigatoni']}],
  ['metti rigatoni al posto della lasagna',{kind:'swap',menu:null,out:['lasagna'],in:['Rigatoni']}],
  ['Nel menu giorno togli linguine vongole e pomodorini',{kind:'remove',menu:{id:GIORNO},names:['linguine vongole e pomodorini']}],
  ['togli la carbonara',{kind:'remove',menu:null,names:['carbonara']}],
  ['togli spaghetti alla carbonara e pasta al pesto',{kind:'remove',menu:null,names:['spaghetti alla carbonara','pasta al pesto']}],
  ['nel menu cena togli impepata di cozze e nodino alla griglia',{kind:'remove',menu:{id:CENA},names:['impepata di cozze','nodino alla griglia']}],
 ] as const)('%s',(t,want)=>expectRead(t,want))
 it('«i contorni invece …», più comandi, domande → null',()=>{
  expect(read('i contorni invece fagiolini e patate')?.kind).toBe('list') // «<portata> invece …» = elenco nuovo, mai swap
  for(const t of ['togli lasagna metti rigatoni e togli carbonara','togli la lasagna?','non togliere la lasagna'])expectRead(t,null)})
})

describe('PDF: ogni richiesta del menu',()=>{
 it.each([
  ['Mandami menù giorno',{id:GIORNO}],['Mandami pdf menù cena',{id:CENA}],['Mandami menù cena da stampare',{id:CENA}],['Mandami menù sera',{id:CENA}],
  ['manda menu giorno',{id:GIORNO}],['Mandami anteprima menù giorno',{id:GIORNO}],['Mandami pdf',null],['Mandami menù da stampare',null],
  ['mandami il menu',null],['Inviami il menù',null],['Mandami menù in pdf',null],
  ['mandami la carta',{id:CARTA}],['mandami la lista del menu cena',{id:CENA}],['stampa il menu cena',{id:CENA}],['stampami il menu',null],
  ['fammi vedere il menu giorno',{id:GIORNO}],['mostrami il menu cena',{id:CENA}],['mandami tutti i menu','all'],['mandami menu giorno e menu cena',{ids:[GIORNO,CENA]}],['Ciao, mandami il menu giorno per favore',{id:GIORNO}],
 ] as const)('%s',(t,menu)=>expectRead(t,{kind:'pdf',menu}))
 it('SPEC §7.19: solo il nome del Menu = PDF di quel Menu; con la proposta aperta su quel Menu = other (si ripete la proposta)',()=>{
  expectRead('Menù cena',{kind:'pdf',menu:{id:CENA}});expectRead('MENU GIORNO',{kind:'pdf',menu:{id:GIORNO}});expectRead('menu da 12',{kind:'pdf',menu:{id:GIORNO}})
  expectRead('menu del giorno',{kind:'pdf',menu:{id:GIORNO}});expectRead('MENU',{kind:'pdf',menu:null})
  const st:State={kind:'propose',menuId:CENA,lists:[{secId:'x',names:['Coppa']}],clearIds:[],doubts:[]}
  expectRead('Menù cena',{kind:'other',text:'Menù cena'},st);expectRead('Menù giorno',{kind:'pdf',menu:{id:GIORNO}},st)})
})

describe('risposte brevi',()=>{
 it.each([
  ['Si',{kind:'yes'}],['Sì',{kind:'yes'}],['esatto',{kind:'yes'}],
  ['No',{kind:'no'}],['lascia stare',{kind:'no'}],['no grazie',{kind:'no'}],
  ['1',{kind:'number',n:1}],['2',{kind:'number',n:2}],['due',{kind:'number',n:2}],['sono due contorni',{kind:'number',n:2}],['2 grazie',{kind:'number',n:2}],['sono due piatti',{kind:'number',n:2}],
  ['insieme',{kind:'join'}],['uniti',{kind:'join'}],['è un piatto solo',{kind:'join'}],
  ['separati',{kind:'split'}],['divisi',{kind:'split'}],['i contorni sono separati',{kind:'split'}],
  ['annulla',{kind:'undo'}],['annulla l\'ultima modifica',{kind:'undo'}],['torna indietro',{kind:'undo'}],
 ] as const)('%s',(t,want)=>expectRead(t,want))
 it('con una proposta aperta le risposte brevi vengono prima di tutto',()=>{
  const st:State={kind:'propose',menuId:CENA,lists:[{secId:'s',names:['Fagiolini e patate']}],clearIds:[],doubts:[{secId:'s',one:'Fagiolini e patate',parts:['Fagiolini','Patate']}]}
  expectRead('Sì',{kind:'yes'},st);expectRead('2',{kind:'number',n:2},st);expectRead('separati',{kind:'split'},st);expectRead('No',{kind:'no'},st)})
 it('correzioni della divisione',()=>{
  expectRead('fagiolini e patate sono due piatti',{kind:'correction',phrase:'fagiolini e patate',how:'split',n:2})
  expectRead('pasta e fagioli è un piatto solo',{kind:'correction',phrase:'pasta e fagioli',how:'join'})
  expectRead('coscia di pollo e nodino sono tre piatti',{kind:'correction',phrase:'coscia di pollo e nodino',how:'split',n:3})})
 it('«no» da solo non è «annulla»',()=>{expect(read('No')?.kind).toBe('no')})
 it('shortAnswer non legge comandi',()=>{expect(shortAnswer('togli la carbonara')).toBeNull()})
})

describe('risposte agli stati ask_*',()=>{
 it('ask_pdf: nome del Menu, numero, «Tutti»',()=>{
  const st:State={kind:'ask_pdf',options:[GIORNO,CENA]}
  expectRead('Menù cena',{kind:'pdf',menu:{id:CENA}},st);expectRead('pranzo',{kind:'pdf',menu:{id:GIORNO}},st)
  expectRead('2',{kind:'pdf',menu:{id:CENA}},st);expectRead('Tutti',{kind:'pdf',menu:{ids:[GIORNO,CENA]}},st)})
 it('ask_menu: il nome del Menu = posizione fra le opzioni',()=>{
  const st:State={kind:'ask_menu',text:'elimina i primi',options:[GIORNO,CENA]}
  expectRead('cena',{kind:'number',n:2},st);expectRead('quello del giorno',{kind:'number',n:1},st);expectRead('1',{kind:'number',n:1},st)
  // un comando completo non è la risposta
  expectRead('nel menu cena elimina i secondi',{kind:'clear',menu:{id:CENA},sections:['Secondi']},st)
  expectRead('Tutti',{kind:'all'},st);expectRead('entrambi',{kind:'all'},st)})
 it('ask_section: nome del sottomenu o numero',()=>{
  const secs=S.sections.filter(s=>s.menu==='Menu Cena'),st:State={kind:'ask_section',menuId:CENA,names:['Coppa'],options:secs.map(s=>s.id)}
  expectRead('nei secondi',{kind:'number',n:2},st);expectRead('Contorni',{kind:'number',n:3},st);expectRead('primi',{kind:'number',n:1},st);expectRead('2',{kind:'number',n:2},st)
  expectRead('tutti',{kind:'all'},st)})
 it('ask_price: il prezzo del piatto dello stato',()=>{
  const sec=S.sections.find(s=>s.menu==='Alla carta')!.id,st:State={kind:'ask_price',menuId:CARTA,secId:sec,name:'Carbonara di mare'}
  for(const [t,v] of [['8',8],['8 euro',8],['8,50 €',8.5],['otto',8],['otto euro',8],['a 12',12],['otto e cinquanta',8.5]] as const)expectRead(t,{kind:'price',name:'Carbonara di mare',price:v,menu:{id:CARTA}},st)
  expectRead('No',{kind:'no'},st);expectRead('annulla',{kind:'undo'},st)})
 it('ask_dish: il nome del piatto fra le opzioni',()=>{
  const opts=S.items.filter(r=>r.name==='Insalata mista').map(r=>r.id),tag=S.items.find(r=>r.name==='Tagliolini cozze e pomodori')!.id
  const st:State={kind:'ask_dish',text:'togli tagliolini',word:'tagliolini',options:[tag,...opts.slice(0,1)],forced:{}}
  expectRead('tagliolini cozze e pomodori',{kind:'number',n:1},st);expectRead('2',{kind:'number',n:2},st);expectRead('tutti e due',{kind:'all'},st)})
})

describe('alla carta, disponibilità, prezzi',()=>{
 it.each([
  ['la carbonara non è piu disponibile',{kind:'availability',name:'carbonara',available:false}],
  ['la carbonara è finita',{kind:'availability',name:'carbonara',available:false}],
  ['finita la carbonara',{kind:'availability',name:'carbonara',available:false}],
  ['la carbonara è tornata',{kind:'availability',name:'carbonara',available:true}],
  ['Porta il tiramisu a 6 euro',{kind:'price',name:'tiramisu',price:6,menu:null}],
  ['la carbonara a 12',{kind:'price',name:'carbonara',price:12,menu:null}],
  ['carbonara 12',{kind:'price',name:'carbonara',price:12,menu:null}],
  ['la carbonara costa 12,50 euro',{kind:'price',name:'carbonara',price:12.5,menu:null}],
 ] as const)('%s',(t,want)=>expectRead(t,want))
})

describe('frasi NON note → null (decide Haiku)',()=>{
 // 08/11 (decisioni del brief v251): «aumenta tutti i primi di 1 euro» (prezzi relativi, con conferma) e «sposta la carbonara nei secondi» (spostare un piatto)
 // ora le leggono le regole: sono usciti da questa lista (vedi sotto); al loro posto, come frase da Haiku, «fai lo sconto sui primi»
 it.each(['fai lo sconto sui primi','completo e solo secondo','come faccio a inserire i dolci'])('%s',t=>expectRead(t,null))
 it('08/11: «aumenta tutti i primi di 1 euro» = price_shift; «sposta la carbonara nei secondi» = move_dish',()=>{
  expect(read('aumenta tutti i primi di 1 euro')).toMatchObject({kind:'price_shift',section:'Primi',delta:1})
  expect(read('sposta la carbonara nei secondi')).toMatchObject({kind:'move_dish',name:'carbonara',section:'Secondi'})})
})

describe('contratto',()=>{
 it('gli Intent delle regole hanno confidence 1 e source rules',()=>{
  for(const t of ['Svuota menù pranzo','Mandami pdf','Sì','I primi sono carbonara, amatriciana']){const r=read(t)!;expect(r.confidence).toBe(1);expect(r.source).toBe('rules')}})
 it('pickMenu: id se detto, alias se solo la parola del pasto',()=>{
  expect(pickMenu('nel menu cena',S.menus)).toEqual({id:CENA})
  expect(pickMenu('niente',S.menus)).toBeNull()
  const one={...S,menus:S.menus.filter(m=>m.name!=='Menu Cena'&&m.name!=='Menu Giorno')}
  expect(pickMenu('stasera',one.menus)).toEqual({alias:'sera'})})
})

// ---------------- lettore Haiku (nessuna rete: fetch finto) ----------------
const ok=(obj:object,status=200)=>new Response(JSON.stringify({content:[{type:'text',text:JSON.stringify(obj)}],stop_reason:'end_turn',usage:{input_tokens:10,output_tokens:5}}),{status,headers:{'content-type':'application/json'}})
const card=(x:object)=>({kind:'other',menu:null,menus:[],sections:[],all_sections:false,keep:[],section:null,what:'none',formula:null,lists:[],replace:false,out:[],in:[],names:[],n:null,phrase:null,how:'none',name:null,price:null,available:null,confidence:0.95,...x})
describe('haiku.ts',()=>{
 it('corpo della richiesta: modello, effort low, schema, cache sul system, niente parametri vietati',()=>{
  const b=haikuRequestBody('aumenta tutti i primi di 1 euro',{...S,history:[{role:'owner',text:'ciao',at:S.now-1000},{role:'bot',text:'Ciao!',at:S.now-500},{role:'owner',text:'vecchio',at:S.now-3600_000}]},IDLE) as any
  expect(b.model).toBe(HAIKU_MODEL);expect(b.output_config.effort).toBe('low');expect(b.max_tokens).toBeLessThanOrEqual(400);expect(b.thinking).toEqual({type:'disabled'});expect(HAIKU_TIMEOUT_MS).toBe(6000);expect(b.output_config.format.type).toBe('json_schema')
  expect(b.output_config.format.schema.additionalProperties).toBe(false)
  expect(b.system).toHaveLength(2);expect(b.system.every((x:any)=>x.cache_control?.type==='ephemeral')).toBe(true);expect(b.system[1].text).toContain('Menu Cena')
  for(const k of ['temperature','top_p','tool_choice','tools'])expect(b).not.toHaveProperty(k)
  expect(b.messages).toHaveLength(1);expect(b.messages[0].role).toBe('user')
  expect(b.messages[0].content).toContain('Titolare: ciao');expect(b.messages[0].content).not.toContain('vecchio');expect(b.messages[0].content).toContain('aumenta tutti i primi')})
 it('parseHaikuIntent: schede valide e incoerenti',()=>{
  expect(body(parseHaikuIntent(card({kind:'pdf',menu:'Menu Cena'}),'x',S))).toEqual({kind:'pdf',menu:{id:CENA}})
  expect(body(parseHaikuIntent(card({kind:'clear',menu:'pranzo',all_sections:true}),'x',S))).toEqual({kind:'clear',menu:{id:GIORNO},sections:'all'})
  expect(body(parseHaikuIntent(card({kind:'list',menu:null,lists:[{section:'Primi',names:['Carbonara']}],replace:true}),'x',S))).toEqual({kind:'list',menu:null,lists:[{section:'Primi',names:['Carbonara']}],replace:true,guessed:true})
  expect(body(parseHaikuIntent(card({kind:'pdf',menus:['Menu Giorno','Menu Cena']}),'x',S))).toEqual({kind:'pdf',menu:{ids:[GIORNO,CENA]}})
  expect(body(parseHaikuIntent(card({kind:'delete_menu',menu:'Menu Cena'}),'x',S))).toEqual({kind:'delete_menu',menu:{id:CENA}})
  expect(body(parseHaikuIntent(card({kind:'all'}),'x',S))).toEqual({kind:'all'})
  expect(body(parseHaikuIntent(card({kind:'correction',phrase:'a e b e c',how:'split',n:3}),'x',S))).toEqual({kind:'correction',phrase:'a e b e c',how:'split',n:3})
  expect(parseHaikuIntent(card({kind:'swap',out:[],in:['x']}),'x',S)).toBeNull()
  expect(parseHaikuIntent(card({kind:'number',n:0}),'x',S)).toBeNull()
  expect(parseHaikuIntent(card({kind:'boh'}),'x',S)).toBeNull()
  expect(parseHaikuIntent(card({kind:'yes',confidence:3}),'x',S)).toBeNull()
  expect(parseHaikuIntent(card({kind:'other'}),'testo',S)).toMatchObject({kind:'other',text:'testo',source:'haiku',confidence:0.95})})
 it('HaikuReader: risposta valida, 1 nuovo tentativo su 5xx, errori → other con confidence 0',async()=>{
  const calls:any[]=[];let n=0
  const r1=new HaikuReader({key:'k',sleep:async()=>{},fetch:async(u,i)=>{calls.push(JSON.parse(String(i.body)));return ++n===1?new Response('x',{status:529}):ok(card({kind:'remove',names:['lasagna'],confidence:0.9}))}})
  expect(body(await r1.read('via la lasagna',S,IDLE))).toEqual({kind:'remove',menu:null,names:['lasagna']});expect(calls).toHaveLength(2)
  const bad=async(f:HaikuReaderFetch)=>{const r=await new HaikuReader({key:'k',sleep:async()=>{},fetch:f}).read('boh',S,IDLE);expect(r).toEqual({kind:'other',text:'boh',confidence:0,source:'haiku'})}
  await bad(async()=>new Response('x',{status:500}))
  await bad(async()=>new Response('x',{status:400}))
  await bad(async()=>{const e=new Error('t');(e as any).name='TimeoutError';throw e})
  await bad(async()=>new Response(JSON.stringify({content:[{type:'text',text:'non json'}]}),{status:200}))
  await bad(async()=>ok(card({kind:'list',lists:[]})))
  expect(await new HaikuReader({key:''}).read('x',S,IDLE)).toMatchObject({kind:'other',confidence:0})})
 it('RulesThenHaikuReader: Haiku solo se le regole tornano null',async()=>{
  const seen:string[]=[];const h:Reader={read:async t=>{seen.push(t);return{kind:'other',text:t,confidence:0.5,source:'haiku'}}}
  const r=new RulesThenHaikuReader(h)
  expect((await r.read('Svuota menù pranzo',S,IDLE)).source).toBe('rules');expect(seen).toEqual([])
  expect((await r.read('fai lo sconto sui primi',S,IDLE)).source).toBe('haiku');expect(seen).toEqual(['fai lo sconto sui primi'])}) // 08/11: frase da Haiku cambiata (la vecchia ora la leggono le regole)
 it('FakeReader: regole → mappa (frase normalizzata) → other',async()=>{
  const f=new FakeReader({'Fai lo sconto sui primi!':{kind:'other',text:'aumento'}}) // 08/11: frase da Haiku cambiata
  expect((await f.read('Mandami pdf',S,IDLE)).source).toBe('rules')
  expect(await f.read('fai lo sconto sui primi',S,IDLE)).toMatchObject({kind:'other',text:'aumento',source:'haiku'})
  expect(await f.read('quanto costa il wifi',S,IDLE)).toMatchObject({kind:'other',text:'quanto costa il wifi',source:'haiku'})
  expect(f.calls).toEqual(['fai lo sconto sui primi','quanto costa il wifi'])
  const g=new FakeReader(t=>/carbonara/.test(t)?{kind:'remove',menu:null,names:['carbonara'],confidence:0.85}:null)
  expect(await g.read('quella carbonara via dai',S,IDLE)).toMatchObject({kind:'remove',confidence:0.85,source:'haiku'})})
})
type HaikuReaderFetch=(url:string,init:RequestInit)=>Promise<Response>

// ---------------- decisioni SPEC §7 (30/10 notte) ----------------
const NAT={...S,menus:[...S.menus,{id:'m-nat',name:'Menu Cena di Natale',pricing:'fisso' as const,formulas:[]}],sections:[...S.sections,{id:'s-nat',name:'Primi',menu:'Menu Cena di Natale'},{id:'s-cl',name:'Classiche',menu:'Alla carta'}]}
describe('SPEC §7',()=>{
 it('restore: solo col nome',()=>{
  expectRead('rimetti la carbonara',{kind:'restore',menu:null,names:['carbonara']})
  expectRead('metti di nuovo le scaloppine al vino bianco',{kind:'restore',menu:null,names:['scaloppine al vino bianco']})
  expectRead('nel menu cena rimetti impepata di cozze e nodino alla griglia',{kind:'restore',menu:{id:CENA},names:['impepata di cozze','nodino alla griglia']})
  expectRead('rimettila',null);expectRead('rimettilo',null)})
 it('clear.keep: «tutto tranne X»',()=>{
  expectRead('togli tutto tranne la carbonara, la lasagna',{kind:'clear',menu:null,sections:'all',keep:['carbonara','lasagna']})
  expectRead('svuota il menu tranne la carbonara',{kind:'clear',menu:null,sections:'all',keep:['carbonara']})
  expectRead('svuota il menu cena tranne impepata di cozze e nodino alla griglia',{kind:'clear',menu:{id:CENA},sections:'all',keep:['impepata di cozze','nodino alla griglia']})
  expectRead('togli tutti i secondi del menu cena tranne il nodino alla griglia',{kind:'clear',menu:{id:CENA},sections:['Secondi'],keep:['nodino alla griglia']})})
 it('availability.menu',()=>{
  expectRead('le scaloppine del menu sera sono finite',{kind:'availability',name:'scaloppine',available:false,menu:{id:CENA}})
  expectRead('la carbonara è finita',{kind:'availability',name:'carbonara',available:false})})
 it('proposta aperta: «il resto resta uguale» = sì, «sono contorni» = sposta la proposta',()=>{
  const st:State={kind:'propose',menuId:CENA,lists:[{secId:'x',names:['Coppa']}],clearIds:[],doubts:[]}
  for(const t of ['il resto resta uguale','gli altri restano così','gli altri restano uguali','le altre restano come prima','basta così','va bene così'])expectRead(t,{kind:'yes'},st)
  // §7.27: la parola della portata da sola non sposta la proposta
  expectRead('Contorni',{kind:'other',text:'Contorni'},st);expectRead('nei contorni',{kind:'other',text:'nei contorni'},st)
  expectRead('sono contorni',{kind:'list',menu:null,lists:[{section:'Contorni',names:[]}],replace:false},st)
  expectRead('vanno nei contorni',{kind:'list',menu:null,lists:[{section:'Contorni',names:[]}],replace:false},st)
  expectRead('mettili nei secondi',{kind:'list',menu:null,lists:[{section:'Secondi',names:[]}],replace:false},st)
  expectRead('I secondi sono tagliata, orata',{kind:'list',menu:null,lists:[{section:'Secondi',names:['tagliata','orata']}],replace:true},st)
  expectRead('il resto resta uguale',null)})
 it('PDF senza Menu: «MENU», «stampa», «vorrei il menu», «mi serve il menu»',()=>{
  for(const t of ['MENU','stampa','vorrei il menu','mi serve il menu'])expectRead(t,{kind:'pdf',menu:null})
  expectRead('vorrei il menu cena',{kind:'pdf',menu:{id:CENA}})})
 it('swap anche con la portata davanti, e col piatto non in carta',()=>{
  expectRead('nei contorni sostituisci le carote con le zucchine',{kind:'swap',menu:null,out:['carote'],in:['Zucchine']})
  expectRead('cambia le carote prezzemolate con le zucchine',{kind:'swap',menu:null,out:['carote prezzemolate'],in:['Zucchine']})
  expectRead('al posto delle carote metti zucchine',{kind:'swap',menu:null,out:['carote'],in:['Zucchine']})
  expectRead('togli lasagna metti rigatoni',{kind:'swap',menu:null,out:['lasagna'],in:['Rigatoni']})})
 it('frasi composte: svuota + inserisci, «togli tutto e metti solo»',()=>{
  expectRead('svuota i primi e inserisci carbonara, lasagna',{kind:'list',menu:null,lists:[{section:'Primi',names:['carbonara','lasagna']}],replace:true})
  expectRead('togli tutto dal menu cena e metti solo carbonara, tagliata',{kind:'list',menu:{id:CENA},lists:[{section:'Primi',names:['carbonara']},{section:'Secondi',names:['tagliata']},{section:'Contorni',names:[]}],replace:true})})
 it('prezzi dentro gli elenchi restano nel nome',()=>{
  expect(body(readRules('nelle classiche la boscaiola a 9',NAT,IDLE))).toEqual({kind:'list',menu:null,lists:[{section:'Classiche',names:['boscaiola a 9']}],replace:false})
  expectRead('aggiungi gnocchi al ragù in menu pranzo a 10',{kind:'list',menu:{id:GIORNO},lists:[{section:'',names:['gnocchi al ragù a 10']}],replace:false})
  expectRead('nei secondi metti tagliata a 15',{kind:'list',menu:null,lists:[{section:'Secondi',names:['tagliata a 15']}],replace:false})})
 it('«cambiamo il menu cena di stasera» senza piatti → other (guida fissa)',()=>{
  for(const t of ['cambiamo il menu cena di stasera','modifichiamo il menu pranzo'])expectRead(t,{kind:'other',text:t})})
 it('nomi di Menu annidati: il più lungo solo se detto per intero',()=>{
  const r=(t:string)=>body(readRules(t,NAT,IDLE))
  expect(r('mandami il menu cena')).toEqual({kind:'pdf',menu:{id:CENA}})
  expect(r('mandami il menu cena di natale')).toEqual({kind:'pdf',menu:{id:'m-nat'}})
  expect(pickMenu('svuota il menu cena',NAT.menus)).toEqual({id:CENA})
  expect(pickMenu('svuota il menu cena di natale',NAT.menus)).toEqual({id:'m-nat'})})
 it('haiku: restore, keep, availability.menu',()=>{
  expect(body(parseHaikuIntent(card({kind:'restore',names:['carbonara']}),'x',S))).toEqual({kind:'restore',menu:null,names:['carbonara']})
  expect(body(parseHaikuIntent(card({kind:'clear',menu:'Menu Cena',all_sections:true,keep:['Nodino alla griglia']}),'x',S))).toEqual({kind:'clear',menu:{id:CENA},sections:'all',keep:['Nodino alla griglia']})
  expect(body(parseHaikuIntent(card({kind:'availability',name:'scaloppine',available:false,menu:'sera'}),'x',S))).toEqual({kind:'availability',name:'scaloppine',available:false,menu:{id:CENA}})})
})

describe('revisione indipendente (difetti 6, 7, 9, 10, 12)',()=>{
 it('6: con names_ctx o propose+ctxSec un elenco SENZA verbo né virgole è un list (sottomenu del contesto)',()=>{
  const t='Merluzzo in umido Cotoletta di nodino lonza alla griglia con rucola e pomodori',sec=S.sections.find(x=>x.menu==='Menu Giorno'&&x.name==='Secondi')!.id
  for(const st of [{kind:'names_ctx',menuId:GIORNO,secId:sec},{kind:'propose',menuId:GIORNO,lists:[{secId:'c',names:['Carote']}],clearIds:[],doubts:[],ctxSec:sec}] as State[]){
   const r=read(t,st) as any;expect(r?.kind,JSON.stringify(st)).toBe('list');expect(r.lists[0].section).toBe('');expect(r.guessed).toBe(true)
   expect(r.lists[0].names.join(' | ')).toBe('Merluzzo in umido | Cotoletta di nodino | lonza alla griglia con rucola e pomodori')}
  expectRead(t,null)})
 it('7: ask_menu in modalità eliminazione: «svuota» → clear, «elimina/eliminalo/sì elimina» → delete_menu',()=>{
  const st:State={kind:'ask_menu',text:JSON.stringify({v2:1,intent:{kind:'delete_menu',menu:{id:CENA},confidence:1,source:'rules'},prev:null,mode:'delete_menu'}),options:[CENA]}
  for(const t of ['svuota','Svuota','sì svuota','svuotalo'])expectRead(t,{kind:'clear',menu:{id:CENA},sections:'all'},st)
  for(const t of ['elimina','eliminalo','sì elimina','Elimina definitivamente','cancellalo'])expectRead(t,{kind:'delete_menu',menu:{id:CENA}},st)
  expectRead('sì',{kind:'yes'},st);expectRead('no',{kind:'no'},st)})
 it('10: prezzo con preposizioni di sottomenu o pronomi nel nome → null',()=>{
  for(const t of ['nei contorni del menu giorno, mettila a 5 euro','mettila a 5 euro','portala a 6','fallo a 7 euro'])expectRead(t,null)
  expectRead('Porta il tiramisu a 6 euro',{kind:'price',name:'tiramisu',price:6,menu:null})})
 it('12: ask_menu conta le posizioni su state.options (anche se un Menu manca)',()=>{
  const st:State={kind:'ask_menu',text:'{}',options:['sparito',GIORNO,CENA]}
  expectRead('cena',{kind:'number',n:3},st);expectRead('pranzo',{kind:'number',n:2},st)
  const sp:State={kind:'ask_pdf',options:['sparito',CENA]};expectRead('2',{kind:'pdf',menu:{id:CENA}},sp)})
})

describe('difetto 8: il sottomenu dello stato guida la divisione',()=>{
 it('«Inserisci cavolfiore gratinato broccoli lessi peperoni fritti con aglio» nei Contorni (names_ctx): 3 piatti o un dubbio, mai 2',()=>{
  const sec=S.sections.find(x=>x.menu==='Menu Giorno'&&x.name==='Contorni')!.id
  for(const st of [{kind:'names_ctx',menuId:GIORNO,secId:sec},{kind:'propose',menuId:GIORNO,lists:[{secId:'p',names:['Carbonara']}],clearIds:[],doubts:[],ctxSec:sec}] as State[]){
   const r=read('Inserisci cavolfiore gratinato broccoli lessi peperoni fritti con aglio',st) as any
   expect(r?.kind).toBe('list');const l=r.lists[0];expect(l.section).toBe('')
   const pieces=l.names.length+(l.doubts?.length??0)
   if(!l.doubts?.length)expect(l.names).toEqual(['cavolfiore gratinato','broccoli lessi','peperoni fritti con aglio'])
   else expect(pieces).not.toBe(2)}})
})

describe('residui del corpus (lettore)',()=>{
 const PIZ:Snapshot={menus:[{id:'mp',name:'MENÙ',pricing:'carta',formulas:[]}],sections:[{id:'s1',name:'Antipasti',menu:'MENÙ'},{id:'s2',name:'La Special',menu:'MENÙ'},{id:'s3',name:'Le Classiche',menu:'MENÙ'}],
  items:[{id:'i1',name:'ZUCCA MATTA',price:17,available:true,hidden:false,menu:'MENÙ',sectionId:'s2'},{id:'i2',name:'MARGHERITA',price:7,available:true,hidden:false,menu:'MENÙ',sectionId:'s3'}],history:[],now:S.now,lexicon:null}
 it('RL4: «rimettilo» = il piatto tolto per ultimo; «rimetti whisky a 6» = restore col prezzo nel nome',()=>{
  const h:Snapshot={...S,recent:{removed:[{name:'Whisky',secId:'s',menuId:'m',price:5}],created:[],at:S.now-60_000}}
  expect(body(readRules('rimettilo',h,IDLE))).toEqual({kind:'restore',menu:null,names:['Whisky']})
  expect(body(readRules('rimetti whisky a 6',h,IDLE))).toEqual({kind:'restore',menu:null,names:['Whisky a 6']})
  // il testo delle risposte del bot non conta: solo snap.recent (e scade in 10 minuti)
  expect(readRules('rimettilo',{...S,history:[{role:'bot',text:'Tolto: *Whisky*.',at:S.now-1000}]},IDLE)).toBeNull()
  expect(readRules('rimettilo',{...h,recent:{...h.recent!,at:S.now-11*60_000}},IDLE)).toBeNull()
  expect(readRules('rimettilo',h,{kind:'ask_dish',text:'x',word:'w',options:[],forced:{}})).toBeNull()
  expectRead('rimetti whisky a 6',{kind:'restore',menu:null,names:['whisky a 6']})})
 it('RL8: sottomenu della carta con l\'articolo («Le Classiche», «La Special»)',()=>{
  expect(body(readRules('aggiungi nelle classiche la boscaiola a 9',PIZ,IDLE))).toEqual({kind:'list',menu:null,lists:[{section:'Le Classiche',names:['boscaiola a 9']}],replace:false})
  expect(body(readRules('aggiungi nella special la zucca piccante a 15',PIZ,IDLE))).toEqual({kind:'list',menu:null,lists:[{section:'La Special',names:['zucca piccante a 15']}],replace:false})})
 it('R2: «fagiolini e patate insieme» col dubbio aperto = join',()=>{
  const st:State={kind:'propose',menuId:GIORNO,lists:[{secId:'c',names:['Fagiolini e patate']}],clearIds:[],doubts:[{secId:'c',one:'Fagiolini e patate',parts:['Fagiolini','Patate']}]}
  expectRead('fagiolini e patate insieme',{kind:'join'},st);expectRead('fagiolini e patate separati',{kind:'split'},st);expectRead('fagiolini e patate sono due',{kind:'number',n:2},st)})
 it('R3/R5: «anche» = aggiunta, «al posto del nodino la tagliata», «le carote no»',()=>{
  expectRead('i contorni anche zucchine trifolate',{kind:'list',menu:null,lists:[{section:'Contorni',names:['zucchine trifolate']}],replace:false})
  expectRead('nei secondi al posto del nodino la tagliata',{kind:'swap',menu:null,out:['nodino'],in:['Tagliata']})
  expectRead('nei contorni le carote no',{kind:'remove',menu:null,names:['carote']})
  expectRead('ok no',{kind:'no'})})
 it('SO: «con» giusto, Menu dal prezzo, più sostituzioni, refuso del pasto',()=>{
  expectRead('sostituisci orecchiette con zucca con gnocchi al pomodoro',{kind:'swap',menu:null,out:['orecchiette'],in:['Zucca con gnocchi al pomodoro']}) // senza le orecchiette in carta: il primo «con»
  const sn={...S,items:[...S.items,{id:'oz',name:'Orecchiette con zucca',price:0,available:true,hidden:false,menu:'Menu Giorno',sectionId:S.sections[0]!.id}]}
  expect(body(readRules('sostituisci orecchiette con zucca con gnocchi al pomodoro',sn,IDLE))).toEqual({kind:'swap',menu:null,out:['orecchiette con zucca'],in:['Gnocchi al pomodoro']})
  expectRead('da 12 togli spinaci metti insalata',{kind:'swap',menu:{id:GIORNO},out:['spinaci'],in:['Insalata']})
  expectRead('x pranzo togli cotoletta metti polpette  contorni togli spinaci metti fagiolini',{kind:'swap',menu:{id:GIORNO},out:['cotoletta','spinaci'],in:['Polpette','Fagiolini']})
  expectRead('pranzzo togli strozzapreti metti pasta e fagioli',{kind:'swap',menu:{id:GIORNO},out:['strozzapreti'],in:['Pasta e fagioli']})})
 it('SV: «come secondo metti …», «nei primi inserisci» senza piatti',()=>{
  expectRead('come secondo metti orata al forno',{kind:'list',menu:null,lists:[{section:'Secondi',names:['orata al forno']}],replace:false})
  expectRead('nei primi inserisci',{kind:'list',menu:null,lists:[{section:'Primi',names:[]}],replace:false})
  expectRead('come faccio a inserire i dolci',null)})
 it('LU-7d: «no sono 3: a, b, c» con la proposta aperta = l\'elenco giusto per quel sottomenu',()=>{
  const sec=S.sections.find(x=>x.menu==='Menu Cena'&&x.name==='Primi')!.id,st:State={kind:'propose',menuId:CENA,lists:[{secId:sec,names:['Pasta al pesto','Rigatoni al sugo']}],clearIds:[],doubts:[]}
  expectRead('no sono 3: pasta al pesto, rigatoni, sugo',{kind:'list',menu:{id:CENA},lists:[{section:'Primi',names:['pasta al pesto','rigatoni','sugo']}],replace:true},st)})
 it('§7.5: svuota il Menu e nei primi inserisci … = sostituzione di tutto il Menu',()=>{
  expectRead('svuota il menu cena e nei primi inserisci carbonara e lasagne',{kind:'list',menu:{id:CENA},lists:[{section:'Primi',names:['carbonara','lasagne']},{section:'Secondi',names:[]},{section:'Contorni',names:[]}],replace:true})
  expectRead('togli tutti i piatti del pranzo, poi nei primi metti pasta al pomodoro e nei secondi polpette al sugo',{kind:'list',menu:{id:GIORNO},lists:[{section:'Primi',names:['pasta al pomodoro']},{section:'Secondi',names:['polpette al sugo']},{section:'Contorni',names:[]}],replace:true})})
 it('SB-K2: «oggi …» = alias giorno',()=>{
  const one={...S,menus:S.menus.filter(m=>m.name!=='Menu Giorno')}
  expect(pickMenu('oggi primi carbonara',one.menus)).toEqual({alias:'giorno'})
  expectRead('oggi primi carbonara e pasta e fagioli',{kind:'list',menu:{alias:'giorno'},lists:[{section:'Primi',names:['carbonara','pasta e fagioli']}],replace:true})})
})

describe('seconda revisione (§7.25–27)',()=>{
 it('swap: il piatto nuovo diviso come un elenco; coda «nei secondi» = sottomenu; dubbio → guessed',()=>{
  expectRead('togli la lasagna metti la gricia, le lasagne',{kind:'swap',menu:null,out:['lasagna'],in:['Gricia','Lasagne']})
  expectRead('togli il nodino alla griglia metti le polpette nei secondi',{kind:'swap',menu:null,out:['nodino alla griglia'],in:['Polpette']})
  const r=read('togli il nodino alla griglia metti la gricia e le lasagne') as any
  expect(r.kind).toBe('swap');expect(r.out).toEqual(['nodino alla griglia'])
  if(r.in.length===1)expect(r.guessed).toBe(true);else expect(r.in).toEqual(['Gricia','Lasagne'])
  expectRead('menu cena togli fagiolini metti tagliatelle al ragù',{kind:'swap',menu:{id:CENA},out:['fagiolini'],in:['Tagliatelle al ragù']})})
 it('elenco senza verbo né virgole nel contesto: sempre guessed; chiacchiere → other',()=>{
  const sec=S.sections.find(x=>x.menu==='Menu Cena'&&x.name==='Secondi')!.id,st:State={kind:'names_ctx',menuId:CENA,secId:sec}
  for(const t of ['il pesce lo decido dopo','la pasta la fa mia madre','carbonara come ieri'])expectRead(t,{kind:'other',text:t},st)
  const r=read('tagliata orata al forno',st) as any;expect(r.kind).toBe('list');expect(r.guessed).toBe(true)
  const c=read('tagliata, orata al forno',st) as any;expect(c.kind).toBe('list');expect(c.guessed).toBeUndefined()})
 it('haiku: Menu sconosciuto = scheda non valida; prompt: «sì ma…» non è yes',()=>{
  expect(parseHaikuIntent(card({kind:'pdf',menu:'Menu Brunch'}),'x',S)).toBeNull()
  expect(parseHaikuIntent(card({kind:'remove',menu:'Menu Brunch',names:['x']}),'x',S)).toBeNull()
  expect(body(parseHaikuIntent(card({kind:'pdf',menu:null}),'x',S))).toEqual({kind:'pdf',menu:null})
  const b=haikuRequestBody('sì ma togli la coppa',S,IDLE) as any;expect(b.system[0].text).toMatch(/«sì ma togli…»/)})
})

describe('dal vivo QA v211: nomi che la lista di parole non conosce',()=>{
 it.each([
  ['I contorni sono cardi e cime, spinaci lessi',null,['spinaci lessi'],'cardi e cime',['cardi','cime']],
  ['I contorni sono verza e cavolo nero, piselli in umido',null,['piselli in umido'],'verza e cavolo nero',['verza','cavolo nero']],
  ['stasera a cena contorni cicoria e broccoletti, piselli in umido','CENA',['piselli in umido'],'cicoria e broccoletti',['cicoria','broccoletti']],
 ] as const)('%s',(t,m,names,one,parts)=>{
  const r=read(t) as any;expect(r?.kind,t).toBe('list');expect(r.replace).toBe(true);expect(r.menu).toEqual(m?{id:CENA}:null)
  expect(r.lists).toHaveLength(1);expect(r.lists[0].section).toBe('Contorni');expect(r.lists[0].names).toEqual(names)
  expect(r.lists[0].doubts.map((d:any)=>[d.one,d.parts])).toEqual([[one,parts]])})
 it('nomi sconosciuti con le virgole o col verbo: list',()=>{
  expectRead('inserisci cardi gratinati, puntarelle',{kind:'list',menu:null,lists:[{section:'',names:['cardi gratinati','puntarelle']}],replace:false})
  expectRead('contorni: puntarelle, catalogna ripassata',{kind:'list',menu:null,lists:[{section:'Contorni',names:['puntarelle','catalogna ripassata']}],replace:true})})
 it('i giudizi e le chiacchiere restano other / null',()=>{
  for(const t of ['i contorni sono buoni','i secondi costano 15','i contorni sono quattro','sono perfetti'])expectRead(t,{kind:'other',text:t})
  const sec=S.sections.find(x=>x.menu==='Menu Cena'&&x.name==='Secondi')!.id
  expectRead('il pesce lo decido dopo',{kind:'other',text:'il pesce lo decido dopo'},{kind:'names_ctx',menuId:CENA,secId:sec})
  expect(read('il pesce lo decido dopo')?.kind??null).not.toBe('list')
  // §7.26: senza verbo né virgole dal contesto vale ancora «ogni nome è cibo»
  expect(read('zxqwe plorf',{kind:'names_ctx',menuId:CENA,secId:sec})?.kind??null).not.toBe('list')})
})

describe('v213 dal vivo: niente attese inutili',()=>{
 it('RulesThenHaiku: un Intent delle regole (anche other) non chiama Haiku; «Contorni» da solo = other',async()=>{
  let calls=0;const h:Reader={read:async t=>{calls++;return{kind:'other',text:t,confidence:0,source:'haiku'}}},r=new RulesThenHaikuReader(h)
  for(const t of ['Contorni','i secondi','Menù cena','Sì'])expect((await r.read(t,S,IDLE)).source,t).toBe('rules')
  expect(calls).toBe(0)})
 it('HaikuReader senza chiave: onError + fallimento contato dal meter, nessuna rete',async()=>{
  const errs:string[]=[],meter:any[]=[];let fetched=0
  const r=await new HaikuReader({key:'',meter:(e:any)=>{meter.push(e)},onError:x=>{errs.push(x)},fetch:async()=>{fetched++;return ok(card({}))}}).read('boh',S,IDLE)
  expect(r).toMatchObject({kind:'other',confidence:0});expect(errs).toEqual(['no_key']);expect(meter).toHaveLength(1);expect(meter[0]).toMatchObject({prompt:0,completion:0});expect(fetched).toBe(0)})
 it('il timer del timeout si pulisce quando arriva la risposta; scade se non arriva',async()=>{
  vi.useFakeTimers()
  try{const r=await new HaikuReader({key:'k',fetch:async()=>ok(card({kind:'yes'}))}).read('va',S,IDLE);expect(r.kind).toBe('yes');expect(vi.getTimerCount()).toBe(0)
   const errs:string[]=[]
   const p=new HaikuReader({key:'k',timeoutMs:6000,onError:x=>{errs.push(x)},fetch:(_u,i)=>new Promise((_,rej)=>i.signal!.addEventListener('abort',()=>rej(i.signal!.reason)))}).read('boh',S,IDLE)
   await vi.advanceTimersByTimeAsync(6000);expect(await p).toMatchObject({kind:'other',confidence:0});expect(errs).toEqual(['timeout']);expect(vi.getTimerCount()).toBe(0)}
  finally{vi.useRealTimers()}})
})

describe('chiacchiere senza niente in sospeso → other dalle regole',()=>{
 const PROP:State={kind:'propose',menuId:CENA,lists:[{secId:'x',names:['Coppa']}],clearIds:[],doubts:[]}
 it.each(['ciao','Buongiorno','buonasera','grazie','grazie mille','ok','perfetto','va bene','Tutti','Me','in che senso','mi capisci ora?','come funzioni?'])('%s',t=>{
  const r=read(t);expect(r).toMatchObject({kind:'other',text:t,confidence:1,source:'rules'})})
 it('con una proposta o una domanda aperta restano le regole di prima',()=>{
  for(const t of ['ok','perfetto','va bene','ok va bene'])expectRead(t,{kind:'yes'},PROP)
  expectRead('Tutti',{kind:'pdf',menu:{ids:[GIORNO,CENA]}},{kind:'ask_pdf',options:[GIORNO,CENA]})
  expectRead('Tutti',{kind:'all'},{kind:'ask_menu',text:'{}',options:[GIORNO,CENA]})
  expectRead('No',{kind:'no'});expectRead('Sì',{kind:'yes'})})
})

describe('rifiniture «alla Luisa»',()=>{
 it('parole in testa scartate prima delle regole',()=>{
  expectRead('anzi togli la tagliata',{kind:'remove',menu:null,names:['tagliata']})
  expectRead('scusa, nei primi metti carbonara, lasagne',{kind:'list',menu:null,lists:[{section:'Primi',names:['carbonara','lasagne']}],replace:false})
  expectRead('ah aspetta mandami il menu cena',{kind:'pdf',menu:{id:CENA}})
  expectRead('no',{kind:'no'});expectRead('anzi no',{kind:'no'});expectRead('no annulla',{kind:'undo'})
  const sec=S.sections.find(x=>x.menu==='Menu Cena'&&x.name==='Primi')!.id,st:State={kind:'propose',menuId:CENA,lists:[{secId:sec,names:['Pasta al pesto']}],clearIds:[],doubts:[]}
  expectRead('no sono 3: pasta al pesto, rigatoni, sugo',{kind:'list',menu:{id:CENA},lists:[{section:'Primi',names:['pasta al pesto','rigatoni','sugo']}],replace:true},st)})
 it('attese senza niente in sospeso o con names_ctx → other',()=>{
  const ctx:State={kind:'names_ctx',menuId:CENA,secId:'s'}
  for(const t of ['un attimo','un momento','aspetta','arrivo','ora te li mando','adesso te li scrivo','dopo','ci penso']){expect(read(t),t).toMatchObject({kind:'other',text:t,confidence:1,source:'rules'});expect(read(t,ctx),t).toMatchObject({kind:'other',text:t})}})
})

describe('SPEC §7.29–33',()=>{
 it('§7.30 elenco di soli piatti senza portata né virgole dopo lo svuota del Menu intero = proposta',()=>{
  const H:Snapshot={...S,history:[{role:'owner',text:'svuota il menu pranzo',at:S.now-30_000},{role:'bot',text:'ok',at:S.now-29_000}]}
  const r=readRules('lasagna al forno risotto ai funghi cotoletta alla milanese pollo arrosto patate al forno insalata',H,IDLE) as any
  expect(r.kind).toBe('list');expect(r.guessed).toBe(true);expect(r.replace).toBe(false);expect(r.lists.every((l:any)=>l.section==='')).toBe(true)
  expect(r.lists[0].names).toEqual(['lasagna al forno','risotto ai funghi','cotoletta alla milanese','pollo arrosto','patate al forno','insalata'])
  expect(readRules('il pesce lo decido dopo',H,IDLE)?.kind).toBe('other')
  expect(readRules('lasagna al forno risotto ai funghi',{...S,history:[]},IDLE)).toBeNull()})
 it('§7.31 move_recent',()=>{
  expectRead('no erano i primi',{kind:'move_recent',section:'Primi'});expectRead('erano secondi',{kind:'move_recent',section:'Secondi'})
  expectRead('sono primi non secondi',{kind:'move_recent',section:'Primi'})
  expectRead('no scusa era il menu pranzo',{kind:'move_recent',menu:{id:GIORNO}});expectRead('era il menu cena',{kind:'move_recent',menu:{id:CENA}})
  expectRead('li ho messi nel menu sbagliato, era il pranzo',{kind:'move_recent',menu:{id:GIORNO}})})
 it('§7.32 ask_info',()=>{
  expectRead("c'è la carbonara?",{kind:'ask_info',what:'presence',name:'carbonara',menu:null})
  expectRead('avete il tiramisù?',{kind:'ask_info',what:'presence',name:'tiramisù',menu:null})
  expectRead("c'è ancora la coppa a pranzo?",{kind:'ask_info',what:'presence',name:'coppa',menu:{id:GIORNO}})
  expectRead('quanto costa il menu pranzo?',{kind:'ask_info',what:'formulas',menu:{id:GIORNO}})
  expectRead('quali sono i prezzi del menu giorno',{kind:'ask_info',what:'formulas',menu:{id:GIORNO}})
  expectRead('quanto viene il completo',{kind:'ask_info',what:'formulas',menu:null})
  expectRead("cosa c'è nei primi?",{kind:'ask_info',what:'section',section:'Primi',menu:null})
  expectRead('quali sono i secondi di stasera',{kind:'ask_info',what:'section',section:'Secondi',menu:{id:CENA}})})
 it('§7.33 formula_price; un piatto col prezzo resta price',()=>{
  expectRead('metti il menu pranzo a 15 euro',{kind:'formula_price',menu:{id:GIORNO},formula:null,price:15})
  expectRead('il completo a 13',{kind:'formula_price',menu:null,formula:'Completo',price:13})
  expectRead('solo primo a 10',{kind:'formula_price',menu:null,formula:'Solo primo',price:10})
  expectRead('il menu giorno costa 14',{kind:'formula_price',menu:{id:GIORNO},formula:null,price:14})
  expectRead('nel menu pranzo la carbonara a 12',{kind:'price',name:'carbonara',price:12,menu:{id:GIORNO}})})
 it('§7.38 prezzo non detto → formula_price price 0; «tutti» → formula *; stato ask_formula_price; Haiku price null',()=>{
  expectRead('voglio cambiare i prezzi del menu pranzo',{kind:'formula_price',menu:{id:GIORNO},formula:null,price:0})
  expectRead('cambia il prezzo del menu giorno',{kind:'formula_price',menu:{id:GIORNO},formula:null,price:0})
  expectRead('il prezzo del menu pranzo',{kind:'formula_price',menu:{id:GIORNO},formula:null,price:0})
  expectRead('vorrei cambiare i prezzi del menù pranzo',{kind:'formula_price',menu:{id:GIORNO},formula:null,price:0})
  expectRead('voglio cambiare il completo',{kind:'formula_price',menu:null,formula:'Completo',price:0})
  expectRead('cambiare il prezzo del completo del menu cena',{kind:'formula_price',menu:{id:CENA},formula:'Completo',price:0})
  expectRead('cambia tutti i prezzi del menu pranzo',{kind:'formula_price',menu:{id:GIORNO},formula:'*',price:0})
  expectRead('quali sono i prezzi del menu giorno',{kind:'ask_info',what:'formulas',menu:{id:GIORNO}})
  expect(read('cambia il menu pranzo')?.kind).not.toBe('formula_price');expect(read('nel menu pranzo la carbonara')?.kind).not.toBe('formula_price')
  const st:State={kind:'ask_formula_price',menuId:GIORNO,formula:'Completo'}
  expectRead('16',{kind:'formula_price',menu:{id:GIORNO},formula:'Completo',price:16},st);expectRead('16,50 euro',{kind:'formula_price',menu:{id:GIORNO},formula:'Completo',price:16.5},st)
  expect(body(parseHaikuIntent(card({kind:'formula_price',menu:'Menu Giorno',formula:null,price:null}),'x',S))).toEqual({kind:'formula_price',menu:{id:GIORNO},formula:null,price:0})})
 it('§7.29 «cancella/svuota tutto», «togli tutti i piatti» senza Menu = clear menu null',()=>{
  for(const t of ['cancella tutto','svuota tutto','togli tutti i piatti'])expectRead(t,{kind:'clear',menu:null,sections:'all'})
  expectRead('svuota menù pranzo',{kind:'clear',menu:{id:GIORNO},sections:'all'})})
 it('haiku: i tre kind nuovi',()=>{
  expect(body(parseHaikuIntent(card({kind:'move_recent',section:'Primi'}),'x',S))).toEqual({kind:'move_recent',section:'Primi'})
  expect(body(parseHaikuIntent(card({kind:'ask_info',what:'presence',name:'carbonara'}),'x',S))).toEqual({kind:'ask_info',what:'presence',name:'carbonara',menu:null})
  expect(body(parseHaikuIntent(card({kind:'formula_price',menu:'Menu Giorno',formula:'Completo',price:13}),'x',S))).toEqual({kind:'formula_price',menu:{id:GIORNO},formula:'Completo',price:13})
  expect(parseHaikuIntent(card({kind:'move_recent'}),'x',S)).toBeNull()
  const b=haikuRequestBody('x',S,IDLE) as any;expect(b.output_config.format.schema.properties.kind.enum).toEqual(expect.arrayContaining(['move_recent','ask_info','formula_price']))})
})

describe('rifiniture §7.29–33',()=>{
 it('«lasagne no, cannelloni» = swap da confermare; «menu da 12» resta il Menu; saluti con proposta aperta = other',()=>{
  expectRead('anzi lasagne no, cannelloni',{kind:'swap',menu:null,out:['lasagne'],in:['Cannelloni'],guessed:true})
  expectRead('menu da 12',{kind:'pdf',menu:{id:GIORNO}})
  const PROP:State={kind:'propose',menuId:CENA,lists:[{secId:'x',names:['Coppa']}],clearIds:[],doubts:[]}
  expectRead('grazie ciao',{kind:'other',text:'grazie ciao'},PROP);expectRead('ok',{kind:'yes'},PROP)})
})

describe('SPEC §7.34',()=>{
 it('ask_info recent',()=>{
  expectRead('quali piatti ho messo oggi?',{kind:'ask_info',what:'recent',menu:null})
  expectRead('cosa ho inserito?',{kind:'ask_info',what:'recent',menu:null})
  expectRead("cosa c'è oggi nel menu pranzo?",{kind:'ask_info',what:'menu',menu:{id:GIORNO}}) // 08/11 (brief v251 p.3): «cosa c'è nel menu» = il Menu intero, distinto da «cosa ho messo oggi»
  expectRead("cosa c'è nei primi?",{kind:'ask_info',what:'section',section:'Primi',menu:null})
  expect(body(parseHaikuIntent(card({kind:'ask_info',what:'recent',menu:'Menu Cena'}),'x',S))).toEqual({kind:'ask_info',what:'recent',menu:{id:CENA}})})
 it('«come ieri» e rinomina → other dalle regole',()=>{
  for(const t of ['rimetti come ieri','metti come ieri','come ieri','rinomina il menu cena','cambia nome al sottomenu contorni']){const r=read(t);expect(r,t).toMatchObject({kind:'other',text:t,source:'rules',confidence:1})}
  expect(read('voglio cambiare il nome del menu pranzo in Pranzo veloce')).toMatchObject({kind:'rename_group',from:'pranzo',to:'Pranzo veloce',scope:'menu'})}) // 08/11 (decisione Manuel): i Menu si rinominano anche dalla chat
 it('«metti la gricia nei secondi» resta list replace:false sui Secondi',()=>{
  expectRead('metti la gricia nei secondi',{kind:'list',menu:null,lists:[{section:'Secondi',names:['gricia']}],replace:false})})
})

describe('SPEC §7.35 as_written',()=>{
 const base={kind:'propose',menuId:CENA,lists:[{secId:'x',names:['Tagliatelle']}],clearIds:[],doubts:[]} as const
 const ORIG:State={...base,original:{Tagliatelle:'tagliatele'}} as State,NOORIG:State={...base} as State
 it.each(["così com'è",'cosi com e','lascia così','lascialo così',"scrivilo come l'ho scritto","va bene così com'è","no, come l'ho scritto io",'tienilo così'])('%s',t=>expectRead(t,{kind:'as_written'},ORIG))
 it('sì/ok/va bene restano yes; senza original niente as_written',()=>{
  for(const t of ['sì','ok','va bene'])expectRead(t,{kind:'yes'},ORIG)
  for(const t of ["così com'è",'lascia così'])expect(read(t,NOORIG)?.kind??null).not.toBe('as_written')
  expect(body(parseHaikuIntent(card({kind:'as_written'}),'x',S))).toEqual({kind:'as_written'})})
})

describe('03/11 vocali di Manuel: storpiature di Whisper sui comandi corti',()=>{
 it('«a nulla» = annulla, anche ripetuto o con «ti ho detto»',()=>{
  expectRead('A nulla',{kind:'undo'});expectRead('A nulla ti ho detto, A nulla',{kind:'undo'});expectRead('a nulla, annulla',{kind:'undo'})})
 it('«Mettimelo in un giorno a 16 e 90» = metti il menu giorno a 16,90',()=>{
  expect(body(readRules('Mettimelo in un giorno a 16 e 90',{...S,voice:true},IDLE))).toEqual({kind:'formula_price',menu:{id:GIORNO},formula:null,price:16.9}) // vocale: «16 e 90» = 16,90
  expect(read('affettato misto 12 e 14')?.kind).not.toBe('price') // scritto: resta com'è (revisione 04/11)
  expectRead('metti menù giorno 16.90',{kind:'formula_price',menu:{id:GIORNO},formula:null,price:16.9})})
 it('«in un giorno» senza prezzo e «2 e 3 piatti» non si toccano',()=>{
  expect(voiceFix('ci vediamo in un giorno')).toBe('ci vediamo in un giorno');expect(voiceFix('sono 2 e 3 piatti')).toBe('sono 2 e 3 piatti');expect(voiceFix('a 12 e 50 euro')).toBe('a 12,50 euro')})
})

describe('04/11 creazione di un Menu e visibilità ai clienti',()=>{
 it('«crea il menu di Natale con antipasti, primi, secondi e dolci a 45 euro»',()=>{
  expectRead('crea il menu di Natale con antipasti, primi, secondi e dolci a 45 euro',{kind:'create_menu',name:'Menu di Natale',sections:['Antipasti','Primi','Secondi','Dolci'],price:45,like:null})
  expectRead('nuovo menu che si chiama Cenone di Capodanno come il menu giorno',{kind:'create_menu',name:'Menu Cenone di Capodanno',sections:[],price:null,like:{id:GIORNO}})
  expectRead('fammi un nuovo menu San Valentino con antipasti, primi, secondi, dolci, prezzo fisso 55',{kind:'create_menu',name:'Menu San Valentino',sections:['Antipasti','Primi','Secondi','Dolci'],price:55,like:null})
  expectRead('crea il menu della festa',{kind:'create_menu',name:'Menu della Festa',sections:[],price:null,like:null})})
 it('le frasi di sempre non sono creazioni',()=>{
  expect(read('metti il menu giorno a 16.90')!.kind).toBe('formula_price');expect(read('fai il menu cena con tagliatelle, carbonara')?.kind).not.toBe('create_menu')
  expect(read('crea')?.kind).not.toBe('create_menu');expect(read('mettimi i primi del menu cena')?.kind).not.toBe('create_menu')})
 it('«pubblica / nascondi il menu cena»; «mostra il menu cena» solo se nascosto',()=>{
  expectRead('pubblica il menu cena',{kind:'menu_visible',menu:{id:CENA},value:true});expectRead('nascondi il menu cena',{kind:'menu_visible',menu:{id:CENA},value:false})
  expectRead('metti online il menu giorno',{kind:'menu_visible',menu:{id:GIORNO},value:true});expect(read('mostra il menu cena')?.kind).not.toBe('menu_visible')
  // revisione 04/11: «mostra(mi)/fai vedere il menu X» resta una richiesta al bot (PDF) anche se nascosto; pubblica solo con «ai clienti»
  const hidden={...S,menus:S.menus.map(m=>m.id===CENA?{...m,active:false}:m)};expect(readRules('mostra il menu cena',hidden,IDLE)?.kind).toBe('pdf');expect(readRules('mostrami il menu cena',hidden,IDLE)?.kind).toBe('pdf')
  expect(readRules('mostra il menu cena ai clienti',hidden,IDLE)?.kind).toBe('menu_visible');expect(readRules('fai vedere il menu cena',hidden,IDLE)?.kind).not.toBe('menu_visible')})
})
