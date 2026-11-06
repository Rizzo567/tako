// Banco ESPLORATIVO del v3 (non è un test di accettazione): manda conversazioni miste al motore e scrive risposte, effetti e stati in un file
// da leggere a occhio. Si accende con BOT_V3_EXPLORE=1 (es. `BOT_V3_EXPLORE=1 npx vitest run tests/bot-v3/explore.test.ts`), altrimenti è saltato.
// Aggiungere qui le frasi nuove da osservare; quando una risposta è giusta e vale la pena fissarla, diventa un caso in corpus/multi.json.
import {it,vi} from 'vitest'
import {writeFileSync} from 'node:fs'
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
type Msg=string|{voice:string}
const CONVS:Msg[][]=[
 ['svuota menù cena e mandami menù giorno da stampare'],
 ['i primi sono linguine cozze e pomodori, strozzapreti cacio e pepe e mandami menù cena da stampare'],
 ['togli la lasagna dal menu cena e metti gnocchi al ragù nei primi'],
 ['metti menù giorno a 16.90 e mandami menù giorno'],
 ['ok perfetto, adesso togli il merluzzo in umido e mandami il menù giorno'],
 ['cambia il prezzo del completo del menu cena a 18 e mandami il menu cena'],
 ['nei dolci inserisci torta di ricotta e mandorle a 6'],
 ['i primi del menu cena sono penne al ragù e mandami il menu cena'],
 ['merluzzo finito, carote finite, mandami il menu giorno'],
 ['togli il merluzzo in umido, togli le carote prezzemolate, togli i fagiolini lessi, mandami il menu giorno'],
 ['buongiorno! oggi niente merluzzo. e mandami il menu giorno grazie'],
 ['il completo del menu giorno a 14 e il completo del menu cena a 18','sì','sì'],
 ['togli la tagliata e togli le scaloppine','1','1'],
 ['mandami il menu, mandami quello di cena'],
 ['togli il merluzzo in umido e il merluzzo in umido è finito'],
 ['nei contorni del menu giorno inserisci pane e salame, pasta e fagioli'],
 ['togli le carote prezzemolate e le mandorle tostate'],
 [{voice:'togli il merluzzo in umido e mandami il menu giorno'},'sì'],
 [{voice:'svuota menù cena poi i primi sono linguine cozze e pomodori strozzapreti cacio e pepe'}],
 ['nel menu cena togli il nodino alla griglia e metti il nodino con burro e salvia, poi mandami il menu cena'],
 ['svuota i primi del menu giorno e svuota i secondi del menu giorno e svuota i contorni del menu giorno'],
 ['il nodino è finito e mandami il menu cena'],
 ['annulla, togli la caprese'],
 ['grazie mille, mandami il menu giorno'],
 ['nei primi del menu giorno inserisci carbonara, poi dimmi quanto costa il menu giorno'],
]
const vis=(w:any)=>Object.fromEntries((w?.menus??[]).flatMap((m:any)=>(m.sections??[]).map((s:any)=>[m.name+' › '+s.name,s.items.filter((i:any)=>!i.hidden).map((i:any)=>i.name+(i.available===false?' (finito)':''))])))
const diff=(a:any,b:any)=>Object.keys({...a,...b}).filter(k=>JSON.stringify(a[k])!==JSON.stringify(b[k])).map(k=>k+': '+(a[k]??[]).join(', ')+' → '+(b[k]??[]).join(', '))
;(process.env.BOT_V3_EXPLORE?it:it.skip)('explore',async()=>{
 const {runConversation}=await import('../../apps/server/src/bot-v3/harness.ts');const out:string[]=[]
 for(const c of CONVS){const r=await runConversation(c as any,'victoria')
  out.push('\n=== '+c.map(m=>typeof m==='string'?m:'🎤'+m.voice).join(' ‖ '))
  c.forEach((m,i)=>{out.push('> '+(typeof m==='string'?m:'🎤'+m.voice));out.push('  '+(r.replies[i]??'').replace(/https?:\/\/\S+/g,'<link>').replace(/\n+/g,' ⏎ ').slice(0,700));const d=diff(vis(r.menus[i]),vis(r.menus[i+1]));if(d.length)out.push('  EFFETTO: '+d.join(' | '));out.push('  STATO: '+JSON.stringify(r.states[i]).slice(0,90))})}
 const dest=process.env.BOT_V3_EXPLORE_OUT||'/tmp/bot-v3-explore.txt';writeFileSync(dest,out.join('\n'));console.log('banco v3 →',dest)},180000)
