/** Bot titolare v3 — segmentatore deterministico (SPEC v3 §1.13). Taglia il messaggio nei pezzi che iniziano una richiesta nuova: dopo
 * un a capo, un «;», un punto seguito da spazio, oppure dopo un connettivo («e poi», «poi», «inoltre», «e», «ma», una virgola) SOLO se
 * quello che segue comincia con un verbo di comando o una richiesta di menu. Una «e» fra due nomi di cibo («fagiolini e patate») non taglia
 * mai: lì decide `dish-split` dentro il lettore v2. Un pezzo solo = il messaggio va al v2 così com'è. Modulo puro. */
import {plain} from '../lib/twilio-menu-ai.js'

/** Verbi/forme che aprono una richiesta nuova (forma piana: niente accenti, apostrofi → spazio). */
const VERB='(?:niente\\s+(?:piu\\s+)?(?!(?:cosi|volevo|che|di|da|per|altro|piu|male|paura)\\b)(?=[a-z])|basta\\s+(?:con\\s+)?(?:la\\s+|il\\s+|lo\\s+|le\\s+|i\\s+|gli\\s+|l\\s+)?(?!(?:cosi|che|con)\\b)(?=[a-z])|via\\s+(?:la|il|lo|le|i|gli|l)\\s+|stop\\s+(?:a|con|alla|al|alle|ai|agli)?\\s*(?=[a-z])|non\\s+(?:c\\s?[eé]|abbiamo|ho|facciamo)\\s+(?:piu\\s+)?(?=[a-z])|togli\\w*|toglie\\w*|lev(?:a|ami|ate|aci|iamo|are|armi|arlo|arla|arli|arle)\\b|elimin(?:a|ami|ate|iamo|are|armi|arlo|arla|arli|arle)\\b|cancell(?:a|ami|ate|iamo|are|armi|arlo|arla|arli|arle)\\b|svuot(?:a|ami|ate|iamo|are|armi|arlo|arla|arli|arle)\\b|rimuov(?:i|imi|ete|iamo|ere|ermi|erlo|erla|erli|erle)\\b|nascond(?:i|imi|ete|iamo|ere|ermi|erlo|erla|erli|erle)\\b|mett(?:i|ici|imi|ete|iamo|ere|ermi|erlo|erla|erli|erle|erci)\\b|inser(?:isci|iscimi|ite|iamo|ire|irmi|irlo|irla|irli|irle)\\b|aggiung(?:i|imi|ici|ete|iamo|ere|ermi|erlo|erla|erli|erle)\\b|sostitu(?:isci|ite|iamo|ire|irmi|irlo|irla|irli|irle)\\b|cambi(?:a|ami|ate|iamo|are|armi|arlo|arla|arli|arle)\\b|rimett(?:i|imi|ici|ete|iamo|ere|ermi|erlo|erla|erli|erle)\\b|riaggiung(?:i|ete)\\b|riattiv(?:a|ate)\\b|mand(?:a|ami|aci|ate|atemi|amelo|are|armi|arlo|arla|armelo|arcelo)\\b|invi(?:a|ami|ate|amelo|are|armi|arlo|arla|armelo)\\b|stamp(?:a|ami|ate|amelo|are|armi|arlo|arla|armelo)\\b|fammi\\s+vedere|fammi\\s+avere|segn(?:a|ami|ate|alo|ala|ali|are|armi|arlo|arla|arli|arle)\\b|spost(?:a|ami|ate|iamo|are|armi|arlo|arla|arli|arle)\\b|annull(?:a|ate|iamo)\\b|dimmi|dicci|c\\s?[eé](?=\\s|$)|ci\\s+sono|quanto\\s+(?:costa|costano|viene|vengono)|quali\\s+sono|cosa\\s+c\\s?[eé](?=\\s|$)|cos\\s?[eé](?=\\s|$)|aument(?:a|ami|ate|iamo|are|armi|arlo|arla)\\b|alz(?:a|ami|ate|iamo|are|armi|arlo|arla)\\b|abbass(?:a|ami|ate|iamo|are|armi|arlo|arla)\\b|diminu(?:isci|ite|iamo|ire|irmi|irlo|irla)\\b|rinomin(?:a|ami|ate|are|armi|arlo|arla)\\b|(?:nei|negli|nelle|nel|nella|in|dai|dagli|dalle|dal|dalla|tra\\s+i|fra\\s+i)\\s+(?:\\S+\\s+){1,4}?(?:inser\\w*|aggiung\\w*|mett\\w*|sostitu\\w*|togli\\w*|lev[ao]\\w*|elimin\\w*|cancell\\w*|svuot\\w*)\\b|il\\s+(?:completo|solo\\s+primo|solo\\s+secondo)\\b|(?:la|il|lo|le|i|gli|l)\\s+\\S+(?:\\s+\\S+){0,3}?\\s+a\\s+\\d|i\\s+(?:primi|secondi|contorni|dolci|antipasti)\\s+sono|le\\s+\\w+\\s+sono\\s+finit|il\\s+\\w+\\s+é\\s+finito|la\\s+\\w+\\s+é\\s+finita)'
/** «X è finito», «le carote sono finite», «il nodino è tornato»: una richiesta di disponibilità apre un pezzo nuovo */
const AVAIL='(?:\\S+\\s+){1,5}?(?:é|sono)\\s+(?:finit|esaurit|terminat|tornat|disponibil)\\w*'
/** dopo una virgola o una «e» la disponibilità deve cominciare con un articolo: «togli la caprese, la tagliata di manzo, rucola e grana è finita» non si taglia dentro il nome (revisione 06/11 B1/B2) */
const AVAIL_ART='(?:la|il|lo|le|i|gli|l|un|una)\\s+(?:\\S+\\s+){1,4}?(?:é|sono)\\s+(?:finit|esaurit|terminat|tornat|disponibil)\\w*'
/** «è finito il merluzzo», «sono finite le carote» come seconda richiesta (R1-M3) */
const AVAIL_PRE='(?:é|sono)\\s+(?:finit|esaurit|terminat)\\w*\\s+(?=[a-z])'
const START='(?:'+VERB+'|'+AVAIL+'|'+AVAIL_PRE+')'
const START_COMMA='(?:'+VERB+'|'+AVAIL_ART+'|'+AVAIL_PRE+')'
const CONN='(?:e\\s+poi|e\\s+dopo|e\\s+adesso|e\\s+ora|poi|inoltre|dopo|adesso|ora|intanto|quindi|allora|e\\s+anche|e\\s+pure|ed|e|ma|mentre|invece|anche)'
/** I tagli si calcolano su una copia «piana» del testo lunga quanto l'originale (`flat`), così gli indici valgono sul testo vero. */
/** a capo, «;», punto e virgola tagliano SOLO se il pezzo dopo comincia una richiesta (un elenco «un piatto per riga» resta intero) */
/** una «e» nuda NON taglia davanti a una disponibilità («pasta e fagioli è finita» è un piatto solo): lì servono virgola, «poi», a capo */
const CONN_STRONG='(?:e\\s+poi|e\\s+dopo|e\\s+adesso|e\\s+ora|e\\s+anche|ed\\s+anche|e\\s+pure|poi|inoltre|dopo|adesso|ora|intanto|quindi|allora|mentre|invece)'
/** 06/11 giro 3, vocali: la trascrizione spesso non ha virgole né «e» («togli la caprese metti la bruschetta a 7 mandami il menu»): nelle trascrizioni un
 * verbo di comando all'imperativo apre un pezzo anche senza connettivo, salvo dopo «non/senza/da/di…» («non togliere», «da mettere»). Mai per il testo scritto. */
const VOICE_LOC='(?:nei|negli|nelle|nel|nella)\\s+(?:(?!(?:e|ed|poi|o|ma|é|sono|finit\\w*|esaurit\\w*|terminat\\w*|tornat\\w*)\\s)\\S+\\s+){1,4}?(?:inser\\w*|aggiung\\w*|mett\\w*|sostitu\\w*|togli\\w*|lev[ao]\\w*|elimin\\w*|cancell\\w*|svuot\\w*)\\b'
const VOICE_VERB='(?:togli\\w*|lev(?:a|ami|ate|aci)\\b|elimin(?:a|ami|ate)\\b|cancell(?:a|ami|ate)\\b|svuot(?:a|ami|ate)\\b|rimuov(?:i|imi|ete)\\b|nascond(?:i|imi|ete)\\b|mett(?:i|ici|imi|ete)\\b|inser(?:isci|iscimi|ite)\\b|aggiung(?:i|imi|ici|ete)\\b|sostitu(?:isci|ite)\\b|cambi(?:a|ami|ate)\\b|rimett(?:i|imi|ici|ete)\\b|mand(?:a|ami|aci|ate|atemi|amelo)\\b|invi(?:a|ami|ate|amelo)\\b|stamp(?:a|ami|ate|amelo)\\b|segn(?:a|ami|ate|alo|ala|ali)\\b|spost(?:a|ami|ate)\\b|aument(?:a|ami|ate)\\b|alz(?:a|ami|ate)\\b|abbass(?:a|ami|ate)\\b|rinomin(?:a|ami|ate)\\b)'
const NOT_BEFORE_NEG='(?<!\\b(?:non|nun|senza|da|di|a|per|che|mi|ci|ti|si|ne|lo|la|li|le|gli|poi|e|ed|o|ma|anche|pure))'
const NOT_BEFORE_VOICE=NOT_BEFORE_NEG+'(?<!\\b(?:nei|negli|nelle|nel|nella)\\s+\\S+(?:\\s+(?:del|della|dei|degli|delle|di)\\s+\\S+(?:\\s+\\S+)?)?)' // solo le locuzioni di sottomenu: «in umido», «alla griglia», «al pesto» non bloccano (R1-M1) // il taglio parte dallo spazio: il lookbehind vede la parola prima // «nei dolci metti», «nei dolci del menu giorno metti»: il verbo chiude la locuzione, non apre un pezzo
const SPLIT=new RegExp('(?:\\s*[;\\n]+\\s*(?=(?:'+CONN+'\\s+)?'+START+')|\\s*\\.+(?!\\d)\\s*(?=(?:'+CONN+'\\s+)?'+START+')|\\s*,\\s*(?=(?:'+CONN+'\\s+)?'+START_COMMA+')|\\s+'+CONN+'\\s+(?='+VERB+')|\\s+'+CONN_STRONG+'\\s+(?='+AVAIL_ART+'))','giu')
const SPLIT_VOICE=new RegExp('(?:\\s*[;\\n]+\\s*(?=(?:'+CONN+'\\s+)?'+START+')|\\s*\\.+(?!\\d)\\s*(?=(?:'+CONN+'\\s+)?'+START+')|\\s*,\\s*(?=(?:'+CONN+'\\s+)?'+START_COMMA+')|\\s+'+CONN+'\\s+(?='+VERB+')|\\s+'+CONN_STRONG+'\\s+(?='+AVAIL_ART+')|'+NOT_BEFORE_NEG+'\\s+(?='+VOICE_LOC+')|'+NOT_BEFORE_VOICE+'\\s+(?='+VOICE_VERB+'))','giu')
/** in testa a un pezzo: il connettivo mangiato dal taglio e gli avverbi di tempo che il lettore v2 non scarta («adesso togli…») */
const LEAD=new RegExp('^(?:'+CONN+'\\s+)+','i')
/** Copia del testo con la stessa lunghezza: lettere senza accento e in minuscolo, apostrofi → spazio (così gli indici del taglio valgono sull'originale). */
/** «è»/«é» restano «é»: la «e» congiunzione non deve mai confondersi con «è» di «è finito» (le altre lettere perdono l'accento). */
// 06/11 (rev. 9 B1): un'emoji vale DUE unità UTF-16: la copia piana deve restare lunga quanto l'originale, altrimenti i tagli slittano («a 15» → «a 1»)
const flat=(t:string)=>decimals(Array.from(t,ch=>{const l=ch.toLowerCase();let r:string;if(l==='è'||l==='é')r='é';else{const p=l.normalize('NFD').replace(/[\u0300-\u036f]/g,'');r=/^[a-z0-9]$/.test(p)?p:/\s/.test(ch)?ch:/[,;.\n]/.test(ch)?ch:/[!?…]/.test(ch)?'.':' '}return ch.length>1?r+' '.repeat(ch.length-1):r}).join(''))
/** «1,20» non è una virgola che separa richieste: nella copia piana diventa «1.20» (stessa lunghezza; il punto taglia solo se seguito da spazio) */
const decimals=(f:string)=>f.replace(/(\d),(?=\d)/g,'$1.')

/** Il pezzo comincia una richiesta (verbo di comando, PDF, domanda, disponibilità)? «cena» no, «mandami il menu cena» sì: serve a non prendere un comando
 * per la risposta a «quale Menu?» del turno prima. */
const STARTS=new RegExp('^(?:'+CONN+'\\s+)?'+START,'iu')
const BARE_LOC=/^(?:(?:e|ed|poi|allora|invece|inoltre|anche)\s+)?(?:nel|nella|nello|nei|negli|nelle|al|alla|a|del|della|dello|dei|degli|delle|sul|sulla|per\s+il|per\s+la|in)\s+menu\s+(?:del\s+|di\s+|della\s+)?[a-z]+(?:\s+[a-z]+)?$/
/** un pezzo che è una domanda (rev. 9 M4): il «?» gli appartiene */
const QSTART=new RegExp('^(?:(?:'+CONN+')\\s+)*(?:c\\s?[eé]|ci\\s+sono|quant[oaie]|qual[ei]|cosa|che\\s+cosa|dimmi|dicci|hai|avete|abbiamo|mi\\s+dici|sai)(?![a-z])','i') // niente \\b dopo «é»
/** Testo come lo legge il v3 (06/11, fuzz): spazi doppi/tab → uno; «X e finito/esaurito/terminato» senza accento → «è»; cortesia in coda via (se resta qualcosa) */
/** «puoi cambiare…», «mi potresti mandare…», «riesci a togliere…»: la cortesia di richiesta davanti al verbo si toglie (e con lei il «?» finale) */
const ASK_COURTESY=/(^|[\s,;.]|\be\s)(?:per\s+favore\s+|per\s+piacere\s+)?(?:mi\s+|ci\s+)?(?:puoi|potresti|potete|potreste|riesci\s+a|riuscite\s+a|riusciresti\s+a|dovresti|dovreste|mi\s+faresti|me\s+lo\s+faresti|potrei\s+chiederti\s+di|ti\s+chiedo\s+di|vorrei\s+che\s+(?:tu\s+)?)(?:\s+anche|\s+pure|\s+gentilmente|\s+per\s+favore|\s+per\s+piacere)?\s+(?=(?:togli|toglier|mett|inser|aggiung|mand|invi|stamp|cambi|nascond|elimin|cancell|svuot|sostitu|lev|rimuov|segn|spost|abbass|alz|aument|diminu|rinomin|rimett|riaggiung|riattiv|fammi|mostr))/gi
export function tidy(text:string,o:{voice?:boolean}={}):string{let t=String(text??'').replace(/[ \t\u00a0]+/g,' ').replace(/ *\n */g,'\n').trim().replace(/\b[eé] (?=(?:finit|esaurit|terminat|tornat|disponibil)\w*\b)/gi,'è ')
 const asked=ASK_COURTESY.test(t);ASK_COURTESY.lastIndex=0;if(asked){t=t.replace(ASK_COURTESY,'$1');if((t.match(/\?/g)??[]).length<=1)t=t.replace(/\s*\?+\s*$/,'');t=t.trim()} // rev. 9 M4: con più «?» l'ultimo resta alla domanda
 t=t.replace(INFINITIVES,(m)=>IMPERATIVE[m.toLowerCase()]??m)
 t=t.replace(/\bme\s+lo\s+mandi\b/gi,'mandamelo').replace(/\bme\s+la\s+mandi\b/gi,'mandamela').replace(/\b(?:mi|ci)\s+mandi\b/gi,'mandami').replace(/\b(?:mi|ci)\s+(togli|metti|levi|cambi|segni|svuoti|elimini|cancelli|rinomini|sposti|nascondi|inserisci|aggiungi)\b/gi,(_m,v:string)=>({levi:'leva',cambi:'cambia',segni:'segna',svuoti:'svuota',elimini:'elimina',cancelli:'cancella',rinomini:'rinomina',sposti:'sposta'} as Record<string,string>)[v.toLowerCase()]??v) // «e mi mandi il menu», «mi togli la caprese» (R1-A1)
 t=t.replace(/\b(\d{1,3})\s*(?:euro|€)\s+e\s+(\d{2})\b/gi,'$1,$2 euro')
 if(o.voice){t=t.replace(/\b(?:suot|svot|sfuot|zuot)(a|ami|are|ate|iamo|alo|ala|ali|ale)\b/gi,'svuot$1').replace(/\ba\s+nulla\b/gi,'annulla').replace(/\b(\d{1,3})\s+e\s+(\d{2})\b(?!\s*(?:primi|secondi|contorni|dolci|antipasti|piatti|pizze|menu))/g,'$1,$2').replace(/\bannullare\b/gi,'annulla')} // 03/11 dal vivo: «A nulla», «16 e 90»
 const u=t.replace(TAIL_COURTESY,'');return plain(u)?u:t}
/** infiniti di cortesia → imperativo per le regole (06/11, vocale di Ale «puoi cambiare…, nascondermi…»): il lettore v2 conosce solo l'imperativo */
const IMPERATIVE:Record<string,string>={mettere:'metti',mettermi:'mettimi',metterci:'mettici',togliere:'togli',togliermi:'toglimi',toglierci:'toglici',mandare:'manda',mandarmi:'mandami',mandarci:'mandaci',mandarmelo:'mandamelo',inviare:'invia',inviarmi:'inviami',inviarmelo:'inviamelo',stampare:'stampa',stamparmi:'stampami',cambiare:'cambia',cambiarmi:'cambiami',nascondere:'nascondi',nascondermi:'nascondimi',eliminare:'elimina',eliminarmi:'eliminami',cancellare:'cancella',cancellarmi:'cancellami',svuotare:'svuota',svuotarmi:'svuotami',inserire:'inserisci',inserirmi:'inseriscimi',aggiungere:'aggiungi',aggiungermi:'aggiungimi',sostituire:'sostituisci',sostituirmi:'sostituiscimi',levare:'leva',levarmi:'levami',rimuovere:'rimuovi',rimuovermi:'rimuovimi',segnare:'segna',segnarmi:'segnami',spostare:'sposta',spostarmi:'spostami',abbassare:'abbassa',alzare:'alza',aumentare:'aumenta',diminuire:'diminuisci',rinominare:'rinomina',rimettere:'rimetti',rimettermi:'rimettimi',riaggiungere:'riaggiungi'}
const INFINITIVES=new RegExp('\\b(?:'+Object.keys(IMPERATIVE).join('|')+')\\b','gi')
export const startsRequest=(text:string)=>STARTS.test(flat(String(text??'').trim()))
/** cortesia in coda a un pezzo («togli la caprese grazie», «mandami il menu per favore!»): si toglie, resta il pezzo (il lettore v2 non la tollera) */
export const TAIL_COURTESY=/[\s,]+(?:grazie(?:\s+mille|\s+tante)?|per\s+favore|per\s+piacere|ti\s+prego|gentilmente|mi\s+raccomando)[!.\s]*$/i
/** «svuota i contorni e il merluzzo è finito» (06/11): la «e» nuda davanti a una disponibilità taglia SOLO se ciò che sta a sinistra comincia già una
 * richiesta (un comando): allora la «e» unisce due richieste, non due parole di un piatto («pasta e fagioli è finita» resta intera). Si prende
 * l'ULTIMA «e» utile: «togli pasta e fagioli e la caprese è finita» → «togli pasta e fagioli» + «la caprese è finita». */
const AVAIL_TAIL=new RegExp('^(.*\\S)\\s+e\\s+((?:la|il|lo|le|i|gli|l|un|una)\\s+(?:\\S+\\s+){1,4}?(?:é|sono)\\s+(?:finit|esaurit|terminat|tornat|disponibil)\\w*.*)$','u') // «togli la bruschetta e la tagliata rucola e grana è finita»: l'ultima «e» seguita da ARTICOLO (B1)
function splitAvail(p:string):string[]{const m=AVAIL_TAIL.exec(flat(p));if(!m)return[p];const left=p.slice(0,m[1]!.length),right=p.slice(p.length-m[2]!.length)
 return startsRequest(left)&&!AVAIL_TAIL.test(flat(left).replace(/\s+e\s+\S.*$/,' x'))?[left,right]:[p]}
/** 08/11 (Manuel, Panuzza's: «rinomina il sottomenu nuggets in Nuggets di pollo, poi porchetta a 9»): dopo un punto o «, poi» un «nome a N» senza articolo apre
 * una richiesta nuova se ciò che sta a sinistra è già una richiesta che NON aggiunge piatti (rinomina, togli, finito…): «nei primi metti carbonara a 10, poi
 * amatriciana a 9» resta un elenco. */
const POI_PRICE=/^(.*\S)(?:\s*\.\s+|\s*,\s*(?:e\s+)?poi\s+|\s+e\s+poi\s+)((?:\S+\s+){0,5}?a\s+\d[\d.,]*(?:\s*(?:euro|eur|€))?)$/u
function splitPoiPrice(p:string):string[]{const m=POI_PRICE.exec(flat(p));if(!m)return[p];const left=p.slice(0,m[1]!.length),right=p.slice(p.length-m[2]!.length),fl=flat(left)
 if(!(startsRequest(left)||/^(?:finit|esaurit|terminat)\w*\s/.test(fl.trim()))||/\b(?:mett\w*|inser\w*|aggiung\w*|sostitu\w*|sono)\b/.test(fl))return[p]
 return[...splitPoiPrice(left),right]}
/** Pezzi del messaggio nell'ordine, col testo ORIGINALE (nomi intatti). `[testo]` quando non c'è niente da tagliare. */
/** Vocali (06/11 giro 4): «togli la caprese la margherita a 8», «la siciliana è finita il merluzzo in umido è finito»: una coda «articolo + piatto + a N» o
 * «articolo + piatto + è finito» apre un pezzo se ciò che resta a sinistra è già una richiesta completa (comincia una richiesta, ha almeno due parole e
 * NON finisce con un verbo: «nei primi metti la carbonara a 10» resta intero). Si prende l'ultimo articolo utile (coda più corta), ripetutamente. */
const TAIL_PRICE=new RegExp('^(.*\\S)\\s+((?:la|il|lo|le|i|gli|l|un|una)\\s+\\S+(?:\\s+\\S+){0,4}?\\s+a\\s+\\d[^\\s]*(?:\\s+(?:euro|eur|€))?)$','u')
const TAIL_AVAIL=new RegExp('^(.*\\S)\\s+((?:la|il|lo|le|i|gli|l)\\s+(?:\\S+\\s+){1,3}?(?:é|sono)\\s+(?:finit|esaurit|terminat|tornat|disponibil)\\w*)$','u')
const ENDS_VERB=new RegExp('(?:^|\\s)'+VOICE_VERB+'$','u')
function splitTails(p:string):string[]{const f=flat(p);for(const rx of [TAIL_PRICE,TAIL_AVAIL]){const m=rx.exec(f);if(!m)continue;const left=p.slice(0,m[1]!.length),right=p.slice(p.length-m[2]!.length),fl=flat(left)
  if(startsRequest(left)&&fl.trim().split(/\s+/).length>=2&&!ENDS_VERB.test(fl)&&!/\s(?:a|e|ed|o|di|del|della|dei|degli|delle|con|senza|non)$/.test(fl))return[...splitTails(left),right]}
 return[p]}
export function segment(text:string,o:{voice?:boolean}={}):string[]{
 const t=String(text??'').replace(/\s+$/,'').replace(/^\s+/,'');if(!plain(t))return[]
 const f=flat(t),cuts:[number,number][]=[]
 {const m=LEAD_COURTESY.exec(f);if(m&&m[1]!.length<f.length){const k=m[1]!.length-1;cuts.push([k,k+1])}} // «grazie togli la caprese», «ok perfetto grazie togli…» (B3)
 for(const m of f.matchAll(o.voice?SPLIT_VOICE:SPLIT)){const i=m.index!;if(i===0&&m[0].length===0)continue;cuts.push([i,i+m[0].length])}
 cuts.sort((x,y)=>x[0]-y[0])
 const parts:string[]=[];let last=0
 for(const [a,b] of cuts){if(a>last)parts.push(t.slice(last,a)+(/\?/.test(t.slice(a,b))&&QSTART.test(f.slice(last,a).replace(/^[\s,;.!?…]+/,''))?'?':''));last=b} // il «?» che fa da separatore resta sulla DOMANDA («c'è la caprese?»), non su un comando (rev. 9 M4)
 if(last<t.length)parts.push(t.slice(last))
 const out0=parts.map(p=>p.replace(LEAD,'').replace(/^[\s,;.!?…]+|[\s,;]+$/g,'').trim()).map(p=>p.replace(TAIL_COURTESY,'')).flatMap(splitAvail).flatMap(splitPoiPrice).flatMap(p=>o.voice?splitTails(p):[p]).filter(p=>plain(p))
 // «metti la caprese e la bruschetta a 8»: un «metti + nome» senza sottomenu né prezzo seguito da «la Y a N» è un elenco con un prezzo, non due richieste (A2)
 const out:string[]=[];let blockList=false,loc='';for(const p0 of out0){
  // rev. 6: «nel menu cena» da solo (nessun verbo, nessun prezzo) non è una richiesta (il v2 lo leggerebbe come PDF): è il luogo del pezzo dopo
  if(BARE_LOC.test(flat(p0))&&!/\sa\s+\d/.test(flat(p0))){loc=loc?loc+' '+p0:p0;continue}
  const p=loc?loc+' '+p0:p0;loc=''
  const prev=out[out.length-1]
  if(prev&&/^(?:la|il|lo|le|i|gli|l|un|una)\s+\S+(?:\s+\S+){0,4}?\s+a\s+\d/.test(flat(p))&&(/\b(?:mett\w*|inser\w*|aggiung\w*|sono)\s*:?$/.test(flat(prev))||(blockList&&/\sa\s+\d[\d.,]*\s*(?:euro|eur|€)?$/.test(flat(prev))))&&t.includes(prev+'\n')){out[out.length-1]=prev+'\n'+p;blockList=true;continue}
  blockList=false // elenco un piatto per riga: «metti⏎la carbonara a 10⏎l'amatriciana a 9» resta intero
 if(prev&&/^(?:metti|mettimi|mettici|inserisci|inseriscimi|aggiungi|aggiungimi)\s/.test(flat(prev))&&!/\b(?:nei|negli|nelle|nel|nella|in)\b/.test(flat(prev))&&!/\sa\s+\d/.test(flat(prev))&&/^(?:la|il|lo|le|i|gli|l)\s+\S+(?:\s+\S+){0,4}?\s+a\s+\d/.test(flat(p))){out[out.length-1]=prev+' e '+p;continue}out.push(p)}
 if(loc)out.push(loc)
 return out.length?out:[t]}
/** cortesia iniziale (una o più parole) seguita da una richiesta: si taglia anche senza virgola */
const LEAD_COURTESY=new RegExp('^((?:(?:ciao|salve|buongiorno|buon\\s+giorno|buonasera|buona\\s+sera|buon\\s+pomeriggio|grazie|ok|okay|perfetto|va\\s+bene|bene|senti|scusa|scusami|allora|ecco|dai|per\\s+favore|mille|tante|ancora|tutto\\s+ok|benissimo)[.]*\\s+)+)(?='+START+')','u')
