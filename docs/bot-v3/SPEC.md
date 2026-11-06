# Bot titolare — motore v3 (capitolato): più richieste in un messaggio

Decisione Manuel 02/11/2026 (Brain `decisioni/2026-11-02-takomenu-tutti-su-v2-sviluppo-v3-richieste-multiple.md`): tutti i locali sul v2; il v3 nasce
dal v2 e aggiunge la comprensione di **più richieste nello stesso messaggio**, «rimanendo sempre coerente e chiedendo se non capisce qualcosa».
Livello di riferimento: la chat AI di Menumal, che capisce richieste multiple. Il capitolato v2 (`docs/bot-v2/SPEC.md` §1–7) resta valido per intero:
il v3 lo eredita, non lo sostituisce.

## 0. Cosa cambia in una riga
v2: messaggio → UN `Intent` → `step()`. v3: messaggio → **piano** = `Intent[]` ordinato → `step()` in sequenza nello stesso turno → UNA risposta.
Piano di un elemento = percorso v2 identico: i 674 casi del corpus v2 sono il primo capitolato del v3 e devono restare verdi senza modifiche.

## 1. Principi aggiunti (oltre ai §1.1–1.11 del v2)
12. **Un piano, non più strade.** Il lettore produce un piano ordinato (max 6 passi). Oltre 6 → «Mandamelo in due messaggi» (nessuna azione).
13. **Prima il segmentatore deterministico.** Taglio su `;`, a capo, «poi», «inoltre», «e poi», «e mandami/stampa», cambio di verbo di comando. Ogni pezzo passa
    dal lettore v2 (regole → Haiku). Se tutti i pezzi sono letti dalle regole, Haiku non entra.
14. **Haiku: una chiamata, schema `{steps: Intent[]}`.** Stesso schema `Intent` del v2 ripetuto, `confidence` per passo (≥ 0.8, altrimenti domanda), budget come oggi (8 s).
    Mai N chiamate per N pezzi.
15. **Esecuzione a piega.** `plan(state, intents[], snapshot, lexicon)` chiama `step()` passo per passo; stato e snapshot si aggiornano in memoria fra un passo
    e l'altro (le azioni del passo i sono visibili al passo i+1). Scritture in UNA transazione (quella del webhook). Risposta UNICA dallo stato finale:
    un solo «*Menu X aggiornato*» (più blocchi, anche di Menu diversi), poi le righe di lettura (PDF, «c'è…»), poi la domanda in sospeso.
16. **Coda di domande, una alla volta.** I passi certi scrivono; i passi che producono una domanda (`ask_*`, dubbi, proposta) entrano in `State.pending[]` in
    ordine. Risposta: «Fatto: … Una domanda (1 di 2): …». La risposta valida chiude la domanda e passa alla successiva; un comando nuovo non spegne la coda
    (§7.22 v2). Chiude anche il limite noto v2 «due domande nello stesso messaggio, una si perde».
17. **Tutto o niente quando legge il modello.** Se anche UN passo del piano ha `source:'haiku'`, l'intero piano diventa una proposta numerata
    («Ho capito così: 1… 2… 3… *Non ho ancora scritto niente*. Rispondi *sì*») con un solo «sì». Conserva §7.25 v2 (niente scritture dirette da Haiku).
    Vocali misti → sempre proposta (la trascrizione non ha punteggiatura: il segmentatore non basta).
18. **Conflitti nello stesso messaggio → domanda.** Stesso piatto tolto e inserito, prezzo dato due volte, stesso sottomenu sostituito due volte: mai l'ipotesi,
    una domanda con le due letture. Stesso piatto ripetuto uguale → dedup silenzioso.
19. **`undo` dentro un piano** → mai eseguito: «Annullo cosa? Scrivi *annulla* da solo.». `annulla` da solo resta com'è (§1.8 v2).
20. **Coerenza come proprietà, non come speranza.** Per ogni coppia di casi del corpus eseguibili in sequenza, «A e B» in un messaggio deve dare lo stesso menu
    finale e le stesse domande di «A» poi «B» in due messaggi. Test di proprietà generato dal corpus v2 + corpus nuovo `tests/bot-v3/corpus/multi.json`.

## 2. Stato
`State` del v2 + `pending: {intent:Intent, asked:State}[]` (domande in coda, ordine del messaggio) + `planId` (per «annulla» sull'intero piano: un «annulla»
disfa tutte le scritture di quel turno, come una scrittura sola).

## 3. Lettura
```
segment(text) → string[]                 deterministico; 1 pezzo = passa tutto al lettore v2
readPlan(text, state, snap) → Intent[]   per pezzo: reader v2 (regole) → se null, raccolta dei pezzi non letti → UNA chiamata Haiku {steps}
```
Regole del segmentatore: un pezzo senza verbo di comando si attacca al pezzo prima (continuazione di elenco); «e» fra nomi di cibo NON taglia
(`dish-split` decide); «e» prima di un verbo di comando taglia. Esempi nel corpus `multi.json`.

## 4. Esecuzione
```
plan(state, intents, snap, lex) → {actions, reply, state', learn}
```
- fold su `step()`; dopo ogni passo `snap = apply(snap, actions_i)` (in memoria, stesso validatore `applyActions`).
- passo con domanda → `pending.push`, si continua col passo dopo (i passi dopo vedono lo snapshot senza quella scrittura).
- se un passo è `source:'haiku'` → si ferma la piega, tutto diventa `propose` numerata (§1.17).
- risposta: blocchi scritti + letture + prima domanda di `pending` (con «1 di N»).

## 5. Moduli (copia del v2, nessun file del v2 toccato)
```
apps/server/src/bot-v3/segment.ts   segmentatore deterministico
apps/server/src/bot-v3/reader.ts    readPlan (riusa reader v2 per pezzo) + schema Haiku {steps}
apps/server/src/bot-v3/engine.ts    plan() a piega su step() del v2 + pending
apps/server/src/bot-v3/replies.ts   risposte composte («Fatto: …», «Una domanda (1 di 2)», proposta numerata, «Mandamelo in due messaggi»)
apps/server/src/bot-v3/route.ts     aggancio: botEngineOf(settings)==='v3' → v3Turn (un solo aggancio in routes/twilio-menu.ts)
tests/bot-v3/corpus/multi.json      casi misti (frasi vere di Luisa + costruiti), tests/bot-v3/property.test.ts (A+B == A,B)
docs/bot-v3/SPEC.md, STATO.md
```
Vincoli come v2: bundle edge (no `node:*`), `pnpm exec tsc --noEmit -p apps/server` pulito, niente scritture su DB remoti, niente deploy, niente commit
dagli agenti.

## 6. Accettazione (prima di accendere v3 anche solo sul QA)
1. Corpus v2 674/674 attraverso `v3Turn` (piano di un elemento = v2).
2. `multi.json` 100% + test di proprietà A+B == A,B senza eccezioni non documentate.
3. Suite completa senza rossi nuovi.
4. Dal vivo sul QA (modello vero): frasi miste vere + «da rincoglionito»; latenza Haiku misurata (attesa +0,5–1 s rispetto al v2, da verificare).
5. Due revisioni indipendenti del motore.
6. Accensione: `settings.botEngine='v3'` prima QA, poi un locale pilota scelto da Manuel; ritorno al v2 togliendo/ripristinando la chiave.

## 6b. Stato dell'accettazione (02/11 notte)
- Corpus v2 (675 casi) attraverso `v3Turn`: **675/675** senza toccare un caso. Corpus misto `tests/bot-v3/corpus/multi.json`: 62/62 (14 del banco + 48 dalle
  revisioni). Proprietà §1.20: 40/40. Segmentatore: 6/6. `tsc` pulito. Suite completa: nessun rosso nuovo rispetto alla base (confronto nome per nome).
- **Diciotto revisioni indipendenti fatte** (02–03/11): 17 + 14 + 8 + 9 + 7 + 3 + 3 + 2 + 3 + 1 + 2 + 2 + 1 + 3 + 3 + 1 + 2 = 81 difetti (8 identici al v2
  in produzione), tutti riprodotti o verificati, tutti corretti lato v3 e fissati nel corpus (`V3R-1…101`). Criterio di uscita: nessun difetto PROPRIO del
  v3 di tipo scrittura non vista / richiesta persa / turno in errore; i difetti identici al v2 in produzione si segnalano e si correggono a parte. Quinta e sesta hanno giudicato «non ancora» per scritture non viste intorno al piano da confermare: dalla sesta il piano è una
  domanda sì/no e qualunque altro messaggio lo lascia cadere (vedi §6c). Criterio di accensione sul locale di prova: un giro di revisione senza
  scritture non viste, richieste perse o turni in errore. Settimo giro in corso.
- Confronto v2 ↔ v3 sugli stessi casi (`tests/bot-v3/stats.test.ts`, `BOT_V3_STATS=1`):

| motore | gruppo | casi superati | messaggi | passati al modello | ms per messaggio |
|---|---|---|---|---|---|
| v2 | corpus v2 (675) | 675/675 (100%) | 1598 | 105 (7%) | 4.9 |
| v2 | casi misti v3 (62) | 10/62 (16%) | 123 | 29 (24%) | 20.4 |
| v3 | corpus v2 (675) | 675/675 (100%) | 1598 | 106 (7%) | 4.6 |
| v3 | casi misti v3 (62) | 62/62 (100%) | 123 | 12 (10%) | 30.6 |

| motore | coppie «A e B» con lo stesso menu finale di «A» poi «B» |
|---|---|
| v2 | 0/40 (0%) |
| v3 | 40/40 (100%) |

| verso Haiku | v2 | v3 |
|---|---|---|
| regole fisse (caratteri) | 4558 | 5744 |
| schema JSON (caratteri) | 1517 | 1690 |
| max_tokens risposta | 400 | 2000 |

- Banco esplorativo `tests/bot-v3/explore.test.ts` (`BOT_V3_EXPLORE=1`): frasi miste realistiche lette a occhio; da lì sono venuti 4 difetti del primo giro.
- **Manca il modello vero**: in locale non c'è una chiave Anthropic (`ANTHROPIC_API_KEY` assente dall'env del repo); il lettore a piano è provato solo col
  lettore finto. Prima del QA serve un banco col modello vero: o una chiave locale, o il rilascio sul QA.

## 6c. Precisazioni emerse dal corpus e dalle revisioni
- **L'intero vince sui pezzi** quando una sola scheda copre tutta la frase: sostituzioni («togli X e metti Y»), prezzi, spostamenti, «elimina il menu»
  sempre; elenchi e svuota solo se anche i pezzi sono elenchi/svuota («svuota i contorni e inserisci A, B» resta la sostituzione del sottomenu di v2 §7.5,
  con la proposta «Tolgo …» se il sottomenu ha piatti: eccezione documentata alla proprietà §1.20, scelta per sicurezza).
- **Un pezzo che non fa niente = taglio sbagliato.** Se un pezzo letto dalle regole non scrive, non manda PDF e non apre una domanda («mandorle a 6» in
  «torta di ricotta e mandorle a 6»), il piano dei pezzi decade. Allora l'intero vale solo se «vince» davvero; altrimenti decide Haiku: MAI la lettura
  greedy del v2 che perderebbe una richiesta («togli la lasagna e mandami il menu» → solo PDF) né la risposta di cortesia («ok perfetto, adesso togli…»).
- **A capo, «;» e punto** tagliano SOLO se il pezzo dopo comincia una richiesta: un elenco «un piatto per riga» (RL15) resta intero e va al v2.
- **«è» non è «e»**; e la «e» nuda NON taglia davanti a «è finito/sono finite» («pasta e fagioli è finita» è un piatto solo): lì servono virgola, «poi», a capo.
- **Cortesia davanti al comando** («Ciao, togli…», «ok, mandami…», «va bene, poi togli…»): il pezzo di sola cortesia si salta SEMPRE, anche con una
  proposta aperta (il v2 leggerebbe «ok»/«va bene» come «sì»: nel v3 il «sì» a una proposta è solo esplicito).
- **Coda delle domande (§1.16)**: una domanda alla volta, nell'ORDINE del messaggio («Una domanda (1 di 2): …»); le altre aspettano (il bot lo dice:
  «Ho un'altra domanda in sospeso») e ogni voce scade a 10 minuti da quando è stata posta. In coda va la RICHIESTA, non il testo: quando torna si rigioca
  sullo snapshot di adesso (opzioni fresche; se l'ambiguità è sparita si fa direttamente), sopra la proposta/sottomenu che c'è in quel momento.
  Vale anche per le domande che il v2 fa sopravvivere da solo (prezzo, sottomenu, prezzo dell'opzione) quando un passo dopo apre un'ALTRA domanda, e per
  la domanda ereditata dal turno prima scavalcata da «ok, mandami…». **Una domanda che torna dalla coda non scrive MAI** (§1.20): il rigioco è a secco, col
  Menu di contesto di quando fu posta, e serve solo a rifare il testo con le opzioni di adesso; se darebbe un'azione (l'ambiguità è sparita) o un PDF,
  vale lo stato salvato com'era. Un passo che ha scritto non si rigioca (in coda va solo la sua domanda). Dopo «annulla» la coda aspetta il turno dopo. Una domanda è «chiusa» da un passo se la scheda è una risposta, oppure se il v2 l'ha
  usata per chiuderla (il Menu nominato in «svuota i contorni del menu cena» risponde a «Giorno o Cena?» e fa anche lo svuota in sospeso: semantica v2,
  tenuta). Eccezione all'ordine: con una proposta sotto resta viva l'ultima domanda (il suo testo porta la proposta ripetuta), le altre aspettano.
- **Stesso piatto, due cose diverse nello stesso messaggio** (prezzo, disponibilità), oppure un piatto eliminato da un passo e toccato/ricreato/nominato da
  un passo dopo («togli la bruschetta, la bruschetta è finita», «la caprese a 12, togli la caprese»): domanda, niente scritto (§1.18). Due passi uguali: vale l'ultimo.
- **L'intero vince sui pezzi solo se copre DAVVERO la frase**: mai se un pezzo è PDF/domanda di lettura; sostituzione ⇐ pezzi togli/metti; «elimina il
  menu» ⇐ pezzi elimina/svuota dello stesso Menu; elenchi/svuota ⇐ pezzi elenchi/svuota dello STESSO Menu (due Menu = due passi); e solo se l'intero fa
  qualcosa («elimina il menu giorno e mandami il menu cena» non elimina la Cena) e se i suoi nomi coprono ogni nome letto dai pezzi («torta di mele a 5
  e metti la panna cotta a 4» non può perdere la torta; una sostituzione con `out:["nei dolci"]` non vince).
- **Piano numerato (§1.17) = una domanda sì/no.** Ogni passo dice il Menu solo dove conta (svuota, elenchi, PDF, elimina), risolto dal contesto o ereditato
  dal passo prima. «sì» fa tutto; «sì, e mandami il menu» = piano poi il resto; «no» / «no, mandami il menu» = piano scartato (anche la proposta sotto), poi
  il resto; «sì ma…», «sì però…», «sì non…», «sì solo…» NON sono un sì; «sì anzi no» = no. **Qualunque altro messaggio lascia cadere il piano** (il bot dice
  «Lascio stare quello che ti avevo elencato») ed è trattato come messaggio nuovo: mai un piano che resta aperto dietro altri comandi (sesta revisione:
  ogni variante finiva per scrivere qualcosa di non confermato). «annulla» col piano aperto = piano scartato e basta (per l'ultima modifica si riscrive
  «annulla»). Da un VOCALE, «sì e togli anche X» o «no, togli X e Y» → piano nuovo da confermare, mai scritture dirette. Un «sì, e …» letto da Haiku col
  piano aperto = piano esteso da confermare (i passi nuovi vengono dal modello); un «no, …» = piano scartato e il resto come piano. Haiku sa che c'è un
  piano aperto. Un piano scaduto (10 min) porta via anche ciò che teneva sotto; una domanda aperta che il piano scavalca va in coda e torna dopo; il piano
  tiene sotto proposta, sottomenu appena svuotato e domande su prezzo/sottomenu.
- **PDF con una domanda aperta sullo stesso Menu** (piatto nuovo senza sottomenu/prezzo): il PDF parte e il bot dice che non contiene ancora quel piatto.
- **«annulla»** lascia perdere tutto: anche le domande in coda.
- **Menu eliminato dentro un messaggio con altri pezzi**: la piega si ferma e lo dice («il resto riscrivimelo da solo»): mai azioni su un Menu che non c'è più.
- **Dentro lo stesso messaggio un pezzo non risponde mai a una domanda nata da un pezzo precedente** (il titolare non l'ha vista): si legge e gira sotto
  la domanda, che va in coda. La domanda ereditata dal turno prima invece l'ha vista: il primo pezzo le risponde («no, togli la caprese», «1 e mandami…»).
  Ma un pezzo che COMINCIA una richiesta (verbo di comando, PDF) e ha più di 2 parole è un comando, non una risposta, anche se nomina il Menu
  («mandami il menu cena e togli la caprese» con «svuotare o eliminare?» aperta: PDF, caprese tolta, domanda in coda; il lettore v2 lo prenderebbe
  per la scelta «svuota»). A «quale Menu?» una frase libera che le regole e il modello non leggono (più pezzi, un «non», più di 4 parole, un verbo di
  richiesta) non decide: si richiede. Un pezzo che non si legge ma nomina un piatto in carta non lascia vincere l'intero: decide Haiku. Quando la piega
  dei pezzi si ferma (pezzo senza effetto, «annulla»), i pezzi dopo si leggono a secco e contano per «l'intero vince» (mai uno «svuota» che inghiotte
  il resto). Un pezzo che risponde di fatto alla domanda ereditata (tocca un'opzione di «quale piatto?», stessa scheda col Menu fra le opzioni di
  «quale Menu?») la chiude. La proposta rimasta sotto una domanda resta nella risposta con «*Attenzione*: … NON li ho ancora scritti».
- **Niente resta aperto in silenzio.** Ogni risposta fissa (troppe cose, piano poco chiaro, conflitto, piano caduto) ripete ciò che resta aperto sotto
  (proposta, domanda, conferma); le note «annulla»/«piatto creato e toccato» sono fuori dalla composizione e non nascondono la domanda viva. Regola di
  controllo: una scrittura provocata da una risposta breve («sì», «ok», «1», «cena») deve corrispondere a una domanda o proposta PRESENTE nell'ultima
  risposta del bot. Unica eccezione: un PDF che chiude «quale menu ti mando?». Un numero/«insieme»/«tutti» col piano aperto → «Qui mi serve solo
  sì o no». Una domanda che torna dalla coda si rigioca a secco da stato vuoto (o dalla proposta sotto) col Menu di contesto di allora; se non dà più la
  stessa domanda, cade dicendolo («La domanda di prima non vale più»).
- **Piatto creato e toccato nello stesso messaggio**: il piano si ferma lì (il v2 non ha ancora l'id) e lo dice; dai pezzi delle regole fa decadere il piano.
- **«rimetti X» appena tolto** è «annulla» per il v2: dentro un piano non si fa (testo fisso), mai muto.
- **Vocali con più richieste**: sempre il piano numerato da confermare (§1.17), anche quando le regole lo leggerebbero tutto.
- **Risposta unica**: titolo «*Menu X aggiornato*» una volta, blocchi solo nell'ultima versione, «annulla» una volta prima delle domande, le domande dei
  passi precedenti non si ripetono (o le ha consumate un passo dopo, o sono in coda), «non ho cambiato niente» non compare accanto a una scrittura.
- **Piano di Haiku** con un passo `other` o sotto 0.8 → nessuna azione e risposta fissa. Schema senza `maxItems` (structured outputs ammette solo
  `minItems` 0/1); il tetto 6 lo applica `parsePlan`. Prompt: due righe in più sul «sì seguito da richieste» e sul messaggio senza richieste.
- **Stato salvato**: `kind:'v2'` finché non c'è nulla di solo-v3 (ritorno al v2 senza perdere proposta/contesto), `kind:'v3'` con piano aperto o coda;
  il v3 legge entrambi. La domanda sul piano scade a 10 minuti ma la proposta che teneva sotto torna (vale 30).
- Agganci: `settings.botEngine='v3'` (`owner-brain-switch.ts` accetta `'v3'` solo per locale); `routes/twilio-menu.ts` manda testo, vocale (con `voice:true`) e coda a `bot-v3/route.ts`.

- **06/11 (fuzz, banco vivo)**: testo ripulito per le regole (`tidy`: spazi doppi, «e finito» senza accento, cortesia in coda); «1,20» non taglia; «e anche/e pure»
  tagliano davanti a «è finito»; «e» nuda taglia davanti a «è finito» solo se a sinistra c'è già un comando; `other` di cortesia dal modello si salta (ogni parola
  di cortesia), «quella cosa di ieri» no; **copertura**: ogni pezzo che comincia una richiesta deve essere coperto da un passo del modello (genere o nome),
  altrimenti «La parte «…» non l’ho capita» (nota) e un solo `other` → «Non ho capito una parte»; l'intero «elenco» con Menu esplicito non vince se un pezzo
  senza Menu nomina un sottomenu che in quel Menu non c'è; «finito» poi «svuota» del sottomenu non è un conflitto (lo svuota vince).

## 7. Deciso il 06/11 (Manuel: «decidi tu … cosa è più chiaro per un ristoratore»)
- Passi di Menu diversi nello stesso messaggio: **ammessi**, un blocco per Menu («nel pranzo togli X e nella cena metti Y» è una frase normale).
- «annulla» dopo un piano confermato: **tutto il piano** (il ristoratore pensa per messaggi; un undo = quel messaggio; l'undo del v2 è per turno).
- Tetto: **6 passi**; oltre «mandamele in due messaggi», niente scritto.
- «sì» al piano numerato **scrive anche gli elenchi letti da Haiku senza seconda conferma** (`asRules`): i nomi sono già nel piano che ha letto.

## 7-bis. Storico: aperto fino al 06/11
- Passi di Menu diversi nello stesso messaggio: ammessi (un blocco per Menu) o «un Menu alla volta»? Proposta: ammessi.
- «annulla» dopo un piano: tutto il piano (proposta qui) o solo l'ultimo passo?
- Tetto dei passi: 6 (proposta).
