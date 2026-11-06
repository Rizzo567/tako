// Revisione 9 — prove dirette sulle funzioni pure (esplorazione, REV9_UNIT=1). Non asserisce.
import {it} from 'vitest'
import {writeFileSync,readFileSync} from 'node:fs'
import {segment,tidy} from '../../apps/server/src/bot-v3/segment.js'
import {photoNewTitle,photoFollowUp,captionIsDish} from '../../apps/server/src/bot-v2/route.js'
import {readRules,readCreateMenu} from '../../apps/server/src/bot-v2/reader.js'
import {menusIn} from '../../apps/server/src/lib/owner-brain-svuota.js'
import {victoriaMenu} from '../../apps/server/src/bot-v3/harness.js'
import {ruleMenusOf,catalogOf} from '../../apps/server/src/bot-v2/route.js'
import {workspaceSchema} from '../../apps/server/src/lib/menu-workspace-contract.js'
it.skipIf(!process.env.REV9_UNIT)('unit',async()=>{
 let o=''
 const P=(k:string,v:unknown)=>{o+=k+' → '+JSON.stringify(v)+'\n'}
 for(const t of ['perfetto 🙏🙏 togli la caprese e mandami il menu cena','togli la caprese 👍 e mandami il menu cena','👍 togli la bruschetta, poi la caprese a 12','togli la caprese 🇮🇹 poi la bruschetta a 7','togli la caprese. 😀 mandami il menu'])P('segment '+t,segment(t))
 for(const t of ['togli la caprese è mandami il menu cena','la caprese è finita è mandami il menu','togli la caprese,e mandami il menu','metti la carbonara a 12,50, la lasagna a 10','togli la caprese... mandami il menu','la caprese e finita e mandami il menu','togli la caprese!mandami il menu'])P('segment2 '+t,segment(tidy(t)))
 for(const t of ['togli la caprese mandami il menu cena e la bruschetta è finita','il pollo al curry mettilo nei secondi','la caprese a dodici e cinquanta togli la bruschetta'])P('segment voce '+t,segment(tidy(t,{voice:true}),{voice:true}))
 for(const t of ['non togliere la caprese','puoi togliere la caprese? c\'è il tiramisù?','la carbonara a 10 euro e 12 coperti','il caffe e finito','il caffè é finito'])P('tidy '+t,tidy(t))
 for(const t of ['la tagliata a 22 e 15 la grigliata','metti la carbonara a 12 e 50 coperti'])P('tidy voice '+t,tidy(t,{voice:true}))
 const v=await victoriaMenu();const w=workspaceSchema.parse(v);const menus=ruleMenusOf(w)
 for(const t of ['Menu Cena di Natale','Cena di Natale','Pranzo di Natale','Menu Pranzo di Natale','Menù Natale 45€','MENU\' DI NATALE','Menu di Natale 2026 - 45 €','Natale','Cenone di Capodanno'])P('menusIn '+t,menusIn(t,menus).map(m=>m.name))
 for(const [title,cap] of [['Menù Natale 45€',''],['MENU\' DI NATALE',''],['Menu Natale 2026',''],['Natale',''],['Menu 45',''],[null,'ecco il menù di natale'],[null,'ecco il menu di natale'],[null,'Menù di Natale'],['Menu di Natale 1.200 €',''],['Menu San Valentino 35,00€','']] as [string|null,string][])P('photoNewTitle '+JSON.stringify([title,cap]),photoNewTitle(title,cap,{byTitle:0,byCaption:0,partial:false}))
 const photo={at:Date.now(),sections:[{name:'Primi',dishes:[{name:'Lasagne',price:12}]}],doubts:[],mode:'whole' as const,title:'Menu di Natale'}
 for(const t of ['nuovo prezzo per la carbonara','nuovo','natale','un altro','crea','crealo','ok nuovo','e nuovo?','cena','metti la carbonara a 12','aggiungilo','sì','menu nuovo per favore'])P('photoFollowUp '+t,photoFollowUp(t,photo as any,w,{kind:'idle'},Date.now()))
 const photo0={...photo,title:undefined}
 for(const t of ['nuovo','crea il menù di natale','crea il menu di natale'])P('photoFollowUp(no title) '+t,photoFollowUp(t,photo0 as any,w,{kind:'idle'},Date.now()))
 const {refs,sections}=catalogOf(w);const snap:any={menus,sections,items:refs,history:[],now:Date.now(),lexicon:null}
 for(const t of ['pubblica il menù di natale','pubblica il menu di natale','crea il menù di natale','crea il menu di natale'])P('readRules '+t,readRules(t,snap,{kind:'idle'}))
 const st:any={kind:'ask_confirm',intent:{kind:'create_menu',name:'Menu di Natale',sections:['Primi'],price:null,like:null,confidence:1,source:'rules'},question:'x'}
 for(const t of ['chiamalo menù festa','chiamalo menu festa'])P('readRules ask_confirm '+t,readRules(t,snap,st))
 for(const t of ['ecco il menù','menù','menu di oggi'])P('captionIsDish/MENU '+t,[captionIsDish(t,refs),/\b(?:menu|menù|cambio|cambia|cambiamo|nuovo|nuova|sostituisci|sostituisco|foglio|aggiorna|aggiorno|pranzo|cena|giorno|sera)\b/i.test(t)])
 writeFileSync('/private/tmp/claude-501/-Users-manuel-Documents-brain/9f7b8be9-79ce-4df7-86a5-577799703111/scratchpad/rev9/unit.txt',o)})
