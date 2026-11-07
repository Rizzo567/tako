// rev10-c (07/11) — revisore avversario v3: casi provati che oggi vanno bene (rinomina nei messaggi misti, «suota», piano, annulla, scadenza, tetto).
import {afterAll,describe,expect,it,vi} from 'vitest'
import {readFileSync} from 'node:fs'
vi.hoisted(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-07T16:00:00Z'))})
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
import {closeHarness} from '../eval/route-harness.js'
import {runConversation} from '../../apps/server/src/bot-v3/harness.js'
import {segment,tidy} from '../../apps/server/src/bot-v3/segment.js'
import {voiceFix} from '../../apps/server/src/bot-v2/reader.js'
afterAll(()=>closeHarness())
const PF=()=>JSON.parse(readFileSync(new URL('../fixtures/portofranco-1106.json',import.meta.url),'utf8'))
const items=(w:any)=>{const o:Record<string,any>={};for(const m of w.menus)for(const s of m.sections)for(const i of s.items)o[m.name+' › '+s.name+' › '+i.name]={price:i.price,available:i.available!==false,hidden:!!i.hidden};return o}
const V=(m:string)=>({voice:m})

describe('rev10-c verdi',()=>{
 it('rinomina + PDF scritto: scrive subito, una risposta, PDF della CENA',async()=>{
  const r=await runConversation(['rinomina gli arrosticini in arrosticini di agnello e mandami il menu'],PF()),w=items(r.menus[1])
  expect(w['CENA › STARTERS › ARROSTICINI']).toBeUndefined();expect(w['CENA › STARTERS › Arrosticini di agnello']!.price).toBe(7.5);expect(r.replies[0]).toContain('PDF')})
 it('rinomina + togli + PDF a voce: piano, «sì», «annulla» disfa tutto il piano',async()=>{
  const r=await runConversation([V('rinomina gli arrosticini in arrosticini di agnello togli le onion rings e mandami il menu'),'sì','annulla'],PF())
  expect(r.replies[0]).toMatch(/1\. Rinomino \*ARROSTICINI\* in/);expect(JSON.stringify(items(r.menus[1]))).toBe(JSON.stringify(items(r.menus[0])))
  expect(JSON.stringify(items(r.menus[3]))).toBe(JSON.stringify(items(r.menus[0])))})
 it('«la caprese si chiama caprese di bufala e la bruschetta a 8»: due scritture, una risposta',async()=>{
  const r=await runConversation(['la caprese adesso si chiama caprese di bufala e la bruschetta a 8'],'victoria'),w=items(r.menus[1]) // 07/11: «si chiama» vale solo con l'avverbio (ora/adesso/da oggi)
  expect(w['Alla carta › Antipasti di terra › Caprese di bufala']!.price).toBe(10);expect(w['Alla carta › Antipasti di terra › Bruschetta']!.price).toBe(8)})
 it('risposte parziali: «solo la 1 e la 3», «no la 1 no», «tutte tranne la 1» riducono il piano; «corretto» = sì',async()=>{
  for(const [ans,n] of [['solo la 1 e la 3',2],['no la 1 no',2],['tutte tranne la 1',2]] as const){const r=await runConversation([V('togli gli arrosticini togli le onion rings mandami il menu'),ans],PF());expect(r.states[1]!.kind).toBe('ask_plan');expect((r.states[1] as any).steps.length).toBe(n)}
  const r=await runConversation([V('togli gli arrosticini togli le onion rings mandami il menu'),'corretto'],PF());expect(items(r.menus[2])['CENA › STARTERS › ONION RINGS']).toBeUndefined()})
 it('piano scaduto (11 minuti): «sì» non scrive e lo dice',async()=>{
  const r=await runConversation([V('togli gli arrosticini togli le onion rings mandami il menu'),{wait:11},'sì'],PF())
  expect(r.replies[1]).toContain('scadute');expect(JSON.stringify(items(r.menus[2]))).toBe(JSON.stringify(items(r.menus[0])))})
 it('tetto 6 passi: 7 richieste → niente scritto',async()=>{
  const r=await runConversation(['rinomina gli arrosticini in arrosticini di agnello, togli le onion rings, il negroni a 8, la ella a 11, togli i churros, togli il tiramisù e mandami il menu'],PF())
  expect(r.replies[0]).toContain('Troppe cose');expect(JSON.stringify(items(r.menus[1]))).toBe(JSON.stringify(items(r.menus[0])))})
 it('«suota/svota» → svuota, senza storpiare parole vere («suo», «svolta», «vota», «zuppa»)',async()=>{
  expect(tidy('suota i contorni',{voice:true})).toBe('svuota i contorni');expect(voiceFix('svotami le pinse')).toBe('svuotami le pinse')
  for(const s of ['il suo tavolo','svolta a destra','vota la pizza','zuppa di cozze','sfuocato','suonala'])expect(tidy(s,{voice:true})).toBe(s)
  expect(segment(tidy('togli il negroni svota le pinse',{voice:true}),{voice:true}).length).toBe(2)})
 it('«mi togli gli arrosticini e mi metti i nachos cheddar a 9» e «puoi cambiare…, nascondermi…, mandarmi il menu?» (scritti)',async()=>{
  const r=await runConversation(['mi togli gli arrosticini e mi metti i nachos cheddar a 9','puoi cambiare il prezzo degli onion rings a 6 euro, nascondermi guacamole nachos e mandarmi il menu?'],PF())
  const w=items(r.menus[2]);expect(w['CENA › STARTERS › ARROSTICINI']).toBeUndefined();expect(w['CENA › STARTERS › NACHOS CHEDDAR']!.price).toBe(9);expect(w['CENA › STARTERS › ONION RINGS']!.price).toBe(6);expect(w['CENA › STARTERS › GUACAMOLE NACHOS']).toBeUndefined();expect(r.replies[1]).toContain('PDF')})
})
