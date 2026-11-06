# Revisione 9 — revisione statica del codice (bot v3 + aggiunte v244/v245 nel route v2), ramo codex/manuel-bot-v3-1106 @ b41894dc

**Cosa ho fatto.** Ho letto riga per riga `bot-v3/{segment,engine,replies,route,haiku,types}.ts`, le sezioni foto del route v2 (`v2PhotoTurn`, `applyPhotoSheet`,
`photoNewTitle`, `photoFollowUp`, `sheetIntent`, `photoConfirmNote`, `photoCarry`, `photoIntoCreated`), `cmdCreateMenu`/`expireState`/`step` del motore v2 e
`readCreateMenu`/`ask_create` del lettore v2. Ogni ipotesi l'ho provata nell'harness (webhook vero, DB finto, lettore a piano finto, Opus finto per le foto) o con
chiamate dirette alle funzioni pure; sul v2 ho rifatto le stesse conversazioni (regole → lettore finto, come in produzione) per separare le regressioni del v3 dai
comportamenti ereditati. Nessun file sotto `apps/server/src` modificato.

**Prove.** `tests/bot-v3/_rev9-codice.test.ts`: 20 prove, una per difetto; **le asserzioni descrivono il comportamento di oggi** (sono verdi) e il commento
`// atteso: …` dice l'esito giusto: quando un difetto viene corretto la prova diventa rossa e va girata. Esplorazione (saltata senza variabili):
`_rev9-explore.test.ts` (conversazioni da `REV9_CASES=<file.json>`, uscita `REV9_OUT`), `_rev9-unit-explore.test.ts` (`REV9_UNIT=1`),
`_rev9-lat-explore.test.ts` e `_rev9-lat2-explore.test.ts` (`REV9_LAT=1`). Comando: `npx vitest run tests/bot-v3/_rev9-*.test.ts` → 20 passed, 4 skipped.

**Sovrapposizioni.** B3, A2 e A3 li ha trovati in parallelo anche la revisione 8 (`review-8-ciclo.md` A1, A2, A4): qui sono confermati in modo indipendente,
con la causa nel codice e la correzione minima.

**Conteggi:** 3 bloccanti, 5 alti, 6 medi, 6 bassi; 9 voci di pulizia; latenza senza problemi (≤ 30 ms per messaggio di 2000 caratteri su una carta di 328 piatti).

---
## BLOCCANTI

### B1. Un'emoji prima di un taglio fa slittare tutti i pezzi di un carattere: «la bruschetta a 15» diventa «a 1» e viene scritto
- **Dove:** `bot-v3/segment.ts:34`
  ```ts
  const flat=(t:string)=>decimals(Array.from(t,ch=>{…return /^[a-z0-9]$/.test(p)?p:…:' '}).join(''))
  ```
  `Array.from` scorre per *code point*: un'emoji (fuori dal piano base, 2 unità UTF-16) diventa UN carattere nella copia piana, mentre i tagli si applicano
  all'originale con `t.slice(a,b)` (unità UTF-16). Il commento «lunga quanto l'originale» è falso appena c'è un'emoji, cioè in moltissimi messaggi WhatsApp.
- **Caso (scritto, Victoria):** «ok 👌 la bruschetta a 15 e mandami il menu cena» →
  `*Prezzo cambiato* / *Bruschetta*: ora costa 1,00 €.` + PDF; menu: `Alla carta / Antipasti di terra / Bruschetta: 6 → 1`.
- **Caso (vocale):** stesso testo → piano `1. *Bruschetta* a 1 €` → «sì» → scritto 1 €.
- **Altri effetti:** `segment('perfetto 🙏🙏 togli la caprese e mandami il menu cena')` → `['perfetto 🙏','\ude4f togli la capre','mandami il menu cena']`
  (surrogato spaiato, nome troncato) → «La parte «mandami il menu cena» non l'ho capita», niente fatto; «👍 togli la bruschetta, poi la caprese a 12» → `«👍 togli la bruschett»`.
- **Atteso:** pezzi identici a quelli senza emoji; prezzo 15.
- **Correzione minima:** tenere la stessa lunghezza in unità UTF-16:
  ```ts
  const flat=(t:string)=>decimals(Array.from(t,ch=>{const r=/* mappa di oggi */;return ch.length>1?r+' '.repeat(ch.length-1):r}).join(''))
  ```
  (oppure scorrere `t` per unità con `t.split('')`; i surrogati diventano spazi). Prova: `segment(x)` con e senza emoji deve dare gli stessi pezzi a meno dell'emoji.
- **Rischio:** nullo sul testo senza emoji (stessa copia piana). Il resto del segmentatore non cambia.

### B2. Foto col titolo «Cena di Natale» / «Menu Pranzo di Natale»: il foglio riscrive subito il Menu Cena / Giorno, l'offerta del Menu nuovo non arriva mai
- **Dove:** `bot-v2/route.ts:320-321` (vale per v2 e v3: la foto passa sempre da `v2PhotoTurn`)
  ```ts
  const byCaption=caption?menusIn(caption,menus):[],byTitle=r.title?menusIn(r.title,menus):[]
  const pick=byCaption.length===1?byCaption[0]!:byTitle.length===1?byTitle[0]!:…
  ```
  `menusIn` riconosce l'alias del pasto dentro il titolo dell'evento (`menusIn('Cena di Natale')` → `[Menu Cena]`, `'Pranzo di Natale'` → `[Menu Giorno]`):
  con `pick` deciso si va diritti ad `applyPhotoSheet` in modo `whole` e `photoNewTitle` (v245) non viene mai chiamato.
- **Caso (Victoria, Opus finto):** foto con titolo «Cena di Natale» (Primi: Lasagne 15; Secondi: Cappone 20) → `*Menu Cena aggiornato dalla foto* … Lasagne … Cappone`;
  il Menu Cena perde tutti i suoi 10 piatti. Titolo «Menu Pranzo di Natale» → `*Menu Giorno aggiornato dalla foto*`, Menu Giorno svuotato e riscritto.
- **Atteso:** «Il titolo è «Cena di Natale»… Lo creo nuovo con i 2 piatti del foglio? Rispondi *nuovo*. Se invece è per un Menu che c'è già, rispondi «cena»…».
  (Proprio il caso «Menu Cena di Natale che contiene «cena»» della richiesta.)
- **Correzione minima:** se il titolo contiene una parola di evento (la stessa di `menuTypeOf` in `bot-v2/engine.ts`: natale, capodanno, cenone, pasqua, festa,
  san valentino, ferragosto…) e il Menu trovato non la contiene, il titolo non sceglie il Menu: `byTitle=[]` → ramo `!pick` → `photoNewTitle` offre il nuovo e
  ricorda «cena/giorno» come alternativa. Stessa regola per la didascalia («ecco la cena di natale»).
- **Rischio:** basso; i titoli «Menu Cena», «Menu del giorno 6/11» non contengono parole di evento e restano come oggi.

### B3. Vocale + «sì» letto dal modello su una proposta: il v3 scrive, il v2 chiede la conferma scritta
- **Dove:** `bot-v3/route.ts:117` — lo snapshot del v3 non porta `voice`:
  ```ts
  snap={menus:…,sections,items:refs,history,now,lexicon,...(lastWriteAt!==undefined?{lastWriteAt}:{}),…}   // v2 route.ts:206 ha anche ...(deps.voice?{voice:true}:{})
  ```
  così in `bot-v2/engine.ts:288` (`case 'yes':if(snap.voice&&intent.source!=='rules')return … VOICE_YES_ASK`) la regola di sicurezza del 03/11 non scatta mai sul v3.
- **Caso (Victoria):** «svuota i contorni del menu cena. nei contorni del menu cena metti patate al forno e insalata mista» → proposta; vocale «eh vabbè dai fallo pure»
  (regole: niente; modello: `[yes]`) → v3: `*Menu Cena aggiornato* … Eliminato: *Zucchine trifolate*.` (scritto); v2, stessa conversazione:
  `*Serve una conferma scritta* Dal vocale non sono sicuro che sia un sì: non ho scritto niente.` + la proposta ripetuta.
- **Atteso:** come il v2.
- **Correzione minima:** aggiungere `...(deps.voice?{voice:true as const}:{})` allo `snap` di `v3Turn` (corregge anche A1).
- **Rischio:** basso. Il «sì» al piano resta valido perché `answerPlan` riesegue i passi come `source:'rules'`; `voiceFix` del lettore v2 gira su ogni pezzo
  (doppione innocuo con `tidy(…,{voice})` per «a nulla», «16 e 90»). Va rigirato `fuzz-vocali`.

---
## ALTI

### A1. Vocale con il prezzo in lettere: il v2 scrive, il v3 non capisce o propone un piatto nuovo chiamato «Bruschetta a sette e cinquanta»
- **Dove:** stessa causa di B3 (`bot-v3/route.ts:117` senza `voice`): `voiceFix(…, !!snap.voice)` in `bot-v2/reader.ts:600` non converte «a dodici», «a sette e cinquanta».
- **Caso:** vocale «la caprese a dodici euro» → v3 `Ho sentito: «…» *Non ho capito*`; v2 `*Caprese*: ora costa 12,00 €.`
  Vocale «metti la bruschetta a sette e cinquanta» → v3 `Nel *Menu Giorno* o nel *Menu Cena*?` → «cena» → `In quale sottomenu metto *Bruschetta a sette e cinquanta*?`
  (un'altra risposta crea il piatto finto); v2 `*Bruschetta*: ora costa 7,50 €.`
  Vocale «la caprese a dodici e cinquanta togli la bruschetta» → v3 dice «La parte «togli la bruschetta» non l'ho capita» (la parte chiara, non quella non letta).
- **Atteso:** come il v2.
- **Correzione minima:** quella di B3.
- **Rischio:** come B3.

### A2. «no, 14» / «anzi 14» subito dopo un prezzo: il v3 risponde «Non ho capito» (funzione v2 del 04/11 persa)
- **Dove:** `bot-v3/route.ts:117` (lo snapshot non legge `saved.lastPrice`) e `:178` (`writeSaved` non salva `lastPrice`); nel v2 `route.ts:206` e `:272-274`.
- **Caso:** «la caprese a 12» → `*Caprese*: ora costa 12,00 €.`; «no, 14» → v3 `*Non ho capito*`; v2 `*Caprese*: ora costa 14,00 €.`
  Stesso con l'opzione: «il completo del menu giorno a 13» → «sì» → «anzi 14» → v3 «Non ho capito», v2 `da 13 € a *14 €*`.
- **Atteso:** come il v2.
- **Correzione minima:** esportare `lastPriceOf` dal route v2; nel v3 `...(saved?.lastPrice&&fresh(saved.lastPrice.at,RECENT_MS,now)?{lastPrice:saved.lastPrice}:{})`
  nello snap e `const priceNew=res.undo?undefined:lastPriceOf(res.actions,refs,sections,w,now)` → `...(priceNew?{lastPrice:priceNew}:{})` in `writeSaved`.
  Con più prezzi nello stesso turno `lastPriceOf` dà già `undefined` (nessuna correzione ambigua).
- **Rischio:** basso; è il codice del v2.

### A3. Piano v3 aperto (o domande in coda) + foto: piano, coda e proposta sotto spariscono in silenzio
- **Dove:** `bot-v2/route.ts:150-151` — `readSaved` di `v2PhotoTurn` accetta solo `kind:'v2'`, ma il v3 salva `kind:'v3'` quando c'è un piano o una coda
  (`bot-v3/route.ts:80`). Quindi `before` è `idle`, `dropped` è null, e `keepCtx` (`:335`) riscrive la riga con `state:idle` (o `applyPhotoSheet` con idle).
- **Caso:** vocale «togli la caprese e mandami il menu cena» → piano numerato (stato `ask_plan`); foto «Menu Giorno» → `*Menu Giorno aggiornato dalla foto*` (nessun
  «lascio stare»); «sì» → `*Non c'è niente da confermare*`. Il piano non è stato né fatto né detto perso. Con titolo nuovo («Menu di Natale») stesso esito.
- **Atteso:** «Lascio stare quello che ti avevo elencato (non l'ho fatto).» (e per la coda: la domanda in sospeso detta o conservata).
- **Correzione minima:** `readSaved` del v2 accetta anche `kind:'v3'`; in `v2PhotoTurn` `ask_plan` conta come proposta (`dropped` = testo di piano lasciato) e
  `keepCtx` conserva `pending` se la foto non scrive.
- **Rischio:** medio-basso: il v2 vede uno stato `ask_plan` che non conosce; trattarlo solo in `v2PhotoTurn` (mai passarlo a `step`).

### A4. Nel piano il Menu DESCRITTO non è quello ESEGUITO (elenco/svuota senza Menu dopo un passo che fissa il contesto)
- **Dove:** `bot-v3/engine.ts:294-298`
  ```ts
  const lines=kept.map((s0,k)=>{let d=R3.describeIntent(s0,snap,ctxMenu)…   // descritto col Menu del passo PRIMA
   …else{const im=impliedMenu(s0,snap)??(ctxMenu&&…?ctxMenu:undefined);if(im){ctxMenu=im;if(s0.kind==='list'||…)s={...s0,menu:{id:im.id}}}}
  ```
  La riga si scrive con `ctxMenu` del passo precedente; subito dopo il passo viene fissato su `impliedMenu` (il sottomenu che esiste in un solo Menu).
- **Caso (Victoria, modello `[availability 'merluzzo in umido', list Dolci ['tiramisù a 5']]`):** piano
  `2. Nei *Dolci* del *Menu Giorno* (quello di cui parliamo) aggiungo: tiramisù a 5` → «sì» → Tiramisù scritto in `Alla carta / Dolci`.
  Con `[price 'tagliolini cozze e pomodori' 13, clear ['Dolci']]`: piano `Svuoto i *Dolci* del *Menu Cena* (quello di cui parliamo; …)` → al «sì»
  `Vuoi eliminare questi 9 piatti del Menu *Alla carta*?`.
- **Atteso:** la riga del piano dice il Menu con cui il passo verrà eseguito (è la regola A21 della revisione del mattino).
- **Correzione minima:** calcolare prima `s` (alias, `impliedMenu`, contesto) e poi `d=R3.describeIntent(s,snap,ctxMenu)` sul passo già fissato.
- **Rischio:** basso; cambia solo il testo dei piani in cui oggi le due cose divergono.

### A5. Piano aperto + «va bene, togli anche X» / «ok, …»: «va bene/ok» vengono tolti come cortesia, il piano cade e si fa solo X
- **Dove:** `bot-v3/engine.ts:318`
  ```ts
  const pieces=segment(t,{voice:o.voice}).filter(p=>!CHIT.test(plain(p)));let a=o.forced?{kind:o.forced}:shortAnswer(plain(pieces[0]??t))
  ```
  `CHIT` contiene «ok», «va bene», «perfetto»: col primo pezzo tolto `shortAnswer` vede «togli anche la bruschetta» → nessuna risposta → `withPlanOpen` lascia
  cadere il piano. Eppure lo stesso file tratta «ok/va bene» come sì (`YES_BUT`, P3 alla riga 343).
- **Caso:** vocale «togli la caprese e mandami il menu cena» → piano; «va bene, togli anche la bruschetta» (o «ok, togli anche la bruschetta») →
  `Lascio stare quello che ti avevo elencato (non l'ho fatto).` + `Eliminato: *Bruschetta*.` La Caprese resta, il PDF non parte.
- **Atteso:** come «sì, togli anche la bruschetta»: piano + resto (a voce: piano esteso da confermare).
- **Correzione minima:** prima del filtro, se il primo pezzo è «ok/okay/va bene/perfetto/benissimo» e ce ne sono altri, `a={kind:'yes'}` e `pieces` = il resto.
  (In alternativa prudente: `PLAN_YES_OR_NO`.)
- **Rischio:** basso; «ok» da solo resta com'è (già sì).

---
## MEDI

### M1. Omonimi: il piano promette «ti chiedo quale al sì», al «sì» la domanda non c'è
- **Dove:** `bot-v3/engine.ts:272` (`homonym.add(idx)`) e `:294` (`' (ce n’è più di uno: ti chiedo quale al sì)'`) per QUALSIASI genere di passo.
- **Casi:** Victoria `[price 'insalata mista' 5, pdf cena]` → piano `*Insalata mista* a 5 € (ce n’è più di uno: ti chiedo quale al sì)` → «sì» scrive l'unica a prezzo
  (Alla carta 4 → 5), nessuna domanda. PortoFranco `[price 'hummus' 6, remove 'arrosticini']` → stessa promessa → al «sì» `Per «*Hummus* a 6 €»: ci sono più *Hummus*
  in carta: • *Hummus* (CENA › Antipasti) • *HUMMUS* (CENA › STARTERS) • *HUMMUS* (CENA › TACOZ) • *Hummus* (CENA › TACOZ) Riscrivimi il nome intero del piatto.` —
  i quattro si chiamano tutti «Hummus»: l'istruzione è impossibile. Con `availability` invece la domanda c'è davvero (`ask_dish`, prova L1).
- **Atteso:** promessa solo dove il v2 chiede (togli/finito); per il prezzo il passo esce dal piano con l'elenco e un'istruzione praticabile (o resta, senza promessa, se
  un solo candidato può avere un prezzo).
- **Correzione minima:** in `plan()` `homonym` solo per `remove`/`availability`; per `price` con più candidati a prezzo → `R3.ambiguousDish` e fuori dal piano.
- **Rischio:** basso.

### M2. `\b` dopo «ù»: «menù» non viene riconosciuto in quattro punti
In JavaScript senza flag `u` `\b` non vale fra «ù» e uno spazio. Prove:
- `bot-v2/route.ts:453` `caption.match(/\bmen[uù]\b[^,.;:!?]*/i)`: didascalia «ecco il menù di natale» (foglio senza titolo) → `photoNewTitle` = null → «Per quale Menu è?»;
  con «menu» → «Il titolo è «Menu di Natale»… Rispondi *nuovo*».
- `bot-v2/reader.ts:563` (`readMenuVisible`, `/^men[uù]\b/`): «pubblica il menù cena ai clienti» → `*Non ho capito*`; «pubblica il menu cena ai clienti» → `*Menu Cena pubblicato*`.
- `bot-v2/reader.ts:156` (rinomina alla conferma di «crea menu»): «chiamalo menù festa» → `*Creo il Menu Menù Festa*` → «sì» → Menu «Menu Menù Festa» creato.
- `bot-v2/route.ts:290` `MENU_CAPTION=/\b(?:menu|menù|…)\b/i`: «ecco il menù» non è una parola di menu → una foto non letta non dice l'errore (va al flusso «foto del piatto»).
- **Atteso:** «menù» come «menu».
- **Correzione minima:** `men[uù](?![\p{L}\d])` con flag `u` (o `(?=\s|$|[^\p{L}])`) nei quattro punti; meglio: confrontare su `plainT(...)`.
- **Rischio:** nullo.

### M3. «crea il menu di natale con primi e secondi alla carta»: «alla carta» finisce nel sottomenu e il bot chiede com'è fatto
- **Dove:** `bot-v2/reader.ts:545-547`: `WITH` prende tutto dopo «con» («primi e secondi alla carta») PRIMA del controllo «… alla carta» in coda, che poi guarda solo il nome.
- **Caso:** → `sections:['Primi','Secondi alla carta']`, nessun `carta` → «Come lo facciamo? 1. Un prezzo unico … 3. Alla carta».
- **Atteso:** sottomenu Primi, Secondi; `carta:true`; si passa alla conferma.
- **Correzione minima:** spostare il controllo `alla carta` / `a prezzo fisso` prima di `WITH` (sul `rest` intero) o toglierlo dalla coda dell'ultimo sottomenu.
- **Rischio:** basso (frasi v244 CM-6…CM-10 da rigirare).

### M4. Comando con «?» seguito da una domanda: il «?» separatore finisce sul comando e nessuno dei due pezzi si legge
- **Dove:** `bot-v3/segment.ts:80` `parts.push(t.slice(last,a)+(/\?/.test(t.slice(a,b))?'?':''))` (il «?» va sempre al pezzo prima); con la cortesia
  `segment.ts:45` toglie anche il «?» finale (`.replace(/\s*\?+\s*$/,'')`).
- **Caso:** «togli la caprese? c'è il tiramisù?» → pezzi `['togli la caprese?','c'è il tiramisù?']` → `Le parti «togli la caprese?» e «c'è il tiramisù?» non le ho capite`.
  «puoi togliere la caprese? c'è il tiramisù?» → `tidy` → «togli la caprese? c'è il tiramisù» (la domanda perde il «?»): stesso esito.
- **Atteso:** Caprese tolta + risposta sul tiramisù (i due pezzi letti da soli funzionano).
- **Correzione minima:** aggiungere il «?» solo se il pezzo comincia una domanda (`c'è`, `quanto`, `quali`, `cosa c'è`, `dimmi`, `ci sono`), e in `tidy` togliere il «?»
  finale solo se il testo ha una richiesta sola.
- **Rischio:** basso.

### M5. Due cose diverse sullo stesso piatto quando una è una proposta: prezzo scritto e proposta di eliminarlo nella stessa risposta
- **Dove:** `bot-v3/engine.ts:92-102` (`conflicts` guarda solo le azioni; uno svuota con piatti è una proposta, nessuna azione).
- **Caso:** «svuota i dolci, poi metti la torta della nonna a 5» → `*Torta della Nonna*: ora costa 5,00 €.` (scritto) e, sotto, `Vuoi eliminare questi 9 piatti … • Torta della Nonna`.
  Il v2 sullo stesso messaggio risponde «Non ho capito»; a due messaggi fa lo stesso del v3 (comportamento ereditato), ma in UN messaggio è il caso §1.18.
- **Atteso:** «mi dici due cose diverse su *Torta della Nonna*» (o la torta tolta dallo svuota proposto).
- **Correzione minima:** in `fold`, se la proposta finale ha `clearIds` che contengono un id toccato da un'azione di un altro passo, nominarlo come conflitto (non scrivere quel passo).
- **Rischio:** medio (tocca la piega); nessuna scrittura in più.

### M6. La domanda vista dal titolare va in coda dietro una proposta: la sua risposta breve diventa un'altra cosa (PDF) e la coda non avanza
- **Caso:** «svuota i primi e mandami il menu» → «Per «svuotare i *Primi*»: Nel *Menu Giorno* o nel *Menu Cena*?»; «togli la tagliata e svuota i contorni» →
  solo `Vuoi eliminare questi 3 piatti del Menu *Alla carta*? … (Ho altre 3 domande in sospeso: te le faccio dopo.)` (la domanda Giorno/Cena sparisce dalla vista);
  «cena» → `Nel PDF c'è il *Menu Cena*` (letto come «mandami il menu cena» sotto la proposta) e di nuovo `(Ho altre 3 domande in sospeso…)`.
- **Dove:** `bot-v3/engine.ts:137-174` (la domanda ereditata va in `pending` appena un pezzo la scavalca) + `resumePending:482` (bot non libero → solo il conteggio).
- **Atteso:** una risposta breve che sceglie fra le opzioni della domanda ereditata più vecchia in coda vale per quella; oppure il «(Ho altre N domande…)» dice quale
  («la prima: svuotare i *Primi*, Giorno o Cena?»).
- **Correzione minima:** in `queued()` mostrare il soggetto della prima domanda in coda (`R3.subjectOf(q.intent)`); più completo: in `rulesTurn`, con proposta viva e
  coda non vuota, una risposta che è un nome di Menu fra le opzioni della prima domanda in coda la riattiva.
- **Rischio:** basso per la prima variante (solo testo).

---
## BASSI

| # | Dove | Caso → risposta | Atteso | Correzione |
|---|---|---|---|---|
| L1 | `bot-v3/replies.ts:201` | piano `[finito 'insalata mista', togli caprese]` → «sì» → `Questa parte non l’ho fatta.: rispondi col numero, oppure *tutti*.` | «…non l’ho fatta: rispondi…» | nella sostituzione `\.?` → `(\.|(?=:))?` e niente punto davanti ai due punti |
| L2 | `bot-v3/engine.ts:128` + `replies.ts:36` | tre domande, risposte «cena», «giorno» → `Riprendo: Svuoto i *Contorni* del Menu da dirmi (ti chiedo quale) (al sì ti chiedo conferma).` | una parentesi; «Riprendo: svuoto…» | in `resumed()` la stessa `.replace(/\) \(/g,'; ')` del piano e iniziale minuscola |
| L3 | `bot-v3/route.ts:126` | piano aperto + vocale non capito → `Lascio stare… *Non ho capito*` senza «Ho sentito» | «Ho sentito: «…»» | regex `/(?:^|\n\n)\*Non ho capito/` invece di `^` |
| L4 | `bot-v3/route.ts:127-130` | piano scaduto + «sì» → `*Non ho fatto niente* …` e poi `*Non c’è niente da confermare* …` | solo il primo blocco | con `planExpired` saltare la risposta P3 (`R.NOTHING_PENDING`) |
| L5 | `bot-v3/route.ts:130` | coda scaduta → `Rispondi col nome del Menu.` e DOPO `La domanda su «il PDF del menu» … è scaduta` | nota prima della riga d'azione | `R3.addNote(res.reply,note)` |
| L6 | `bot-v3/segment.ts:17,34` | «togli la caprese è mandami il menu cena» (refuso «è» per «e») → un pezzo solo → regole «Non ho capito», decide il modello | due pezzi | nel `CONN` accettare `é` solo se segue un `VERB` (mai davanti a finit/esaurit) |

---
## Pulizia (codice morto o duplicato; `tsc --noUnusedLocals` conferma le prime tre)
1. `bot-v3/engine.ts:244` `const same=k.split(' ')…` mai usato.
2. `bot-v3/engine.ts:268` `dropIdx` mai usato.
3. `bot-v3/replies.ts:84` `isQ` dentro `insertInfo` mai usato.
4. `bot-v3/engine.ts:247/253` `kinds` calcolato e poi `void kinds`.
5. `bot-v3/engine.ts:327` `base.kind===IDLE.kind?fixed('',base,snap):fixed('',base,snap)`: due rami identici.
6. `bot-v3/engine.ts:224` parametro `_now` di `withPlanOpen` mai usato (passato da 2 chiamate); `:287` alias inutili `kept1b=kept0,origIdx1=keptIdxFromPc`.
7. Duplicati: la regex «prezzo in coda» `/\s+(?:a\s+)?\d+(?:[.,]\d{1,2})?\s*(?:euro|eur|€)?$/i` 4 volte in `engine.ts` (125, 238, 269, 291); la regex «è una domanda» 4 volte
   (`replies.ts:15,17,84,174`); `eur` in `engine.ts:255` e `replies.ts:91`; `closedNow` (`engine.ts:163`) rifà `closesInherited` (`:105-109`).
8. `bot-v3/route.ts`: copia di `inTx/withTx`, pila «annulla», `fresh`, `PHOTO_MS` del v2 (esportarle dal v2 eviterebbe che i due si separino: A2 e A3 nascono così).
9. Commenti doppi (`engine.ts:36-37`, `:367-370`) e `COURTESY` come oggetto con `test` dentro un'IIFE (`engine.ts:39`) dove basta una funzione.

---
## Latenza (misure con le funzioni pure, Node 22, Mac; `_rev9-lat-explore.test.ts`)
Carta PortoFranco vera (164 piatti) e raddoppiata (328 piatti, nomi «… speciale»). Tempi per messaggio, medie su 3–5 giri dopo il riscaldamento:

| messaggio | car. | pezzi | segment | readRules intero | rulesTurn (164 → 328) |
|---|---|---|---|---|---|
| «togli gli arrosticini e mandami il menu cena» | 44 | 2 | 0,02–0,24 ms | 1,2–2 ms | 6,5 → 2,8 ms |
| tre richieste | 74 | 3 | 0,04 ms | 0,1–0,3 ms | 2,2 → 2,1 ms |
| elenco di 120 piatti con prezzo | 2017 | 1 | 0,3 ms | 2,1 → 28,7 ms | 2,3 → 28,8 ms |
| 80 righe «togli X» | 1519–1784 | 80 | 0,55 ms | 1,2 → 9,8 ms | 0,7 ms (tetto 6 → «Troppe cose») |
| vocale 60 comandi senza punteggiatura | 1234–1477 | 40 | 0,9–1 ms | 1,3 ms | 0,9–1 ms (tetto) |
| prosa senza richieste | 2000 | 1 | 0,3 ms | 27,5 ms | 27,5 ms |
| `haikuTurn` 6 passi con nomi storpiati | — | — | — | — | 2,7 → 5,3 ms |

Segmentatore su testi avversari (`_rev9-lat2`): crescita lineare fino a 6400 caratteri (≤ 4 ms; il primo giro con JIT freddo 18–22 ms), nessun ritorno
catastrofico delle regex (`AVAIL_TAIL`, `TAIL_PRICE`, `splitTails` ricorsivo). Il costo vero del turno resta l'I/O: workspace, stato, «annulla», cronologia
(4 letture) + lessico quando serve; col piano aperto il lessico si carica a ogni messaggio (`route.ts:114`), anche per un «no» (≈ una query in più, nessun problema
di tempo). Nessun intervento necessario.

---
## Cosa è solido
- Segmentatore: accenti gestiti bene (la copia piana tiene «é» e toglie gli altri, nessun `\b` dopo una lettera accentata nel modulo), decimali «12,50» e «8.50»,
  elenchi su più righe, punto senza spazio, «…», «!»; lineare in tempo. L'unico guasto di indice è quello delle emoji (B1).
- Piega e piano: tetto dei 6 passi, passi identici, conflitti §1.18 nel piano e nei pezzi, cronologia filtrata al «sì» (A21), «1 di N» con la coda (tre domande di fila
  tornano nell'ordine, «Una domanda (1 di 3)» → «(1 di 2)» → ultima), «annulla» fuori dal piano: provati senza difetti nuovi.
- `insertInfo`: nessuna riga doppia riprodotta (due domande informative sullo stesso piatto hanno soggetti diversi).
- `photoFollowUp`/`NEW_ANSWER`: nessun falso positivo («nuovo prezzo per la carbonara», «metti la carbonara a 12», «sì» → null; «nuovo», «un altro», «crealo»,
  «natale» → Menu nuovo); `photoNewTitle` toglie anno e prezzo («Menù Natale 45€» → Menu Natale, 45; «MENU' DI NATALE» → Menu di Natale; «1.200 €» → null).
- Latenza: trascurabile rispetto alla rete.

## Quanto manca alla perfezione
Il motore v3 (piega, piano, coda) regge: i difetti nuovi sono quasi tutti **ai bordi**: il segmentatore con le emoji (B1), l'integrazione del route v3 col v2
(B3, A1, A2, A3: il route v3 è una copia del v2 rimasta indietro di tre funzioni — `voice`, `lastPrice`, stato `v3` letto dalla foto) e la foto/crea-menu di v244–v245
(B2, M2, M3). Le correzioni minime sono piccole: B1 1 riga, B3+A1 1 riga, A2 ~6 righe, A4 ~4 righe, A5 ~3 righe, B2 ~5 righe, A3 ~10 righe, M2 4 regex:
**un lotto di circa 40–60 righe** chiude bloccanti e alti, più le prove (le 20 di `_rev9-codice` girate sull'esito atteso) e i soliti banchi (corpus, fuzz
0/600/250/300, replay, tsc). I medi M5/M6 toccano la piega e chiedono una scelta di prodotto (che cosa vale per la risposta breve con una coda); i bassi sono testo.
Stima: dopo quel lotto il v3 è al livello «nessuna scrittura sbagliata riprodotta»; per la «perfezione» manca soprattutto **togliere la copia del route** (esportare dal
v2 ciò che il v3 ricopia), perché è lì che nascono le regressioni silenziose: finché resta una copia, ogni funzione nuova del v2 (come `lastPrice` il 04/11) va
riportata a mano.
