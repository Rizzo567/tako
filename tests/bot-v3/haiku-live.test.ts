// Banco col MODELLO VERO per il lettore a piano del v3 (SPEC v3 §6b): non è un test di accettazione e non gira senza chiave.
//   BOT_V3_HAIKU_LIVE=1 ANTHROPIC_API_KEY=… npx vitest run tests/bot-v3/haiku-live.test.ts
// Manda a Haiku le frasi qui sotto (menu di Victoria) e scrive in un file, per ogni frase: i passi letti, confidence, tempo, token.
// Cosa guardare: mai un passo per piatto (gli elenchi sono UN passo), «togli X e metti Y» = swap, saluti non sono passi, «other» solo dove serve,
// latenza accettabile con lo schema {steps}. Le frasi con `want` indicano i kind attesi in ordine: il riepilogo in fondo conta quante combaciano.
import {it,vi} from 'vitest'
import {writeFileSync} from 'node:fs'
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)

const CASES:{m:string,want?:string[]}[]=[
 {m:'togli la lasagna e mandami il menu giorno',want:['remove','pdf']},
 {m:'buongiorno! oggi niente merluzzo. e mandami il menu giorno grazie',want:['availability','pdf']},
 {m:'merluzzo finito, carote finite, mandami il menu giorno',want:['availability','availability','pdf']},
 {m:'togli la caprese e segna finita la margherita',want:['remove','availability']},
 {m:'togli il tonno e la siciliana dalle pizze e metti la diavola a 8',want:['remove','list']},
 {m:'i primi sono linguine cozze e pomodori, strozzapreti cacio e pepe, lasagna',want:['list']},
 {m:'i primi sono carbonara, amatriciana e i secondi sono pollo arrosto, cotoletta',want:['list']},
 {m:'nel menu cena togli gnocchi sorrentina e metti rigatoni al ragù',want:['swap']},
 {m:'svuota i primi e inserisci carbonara, amatriciana',want:['list']},
 {m:'il completo del menu giorno a 14 e il completo del menu cena a 18',want:['formula_price','formula_price']},
 {m:'ciao, come va? mandami il menu cena',want:['pdf']},
 {m:'grazie mille',want:['other']},
 {m:'la pasta la fa mia madre, il pesce lo decido dopo',want:['other']},
 {m:'togli il merluzzo e il merluzzo è finito',want:['remove','availability']},
 {m:'nei dolci inserisci torta di ricotta e mandorle a 6',want:['list']},
 {m:'mettimi la carbonara nei primi del menu giorno, poi quanto costa il menu giorno?',want:['list','ask_info']},
 {m:'sì, e mandami il menu cena',want:['yes','pdf']},
 {m:'svuota menù cena poi nei primi metti linguine cozze e pomodori strozzapreti cacio e pepe',want:['list']},
 {m:'elimina il menu drinks e togli le carote prezzemolate',want:['delete_menu','remove']},
 {m:'metti il menu pranzo a 15 euro e mandami il pdf del pranzo',want:['formula_price','pdf']},
]
;(process.env.BOT_V3_HAIKU_LIVE&&process.env.ANTHROPIC_API_KEY?it:it.skip)('haiku live: piano a più passi',async()=>{
 const {victoriaMenu}=await import('../../apps/server/src/bot-v3/harness.ts'),{workspaceSchema}=await import('../../apps/server/src/lib/menu-workspace-contract.js')
 const {catalogOf,ruleMenusOf}=await import('../../apps/server/src/bot-v2/route.js'),{HaikuPlanReader}=await import('../../apps/server/src/bot-v3/haiku.js')
 const w=workspaceSchema.parse(await victoriaMenu()),{refs,sections}=catalogOf(w)
 const snap:any={menus:ruleMenusOf(w),sections,items:refs,history:[],now:Date.now(),lexicon:null}
 let tokens=0;const reader=new HaikuPlanReader({key:process.env.ANTHROPIC_API_KEY!,meter:(e:any)=>{tokens+=(e.prompt||0)+(e.completion||0)},onError:r=>out.push('   ERRORE '+r)})
 const out:string[]=[];let ok=0,tot=0
 for(const c of CASES){const t0=performance.now(),steps=await reader.readPlan(c.m,snap,{kind:'idle'}),ms=Math.round(performance.now()-t0)
  const kinds=steps.map(s=>s.kind),match=c.want?JSON.stringify(kinds)===JSON.stringify(c.want):true;if(c.want){tot++;if(match)ok++}
  out.push((match?'✓ ':'✗ ')+c.m+'  ('+ms+' ms)');out.push('   letto: '+steps.map(s=>s.kind+'('+Math.round(s.confidence*100)/100+')'+(s.kind==='list'?' '+JSON.stringify((s as any).lists):s.kind==='swap'?' '+JSON.stringify([(s as any).out,(s as any).in]):(s as any).names?' '+JSON.stringify((s as any).names):(s as any).name?' '+JSON.stringify((s as any).name):'')).join(' | '))
  if(c.want&&!match)out.push('   atteso: '+c.want.join(' | '))}
 out.push('',`combaciano ${ok}/${tot}; token totali ${tokens}`)
 const dest=process.env.BOT_V3_HAIKU_LIVE_OUT||'/tmp/bot-v3-haiku-live.txt';writeFileSync(dest,out.join('\n'));console.log(out.join('\n'));console.log('banco haiku →',dest)},300000)
