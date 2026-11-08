// 08/11 sera — prove di Manuel a voce su Panuzza's (v3), 18:44–18:58: correzioni v251 (brief punti 1–12). Fixture: menu pubblicato prima delle prove.
// Dove la frase vera la leggeva il modello (Haiku), il piano del modello è finto (`FakePlanReader`) e il test controlla cosa fanno motore e route.
import {afterAll,describe,expect,it,vi} from 'vitest'
vi.hoisted(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-08T18:00:00Z'))})
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
import {readFileSync} from 'node:fs'
import {closeHarness} from '../eval/route-harness.js'
import {runConversation} from '../../apps/server/src/bot-v3/harness.js'
import {FakePlanReader} from '../../apps/server/src/bot-v3/haiku.js'
import {setTranslationEnqueue} from '../../apps/server/src/lib/menu-translation-queue.js'
import {mergeBotChange} from '../../apps/server/src/lib/menu-workspace-bot.js'
import {workspaceSchema} from '../../apps/server/src/lib/menu-workspace-contract.js'
afterAll(()=>closeHarness())
const panuzza=()=>JSON.parse(readFileSync(new URL('../fixtures/panuzza-pubblicato-0811.json',import.meta.url),'utf8'))
type Row={id:string,price:number,available:boolean,sec:string,tr:any}
const byName=(w:any)=>{const o:Record<string,Row>={};for(const m of w.menus)for(const s of m.sections)for(const i of s.items)o[i.name]={id:i.id,price:i.price,available:i.available!==false,sec:s.name,tr:i.translations};return o}
const V=(m:string)=>({voice:m})
const same=(a:any,b:any)=>JSON.stringify(a)===JSON.stringify(b)
const NO_INTERNAL=/si fa da solo|una parte del messaggio|riscrivimi il nome intero|Si fa dalla dashboard/

describe('1 · rinomina in linguaggio naturale (piatto, sottomenu) + traduzioni',()=>{
 it('a voce «Il triplo adesso si deve chiamare Smash Monster» → «Rinomino *Smash burger triplo* in *Smash Monster*?» → sì: stesso piatto, traduzioni del nome vecchio svuotate',async()=>{
  const r=await runConversation([V('Il triplo adesso si deve chiamare Smash Monster'),'sì'],panuzza())
  expect(r.replies[0]).toContain('Rinomino *Smash burger triplo*');expect(r.replies[0]).toContain('*Smash Monster*');expect(r.replies[0]).not.toMatch(/toglierlo|dashboard|Tagliata/)
  expect(same(r.menus[1],r.menus[0])).toBe(true)
  const b=byName(r.menus[0])['Smash burger triplo']!,a=byName(r.menus[2])['Smash Monster']!
  expect(a.id).toBe(b.id);expect(a.price).toBe(15);expect(byName(r.menus[2])['Smash burger triplo']).toBeUndefined()
  expect(b.tr.en.name).toBe('Triple smash burger');for(const l of Object.keys(b.tr)){expect(a.tr[l].name,l).toBe('');expect(a.tr[l].approved).toBe(b.tr[l].approved)}}) // rev. v251 M9: solo il nome tradotto si svuota
 // rev. v251 B2: con «chiama*» (vuol dire anche telefonare) la rinomina chiede sempre sì/no; con «rinomin*» si fa
 it('«Lo Smash Burger Triplo si deve chiamare Smash Monster» (sì/no), «… devi rinominarlo Smash Monster» (subito): il piatto (nome più lungo) vince sul sottomenu',async()=>{
  for(const [m,ask] of [['Lo Smash Burger Triplo si deve chiamare Smash Monster',true],['Lo Smash Burger triplo devi rinominarlo Smash Monster',false]] as const){
   const r=await runConversation(ask?[V(m),'sì']:[V(m)],panuzza()),k=ask?2:1
   expect(r.replies[0],m).not.toMatch(NO_INTERNAL);if(ask){expect(r.replies[0]).toContain('Rinomino *Smash burger triplo*');expect(same(r.menus[1],r.menus[0])).toBe(true)}
   expect(r.replies[k-1]).toContain('*Rinominato*')
   expect(byName(r.menus[k])['Smash Monster']?.id).toBe(byName(r.menus[0])['Smash burger triplo']!.id)
   expect(r.menus[k].menus[0].sections.map((s:any)=>s.name)).toEqual(r.menus[0].menus[0].sections.map((s:any)=>s.name))}})
 it('scritto «rinomina il triplo in Smash Monster»: una parola dentro un solo piatto → domanda sì/no col nome nuovo (mai «per toglierlo»)',async()=>{
  const r=await runConversation(['rinomina il triplo in Smash Monster','sì'],panuzza())
  expect(r.replies[0]).toContain('Rinomino *Smash burger triplo*');expect(same(r.menus[1],r.menus[0])).toBe(true);expect(byName(r.menus[2])['Smash Monster']).toBeDefined()})
 it('«X si chiama Y» senza «deve»/avverbio resta NON un comando',async()=>{
  const r=await runConversation(['la salamella artigianale si chiama così perché è fatta da noi','il doppio si chiama doppio perché ha due hamburger'],panuzza())
  expect(same(r.menus[1],r.menus[0])).toBe(true);expect(same(r.menus[2],r.menus[0])).toBe(true)})
 it('sottomenu rinominato: traduzioni del nome vecchio svuotate; titolo della pagina nella bozza (DEEP_MERGE design)',async()=>{
  const r=await runConversation(['rinomina il sottomenu nuggets in Nuggets di pollo'],panuzza())
  const s=r.menus[1].menus[0].sections.find((x:any)=>x.name==='Nuggets di pollo');expect(s).toBeDefined();expect(s.translations.en.name).toBe('')})
 it('i nomi nuovi scritti dal bot (piatto creato, rinomina) vanno nella coda traduzioni',async()=>{
  const seen:string[]=[];const restore=setTranslationEnqueue(async(_r,t)=>{seen.push(...t)})
  try{await runConversation(['nei panini aggiungi panino vegetariano a 9','rinomina salamella artigianale in salamella piccante'],panuzza());await new Promise(z=>setImmediate(z))}finally{restore()}
  expect(seen.some(t=>/vegetariano/i.test(t))).toBe(true);expect(seen).toContain('Salamella piccante')})
})

describe('3 · design.groupLabels arriva anche nella bozza (un «Pubblica» dalla dashboard non lo cancella)',()=>{
 it('mergeBotChange: titolo nuovo nella bozza con altre modifiche di design non pubblicate; tolto → tolto anche dalla bozza',()=>{
  const base=workspaceSchema.parse(panuzza()),next=structuredClone(base) as any,draft=structuredClone(base) as any
  next.design.groupLabels={'Secondi e panini':'Panini'};draft.design.primary='#123456'
  const m=mergeBotChange(base,workspaceSchema.parse(next),workspaceSchema.parse(draft)) as any
  expect(m.draft.design.groupLabels).toEqual({'Secondi e panini':'Panini'});expect(m.draft.design.primary).toBe('#123456');expect(m.skipped).toEqual([])
  const back=structuredClone(next);delete back.design.groupLabels
  const m2=mergeBotChange(workspaceSchema.parse(next),workspaceSchema.parse(back),m.draft) as any
  expect(m2.draft.design.groupLabels).toBeUndefined();expect(m2.draft.design.primary).toBe('#123456')})
})

describe('2 · un solo candidato non si rifiuta; ambiguità vere a numero; nomi sentiti male a voce',()=>{
 it('a voce «Forchetta, mettila 9 euro» → «Intendi *Porchetta di Ariccia IGP* … a *9 €*?», mai scritto da solo; sì → 9 €',async()=>{
  const r=await runConversation([V('Forchetta, mettila 9 euro'),'sì'],panuzza())
  expect(r.replies[0]).toContain('Intendi *Porchetta di Ariccia IGP*');expect(r.replies[0]).toContain('9 €');expect(same(r.menus[1],r.menus[0])).toBe(true)
  expect(byName(r.menus[2])['Porchetta di Ariccia IGP']!.price).toBe(9)})
 it('scritto «forchetta a 9»: refuso di una lettera (regola del 28/10) → si chiede, mai scritto da solo',async()=>{
  const r=await runConversation(['forchetta a 9'],panuzza());expect(same(r.menus[1],r.menus[0])).toBe(true);expect(r.replies[0]).toContain('Intendi *Porchetta di Ariccia IGP*')})
 it('a voce «Porchetta, Porchetta mettila a 9 euro»: il nome ripetuto vale una volta',async()=>{
  const r=await runConversation([V('Porchetta, Porchetta mettila a 9 euro')],panuzza());expect(byName(r.menus[1])['Porchetta di Ariccia IGP']!.price).toBe(9)})
 it('piano del modello «doppio a 12,50 il triplo a 16 e togli le patatine con cheddar»: doppio/triplo nel piano, patatine «quale?» al sì, risposta a numero',async()=>{
  const t='doppio a 12,50 il triplo a 16 e togli le patatine con cheddar'
  const reader=new FakePlanReader({[t]:[{kind:'price',name:'doppio',price:12.5,menu:null},{kind:'price',name:'triplo',price:16,menu:null},{kind:'remove',menu:null,names:['patatine con cheddar']}]})
  const r=await runConversation([V(t),'sì','1'],panuzza(),{reader})
  expect(r.replies[0]).toContain('*Smash burger doppio* a 12,50 €');expect(r.replies[0]).toContain('*Smash burger triplo* a 16 €');expect(r.replies[0]).toContain('ti chiedo quale al sì');expect(r.replies[0]).not.toMatch(NO_INTERNAL)
  expect(same(r.menus[1],r.menus[0])).toBe(true)
  const w2=byName(r.menus[2]);expect(w2['Smash burger doppio']!.price).toBe(12.5);expect(w2['Smash burger triplo']!.price).toBe(16);expect(r.replies[1]).toMatch(/Quale \*Patatine con cheddar\* tolgo\?\n1\. /)
  const w3=byName(r.menus[3]);expect(w3['Patatine fritte cheddar']).toBeUndefined();expect(w3['Patatine fritte cheddar e bacon']).toBeDefined()})
 it('a voce «Il doppio mettilo a 12,50, il triplo a 16 e togli le patatine cheddar» (regole): piano coi nomi veri, nessun rifiuto',async()=>{
  const r=await runConversation([V('Il doppio mettilo a 12,50, il triplo a 16 e togli le patatine cheddar')],panuzza())
  expect(r.replies[0]).toContain('1. *Smash burger doppio* a 12,50 € (hai detto «doppio»)');expect(r.replies[0]).toContain('3. Tolgo uno fra *Patatine fritte cheddar* o *Patatine fritte cheddar e bacon* (hai detto «patatine cheddar»: ti chiedo quale al sì)');expect(r.replies[0]).not.toMatch(NO_INTERNAL)})
 it('«Non ho capito» a voce cita la frase una volta sola',async()=>{
  const r=await runConversation([V('blabla qualcosa di strano')],panuzza())
  expect(r.replies[0].split('blabla qualcosa di strano').length-1).toBe(1);expect(r.replies[0]).toContain('Ho sentito')})
})

describe('3 · «cosa c’è nel menu» e «ok»',()=>{
 it('«Cosa c’è nel menù stasera?», «No, in tutto il menù, cos’è che c’è?» → il Menu con prezzi e finiti; «cosa ho messo oggi?» resta l’elenco di oggi',async()=>{
  const r=await runConversation(['finiti gli arrosticini','nei panini aggiungi panino vegetariano a 9',V('Cosa c\'è nel menù stasera?'),V('No, in tutto il menù, cos\'è che c\'è?'),'cosa ho messo oggi?'],panuzza())
  for(const k of [2,3]){expect(r.replies[k]).toMatch(/^\*Adesso nel Menu\*/);expect(r.replies[k]).toContain('• Porchetta di Ariccia IGP 8,50 €');expect(r.replies[k]).toMatch(/Arrosticini abruzzesi[^\n]*\(finito\)/);expect(r.replies[k]).not.toContain('Oggi hai messo')}
  expect(r.replies[4]).toMatch(/^\*Oggi hai messo\*/)
  for(const k of [3,4,5])expect(same(r.menus[k],r.menus[2])).toBe(true)})
 it('«Ok» dopo una scrittura senza niente in sospeso: risposta minima (niente «È già scritto…»)',async()=>{
  const r=await runConversation(['nei panini aggiungi panino vegetariano a 9',V('Ok')],panuzza())
  expect(r.replies[1]).toBe('*Ok*');expect(same(r.menus[2],r.menus[1])).toBe(true)})
})

describe('4 · spostare un piatto fra sottomenu (azione move: stesso piatto)',()=>{
 // rev. v251 A5: senza nome («ti ho chiesto di metterlo negli smash burger») = i piatti appena scritti, con conferma (move_recent, come prima)
 it('«Panino vegetariano mettilo in smash burger», «sposta … nei panini», correzione senza nome = piatti appena scritti con conferma',async()=>{
  const r=await runConversation(['nei panini aggiungi panino vegetariano a 9',V('Panino vegetariano mettilo in smash burger'),'sposta il panino vegetariano nei panini',V('Sì, ma ti ho chiesto di metterlo negli smash burger e non nei panini'),'sì'],panuzza())
  const k=Object.keys(byName(r.menus[1])).find(n=>/vegetariano/i.test(n))!,id=byName(r.menus[1])[k]!.id
  expect(byName(r.menus[2])[k]).toMatchObject({id,sec:'Smash burger',price:9});expect(r.replies[1]).toContain('*Spostato*')
  expect(byName(r.menus[3])[k]).toMatchObject({id,sec:'Panini'})
  expect(r.replies[3]).toMatch(/Sposto \*Vegetariano\*/);expect(same(r.menus[4],r.menus[3])).toBe(true)
  expect(byName(r.menus[5])[k]).toMatchObject({sec:'Smash burger',price:9});expect(r.replies[3]).not.toContain('Già in carta')})
 it('«sposta la porchetta negli arrosticini» e «annulla»: torna nei Panini',async()=>{
  const r=await runConversation(['sposta la porchetta negli arrosticini','annulla'],panuzza())
  expect(byName(r.menus[1])['Porchetta di Ariccia IGP']!.sec).toBe('Arrosticini');expect(byName(r.menus[2])['Porchetta di Ariccia IGP']!.sec).toBe('Panini');expect(r.replies[1]).toContain('di nuovo nei *Panini*')})
})

describe('5 · piano parziale dopo la scrittura; «Annullato» coi valori; niente testi interni',()=>{
 const t='Finiti gli arrosticini e nuggets da 12 euro. Porchetta a 9,5'
 for(const [label,steps] of [['passi separati',[{kind:'availability',name:'arrosticini',available:false},{kind:'availability',name:'nuggets da 12',available:false},{kind:'price',name:'porchetta',price:9.5,menu:null}]],['«arrosticini e nuggets» in un passo',[{kind:'availability',name:'arrosticini e nuggets da 12 euro',available:false},{kind:'price',name:'porchetta',price:9.5,menu:null}]]] as const)
 it('piano di 3 passi ('+label+') → sì → «No scherzo volevo fare solo la 1 e la 3» → conferma → i Nuggets 12 tornano disponibili, il resto resta',async()=>{
  const reader=new FakePlanReader({[t]:steps as any})
  const r=await runConversation([V(t),'sì',V('No scherzo volevo fare solo la 1 e la 3'),'sì',V('Annulla l\'ultima modifica')],panuzza(),{reader})
  expect(r.replies[0]).toMatch(/1\. Segno finito: \*Arrosticini/);expect(r.replies[0]).toContain('2. Segno finito: *Nuggets — 12 pezzi* (hai detto «nuggets da 12');expect(r.replies[0]).toContain('intendo i 12 pezzi');expect(r.replies[0]).toContain('3. *Porchetta di Ariccia IGP* a 9,50 €')
  const w1=byName(r.menus[2]);expect(w1['Nuggets — 12 pezzi']!.available).toBe(false);expect(w1['Porchetta di Ariccia IGP']!.price).toBe(9.5)
  expect(r.replies[2]).toContain('*Nuggets — 12 pezzi* di nuovo disponibile');expect(same(r.menus[3],r.menus[2])).toBe(true)
  const w2=byName(r.menus[4]);expect(w2['Nuggets — 12 pezzi']!.available).toBe(true);expect(w2['Arrosticini abruzzesi di pecora 9 pezzi (solo dal lunedì al giovedì)']!.available).toBe(false);expect(w2['Porchetta di Ariccia IGP']!.price).toBe(9.5)
  expect(r.replies[4]).toContain('*Annullato.*');expect(r.replies[4]).toContain('*Nuggets — 12 pezzi* di nuovo finito');expect(byName(r.menus[5])['Nuggets — 12 pezzi']!.available).toBe(false)
  for(const x of r.replies)expect(x).not.toMatch(NO_INTERNAL)})
 it('il modello legge «annulla» + altro come passi incerti: mai «(si fa da solo: questa parte la salto)» né «una parte del messaggio»',async()=>{
  const m='No scherzo volevo fare solo la 1 e la 3';const reader=new FakePlanReader({[m]:[{kind:'undo',confidence:0.5} as any,{kind:'other',text:m,confidence:0.5}]})
  const r=await runConversation(['porchetta a 9',V(m)],panuzza(),{reader});expect(r.replies[1]).not.toMatch(NO_INTERNAL);expect(same(r.menus[2],r.menus[1])).toBe(true)})
})

describe('6–9 · consenso esplicito, domanda a metà piano, nuggets, PDF inventato',()=>{
 it('«I nuggets mettili a 6 euro e aggiungi un panino vegetariano a 9 euro, nei panini» → piano; «… procedi fai tutto» (stesso piano) → fatto senza un altro sì; nuggets «quale?» a numero',async()=>{
  const t2="L'altra cosa era i nuggets a 6 euro, procedi fai tutto"
  const reader=new FakePlanReader({[t2]:[{kind:'price',name:'nuggets',price:6,menu:null},{kind:'list',menu:null,replace:false,lists:[{section:'Panini',names:['panino vegetariano a 9']}]}]})
  const r=await runConversation([V('I nuggets mettili a 6 euro e aggiungi un panino vegetariano a 9 euro, nei panini'),V(t2),'1'],panuzza(),{reader})
  expect(r.replies[0]).toContain('*Ho capito così, in ordine*');expect(r.replies[0]).toContain('ti chiedo quale al sì');expect(same(r.menus[1],r.menus[0])).toBe(true)
  expect(r.replies[1]).not.toContain('*Ho capito così, in ordine*');expect(Object.keys(byName(r.menus[2])).some(n=>/vegetariano/i.test(n))).toBe(true);expect(r.replies[1]).toMatch(/Quale \*Nuggets\* metto a 6 €\?/)
  expect(byName(r.menus[3])['Nuggets — 6 pezzi']!.price).toBe(6);expect(byName(r.menus[3])['Nuggets — 12 pezzi']!.price).toBe(10.5)})
 it('consenso con un passo NUOVO rispetto al piano mostrato → piano esteso, un «sì» solo',async()=>{
  const t2='procedi e fai anche la porchetta a 9'
  const reader=new FakePlanReader({[t2]:[{kind:'yes'},{kind:'price',name:'porchetta',price:9,menu:null}]})
  const r=await runConversation([V('finiti gli arrosticini e togli + extra'),V(t2),'sì'],panuzza(),{reader})
  expect(r.replies[1]).toContain('*Ho capito così, in ordine*');expect(same(r.menus[2],r.menus[0])).toBe(true);expect(byName(r.menus[3])['Porchetta di Ariccia IGP']!.price).toBe(9)})
 it('«Anzi prima dimmi quanto costa il doppio» col piano aperto: risponde e il piano RESTA; «Ok, fai quello che ti ho chiesto prima, sì» lo fa',async()=>{
  const r=await runConversation([V('Il doppio mettilo a 12,50, il triplo a 16 e togli le patatine cheddar'),V('Anzi prima dimmi quanto costa il doppio'),V('Ok, fai quello che ti ho chiesto prima, sì'),'2'],panuzza())
  expect(r.replies[1]).toContain('*Smash burger doppio* 12 €');expect(r.replies[1]).toContain('Faccio le 3 modifiche di prima?');expect(r.replies[1]).not.toContain('Lascio stare');expect(r.states[1]?.kind).toBe('ask_plan')
  expect(same(r.menus[2],r.menus[0])).toBe(true)
  const w=byName(r.menus[3]);expect(w['Smash burger doppio']!.price).toBe(12.5);expect(w['Smash burger triplo']!.price).toBe(16)
  expect(byName(r.menus[4])['Patatine fritte cheddar e bacon']).toBeUndefined()})
 it('«nuggets a 6 euro» con due varianti → «Quale *Nuggets*?» 1/2 (mai scelto per il numero nel nome)',async()=>{
  const r=await runConversation(['nuggets a 6 euro','2'],panuzza());expect(r.replies[0]).toMatch(/1\. \*Nuggets — 6 pezzi\*[\s\S]*2\. \*Nuggets — 12 pezzi\*/);expect(same(r.menus[1],r.menus[0])).toBe(true)
  expect(byName(r.menus[2])['Nuggets — 12 pezzi']!.price).toBe(6);expect(byName(r.menus[2])['Nuggets — 6 pezzi']!.price).toBe(5.5)})
 it('PDF inventato dal modello su «Il menù, mettili a 6 euro …»: mai nel piano',async()=>{
  const t='Il menù, mettili a 6 euro e aggiungi un panino vegetariano a 9 euro, nei panini'
  const reader=new FakePlanReader({[t]:[{kind:'pdf',menu:null,confidence:0.5} as any,{kind:'list',menu:null,replace:false,lists:[{section:'Panini',names:['panino vegetariano a 9']}]}]})
  const r=await runConversation([V(t)],panuzza(),{reader});expect(r.replies[0]).not.toMatch(/PDF/);expect(same(r.menus[1],r.menus[0])).toBe(true)})
})

describe('10 · prezzi relativi (proposta con l’elenco, conferma)',()=>{
 it('a voce «Abbassa tutti i panini di un euro» → elenco coi prezzi nuovi (il supplemento da 0,50 resta), sì → scritto',async()=>{
  const r=await runConversation([V('Abbassa tutti i panini di un euro'),'sì'],panuzza())
  expect(r.replies[0]).toContain('Porchetta di Ariccia IGP: 8,50 € → 7,50 €');expect(r.replies[0]).toContain('Resta com’è *+ Extra*');expect(same(r.menus[1],r.menus[0])).toBe(true)
  const w=byName(r.menus[2]);expect(w['Porchetta di Ariccia IGP']!.price).toBe(7.5);expect(w['Salsiccia calabrese']!.price).toBe(11);expect(w['+ Extra']!.price).toBe(0.5)})
 it('«aumenta gli smash burger di 50 centesimi» → no = niente; sottomenu che non c’è → lo dice; un piatto solo → come si fa',async()=>{
  const r=await runConversation(['aumenta gli smash burger di 50 centesimi','no','abbassa tutti i dolci di un euro','alza la porchetta di un euro'],panuzza())
  expect(r.replies[0]).toContain('Smash burger doppio: 12 € → 12,50 €');for(const k of [1,2,3,4])expect(same(r.menus[k],r.menus[0])).toBe(true)
  expect(r.replies[2]).toContain('*Sottomenu non trovato*');expect(r.replies[3]).toContain('prezzo nuovo')})
 it('Victoria (v2, Menu fisso): «aumenta tutti i primi di 1 euro» non scrive niente',async()=>{
  const r=await runConversation(['aumenta tutti i primi di 1 euro'],'victoria');expect(same(r.menus[1],r.menus[0])).toBe(true)})
})

describe('11 · esempi dal menu del locale',()=>{
 it('«Non ho capito» e «come si cambia il nome» usano piatti e sottomenu veri (mai «Tagliata» o «nei primi» a Panuzza)',async()=>{
  const r=await runConversation(['blabla qualcosa di strano','come faccio a cambiare il nome di un piatto'],panuzza())
  for(const x of r.replies){expect(x).not.toMatch(/Tagliata|nei primi/)}
  expect(r.replies[0]).toMatch(/«(?:nei|negli|nelle) [a-z ]+ metti …»/)})
})
