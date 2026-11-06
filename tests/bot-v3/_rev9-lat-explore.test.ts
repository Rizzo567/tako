// Revisione 9 — latenza delle parti pure del turno v3 (REV9_LAT=1). Non asserisce.
import {it} from 'vitest'
import {readFileSync,writeFileSync} from 'node:fs'
import {segment,tidy} from '../../apps/server/src/bot-v3/segment.js'
import {rulesTurn,haikuTurn} from '../../apps/server/src/bot-v3/engine.js'
import {readRules} from '../../apps/server/src/bot-v2/reader.js'
import {catalogOf,ruleMenusOf} from '../../apps/server/src/bot-v2/route.js'
import {workspaceSchema} from '../../apps/server/src/lib/menu-workspace-contract.js'
const PF='/private/tmp/claude-501/-Users-manuel-Documents-brain/9f7b8be9-79ce-4df7-86a5-577799703111/scratchpad/pf-draft.json'
const time=(f:()=>unknown,n=5)=>{f();const t=performance.now();for(let i=0;i<n;i++)f();return +((performance.now()-t)/n).toFixed(2)}
it.skipIf(!process.env.REV9_LAT)('latenza',()=>{
 const raw=JSON.parse(readFileSync(PF,'utf8'))
 const big=structuredClone(raw);for(const m of big.menus)for(const s of m.sections)s.items=[...s.items,...s.items.map((i:any)=>({...i,id:crypto.randomUUID(),name:i.name+' speciale'}))]
 let o=''
 for(const [label,w0] of [['PortoFranco 164',raw],['PortoFranco x2 328',big]] as const){
  const w=workspaceSchema.parse(w0),{refs,sections}=catalogOf(w),snap:any={menus:ruleMenusOf(w),sections,items:refs,history:[],now:Date.now(),lexicon:null}
  const names=refs.map(r=>r.name)
  const msgs:Record<string,{t:string,voice?:boolean}>={
   breve:{t:'togli gli arrosticini e mandami il menu cena'},
   tre:{t:'togli gli arrosticini, i nachos cheddar sono finiti e mandami il menu cena'},
   elenco2000:{t:'nei burger metti '+Array.from({length:120},(_,i)=>names[i%names.length]!.toLowerCase()+' a '+(5+i%9)).join(', ').slice(0,2000)},
   righe2000:{t:Array.from({length:80},(_,i)=>'togli '+names[i%names.length]!.toLowerCase()).join('\n').slice(0,2000)},
   voce2000:{t:Array.from({length:60},(_,i)=>(i%3===0?'togli il ':i%3===1?'metti il ':'il ')+names[i%names.length]!.toLowerCase()+(i%3===2?' a 9':'')).join(' ').slice(0,2000),voice:true},
   voce600:{t:Array.from({length:18},(_,i)=>(i%3===0?'togli il ':i%3===1?'metti il ':'il ')+names[i%names.length]!.toLowerCase()+(i%3===2?' a 9':'')).join(' '),voice:true},
   prosa2000:{t:('allora senti volevo dirti che oggi è stata una giornata lunga e '.repeat(40)).slice(0,2000)}}
  o+='## '+label+' ('+refs.length+' piatti)\n'
  for(const [k,{t,voice}] of Object.entries(msgs)){
   const tt=tidy(t,{voice})
   const seg=time(()=>segment(tt,{voice}),3),td=time(()=>tidy(t,{voice}),3),rr=time(()=>readRules(tt,snap,{kind:'idle'}),3)
   let rt=0,steps=0,pieces=segment(tt,{voice}).length;{const t0=performance.now();const r=rulesTurn({kind:'idle'},tt,snap,{voice});rt=+(performance.now()-t0).toFixed(1);steps=r?.steps??-1}
   o+=`${k} (${t.length} car., ${pieces} pezzi): tidy ${td} ms · segment ${seg} ms · readRules intero ${rr} ms · rulesTurn ${rt} ms (passi ${steps})\n`}
  // percorso modello: piano di 6 passi su 328 piatti (risoluzione dei nomi)
  const steps6:any[]=refs.slice(0,6).map((r,i)=>({kind:i%2?'price':'availability',name:r.name.toLowerCase()+'x',price:9,available:false,confidence:0.9,source:'haiku',menu:null}))
  o+=`haikuTurn 6 passi (nomi storpiati): ${time(()=>haikuTurn({kind:'idle'},'qwerty',steps6,snap),3)} ms\n`
 }
 writeFileSync('/private/tmp/claude-501/-Users-manuel-Documents-brain/9f7b8be9-79ce-4df7-86a5-577799703111/scratchpad/rev9/lat.txt',o)},600000)
