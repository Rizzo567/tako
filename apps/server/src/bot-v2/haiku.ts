/** Bot titolare v2 · lettore Haiku 5.5 (SPEC §1.2–1.3). Haiku LEGGE e basta: produce una scheda `Intent` con lo schema JSON rigido
 * (`output_config.format`), effort low, cache sul system (regole fisse + menu del locale). Niente SDK: `fetch` su /v1/messages (bundle edge
 * Deno: niente node:*, niente Buffer). Vietati su Haiku 5.5: temperature, top_p, prefill, tool_choice.
 * Errore, timeout (8 s), rifiuto, JSON non valido o scheda incoerente → `{kind:'other',confidence:0}`: il motore risponde «Non ho capito» e
 * non tocca niente. Un solo nuovo tentativo su 429/5xx.
 * Gli elenchi letti da Haiku portano sempre `guessed:true`: i confini li ha decisi un modello, il motore li fa confermare prima di scrivere. */
import {plain,type GroqOptions} from '../lib/twilio-menu-ai.js'
import {menusIn,type RuleMenu} from '../lib/owner-brain-svuota.js'
import {readRules,type IntentBody} from './reader.js'
import type {Intent,ListPart,MenuPick,Reader,Snapshot,State} from './types.js'

export const HAIKU_MODEL='claude-haiku-5-5'
export const ANTHROPIC_URL='https://api.anthropic.com/v1/messages'
export const ANTHROPIC_VERSION='2023-06-01'
export const HAIKU_TIMEOUT_MS=6_000
/** la scheda è piccola: 400 token bastano (v211 dal vivo: 12 s di attesa con 2000 e il ragionamento acceso) */
export const HAIKU_MAX_TOKENS=400
/** Turni della cronologia passati a Haiku (ultimi 10 minuti). */
export const HISTORY_TURNS=6

const nullable=(type:string)=>({type:[type,'null']})
const strs={type:'array',items:{type:'string'}}
export const INTENT_KINDS=['clear','list','swap','remove','restore','delete_menu','pdf','undo','yes','no','number','join','split','all','correction','price','availability','move_recent','ask_info','formula_price','as_written','other'] as const
/** Schema della scheda: un oggetto piatto (tutti i campi sempre presenti) che rispecchia `Intent`; i campi che il `kind` non usa restano
 * vuoti/null. Piatto = più robusto di un anyOf per un modello piccolo; la coerenza col `kind` la controlla `parseHaikuIntent`. */
export const INTENT_SCHEMA={type:'object',additionalProperties:false,
 required:['kind','menu','menus','sections','all_sections','keep','section','what','formula','lists','replace','out','in','names','n','phrase','how','name','price','available','confidence'],
 properties:{
  kind:{type:'string',enum:[...INTENT_KINDS]},
  menu:nullable('string'),
  menus:strs,
  sections:strs,
  all_sections:{type:'boolean'},
  keep:strs,
  section:nullable('string'),
  what:{type:'string',enum:['presence','formulas','section','recent','none']},
  formula:nullable('string'),
  lists:{type:'array',items:{type:'object',additionalProperties:false,required:['section','names'],properties:{section:{type:'string'},names:strs}}},
  replace:{type:'boolean'},
  out:strs,
  in:strs,
  names:strs,
  n:nullable('integer'),
  phrase:nullable('string'),
  how:{type:'string',enum:['join','split','none']},
  name:nullable('string'),
  price:nullable('number'),
  available:nullable('boolean'),
  confidence:{type:'number'}}} as const

export const SYSTEM_RULES=`Leggi UN messaggio WhatsApp del titolare di un ristorante italiano che aggiorna il suo menu, e restituisci SOLO la scheda JSON dello schema.
Non scrivi risposte, non modifichi il menu: dici soltanto che cosa chiede il messaggio. Se non è chiaro, kind="other" e confidence bassa.

kind:
- "clear": svuotare (togliere tutti i piatti). Menu intero → all_sections=true; uno o più sottomenu ("elimina i primi") → sections=[nomi].
  "tutto tranne X, Y" → keep=[X, Y] (piatti da tenere).
- "list": elenco di piatti da mettere in uno o più sottomenu. lists=[{section,names}]; section = nome del sottomenu detto, "" se non detto.
  replace=true se l'elenco SOSTITUISCE il sottomenu ("i primi sono…", "stasera a cena primi: …", "oggi a pranzo …"); replace=false se
  AGGIUNGE ("nei primi inserisci/aggiungi/metti …").
- "swap": sostituzione "togli X metti Y", "al posto di X Y", "cambia X con Y". out=[piatti da togliere], in=[piatti da mettere].
- "remove": togliere piatti nominati ("togli la lasagna"). names=[piatti].
- "restore": rimettere piatti tolti da poco ("rimetti la carbonara", "metti di nuovo X"). names=[piatti]; senza nome → "other".
- "delete_menu": eliminare il Menu INTERO ("elimina il menu pranzo"). menu. NON è "svuota" (svuotare = "clear").
- "pdf": il titolare chiede il menu (mandami/stampa/fammi vedere il menu, pdf, la carta). menu = il Menu chiesto, "tutti", o null se non detto;
  più Menu detti ("menu giorno e menu cena") → menus=[nomi] e menu=null.
- "undo": annulla l'ultima modifica ("annulla", "torna come prima"). Un "no" da solo NON è undo.
- "yes": SOLO una conferma pura di quello che il bot ha appena proposto («sì», «ok», «va bene», «esatto»). «sì però…», «sì ma togli…»,
  «ok ma metti anche…» NON sono "yes": sono la richiesta che contengono (list/remove/…) oppure "other".
- "no": rifiuto di quello che il bot ha appena proposto.
- "number": risposta con un numero (n) a una domanda con opzioni o «1 piatto o 2?».
- "join" / "split": risposta a «è un piatto solo o sono due?» (insieme/uniti → join; separati/divisi → split).
- "all": "tutti/entrambi" come risposta a una domanda con opzioni.
- "as_written": con una proposta che ha corretto dei nomi, «così com'è», «lascia così», «scrivilo come l'ho scritto» (i nomi come scritti).
- "correction": "X e Y sono due piatti" (how="split") / "pasta e fagioli è un piatto solo" (how="join"); phrase = le parole del piatto;
  n = quanti piatti se detto ("sono tre piatti" → 3), altrimenti null.
- "price": prezzo di un piatto alla carta. name, price (euro, numero). Se il bot ha appena chiesto il prezzo di un piatto, name = quel piatto.
- "availability": "X è finito / non c'è più" (available=false), "X è tornato" (available=true). name; menu se detto. «nascondi X», «nascondimi X», «togli X» (un piatto) NON è availability: è "remove" (il piatto esce dal menu; «rimetti X» lo rimette). «nascondi il menu X» = "menu_visible".
- "move_recent": ripensamento sui piatti APPENA scritti: «no erano i primi», «erano secondi» → section; «era il menu pranzo» → menu.
- "ask_info": domanda di lettura, nessuna modifica. what="presence" («c'è la carbonara?», name = il piatto), what="formulas»
  («quanto costa il menu pranzo?», «quanto viene il completo»), what="section" («cosa c'è nei primi?», section = il sottomenu), what="recent" («quali piatti ho messo oggi?», «cosa c'è oggi nel menu
  pranzo?»); menu se detto. «rinomina il menu…», «cambia il nome al sottomenu…», «come ieri» → "other".
- "formula_price": prezzo di un'opzione del Menu a prezzo fisso («metti il menu pranzo a 15 euro», «il completo a 13», «solo primo a 10»):
  menu, formula (il nome dell'opzione detta, o null), price. Se il titolare vuole cambiare il prezzo ma NON dice la cifra («voglio cambiare i prezzi
  del menu pranzo», «cambia il completo»): price = null (il bot chiederà l'opzione e la cifra).
- "other": tutto il resto (saluti, domande, lamentele, richieste che non sono nell'elenco sopra, aumenti di prezzo in blocco, ecc.).

Regole:
- I nomi dei piatti si copiano ESATTAMENTE come li ha scritti il titolare (stesse parole, niente correzioni, niente aggiunte). Le virgole
  separano i piatti; se non sei sicuro dove finisce un piatto, lascia il pezzo intero.
- menu: il nome esatto di uno dei Menu del locale qui sotto, oppure la parola del pasto detta ("pranzo", "cena", "sera", "giorno"), oppure null
  se il messaggio non lo dice. Mai indovinare il Menu.
- Usa la conversazione recente e lo stato in sospeso solo per capire a che cosa risponde il messaggio.
- confidence da 0 a 1: quanto sei sicuro della scheda. Sotto 0.8 se hai dovuto indovinare qualcosa.
- I campi che il kind non usa: liste vuote, null, false, how="none", what="none".
- confidence è SEMPRE presente.`

/** Menu del locale in forma compatta (secondo blocco del system, in cache). */
export function menuCompact(snap:Snapshot,maxPerSection=40):string{
 const lines=['Menu del locale:']
 for(const m of snap.menus){const secs=snap.sections.filter(s=>s.menu===m.name)
  lines.push('- «'+m.name+'» ('+(m.pricing==='fisso'?'prezzo fisso':'alla carta')+')')
  for(const s of secs){const its=snap.items.filter(r=>r.sectionId===s.id&&!r.hidden).map(r=>r.name+(r.available===false?' (finito)':''))
   lines.push('  · '+s.name+': '+(its.length?its.slice(0,maxPerSection).join('; ')+(its.length>maxPerSection?'; …':''):'(vuoto)'))}}
 return lines.join('\n')}

const secName=(snap:Snapshot,id:string)=>snap.sections.find(s=>s.id===id)?.name??id
const menuName=(snap:Snapshot,id:string)=>snap.menus.find(m=>m.id===id)?.name??id
/** Lo stato in sospeso detto in una riga per Haiku. */
export function describeState(state:State,snap:Snapshot):string{
 switch(state.kind){
  case 'idle':return 'nessuno'
  case 'propose':return 'il bot ha proposto ('+menuName(snap,state.menuId)+') e aspetta «sì»: '+state.lists.map(l=>secName(snap,l.secId)+': '+l.names.join(', ')).join(' | ')
   +(state.doubts.length?' — dubbio aperto: «'+state.doubts[0]!.one+'» è un piatto solo (1) o '+state.doubts[0]!.parts.length+' piatti ('+state.doubts[0]!.parts.join(', ')+')?':'')
  case 'ask_menu':return 'il bot ha chiesto in quale Menu: '+state.options.map((id,i)=>(i+1)+'. '+menuName(snap,id)).join(' ')
  case 'ask_dish':return 'il bot ha chiesto quale piatto («'+state.word+'»): '+state.options.map((id,i)=>(i+1)+'. '+(snap.items.find(r=>r.id===id)?.name??id)).join(' ')
  case 'ask_pdf':return 'il bot ha chiesto quale Menu mandare in PDF: '+state.options.map((id,i)=>(i+1)+'. '+menuName(snap,id)).join(' ')
  case 'ask_section':return 'il bot ha chiesto in quale sottomenu del '+menuName(snap,state.menuId)+' mettere '+state.names.join(', ')+': '+state.options.map((id,i)=>(i+1)+'. '+secName(snap,id)).join(' ')
  case 'ask_price':return 'il bot ha chiesto a che prezzo mettere «'+state.name+'» nei '+secName(snap,state.secId)+' del '+menuName(snap,state.menuId)
  case 'ask_formula_price':return 'il bot ha chiesto a che prezzo mettere '+(state.formula==='*'?'tutte le opzioni':'l’opzione «'+state.formula+'»')+' del '+menuName(snap,state.menuId)+' (rispondi con la cifra)'
  case 'names_ctx':return 'il bot ha appena svuotato '+secName(snap,state.secId)+' del '+menuName(snap,state.menuId)+': il prossimo elenco senza sottomenu va lì'
  default:return 'nessuno'}}

export type HaikuBodyOptions={effort?:'low'|'medium',maxTokens?:number,/** default 'disabled' (ammesso su Haiku 5.5 a effort ≤ high: taglia la latenza) */thinking?:'disabled'|'adaptive'}
/** Corpo della richiesta a /v1/messages (puro, per i test). */
export function haikuRequestBody(text:string,snap:Snapshot,state:State,o:HaikuBodyOptions={}){
 const recent=[...snap.history].filter(h=>snap.now-h.at<=10*60*1000).sort((a,b)=>a.at-b.at).slice(-HISTORY_TURNS)
 const conv=recent.map(h=>(h.role==='owner'?'Titolare: ':'Bot: ')+h.text.replace(/\s+/g,' ').slice(0,400)).join('\n')
 const user='Stato in sospeso: '+describeState(state,snap)+'\n\nConversazione recente (dalla più vecchia):\n'+(conv||'(nessuna)')+'\n\nMessaggio del titolare da leggere:\n«'+text+'»'
 return{model:HAIKU_MODEL,max_tokens:o.maxTokens??HAIKU_MAX_TOKENS,
  output_config:{effort:o.effort??'low',format:{type:'json_schema',schema:INTENT_SCHEMA}},
  ...((o.thinking??'disabled')==='disabled'?{thinking:{type:'disabled'}}:{}),
  system:[{type:'text',text:SYSTEM_RULES,cache_control:{type:'ephemeral'}},{type:'text',text:menuCompact(snap),cache_control:{type:'ephemeral'}}],
  messages:[{role:'user',content:user}]}}

const ALIASES=new Set(['pranzo','cena','sera','stasera','giorno','mezzogiorno'])
/** Menu della scheda → `MenuPick`: nome esatto → id; nome riconosciuto da menusIn → id; parola del pasto → alias; null/"" → null;
 * un nome che non è un Menu del locale → undefined = scheda NON valida (SPEC §7.25: «Non trovo questo Menu», mai un Menu indovinato). */
function menuPick(v:unknown,menus:RuleMenu[],allowAll:boolean):MenuPick|'all'|undefined{
 if(v===null||v===undefined||v==='')return null
 if(typeof v!=='string')return undefined
 const p=plain(v);if(allowAll&&/^(?:tutti|tutti i menu|all|entrambi)$/.test(p))return 'all'
 const exact=menus.filter(m=>plain(m.name)===p||plain(m.name).replace(/^menu /,'')===p.replace(/^menu /,''));if(exact.length===1)return{id:exact[0]!.id}
 const ms=menusIn(v,menus);if(ms.length===1)return{id:ms[0]!.id}
 const a=p.replace(/^menu (?:del |di )?/,'');if(ALIASES.has(a))return{alias:a==='stasera'?'sera':a==='mezzogiorno'?'pranzo':a}
 return undefined}
const strList=(v:unknown):string[]|null=>Array.isArray(v)&&v.every(x=>typeof x==='string')?v.map(x=>x.trim()).filter(Boolean):null

/** Scheda di Haiku (già JSON) → Intent valido, oppure null se incoerente. Esportata per i test. */
export function parseHaikuIntent(raw:unknown,text:string,snap:Snapshot):Intent|null{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return null
 const r=raw as Record<string,unknown>,kind=r.kind
 const c=Number(r.confidence);if(!Number.isFinite(c)||c<0||c>1)return null
 const done=(x:IntentBody):Intent=>({...x,confidence:c,source:'haiku'}) as Intent
 const menu=()=>menuPick(r.menu,snap.menus,false)
 switch(kind){
  case 'clear':{const m=menu();if(m===undefined||m==='all')return null
   const keep=strList(r.keep)??[],k=keep.length?{keep}:{}
   if(r.all_sections===true)return done({kind:'clear',menu:m,sections:'all',...k})
   const s=strList(r.sections);return s&&s.length?done({kind:'clear',menu:m,sections:s,...k}):null}
  case 'list':{const m=menu();if(m===undefined||m==='all'||!Array.isArray(r.lists))return null
   const lists:ListPart[]=[]
   for(const l of r.lists as unknown[]){if(!l||typeof l!=='object')return null;const sec=(l as any).section,names=strList((l as any).names);if(typeof sec!=='string'||!names)return null;if(names.length)lists.push({section:sec.trim(),names})}
   return lists.length?done({kind:'list',menu:m,lists,replace:r.replace===true,guessed:true}):null}
  case 'swap':{const m=menu(),o=strList(r.out),i=strList(r.in);if(m===undefined||m==='all'||!o?.length||!i?.length)return null;return done({kind:'swap',menu:m,out:o,in:i})}
  case 'restore':{const m=menu(),n=strList(r.names);if(m===undefined||m==='all'||!n?.length)return null;return done({kind:'restore',menu:m,names:n})}
  case 'remove':{const m=menu(),n=strList(r.names);if(m===undefined||m==='all'||!n?.length)return null;return done({kind:'remove',menu:m,names:n})}
  case 'delete_menu':{const m=menu();if(m===undefined||m==='all')return null;return done({kind:'delete_menu',menu:m})}
  case 'pdf':{const many=strList(r.menus)??[]
   if(many.length>1){const ids:string[]=[];for(const x of many){const m=menuPick(x,snap.menus,false);if(!m||m==='all'||!('id' in m))return null;if(!ids.includes(m.id))ids.push(m.id)}
    return done({kind:'pdf',menu:ids.length===snap.menus.length?'all':ids.length===1?{id:ids[0]!}:{ids}})}
   const m=menuPick(r.menu??many[0]??null,snap.menus,true);if(m===undefined)return null;return done({kind:'pdf',menu:m})}
  case 'undo':case 'yes':case 'no':case 'join':case 'split':case 'all':case 'as_written':return done({kind})
  case 'number':{const n=r.n;return typeof n==='number'&&Number.isInteger(n)&&n>=1&&n<=20?done({kind:'number',n}):null}
  case 'correction':{const ph=typeof r.phrase==='string'?r.phrase.trim():'';const n=typeof r.n==='number'&&Number.isInteger(r.n)&&r.n>=2&&r.n<=9?r.n:null;return ph&&(r.how==='join'||r.how==='split')?done({kind:'correction',phrase:ph,how:r.how,...(n?{n}:{})}):null}
  case 'price':{const m=menu(),name=typeof r.name==='string'?r.name.trim():'',price=r.price;if(m===undefined||m==='all'||!name||typeof price!=='number'||!(price>0)||price>10000)return null;return done({kind:'price',name,price,menu:m})}
  case 'availability':{const name=typeof r.name==='string'?r.name.trim():'',m=menu();if(m===undefined||m==='all')return null;if(!name||typeof r.available!=='boolean')return null
   // 06/11 (decisione Manuel, chat di Ale): «nascondi X» = togliere dal menu, non «finito» (se il testo non dice anche finito/esaurito/terminato/non c'è più)
   if(r.available===false&&/\bnascond\w*/i.test(text)&&!/\b(?:finit|esaurit|terminat)\w*|non\s+c\s?[’']?\s?[eè]\s+pi[uù]/i.test(text))return done({kind:'remove',names:[name],...(m?{menu:m}:{menu:null})} as any)
   return done({kind:'availability',name,available:r.available,...(m?{menu:m}:{})})}
  case 'move_recent':{const sec=typeof r.section==='string'&&r.section.trim()?r.section.trim():undefined,m=menu();if(m===undefined||m==='all')return null;if(!sec&&!m)return null;return done({kind:'move_recent',...(sec?{section:sec}:{}),...(m?{menu:m}:{})})}
  case 'ask_info':{const m=menu();if(m===undefined||m==='all')return null
   if(r.what==='presence'){const name=typeof r.name==='string'?r.name.trim():'';return name?done({kind:'ask_info',what:'presence',name,menu:m}):null}
   if(r.what==='formulas')return done({kind:'ask_info',what:'formulas',menu:m})
   if(r.what==='recent')return done({kind:'ask_info',what:'recent',menu:m})
   if(r.what==='section'){const sec=typeof r.section==='string'?r.section.trim():'';return sec?done({kind:'ask_info',what:'section',section:sec,menu:m}):null}
   return null}
  case 'formula_price':{const m=menu(),price=r.price==null?0:r.price;if(m===undefined||m==='all'||typeof price!=='number'||price<0||price>1000)return null;const f=typeof r.formula==='string'&&r.formula.trim()?r.formula.trim():null;return done({kind:'formula_price',menu:m,formula:f,price})}
  case 'other':return done({kind:'other',text})
  default:return null}}

const fail=(text:string):Intent=>({kind:'other',text,confidence:0,source:'haiku'})
const RETRY=(s:number)=>s===429||s>=500
export type HaikuReaderOptions={key:string,meter?:GroqOptions['meter'],fetch?:(url:string,init:RequestInit)=>Promise<Response>,
 timeoutMs?:number,retryDelayMs?:number,sleep?:(ms:number)=>Promise<unknown>,effort?:'low'|'medium',
 /** errore/timeout (per log e allarmi del route): mai nel testo al titolare */onError?:(reason:string)=>unknown}

/** Lettore Haiku: una chiamata (+1 tentativo su 429/5xx), scheda validata, mai un'eccezione verso il motore. */
export class HaikuReader implements Reader{
 constructor(private readonly o:HaikuReaderOptions){}
 async read(text:string,snap:Snapshot,state:State):Promise<Intent>{
  const o=this.o,report=(why:string)=>{try{void Promise.resolve(o.onError?.(why)).catch(()=>{})}catch{}}
  // senza chiave non parte nessuna richiesta: si avvisa (onError) e si conta il fallimento, così compare nella tabella dei consumi
  if(!o.key){report('no_key');await Promise.resolve(o.meter?.({model:HAIKU_MODEL,prompt:0,completion:0,limited:false} as any)).catch(()=>{});return fail(text)}
  const body=JSON.stringify(haikuRequestBody(text,snap,state,{effort:o.effort}))
  const doFetch=o.fetch??((u:string,i:RequestInit)=>globalThis.fetch(u,i)),sleep=o.sleep??((ms:number)=>new Promise(r=>setTimeout(r,ms)))
  for(let attempt=0;attempt<2;attempt++){
   // timeout per tentativo con AbortController + clearTimeout (vale anche per la lettura del corpo; il timer non resta appeso)
   const ac=new AbortController(),timer=setTimeout(()=>ac.abort(Object.assign(new Error('haiku: timeout'),{name:'TimeoutError'})),o.timeoutMs??HAIKU_TIMEOUT_MS)
   let res:Response,data:any
   try{
    try{res=await doFetch(ANTHROPIC_URL,{method:'POST',headers:{'x-api-key':o.key,'anthropic-version':ANTHROPIC_VERSION,'content-type':'application/json'},body,signal:ac.signal})}
    catch(e){const n=(e as any)?.name;report(n==='TimeoutError'||n==='AbortError'||ac.signal.aborted?'timeout':'network');return fail(text)}
    if(!res.ok){await res.text().catch(()=>'');if(RETRY(res.status)&&attempt===0){clearTimeout(timer);await sleep(o.retryDelayMs??800);continue};report('http_'+res.status);return fail(text)}
    try{data=await res.json()}catch{report(ac.signal.aborted?'timeout':'invalid_body');return fail(text)}}
   finally{clearTimeout(timer)}
   const u=data?.usage??{};await Promise.resolve(o.meter?.({model:HAIKU_MODEL,prompt:(Number(u.input_tokens)||0)+(Number(u.cache_read_input_tokens)||0)+(Number(u.cache_creation_input_tokens)||0),completion:Number(u.output_tokens)||0,limited:false} as any)).catch(()=>{})
   if(data?.stop_reason==='refusal'||data?.stop_reason==='max_tokens'){report(String(data.stop_reason));return fail(text)}
   const content=(Array.isArray(data?.content)?data.content:[]).filter((b:any)=>b?.type==='text'&&typeof b.text==='string').map((b:any)=>b.text).join('')
   let parsed:unknown;try{parsed=JSON.parse(content.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g,''))}catch{report('invalid_json');return fail(text)}
   const intent=parseHaikuIntent(parsed,text,snap);if(!intent){report('invalid_intent');return fail(text)}
   return intent}
  report('busy');return fail(text)}}

/** Regole prima, Haiku solo se le regole non sono sicure (null). */
export class RulesThenHaikuReader implements Reader{
 constructor(private readonly haiku:Reader){}
 async read(text:string,snap:Snapshot,state:State):Promise<Intent>{return readRules(text,snap,state)??this.haiku.read(text,snap,state)}}

type FakeAnswer=Intent|IntentBody
export type FakeMap=Record<string,FakeAnswer>|((text:string,snap:Snapshot,state:State)=>FakeAnswer|null|undefined)
/** Lettore finto per i test (nessuna rete): regole → mappa {frase normalizzata (plain): Intent} o funzione → `{kind:'other'}`.
 * Le risposte della mappa simulano Haiku: `source:'haiku'`, `confidence` 0.9 se non indicata. */
export class FakeReader implements Reader{
 private readonly map:Map<string,FakeAnswer>|null;private readonly fn:Exclude<FakeMap,Record<string,FakeAnswer>>|null
 /** frasi passate al «modello» finto (per i test: quante volte le regole non sono bastate) */readonly calls:string[]=[]
 constructor(m:FakeMap={}){if(typeof m==='function'){this.fn=m;this.map=null}else{this.fn=null;this.map=new Map(Object.entries(m).map(([k,v])=>[plain(k),v]))}}
 async read(text:string,snap:Snapshot,state:State):Promise<Intent>{
  const r=readRules(text,snap,state);if(r)return r
  this.calls.push(text)
  const a=this.fn?this.fn(text,snap,state):this.map!.get(plain(text))
  if(!a)return{kind:'other',text,confidence:0.9,source:'haiku'}
  return{confidence:0.9,...a,source:'haiku'} as Intent}}
