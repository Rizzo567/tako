// 04/11, terza revisione del candidato v2 (diff 8f6a49f9..b5934076). Webhook vero, DB finto, Opus finto, lettore delle frasi solo regole
// (o un lettore finto che simula Haiku). Ogni blocco: la frase che sbagliava e quelle vicine che devono restare come prima.
import {afterAll,describe,expect,it,vi} from 'vitest'
import {readFileSync} from 'node:fs'
vi.hoisted(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-04T13:00:00Z'))})
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
vi.mock('../../apps/server/src/lib/image-store.ts',()=>({passthroughImage:(b:Buffer)=>b,downscaleOversizedImage:async(b:Buffer)=>b,saveImageBuffer:async()=>({url:'/uploads/26050ecd-2e55-4057-a4c5-bff2b449cd47/finto.jpg'})}))
import {closeHarness} from '../eval/route-harness.js'
import {runConversation} from '../../apps/server/src/bot-v2/harness.js'
afterAll(()=>closeHarness())
const JPG=new Uint8Array(readFileSync(new URL('../fixtures/foto-foglio-320.jpg',import.meta.url)))
const P=(caption:string)=>({photo:{caption,bytes:JPG}})
const opus=(sheet:unknown)=>async(_u:string,init:any)=>{const b=JSON.parse(init.body)
 if(b.model!=='claude-opus-5-5')return new Response(JSON.stringify({error:{message:'test: solo Opus'}}),{status:503,headers:{'content-type':'application/json'}})
 return new Response(JSON.stringify({type:'message',stop_reason:'end_turn',usage:{input_tokens:1,output_tokens:1},content:[{type:'text',text:JSON.stringify(sheet)}]}),{status:200,headers:{'content-type':'application/json'}})}
const sheet=(title:string|null,secs:[string,string[]][])=>({is_menu:true,title,doubts:[],sections:secs.map(([name,d])=>({name,dishes:d.map(n=>({name:n,price:null}))}))})
const M=(w:any,name:string)=>w.menus.find((m:any)=>m.name===name)
const secs=(w:any,menu:string)=>M(w,menu).sections.map((s:any)=>[s.name,s.items.map((i:any)=>i.name)])
const dishes=(w:any,menu:string)=>M(w,menu).sections.flatMap((s:any)=>s.items.map((i:any)=>i.name))

describe('difetto 1: la didascalia è un\'aggiunta solo se la chiede',()=>{
 const CENA=sheet('Menu Cena',[['Primi',['Risotto']]])
 for(const caption of ['menu cena, vale anche per domani','ecco anche il menu cena'])
  it(`«${caption}» col titolo = Menu intero (sostituisce, i piatti di prima spariscono)`,async()=>{
   const r=await runConversation([P(caption)],'victoria',{anthropic:opus(CENA)})
   expect(dishes(r.menus[1],'Menu Cena')).toEqual(['Risotto']);expect(r.replies[0]).not.toContain('Ho aggiunto')})
 for(const [caption,menu] of [['aggiungi questi al menu cena','Menu Cena'],['aggiungi al menu giorno','Menu Giorno'],['anche questi nel menu giorno','Menu Giorno'],['primi da aggiungere al menu cena','Menu Cena'],['menu cena, aggiungi questi','Menu Cena'],['menu giorno, metti anche questi','Menu Giorno']] as const)
  it(`«${caption}» = aggiunta (i piatti di prima restano)`,async()=>{
   const r=await runConversation([P(caption)],'victoria',{anthropic:opus(sheet(menu,[['Primi',['Risotto']]]))})
   const before=dishes(r.menus[0],menu),after=dishes(r.menus[1],menu)
   expect(after).toContain('Risotto');for(const d of before)expect(after).toContain(d)
   expect(r.replies[0]).toContain('Ho aggiunto i piatti del foglio')})
 it('«solo contorni» col titolo = parziale come prima',async()=>{
  const r=await runConversation([P('solo contorni')],'victoria',{anthropic:opus(sheet('Menu Giorno',[['Contorni',['Spinaci']]]))})
  expect(secs(r.menus[1],'Menu Giorno')).toEqual([['Primi',[]],['Secondi',secs(r.menus[0],'Menu Giorno')[1][1]],['Contorni',['Spinaci']]])})
})

describe('difetto 2: «anche X» con una proposta aperta = aggiunta, dalle regole e da Haiku',()=>{
 const S0='i secondi del menu giorno sono pollo, manzo'
 for(const too of ['anche la tagliata','e anche la tagliata','pure la tagliata','e pure la tagliata'])
  it(`«${too}» → «sì» = Pollo, Manzo, Tagliata (come «aggiungi anche la tagliata»)`,async()=>{
   const r=await runConversation([S0,too,'sì'],'victoria')
   expect(r.replies[1]).toContain('*Tolgo:*\n• Merluzzo in umido');expect(r.replies[1]).toMatch(/• Pollo\n• Manzo\n• Tagliata/)
   expect(secs(r.menus[3],'Menu Giorno')[1]).toEqual(['Secondi',['Pollo','Manzo','Tagliata']])})
 it('«anche la tagliata, le scaloppine» aggiunge tutti e due; «anche la tagliata e il polpo» risponde come «aggiungi anche la tagliata e il polpo»',async()=>{
  const r=await runConversation([S0,'anche la tagliata, le scaloppine','sì'],'victoria')
  expect(secs(r.menus[3],'Menu Giorno')[1]).toEqual(['Secondi',['Pollo','Manzo','Tagliata','Scaloppine']])
  const a=await runConversation([S0,'anche la tagliata e il polpo'],'victoria'),b=await runConversation([S0,'aggiungi anche la tagliata e il polpo'],'victoria')
  expect(a.replies[1]).toBe(b.replies[1]);expect(a.states[1]).toEqual(b.states[1])})
 it('un elenco letto da Haiku (lettore finto) senza «sostituisci» riceve il segno: la proposta non diventa solo «• Tagliata»',async()=>{
  const {FakeReader}=await import('../../apps/server/src/bot-v2/haiku.js')
  const fake={async read(text:string,snap:any,state:any){if(/tagliata/i.test(text))return{kind:'list',menu:null,lists:[{section:'Secondi',names:['Tagliata']}],replace:false,confidence:0.9,source:'haiku'} as any
   return new FakeReader().read(text,snap,state)}}
  const r=await runConversation([S0,'anche la tagliata','sì'],'victoria',{reader:fake as any})
  expect(r.replies[1]).toMatch(/• Pollo\n• Manzo\n• Tagliata/);expect(secs(r.menus[3],'Menu Giorno')[1]).toEqual(['Secondi',['Pollo','Manzo','Tagliata']])})
 it('a riposo «anche la tagliata» non è un\'aggiunta a niente (come prima); «amatriciana e anche lasagne» resta un elenco nuovo',async()=>{
  const a=await runConversation(['i primi del menu cena sono carbonara, gricia','no, i primi sono amatriciana e anche lasagne'],'victoria')
  expect(a.replies[1]).not.toMatch(/• Carbonara/);expect(a.replies[1]).toMatch(/Amatriciana/)})
})

describe('difetto 4: «elimina il menu nuovo / appena creato…» senza nome usa il contesto come in 8f6a49f9',()=>{
 const PH=['elimina il menu nuovo','elimina il menu appena creato','cancella il menu che ho creato','elimina il menu, non serve più']
 for(const ph of PH)it(`«${ph}»: a riposo chiede quale Menu; subito dopo «crea il menu natale» chiede svuota/elimina del Menu Natale`,async()=>{
  const a=await runConversation([ph],'victoria');expect(a.replies[0]).toContain('Nel *Menu Giorno* o nel *Menu Cena*?');expect(a.replies[0]).not.toContain('Non trovo')
  const b=await runConversation(['crea il menu natale come il menu cena','sì',ph],'victoria')
  expect(b.replies[2]).toContain('Vuoi *svuotare* il *Menu Natale* o *eliminarlo*')
  expect(b.menus[3].menus.map((m:any)=>m.name)).toEqual(b.menus[2].menus.map((m:any)=>m.name))})
 it('«elimina il menu di natale» (che non c\'è) resta «Non trovo questo Menu»',async()=>{
  const r=await runConversation(['elimina il menu di natale'],'victoria');expect(r.replies[0]).toContain('Non trovo questo Menu')})
})

describe('difetto 5: «ripristina il menu di prima» con una proposta aperta',()=>{
 const SHEET=sheet('Menu Giorno',[['Primi',['Lasagne']],['Secondi',['Pollo']]])
 it('se ripristina, dice che la proposta è annullata; il «sì» dopo non scrive la proposta',async()=>{
  const {PHOTO_PROPOSAL_DROPPED}=await import('../../apps/server/src/bot-v2/replies.js')
  const r=await runConversation([P(''),{wait:15},'i primi del menu cena sono carbonara, gricia','ripristina il menu di prima','sì'],'victoria',{anthropic:opus(SHEET)})
  expect(r.replies[2].startsWith(PHOTO_PROPOSAL_DROPPED)).toBe(true);expect(r.replies[2]).toContain('*Menu Giorno ripristinato*')
  expect(secs(r.menus[4],'Menu Cena')).toEqual(secs(r.menus[0],'Menu Cena'))})
 it('se non c\'è niente da ripristinare, la proposta resta viva e «sì» la scrive',async()=>{
  const {PHOTO_PROPOSAL_DROPPED}=await import('../../apps/server/src/bot-v2/replies.js')
  const r=await runConversation(['i primi del menu cena sono carbonara, gricia','ripristina il menu di prima','sì'],'victoria')
  expect(r.replies[1]).toContain('Non trovo un menu di prima');expect(r.replies[1]).not.toContain(PHOTO_PROPOSAL_DROPPED)
  expect(secs(r.menus[3],'Menu Cena')[0]).toEqual(['Primi',['Carbonara','Gricia']])})
 it('già ripristinato: la proposta resta viva',async()=>{
  const r=await runConversation([P(''),{wait:15},'ripristina il menu di prima','i primi del menu cena sono carbonara, gricia','ripristina il menu di prima','sì'],'victoria',{anthropic:opus(SHEET)})
  expect(r.replies[3]).toContain('già ripristinato');expect(secs(r.menus[5],'Menu Cena')[0]).toEqual(['Primi',['Carbonara','Gricia']])})
})

describe('difetto 6b: a voce «no, quattordici» corregge il prezzo appena scritto',()=>{
 it('voiceFix: solo a voce, solo il messaggio di sola correzione',async()=>{
  const {voiceFix}=await import('../../apps/server/src/bot-v2/reader.js')
  expect(voiceFix('no quattordici',true)).toBe('no 14');expect(voiceFix('no, quattordici',true)).toBe('no, 14')
  expect(voiceFix('anzi quattordici',true)).toBe('anzi 14');expect(voiceFix('scusa quattordici',true)).toBe('scusa 14')
  expect(voiceFix('no, quattordici e cinquanta',true)).toBe('no, 14,50');expect(voiceFix('anzi quindici euro',true)).toBe('anzi 15 euro')
  expect(voiceFix('no, quattordici',false)).toBe('no, quattordici');expect(voiceFix('no grazie',true)).toBe('no grazie')
  expect(voiceFix('no, i primi sono quattro formaggi',true)).toBe('no, i primi sono quattro formaggi')})
 const price=(w:any,name:string)=>w.menus.flatMap((m:any)=>m.sections.flatMap((s:any)=>s.items)).find((i:any)=>i.name===name)?.price
 for(const fix of ['no, quattordici','anzi quattordici','scusa quattordici'])
  it(`a voce «il polpo a tredici» → «${fix}» = 14 €`,async()=>{
   const r=await runConversation([{voice:'il polpo a tredici'},{voice:fix}],'victoria')
   expect(price(r.menus[1],'Polpo rucola e patate')).toBe(13);expect(price(r.menus[2],'Polpo rucola e patate')).toBe(14);expect(r.replies[1]).toContain('ora costa 14,00 €')})
 it('«no, quattordici e cinquanta» a voce = 14,50; scritto «no, quattordici» non scrive',async()=>{
  const r=await runConversation([{voice:'il polpo a tredici'},{voice:'no, quattordici e cinquanta'}],'victoria')
  expect(price(r.menus[2],'Polpo rucola e patate')).toBe(14.5)
  const s=await runConversation([{voice:'il polpo a tredici'},'no, quattordici'],'victoria')
  expect(JSON.stringify(s.menus[2])).toBe(JSON.stringify(s.menus[1]))})
})

describe('difetto 7: titolo non trovato o ambiguo → la lettura resta in sospeso, basta rispondere col Menu',()=>{
 const OGGI=sheet('Menù di oggi',[['Primi',['Risotto']],['Secondi',['Orata']]])
 it('(a) «Menù di oggi» → «non c\'è un Menu con quel nome… Rispondi» → «menu cena» = Menu Cena riscritto per intero',async()=>{
  const r=await runConversation([P(''),'menu cena','annulla'],'victoria',{anthropic:opus(OGGI)})
  expect(r.replies[0]).toContain('Il titolo è «Menù di oggi», ma qui non c\'è un Menu con quel nome. Per quale Menu è?\n\nRispondi «giorno», «cena»')
  expect(r.replies[0]).not.toMatch(/imandami/);expect(JSON.stringify(r.menus[1])).toBe(JSON.stringify(r.menus[0]))
  expect(dishes(r.menus[2],'Menu Cena')).toEqual(['Risotto','Orata']);expect(r.replies[1]).toContain('scrivi *annulla*');expect(r.replies[1]).not.toContain('non li ho toccati')
  expect(JSON.stringify(M(r.menus[3],'Menu Cena').sections.map((s:any)=>s.items.map((i:any)=>i.id)))).toBe(JSON.stringify(M(r.menus[0],'Menu Cena').sections.map((s:any)=>s.items.map((i:any)=>i.id))))})
 it('(b) titolo «Menu» (ambiguo) → domanda → «cena» = intero sul Menu Cena',async()=>{
  const r=await runConversation([P(''),'cena'],'victoria',{anthropic:opus(sheet('Menu',[['Primi',['Risotto']]]))})
  expect(r.replies[0]).toMatch(/Per quale Menu è\?|non so per quale Menu è/);expect(r.replies[0]).toContain('Rispondi «giorno»');expect(r.replies[0]).not.toMatch(/imandami/)
  expect(dishes(r.menus[2],'Menu Cena')).toEqual(['Risotto'])})
 it('(c) senza titolo → «giorno» = parziale (come prima)',async()=>{
  const r=await runConversation([P(''),'giorno'],'victoria',{anthropic:opus(sheet(null,[['Contorni',['Spinaci']]]))})
  expect(secs(r.menus[2],'Menu Giorno')[0]).toEqual(secs(r.menus[0],'Menu Giorno')[0]);expect(r.replies[1]).toContain('Ho aggiornato solo')})
 it('(d) dopo la domanda «mandami il menu cena» = PDF e la lettura decade; (e) dopo 11 minuti «cena» non scrive',async()=>{
  const d=await runConversation([P(''),'mandami il menu cena','cena'],'victoria',{anthropic:opus(OGGI)})
  expect(d.replies[1]).toContain('PDF');expect(JSON.stringify(d.menus[3])).toBe(JSON.stringify(d.menus[0]))
  const e=await runConversation([P(''),{wait:11},'cena'],'victoria',{anthropic:opus(OGGI)})
  expect(JSON.stringify(e.menus[2])).toBe(JSON.stringify(e.menus[0]))})
 it('didascalia di aggiunta col titolo non trovato → «cena» aggiunge; proposta aperta → scritta sopra = proposta annullata',async()=>{
  const {PHOTO_PROPOSAL_DROPPED}=await import('../../apps/server/src/bot-v2/replies.js')
  const a=await runConversation([P('aggiungi questi'),'cena'],'victoria',{anthropic:opus(OGGI)})
  const before=dishes(a.menus[0],'Menu Cena');for(const x of before)expect(dishes(a.menus[2],'Menu Cena')).toContain(x)
  const b=await runConversation(['i secondi del menu giorno sono pollo, manzo',P(''),'cena','sì'],'victoria',{anthropic:opus(OGGI)})
  expect(b.replies[1]).not.toContain(PHOTO_PROPOSAL_DROPPED);expect(b.replies[2].startsWith(PHOTO_PROPOSAL_DROPPED)).toBe(true)
  expect(secs(b.menus[4],'Menu Giorno')).toEqual(secs(b.menus[0],'Menu Giorno'))})
 it('riga salvata col vecchio campo `add` si legge (add:true → add, assente → partial)',async()=>{
  const {pendingMode}=await import('../../apps/server/src/bot-v2/types.js')
  expect(pendingMode({add:true})).toBe('add');expect(pendingMode({})).toBe('partial');expect(pendingMode({mode:'whole'})).toBe('whole')
  expect(pendingMode({caption:'x'} as any)).toBe('partial')})
})
