/** Bot titolare v3 · lettore Haiku «a piano» (SPEC v3 §1.14). Stesso modello, stesse regole e stesso schema di scheda del v2
 * (`../bot-v2/haiku.ts`), ma la risposta è `{steps:[scheda, …], confidence}`: UNA chiamata per tutto il messaggio, un passo per richiesta.
 * Un messaggio con una richiesta sola → `steps` di un elemento = il percorso v2. Ogni passo passa da `parseHaikuIntent` del v2: un passo non
 * valido rende non valido TUTTO il piano (mai un'azione indovinata). Niente SDK, niente node:*: bundle edge. */
import {plain} from '../lib/twilio-menu-ai.js'
import {INTENT_SCHEMA,SYSTEM_RULES,HAIKU_MODEL,ANTHROPIC_URL,ANTHROPIC_VERSION,HAIKU_TIMEOUT_MS,haikuRequestBody,parseHaikuIntent,type HaikuReaderOptions,type HaikuBodyOptions} from '../bot-v2/haiku.js'
import {MAX_STEPS,type Intent,type PlanReader,type Reader,type Snapshot,type State,type State3} from './types.js'

export const PLAN_SCHEMA={type:'object',additionalProperties:false,required:['steps','confidence'],
 properties:{steps:{type:'array',minItems:1,items:INTENT_SCHEMA},confidence:{type:'number'}}} as const // niente maxItems: structured outputs ammette solo minItems 0/1; il tetto lo fa parsePlan
/** la scheda di un passo è piccola; fino a 6 passi */
export const HAIKU_PLAN_MAX_TOKENS=2000
export const PLAN_RULES=SYSTEM_RULES.replace(/^Leggi UN messaggio[^\n]*\n/,
 'Leggi un messaggio WhatsApp del titolare di un ristorante italiano che aggiorna il suo menu, e restituisci SOLO il JSON dello schema: `steps` = le richieste contenute nel messaggio, UNA scheda per ciascuna, nell\'ordine in cui il titolare le scrive.\n')
 +`

Più richieste nello stesso messaggio (steps):
- Una richiesta sola → steps con un solo passo. Più richieste distinte («togli la lasagna e mandami il menu», «svuota i primi, poi segna finita la carbonara») → un passo per ciascuna, nell'ordine.
- Un elenco di piatti è SEMPRE un solo passo "list" (con più lists se nomina più sottomenu): mai spezzare un elenco in più passi, mai un passo per piatto.
- «togli X e metti Y» / «al posto di X metti Y» è UN passo "swap", non remove + list.
- «svuota i primi e inserisci A, B» è UN passo "list" con replace=true.
- Saluti e commenti non sono passi. Un messaggio SENZA richieste sul menu → un solo passo "other". Una parte che sembra una richiesta ma non capisci → un passo "other" con confidence bassa e, in text, SOLO quella parte del messaggio (mai tutto il messaggio).
- Una conferma seguita da altre richieste («sì, e mandami il menu») → passo "yes" e poi gli altri passi (qui «sì però…» NON vale: è solo il passo "yes" se conferma davvero, altrimenti solo le richieste).
- Massimo ${MAX_STEPS} passi. confidence in alto = quanto sei sicuro di aver separato bene le richieste; ogni passo ha la sua confidence.

Prezzi, domande e conferme:
- Piatto NUOVO con prezzo in un elenco o in una sostituzione: il prezzo resta attaccato al nome, in cifre («nei dolci metti il tiramisù a 5 e la panna cotta a 4,50» → names=["tiramisù a 5","panna cotta a 4,50"]; «togli X e metti gli gnocchi al ragù a undici» → in=["gnocchi al ragù a 11"]). Mai un passo "price" in più per lo stesso piatto nuovo, mai il prezzo solo nel campo price di un "list"/"swap".
- "price" solo per un piatto che c'è già in carta («il caffè da domani costa 1,60», «il polpo a 19»).
- Domande: «quanto costa X?», «c'è X?» → "ask_info" what="presence", name=X; «i prezzi dei burger», «cosa c'è nei primi» → "ask_info" what="section", section = il sottomenu. Sono domande chiare: confidence alta.
- "yes" SOLO se lo stato in sospeso non è «nessuno»: senza niente in sospeso «ok perfetto, poi…» / «va bene, allora…» non è un passo.
- «X è finito, al suo posto metti Y» = UN passo "swap" (non "availability" + "swap").
- Nei nomi non aggiungere parole che il titolare non ha detto («la margherita» → "margherita", mai "Pizza Margherita").
- I vocali arrivano senza punteggiatura: ogni verbo («togli», «metti», «finito», «mandami») o prezzo («a sette») chiude una richiesta («togli la caprese la bruschetta a sette finito il fritto misto» = remove caprese, price bruschetta 7, availability fritto misto). I numeri in lettere sono cifre («dodici e cinquanta» = 12,50).`

const prevOf=(state:State3):State=>state.kind==='ask_plan'?(state.prev??{kind:'idle'}):state
/** Corpo della richiesta (puro, per i test): quello del v2 con schema e regole del piano. */
export function planRequestBody(text:string,snap:Snapshot,state:State3,o:HaikuBodyOptions={}){
 const b=haikuRequestBody(text,snap,prevOf(state),{...o,maxTokens:o.maxTokens??HAIKU_PLAN_MAX_TOKENS}) as any
 b.output_config.format.schema=PLAN_SCHEMA;b.system[0].text=PLAN_RULES
 // col piano aperto Haiku deve saperlo: un «sì»/«no» risponde al piano, non alla proposta che c'era sotto
 if(state.kind==='ask_plan')b.messages[0].content=String(b.messages[0].content).replace(/^Stato in sospeso: /,'Stato in sospeso: il bot ha elencato un piano di '+state.steps.length+' passi e aspetta «sì» o «no»; sotto: ')
 return b}
/** `{steps}` di Haiku → passi validi, oppure null se anche uno solo è incoerente. */
export function parsePlan(raw:unknown,text:string,snap:Snapshot):Intent[]|null{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return null
 const steps0=(raw as any).steps;if(!Array.isArray(steps0)||!steps0.length)return null;const steps=steps0.slice(0,MAX_STEPS+1) // oltre il tetto decide il motore («troppe cose in un messaggio»), anche con 13+ passi (R2-M2)
 const out:Intent[]=[];for(const s of steps){const i=parseHaikuIntent(s,text,snap);if(!i)return null;out.push(withNewPrice(i,s))}
 return out}
/** rev. 7 A1: il modello mette il prezzo del piatto NUOVO nel campo `price` di un elenco/sostituzione (che lo ignora): con un solo piatto nuovo senza prezzo in coda, il prezzo torna nel nome («gnocchi al ragù a 11») */
const HAS_PRICE=/\s+(?:a\s+)?\d+(?:[.,]\d{1,2})?\s*(?:euro|eur|€)?$/i
function withNewPrice(i:Intent,raw:any):Intent{
 const price=Number(raw?.price);if(!(price>0&&price<=500))return i;const tag=(n:string)=>n+' a '+(Number.isInteger(price)?String(price):price.toFixed(2).replace('.',','))
 if(i.kind==='list'){const names=i.lists.flatMap(l=>l.names);if(names.length!==1||HAS_PRICE.test(names[0]!))return i;return{...i,lists:i.lists.map(l=>({...l,names:l.names.map(tag)}))}}
 if(i.kind==='swap'){if(i.in.length!==1||HAS_PRICE.test(i.in[0]!))return i;return{...i,in:i.in.map(tag)}}
 return i}

const fail=(text:string):Intent[]=>[{kind:'other',text,confidence:0,source:'haiku'}]
const RETRY=(s:number)=>s===429||s>=500
/** Lettore Haiku a piano: una chiamata (+1 tentativo su 429/5xx), piano validato, mai un'eccezione verso il motore. */
export class HaikuPlanReader implements PlanReader{
 constructor(private readonly o:HaikuReaderOptions){}
 async readPlan(text:string,snap:Snapshot,state:State3):Promise<Intent[]>{
  const o=this.o,report=(why:string)=>{try{void Promise.resolve(o.onError?.(why)).catch(()=>{})}catch{}}
  if(!o.key){report('no_key');await Promise.resolve(o.meter?.({model:HAIKU_MODEL,prompt:0,completion:0,limited:false} as any)).catch(()=>{});return fail(text)}
  const body=JSON.stringify(planRequestBody(text,snap,state,{effort:o.effort}))
  const doFetch=o.fetch??((u:string,i:RequestInit)=>globalThis.fetch(u,i)),sleep=o.sleep??((ms:number)=>new Promise(r=>setTimeout(r,ms)))
  for(let attempt=0;attempt<2;attempt++){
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
   const plan=parsePlan(parsed,text,snap);if(!plan){report('invalid_plan');return fail(text)}
   return plan}
  report('busy');return fail(text)}}

/** Un lettore v2 (una scheda) usato come lettore a piano: utile per i test col `FakeReader` del v2. */
export const adaptReader=(r:Reader):PlanReader=>({readPlan:async(t,s,st)=>[await r.read(t,s,prevOf(st))]})
type FakeStep=Intent|Omit<Intent,'confidence'|'source'>
/** Lettore a piano finto per i test: {frase (normalizzata): passo | passi}. Frase assente → `other` a fiducia 0.9 (come il FakeReader v2). */
export class FakePlanReader implements PlanReader{
 private readonly map:Map<string,FakeStep[]>;readonly calls:string[]=[]
 constructor(m:Record<string,FakeStep|FakeStep[]>={}){this.map=new Map(Object.entries(m).map(([k,v])=>[plain(k),Array.isArray(v)?v:[v]]))}
 async readPlan(text:string,_snap:Snapshot,_state:State3):Promise<Intent[]>{this.calls.push(text)
  const a=this.map.get(plain(text));if(!a)return[{kind:'other',text,confidence:0.9,source:'haiku'}]
  return a.map(x=>({confidence:0.9,...x,source:'haiku'}) as Intent)}}
