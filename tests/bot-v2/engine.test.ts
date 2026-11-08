// Bot titolare v2 — motore puro (docs/bot-v2/SPEC.md §2, §4). Snapshot dalla struttura di Victoria (29/10), schede Intent a mano.
import {describe,expect,it} from 'vitest'
import {readFileSync} from 'node:fs'
import {step,afterItems,expireState,resolveMenu,withMenu} from '../../apps/server/src/bot-v2/engine.js'
import type {Intent,Snapshot,State,StepResult} from '../../apps/server/src/bot-v2/types.js'
import type {MenuRef,SectionRef} from '../../apps/server/src/lib/twilio-menu-ai.js'
import type {RuleMenu} from '../../apps/server/src/lib/owner-brain-svuota.js'
import {RENAME_STRUCT_HOW} from '../../apps/server/src/bot-v2/replies.js'

const STRUCT=JSON.parse(readFileSync(new URL('../fixtures/victoria-struttura-1029.json',import.meta.url),'utf8')) as any[]
const NOW=Date.parse('2026-10-30T09:00:00Z')
function victoria():Snapshot{let n=0;const id=(p:string)=>p+'-'+(++n)
 const menus:RuleMenu[]=[],sections:SectionRef[]=[],items:MenuRef[]=[]
 for(const m of STRUCT){const mid=id('m');menus.push({id:mid,name:m.name,pricing:m.pricing==='fisso'?'fisso':'carta',formulas:(m.formulas??[]).map((f:any)=>({name:f.name,price:f.price}))})
  for(const s of m.sections){const sid=id('s');sections.push({id:sid,name:s.name,menu:m.name})
   for(const [nm,price,h] of s.items as [string,number,boolean?][])items.push({id:id('i'),name:nm,price,available:true,hidden:!!h,menu:m.name,section:s.name,sectionId:sid})}}
 return{menus,sections,items,history:[],now:NOW,lexicon:null}}
const I=(x:any):Intent=>({confidence:1,source:'rules',...x})
/** Conversazione: applica ogni passo al menu finto (azioni → items) e tiene la cronologia. */
function conv(snap0=victoria()){let snap=snap0,state:State={kind:'idle'};const log:StepResult[]=[]
 return{
  say(text:string,intent:any){snap={...snap,history:[...snap.history,{role:'owner',text,at:snap.now}]}
   const r=step(state,I(intent),snap);log.push(r);state=r.state
   snap={...snap,items:afterItems(snap,r.actions),...(r.recent?{recent:{...r.recent,at:snap.now}}:{}),...(r.actions.length?{lastWriteAt:snap.now}:{}),...(r.ctxMenuId?{ctxMenuId:r.ctxMenuId}:{}),history:[...snap.history,{role:'bot',text:r.reply,at:snap.now}],now:snap.now+20_000};return r},
  get state(){return state},get snap(){return snap},log}}
const vis=(snap:Snapshot,menu:string,sec:string)=>snap.items.filter(r=>r.menu===menu&&r.section===sec&&!r.hidden).map(r=>r.name)
const menuId=(snap:Snapshot,name:string)=>snap.menus.find(m=>m.name===name)!.id
const BANNED=/categori|[\u{1F300}-\u{1FAFF}☀-➿]/u

describe('bot v2 motore',()=>{
 it('svuota il Menu Giorno → tre elenchi scritti subito → «mandami il menu» = PDF del Menu Giorno',()=>{
  const c=conv()
  const r1=c.say('svuota il menu pranzo',{kind:'clear',menu:{alias:'pranzo'},sections:'all'})
  expect(r1.actions.length).toBe(6);expect(r1.actions.every(a=>a.kind==='delete'&&(a as any).soft)).toBe(true)
  expect(r1.reply).toMatch(/^\*Menu Giorno svuotato\*\n\nHo eliminato tutti i 6 piatti\. Sottomenu e prezzi fissi restano come sono\.\n\n\*Eliminati:\*\n• Merluzzo in umido\n/)
  expect(r1.reply).toContain('Per tornare come prima scrivi *annulla* entro 10 minuti.')
  expect(vis(c.snap,'Menu Giorno','Secondi')).toEqual([]);expect(vis(c.snap,'Menu Cena','Secondi').length).toBe(4)
  const again=step({kind:'idle'},I({kind:'clear',menu:{alias:'pranzo'},sections:'all'}),c.snap)
  expect(again.actions).toEqual([]);expect(again.reply).toMatch(/^\*Il Menu Giorno è già vuoto\*\n\nNon ho cambiato nulla\./)
  const r2=c.say('primi carbonara, lasagne secondi cotoletta, orata contorni patate al forno, insalata mista',{kind:'list',menu:null,replace:true,lists:[{section:'primi',names:['carbonara','lasagne']},{section:'secondi',names:['cotoletta','orata']},{section:'contorni',names:['patate al forno','insalata mista']}]})
  expect(r2.state.kind).toBe('idle');expect(r2.actions.filter(a=>a.kind==='create').length).toBe(6)
  expect(r2.actions.every(a=>a.kind!=='create'||(a.price===0&&c.snap.sections.find(s=>s.id===a.sectionId)!.menu==='Menu Giorno'))).toBe(true)
  expect(r2.reply).toContain('*Menu Giorno aggiornato*\n\n*Primi*\n• Carbonara (nuovo)\n• Lasagne (nuovo)\n\n*Secondi*\n• Cotoletta (nuovo)')
  expect(vis(c.snap,'Menu Giorno','Primi')).toEqual(['Carbonara','Lasagne']);expect(vis(c.snap,'Menu Giorno','Contorni')).toEqual(['Patate al forno','Insalata mista'])
  const r3=c.say('mandami il menu',{kind:'pdf',menu:null})
  expect(r3.pdf).toEqual({menuIds:[menuId(c.snap,'Menu Giorno')]});expect(r3.actions).toEqual([])
  expect(r3.reply).toBe('*Ecco il PDF da stampare*\n\nNel PDF c’è il *Menu Giorno* come è pubblicato adesso.\n\nSe ti serve il PDF di un altro Menu scrivimi per esempio «mandami il menu cena».')
  for(const r of c.log)expect(r.reply).not.toMatch(BANNED)})

 it('dubbi uno alla volta: «1», «sì» non scrive, «2», «insieme», «separati» → scrittura e lessico',()=>{
  const c=conv()
  const doubts=[{one:'patate e zucchine',parts:['patate','zucchine']},{one:'fagiolini e carote',parts:['fagiolini','carote']},{one:'spinaci e bietole',parts:['spinaci','bietole']},{one:'cicoria e broccoli',parts:['cicoria','broccoli']}]
  const r1=c.say('contorni cena …',{kind:'list',menu:{alias:'cena'},replace:false,lists:[{section:'contorni',names:[],doubts}]})
  expect(r1.actions).toEqual([]);expect(r1.state.kind).toBe('propose')
  expect(r1.reply).toContain('Un dubbio: *Patate e zucchine* è un piatto solo o sono due piatti separati (Patate, Zucchine)?\n\nRispondi *1* se è un piatto solo, *2* se sono separati.')
  const r2=c.say('1',{kind:'number',n:1});expect(r2.actions).toEqual([]);expect(r2.learn).toEqual([{phrase:'patate e zucchine',kind:'join',parts:['patate e zucchine']}])
  expect(r2.reply).toContain('*Fagiolini e carote*')
  const r3=c.say('sì',{kind:'yes'});expect(r3.actions).toEqual([]);expect(r3.reply).toMatch(/^\*Prima dimmi questo\*\n\nNon ho ancora scritto niente\./);expect(r3.reply).toContain('*Fagiolini e carote*')
  const r4=c.say('2',{kind:'number',n:2});expect(r4.actions).toEqual([]);expect(r4.learn[0]!.kind).toBe('split');expect(r4.reply).toContain('*Spinaci e bietole*')
  const r5=c.say('insieme',{kind:'join'});expect(r5.actions).toEqual([]);expect(r5.reply).toContain('*Cicoria e broccoli*')
  const r6=c.say('separati',{kind:'split'})
  expect(r6.state.kind).toBe('idle');expect(r6.reply).toMatch(/^\*Menu Cena aggiornato\*/)
  expect(vis(c.snap,'Menu Cena','Contorni')).toEqual(['Zucchine trifolate','Insalata mista','Patate al forno','Patate e zucchine','Fagiolini','Carote','Spinaci e bietole','Cicoria','Broccoli'])
  expect(vis(c.snap,'Menu Giorno','Contorni').length).toBe(3)})

 it('proposta indovinata + elenco di un altro sottomenu (unione) + svuota un terzo sottomenu (proposta ripetuta) → un «sì» scrive tutto',()=>{
  const c=conv()
  const r1=c.say('stasera a cena primi pasta e fagioli carbonara',{kind:'list',menu:{alias:'cena'},replace:true,guessed:true,lists:[{section:'primi',names:['pasta e fagioli','carbonara']}]})
  expect(r1.actions).toEqual([]);expect(r1.state.kind).toBe('propose')
  expect(r1.reply).toContain('*Ho capito così*\n\n*Tolgo:*\n• Tagliolini cozze e pomodori\n• Gnocchi sorrentina\n• Orecchiette broccoli e pancetta\n\nNei *Primi* del *Menu Cena* metto:\n• Pasta e fagioli\n• Carbonara')
  expect(r1.reply).toContain('Va bene? Non li ho ancora scritti.')
  const r2=c.say('secondi tagliata, orata al forno',{kind:'list',menu:null,replace:true,lists:[{section:'secondi',names:['tagliata','orata al forno']}]})
  expect(r2.actions).toEqual([]);const st2=r2.state as any;expect(st2.kind).toBe('propose');expect(st2.lists.length).toBe(2)
  expect(r2.reply).toContain('*Primi*\n• Pasta e fagioli\n• Carbonara');expect(r2.reply).toContain('*Secondi*\n• Tagliata\n• Orata al forno')
  const r3=c.say('svuota i contorni',{kind:'clear',menu:null,sections:['contorni']})
  expect(r3.actions.length).toBe(3);expect(vis(c.snap,'Menu Cena','Contorni')).toEqual([]);expect(vis(c.snap,'Menu Giorno','Contorni').length).toBe(3)
  expect(r3.reply).toMatch(/^\*Menu Cena aggiornato\*\n\n\*Contorni\*\n• nessun piatto\n\n\*Eliminati:\*\n• Zucchine trifolate\n• Insalata mista\n• Patate al forno\n\n/)
  expect(r3.reply).toContain('*Attenzione: non li ho ancora scritti*\nSono i piatti che mi hai mandato prima.')
  expect(r3.reply).toContain('*Primi* del *Menu Cena*\n• Pasta e fagioli\n• Carbonara')
  expect(r3.state.kind).toBe('propose');expect((r3.state as any).ctxSec).toBe(c.snap.sections.find(s=>s.menu==='Menu Cena'&&s.name==='Contorni')!.id)
  const r4=c.say('sì',{kind:'yes'})
  expect(r4.state.kind).not.toBe('propose');expect(r4.reply).toMatch(/^\*Menu Cena aggiornato\*/);expect(r4.reply).toContain('*Eliminati:*\n• ')
  expect(vis(c.snap,'Menu Cena','Primi')).toEqual(['Pasta e fagioli','Carbonara'])
  expect(vis(c.snap,'Menu Cena','Secondi')).toEqual(['Tagliata','Orata al forno'])
  expect(vis(c.snap,'Menu Giorno','Secondi').length).toBe(3)
  // il sottomenu svuotato resta il posto del prossimo elenco senza sottomenu
  const r5=c.say('patate fritte, spinaci',{kind:'list',menu:null,replace:false,lists:[{section:'',names:['patate fritte','spinaci']}]})
  expect(vis(c.snap,'Menu Cena','Contorni')).toEqual(['Patate fritte','Spinaci']);expect(r5.state.kind).toBe('idle')})

 it('sottomenu già vuoto: non è un errore, il prossimo elenco va lì',()=>{
  const c=conv()
  const r=c.say('elimina i primi del pranzo',{kind:'clear',menu:{alias:'pranzo'},sections:['primi']})
  expect(r.actions).toEqual([]);expect(r.reply).toMatch(/^\*Niente da svuotare\*\n\nI \*Primi\* del \*Menu Giorno\* sono già vuoti/)
  expect(r.state).toEqual({kind:'names_ctx',menuId:menuId(c.snap,'Menu Giorno'),secId:c.snap.sections.find(s=>s.menu==='Menu Giorno'&&s.name==='Primi')!.id})
  c.say('grazie',{kind:'other',text:'grazie'});expect(c.state.kind).toBe('names_ctx')
  c.say('carbonara, gricia',{kind:'list',menu:null,replace:false,lists:[{section:'',names:['carbonara','gricia']}]})
  expect(vis(c.snap,'Menu Giorno','Primi')).toEqual(['Carbonara','Gricia']);expect(c.state.kind).toBe('idle')})

 it('Menu ambiguo → «Nel *Menu Giorno* o nel *Menu Cena*?» → «2» riesegue la scheda',()=>{
  const c=conv()
  const r1=c.say('nei primi inserisci lasagne',{kind:'list',menu:null,replace:false,lists:[{section:'primi',names:['lasagne']}]})
  expect(r1.actions).toEqual([]);expect(r1.reply).toBe('Nel *Menu Giorno* o nel *Menu Cena*?\n\nRispondi col nome del Menu.');expect(r1.state.kind).toBe('ask_menu')
  const r2=c.say('2',{kind:'number',n:2})
  expect(r2.state.kind).toBe('idle');expect(vis(c.snap,'Menu Cena','Primi')).toEqual(['Tagliolini cozze e pomodori','Gnocchi sorrentina','Orecchiette broccoli e pancetta','Lasagne'])
  expect(r2.reply).toContain('• Lasagne (nuovo)');expect(vis(c.snap,'Menu Giorno','Primi')).toEqual([])
  expect(withMenu(I({kind:'pdf',menu:null}),'x')).toMatchObject({menu:{id:'x'}})
  expect(resolveMenu({alias:'stasera'},c.snap)).toMatchObject({kind:'one',menu:{name:'Menu Cena'}})})

 it('sostituzione con refuso → «Intendi …?» → «sì» esegue',()=>{
  const c=conv()
  const r1=c.say('a cena togli orechiete broccoli metti ravioli',{kind:'swap',menu:{alias:'cena'},out:['orechiete broccoli'],in:['ravioli']})
  expect(r1.actions).toEqual([]);expect(r1.state.kind).toBe('ask_dish')
  expect(r1.reply).toBe('Intendi *Orecchiette broccoli e pancetta* (Menu Cena › Primi)?\nNon ho ancora cambiato niente.\n\nRispondi *sì* per toglierlo, oppure riscrivimi il nome del piatto.')
  const r2=c.say('sì',{kind:'yes'})
  expect(r2.state.kind).toBe('idle');expect(r2.reply).toMatch(/^\*Menu Cena aggiornato\*\n\n\*Primi\*\n• Tagliolini cozze e pomodori\n• Gnocchi sorrentina\n• Ravioli \(nuovo\)\n\nTolto: \*Orecchiette broccoli e pancetta\*\./)
  expect(vis(c.snap,'Menu Cena','Primi')).toEqual(['Tagliolini cozze e pomodori','Gnocchi sorrentina','Ravioli'])
  // omonimi nei due Menu fissi → «Quale … tolgo?»
  const r3=step({kind:'idle'},I({kind:'remove',menu:null,names:['insalata mista']}),victoria())
  expect(r3.state.kind).toBe('ask_dish');expect(r3.reply).toMatch(/^Quale \*Insalata mista\* tolgo\?\n1\. /)
  const r4=step(r3.state,I({kind:'number',n:2}),victoria());expect(r4.actions.length).toBe(1);expect(r4.reply).toContain('Eliminato: *Insalata mista*.')})

 it('PDF di un Menu vuoto con proposta aperta: «è vuoto» + proposta ripetuta; PDF senza nome e senza contesto → domanda',()=>{
  const c=conv()
  c.say('svuota il menu pranzo',{kind:'clear',menu:{alias:'pranzo'},sections:'all'})
  c.say('primi pasta e fagioli carbonara',{kind:'list',menu:null,replace:false,guessed:true,lists:[{section:'primi',names:['pasta e fagioli','carbonara']}]})
  expect(c.state.kind).toBe('propose')
  const r=c.say('mandami il menu pranzo',{kind:'pdf',menu:{alias:'pranzo'}})
  expect(r.pdf).toBeUndefined();expect(r.reply).toMatch(/^\*Niente da stampare\*\n\nIl \*Menu Giorno\* adesso è vuoto: non ha piatti\./)
  expect(r.reply).toContain('*Attenzione: non li ho ancora scritti*');expect(c.state.kind).toBe('propose')
  const r2=c.say('mandami il menu cena',{kind:'pdf',menu:{alias:'cena'}});expect(r2.pdf).toEqual({menuIds:[menuId(c.snap,'Menu Cena')]});expect(r2.reply).toContain('*Attenzione: non li ho ancora scritti*')
  const a=step({kind:'idle'},I({kind:'pdf',menu:null}),victoria())
  expect(a.state.kind).toBe('ask_pdf');expect(a.reply).toMatch(/^Quale menu ti mando in PDF\?\n1\. Menu Giorno\n2\. Menu Cena/)
  const b=step(a.state,I({kind:'other',text:'tutti'}),victoria());expect(b.pdf!.menuIds.length).toBe(4)})

 it('annulla, «no» senza attese, messaggi qualsiasi: mai azioni',()=>{
  const u=step({kind:'idle'},I({kind:'undo'}),victoria());expect(u).toMatchObject({undo:true,reply:'',actions:[]})
  const n=step({kind:'idle'},I({kind:'no'}),victoria());expect(n.reply).toBe('*Ok, non ho cambiato niente*\n\nSe vuoi tornare indietro sull’ultima modifica scrivi *annulla*.');expect(n.actions).toEqual([])
  for(const t of ['ciao','grazie mille','boh che tempo fa','ma il completo quanto costa'])
   {const r=step({kind:'idle'},I({kind:'other',text:t}),victoria());expect(r.actions).toEqual([]);expect(r.state.kind).toBe('idle');expect(r.reply).not.toMatch(BANNED)}
  expect(step({kind:'idle'},I({kind:'other',text:'ciao'}),victoria()).reply).toMatch(/^\*Ciao!\*\n\nDimmi cosa cambio nel menu/)
  expect(step({kind:'idle'},I({kind:'other',text:'xyz'}),victoria()).reply).toMatch(/^\*Non ho capito\*\n\nScrivimi per esempio:\n• /)
  // scheda del modello poco sicura: nessuna azione
  const low=step({kind:'idle'},{kind:'clear',menu:{alias:'pranzo'},sections:'all',confidence:0.5,source:'haiku'},victoria());expect(low.actions).toEqual([])})

 it('lo stato scade dopo 30 minuti',()=>{
  const st:State={kind:'propose',menuId:'m-1',lists:[{secId:'s-2',names:['Carbonara']}],clearIds:[],doubts:[]}
  expect(expireState({state:st,at:NOW-31*60_000},NOW)).toEqual({kind:'idle'})
  expect(expireState({state:st,at:NOW-29*60_000},NOW)).toEqual(st)
  expect(expireState(null,NOW)).toEqual({kind:'idle'})})

 it('alla carta: prezzo, finito, correzione della divisione',()=>{
  const s=victoria(),it0=s.items.find(r=>r.menu==='Alla carta')!
  const p=step({kind:'idle'},I({kind:'price',name:it0.name,price:13,menu:null}),s)
  expect(p.actions).toEqual([{kind:'price',id:it0.id,price:13}])
  const a=step({kind:'idle'},I({kind:'availability',name:'gnocchi sorrentina',available:false}),s)
  expect(a.actions).toEqual([{kind:'available',id:s.items.find(r=>r.name==='Gnocchi sorrentina')!.id,value:false}])
  const k=step({kind:'idle'},I({kind:'correction',phrase:'tagliolini cozze e pomodori',how:'split'}),s)
  expect(k.learn.length).toBe(1);expect(k.learnOrigin).toBe('correction');expect(k.reply).not.toMatch(BANNED)})

 it('«elimina il menu pranzo» → domanda svuota/elimina → «svuota» svuota, «elimina» elimina il Menu',()=>{
  const c=conv()
  const r1=c.say('elimina il menu pranzo',{kind:'delete_menu',menu:{alias:'pranzo'}})
  expect(r1.actions).toEqual([]);expect(r1.reply).toMatch(/^Vuoi \*svuotare\* il \*Menu Giorno\* o \*eliminarlo\* definitivamente\?/);expect(r1.reply).toContain('Rispondi *svuota* oppure *elimina*.')
  const r2=c.say('svuota',{kind:'clear',menu:null,sections:'all'})
  expect(r2.actions.length).toBe(6);expect(r2.reply).toMatch(/^\*Menu Giorno svuotato\*/);expect(r2.state.kind).toBe('idle')
  const d=conv()
  d.say('elimina il menu cena',{kind:'delete_menu',menu:{alias:'cena'}})
  const r3=d.say('elimina',{kind:'delete_menu',menu:null})
  expect(r3.actions).toEqual([{kind:'delete_menu',menuId:menuId(d.snap,'Menu Cena'),name:'Menu Cena',withItems:true,items:10}])
  expect(r3.reply).toMatch(/^\*Menu Cena eliminato\*/)
  const e=conv();e.say('elimina il menu cena',{kind:'delete_menu',menu:{alias:'cena'}})
  const r4=e.say('no',{kind:'no'});expect(r4.actions).toEqual([]);expect(r4.state.kind).toBe('idle')})

 it('piatto senza portata → «In quale sottomenu metto …?» → numero o nome',()=>{
  const c=conv()
  const r1=c.say('a cena inserisci tris di mare',{kind:'list',menu:{alias:'cena'},replace:false,lists:[{section:'',names:['tris di mare']}]})
  expect(r1.actions).toEqual([]);expect(r1.state.kind).toBe('ask_section');expect(r1.reply).toBe('In quale sottomenu metto *Tris di mare*?\n1. Primi\n2. Secondi\n3. Contorni\n\nRispondi col numero o col nome del sottomenu.')
  const r2=c.say('2',{kind:'number',n:2});expect(r2.reply).toContain('• Tris di mare (nuovo)');expect(vis(c.snap,'Menu Cena','Secondi')).toContain('Tris di mare')
  const d=conv();d.say('a cena inserisci piatto dello chef',{kind:'list',menu:{alias:'cena'},replace:false,lists:[{section:'',names:['piatto dello chef']}]})
  d.say('nei primi',{kind:'list',menu:null,replace:false,lists:[{section:'primi',names:[]}]});expect(vis(d.snap,'Menu Cena','Primi')).toContain('Piatto dello chef')})

 it('alla carta senza prezzo → «A che prezzo metto …?» → prezzo',()=>{
  const c=conv()
  const r1=c.say('nei dolci della carta metti cheesecake',{kind:'list',menu:{alias:'alla carta'},replace:false,lists:[{section:'dolci',names:['cheesecake']}]})
  expect(r1.actions).toEqual([]);expect(r1.state.kind).toBe('ask_price');expect(r1.reply).toBe('A che prezzo metto *Cheesecake* nei *Dolci*?\n\nScrivimi per esempio «cheesecake 12».')
  const r2=c.say('6 euro',{kind:'price',name:'',price:6,menu:null})
  expect(r2.actions).toEqual([{kind:'create',sectionId:c.snap.sections.find(s=>s.menu==='Alla carta'&&s.name==='Dolci')!.id,name:'Cheesecake',price:6,description:null}]);expect(r2.state.kind).toBe('idle')})

 it('confini indovinati: dopo l’ultimo dubbio serve ancora il «sì»; il dubbio sta al suo posto (at)',()=>{
  const c=conv()
  const r1=c.say('a cena contorni …',{kind:'list',menu:{alias:'cena'},replace:false,guessed:true,lists:[{section:'contorni',names:['carote','spinaci'],doubts:[{one:'patate e zucchine',parts:['patate','zucchine'],at:1}]}]})
  expect((r1.state as any).confirm).toBe(true);expect((r1.state as any).lists[0].names).toEqual(['Carote','Patate e zucchine','Spinaci'])
  const r2=c.say('1',{kind:'number',n:1});expect(r2.actions).toEqual([]);expect(r2.state.kind).toBe('propose');expect(r2.learnOrigin).toBe('clarify')
  const r3=c.say('sì',{kind:'yes'});expect(r3.actions.length).toBe(3)
  expect(vis(c.snap,'Menu Cena','Contorni').slice(3)).toEqual(['Carote','Patate e zucchine','Spinaci'])})

 it('PDF di più Menu insieme, «tutti» in ask_pdf, annulla oltre 10 minuti',()=>{
  const s=victoria(),g=menuId(s,'Menu Giorno'),ce=menuId(s,'Menu Cena')
  const p=step({kind:'idle'},I({kind:'pdf',menu:{ids:[ce,g]}}),s);expect(p.pdf).toEqual({menuIds:[ce,g]});expect(p.reply).toMatch(/^\*Ecco i PDF da stampare\*\n\nNel PDF ci sono il \*Menu Cena\* e il \*Menu Giorno\*/)
  const a=step({kind:'idle'},I({kind:'pdf',menu:null}),s);const b=step(a.state,I({kind:'all'}),s);expect(b.pdf!.menuIds.length).toBe(4)
  const old=step({kind:'idle'},I({kind:'undo'}),{...s,lastWriteAt:NOW-11*60_000});expect(old.undo).toBeUndefined();expect(old.reply).toBe('*Non posso annullare*\n\nL’ultima modifica è di più di 10 minuti fa.')
  const ok=step({kind:'idle'},I({kind:'undo'}),{...s,lastWriteAt:NOW-5*60_000});expect(ok.undo).toBe(true)
  // «tutti» in ask_menu (svuota i primi di entrambi) e in ask_dish (tutti gli omonimi)
  const q=step({kind:'idle'},I({kind:'clear',menu:null,sections:['secondi']}),s);expect(q.state.kind).toBe('ask_menu')
  const all=step(q.state,I({kind:'all'}),s);expect(all.actions.length).toBe(7);expect(all.reply.split('Per tornare come prima').length).toBe(2)
  const w=step({kind:'idle'},I({kind:'remove',menu:null,names:['insalata mista']}),s);const wa=step(w.state,I({kind:'all'}),s)
  expect(wa.actions.length).toBe(3);expect(wa.reply).toContain('*Menu Giorno aggiornato*');expect(wa.reply).toContain('*Menu Cena aggiornato*')})

 it('revisione: il Menu di contesto non si legge dai testi fissi del bot; ctxMenuId vince e torna nel risultato',()=>{
  const s0=victoria(),cena=menuId(s0,'Menu Cena'),giorno=menuId(s0,'Menu Giorno')
  const s={...s0,history:[{role:'owner' as const,text:'ciao',at:NOW-60_000},{role:'bot' as const,text:'Ciao! … per esempio «mandami il menu cena».',at:NOW-50_000}]}
  const r=step({kind:'idle'},I({kind:'clear',menu:null,sections:['contorni']}),s);expect(r.state.kind).toBe('ask_menu');expect(r.actions).toEqual([])
  const r2=step({kind:'idle'},I({kind:'clear',menu:null,sections:['contorni']}),{...s,ctxMenuId:giorno});expect(r2.actions.length).toBe(3);expect(r2.ctxMenuId).toBe(giorno)
  expect(step({kind:'idle'},I({kind:'pdf',menu:{alias:'cena'}}),s0).ctxMenuId).toBe(cena)
  for(const t of ['ciao','xyz'])expect(step({kind:'idle'},I({kind:'other',text:t}),s0).reply).not.toMatch(/menu (?:cena|pranzo)»/)})

 it('revisione: dubbio a 3 parti, «2» ripete la domanda; «sì» davanti a una domanda con opzioni la ripete',()=>{
  const c=conv()
  c.say('contorni cena',{kind:'list',menu:{alias:'cena'},replace:false,lists:[{section:'contorni',names:[],doubts:[{one:'fagiolini e patate e carote',parts:['fagiolini','patate','carote']}]}]})
  const r=c.say('2',{kind:'number',n:2});expect(r.actions).toEqual([]);expect(r.reply).toContain('Rispondi *1* se è un piatto solo, *3* se sono separati.')
  const r3=c.say('3',{kind:'number',n:3});expect(vis(c.snap,'Menu Cena','Contorni').slice(-3)).toEqual(['Fagiolini','Patate','Carote']);expect(r3.state.kind).toBe('idle')
  const a=step({kind:'idle'},I({kind:'list',menu:null,replace:false,lists:[{section:'primi',names:['lasagne']}]}),victoria())
  const y=step(a.state,I({kind:'yes'}),victoria());expect(y.state).toEqual(a.state);expect(y.reply).toBe('Nel *Menu Giorno* o nel *Menu Cena*?\n\nRispondi col nome del Menu.');expect(y.actions).toEqual([])})

 it('revisione: «X è finito» con omonimi in più Menu → «Quale…?» con Menu › sottomenu, poi «tutti»',()=>{
  const s=victoria()
  const q=step({kind:'idle'},I({kind:'availability',name:'insalata mista',available:false}),s)
  expect(q.state.kind).toBe('ask_dish');expect(q.reply).toContain('(Menu Giorno › Contorni)');expect(q.reply).toContain('*tutti*');expect(q.actions).toEqual([])
  const one=step(q.state,I({kind:'number',n:2}),s);expect(one.actions.length).toBe(1);expect(one.reply).toMatch(/^\*Segnato finito\*\n\n\*Insalata mista\* \(Menu Cena › Contorni\)\./)
  const all=step(q.state,I({kind:'all'}),s);expect(all.actions.length).toBe(3)
  const t=step({kind:'idle'},I({kind:'availability',name:'nodino alla griglia',available:true}),s);expect(t.actions).toEqual([]);expect(t.reply).toMatch(/\?/)})

 it('revisione: ask_price sopravvive a un comando nuovo e si ripete in coda; annulla con proposta = undo + proposta ripetuta; Haiku <0.8 tiene il testo',()=>{
  const c=conv()
  c.say('nei dolci della carta metti cheesecake',{kind:'list',menu:{alias:'alla carta'},replace:false,lists:[{section:'dolci',names:['cheesecake']}]})
  const r=c.say('mandami il menu cena',{kind:'pdf',menu:{alias:'cena'}});expect(r.pdf).toBeDefined();expect(r.state.kind).toBe('ask_price');expect(r.reply).toContain('A che prezzo metto *Cheesecake*')
  const p=c.say('7',{kind:'number',n:7});expect(p.actions[0]).toMatchObject({kind:'create',name:'Cheesecake',price:7})
  // §7.6 con una scrittura recente: annulla quella e la proposta resta (04/11: la scrittura deve esserci davvero, `lastWriteAt`)
  const d=conv({...victoria(),lastWriteAt:victoria().now});d.say('primi cena',{kind:'list',menu:{alias:'cena'},replace:false,guessed:true,lists:[{section:'primi',names:['pasta e fagioli carbonara']}]})
  const u=d.say('annulla',{kind:'undo'});expect(u.undo).toBe(true);expect(u.state.kind).toBe('propose');expect(u.reply).toContain('*Attenzione: non li ho ancora scritti*')
  // 04/11: senza scritture recenti «annulla» chiude la proposta (prima: «Non ho toccato nulla» e la proposta ripetuta)
  const e=conv();e.say('primi cena',{kind:'list',menu:{alias:'cena'},replace:false,guessed:true,lists:[{section:'primi',names:['pasta e fagioli carbonara']}]})
  const v=e.say('annulla',{kind:'undo'});expect(v.undo).toBeUndefined();expect(v.state.kind).toBe('idle');expect(v.reply).toContain('Lascio stare')
  const low=step({kind:'idle'},{kind:'other',text:'cambiamo il menu cena',confidence:0.3,source:'haiku'},victoria());expect(low.actions).toEqual([]);expect(low.reply).toMatch(/^\*Ok, dimmi i piatti\*\n\nNel \*Menu Cena\*/)})

 it('§7: rimetti, svuota tranne, «sono contorni», guida «cambiamo il menu», prezzo ignorato nei fissi, «il resto resta uguale», sostituzione nella proposta',()=>{
  const c=conv()
  c.say('togli il nodino',{kind:'remove',menu:{alias:'cena'},names:['nodino alla griglia']})
  const back=c.say('rimetti il nodino',{kind:'restore',menu:null,names:['nodino']});expect(back.undo).toBe(true)
  { const d=conv();d.say('togli la cotoletta',{kind:'remove',menu:{alias:'pranzo'},names:['cotoletta di nodino']});const rr=d.say('rimettila',{kind:'other',text:'rimettila'});expect(rr.undo).toBe(true)
    const e2=conv();e2.say('la cotoletta è finita',{kind:'availability',name:'cotoletta di nodino',available:false});expect(e2.say('rimettila',{kind:'other',text:'rimettila'}).actions).toEqual([]) }
  const nf=step({kind:'idle'},I({kind:'restore',menu:null,names:['tiramisù']}),victoria());expect(nf.reply).toMatch(/^\*Non lo trovo fra i piatti tolti\*\nPer rimettere \*Tiramisù\* scrivimi/)
  const k=step({kind:'idle'},I({kind:'clear',menu:{alias:'cena'},sections:'all',keep:['patate al forno']}),victoria());expect(k.actions.length).toBe(9);expect(k.reply).toContain('Resta: *Patate al forno*.')
  const g=step({kind:'idle'},I({kind:'other',text:'cambiamo il menu cena di stasera'}),victoria());expect(g.reply).toBe('*Ok, dimmi i piatti*\n\nNel *Menu Cena* i sottomenu che non nomini restano come sono.\n\nScrivimeli per portata, per esempio «i primi sono carbonara, lasagne».')
  const e=conv();e.say('a cena',{kind:'list',menu:{alias:'cena'},replace:false,guessed:true,lists:[{section:'secondi',names:['patate al forno 5','spinaci']}]})
  expect((e.state as any).lists[0].names).toEqual(['Patate al forno','Spinaci']);expect(e.log[0]!.reply).toContain('*Prezzo non scritto*\nNel Menu a prezzo fisso i piatti non hanno un prezzo')
  const mv=e.say('sono contorni',{kind:'list',menu:null,replace:false,lists:[{section:'contorni',names:[]}]})
  expect((mv.state as any).lists[0].secId).toBe(e.snap.sections.find(x=>x.menu==='Menu Cena'&&x.name==='Contorni')!.id)
  const sw=e.say('togli spinaci metti fagiolini',{kind:'swap',menu:null,out:['spinaci'],in:['fagiolini']});expect(sw.actions).toEqual([]);expect((sw.state as any).lists[0].names).toEqual(['Patate al forno','Fagiolini'])
  const ok=e.say('il resto resta uguale',{kind:'other',text:'il resto resta uguale'});expect(ok.actions.length).toBe(1);expect(vis(e.snap,'Menu Cena','Contorni')).toContain('Fagiolini')})

 it('§7.25: le schede di Haiku non scrivono mai direttamente',()=>{
  const s=victoria(),H=(x:any):Intent=>({confidence:0.95,source:'haiku',...x})
  const r=step({kind:'idle'},H({kind:'remove',menu:{alias:'cena'},names:['nodino alla griglia']}),s)
  expect(r.actions).toEqual([]);expect(r.state.kind).toBe('ask_confirm');expect(r.reply).toBe('*Serve una conferma*\n\nTolgo *Nodino alla griglia* dai *Secondi* del *Menu Cena*?\nNon ho ancora cambiato niente.\n\nRispondi *sì* per toglierlo, *no* per lasciare stare.')
  const y=step(r.state,I({kind:'yes'}),s);expect(y.actions).toEqual([{kind:'delete',id:s.items.find(x=>x.name==='Nodino alla griglia')!.id,soft:true}])
  expect(step(r.state,I({kind:'no'}),s).actions).toEqual([])
  const l=step({kind:'idle'},H({kind:'list',menu:{alias:'cena'},replace:false,lists:[{section:'primi',names:['lasagne']}]}),s);expect(l.actions).toEqual([]);expect(l.state.kind).toBe('propose')
  const c=step({kind:'idle'},H({kind:'clear',menu:{alias:'cena'},sections:'all'}),s);expect(c.actions).toEqual([]);expect(c.reply).toMatch(/^Vuoi \*svuotare\* il \*Menu Cena\*/)
  const a=step({kind:'idle'},H({kind:'availability',name:'nodino alla griglia',available:false}),s);expect(a.actions).toEqual([]);expect(a.reply).toMatch(/^\*Serve una conferma\*\n\nSegno \*Nodino alla griglia\* finito\?/)
  const sw=step({kind:'idle'},I({kind:'swap',menu:{alias:'cena'},out:['nodino alla griglia'],in:['tagliata e salsiccia'],guessed:true}),s)
  expect(sw.actions).toEqual([]);expect(sw.state.kind).toBe('propose');expect(sw.reply).toContain('Tolgo Nodino alla griglia.')})

 it('§7.27/§7.28: prezzo mai nei Menu fissi; scadenze; proposta scaduta detta; testi',()=>{
  const s=victoria()
  const p=step({kind:'idle'},I({kind:'price',name:'nodino alla griglia',price:12,menu:null}),s);expect(p.actions).toEqual([]);expect(p.reply).toBe('*Prezzo non scritto*\nNel Menu a prezzo fisso i piatti non hanno un prezzo: il prezzo è delle opzioni.')
  const ask:State={kind:'ask_menu',text:'{}',options:['m-1']}
  expect(expireState({state:ask,at:NOW-11*60_000},NOW)).toEqual({kind:'idle'})
  expect(expireState({state:{kind:'propose',menuId:'m-1',lists:[],clearIds:['x'],doubts:[]},at:NOW-20*60_000},NOW).kind).toBe('propose')
  const e=step({kind:'idle'},I({kind:'other',text:'xyz'}),{...s,expiredProposal:true});expect(e.reply).toMatch(/^La proposta di prima è scaduta: non ho scritto niente\.\n\n\*Non ho capito\*/)
  expect(step({kind:'idle'},I({kind:'other',text:'xyz'}),{...s,ctxMenuId:menuId(s,'Menu Cena')}).reply).toContain('«mandami il menu cena»')
  const it0=s.items.find(r=>r.menu==='Alla carta')!
  const t=step({kind:'idle'},I({kind:'remove',menu:{alias:'alla carta'},names:[it0.name]}),s);expect(t.reply).toMatch(/^\*Menu Alla carta aggiornato\*\n\n/);expect(t.reply).not.toContain('Menu Menu')})

 it('§7.28: tolti/creati in `recent`; «rimetti X» riprende nome, prezzo e sottomenu',()=>{
  const c=conv(),wh=c.snap.items.find(r=>r.name==='Whisky')!
  const r1=c.say('togli il whisky',{kind:'remove',menu:null,names:['whisky']})
  expect(r1.recent).toEqual({removed:[{name:'Whisky',secId:wh.sectionId,menuId:menuId(c.snap,'Drinks'),price:wh.price}],created:[]})
  c.say('ciao',{kind:'other',text:'ciao'})
  const r2=c.say('rimetti whisky a 6',{kind:'restore',menu:null,names:['whisky a 6']})
  expect(r2.actions).toEqual([{kind:'create',sectionId:wh.sectionId,name:'Whisky',price:6,description:null}]);expect(r2.reply).toContain('Whisky (rimesso)');expect(r2.reply).toContain('Rimesso: *Whisky*.')})

 it('proposta senza dubbi: «1», «insieme», «separati» non la chiudono mai',()=>{
  const c=conv()
  c.say('primi cena',{kind:'list',menu:{alias:'cena'},replace:false,guessed:true,lists:[{section:'primi',names:['carbonara','lasagne']}]})
  const st=c.state
  const n=c.say('1',{kind:'number',n:1});expect(n.actions).toEqual([]);expect(n.state).toEqual(st);expect(n.reply).toMatch(/^\*Non ho capito il numero\*\n\n[\s\S]*\n\nRispondi \*sì\* per scriverli/);expect(n.reply).toContain('• Carbonara')
  const j=c.say('insieme',{kind:'join'});expect(j.actions).toEqual([]);expect(j.state).toEqual(st);expect(j.reply).toMatch(/^Quali piatti unisco\?/)
  const p=c.say('separati',{kind:'split'});expect(p.actions).toEqual([]);expect(p.state).toEqual(st);expect(p.reply).toMatch(/^Quale piatto divido\?/)
  const y=c.say('sì',{kind:'yes'});expect(y.actions.length).toBe(2)})

 it('attesa/cortesia: «un attimo», «ora te li mando» → aspetto, lo stato resta',()=>{
  for(const t of ['un attimo','aspetta','ora te li mando','ok dopo','ci penso','tra poco']){const r=step({kind:'idle'},I({kind:'other',text:t}),victoria());expect(r.reply).toBe('*Va bene, aspetto*\n\nQuando vuoi scrivimi i piatti.');expect(r.actions).toEqual([])}
  const c=conv();c.say('svuota i contorni del pranzo',{kind:'clear',menu:{alias:'pranzo'},sections:['contorni']})
  const r=c.say('un momento',{kind:'other',text:'un momento'});expect(r.reply).toBe('*Va bene, aspetto*\n\nAspetto i piatti dei *Contorni* del *Menu Giorno*.');expect(r.state.kind).toBe('names_ctx')
  expect(step({kind:'idle'},I({kind:'other',text:'boh'}),victoria()).reply).toMatch(/^\*Non ho capito\*/)})

 it('§7.29: «svuota tutto» senza il Menu detto → conferma; col Menu detto → diretto',()=>{
  const s={...victoria(),ctxMenuId:''}
  const g=menuId(s,'Menu Giorno'),c0=step({kind:'idle'},I({kind:'clear',menu:null,sections:'all'}),{...s,ctxMenuId:g})
  expect(c0.actions).toEqual([]);expect(c0.state.kind).toBe('ask_confirm');expect(c0.reply).toBe('*Serve una conferma*\n\nSvuoto tutto il *Menu Giorno* (tutti i 6 piatti)?\nNon ho ancora cambiato niente.\n\nRispondi *sì* per svuotarlo, *no* per lasciare stare.')
  expect(step(c0.state,I({kind:'yes'}),s).actions.length).toBe(6)
  expect(step({kind:'idle'},I({kind:'clear',menu:null,sections:'all'}),victoria()).state.kind).toBe('ask_menu')
  expect(step({kind:'idle'},I({kind:'clear',menu:{alias:'pranzo'},sections:'all'}),victoria()).actions.length).toBe(6)})

 it('§7.30: piatti senza portata → portata dal nome, gli altri «In quale sottomenu…?», sempre proposta',()=>{
  const c=conv();c.say('svuota il menu pranzo',{kind:'clear',menu:{alias:'pranzo'},sections:'all'})
  const r=c.say('lasagna al forno cotoletta alla milanese tris di mare',{kind:'list',menu:null,replace:false,guessed:true,lists:[{section:'',names:['lasagna al forno','cotoletta alla milanese','tris di mare']}]})
  expect(r.actions).toEqual([]);expect(r.state.kind).toBe('ask_section');expect(r.reply).toContain('In quale sottomenu metto *Tris di mare*?');expect(r.reply).toContain('Non li ho ancora scritti')
  const r2=c.say('2',{kind:'number',n:2});expect(r2.actions).toEqual([]);expect(r2.state.kind).toBe('propose')
  const r3=c.say('sì',{kind:'yes'});expect(r3.actions.length).toBe(3);expect(vis(c.snap,'Menu Giorno','Secondi')).toContain('Tris di mare')})

 it('§7.31: «no erano i primi» sposta i piatti appena scritti, con conferma',()=>{
  const c=conv();c.say('svuota il menu pranzo',{kind:'clear',menu:{alias:'pranzo'},sections:'all'})
  c.say('nei secondi tagliata, orata',{kind:'list',menu:null,replace:false,lists:[{section:'secondi',names:['tagliata','orata']}]})
  const q=c.say('no erano i primi',{kind:'move_recent',section:'primi'})
  expect(q.actions).toEqual([]);expect(q.reply).toBe('*Serve una conferma*\n\nSposto *Tagliata* e *Orata* dai *Secondi* ai *Primi* del *Menu Giorno*?\nNon ho ancora cambiato niente.\n\nRispondi *sì* per spostarli, *no* per lasciare stare.')
  const y=c.say('sì',{kind:'yes'});expect(vis(c.snap,'Menu Giorno','Primi')).toEqual(['Tagliata','Orata']);expect(vis(c.snap,'Menu Giorno','Secondi')).toEqual([]);expect(y.reply).toContain('Spostati: *Tagliata* e *Orata*.')
  const m=c.say('era il menu cena',{kind:'move_recent',menu:{alias:'cena'}});expect(m.reply).toMatch(/^\*Serve una conferma\*\n\nSposto \*Tagliata\* e \*Orata\* dal \*Menu Giorno\* al \*Menu Cena\*/)
  expect(step({kind:'idle'},I({kind:'move_recent',section:'primi'}),victoria()).reply).toBe('Quali piatti sposto?\n\nScrivimi per esempio «sposta tagliata nei primi».')})

 it('§7.32/§7.33: domande di lettura e prezzo delle opzioni',()=>{
  const s=victoria()
  expect(step({kind:'idle'},I({kind:'ask_info',what:'presence',name:'gnocchi sorrentina',menu:null}),s).reply).toBe('*Sì, c’è*\n\n*Gnocchi sorrentina* nei *Primi* del *Menu Cena*.')
  expect(step({kind:'idle'},I({kind:'ask_info',what:'presence',name:'carbonara',menu:{alias:'pranzo'}}),s).reply).toBe('*No*\n\nNel *Menu Giorno* non c’è *Carbonara*.')
  const f=step({kind:'idle'},I({kind:'ask_info',what:'formulas',menu:{alias:'pranzo'}}),s);expect(f.reply).toBe('*Prezzi del Menu Giorno*\n\n• *Completo* 12 €\n• *Solo primo* 9 €\n• *Solo secondo* 10 €');expect(f.actions).toEqual([])
  expect(step({kind:'idle'},I({kind:'ask_info',what:'section',section:'contorni',menu:{alias:'cena'}}),s).reply).toBe('*Contorni* del *Menu Cena*:\n• Zucchine trifolate\n• Insalata mista\n• Patate al forno')
  const q=step({kind:'idle'},I({kind:'formula_price',menu:{alias:'pranzo'},formula:'completo',price:13}),s)
  expect(q.actions).toEqual([]);expect(q.reply).toBe('*Serve una conferma*\n\nMetto *Completo* del *Menu Giorno* a 13 €?\nNon ho ancora cambiato niente.\n\nRispondi *sì* per cambiarlo, *no* per lasciare stare.')
  const y=step(q.state,I({kind:'yes'}),s);expect(y.actions[0]).toMatchObject({kind:'set_formula',name:'Completo',price:13,before:12})
  const w=step({kind:'idle'},I({kind:'formula_price',menu:{alias:'pranzo'},formula:null,price:15}),s);expect(w.reply).toMatch(/^Quale opzione del \*Menu Giorno\*\?\n1\. Completo 12 €/)
  const w2=step(w.state,I({kind:'number',n:2}),s);expect(w2.reply).toBe('*Serve una conferma*\n\nMetto *Solo primo* del *Menu Giorno* a 15 €?\nNon ho ancora cambiato niente.\n\nRispondi *sì* per cambiarlo, *no* per lasciare stare.')})

 it('§7.38: prezzo non detto → opzione, poi cifra, poi scrittura diretta; «tutti» = tutte le opzioni (conferma se la cifra era nel comando)',()=>{
  const s=victoria()
  const a=step({kind:'idle'},I({kind:'formula_price',menu:{alias:'pranzo'},formula:null,price:0}),s);expect(a.actions).toEqual([]);expect(a.reply).toMatch(/^Quale opzione del \*Menu Giorno\*\?/)
  const b=step(a.state,I({kind:'other',text:'completo'}),s);expect(b.actions).toEqual([]);expect(b.state).toMatchObject({kind:'ask_formula_price',formula:'Completo'});expect(b.reply).toBe('A che prezzo metto *Completo* del *Menu Giorno* (ora 12 €)?\n\nScrivimi per esempio «16» o «16,50».')
  const c=step(b.state,I({kind:'number',n:16}),s);expect(c.actions).toEqual([expect.objectContaining({kind:'set_formula',name:'Completo',price:16,before:12})]);expect(c.state.kind).toBe('idle');expect(c.reply).toContain('*Completo* del *Menu Giorno*: da 12 € a *16 €*.')
  const n=step(b.state,I({kind:'no'}),s);expect(n.actions).toEqual([]);expect(n.state.kind).toBe('idle')
  // «2» alla domanda sulla cifra sembra un numero di opzione: conferma, non scrittura
  const two=step(b.state,I({kind:'number',n:2}),s);expect(two.actions).toEqual([]);expect(two.reply).toBe('*Serve una conferma*\n\nMetto *Completo* del *Menu Giorno* a 2 €?\nNon ho ancora cambiato niente.\n\nRispondi *sì* per cambiarlo, *no* per lasciare stare.');expect(step(two.state,I({kind:'no'}),s).actions).toEqual([])
  // revisione 02/11: cifre fuori misura e schede di Haiku → conferma; piatto, altro Menu, opzione diversa → non è la risposta (la domanda si ripete in coda)
  for(const n of [1650,3.5,45,1.5]){const r=step(b.state,I({kind:'number',n}),s);expect(r.actions,String(n)).toEqual([]);expect(r.state.kind,String(n)).toBe('ask_confirm')}
  const hk=step(b.state,{kind:'number',n:15,confidence:0.95,source:'haiku'},s);expect(hk.actions).toEqual([]);expect(hk.state.kind).toBe('ask_confirm')
  const dish=step(b.state,I({kind:'price',name:'margherita',price:8,menu:null}),s);expect(dish.actions).toEqual([expect.objectContaining({kind:'price',price:8})]);expect(dish.state).toMatchObject({kind:'ask_formula_price',formula:'Completo'});expect(dish.reply).toContain('A che prezzo metto *Completo*')
  const oth=step(b.state,I({kind:'formula_price',menu:{alias:'cena'},formula:'completo',price:18}),s);expect(oth.actions).toEqual([]);expect(oth.reply).toContain('Metto *Completo* del *Menu Cena* a 18 €?')
  const all=step(a.state,I({kind:'all'}),s);const one=step(all.state,I({kind:'formula_price',menu:{alias:'pranzo'},formula:'completo',price:16}),s);expect(one.actions).toEqual([]);expect(one.reply).toContain('Metto *Completo* del *Menu Giorno* a 16 €?')
  const allDish=step(all.state,I({kind:'price',name:'margherita',price:8,menu:null}),s);expect(allDish.actions).toHaveLength(1);expect(allDish.actions[0]).toMatchObject({kind:'price',price:8})
  // un comando nuovo non spegne la domanda: si ripete in coda (§7.22)
  const k=step(b.state,I({kind:'pdf',menu:{alias:'cena'}}),s);expect(k.pdf).toBeDefined();expect(k.state).toMatchObject({kind:'ask_formula_price',formula:'Completo'});expect(k.reply).toContain('A che prezzo metto *Completo*')
  const d=step({kind:'idle'},I({kind:'formula_price',menu:{alias:'cena'},formula:'completo',price:0}),s);expect(d.state).toMatchObject({kind:'ask_formula_price',formula:'Completo'});expect(d.reply).toContain('(ora 16,90 €)')
  const t=step(a.state,I({kind:'all'}),s);expect(t.state).toMatchObject({kind:'ask_formula_price',formula:'*'});expect(t.reply).toMatch(/^A che prezzo metto tutte le opzioni del \*Menu Giorno\*/)
  const t2=step(t.state,I({kind:'number',n:16}),s);expect(t2.actions.map((x:any)=>x.name)).toEqual(['Completo','Solo primo','Solo secondo']);expect(t2.actions.every((x:any)=>x.kind==='set_formula'&&x.price===16)).toBe(true)
  const w=step({kind:'idle'},I({kind:'formula_price',menu:{alias:'pranzo'},formula:null,price:15}),s)
  const wa=step(w.state,I({kind:'all'}),s);expect(wa.actions).toEqual([]);expect(wa.reply).toBe('*Serve una conferma*\n\nMetto tutte le opzioni del *Menu Giorno* a 15 €?\nNon ho ancora cambiato niente.\n\n• Completo\n• Solo primo\n• Solo secondo\n\nRispondi *sì* per cambiarli, *no* per lasciare stare.')
  const wy=step(wa.state,I({kind:'yes'}),s);expect(wy.actions).toHaveLength(3);expect(wy.actions.every((x:any)=>x.kind==='set_formula'&&x.price===15)).toBe(true)})

 it('§7.34: sposta un piatto già in carta, «cosa ho messo oggi», rinomina, «come ieri»',()=>{
  const c=conv()
  const q=c.say('nei primi della cena metti il nodino alla griglia',{kind:'list',menu:{alias:'cena'},replace:false,lists:[{section:'primi',names:['nodino alla griglia']}]})
  expect(q.actions).toEqual([]);expect(q.reply).toBe('*Serve una conferma*\n\nSposto *Nodino alla griglia* dai *Secondi* ai *Primi* del *Menu Cena*?\nNon ho ancora cambiato niente.\n\nRispondi *sì* per spostarlo, *no* per lasciare stare.')
  const y=c.say('sì',{kind:'yes'});expect(vis(c.snap,'Menu Cena','Primi')).toContain('Nodino alla griglia');expect(vis(c.snap,'Menu Cena','Secondi')).not.toContain('Nodino alla griglia');expect(y.reply).toContain('Spostato: *Nodino alla griglia*.')
  c.say('nei contorni della cena metti spinaci, carote',{kind:'list',menu:{alias:'cena'},replace:false,lists:[{section:'contorni',names:['spinaci','carote']}]})
  expect(c.say('cosa ho messo oggi?',{kind:'ask_info',what:'recent',menu:null}).reply).toBe('*Oggi hai messo*\n\n*Primi*\n• Nodino alla griglia\n\n*Contorni*\n• Spinaci\n• Carote')
  const now=step({kind:'idle'},I({kind:'ask_info',what:'recent',menu:null}),{...victoria(),ctxMenuId:menuId(victoria(),'Menu Giorno')});expect(now.reply).toMatch(/^Adesso nel \*Menu Giorno\*:\n\n\*Primi\*\n• nessun piatto/);expect(now.actions).toEqual([])
  // 08/11 (decisione Manuel): i nomi di Menu e sottomenu si cambiano anche dalla chat → come si fa (prima «Si fa dalla dashboard»)
  for(const t of ['voglio cambiare il nome del menu pranzo','rinomina i primi in paste'])expect(step({kind:'idle'},I({kind:'other',text:t}),victoria()).reply).toBe(RENAME_STRUCT_HOW)
  const ie=step({kind:'idle'},I({kind:'restore',menu:null,names:['come ieri']}),victoria());expect(ie.actions).toEqual([]);expect(ie.reply).toMatch(/^\*Non posso tornare al menu di ieri\*/)
  const il=step({kind:'idle'},I({kind:'list',menu:{alias:'pranzo'},replace:false,lists:[{section:'primi',names:['come ieri']}]}),victoria());expect(il.actions).toEqual([]);expect(il.reply).toMatch(/^\*Non posso tornare al menu di ieri\*/)})

 it('§7.35–37: refusi nei nomi nuovi chiesti, «così com’è», fuori perimetro, «sì» dopo una scrittura',()=>{
  const c=conv()
  const r=c.say('nei primi della cena inserisci risoto ai fungi',{kind:'list',menu:{alias:'cena'},replace:false,lists:[{section:'primi',names:['risoto ai fungi']}]})
  expect(r.actions).toEqual([]);expect(r.state.kind).toBe('propose');expect(r.reply).toContain('Ho letto «risoto ai fungi» come *Risotto ai funghi*.\n\nVa bene? Rispondi *sì*, oppure *così com\'è* per scriverlo esattamente come l\'hai scritto.')
  expect((r.state as any).original).toEqual({'Risotto ai funghi':'Risoto ai fungi'})
  const st=r.state
  const y=step(st,I({kind:'yes'}),c.snap);expect(y.actions[0]).toMatchObject({kind:'create',name:'Risotto ai funghi'})
  const w=step(st,I({kind:'as_written'}),c.snap);expect(w.actions[0]).toMatchObject({kind:'create',name:'Risoto ai fungi'})
  const ok=conv().say('nei primi della cena inserisci gnocchi sorrentina, carbonara',{kind:'list',menu:{alias:'cena'},replace:false,lists:[{section:'primi',names:['gnocchi sorrentina','carbonara']}]});expect(ok.state.kind).toBe('idle')
  const d=conv();d.say('nei contorni della cena metti spinaci, carote',{kind:'list',menu:{alias:'cena'},replace:false,lists:[{section:'contorni',names:['spinaci','carote']}]})
  expect(d.say('sì',{kind:'yes'}).reply).toBe('*È già scritto*\n\nNel *Menu Cena* ci sono già:\n\n*Contorni*\n• Spinaci\n• Carote\n\nVuoi cambiare qualcosa?');expect(d.say('ok',{kind:'other',text:'ok'}).reply).toMatch(/^\*È già scritto\*/)
  const sc=step({kind:'idle'},I({kind:'other',text:'voglio fare uno sconto del 10%'}),victoria());expect(sc.actions).toEqual([]);expect(sc.reply).toBe('*Si fa dalla dashboard*\n\nGli sconti e le offerte si fanno dalla dashboard.\n\nQui cambio i piatti del menu: per esempio «i primi sono carbonara, lasagne».')
  expect(step({kind:'idle'},I({kind:'other',text:'come metto la foto della pizza'}),victoria()).reply).toMatch(/^\*Si fa dalla dashboard\*\n\nLe foto dei piatti/)})

 it('§7.35/§7.37 forma: più refusi in una riga; «è già scritto» solo dell’ultimo gruppo, col Menu',()=>{
  const c=conv()
  const r=c.say('nei secondi della cena cotoleta, arosto',{kind:'list',menu:{alias:'cena'},replace:false,lists:[{section:'secondi',names:['cotoleta','arosto']}]})
  expect(r.reply).toContain('Ho letto «cotoleta» come *Cotoletta* e «arosto» come *Arrosto*.\n\nVa bene? Rispondi *sì*, oppure *così com\'è* per scriverli esattamente come li hai scritti.')
  expect(r.reply.match(/Ho letto/g)!.length).toBe(1)
  const d=conv();d.say('primi cena',{kind:'list',menu:{alias:'cena'},replace:false,lists:[{section:'primi',names:['lasagne']}]})
  d.say('primi pranzo',{kind:'list',menu:{alias:'pranzo'},replace:false,lists:[{section:'primi',names:['carbonara','gricia']}]})
  const y=d.say('sì',{kind:'yes'});expect(y.reply).toBe('*È già scritto*\n\nNel *Menu Giorno* ci sono già:\n\n*Primi*\n• Carbonara\n• Gricia\n\nVuoi cambiare qualcosa?');expect(y.reply).not.toContain('**')})
})

describe('03/11 vocali: un «sì» letto dal modello su un vocale non scrive la proposta',()=>{
 it('vocale + sì da Haiku → chiede per testo, proposta intatta; sì dalle regole → scrive; testo + sì da Haiku → scrive come prima',()=>{
  const mk=(voice:boolean)=>{const s=victoria();const c=conv(voice?{...s,voice:true}:s)
   const r1=c.say('primi …',{kind:'list',menu:{alias:'cena'},replace:false,lists:[{section:'primi',names:['tortellini','panna e prosciutto','linguine']}],guessed:true})
   expect(r1.actions).toEqual([]);expect(r1.state.kind).toBe('propose');return c}
  const v=mk(true);const r=v.say('si va bene dai',{kind:'yes',confidence:0.9,source:'haiku'} as any)
  expect(r.actions).toEqual([]);expect(r.state.kind).toBe('propose');expect(r.reply).toContain('Dal vocale non sono sicuro che sia un sì');expect(r.reply).toContain('Tortellini')
  const r2=v.say('sì',{kind:'yes'});expect(r2.actions.length).toBeGreaterThan(0);expect(r2.state.kind).toBe('idle')
  const t=mk(false);const r3=t.say('si va bene dai',{kind:'yes',confidence:0.9,source:'haiku'} as any);expect(r3.actions.length).toBeGreaterThan(0)})
})
