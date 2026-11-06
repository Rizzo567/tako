// Revisione 6 (giornate lunghe sul menu VERO di PortoFranco): banco esplorativo, NON asserisce.
// Casi: tests/bot-v3/corpus/_rev6-*.json (o REV6_CASES=file.json); uscita testuale in REV6_OUT (default scratch del sistema).
// Ogni caso: {name, msgs:[testo | {voice} | {wait}], reader?: {"messaggio intero": [passi]}}; i passi senza confidence/source/menu ricevono 0.9/'haiku'/null.
// Il lettore finto risponde SOLO ai messaggi interi scritti nel caso; ogni altro messaggio che arriva al lettore torna `other` (come FakePlanReader) ed è segnato «LETTORE (non scritto)».
// Esegui: REV6_RUN=1 REV6_OUT=/percorso/out.txt npx vitest run tests/bot-v3/_rev6-portofranco.test.ts
import {it,vi} from 'vitest'
vi.mock('../../apps/server/src/lib/onboarding-chat.js',async()=>(await import('../eval/route-harness.js')).onboardingMock)
vi.mock('../../packages/db/src/index.ts',async()=>(await import('../eval/route-harness.js')).dbMock)
vi.mock('../../apps/server/src/lib/menu-workspace-store.ts',async()=>(await import('../eval/route-harness.js')).storeMock)
import {readFileSync,writeFileSync,readdirSync} from 'node:fs'
import {fileURLToPath} from 'node:url'

const HERE=fileURLToPath(new URL('.',import.meta.url))
const PF=fileURLToPath(new URL('../fixtures/portofranco-1106.json',import.meta.url))
const norm=(t:string)=>t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^a-z0-9]+/g,' ').trim()
const items=(w:any)=>{const o:Record<string,string>={};for(const m of w?.menus??[])for(const s of m.sections??[])for(const i of s.items){let k=m.name+' / '+s.name+' / '+i.name.slice(0,48);while(k in o)k+='+';o[k]=`${i.price}${i.available===false?' FINITO':''}${i.hidden?' NASCOSTO':''}`};return o}
const diff=(a:any,b:any)=>{const x=items(a),y=items(b),out:string[]=[];for(const k of new Set([...Object.keys(x),...Object.keys(y)]))if(x[k]!==y[k])out.push(`${k}: ${x[k]??'—'} → ${y[k]??'—'}`)
 const ma=(a?.menus??[]).map((m:any)=>m.name+(m.hidden?'(nascosto)':'')).join(','),mb=(b?.menus??[]).map((m:any)=>m.name+(m.hidden?'(nascosto)':'')).join(',');if(ma!==mb)out.push(`MENU: ${ma} → ${mb}`);return out}
const S=(o:any)=>({confidence:0.9,source:'haiku',menu:null,...o})

it.skipIf(!process.env.REV6_RUN)('rev6 PortoFranco: conversazioni lunghe',async()=>{
 const {runConversation}=await import('../../apps/server/src/bot-v3/harness.ts')
 const files=process.env.REV6_CASES?[process.env.REV6_CASES]:readdirSync(HERE+'corpus').filter(f=>/^_rev6-.*\.json$/.test(f)).sort().map(f=>HERE+'corpus/'+f)
 const only=process.env.REV6_ONLY?new RegExp(process.env.REV6_ONLY):null
 const pf=JSON.parse(readFileSync(PF,'utf8'))
 let out='',n=0,turns=0
 for(const file of files){const cases:any[]=JSON.parse(readFileSync(file,'utf8'));out+=`\n\n==================== ${file.split('/').pop()} ====================\n`
  for(const c of cases){if(only&&!only.test(c.name))continue;n++
   const map=new Map<string,any[]>(Object.entries(c.reader??{}).map(([k,v])=>[norm(k),(v as any[])]));const seen:string[]=[]
   const reader={readPlan:async(text:string)=>{const s=map.get(norm(text));seen.push((s?'LETTORE (scritto)':'LETTORE (non scritto)')+' «'+text+'»');return s?s.map(S):[{kind:'other',text,confidence:0.9,source:'haiku'}]}}
   out+=`\n##### ${c.name}\n`
   let r:any;try{r=await runConversation(c.msgs,structuredClone(pf),{reader:reader as any})}catch(e:any){out+='   ERRORE '+(e?.stack??e)+'\n';continue}
   let k=0,lastSeen=0
   c.msgs.forEach((m:any)=>{if(typeof m!=='string'&&'wait' in m){out+=` ~~~ (passano ${m.wait} minuti)\n`;return};const i=k++;turns++
    out+=` --- [${i}] ${typeof m==='string'?'«'+m+'»':'🎤«'+m.voice+'»'}\n${(r.replies[i]??'').replace(/https:\/\/\S+/g,'[LINK]').replace(/((?:^|\n)• [^\n]*)((?:\n• [^\n]*){2,})/g,(_m:string,a:string,b:string)=>a+'\n• … ('+(b.split('\n').length-1)+' righe in più)').split('\n').filter((l:string)=>l.trim()&&!/^Per tornare come prima scrivi \*annulla\* entro 10 minuti\.$/.test(l)).map((l:string)=>'   | '+l).join('\n')}\n`
    const d=diff(r.menus[i],r.menus[i+1]);out+=`   ${d.length?'✏️  MENU: '+d.join(' ; '):'(menu invariato)'}  stato: ${r.states[i]?.kind}\n`})
   if(seen.length>lastSeen)out+='   '+seen.join('\n   ')+'\n'}}
 out=`conversazioni: ${n}, turni: ${turns}\n`+out
 writeFileSync(process.env.REV6_OUT??'/tmp/rev6-out.txt',out)},1800000)
