// 30/10 — variante CON le virgole (come scrive Luisa: «i primi sono A, B, C»). Deriva dal banco del 29/10 —
// banco «liste senza virgole» (dopo la chat vera di Luisa): nomi VERI dei piatti dei locali (file privato, fuori dal repo:
// TAKO_SPLIT_CORPUS) concatenati come li scrive Luisa (niente virgole, maiuscole a caso, spazi doppi, «Inserisci» davanti o no).
// Ricompensa: GRAVE = scritto subito qualcosa di diverso dai piatti veri; MEDIO = proposta («Ho capito così») sbagliata.
// Senza il file il banco si salta. Report in TAKO_SPLIT_REPORT.
import {describe,expect,it} from 'vitest'
import {existsSync,readFileSync,writeFileSync} from 'node:fs'
import {ruleTurn,type RuleMenu} from '../../apps/server/src/lib/owner-brain-svuota.js'
import {workspaceSchema} from '../../apps/server/src/lib/menu-workspace-contract.js'
import {catalogOf} from '../../apps/server/src/lib/owner-brain-eval.js'
const CORPUS=process.env.TAKO_SPLIT_CORPUS??'',ok=!!CORPUS&&existsSync(CORPUS)
const plain=(s:string)=>s.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim().replace(/^(?:la|il|lo|le|i|gli) /,'') // l'articolo iniziale non conta
let seed=Number(process.env.TAKO_SPLIT_SEED??1029);const rnd=()=>{seed=(seed*1103515245+12345)%2147483648;return seed/2147483648},pick=<T>(a:T[])=>a[Math.floor(rnd()*a.length)]!
const STRUCT=JSON.parse(readFileSync(new URL('../fixtures/victoria-struttura-1029.json',import.meta.url),'utf8')) as any[]
let n=0;const id=(p:string)=>p+'-5555-4555-8555-'+String(++n).padStart(12,'0')
const W0=workspaceSchema.parse({menus:STRUCT.map(m=>{const sections=m.sections.map((s:any)=>({id:id('7c000000'),name:s.name,items:[]}));return{id:id('6c000000'),name:m.name,type:m.type,...(m.pricing==='fisso'?{pricing:'fisso',formulas:m.formulas.map((f:any)=>({id:id('5d000000'),name:f.name,price:f.price,note:f.note,sectionIds:f.secs.map((i:number)=>sections[i].id),translations:{}}))}:{}),sections}}),design:{}}),CAT=catalogOf(W0)
const MENUS:RuleMenu[]=(W0.menus as any[]).map(m=>({id:m.id,name:m.name,pricing:m.pricing==='fisso'?'fisso':'carta',formulas:(m.formulas??[]).map((f:any)=>({id:f.id,name:f.name,price:Number(f.price)}))}))
const GIORNO=MENUS.find(m=>m.name==='Menu Giorno')!
const style=(nm:string)=>{const low=nm.toLowerCase();return rnd()<0.45?low.charAt(0).toUpperCase()+low.slice(1):low}
describe.skipIf(!ok)('banco liste con le virgole',()=>{
 it('nessuna scrittura sbagliata',()=>{const corpus=JSON.parse(readFileSync(CORPUS,'utf8')) as Record<string,string[]>,res:any[]=[]
  for(const [course,secName] of [['primi','Primi'],['secondi','Secondi'],['contorni','Contorni']] as const){const sec=CAT.sections.find(s=>s.menu==='Menu Giorno'&&s.name===secName)!,pool=corpus[course]!
   for(let t=0;t<400;t++){const k=2+Math.floor(rnd()*3),dishes:string[]=[];while(dishes.length<k){const d=pick(pool);if(!dishes.some(x=>plain(x)===plain(d)))dishes.push(d)}
    const text=(rnd()<0.5?'Inserisci ':'')+dishes.map(style).join(rnd()<0.3?',':', ')
    const r=ruleTurn({text,menus:MENUS,sections:CAT.sections,refs:CAT.refs,history:[],wait:{kind:'names',menuId:GIORNO.id,secId:sec.id,ctx:true}} as any)
    const want=dishes.map(plain).join(' | ');let got='',kind=r?.kind??'null'
    if(r?.kind==='apply')got=r.actions.filter((a:any)=>a.kind==='create').map((a:any)=>plain(a.name)).join(' | ')
    else if(r&&'question' in r&&/Un dubbio:/.test((r as any).question)){kind='domanda';got=[...String((r as any).question).matchAll(/^• (.+)$/gm)].map(m=>plain(m[1]!)).join(' | ')}
    else if(r&&'question' in r&&/Ho capito così/.test((r as any).question)){kind='proposta';got=[...String((r as any).question).matchAll(/^• (.+)$/gm)].map(m=>plain(m[1]!)).join(' | ')}
    const verdict=kind==='apply'?(got===want?'ok':'GRAVE'):kind==='proposta'?(got===want?'ok':'MEDIO'):kind==='domanda'?'DOMANDA':'altro'
    res.push({course,text,want,got,kind,verdict})}}
  const count=(v:string)=>res.filter(x=>x.verdict===v).length,sum={tot:res.length,ok:count('ok'),GRAVE:count('GRAVE'),MEDIO:count('MEDIO'),altro:count('altro'),DOMANDA:count('DOMANDA'),diretti:res.filter(x=>x.kind==='apply').length}
  if(process.env.TAKO_SPLIT_REPORT)writeFileSync(process.env.TAKO_SPLIT_REPORT,JSON.stringify({sum,bad:res.filter(x=>x.verdict!=='ok')},null,1))
  expect(sum.GRAVE).toBe(0)})})
