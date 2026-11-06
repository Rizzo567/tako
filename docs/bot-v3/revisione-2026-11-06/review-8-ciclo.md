# Revisione 8 — ciclo di vita degli stati (bot v3, ramo codex/manuel-bot-v3-1106 @ b41894dc)

**Cosa ho provato.** **267 conversazioni** (726 messaggi, 35 attese o modifiche dalla dashboard) sul menu Victoria, attraverso il webhook vero (`createRouteBot`, DB finto, Twilio finto, nessuna rete). Il banco è `tests/bot-v3/_rev8-ciclo.test.ts`: è una copia di `runConversation` che salva, dopo ogni turno, lo stato salvato **completo** (tipo di riga `v2`/`v3`, coda `pending`, foto in sospeso, Menu di contesto, recenti, `lastPrice`) e accetta i turni `{dash:…}`. I casi sono in `tests/bot-v3/corpus/_rev8-{piano,coda,v2,foto,contesto,doppi,extra}.json`. Si lancia così:

```
REV8_RUN=1 REV8_OUT=/tmp/x.txt npx vitest run tests/bot-v3/_rev8-ciclo.test.ts
```

Si può aggiungere `REV8_CASES=file1.json,file2` e `REV8_ONLY=regex`. Le uscite di questo giro sono in `scratchpad/rev8/o-*.txt`.

Le aree coperte:

| Area | Casi | Cosa contiene |
|---|---:|---|
| Piano aperto + messaggio successivo | 81 | sì/no/«sì ma», parziali, comandi, vocali, «annulla», 9/11/31/61 minuti, domande informative, emoji, vuoto, piano sopra proposta / ask_price / ask_menu / ask_dish / ask_create |
| Coda «1 di N» | 26 + 12 | 2–4 domande, risposte giuste, sbagliate e fuori ordine, scadenze incrociate, «annulla» a metà, nuovo piano o comando a metà, dashboard a metà |
| Stati v2 dentro il v3 | 45 + 9 | `ask_create` (v244), `ask_confirm`, `ask_price`, `ask_menu` (anche svuota/elimina), `ask_dish`, `propose`, messaggi misti mentre lo stato è aperto |
| Foto in sospeso | 28 | titolo nuovo, senza titolo, «nuovo», «natale», «crea il menu X», piano o coda aperti, `ask_create` aperto, scadenza, «ripristina» |
| Contesto e recenti | 22 + 8 | «no, 14», «rimettila», «separati/insieme», «no erano i primi», scadenze di 10 minuti, piano in mezzo |
| Doppi invii, vuoti, emoji, numeri | 24 + 8 | |

**Lettore.** Dove non indico altro, il lettore finto risponde `other` con fiducia 0,9: simula Haiku che non capisce. Così si vede cosa fanno **le regole da sole**. Dove serve, il caso dichiara la mappa `frase → passi`; le frasi `qwerty …` le legge solo il lettore. Nella riga «stato» c'è il tipo di riga salvata: `[v3]`/`[v2]`, oppure «RIGA ASSENTE» quando non resta né stato né contesto.

**Riepilogo: 1 BLOCCANTE, 11 ALTI, 13 MEDI, 9 BASSI.**

---

## BLOCCANTI

### B1. «rimettila» / «rimetti la caprese» dopo un piano annulla TUTTO il piano, compresi i prezzi confermati

Conversazione `E10b` (lo stesso con `X2c` e «rimettila»):
1. 🎤 `togli la caprese e la bruschetta a 7 e mandami il menu cena` → piano di 3 passi, stato `[v3] ask_plan`.
2. `sì` → `Eliminato: *Caprese*.` e `*Bruschetta*: ora costa 7,00 €.`. Menu: `Bruschetta 6 → 7`, `Caprese 10 → —`. Stato `idle`, `recent(-1/+0)`.
3. `rimetti la caprese` → `*Annullato.* Il menu è tornato com’era prima dell’ultima modifica.` / `*Bruschetta*: com’era prima` / `*Caprese*: com’era prima`.
   - Menu: **`Bruschetta 7 → 6`**, `Caprese — → 10`.

- **Cosa dovrebbe fare:** rimettere solo la Caprese. Il prezzo della Bruschetta, che il titolare ha confermato col «sì», deve restare a 7 €.
- **Causa:** `bot-v2/engine.ts:595` (`cmdRestore`) trasforma «rimetti X» in un «annulla» intero, `{undo:true}`, quando tutti i piatti in `recent.removed` dell'ultima scrittura sono nominati e `recent.created` è vuoto. Nel v2 ogni scrittura era una richiesta sola, quindi le due cose coincidevano. Nel v3 il «sì» a un piano scrive più richieste in una transazione (`bot-v3/route.ts:150-163`), ma `recent` registra solo i tolti e i creati: prezzi, finiti e PDF non compaiono. Così l'«annulla» rimette anche quelli.
- **Correzione minima:**
  - Nel route v3, quando le azioni scritte non sono **solo** `delete`, salvare in `Saved.recent` un segno, per esempio `mixed:true`.
  - In `cmdRestore`, con `snap.recent?.mixed`, non usare la scorciatoia `undo`: si va al ripristino normale del piatto. Il ramo `missing`/`recs` lo sa già fare dal record di `trackChange`.
  - In alternativa, nel solo v3: se l'intento è `restore` e l'ultima scrittura ha più di un genere di azione, convertire in `restore` puntuale prima di `step()`.
- **Rischio:** basso. Restano uguali le scritture miste fatte da una sola richiesta del v2. Da riprovare: V3R con «rimettilo», `X2`, `X2d`, `X2e`, `E10c`.

---

## ALTI

### A1. Un vocale che il modello legge «sì» scrive proposte e conferme senza la domanda di sicurezza del v2

- `P7`: `svuota i primi del menu cena e metti lasagne, gricia` → proposta («Tolgo: 3 piatti …»). Poi 🎤 `qwerty vocale`, col lettore `{"qwerty vocale":[{kind:'yes'}]}` → `*Menu Cena aggiornato*`: 3 primi eliminati, Lasagne e Gricia scritte.
- `E1`: `crea il menu di natale`, `2`, poi 🎤 `qwerty vocale`→`[yes]` → **Menu di Natale creato**.
- `E1b`: `il completo del menu giorno a 13`, poi 🎤 `qwerty vocale`→`[yes]` → `Completo del Menu Giorno: da 12 € a 13 €`.
- **Cosa dovrebbe fare:** come il v2 dal 03/11. Un «sì» a voce vale solo se lo leggono le regole; se lo legge il modello, il bot risponde con `R.VOICE_YES_ASK` e ripete la proposta.
- **Causa:** `bot-v3/route.ts:117` costruisce `snap` senza `voice:true`. Il v2 lo mette (`bot-v2/route.ts:206`) e `bot-v2/engine.ts:288` lo controlla. Il v3 passa `deps.voice` al segmentatore ma non allo snapshot.
- **Correzione:** in `route.ts:117` aggiungere `...(deps.voice?{voice:true as const}:{})`.
- **Rischio:** basso. I «sì» delle regole hanno `source:'rules'` e restano validi (`P2`, `P7b`). `answerPlan` forza `asRules` sui passi del piano, quindi il «sì» al piano non cambia.

### A2. «no, 14» / «anzi 14» dopo un prezzo non funziona sui locali v3 (regressione rispetto al v2)

- `X1`: `la caprese a 12` → scritto; poi `no, 14` → `*Non ho capito*`. Lo stesso con `anzi 14` (`X1b`), dopo un prezzo confermato dal piano (`X1d`, `E21`: «no, 8») e dopo il prezzo di un'opzione (`X1f`).
- Nello stato salvato non compare mai `lastPrice`.
- **Cosa dovrebbe fare:** correggere quel prezzo, come il v2 (`bot-v2/reader.ts:606`).
- **Causa:** `bot-v3/route.ts` non legge e non scrive `Saved.lastPrice`:
  - `snap` a `:117` non contiene `lastPrice`;
  - `writeSaved` a `:178` non salva `priceNew`.
  - Con Haiku vero il messaggio va al modello senza contesto: nel migliore dei casi ottiene «Non ho capito», nel peggiore un prezzo indovinato su un altro piatto.
- **Correzione:**
  - esportare `lastPriceOf` da `bot-v2/route.ts:130`;
  - a `:117` aggiungere `...(saved?.lastPrice&&fresh(saved.lastPrice.at,RECENT_MS,now)?{lastPrice:saved.lastPrice}:{})`;
  - a `:178` salvare `lastPrice` come fa il v2 a `:272-274` (niente dopo un `undo`; un solo prezzo nelle azioni).
- **Rischio:** basso. Con un piano di più prezzi `lastPriceOf` restituisce `undefined`, come deve.

### A3. Uno stesso prezzo mandato due volte cancella la pila «annulla»

`E3`:
1. `la caprese a 12` → `Caprese 10 → 12`.
2. `la caprese a 12` → `*Prezzo cambiato* … ora costa 12,00 €` (nessuna modifica).
3. `annulla` → `Posso annullare solo le modifiche fatte qui negli *ultimi 10 minuti*. Non ho toccato nulla.` La Caprese resta a 12 €.

Succede anche col secondo «annulla» (`E3b`).

- **Cosa dovrebbe fare:** il secondo messaggio non deve toccare la pila, e «annulla» deve riportare la Caprese a 10 €.
- **Causa:** `bot-v3/route.ts:64`. `pushUndo(tx,phone,null,…)` scrive `null`, cioè **svuota la pila**, quando `undoRecordFor` non trova differenze. In più a `:163` si mette `lastWriteAt=now` anche se non è cambiato niente. Lo stesso codice c'è in `bot-v2/route.ts`.
- **Correzione:** a `:64` usare `if(!value)return` (lasciare la pila com'è); se `rec` è null, non spostare `lastWriteAt`. Meglio ancora: se `rec` è null, saltare `applyBotChange` e dire «È già a 12 €».
- **Rischio:** basso. Va fatto anche nel v2 (codice condiviso, stesso difetto).

### A4. Una foto mandata col piano o la coda aperti li cancella in silenzio

- `F3`: 🎤 piano di 3 passi (`[v3] ask_plan`). Poi 📷 foglio senza titolo → «Per quale Menu è?», stato `[v2] idle | foto`. Poi `sì` → `*Non c’è niente da confermare*`. **Il piano è sparito senza che nessun messaggio lo dica.**
- `F3c`: coda «1 di 2» aperta (`[v3] ask_menu | coda 1`). Poi 📷 → `[v2] idle | foto`. Poi `cena` → foglio scritto sulla Cena. Le due domande («quale Menu svuoto», «quale Tagliata») sono perse in silenzio.
- **Cosa dovrebbe fare:**
  - la foto che chiede «per quale Menu?» non deve toccare piano e coda;
  - quando la risposta scrive il foglio, deve dire che il piano è stato lasciato (come `PHOTO_PROPOSAL_DROPPED` per la proposta).
- **Causa:**
  - Le foto dei locali v3 passano da `v2PhotoTurn` (`routes/twilio-menu.ts:1597`).
  - Il suo `readSaved` (`bot-v2/route.ts:151`) accetta solo `kind==='v2'`. La riga `kind:'v3'` (piano o coda) vale `null`, quindi `keepCtx` diventa `{state:idle}` (`:335`) e la riga viene riscritta (`:336`). Si perdono anche `ctxMenuId`, `recent` e `lastWriteAt`.
  - In `bot-v3/route.ts:136-138` il controllo «proposta annullata» guarda solo `propose`/`ask_confirm`, non `ask_plan`.
- **Correzione:**
  - in `v2PhotoTurn` leggere anche le righe `v3` e conservare `state` e `pending` in `keepCtx`;
  - scrivere `kind:'v3'` se lo stato è `ask_plan` o se c'è `pending`, con la stessa regola di `bot-v3/route.ts:80`;
  - in `:136-138` aggiungere `state.kind==='ask_plan'`, con una frase «Il piano che ti avevo elencato non l'ho fatto».
- **Rischio:** medio. Il codice è condiviso col v2, ma per i locali v2 una riga `v3` non esiste mai.

### A5. La domanda «Come lo facciamo?» (crea menu, v244) sparisce in silenzio sotto un piano, un comando o un messaggio misto

- `P6g`: `crea il menu di natale` → «Come lo facciamo? 1/2/3».
  - 🎤 piano di 3 passi: nel piano non c'è la riga «(Ho un'altra domanda in sospeso)».
  - `sì` → il piano viene eseguito e lo stato è `idle`. Nessun «Riprendo».
  - `2` → `*Non ho capito*`.
- Lo stesso con `C2g`.
- `C2b`: `crea il menu di natale`, poi `alla carta, e mandami il menu cena` → arriva **solo il PDF della Cena**. La risposta «alla carta» va persa e lo stato è `idle`; `sì` → «Non c’è niente da confermare».
- `C2c`: `crea il menu di natale`, poi `togli la caprese` → tolta; poi `2` → «Non ho capito».
- `C2i`: `crea il menu di natale`, poi `1`, poi `togli la caprese`, poi `45` → «Non ho capito».
- Per confronto, `ask_confirm` sotto un piano torna correttamente («Riprendo», `E16`, `E16b`).
- **Cosa dovrebbe fare:** come le altre domande (§1.16): sotto il piano o dopo un pezzo-comando la domanda va in coda e torna. Il «sì» al piano si dice, poi «Riprendo: creo il Menu di Natale. Come lo facciamo?».
- **Causa:** `bot-v3/engine.ts:28-30`. `ask_create` non è né in `DECAY` né in `SURVIVE`, e `keepUnder` (`:230`) non lo tiene. Quindi:
  - `plan()` (`:300`) non crea l'`inherited`;
  - `fold` non accoda la domanda.
  - Nel caso `C2b` il primo pezzo risponde (`create_menu carta` → domanda sui sottomenu, verificato con le sole regole). Il secondo pezzo (PDF) gira sopra `ask_create`, il v2 la fa decadere e `lastQ` resta `null`.
- **Correzione:** aggiungere `'ask_create'` a `DECAY`. `inherited()` ricade già sul testo dell'ultima risposta del bot, e `activate` rimette lo stato com'è.
- **Rischio:** medio-basso. Va verificato che `closedBy` non consideri chiusa la domanda quando un pezzo `create_menu` le risponde (`consumed` → `ANSWERS` non contiene `create_menu`).

### A6. Foto col titolo nuovo mentre «crea il menu» è aperto: il «nuovo» che il bot stesso chiede non funziona, e si perdono foto e creazione

`F4d`:
1. `crea il menu di natale` → «Come lo facciamo?»
2. 📷 foglio con titolo «Menu di Natale» → «Lo creo nuovo con i 2 piatti del foglio? Rispondi *nuovo*.» Stato: `ask_create | foto(Menu di Natale)`.
3. `nuovo` → `*Non ho capito*`. Stato: RIGA ASSENTE.
4. `sì` → «Non c’è niente da confermare».

- **Cosa dovrebbe fare:** con `ask_create` aperto sullo stesso nome, la foto completa il Menu in creazione, oppure «nuovo» crea col foglio. In ogni caso il bot non deve suggerire una risposta che poi non accetta.
- **Causa:** `bot-v2/route.ts:475`. Con `ask_create` aperto, `photoFollowUp` restituisce `null` per qualunque testo, quindi anche per «nuovo». Il motore riceve «nuovo» come risposta a «Come lo facciamo?», non lo capisce e lo stato decade; `photoCarry` (`:500`) non tiene più la foto.
- **Correzione:** a `:475` restituire `null` solo per le risposte del motore (numero, «come il menu X», «alla carta», cifra). Lasciare passare `NEW_ANSWER` e il nome del titolo. Oppure, in `v2PhotoTurn`, con `ask_create` aperto non proporre «nuovo» e dire «ci metto questi piatti nel Menu che stiamo creando».
- **Rischio:** basso. Riguarda solo foto + `ask_create`, che oggi non funziona affatto.

### A7. La domanda ereditata viene rigiocata con la cronologia del messaggio che l'ha scavalcata: «Non ho fatto: … (nel frattempo il menu è cambiato)» è falso, e la domanda si perde

- `P6e`:
  1. `svuota i primi` → «Nel Menu Giorno o nel Menu Cena?»
  2. 🎤 `togli la caprese e la bruschetta a 7 e mandami il menu cena` → piano + «(Ho un’altra domanda in sospeso)».
  3. `sì` → il piano è eseguito, poi: «Non ho fatto: «Svuoto i *Primi* del *Menu Cena* (quello di cui parliamo) (al sì ti chiedo conferma)» (nel frattempo il menu è cambiato): se serve, riscrivimela.»
  4. `cena` → PDF della Cena.
- `Q5`:
  1. `svuota i primi, togli la tagliata, mandami il menu`
  2. `mandami il menu giorno` → la domanda «quale Menu svuoto» va in coda.
  3. `cena` → «Non ho fatto: «Svuoto i *Primi* del *Menu Giorno* (quello di cui parliamo)…» (nel frattempo il menu è cambiato)».
- Il titolare **non ha mai scelto** né la Cena né il Giorno, e il menu non è cambiato.
- **Cosa dovrebbe fare:** riproporre la domanda «Nel Menu Giorno o nel Menu Cena?».
- **Causa:** `bot-v3/engine.ts:75`. `inherited()` imposta `at:snap.now`, cioè il turno che SCAVALCA la domanda, non quello in cui è stata posta. In `activate` (`:122`) il filtro A22 `history.filter(h=>h.at<q.at)` include quindi il messaggio del titolare del turno corrente, salvato a `now-1` dal route. Il v2 risolve il Menu da quella cronologia («mandami il menu cena» o «giorno»), il rigioco trova azioni e la domanda «non vale più».
- **Correzione:** in `inherited()` usare l'istante della domanda. Si può passare `saved.at` nello snapshot (per esempio `snap.stateAt`), oppure prendere l'`at` dell'ultima riga `bot` della cronologia. In `activate`, per le domande ereditate, filtrare `h.at<q.at-1`.
- **Rischio:** basso. Tocca solo il rigioco delle domande ereditate.

### A8. Una risposta non capita a una domanda della coda la fa cadere in silenzio e la coda passa avanti; la risposta dopo finisce altrove

`Q4`:
1. `svuota i primi, togli la tagliata, mandami il menu` → «Una domanda (1 di 2): … Nel Menu Giorno o nel Menu Cena?»
2. `carbonara` → `*Non ho capito*` + «Riprendo: Tolgo *Tagliata*. Quale *Tagliata* tolgo?»
3. `cena` → **PDF della Cena**; la domanda sulla Tagliata cade.
4. `1` → «Non ho capito».

Lo stesso con `7` (`Q4b`), con il messaggio vuoto (`D3i`) e con `Q8b`/`Q15`.

- **Cosa dovrebbe fare:** «Non ho capito» deve **ripetere la stessa domanda**: nel v2, una domanda senza coda resta l'ultima cosa sullo schermo. Al massimo la si accoda dicendolo: «La domanda su svuotare i Primi la lascio: riscrivimela se serve».
- **Causa:**
  - Il v2 fa decadere `ask_menu`/`ask_dish` davanti a `other` (`bot-v2/engine.ts:936`, `stepInner(prev,…)`).
  - Nel v3, `resumePending` (`bot-v3/engine.ts:479-486`) trova lo stato libero e attiva subito la domanda successiva. La caduta della prima non viene annunciata. `fold` con un pezzo solo (`:134`) non accoda mai.
- **Correzione:** in `resumePending`, se lo stato prima del turno era una domanda `DECAY` e `r` non ha azioni, PDF o `undo`, ed è «non capito» (`other`/`noEffect`), rimettere quella domanda: niente `activate` della successiva e `pending` invariato. In alternativa, annunciare la caduta con `R3.expiredQuestion`-like («Lascio la domanda su …»).
- **Rischio:** medio. Va riprovato con fuzz 2 e con le prove `_rev3` sulla coda.

### A9. «annulla» con una coda aperta ha tre comportamenti diversi; con una scrittura recente butta via tutta la coda in silenzio

- `E2`:
  1. `svuota i primi, togli la tagliata, togli le scaloppine` → coda «1 di 3».
  2. `cena` → Primi della Cena svuotati + «Una domanda (1 di 2): Quale Tagliata tolgo?»
  3. `annulla` → **«Annullato» dei Primi della Cena** (tornano online); spariscono **tutte e due** le domande (Tagliata e Scaloppine).
  4. `1` → «Non ho capito».
- `E2b`: lo stesso, ma `no` invece di `cena`. Poi `annulla` → «Lascio stare» + «Riprendo: Tolgo *Scaloppine*»: qui la coda continua.
- `E7b`: piano sopra la coda. `annulla` → «Lascio stare… Se vuoi tornare indietro sull’ultima modifica scrivi di nuovo *annulla*» e la coda continua.
- `Q6b`, `E5b`: «annulla» detto alla domanda «Quale Tagliata?» o «Quale Insalata mista?» annulla la scrittura precedente (svuota, prezzo della Bruschetta).
- **Cosa dovrebbe fare:** una regola sola, quella del piano. Con una domanda aperta, «annulla» = «lascio stare la domanda»; l'ultima scrittura si annulla con un secondo «annulla», come dice già `UNDO_AFTER_PLAN`. In ogni caso la coda non si butta senza dirlo.
- **Causa:**
  - `bot-v2/engine.ts:912-916`: «annulla» con una domanda aperta e una scrittura recente = annulla la scrittura (scelta 04/11, pensata per il v2 senza coda).
  - `bot-v3/engine.ts:481`: `if(r.undo)return{...r,pending:[]}`.
  - `answerPlan` (`:316`) invece lascia stare.
- **Correzione minima:**
  - nel v3, con stato `isAsk` e `UNDO_ANY` sul messaggio intero, rispondere `fixed(R.join([R.NO_CHANGE+"…", R3.UNDO_AFTER_PLAN]), IDLE)` e far ripartire la coda;
  - a `:481` non svuotare `pending`, oppure dirlo: «Lascio stare anche le N domande che avevo in sospeso».
- **Rischio:** medio. Cambia la scelta v2 del 04/11 solo nel v3; da confermare con Manuel.

### A10. Doppio invio di «elimina il menu X»: alla seconda volta il Menu intero viene eliminato senza la scelta svuota/elimina

`D1`/`E18`:
1. `elimina il menu giorno` → «Vuoi *svuotare* il *Menu Giorno* o *eliminarlo* definitivamente? … Rispondi *svuota* oppure *elimina*.»
2. `elimina il menu giorno` (stesso testo, rimandato) → `*Menu Giorno eliminato* Ho eliminato il Menu intero: 3 sottomenu e 6 piatti.`

- Chi rimanda lo stesso messaggio, perché il bot «non risponde» o per un doppio tocco, cancella il Menu. L'«annulla» funziona entro 10 minuti.
- **Cosa dovrebbe fare:** un messaggio identico alla richiesta che ha aperto la domanda è un doppione: si ripete la domanda.
- **Causa:** il v2 legge `elimina` nel testo come risposta alla modalità `delete_menu` (`parkedMode`). `bot-v3/engine.ts:389` filtra solo `number/all`.
- **Correzione:** in `rulesTurn`, se `st.kind==='ask_menu' && parkedMode(st)==='delete_menu'` e il testo, letto da stato vuoto, dà lo stesso `delete_menu` sullo stesso Menu, restituire `fixed('',st,snap)` (ripete la domanda). Rispondono solo «elimina»/«svuota» brevi.
- **Rischio:** basso.

### A11. Doppio invio di un elenco con prezzi in un Menu alla carta: crea piatti doppi

- `D1` «nei dolci metti tiramisù a 5»: due volte di fila danno due *Tiramisù* a 5 € nei Dolci.
- `E19b`: lo stesso con Tiramisù e Panna cotta. Il secondo messaggio risponde «*Menu Alla carta aggiornato*» come la prima volta.
- Nel Menu a prezzo fisso lo stesso doppione viene riconosciuto («*Già in carta*», `E19`).
- **Cosa dovrebbe fare:** «*Tiramisù* è già nei Dolci a 5 €: non ho cambiato niente», come per il Menu fisso.
- **Causa:** v2 (`findExisting`/elenco alla carta): un nome esatto già presente nello stesso sottomenu, con lo stesso prezzo, viene creato di nuovo. Il motore v3 lo eredita.
- **Correzione:** nella costruzione dell'elenco, saltare il piatto con nome esatto (`sameName`) già presente nello stesso sottomenu e dirlo con il testo che già esiste per il Menu fisso.
- **Rischio:** basso-medio, perché è codice v2. Un piatto che il titolare vuole davvero doppio è improbabile.

---

## MEDI

- **M1. Col piano aperto, una domanda o una cortesia butta via il piano.** Messaggi: `quanto costa la caprese?`, `c'è la caprese?`, `aspetta`, `👍`, `grazie`, `ciao`, `no aspetta`, vuoto (`P1`).
  - Risposta: «Lascio stare quello che ti avevo elencato (non l’ho fatto).» seguita dalla risposta alla domanda o da «Non ho capito».
  - «aspetta» e «👍» sono i casi peggiori. Per chi scrive su WhatsApp 👍 vuol dire «sì».
  - Correzione: in `withPlanOpen` (`bot-v3/engine.ts:224`):
    - per `ask_info`, `CHIT`, `WAIT` ed emoji rispondere e **ripetere il piano** (`fixed(reply, state)`);
    - leggere «👍/👌» come «sì» solo se è l'unico contenuto del messaggio.
- **M2. Le conferme parziali non esistono, e diversi «sì» comuni dipendono da Haiku.**
  - «solo la 2», «la 3 no», «fai solo il primo», «sì tranne la 3», «sì ma senza pdf» → piano buttato + «Non ho capito», quando Haiku non c'è o sbaglia.
  - «sì fallo», «sì tutto», «sì a tutto» non sono letti dalle regole: «ok fallo», «sì vai», «sì grazie» sì (`E22*`). Con Haiku spento il piano cade.
  - Correzione:
    - aggiungere `fallo|tutto|a tutto` ai «sì» delle regole in `answerPlan` (`:318-319`);
    - per «solo la N» / «la N no» / «tranne la N» rifare il piano coi passi rimasti e chiedere di nuovo «sì» (niente scrittura diretta).
- **M3. Promessa falsa «(al sì ti chiedo conferma)» sugli svuota.**
  - `E4`: piano «1. Svuoto i *Primi* del *Menu Cena* (al sì ti chiedo conferma)». Al «sì» svuota subito, senza nessuna domanda.
  - Nel «Riprendo» della coda (`Q3`, `Q10`, `P6e`) compare «Svuoto i *Primi* del Menu da dirmi (ti chiedo quale) (al sì ti chiedo conferma)»: doppie parentesi, e la conferma non arriva mai (dopo «cena» svuota direttamente).
  - Causa: `bot-v3/replies.ts:138` (`clearHasItems`).
  - Correzione: dire «(svuoto i N piatti)» oppure togliere la frase. Nel «Riprendo» usare la descrizione senza le note del piano.
- **M4. Numerazione della coda incoerente.** `Q10`:
  1. `svuota i primi, togli la tagliata`
  2. `togli le scaloppine, mandami il menu` → «Una domanda (1 di 2): …» + «(Ho altre 2 domande in sospeso)». Le domande aperte sono 3.
  - Causa: `bot-v3/engine.ts:188` conta solo le domande di questo turno (`total=pending.length`); `resumePending` (`:482`) aggiunge `older` solo nel testo «Ho altre N».
  - Correzione: passare `older.length` a `fold`, oppure correggere «(1 di N)» in `resumePending` anche quando lo stato non è libero (oggi si fa solo nel ramo `FREE`, `:485`).
- **M5. La scadenza della domanda viva non viene detta.** Si dicono solo quella della coda (A16) e quella del piano (A23).
  - `ask_price` + 11 min + `5` → «Non ho capito» (`C4e`).
  - `ask_create` + 11 min + `2` → «Non ho capito» (`C2f`).
  - `ask_confirm` (crea menu) + 11 min + `sì` → «Non c’è niente da confermare» (`C2l`).
  - foto senza titolo + 11 min + `giorno` → «Non ho capito» (`F2c`).
  - `ask_menu` + 11 min + `cena` → PDF della Cena (`Q7`).
  - Correzione: nel route, se `saved.state` era una domanda ed `expireState` la scarta, aggiungere `R3.expiredQuestion(subject)` quando il messaggio è breve (sì/no/numero/nome di Menu). Il soggetto si ricava dallo stato parcheggiato.
- **M6. In `ask_create(kind)`, «4» (fuori dalle 3 opzioni) diventa un Menu a prezzo unico di 4 €** (`C1h`): il bot passa alla domanda sui sottomenu. Anche «la prima» diventa il sottomenu «Prima» (sonda sulle regole). Correzione nel lettore v2: con `stage==='kind'`, un numero intero fra 4 e 9 senza «€/euro» → ripetere la domanda.
- **M7. Testo interno mostrato al titolare.** `C2`: `crea il menu di natale`, poi `2 e togli la caprese` → «Per «create_menu»: Va bene? …». Causa: `bot-v3/replies.ts:158` (`describeIntent`, `default: cap(i.kind)`) e `subjectOf` (`:51`). Correzione: aggiungere `case 'create_menu'` («creare il *Menu di Natale*»).
- **M8. Foto in sospeso + un'altra domanda aperta: due domande insieme, una cade in silenzio.**
  - `F4c`: `crea il menu di natale`, 📷 senza titolo («Per quale Menu è?»), `2` → `2` risponde a `ask_create` e il foglio sparisce senza dirlo.
  - `F6c`: 📷 + `giorno e mandami il menu giorno` → foglio perso, e la risposta dice «La parte «mandami il menu giorno» non l’ho capita» (falso: è il pezzo «giorno» che le regole non leggono).
  - Correzione: con una domanda del motore aperta, la foto senza Menu chiede «prima rispondi a …» oppure aspetta; nel secondo caso, `photoAnswerMenu` sul primo pezzo del segmentatore.
- **M9. Foglio col titolo + «giorno»: il Menu viene riscritto per intero, ma la risposta non dice cosa è sparito.** `F1 … «giorno»`:
  - Menu Giorno: Secondi (3) e Contorni (3) eliminati, Primi = Lasagne, Tortellini.
  - La risposta mostra solo «*Primi* • Lasagne • Tortellini in brodo».
  - Con il foglio senza titolo si dice «Non ho toccato *Secondi* e *Contorni*».
  - Correzione: in modalità `whole` aggiungere «Ho tolto i piatti che non erano sul foglio: *Secondi* (3), *Contorni* (3)».
- **M10. Il sottomenu appena svuotato (`names_ctx`) si perde dopo un piano.** `E6`:
  1. `svuota i primi del menu cena` → «Ora scrivimi i piatti nuovi»
  2. 🎤 piano
  3. `sì`
  4. `carbonara, amatriciana` → «Non ho capito».
  - Il piano teneva `prev=names_ctx`, ma i suoi passi su altri Menu lo chiudono.
  - Correzione: se i passi del piano non toccano quel Menu, rimettere `names_ctx` dopo il «sì».
- **M11. Un piano sopra la coda cambia l'ordine delle domande.** `E7`: la domanda viva (svuota) finisce **in fondo**, dopo Tagliata e Scaloppine. Causa: `plan()` (`:300`) mette `inh` in `pending`; `resumePending` lo concatena dopo `older`. Correzione: `inh` in testa.
- **M12. Contesto del PDF del piano usato per «no erano i secondi di carne».** `E11b`:
  1. 🎤 `nei dolci metti tiramisù a 5 e mandami il menu cena`
  2. `sì`
  3. `no erano i secondi di carne` → proposta «Tolgo: [i 4 Secondi della Cena] / Nei *Secondi* del *Menu Cena* metto: • Carne».
  - Un «sì» cancellerebbe 4 piatti.
  - Il Menu di contesto è quello del PDF, l'ultimo passo, non quello dei piatti appena scritti.
  - Correzione: dopo un piano, il contesto deve essere il Menu dell'ultima **scrittura**, non del PDF. Nel v2, `move_recent` deve preferire il Menu di `recent.created`.
- **M13. ask_dish + «la prima, poi togli la caprese» (`C6b`).** Le regole non leggono «la prima» in un pezzo; con Haiku spento la risposta dice «La parte «togli la caprese» non l’ho capita» (falso).

## BASSI

- **L1.** Piano scaduto + «sì» dà due blocchi di seguito: «*Non ho fatto niente* … scadute» e «*Non c’è niente da confermare*» (`P3`). Con «ok» si aggiunge «Prego!». In `E7` i paragrafi diventano 5 (piano + 3 domande scadute).
- **L2.** Oltre i 60 minuti la riga non esiste più. «sì» → «Non c’è niente da confermare», senza nessuna parola sul piano (`P3` 61 minuti).
- **L3.** Dopo «elimina il menu» o l'annullamento del Menu creato dal foglio, `ctxMenuId` resta l'id di un Menu che non c'è più (`D1`, `E18`, `F4f`).
- **L4.** «la caprese a 12» ripetuto → «*Prezzo cambiato*» anche se non è cambiato niente (vedi A3).
- **L5.** «togli la caprese» ripetuto → «*caprese* non c’è nel menu»; meglio «l’ho già tolta 1 minuto fa».
- **L6.** «annulla» dopo il Menu creato dal foglio (`F4f`) elenca i piatti tolti ma non dice che è sparito il *Menu di Natale*.
- **L7.** Piano con due «togli» + «rimettila» → «Non ho capito»; meglio chiedere «La *Caprese* o la *Bruschetta*?» (`E10`).
- **L8.** Lo stesso piano vocale mandato due volte → «Lascio stare quello che ti avevo elencato» seguito dallo stesso piano (`D2`).
- **L9.** Un vocale con un pezzo senza effetto (piatto già tolto) manda tutto al modello. Se il modello cade: «Le parti «togli la caprese», «la bruschetta a 7» e «mandami il menu cena» non le ho capite» (`X2f`).

---

## Cosa funziona bene

- **Piano.**
  - Tutti i «sì» puliti («sì», «si», «Sì!», «ok», «ok grazie», «va bene», «certo», «esatto», «perfetto», «sì sì», «vai», «procedi», «confermo», «ok fallo», «sì vai», «sì grazie») eseguono il piano una volta sola.
  - Il secondo «sì» → «Non c’è niente da confermare».
  - «no», «no grazie», «sì anzi no», «annulla», «annulla tutto» lasciano stare senza scrivere.
  - «1», «tutti», «insieme» → «Qui mi serve solo sì o no» col piano ripetuto.
  - «sì, e mandami anche il menu giorno» → piano + PDF; «no, mandami il menu giorno» → scarta + PDF.
  - «sì e togli …» a voce → piano esteso da confermare.
- **Scadenze.**
  - Piano: a 9 minuti vale, a 11 o 31 minuti non scrive e lo dice.
  - Proposta: a 29 minuti vale, a 31 minuti «La proposta di prima è scaduta».
  - Domande in coda scadute: dette una per una.
- **Sotto il piano.** Proposta, `ask_price`, `ask_dish`, `ask_confirm` (crea menu, prezzo opzione) tornano dopo il «sì» o il «no» col loro testo («Riprendo: …»), e un «sì» successivo li esegue.
- **Coda.**
  - Il percorso «giusto» (risposte in ordine) arriva sempre a riposo.
  - «sì» a una domanda della coda la ripete.
  - Le domande chiuse «di fatto» escono (`E15`: «togli la scaloppine al marsala» poi la coda va avanti).
  - Un doppione della stessa domanda non si duplica (`E14`).
  - Le domande scadute in coda vengono annunciate.
- **«annulla» dopo il piano.** Un «annulla» riporta indietro tutto il piano (una transazione), il secondo «annulla» la scrittura prima (`P4e`); oltre i 10 minuti dice «Non posso annullare».
- **Dashboard in mezzo.** Un piatto nascosto o un prezzo cambiato dalla dashboard non rompe il piano: si scrive ciò che era stato annunciato (`E13`).
- **Foto.**
  - «nuovo», «natale», «crea il menu natale/delle feste» creano il Menu col foglio, anche con la domanda a numeri (`F4`, `F4b`).
  - «giorno»/«cena» scrivono il foglio; «ripristina il menu di prima» e «annulla» riportano indietro.
  - Con una proposta aperta si dice «La proposta di prima è annullata».
  - «nuovo» dopo 10 minuti → «La foto di prima è scaduta».
- **Idempotenza.**
  - «svuota» ripetuto → «Niente da svuotare»; elenco ripetuto nel Menu fisso → «Già in carta».
  - «sì» dopo un elenco → «È già scritto»; «crea il menu» ripetuto → la stessa domanda.

## Quanto manca alla perfezione

**Sul ciclo di vita, circa il 75-80%.** Il percorso felice è solido: piano, coda in ordine, scadenze del piano, «annulla» intero, ritorno delle domande sotto il piano. I difetti sono quasi tutti **ai bordi fra due meccanismi**:

- v3 ↔ codice v2 condiviso: foto (A4), `snap.voice` (A1), `lastPrice` (A2), pila «annulla» (A3), «rimetti» = annulla (B1);
- coda ↔ domande del v2 che decadono: A5, A7, A8, A9;
- doppio invio di comandi che aprono una domanda: A10, A11.

Stima del lavoro:

| Gruppo | Righe | Stima | Note |
|---|---:|---|---|
| A1, A2, A3 | 15–25 | mezza giornata | copia dal v2 |
| B1, A5, A6, A7, A10 | 40–60 | 1 giorno | ognuno con un caso del banco come prova |
| A8, A9 | — | 1 giorno + decisione | chiedono una scelta di comportamento (cosa fa «annulla» con una domanda aperta; se «non ho capito» ripete la domanda) |
| A4, A11 | — | 1 giorno | codice condiviso col v2; da rilasciare con le prove v2 |
| Medi M1–M13 | — | 1–2 giorni | in gran parte testi e piccole regole |

In tutto **4–5 giorni di lavoro concentrato** per chiudere bloccante e alti con prove. Poi conviene **un giro di banco con Haiku vero**: qui il lettore finto «non capisce», quindi le risposte per i messaggi liberi («sì fallo», «solo la 2») sono il caso peggiore, non quello tipico.
