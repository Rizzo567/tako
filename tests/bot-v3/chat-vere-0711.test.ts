// 07/11 — dalle chat vere della notte e della giornata (Ale su PortoFranco v3 alle 00:13; Luisa su Victoria v2 alle 10:31 e 17:40). Qui sul route v3
// (segmentatore + regole v2): la risposta su «cambiare il nome del piatto», la rinomina vera, «Suota» a voce, «petto» che non diventa «Pesto».
import {afterAll,describe,expect,it,vi} from 'vitest'
vi.hoisted(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-07T16:00:00Z'))})
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
import {closeHarness} from '../eval/route-harness.js'
import {runConversation} from '../../apps/server/src/bot-v3/harness.js'
import {RENAME_DISH,RENAME_STRUCT_HOW} from '../../apps/server/src/bot-v2/replies.js'
afterAll(()=>closeHarness())
const items=(w:any)=>{const o:Record<string,any>={};for(const m of w.menus)for(const s of m.sections)for(const i of s.items)o[m.name+' › '+s.name+' › '+i.name]={price:i.price,available:i.available!==false,hidden:!!i.hidden};return o}
const V=(m:string)=>({voice:m})

describe('chat vere 07/11 sul route v3',()=>{
 // 08/11 (decisione Manuel): Menu e sottomenu si rinominano anche dalla chat (prima «si fa dalla dashboard»): «vorrei cambiare il nome del menu giorno» senza il nome
 // nuovo spiega come si fa; «rinomina il sottomenu primi in primi piatti» nel Menu fisso di Victoria (Primi in Giorno e Cena) chiede quale Menu, senza scrivere
 it('Ale 00:13: «Riesci a cambiare il nome del piatto?» → come si fa (non «solo i piatti»); Menu/sottomenu → come si fa dalla chat',async()=>{
  const r=await runConversation(['Riesci a cambiare il nome del piatto?','vorrei cambiare il nome del menu giorno','rinomina il sottomenu primi in primi piatti'],'victoria')
  expect(r.replies[0]).toBe(RENAME_DISH);expect(r.replies[0]).not.toContain('solo i piatti')
  expect(r.replies[1]).toBe(RENAME_STRUCT_HOW);expect(r.replies[2]).not.toContain('dashboard')
  expect(JSON.stringify(items(r.menus[3]))).toBe(JSON.stringify(items(r.menus[0])))})
 it('«rinomina la caprese in caprese di bufala» = togli Caprese, metti Caprese di bufala allo stesso prezzo; «annulla» torna indietro',async()=>{
  const r=await runConversation(['rinomina la caprese in caprese di bufala','annulla','cambia il nome del piatto bruschetta in bruschetta al pomodoro','la tagliata si chiama tagliata di manzo'],'victoria')
  const i1=items(r.menus[1]);expect(i1['Alla carta › Antipasti di terra › Caprese']).toBeUndefined();expect(i1['Alla carta › Antipasti di terra › Caprese di bufala'].price).toBe(10)
  expect(r.replies[0]).toContain('*Rinominato*');expect(r.replies[0]).toContain('Caprese di bufala')
  expect(items(r.menus[2])['Alla carta › Antipasti di terra › Caprese'].price).toBe(10);expect(items(r.menus[2])['Alla carta › Antipasti di terra › Caprese di bufala']).toBeUndefined()
  const i3=items(r.menus[3]);expect(i3['Alla carta › Antipasti di terra › Bruschetta']).toBeUndefined();expect(i3['Alla carta › Antipasti di terra › Bruschetta al pomodoro'].price).toBe(items(r.menus[0])['Alla carta › Antipasti di terra › Bruschetta'].price)
  // «la tagliata si chiama…»: più Tagliate in carta → non si indovina (nessuna scrittura, si spiega o si chiede)
  expect(JSON.stringify(items(r.menus[4]))).toBe(JSON.stringify(i3))})
 it('Luisa 17:40 a voce: «Suota menù cena.» svuota il Menu Cena (niente «svuotare o eliminare?»)',async()=>{
  const r=await runConversation([V('Suota menù cena.')],'victoria')
  expect(r.replies[0]).toContain('*Menu Cena svuotato*');expect(Object.keys(items(r.menus[1])).filter(k=>k.startsWith('Menu Cena › '))).toEqual([])})
 it('Haiku vero V36: «nelle pizze metti la pizza bufala a 10,50 e la porcini a 11» = prezzi di Bufala e Porcini, niente «Pizza bufala» nuova',async()=>{
  const r=await runConversation(['nelle pizze metti la pizza bufala a 10,50 e la porcini a 11','annulla'],'victoria')
  const i1=items(r.menus[1]);expect(i1['Alla carta › Pizze e calzoni › Bufala'].price).toBe(10.5);expect(i1['Alla carta › Pizze e calzoni › Porcini'].price).toBe(11)
  expect(Object.keys(i1).filter(k=>/pizza bufala/i.test(k))).toEqual([]);expect(r.replies[0]).toContain('*Bufala*')
  expect(items(r.menus[2])['Alla carta › Pizze e calzoni › Bufala'].price).toBe(10)})
 it('Luisa 10:31: «petto di pollo alla griglia» si scrive così, senza «Ho letto … come Pesto»',async()=>{
  const r=await runConversation(['svuota i secondi del menu giorno','I secondi sono polpette al sugo, frittata di spinaci, petto di pollo alla griglia'],'victoria')
  expect(r.replies[1]).not.toMatch(/ho letto/i);expect(items(r.menus[2])['Menu Giorno › Secondi › Petto di pollo alla griglia']).toBeDefined()})
})
