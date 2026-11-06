// Fuzz generativo 3 (06/11 giro 4): VOCALI. Atomi puliti uniti come li scrive la trascrizione (spazio, « e », « poi », virgola), tutto minuscolo: a voce
// con più richieste il v3 deve proporre un piano numerato (niente scritto), e dopo «sì» il menu deve essere quello della sequenza scritta A, B, C.
// «al modello» (le regole non leggono un pezzo: in produzione legge Haiku) non è un difetto. Seme fisso. BOT_V3_FUZZ3_N (default 300).
import {describe,expect,it,vi} from 'vitest'
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)

const ATOMS=['togli la bruschetta','togli la caprese','togli il merluzzo in umido','togli la marinara','togli le zucchine trifolate dal menu cena','togli il tartufo bianco',
 'la margherita è finita','il merluzzo in umido è finito','le carote prezzemolate sono finite','il nodino alla griglia è finito','la siciliana è finita',
 'mandami il menu cena','mandami il menu giorno','la bruschetta a 7','la margherita a 8','il caffè a 1,20',
 'nei contorni del menu cena metti patate lesse','nei dolci metti il tiramisù a 5','nei primi del menu giorno metti la carbonara','svuota i contorni del menu giorno','svuota i primi del menu cena']
const JOIN=[' ',' ',' e ',' poi ',', ',' e poi ']
const N=Number(process.env.BOT_V3_FUZZ3_N||300)
const rnd=(seed:number)=>()=>{seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}
const vis=(w:any)=>JSON.stringify((w?.menus??[]).map((m:any)=>[m.name,(m.sections??[]).map((s:any)=>[s.name,s.items.filter((i:any)=>!i.hidden).map((i:any)=>[i.name,i.price,i.available!==false])])]))
const toModel=(r:string)=>/\*Non ho capito(?: una parte)?\*|non l’ho capit|non le ho capite/.test(r),hasPdf=(r:string)=>/pdf/i.test(r)

describe('v3 — fuzz 3: vocali senza punteggiatura → piano → sì',()=>{
 it(`${N} vocali`,async()=>{
  const {runConversation}=await import('../../apps/server/src/bot-v3/harness.ts')
  const base=vis((await runConversation(['ciao'],'victoria')).menus[0])
  const clean:string[]=[];for(const a of ATOMS){const r=await runConversation([a],'victoria');if((vis(r.menus.at(-1))!==base||hasPdf(r.replies[0]!))&&!/\?/.test(r.replies[0]!.replace(/https?:\/\/\S+/g,''))&&!toModel(r.replies[0]!))clean.push(a)}
  const R=rnd(20261106);const pick=<T,>(xs:T[])=>xs[Math.floor(R()*xs.length)]!
  const fails:string[]=[];let ok=0,model=0,conflict=0
  for(let n=0;n<N;n++){
   const k=R()<0.6?2:3,atoms:string[]=[];while(atoms.length<k){const a=pick(clean);if(!atoms.includes(a))atoms.push(a)}
   let text=atoms[0]!;for(let i=1;i<k;i++)text+=pick(JOIN)+atoms[i]!;text=text.toLowerCase().replace(/,\s/g,' ')
   const seq=await runConversation(atoms,'victoria'),one=await runConversation([{voice:text},'sì'],'victoria')
   const r1=one.replies[0]!,r2=one.replies[1]!,want=vis(seq.menus.at(-1)),after1=vis(one.menus[1]),got=vis(one.menus.at(-1))
   if(toModel(r1)&&after1===base){model++;continue}
   if(/due cose diverse/.test(r1)){conflict++;continue}
   const planned=/Ho capito così, in ordine/.test(r1)&&after1===base
   if(planned&&got===want&&hasPdf(r2)===seq.replies.some(hasPdf)){ok++;continue}
   fails.push(`#${n} «${text}»\n   ${!planned?(after1!==base?'SCRITTO senza piano':'nessun piano'):'dopo «sì» menu '+(got===want?'uguale':'DIVERSO')+(hasPdf(r2)===seq.replies.some(hasPdf)?'':' / PDF diverso')}\n   r1: ${r1.replace(/\n/g,' ⏎ ').slice(0,260)}\n   r2: ${r2.replace(/\n/g,' ⏎ ').slice(0,200)}`)}
  const summary=`fuzz3 vocali: ${ok} ok, ${model} al modello, ${conflict} conflitti, ${fails.length} difetti su ${N} (atomi puliti ${clean.length}/${ATOMS.length})`;console.log(summary);if(process.env.BOT_V3_FUZZ_OUT)(await import('node:fs')).appendFileSync(process.env.BOT_V3_FUZZ_OUT,summary+'\n')
  expect(fails,fails.join('\n')).toEqual([])},900000)})
