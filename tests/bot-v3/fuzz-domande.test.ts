// Fuzz generativo 2 (06/11 giro 2): atomi che da soli fanno una DOMANDA (sottomenu assente, piatto senza sottomenu, omonimi, «quale Menu?», conferma)
// combinati con atomi puliti. Proprietà: niente scritto che la sequenza non scriva (menu del messaggio unico ⊆ menu della sequenza per i piatti toccati,
// qui: uguale o invariato), e il messaggio unico FINISCE con una domanda che nomina il piatto/sottomenu dell'atomo-domanda (la coda §1.16 non la perde).
// «al modello» (regole non bastano) non è un difetto. Seme fisso. BOT_V3_FUZZ2_N (default 250).
import {describe,expect,it,vi} from 'vitest'
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)

const ASK:{m:string,key:RegExp}[]=[
 {m:'nei dolci del menu giorno metti il tiramisù a 5',key:/tiramis/i},
 {m:'metti la carbonara a 10',key:/carbonara/i},
 {m:"togli l'insalata mista",key:/insalata mista/i},
 {m:'la tagliata a 22',key:/tagliata/i},
 {m:'svuota i contorni',key:/contorni/i},
 {m:'svuota i primi',key:/primi/i},
 {m:'elimina il menu cena',key:/cena/i},
 {m:'nei secondi metti pollo arrosto',key:/pollo arrosto/i}]
const CLEAN=['togli la bruschetta','togli la caprese','la margherita è finita','il merluzzo in umido è finito','mandami il menu cena','la bruschetta a 7','nei contorni del menu cena metti patate lesse','togli la marinara']
const JOINERS=[' e ',', ',' poi ',', poi ','\n','. ',' e poi ','; ']
const N=Number(process.env.BOT_V3_FUZZ2_N||250)
const rnd=(seed:number)=>()=>{seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}
const vis=(w:any)=>JSON.stringify((w?.menus??[]).map((m:any)=>[m.name,(m.sections??[]).map((s:any)=>[s.name,s.items.filter((i:any)=>!i.hidden).map((i:any)=>[i.name,i.price,i.available!==false])])]))
const asks=(r:string)=>/\?/.test(r.replace(/https?:\/\/\S+/g,'')),toModel=(r:string)=>/\*Non ho capito(?: una parte)?\*|non l’ho capit|non le ho capite/.test(r)

describe('v3 — fuzz 2: atomi-domanda + atomi puliti',()=>{
 it(`${N} combinazioni`,async()=>{
  const {runConversation}=await import('../../apps/server/src/bot-v3/harness.ts')
  const V2=await import('../../apps/server/src/bot-v2/harness.ts')
  const base=vis((await runConversation(['ciao'],'victoria')).menus[0])
  const askOk:typeof ASK=[];for(const a of ASK){const r=await runConversation([a.m],'victoria');if(asks(r.replies[0]!)&&vis(r.menus.at(-1))===base&&!toModel(r.replies[0]!))askOk.push(a)}
  expect(askOk.length,'atomi-domanda validi: '+askOk.map(a=>a.m).join(' | ')).toBeGreaterThanOrEqual(5)
  const R=rnd(20261106);const pick=<T,>(xs:T[])=>xs[Math.floor(R()*xs.length)]!
  const fails:string[]=[],info:string[]=[];let ok=0,model=0,likeV2=0
  for(let n=0;n<N;n++){
   const a=pick(askOk),c=pick(CLEAN),first=R()<0.5,atoms=first?[a.m,c]:[c,a.m],text=atoms[0]+pick(JOINERS)+atoms[1]
   const seq=await runConversation(atoms,'victoria'),one=await runConversation([text],'victoria')
   const r1=one.replies[0]!,got=vis(one.menus.at(-1)),want=vis(seq.menus.at(-1))
   if(toModel(r1)&&got===base){model++;continue}
   const wrote=got!==base&&got!==want // scritto qualcosa che la sequenza non scrive
   const seqQ=seq.replies.find(x=>asks(x))??'',seqQPara=seqQ.split(/\n{2,}/).find(p=>/\?/.test(p))??'§'
   const askKept=asks(r1)&&(a.key.test(r1)||r1.includes(seqQPara))
   if(!wrote&&askKept){ok++;continue}
   if(!wrote&&!askKept&&a.key.test(r1)){info.push(`#${n} domanda non in coda ma piatto nominato: «${text.replace(/\n/g,'⏎')}» → ${r1.replace(/\n/g,' ⏎ ').slice(0,160)}`);ok++;continue}
   // oracolo «mai regredire»: stesso menu e stessa presenza di domanda del v2 sullo stesso messaggio unico = lettura intera legittima
   {const v2=await V2.runConversation([text],'victoria');const r2=v2.replies[0]!;if(vis(v2.menus.at(-1))===got&&asks(r2)===asks(r1)){likeV2++;continue}}
   fails.push(`#${n} «${text.replace(/\n/g,'⏎')}»\n   ${wrote?'SCRITTO qualcosa che la sequenza non scrive':'domanda PERSA (non nomina '+a.key+')'}\n   risposta: ${r1.replace(/\n/g,' ⏎ ').slice(0,300)}\n   sequenza: ${seq.replies.map(x=>x.replace(/\n/g,' ⏎ ').slice(0,120)).join(' || ')}`)}
  const summary=`fuzz2 v3: ${ok} ok, ${model} al modello, ${likeV2} come il v2 (lettura intera), ${fails.length} difetti su ${N} (atomi-domanda ${askOk.length}/${ASK.length})`;console.log(summary+'\n'+info.slice(0,10).join('\n'));if(process.env.BOT_V3_FUZZ_OUT)(await import('node:fs')).appendFileSync(process.env.BOT_V3_FUZZ_OUT,summary+'\n')
  expect(fails,fails.join('\n')).toEqual([])},600000)})
