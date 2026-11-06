/** Bot titolare v3 — segmentatore deterministico (SPEC v3 §1.13). Taglia il messaggio nei pezzi che iniziano una richiesta nuova: dopo
 * un a capo, un «;», un punto seguito da spazio, oppure dopo un connettivo («e poi», «poi», «inoltre», «e», «ma», una virgola) SOLO se
 * quello che segue comincia con un verbo di comando o una richiesta di menu. Una «e» fra due nomi di cibo («fagiolini e patate») non taglia
 * mai: lì decide `dish-split` dentro il lettore v2. Un pezzo solo = il messaggio va al v2 così com'è. Modulo puro. */
import {plain} from '../lib/twilio-menu-ai.js'

/** Verbi/forme che aprono una richiesta nuova (forma piana: niente accenti, apostrofi → spazio). */
const VERB='(?:togli\\w*|toglie\\w*|lev(?:a|ami|ate|aci|iamo)\\b|elimin(?:a|ami|ate|iamo)\\b|cancell(?:a|ami|ate|iamo)\\b|svuot(?:a|ami|ate|iamo)\\b|rimuov(?:i|imi|ete|iamo)\\b|nascond(?:i|imi|ete|iamo)\\b|mett(?:i|ici|imi|ete|iamo)\\b|inser(?:isci|iscimi|ite|iamo)\\b|aggiung(?:i|imi|ici|ete|iamo)\\b|sostitu(?:isci|ite|iamo)\\b|cambi(?:a|ami|ate|iamo)\\b|rimett(?:i|imi|ici|ete|iamo)\\b|riaggiung(?:i|ete)\\b|riattiv(?:a|ate)\\b|mand(?:a|ami|aci|ate|atemi|amelo)\\b|invi(?:a|ami|ate|amelo)\\b|stamp(?:a|ami|ate|amelo)\\b|fammi\\s+vedere|fammi\\s+avere|segn(?:a|ami|ate|alo|ala|ali)\\b|spost(?:a|ami|ate|iamo)\\b|annull(?:a|ate|iamo)\\b|dimmi|dicci|c\\s?[eé](?=\\s|$)|ci\\s+sono|quanto\\s+(?:costa|costano|viene|vengono)|quali\\s+sono|cosa\\s+c\\s?[eé](?=\\s|$)|cos\\s?[eé](?=\\s|$)|aument(?:a|ami|ate|iamo)\\b|alz(?:a|ami|ate|iamo)\\b|abbass(?:a|ami|ate|iamo)\\b|diminu(?:isci|ite|iamo)\\b|rinomin(?:a|ami|ate)\\b|(?:nei|negli|nelle|nel|nella|in|dai|dagli|dalle|dal|dalla|tra\\s+i|fra\\s+i)\\s+(?:\\S+\\s+){1,4}?(?:inser\\w*|aggiung\\w*|mett\\w*|sostitu\\w*|togli\\w*|lev[ao]\\w*|elimin\\w*|cancell\\w*|svuot\\w*)\\b|il\\s+(?:completo|solo\\s+primo|solo\\s+secondo)\\b|(?:la|il|lo|le|i|gli|l)\\s+\\S+(?:\\s+\\S+){0,3}?\\s+a\\s+\\d|i\\s+(?:primi|secondi|contorni|dolci|antipasti)\\s+sono|le\\s+\\w+\\s+sono\\s+finit|il\\s+\\w+\\s+é\\s+finito|la\\s+\\w+\\s+é\\s+finita)'
/** «X è finito», «le carote sono finite», «il nodino è tornato»: una richiesta di disponibilità apre un pezzo nuovo */
const AVAIL='(?:\\S+\\s+){1,5}?(?:é|sono)\\s+(?:finit|esaurit|terminat|tornat|disponibil)\\w*'
const START='(?:'+VERB+'|'+AVAIL+')'
const CONN='(?:e\\s+poi|e\\s+dopo|e\\s+adesso|e\\s+ora|poi|inoltre|dopo|adesso|ora|intanto|quindi|allora|e\\s+anche|e\\s+pure|ed|e|ma|mentre|invece|anche)'
/** I tagli si calcolano su una copia «piana» del testo lunga quanto l'originale (`flat`), così gli indici valgono sul testo vero. */
/** a capo, «;», punto e virgola tagliano SOLO se il pezzo dopo comincia una richiesta (un elenco «un piatto per riga» resta intero) */
/** una «e» nuda NON taglia davanti a una disponibilità («pasta e fagioli è finita» è un piatto solo): lì servono virgola, «poi», a capo */
const CONN_STRONG='(?:e\\s+poi|e\\s+dopo|e\\s+adesso|e\\s+ora|e\\s+anche|ed\\s+anche|e\\s+pure|poi|inoltre|dopo|adesso|ora|intanto|quindi|allora|mentre|invece)'
const SPLIT=new RegExp('(?:\\s*[;\\n]+\\s*(?=(?:'+CONN+'\\s+)?'+START+')|\\s*\\.\\s+(?=(?:'+CONN+'\\s+)?'+START+')|\\s*,\\s*(?=(?:'+CONN+'\\s+)?'+START+')|\\s+'+CONN+'\\s+(?='+VERB+')|\\s+'+CONN_STRONG+'\\s+(?='+AVAIL+'))','giu')
/** in testa a un pezzo: il connettivo mangiato dal taglio e gli avverbi di tempo che il lettore v2 non scarta («adesso togli…») */
const LEAD=new RegExp('^(?:'+CONN+'\\s+)+','i')
/** Copia del testo con la stessa lunghezza: lettere senza accento e in minuscolo, apostrofi → spazio (così gli indici del taglio valgono sull'originale). */
/** «è»/«é» restano «é»: la «e» congiunzione non deve mai confondersi con «è» di «è finito» (le altre lettere perdono l'accento). */
const flat=(t:string)=>decimals(Array.from(t,ch=>{const l=ch.toLowerCase();if(l==='è'||l==='é')return 'é';const p=l.normalize('NFD').replace(/[\u0300-\u036f]/g,'');return /^[a-z0-9]$/.test(p)?p:/\s/.test(ch)?ch:/[,;.\n]/.test(ch)?ch:' '}).join(''))
/** «1,20» non è una virgola che separa richieste: nella copia piana diventa «1.20» (stessa lunghezza; il punto taglia solo se seguito da spazio) */
const decimals=(f:string)=>f.replace(/(\d),(?=\d)/g,'$1.')

/** Il pezzo comincia una richiesta (verbo di comando, PDF, domanda, disponibilità)? «cena» no, «mandami il menu cena» sì: serve a non prendere un comando
 * per la risposta a «quale Menu?» del turno prima. */
const STARTS=new RegExp('^(?:'+CONN+'\\s+)?'+START,'iu')
/** Testo come lo legge il v3 (06/11, fuzz): spazi doppi/tab → uno; «X e finito/esaurito/terminato» senza accento → «è»; cortesia in coda via (se resta qualcosa) */
export function tidy(text:string):string{const t=String(text??'').replace(/[ \t\u00a0]+/g,' ').replace(/ *\n */g,'\n').trim().replace(/\b[eé] (?=(?:finit|esaurit|terminat|tornat|disponibil)\w*\b)/gi,'è ');const u=t.replace(TAIL_COURTESY,'');return plain(u)?u:t}
export const startsRequest=(text:string)=>STARTS.test(flat(String(text??'').trim()))
/** cortesia in coda a un pezzo («togli la caprese grazie», «mandami il menu per favore!»): si toglie, resta il pezzo (il lettore v2 non la tollera) */
export const TAIL_COURTESY=/[\s,]+(?:grazie(?:\s+mille|\s+tante)?|per\s+favore|per\s+piacere|ti\s+prego|gentilmente|mi\s+raccomando)[!.\s]*$/i
/** «svuota i contorni e il merluzzo è finito» (06/11): la «e» nuda davanti a una disponibilità taglia SOLO se ciò che sta a sinistra comincia già una
 * richiesta (un comando): allora la «e» unisce due richieste, non due parole di un piatto («pasta e fagioli è finita» resta intera). Si prende
 * l'ULTIMA «e» utile: «togli pasta e fagioli e la caprese è finita» → «togli pasta e fagioli» + «la caprese è finita». */
const AVAIL_TAIL=new RegExp('^(.*\\S)\\s+e\\s+((?:\\S+\\s+){1,4}?(?:é|sono)\\s+(?:finit|esaurit|terminat|tornat|disponibil)\\w*.*)$','u')
function splitAvail(p:string):string[]{const m=AVAIL_TAIL.exec(flat(p));if(!m)return[p];const left=p.slice(0,m[1]!.length),right=p.slice(p.length-m[2]!.length)
 return startsRequest(left)&&!AVAIL_TAIL.test(flat(left).replace(/\s+e\s+\S.*$/,' x'))?[left,right]:[p]}
/** Pezzi del messaggio nell'ordine, col testo ORIGINALE (nomi intatti). `[testo]` quando non c'è niente da tagliare. */
export function segment(text:string):string[]{
 const t=String(text??'').replace(/\s+$/,'').replace(/^\s+/,'');if(!plain(t))return[]
 const f=flat(t),cuts:[number,number][]=[]
 for(const m of f.matchAll(SPLIT)){const i=m.index!;if(i===0&&m[0].length===0)continue;cuts.push([i,i+m[0].length])}
 const parts:string[]=[];let last=0
 for(const [a,b] of cuts){if(a>last)parts.push(t.slice(last,a));last=b}
 if(last<t.length)parts.push(t.slice(last))
 const out=parts.map(p=>p.replace(LEAD,'').replace(/^[\s,;.]+|[\s,;]+$/g,'').trim()).map(p=>p.replace(TAIL_COURTESY,'')).flatMap(splitAvail).filter(p=>plain(p))
 return out.length?out:[t]}
