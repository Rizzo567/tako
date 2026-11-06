// Fuzz generativo del v3 (piano «alla perfezione» 06/11, fase 2 — cancello G2 «copertura»): richieste atomiche PULITE su Victoria (da sole scrivono,
// mandano il PDF o segnano una disponibilità senza domande) combinate a caso in coppie e terne con connettivi diversi e mutazioni «da titolare»
// (maiuscole, cortesia davanti/dietro, spazi doppi, accenti persi). Proprietà §1.20: «A e B» in un messaggio = «A» poi «B» in due messaggi
// (stesso menu finale, stesso PDF). Se le regole non leggono il messaggio unico (va al modello: qui il lettore finto risponde «other»), il caso si
// conta «al modello» e non è un difetto: il difetto è un menu finale DIVERSO con le regole che hanno letto (una richiesta persa o una scrittura
// sbagliata). Seme fisso: riproducibile. BOT_V3_FUZZ_N per cambiare il numero di combinazioni (default 300).
import {describe,expect,it,vi} from 'vitest'
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)

const ATOMS=[
 'togli la bruschetta','togli la caprese','togli il merluzzo in umido','togli la marinara','togli le zucchine trifolate dal menu cena','togli il tartufo bianco',
 'la margherita è finita','il merluzzo in umido è finito','le carote prezzemolate sono finite','il nodino alla griglia è finito','la siciliana è finita',
 'mandami il menu cena','mandami il menu giorno','mandami il menu alla carta',
 'la bruschetta a 7','la margherita a 8','la tagliata rucola e grana a 22','il caffè a 1,20',
 'nei contorni del menu cena metti patate lesse','nei dolci metti il tiramisù a 5','nei primi del menu giorno metti la carbonara',
 'svuota i contorni del menu giorno','svuota i primi del menu cena']
const JOINERS=[' e ',', ',' poi ',', poi ','\n','. ',' e poi ','; ',' inoltre ',' e anche ']
const MUT:[string,(s:string)=>string][]=[['=',s=>s],['Maiuscola',s=>s[0]!.toUpperCase()+s.slice(1)],['ciao davanti',s=>'ciao, '+s],['grazie dietro',s=>s+' grazie'],
 ['spazi doppi',s=>s.replace(/ /g,'  ')],['senza accenti',s=>s.replace(/è/g,'e').replace(/é/g,'e')],['TUTTO MAIUSCOLO',s=>s.toUpperCase()]]
const N=Number(process.env.BOT_V3_FUZZ_N||300)
const rnd=(seed:number)=>()=>{seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}
const vis=(w:any)=>JSON.stringify((w?.menus??[]).map((m:any)=>[m.name,(m.sections??[]).map((s:any)=>[s.name,s.items.filter((i:any)=>!i.hidden).map((i:any)=>[i.name,i.price,i.available!==false])])]))
const hasPdf=(r:string)=>/pdf/i.test(r),asks=(r:string)=>/\?/.test(r.replace(/https?:\/\/\S+/g,''))
const toModel=(r:string)=>/\*Non ho capito(?: una parte)?\*|Non ho capito la parte|non l’ho capit/.test(r)

describe('v3 — fuzz generativo: A e B (e C) == A, B, C',()=>{
 it(`${N} combinazioni con seme fisso`,async()=>{
  const {runConversation}=await import('../../apps/server/src/bot-v3/harness.ts')
  // 1. qualifica gli atomi: da soli scrivono/PDF/disponibilità senza domande e senza modello
  const clean:string[]=[],base=vis((await runConversation(['ciao'],'victoria')).menus[0])
  for(const a of ATOMS){const r=await runConversation([a],'victoria');const changed=vis(r.menus.at(-1))!==base;if((changed||hasPdf(r.replies[0]!))&&!asks(r.replies[0]!)&&!toModel(r.replies[0]!))clean.push(a)}
  expect(clean.length,'atomi puliti: '+clean.join(' | ')).toBeGreaterThanOrEqual(12)
  const R=rnd(20261106);const pick=<T,>(xs:T[])=>xs[Math.floor(R()*xs.length)]!
  const fails:string[]=[];let ok=0,model=0,conflict=0
  const sigWordsOf=(t:string)=>new Set(t.toLowerCase().split(/\W+/).filter(w=>w.length>=5&&!['togli','menu','giorno','mandami','svuota','metti','finita','finito','finite','contorni','primi','dolci','carta'].includes(w)))
  for(let n=0;n<N;n++){
   const k=R()<0.7?2:3,atoms:string[]=[];while(atoms.length<k){const a=pick(clean);if(!atoms.includes(a))atoms.push(a)}
   const [mn,mut]=pick(MUT);let text=atoms[0]!;for(let i=1;i<k;i++)text+=pick(JOINERS)+atoms[i]!;text=mut(text)
   const seq=await runConversation(atoms,'victoria'),one=await runConversation([text],'victoria')
   const r1=one.replies[0]!,want=vis(seq.menus.at(-1)),got=vis(one.menus.at(-1))
   if(got===want&&hasPdf(r1)===seq.replies.some(hasPdf)){ok++;continue}
   if(toModel(r1)&&got===base){model++;continue} // le regole non hanno letto: decide il modello (qui assente)
   // §1.18: due atomi sullo stesso piatto (prezzo poi togli, finito poi togli) → quella parte si chiede: è la scelta del capitolato, non un difetto
   // (dal 06/11 la parte in conflitto si chiede e il resto si fa: il menu finale differisce dalla sequenza SOLO per quel piatto)
   if(/due cose diverse/.test(r1)&&atoms.some((x,i)=>atoms.some((y,j)=>i<j&&[...sigWordsOf(x)].some(w=>sigWordsOf(y).has(w))))){conflict++;continue}
   fails.push(`#${n} [${mn}] «${text.replace(/\n/g,'⏎')}»\n   atteso ${seq.replies.some(hasPdf)?'PDF ':''}${want===base?'(menu invariato)':''}\n   risposta: ${r1.replace(/\n/g,' ⏎ ').slice(0,260)}\n   menu ${got===want?'uguale':'DIVERSO'}`)}
  const summary=`fuzz v3: ${ok} ok, ${model} al modello, ${conflict} domande di conflitto (§1.18), ${fails.length} difetti su ${N} (atomi puliti ${clean.length}/${ATOMS.length})`;console.log(summary);if(process.env.BOT_V3_FUZZ_OUT)(await import('node:fs')).appendFileSync(process.env.BOT_V3_FUZZ_OUT,summary+'\n')
  expect(fails,fails.join('\n')).toEqual([])},600000)})
