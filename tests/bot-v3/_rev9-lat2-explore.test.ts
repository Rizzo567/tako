// Revisione 9 — segmentatore su testi avversari (REV9_LAT=1). Non asserisce.
import {it} from 'vitest'
import {writeFileSync} from 'node:fs'
import {segment,tidy} from '../../apps/server/src/bot-v3/segment.js'
it.skipIf(!process.env.REV9_LAT)('segment avversario',()=>{
 let o=''
 const cases:[string,(n:number)=>string,boolean][]=[
  ['articoli+prezzo voce',n=>'togli la caprese '+'la pasta fresca '.repeat(n)+'a 9',true],
  ['e+articolo+finita',n=>'togli la caprese '+'e la pasta '.repeat(n)+'è finita',false],
  ['e+articolo+finita voce',n=>'togli la caprese '+'e la pasta '.repeat(n)+'è finita',true],
  ['nel X verbo voce',n=>'nel '+'menu cena '.repeat(n)+'metti la carbonara',true],
  ['virgole+avail',n=>'togli la caprese, '+'la pasta '.repeat(n)+'è finita',false],
  ['senza spazi',n=>'a'.repeat(n*10),false]]
 for(const [k,f,voice] of cases)for(const n of [50,100,200,400]){const t=f(n);const t0=performance.now();const p=segment(tidy(t,{voice}),{voice});o+=`${k} n=${n} (${t.length} car.): ${(performance.now()-t0).toFixed(1)} ms, ${p.length} pezzi\n`}
 writeFileSync('/private/tmp/claude-501/-Users-manuel-Documents-brain/9f7b8be9-79ce-4df7-86a5-577799703111/scratchpad/rev9/lat2.txt',o)},600000)
