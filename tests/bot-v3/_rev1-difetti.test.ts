// Revisione 1 (06/11) del segmentatore v3: un caso per difetto, con l'esito GIUSTO atteso dal ristoratore. ROSSI oggi = difetto riprodotto.
// Stampa (process.stdout) pezzi, risposta e differenze di menu per ogni caso. Lettore Haiku finto («other»).
import {describe,expect,it,vi} from 'vitest'
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)

const items=(w:any)=>{const o:Record<string,string>={};for(const m of w?.menus??[])for(const s of m.sections??[])for(const i of s.items)o[m.name+' / '+s.name+' / '+i.name]=`${i.price}${i.available===false?' FINITO':''}${i.hidden?' NASCOSTO':''}`;return o}
const diff=(a:any,b:any)=>{const x=items(a),y=items(b),out:string[]=[];for(const k of new Set([...Object.keys(x),...Object.keys(y)]))if(x[k]!==y[k])out.push(`${k}: ${x[k]??'—'} → ${y[k]??'—'}`);return out}
async function run(msg:string|{voice:string},extra?:[string,number][]){
 const {runConversation,victoriaMenu}=await import('../../apps/server/src/bot-v3/harness.ts'),{segment,tidy}=await import('../../apps/server/src/bot-v3/segment.ts')
 let menu:any='victoria';if(extra){menu=await victoriaMenu();const sec=menu.menus.find((m:any)=>m.name==='Alla carta').sections.find((x:any)=>x.name==='Primi piatti');let k=900;for(const [n,p] of extra)sec.items.push({id:'5c000000-5555-4555-8555-'+String(++k).padStart(12,'0'),name:n,price:p})}
 const v=typeof msg!=='string',t=v?msg.voice:msg,r=await runConversation([msg],menu),d=diff(r.menus[0],r.menus[1]),reply=r.replies[0]!
 process.stdout.write(`\n«${t}» (${v?'vocale':'scritto'})\n pezzi: ${JSON.stringify(segment(tidy(t,{voice:v}),{voice:v}))}\n menu: ${JSON.stringify(d)}\n risposta: ${reply.replace(/\n/g,' ⏎ ').slice(0,400)}\n`)
 return{d,reply}}
const deleted=(d:string[],name:string)=>d.some(x=>x.includes('/ '+name+':')&&x.endsWith('→ —'))
const finished=(d:string[],name:string)=>d.some(x=>x.includes('/ '+name+':')&&x.endsWith('FINITO'))
const touched=(d:string[],name:string)=>d.some(x=>x.includes('/ '+name+':'))

describe('BLOCCANTE B1 — splitAvail taglia un nome con « e » (prende l’ultima «e»)',()=>{
 it('«togli la bruschetta e la tagliata rucola e grana è finita»: la tagliata NON va eliminata',async()=>{const {d}=await run('togli la bruschetta e la tagliata rucola e grana è finita');expect(deleted(d,'Tagliata rucola e grana')).toBe(false)})
 it('«togli la caprese e la porcini e salsiccia è finita»: la pizza Porcini NON va eliminata',async()=>{const {d}=await run('togli la caprese e la porcini e salsiccia è finita');expect(deleted(d,'Porcini')).toBe(false)})
 it('«togli la marinara e le orecchiette broccoli e pancetta sono finite»: niente Orecchiette eliminate, niente Paoletta finita',async()=>{const {d}=await run('togli la marinara e le orecchiette broccoli e pancetta sono finite');expect(deleted(d,'Orecchiette broccoli e pancetta')||touched(d,'Paoletta')).toBe(false)})
 it('«togli la caprese e le tagliatelle zucchine e gamberi sono finite»: le tagliatelle NON vanno eliminate',async()=>{const {d}=await run('togli la caprese e le tagliatelle zucchine e gamberi sono finite');expect(deleted(d,'Tagliatelle zucchine e gamberi')).toBe(false)})
 it('menu con «Pasta e fagioli»: «togli la caprese e pasta e fagioli è finita» non segna finiti i Fagiolini lessi',async()=>{const {d}=await run('togli la caprese e pasta e fagioli è finita',[['Pasta e fagioli',9]]);expect(finished(d,'Fagiolini lessi')).toBe(false)})})

describe('BLOCCANTE B2 — virgola dentro il nome + «è finito» dopo la virgola',()=>{
 it('menu con «Tagliata di manzo, rucola e grana»: «togli la caprese, la tagliata di manzo, rucola e grana è finita» non elimina la tagliata',async()=>{const {d}=await run('togli la caprese, la tagliata di manzo, rucola e grana è finita',[['Tagliata di manzo, rucola e grana',22]]);expect(deleted(d,'Tagliata di manzo, rucola e grana')).toBe(false)})
 it('(MEDIA, regressione sul v2) «le penne cremose con rucola, carne e zafferano sono finite» si legge dalle regole',async()=>{const {d}=await run('le penne cremose con rucola, carne e zafferano sono finite');expect(finished(d,'Penne cremose con rucola, carne e zafferano')).toBe(true)})})

describe('BLOCCANTE B3 — cortesia davanti al comando senza virgola (scritto): «Prego!» e richiesta persa',()=>{
 for(const m of ['grazie togli la caprese','perfetto togli la caprese','ok grazie togli la caprese','grazie mille! togli la caprese','perfetto grazie 🙏 togli la caprese'])
  it(m,async()=>{const {d}=await run(m);expect(deleted(d,'Caprese')).toBe(true)})
 it('ok perfetto grazie! la marinara è finita',async()=>{const {d}=await run('ok perfetto grazie! la marinara è finita');expect(finished(d,'Marinara')).toBe(true)})})

describe('ALTA',()=>{
 it('A1 «togli la caprese e mi mandi il menu alla carta»: non deve rispondere «mi mandi non c’è nel menu»',async()=>{const {reply}=await run('togli la caprese e mi mandi il menu alla carta');expect(reply).not.toMatch(/\*mi mandi\* non c’è/)})
 it('A2 «metti la caprese e la bruschetta a 8»: niente domanda «mettere caprese: Giorno o Cena?» (la Caprese c’è già)',async()=>{const {reply}=await run('metti la caprese e la bruschetta a 8');expect(reply).not.toMatch(/mettere \*caprese\*/)})
 it('A3 «mi puoi dire se il merluzzo in umido è finito?»: è una domanda, non «Non trovo il piatto dire se…»',async()=>{const {reply}=await run('mi puoi dire se il merluzzo in umido è finito?');expect(reply).not.toMatch(/Non trovo il piatto|\*dire se/)})
 it('A4 «no, togli la caprese» senza niente aperto: niente «questa parte non l’ho fatta»',async()=>{const {reply}=await run('no, togli la caprese');expect(reply).not.toMatch(/questa parte non l’ho fatta/)})
 it('A4 «sì, togli la caprese» senza niente aperto: niente «Non c’è niente da confermare» accanto alla scrittura',async()=>{const {reply}=await run('sì, togli la caprese');expect(reply).not.toMatch(/Non c’è niente da confermare/)})})

describe('MEDIA — leggibile dalle regole, finisce al modello (o testo fuorviante)',()=>{
 const NOT=/\*Non ho capito|non l’ho capit|non le ho capite|Troppe cose/
 for(const m of [{voice:'togli il merluzzo in umido mandami il menu giorno'},{voice:'togli il nodino alla griglia mandami il menu cena'},{voice:'togli gli spaghetti alla carbonara mandami il menu alla carta'},{voice:'mandami il menu alla carta togli la caprese'},
  'togli la caprese! mandami il menu alla carta','c\'è la caprese? togli la bruschetta','togli la caprese…mandami il menu alla carta',
  'togli la caprese, è finito il merluzzo in umido','togli la caprese, sono finite le carote prezzemolate',
  'nei primi del menu cena metti\nla carbonara a 10\nl\'amatriciana a 9',
  {voice:'ciao allora niente volevo dirti che la caprese è finita'},'togli la caprese e basta così',
  'ciao, togli la caprese, la bruschetta a 7, la margherita è finita, la marinara è finita, il merluzzo in umido è finito, mandami il menu alla carta',
  'mi togli la caprese e mi metti la bruschetta a 8','la margherita a 8 euro e 50'] as (string|{voice:string})[])
  it(typeof m==='string'?m.replace(/\n/g,' ⏎ '):'VOCE '+m.voice,async()=>{const {reply}=await run(m);expect(reply).not.toMatch(NOT)})})
