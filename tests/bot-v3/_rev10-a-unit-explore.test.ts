import {it} from 'vitest'
import {appendFileSync} from 'node:fs'
import {orderDayMenus,applyStructAction} from '../../apps/server/src/lib/twilio-menu-structure.ts'
import {victoriaMenu} from '../../apps/server/src/bot-v3/harness.ts'
const OUT=process.env.REV10_OUT||'/dev/null'
it('ora',async()=>{const v=await victoriaMenu()
 const h=Number(new Intl.DateTimeFormat('en-GB',{hour:'numeric',hour12:false,timeZone:'Europe/Rome'}).format(new Date('2026-11-07T16:00:00Z')))
 appendFileSync(OUT,'hour '+h+' types '+v.menus.map((m:any)=>m.name+':'+m.type).join(',')+'\n17: '+orderDayMenus(v.menus,17).map((m:any)=>m.name).join('|')+'\n10: '+orderDayMenus(v.menus,10).map((m:any)=>m.name).join('|')+'\n')
 const {workspaceSchema}=await import('../../apps/server/src/lib/menu-workspace-contract.ts');const w=workspaceSchema.parse(structuredClone(v));appendFileSync(OUT,'parsed types '+w.menus.map((m:any)=>m.type).join(',')+'\n')})
it('apply',async()=>{const v:any=await victoriaMenu();const d=v.menus.find((m:any)=>m.name==='Drinks')
 applyStructAction(v,{kind:'move_menu',menuId:d.id,name:'Drinks',position:3,hour:17} as any);appendFileSync(OUT,'applied: '+v.menus.map((m:any)=>m.name).join('|')+'\n')})
it('apply parsed',async()=>{const {workspaceSchema}=await import('../../apps/server/src/lib/menu-workspace-contract.ts');const {applyActions}=await import('../../apps/server/src/lib/twilio-menu-ai.ts')
 const v:any=workspaceSchema.parse(await victoriaMenu());const d=v.menus.find((m:any)=>m.name==='Drinks')
 appendFileSync(OUT,'design '+JSON.stringify(v.design)+' types '+v.menus.map((m:any)=>m.type).join()+'\n')
 applyActions(v,[{kind:'move_menu',menuId:d.id,name:'Drinks',position:3,hour:17} as any],{uploads:new Map(),timezone:'Europe/Rome'});appendFileSync(OUT,'applied parsed: '+v.menus.map((m:any)=>m.name).join('|')+'\n')})
