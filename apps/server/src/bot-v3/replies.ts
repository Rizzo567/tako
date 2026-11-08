/** Bot titolare v3 — testi fissi aggiunti al v2 (le risposte dei singoli passi restano quelle di `../bot-v2/replies.ts`). Modulo puro. */
import {menuLabel,andList,join,UNDO_TAIL,cap,PENDING_HEAD,withArticle} from '../bot-v2/replies.js'
import {plain} from '../lib/twilio-menu-ai.js'
import {sameName} from '../lib/owner-brain-svuota.js'
import type {Intent,Snapshot} from '../bot-v2/types.js'
import type {MenuPick} from '../bot-v2/types.js'
import {resolveMenu} from '../bot-v2/engine.js'

export const TOO_MANY='*Troppe cose in un messaggio*\n\nNon ho cambiato nulla.\n\nMandamele in due messaggi, così non perdo niente.'
export const UNDO_IN_PLAN='«Annulla» lo faccio solo da solo: questa parte non l’ho fatta. Scrivimi *annulla* in un messaggio a parte.'
export const AFTER_DELETE_MENU='Ho eliminato il Menu e mi sono fermato lì: il resto del messaggio riscrivimelo da solo.'
export const PART_SEPARATE='Un piatto appena messo lo cambio solo dal messaggio dopo: da qui in avanti non ho fatto niente. Riscrivimi quella parte da sola.'
export const conflict=(names:string[])=>'*Non ho cambiato nulla*\n\nNello stesso messaggio mi dici due cose diverse su '+andList(names.map(n=>'*'+n+'*'))+'.\n\nScrivimi solo quella giusta.'
/** tiene SOLO i paragrafi-domanda di una risposta (per la coda: mai ripetere una scrittura come se fosse nuova) */
export const stripToQuestions=(t:string)=>t.split(/\n{2,}/).filter(p=>/\?|^(?:Rispondi|Scrivimi|Per averli)\b|Rispondi \*|Non li ho ancora|^\*Attenzione\*|^\d+\. |^Per «[^\n]*»:$/m.test(p)).join('\n\n')
/** toglie dal testo di un passo le domande (quando la domanda viva è un’altra, §1.16) */
export const stripQuestions=(t:string)=>t.split(/\n{2,}/).filter(p=>!/\?|^(?:Rispondi|Scrivimi|Per averli)\b|Rispondi \*|Non li ho ancora|^\*Attenzione\*|^\d+\. |^Per «[^\n]*»:$/m.test(p)).join('\n\n')
export const PLAN_HEAD='*Ho capito così, in ordine*'
export const PLAN_TAIL='*Non ho ancora fatto niente*: rispondi *sì* e faccio tutto, oppure *no* e rimandami tutto corretto.'
export const planQuestion=(lines:string[])=>join([PLAN_HEAD,lines.map((l,i)=>(i+1)+'. '+l).join('\n'),PLAN_TAIL])
/** 06/11 (vocale di Ale): la parte poco chiara si nomina */
/** rev. 7 M6: mai tagliare a metà parola */
const cut80=(w:string)=>w.length<=80?w:w.slice(0,80).replace(/\s+\S*$/,'')+'…'
export const planUnclear=(what0:string[])=>{const what=[...new Set(what0)];return '*Non ho capito una parte*\n\n'+(what.length?'Non sono sicuro di: '+andList(what.map(w=>'«'+cut80(w)+'»'))+'. Non ho fatto niente.':'Nel messaggio c’è una parte che non ho capito, quindi non ho fatto niente.')+'\n\nRiscrivimi quella parte da sola, poi il resto.'}
/** §1.18 già nel piano (06/11): due prezzi/disponibilità diverse sullo stesso piatto nello stesso messaggio → quella parte non si fa, si dice; il resto va avanti */
/** 06/11 giro 5: i passi incerti del modello si chiedono a parte, il resto va avanti */
export const planUnsure=(what:string[])=>'Non sono sicuro di '+andList([...new Set(what)].map(w=>'«'+cut80(w)+'»'))+': questa parte non la faccio, riscrivimela da sola.'
/** svuota un sottomenu e poi dice qualcosa su un piatto di quel sottomenu: lo svuota lo porta via comunque */
export const clearedAnyway=(name:string,section:string)=>'*'+name+'* sta '+(section?'nei *'+section+'*':'nel sottomenu')+' che svuoto: quella parte non serve.'
export const planConflict=(name:string,what:string[])=>'Su *'+name+'* mi dici due cose diverse ('+andList(what)+'): questa parte non la faccio, riscrivimela con quella giusta.'
/** domanda in coda scaduta (A16) e piano scaduto (A23): si dice */
export const expiredQuestion=(what:string)=>'La domanda su «'+what+'» che ti avevo promesso è scaduta (sono passati più di 10 minuti): se serve, riscrivimela.'
export const PLAN_EXPIRED='*Non ho fatto niente*\n\nLe modifiche che ti avevo elencato sono scadute (più di 10 minuti): non ho scritto niente.\n\nSe servono ancora, rimandami il messaggio.'
export const pdfOldPrice=(what:string)=>'Il PDF di adesso ha ancora il prezzo vecchio di '+what+': te lo rimando quando mi confermi.'
export const PLAN_UNCLEAR='*Non ho capito una parte*\n\nNel messaggio c’è una parte che non ho capito, quindi non ho fatto niente.\n\nMandami le richieste una per messaggio, per esempio «togli la lasagna» e poi «mandami il menu».'
export const PLAN_DROPPED='*Lascio stare*\n\nOk, lascio stare: non ho fatto niente.'
export const PLAN_YES_OR_NO='Qui mi serve solo *sì* o *no*:'
export const QUESTION_GONE='La domanda di prima non vale più (il menu è cambiato nel frattempo): se serve, riscrivimi la richiesta.'
export const questionGone=(what:string)=>'Non ho fatto: «'+what+'» (nel frattempo il menu è cambiato): se serve, riscrivimela.'
export const resumed=(what:string)=>'Riprendo: '+what+'.'
export const PLAN_LEFT='Lascio stare quello che ti avevo elencato (non l’ho fatto).'
export const UNDO_AFTER_PLAN='Se vuoi tornare indietro sull’ultima modifica scrivi di nuovo *annulla*.'
/** rev. 6 A10: risposta parziale al piano («solo la 2», «tutte tranne la 3») → piano ridotto da confermare */
export const planReduced=(k:number,n:number)=>(k===1?'Tengo solo un passo su '+n:'Tengo solo '+k+' passi su '+n)+', gli altri li lascio. Rileggi:'
/** rev. 8 A9: «annulla» lascia perdere anche le domande rimaste in coda: lo si dice */
export const queueDropped=(n:number)=>n===1?'Lascio stare anche la domanda che avevo in sospeso.':'Lascio stare anche le '+n+' domande che avevo in sospeso.'
/** 06/11 giro 2: una domanda che segue altre azioni (o torna dalla coda) dice DI COSA parla: «Per «svuotare i *Primi*»: nel Menu Giorno o nel Menu Cena?» */
export function subjectOf(i:Intent,snap:Snapshot):string{const x=i as any
 switch(i.kind){
  case 'clear':return i.sections==='all'?'svuotare tutto il '+(menuOf(i.menu,snap)||'Menu'):'svuotare '+andList(i.sections.map(sec=>artOf(sec)+' '+star(secName(sec,snap))))
  case 'list':return 'mettere '+andList(i.lists.flatMap(l=>l.names).slice(0,4).map(star))+(i.lists[0]?.section?' nei '+star(i.lists[0].section):'')
  case 'remove':return 'togliere '+andList(i.names.map(n=>star(inCarta(n,snap))))
  case 'swap':return 'togliere '+andList(i.out.map(star))+' e mettere '+andList(i.in.map(star))
  case 'rename':return 'rinominare '+star(inCarta(i.name,snap))+' in '+star(i.newName)
  case 'rename_group':return 'rinominare '+star(i.from)+' in '+star(i.to)
  case 'move_dish':return 'spostare '+(i.name?star(inCarta(i.name,snap)):'il piatto appena messo')+' '+inSec(i.section)
  case 'price_shift':return 'cambiare i prezzi '+ofSec(i.section)
  case 'price':return star(inCarta(x.name,snap))+' a '+eur(x.price)
  case 'availability':return (x.available===false?'segnare finito ':'rimettere disponibile ')+star(inCarta(x.name,snap))
  case 'delete_menu':return 'eliminare il '+(menuOf(i.menu,snap)||'Menu')
  case 'pdf':return 'il PDF del menu'
  case 'formula_price':return 'il prezzo delle opzioni'
  case 'create_menu':return 'creare il '+menuLabel(String(x.name??'Menu'))
  case 'menu_order':return 'spostare il '+(menuOf(x.menu,snap)||'Menu')
  default:return describeIntent(i,snap).replace(/^\*?([A-Z])/,(m,c)=>m.replace(c,c.toLowerCase()))}}
/** articolo di un sottomenu: «i Primi», «gli Antipasti», «le Pizze», «la Caffetteria», «il Brunch» */
/** lo svuota di un sottomenu con piatti passa dalla conferma del v2: nel piano si dice (R2-M5) */
const clearHasItems=(i:Extract<Intent,{kind:'clear'}>,snap:Snapshot)=>{if(i.sections==='all')return snap.items.length>0;const secs=i.sections.map(plain);return snap.items.some(it=>secs.includes(plain(it.section??'')))}
export const artOf=(n:string)=>{const f=plain(n),w=f.split(' ')[0]??'';const vow=/^[aeiou]/.test(w),sImp=/^(?:s[^aeiou]|z|gn|ps|x|y)/.test(w);if(f.endsWith('i'))return (vow||sImp)?'gli':'i';if(f.endsWith('e'))return 'le';if(f.endsWith('a'))return vow?'l’':'la';return (vow||sImp)?'lo':'il'}
export const ambiguousDish=(said:string,cands:string[])=>cands.length===1?'Per «'+said+'» in carta c’è solo *'+cands[0]+'*: se è quello, riscrivimi il nome intero. Questa parte non la faccio.':'Per «'+said+'» ci sono più piatti in carta: '+andList(cands.slice(0,4).map(c=>'*'+c+'*'))+(cands.length>4?' e altri':'')+'. Questa parte non la faccio: riscrivimela col nome intero.'
export const notInCarta=(names:string[])=>andList(names.map(n=>'«'+n+'»'))+(names.length>1?' non ci sono':' non c’è')+' in carta: questa parte non la faccio, controlla il nome e riscrivimela.'
export const heard=(t:string)=>'Ho sentito: «'+t.slice(0,160)+'»'
export const createdTouched=(names:string[])=>andList(names.map(n=>'*'+n+'*'))+(names.length>1?' sono piatti nuovi':' è un piatto nuovo')+': prezzo, «finito» o «togli» li cambio dal messaggio dopo, riscrivimi quella parte da sola.'
export const PENDING_HEAD_CLEAR='*Attenzione: non li ho ancora eliminati*\nSono i piatti da togliere della proposta di prima.'
/** nome del sottomenu come in carta («primi» → «Primi») */
export const secName=(sec:string,snap:Snapshot)=>snap.sections.find(x=>plain(x.name)===plain(sec))?.name??sec
export const about=(subject:string)=>'Per «'+subject+'»:'
/** mette «Per «…»:» davanti al primo paragrafo-domanda di una risposta (se non c'è già) */
export function withSubject(reply:string,subject:string):string{const ps=reply.split(/\n{2,}/);const k=ps.findIndex(p=>/\?/.test(p));if(k<0||/^Per «/.test(ps[0]!)||/^Per «/.test(ps[k-1]??''))return reply
 const bold=[...subject.matchAll(/\*([^*]+)\*/g)].map(m=>m[1]!);if(bold.length&&bold.every(b=>ps[k]!.includes('*'+b+'*')))return reply // la domanda nomina già il piatto: niente ridondanza (M9)
 ps.splice(k,0,about(subject));return ps.join('\n\n')}
export const pendingIntro=(i:number,n:number)=>'Una domanda'+(n>1?' ('+i+' di '+n+')':'')+':'
export const queued=(n:number,first?:string)=>'(Ho '+(n===1?'un’altra domanda':'altre '+n+' domande')+' in sospeso'+(first?(n===1?', su ':', la prima su ')+first:'')+': te '+(n===1?'la':'le')+' faccio dopo.)' // rev. 9 M6: si dice su cosa
export const pdfWithout=(names:string[])=>'Il PDF di adesso non contiene ancora '+andList(names.map(n=>'*'+n+'*'))+': te lo rimando quando mi rispondi.'
/** copertura (06/11): un pezzo del messaggio che comincia una richiesta e che nessun passo letto dal modello copre: si dice, mai perso in silenzio */
export const partLost=(parts:string[])=>parts.length===1?'La parte «'+parts[0]!.slice(0,80)+'» non l’ho capita: riscrivimela da sola.':'Le parti '+andList(parts.map(p=>'«'+p.slice(0,80)+'»'))+' non le ho capite: riscrivimele da sole, una per messaggio.'
/** aggiunge una nota in coda alla risposta, ma prima dell’ultima riga se quella è l’azione (layout v231: l’azione resta ultima) */
export const addNote=(reply:string,note:string)=>{const ps=reply.split(/\n{2,}/).filter(p=>p.trim());const last=ps[ps.length-1]??'';if(ps.length>1&&/^(?:Rispondi|Per tornare|Scrivimi|Per averli)\b|^Rispondi \*|^\*Non ho ancora fatto niente\*|^\(Ho un’altra domanda|^\(Ho altre /.test(last.trim()))return [...ps.slice(0,-1),note,last].join('\n\n');return [...ps,note].join('\n\n')}
/** B8 (revisione 06/11): la risposta informativa del v2 («Quale *X*? 1… 2… Non ho cambiato niente: riscrivimi il nome intero») dentro una risposta a più passi
 * diventa un paragrafo a puntini, senza «?» e senza numeri (un numero risponderebbe alla domanda viva), con l'istruzione e il soggetto */
export function infoNote(v2reply:string,subject:string):string{
 const ps=v2reply.split(/\n{2,}/).map(p=>p.trim()).filter(Boolean)
 const head=ps[0]!.split('\n'),q=head[0]!,opts=head.slice(1).map(l=>l.replace(/^\d+\.\s*/,'• '))
 const name=q.match(/\*([^*]+)\*/)?.[1],intro=name?'ci sono più *'+name+'* in carta':q.replace(/\?$/,'')
 const tail=ps.slice(1).join(' ').replace(/^Non ho cambiato niente:\s*/i,'').replace(/^riscrivimi/,'Riscrivimi').trim()
 return about(subject)+' '+intro+':\n'+opts.join('\n')+(tail?'\n'+tail:'')}
/** inserisce un paragrafo informativo PRIMA della domanda viva (l'ultimo gruppo di paragrafi-domanda, compreso «Per «…»:» e la riga di azione) e dopo i blocchi scritti */
export function insertInfo(reply:string,info:string):string{const ps=reply.split(/\n{2,}/).filter(p=>p.trim());const isQ=(p:string)=>/\?|^(?:Rispondi|Scrivimi|Per averli)\b|Rispondi \*|Non li ho ancora|^\*Attenzione\*|^\d+\. |^Per «[^\n]*»:$|^\*Non ho ancora fatto niente\*/m.test(p)
 let k=ps.findIndex(p=>/\?/.test(p)&&!/^\*[^*\n]+\*$/.test(p));if(k<0)return [...ps,info].join('\n\n')
 while(k>0&&/^Per «[^\n]*»:$|^Per tornare come prima/.test(ps[k-1]!))k--
 return [...ps.slice(0,k),info,...ps.slice(k)].join('\n\n')}
export const afterDeleteMenu=(rest:string)=>'Ho eliminato il Menu e mi sono fermato lì: «'+rest.slice(0,80)+'» non l’ho fatto, riscrivimelo da solo.'
export const restUnread=(part:string)=>'Il resto del messaggio («'+part.slice(0,80)+'») non l’ho capito: riscrivimelo da solo.'

const eur=(n:number)=>(Number.isInteger(n)?String(n):n.toFixed(2).replace('.',','))+' €'
const star=(x:string)=>'*'+x+'*'
function menuOf(pick:MenuPick|'all'|{ids:string[]}|undefined,snap:Snapshot):string{
 if(!pick){const r=resolveMenu(null,snap,{ctxMenuId:snap.ctxMenuId});return r.kind==='one'?menuLabel(r.menu.name)+' (quello di cui parliamo)':r.kind==='ask'?'Menu da dirmi (ti chiedo quale)':''}
 if(pick==='all')return 'tutti i Menu'
 if('ids' in pick)return andList(pick.ids.map(id=>menuLabel(snap.menus.find(m=>m.id===id)?.name??'Menu')))
 if('id' in pick){const m=snap.menus.find(x=>x.id===pick.id);return m?menuLabel(m.name):''}
 const r=resolveMenu(pick,snap);if(r.kind==='one')return menuLabel(r.menu.name) // il nome vero del Menu, non l'alias (M5)
 const a=pick.alias;return a==='pranzo'?'Menu di pranzo':a==='giorno'?'Menu del giorno':a==='cena'?'Menu di cena':a==='sera'?'Menu di stasera':'Menu «'+a+'»'}
/** «del Menu X» solo dove il Menu conta (svuota, elenchi, PDF, elimina): togli/prezzo/finito cercano il piatto per nome in tutta la carta */
const inMenu=(pick:MenuPick|undefined,snap:Snapshot,need=false)=>{if(!pick&&!need)return '';const m=menuOf(pick,snap);return m?' del '+m:''}
/** Un passo del piano letto dal modello, detto in una riga (§1.17): il titolare deve vedere ESATTAMENTE cosa farò. `ctxMenu` = il Menu
 * nominato da un passo precedente dello stesso piano: un elenco senza Menu dopo «svuota il menu cena» va lì. */
/** nome come in carta: esatto, oppure l'UNICO piatto che lo contiene; con più omonimi («tagliata» × 3) resta il nome del titolare, con l'iniziale maiuscola */
const inCarta=(n:string,snap:Snapshot)=>{const p=plain(n);const exact=snap.items.find(it=>plain(it.name)===p);if(exact)return exact.name;const part=snap.items.filter(it=>plain(it.name).includes(p)||p.includes(plain(it.name)));const names=[...new Set(part.map(it=>it.name))];if(names.length===1)return names[0]!;const near=nearest(p,snap);return near??n.charAt(0).toUpperCase()+n.slice(1)}
/** distanza di modifica (refusi di tastiera o di trascrizione: «capresi», «brusketta») */
const lev=(a:string,b:string)=>{const m=a.length,n=b.length;if(!m)return n;if(!n)return m;let prev=Array.from({length:n+1},(_,j)=>j);for(let i=1;i<=m;i++){const cur=[i];for(let j=1;j<=n;j++)cur[j]=Math.min(prev[j]!+1,cur[j-1]!+1,prev[j-1]!+(a[i-1]===b[j-1]?0:1));prev=cur}return prev[n]!}
/** Risoluzione di un nome detto dal titolare sulla carta (06/11, test di Manuel): esatto → unico contenuto (con 2+ parole) → vicino (refuso/trascrizione:
 * distanza ≤2 sull'intero, oppure parole che combaciano) → ambiguo (più candidati: si chiederà) → assente. Il piano promette solo ciò che farà. */
export type DishResolution={kind:'exact'|'unique'|'near'|'ambiguous'|'none',name?:string,candidates?:string[]}
const STOP=new Set(['la','il','lo','le','i','gli','l','un','una','di','del','della','dei','degli','delle','con','e','ed','al','alla','ai','agli','alle','in','su','per','da','o','senza'])
const tokens=(t:string)=>plain(t).split(' ').filter(w=>w&&!STOP.has(w))
const stripArt=(p:string)=>p.replace(/^(?:la|il|lo|le|i|gli|l|un|una|dei|degli|delle|del|della)\s+/,'')
/** 06/11 revisione 5: parole intere, mai sottostringhe («pomodoro» non è «salsa di pomodoro…»); prefissi e refusi solo fra parole di 4+ lettere (U.S.A → u/s/a
 * non valgono); distanza ≤1 sotto le 8 lettere e ≤2 da 8 in su, con la stessa iniziale («fanta» ≠ Fantasia, «patata» ≠ Pirata); `sameName` del v2 per l'esatto
 * («gnocchi alla sorrentina» = Gnocchi sorrentina); doppioni di maiuscole uniti; articolo iniziale tolto. */
export function resolveDish(n:string,snap:Snapshot):DishResolution{
 const p0=plain(n);if(!p0)return{kind:'none'};const p=stripArt(p0)||p0
 const seen=new Map<string,string>();for(const it of snap.items){const k=plain(it.name);if(!seen.has(k))seen.set(k,it.name)}const names=[...seen.values()]
 // rev. 6 A13 / 7 M4: «la pizza margherita», «la pinsa classica», «il panino X»: la parola del genere davanti non fa parte del nome in carta
 {const p1=p.replace(/^(?:pizza|pinsa|panino|hamburger|burger|cocktail|birra|vino|drink|tacos?|insalata)\s+(?=\S)/,'');if(p1!==p&&!names.some(nm=>plain(nm)===p)){const r=resolveDish(p1,snap);if(r.kind!=='none')return r}}
 const lit=names.filter(nm=>plain(nm)===p),exact=lit.length?lit:names.filter(nm=>sameName(nm,p)) // rev. 6 A3 / 7 A6: il nome letterale vince su genere/numero (VEGANA ≠ VEGAN)
 if(exact.length===1)return{kind:'exact',name:exact[0]!};if(exact.length>1)return{kind:'ambiguous',candidates:exact}
 // rev. v251 A4: solo le parole del NOME, non quelle fra parentesi («Smash Burger Singolo (…, cipolla di Tropea, …)»: «cipolla» non è quel piatto)
 const tk=tokens(p),word=(nm:string)=>(' '+plain(bareName(nm))+' ').includes(' '+p+' '),contained=names.filter(word)
 if(contained.length===1){if(tk.length>=2)return{kind:'unique',name:contained[0]!};return{kind:'near',name:contained[0]!}} // «bruschetta» → Bruschetta Victoria; 08/11 (Manuel: «doppio», «triplo»): una parola dentro UN solo piatto = vicino (il piano lo dice «hai detto…» e chiede il sì), mai «riscrivimi il nome intero»
 if(contained.length>1)return{kind:'ambiguous',candidates:contained}
 const near=nearest(p,snap);if(near)return{kind:'near',name:near}
 // 06/11 (vocale di Ale «degli rosticini»): una parola di 6+ lettere che sta DENTRO una sola parola di un piatto, più lunga di almeno 2 lettere (troncata dalla trascrizione) = vicino
 if(tk.length===1&&p.length>=6){const inner=names.filter(nm=>tokens(bareName(nm)).some(d=>d.length>=p.length+2&&d.includes(p)));if(inner.length===1)return{kind:'near',name:inner[0]!}}
 if(tk.length){const score=(nm:string)=>{const dt=tokens(bareName(nm));let hit=0;for(const w of tk)if(dt.some(d=>d===w||(w.length>=5&&d.length>=5&&((d.startsWith(w)&&d.length<=w.length+2)||(w.startsWith(d)&&w.length<=d.length+2)))||(w.length>=5&&d.length>=5&&(w[0]===d[0]||(!!snap.voice&&simFirst(w[0]!,d[0]!)))&&lev(d,w)<=1)))hit++;return hit/tk.length}
  const scored=names.map(nm=>[nm,score(nm)] as const).filter(([,sc])=>sc>=0.6).sort((a,b)=>b[1]-a[1])
  if(scored.length){const best=scored[0]![1],top=scored.filter(([,sc])=>sc===best).map(([nm])=>nm);return top.length===1?{kind:'near',name:top[0]!}:{kind:'ambiguous',candidates:top}}}
 return{kind:'none'}}
/** 08/11 (Manuel a voce: «Forchetta, mettila 9 euro» = Porchetta): nei vocali la prima lettera può essere sentita male fra consonanti simili */
const SIM_FIRST=['pbfv','td','cgkq','sz','mn','lr']
export const simFirst=(a:string,b:string)=>a===b||SIM_FIRST.some(g=>g.includes(a)&&g.includes(b))
/** l'UNICO piatto in carta a distanza ≤2 (nomi di almeno 5 lettere), altrimenti null */
export const nearest=(p:string,snap:Snapshot):string|null=>{if(p.length<5)return null;const max=p.length>=8?2:1;const hits=[...new Map(snap.items.filter(it=>{const q=plain(it.name);return q[0]===p[0]&&Math.abs(q.length-p.length)<=max&&lev(q,p)<=max}).map(it=>[plain(it.name),it.name] as const)).values()];return hits.length===1?hits[0]!:null}
export function describeIntent(i0:Intent,snap0:Snapshot,ctxMenu?:MenuPick):string{
 const snap=ctxMenu&&'id' in ctxMenu?{...snap0,ctxMenuId:ctxMenu.id}:snap0
 // il nome come in carta (06/11: «1. *caprese* finito» → «*Caprese*»)
 let i:Intent=(i0.kind==='price'||i0.kind==='availability')?{...i0,name:inCarta((i0 as any).name,snap)} as Intent:i0.kind==='remove'?{...i0,names:i0.names.map(n=>inCarta(n,snap))}:i0.kind==='swap'?{...i0,out:i0.out.map(n=>inCarta(n,snap))}:i0.kind==='rename'?{...i0,name:inCarta(i0.name,snap)}:i0
 // elenco senza Menu: se il sottomenu nominato esiste in UN solo Menu, è quello (06/11: «Nei *Dolci* del Menu da dirmi» diventava «Alla carta» dopo il «sì»)
 if(i.kind==='list'&&!i.menu&&!snap.ctxMenuId){const secs=i.lists.map(l=>l.section).filter((x):x is string=>!!x);if(secs.length){const menus=new Set(snap.sections.filter(x=>secs.some(sc=>plain(x.name)===plain(sc))).map(x=>x.menu));if(menus.size===1){const m=snap.menus.find(x=>x.name===[...menus][0]);if(m)i={...i,menu:{id:m.id}} as Intent}}}
 switch(i.kind){
  case 'clear':return (i.sections==='all'?'Svuoto tutto il '+(menuOf(i.menu,snap)||'Menu'):'Svuoto '+andList(i.sections.map(sec=>artOf(sec)+' '+star(secName(sec,snap))))+inMenu(i.menu,snap,true))+(clearHasItems(i,snap)?' (al sì ti chiedo conferma)':'')+(i.keep?.length?' (tengo '+andList(i.keep.map(star))+')':'')
  case 'list':return i.lists.map(l=>(l.section?(i.replace?'Nei '+star(secName(l.section,snap))+inMenu(i.menu,snap,true)+' metto solo: ':'Nei '+star(secName(l.section,snap))+inMenu(i.menu,snap,true)+' aggiungo: '):'Aggiungo'+inMenu(i.menu,snap,true)+' (sottomenu da dirmi): ')+(l.names.length?l.names.join(', '):'nessun piatto')).join(' · ')
  case 'swap':return 'Tolgo '+andList(i.out.map(star))+' e metto '+andList(i.in.map(star))+inMenu(i.menu,snap)
  case 'rename':return 'Rinomino '+star(i.name)+' in '+star(i.newName)+(i.price!==undefined?' a '+eur(i.price):'')+inMenu(i.menu,snap)
  case 'rename_group':return 'Rinomino '+(i.scope==='menu'?'il Menu ':'')+star(i.from)+' in '+star(i.to)+(i.scope!=='menu'?inMenu(i.menu,snap):'') // 08/11: sottomenu, titolo della pagina o Menu
  case 'remove':return 'Tolgo '+andList(i.names.map(star))+inMenu(i.menu,snap)
  case 'restore':return 'Rimetto '+andList(i.names.map(star))+inMenu(i.menu,snap)
  case 'delete_menu':return 'Elimino il '+(menuOf(i.menu,snap)||'Menu')+' intero (ti chiederò conferma)'
  case 'pdf':{const ctx=!i.menu&&snap.ctxMenuId?resolveMenu(null,snap,{ctxMenuId:snap.ctxMenuId}):null;const mm=i.menu?menuOf(i.menu,snap):ctx&&ctx.kind==='one'?menuLabel(ctx.menu.name):'' // 06/11: il Menu del passo prima vale anche per il PDF
   return 'Ti mando il PDF'+(mm?(/^tutti/i.test(mm)?' di ':mm.includes(' e ')?' dei Menu ':' del ')+mm:' del menu (ti chiedo quale)')} // rev. 7 B2: «di tutti i Menu», «dei Menu *X* e *Y*»
  case 'price':return star(i.name)+' a '+eur(i.price)+inMenu(i.menu,snap)
  case 'availability':return (i.available?'Torna disponibile: ':'Segno finito: ')+star(i.name)+inMenu(i.menu,snap)
  case 'move_recent':return 'Sposto i piatti appena scritti'+(i.section?' nei '+star(i.section):'')+(i.menu?' nel '+menuOf(i.menu,snap):'')
  case 'ask_info':return i.what==='presence'?'Ti dico se c’è '+star(cap(i.name??'')):i.what==='formulas'?'Ti dico i prezzi'+inMenu(i.menu,snap):i.what==='section'?'Ti dico cosa c’è nei '+star(i.section??''):i.what==='menu'?'Ti dico cosa c’è nel menu':'Ti dico cosa hai messo oggi'
  case 'formula_price':return (i.formula==='*'?'Tutte le opzioni':i.formula?star(i.formula):'Un’opzione (ti chiedo quale)')+inMenu(i.menu,snap)+(i.price>0?' a '+eur(i.price)+' (al sì ti chiedo conferma)':' (ti chiedo il prezzo)')
  case 'create_menu':return 'Creo il '+menuLabel(String((i as any).name??'Menu'))+' (ti chiedo com’è fatto)' // rev. 8 M7: mai «create_menu» grezzo
  case 'menu_order':{const x=i as any;return 'Sposto il '+(menuOf(x.menu,snap)||'Menu')+(x.position==='last'?' in fondo':x.position===1?' in prima posizione':' al posto '+x.position)}
  case 'menu_visible':{const x=i as any;return (x.value?'Pubblico il ':'Nascondo il ')+(menuOf(x.menu,snap)||'Menu')+(x.value?' (i clienti lo vedranno)':' (i clienti non lo vedranno più)')} // rev. 6 A9: mai «Menu_visible» grezzo
  case 'correction':return star(i.phrase)+(i.how==='join'?' è un piatto solo':' sono piatti separati')
  case 'yes':return 'Confermo quello che avevo proposto'
  case 'no':return 'Lascio stare quello che avevo proposto'
  case 'number':return 'Rispondo «'+(i as any).n+'» alla domanda di prima'
  case 'all':return 'Rispondo «tutti» alla domanda di prima'
  case 'undo':return 'Annullare l’ultima modifica (scrivimi *annulla* da solo)'
  case 'move_dish':return 'Sposto '+(i.name?star(inCarta(i.name,snap)):'il piatto appena messo')+' '+inSec(i.section)
  case 'price_shift':return (i.delta<0?'Abbasso':'Aumento')+' di '+eur(Math.abs(i.delta))+' i prezzi '+ofSec(i.section)+' (al sì ti chiedo conferma)'
  case 'plan_revert':return 'Rimetto com’era: '+i.lines.join('; ')
  case 'other':return 'Questa parte non l’ho capita: «'+String((i as any).text??'').slice(0,80)+'»'
  default:return cap(i.kind)}}

/** Risposta unica di un turno con più passi (§1.15), SOLO con i paragrafi scritti dal v2, nell'ordine dei passi:
 * - la coda «annulla» una volta sola: dopo l'ultima scrittura, prima delle domande;
 * - un titolo «*Menu X aggiornato*» una volta (la prima); un blocco «*Sottomenu*\n• …» solo nella sua ultima versione;
 * - l'ULTIMO passo porta la domanda viva (il v2 ripete in coda proposta/domanda sopravvissute): le domande dei passi prima sono superate
 *   (o sono già nella coda `pending`) e i paragrafi che l'ultimo passo ripete compaiono solo lì; `tail` = domanda rimessa dalla coda (§1.16). */
/** Un passo della risposta: `question` = il passo ha SOLO chiesto (stato finale proposta/domanda, nessuna scrittura): tutto il suo testo è
 * domanda e, se non è l'ultimo passo, è superato (la domanda viva la porta l'ultimo passo o la coda). */
export type Part={text:string,question?:boolean,/** il passo ha lasciato una proposta */proposal?:boolean,/** la proposta è ancora sotto alla fine: il testo resta anche se è «solo domanda» (a meno che l'ultimo passo la ripeta) */keep?:boolean}
export function compose(parts0:(string|Part)[],wrote:boolean,tail?:string):string{
 const parts:Part[]=parts0.map(p=>typeof p==='string'?{text:p}:p),texts=parts.map(p=>p.text)
 const UNDO=/\n?\s*Per tornare come prima scrivi \*annulla\* entro 10 minuti\.\s*$/
 const paras=(t:string|undefined)=>(t??'').split(/\n{2,}/).map(p=>p.replace(UNDO,'').trim()).filter(Boolean)
 const isTitle=(p:string)=>/^(?:\*[^*\n]+ (?:aggiornato|svuotato|eliminato)\*|Menu \*[^*\n]+\* (?:aggiornato|svuotato|eliminato)|\*[^*\n]+\*)$/.test(p)&&!/^\*(?:Tolgo|Eliminati|Attenzione)/.test(p) // una riga tutta in grassetto = titolo (M3: «Prezzo cambiato» non a metà)
 const blockHead=(p:string)=>{const m=p.match(/^(\*[^*\n]+\*(?: del [^\n]+)?)\n• /);return m?m[1]:null}
 const isQuestion=(p:string)=>/\?|^(?:Rispondi|Scrivimi|Per averli)\b|Rispondi \*|Non li ho ancora|^\*Attenzione\*|Non ho ancora (?:fatto|cambiato|scritto)|^\d+\. |^Per «[^\n]*»:$/m.test(p) // «Per «…»:» (soggetto) è parte della domanda (revisione 06/11 A17)
 const all=texts.map(paras),last=all[all.length-1]??[],tailP=paras(tail)
 const lastSet=new Set([...last,...tailP])
 const seen=new Set<string>(),out:string[]=[]
 const push=(p:string)=>{if(seen.has(p))return;seen.add(p);out.push(p)}
 // chiave di un blocco = titolo del Menu che lo precede nello stesso passo + sottomenu (Contorni del Giorno ≠ Contorni della Cena)
 const keys=(xs:string[])=>{let t='';return xs.map(p=>{if(isTitle(p))t=p;const h=blockHead(p);return h?t+'|'+h:null})}
 const laterKeys=all.map(keys)
 const lastRepeats=[...last,...tailP].some(p=>/^\*Attenzione\*|Non li ho ancora/.test(p))
 all.slice(0,-1).forEach((xs,k)=>{
  if(parts[k]!.keep&&!lastRepeats){const isClear=xs.some(p=>/Vuoi eliminare|Elimino tutti|^\*Tolgo:\*|\bsvuot/im.test(p));push(isClear?PENDING_HEAD_CLEAR:PENDING_HEAD);for(const p of xs){if(isTitle(p))continue;if(!isQuestion(p)||isClear){push(p);continue}const bullets=p.split('\n').filter(l=>/^• /.test(l));if(bullets.length)push(bullets.join('\n'))}return} // 07/11 (rev. C-M3): la domanda «Vuoi eliminare…?» dello svuota resta intera // i piatti della proposta anche se stanno nella domanda (R3-M1); svuota ≠ «mandati prima» (R4-M10) // la proposta ancora sotto: i suoi piatti con l'avviso «NON li ho ancora scritti»
  if(parts[k]!.question)return // passo di sola domanda: superato
  const ks=laterKeys[k]!
  xs.forEach((p,j)=>{
  if(isTitle(p)){push(p);return}
  if(lastSet.has(p))return
  if(isQuestion(p))return // le domande dei passi prima sono superate: o le ha consumate un passo dopo, o sono in coda (tail/pending)
  const h=ks[j];if(h&&laterKeys.slice(k+1).some(ys=>ys.includes(h)))return
  push(p)})})
 let undone=!wrote
 for(const p of last){if(!undone&&isQuestion(p)){out.push(UNDO_TAIL);undone=true}
  if(isTitle(p)){push(p);continue}
  if(blockHead(p)){out.push(p);seen.add(p);continue}
  push(p)}
 if(!undone)out.push(UNDO_TAIL)
 for(const p of tailP)push(p)
 // accanto a una scrittura «non ho cambiato niente» sarebbe falso: vale per QUELLA parte
 return (wrote?out.map(p=>p.replace(/[:,]\s*non ho cambiato (?:niente|nulla)\.?/g,': questa parte non l’ho fatta.').replace(/\bNon ho (?:ancora )?cambiato (?:niente|nulla)(\.?)/g,(_m,d:string)=>'Questa parte non l’ho fatta'+d).replace(/\bnon ho (?:ancora )?cambiato (?:niente|nulla)(\.?)/g,(_m,d:string)=>'questa parte non l’ho fatta'+d)):out).join('\n\n')}

/** 06/11 (Manuel, test dal telefono): «Non ho capito» dice COSA non ha capito e cosa sa fare con ciò che il messaggio nomina, al posto dei due esempi fissi */
export function notUnderstoodAbout(text:string,snap:Snapshot,o:{quote?:boolean}={}):string{
 const t=text.trim().replace(/\s+/g,' '),q='«'+(t.length>120?t.slice(0,120).replace(/\s+\S*$/,'')+'…':t)+'»',p=plain(t)
 const menu=snap.menus.find(m=>{const n=plain(m.name).replace(/^menu\s+(?:del\s+|di\s+|della\s+)?/,'');return n.length>=3&&(' '+p+' ').includes(' '+n+' ')})
 // 07/11 (rev. C-M4): il piatto nominato vince sul Menu («il pulled pork del pranzo…» parla del piatto); fra più piatti il più lungo
 const dish=snap.items.filter(i=>plain(i.name).length>=4&&(' '+p+' ').includes(' '+plain(i.name)+' ')).sort((a,b)=>plain(b.name).length-plain(a.name).length)[0]
 const can=dish?'Con *'+dish.name+'* posso: cambiare il prezzo («'+dish.name.toLocaleLowerCase('it')+' a 12»), segnarlo finito o di nuovo disponibile, toglierlo o rimetterlo, cambiargli nome («rinomina '+dish.name.toLocaleLowerCase('it')+' in …»), spostarlo in un altro sottomenu.'
  :menu?'Con il '+menuLabel(menu.name)+' posso: mandartelo in PDF, svuotarlo, eliminarlo, pubblicarlo o nasconderlo ai clienti, spostarlo di posizione («sposta il '+menuLabel(menu.name).replace(/\*/g,'')+' in prima posizione»)'+(menu.formulas?.length?', cambiare i prezzi delle opzioni.':'.')
  :(()=>{const ex=localExample(snap);return ex?'Posso: aggiungere piatti («'+inSec(ex.sec).replace(/\*/g,'').toLocaleLowerCase('it')+' metti …»), cambiare prezzi («'+ex.dish+' a 12»), segnare finiti, togliere, spostare un piatto in un altro sottomenu, cambiare i nomi, mandare il PDF.':'Posso: aggiungere piatti («nei primi metti …»), cambiare prezzi («X a 12»), segnare finiti, togliere, mandare il PDF, creare, eliminare o spostare un Menu.'})() // 08/11: esempi dal menu del locale
 return '*Non ho capito*\n\n'+(o.quote===false?'':q+'\n\n')+can+'\n\nSe era un’altra cosa, riscrivimela con parole semplici.'}

// ---------- 08/11 (Manuel, prove a voce su Panuzza's) ----------
const inSec=(sec:string)=>withArticle(cap(sec),'in',true)
const ofSec=(sec:string)=>withArticle(cap(sec),'di',true)
/** domanda a metà piano («anzi prima dimmi quanto costa il doppio»): si risponde e il piano RESTA aperto */
export const planStill=(n:number)=>(n===1?'Faccio la modifica di prima?':'Faccio le '+n+' modifiche di prima?')+' Rispondi *sì* o *no*.'
/** «ok», «perfetto» a bot libero dopo una scrittura: niente di ridondante (SPEC §9: niente emoji, titolo in grassetto) */
export const OK_ACK='*Ok*'
/** esempi presi dal menu del locale (mai «Tagliata» o «nei primi» se nel locale non ci sono) */
export function localExample(snap:Snapshot):{dish:string,sec:string}|null{
 const vis=snap.items.filter(i=>!i.hidden&&plain(i.name).length>=4&&/^[\p{L} ']+$/u.test(i.name.trim())&&plain(i.name).split(' ').length<=3).sort((a,b)=>a.name.length-b.name.length)
 const d=vis[0]??snap.items.filter(i=>!i.hidden)[0];if(!d)return null
 return{dish:d.name.toLocaleLowerCase('it'),sec:d.section??snap.sections[0]?.name??''}}
/** passi del piano scritto che non so rimettere uno per uno (piatti tolti o creati): si dice come si fa */
export const revertByUndo=(lines:string[])=>(lines.length===1?'«'+lines[0]+'» non lo so rimettere da solo':'Questi passi non li so rimettere da soli: '+andList(lines.map(l=>'«'+l+'»')))+': scrivimi *annulla* per tornare a prima di tutto il piano, poi rifai quello che serve.'
/** rev. v251 A4: il nome di un piatto senza ciò che sta fra parentesi (ingredienti, note) */
export const bareName=(nm:string)=>nm.replace(/\([^)]*\)/g,' ').replace(/\s+/g,' ').trim()||nm
const INGREDIENTS=new Set('cipolla cipolle vodka rum gin whisky rucola cheddar bacon pomodoro pomodori pomodorini mozzarella funghi prosciutto tonno salmone gamberi gamberetti uovo uova panna limone cioccolato pistacchio nutella basilico origano aglio peperoncino olive capperi acciughe alici salsa sugo ragu pesto grana parmigiano pecorino ricotta speck salame nduja zucchine melanzane peperoni patate lattuga avocado guacamole ketchup maionese senape miele noci mandorle nocciole fragole caffe crema burro zola gorgonzola provola scamorza wurstel salsiccia pancetta guanciale'.split(' '))
/** una parola sola che è un ingrediente comune («vodka», «cipolla»): toglierla/segnarla finita vuol dire il piatto intero, e lo si dice */
export const isIngredient=(said:string)=>{const ws=plain(said).split(' ').filter(w=>!/^(?:la|il|lo|le|i|gli|l|un|una)$/.test(w));return ws.length===1&&INGREDIENTS.has(ws[0]!)}
/** rev. v251: rinvio col piano aperto («fallo dopo», «domani», «a fine servizio»): il piano resta, niente scritture */
export const PLAN_KEPT='*Va bene, lo tengo da parte*\n\nQuando vuoi rispondi *sì* (vale 10 minuti), oppure *no* per lasciar perdere.'
