// Proprietà del v3 (SPEC v3 §1.20): «A e B» in un messaggio dà lo stesso menu finale di «A» poi «B» in due messaggi; se la sequenza finisce con
// una domanda, anche il messaggio unico finisce con una domanda (il v3 può tenerne di più: la coda §1.16 conserva le domande che il v2 lasciava cadere).
// Eccezione documentata: «svuota X e inserisci Y» = sostituzione del sottomenu (v2 §7.5): proposta con «Tolgo» invece di due scritture dirette.
import {describe,expect,it,vi} from 'vitest'
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)

const PAIRS:[string,string][]=[
 ['togli il merluzzo in umido','mandami il menu giorno'],
 ['il merluzzo in umido è finito','mandami il menu giorno'],
 ['il merluzzo in umido è finito','togli la bruschetta'],
 ['togli la bruschetta','togli la caprese'],
 ['nel menu cena togli gnocchi sorrentina metti rigatoni','mandami il menu cena'],
 ['togli il merluzzo in umido dal menu giorno','togli le zucchine trifolate dal menu cena'],
 ['mandami il menu giorno','togli la caprese'],
 ['togli la tagliata','mandami il menu cena']]
const JOINERS=[' e ',', poi ','\n','. ',', ']
const vis=(w:any)=>JSON.stringify((w?.menus??[]).map((m:any)=>[m.name,(m.sections??[]).map((s:any)=>[s.name,s.items.filter((i:any)=>!i.hidden).map((i:any)=>[i.name,i.price,i.available!==false])])]))
const asksQuestion=(r:string)=>/\?/.test(r.replace(/https?:\/\/\S+/g,''))

describe('v3 — A e B == A poi B',()=>{
 for(const [a,b] of PAIRS)for(const j of JOINERS)it(`«${a}»${JSON.stringify(j)}«${b}»`,async()=>{
  const {runConversation}=await import('../../apps/server/src/bot-v3/harness.ts')
  const seq=await runConversation([a,b],'victoria'),one=await runConversation([a+j+b],'victoria')
  expect(vis(one.menus.at(-1)),'menu finale\n'+one.replies[0]).toBe(vis(seq.menus.at(-1)))
  if(asksQuestion(seq.replies[1]!))expect(asksQuestion(one.replies[0]!),'domanda persa\n'+one.replies[0]+'\n---\n'+seq.replies[1]).toBe(true)
  expect(/pdf/i.test(one.replies[0]!)).toBe(seq.replies.some(r=>/pdf/i.test(r)))},60000)})
