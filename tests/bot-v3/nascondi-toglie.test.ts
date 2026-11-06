// 06/11 (decisione Manuel, dalla chat di Ale): «nascondi X» detto di un piatto = TOGLIERE dal menu, non «finito». Le regole v2 lo fanno già (OUT_V);
// qui la rete sul lettore Haiku (v2 e v3 passano da parseHaikuIntent) e la frase nel prompt.
import {describe,expect,it} from 'vitest'
import {parseHaikuIntent,SYSTEM_RULES} from '../../apps/server/src/bot-v2/haiku.js'
const snap:any={menus:[],sections:[],items:[],history:[],now:0,lexicon:null}
describe('nascondi = togli',()=>{
 it('availability(false) letto dal modello su «nascondimi i guacamole nachos» diventa remove',()=>{
  const i=parseHaikuIntent({kind:'availability',name:'guacamole nachos',available:false,menu:null,confidence:0.9},'poi nascondimi i guacamole nachos e le onion rings a 8',snap)
  expect(i).toMatchObject({kind:'remove',names:['guacamole nachos']})})
 it('«X è finito» resta availability; «nascondi X che è finito» resta availability',()=>{
  expect(parseHaikuIntent({kind:'availability',name:'guacamole nachos',available:false,menu:null,confidence:0.9},'il guacamole nachos è finito',snap)).toMatchObject({kind:'availability',available:false})
  expect(parseHaikuIntent({kind:'availability',name:'guacamole nachos',available:false,menu:null,confidence:0.9},'nascondi il guacamole nachos che è finito',snap)).toMatchObject({kind:'availability',available:false})
  expect(parseHaikuIntent({kind:'availability',name:'guacamole nachos',available:true,menu:null,confidence:0.9},'nascondi… anzi è tornato il guacamole nachos',snap)).toMatchObject({kind:'availability',available:true})})
 it('il prompt lo dice al modello',()=>{expect(SYSTEM_RULES).toContain('«nascondi X», «nascondimi X», «togli X» (un piatto) NON è availability: è "remove"')})
})
