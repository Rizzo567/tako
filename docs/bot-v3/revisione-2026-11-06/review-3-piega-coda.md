# Revisione 3 — bot v3: piega, coda delle domande, risposta composta, route

Worktree `/Users/manuel/Projects/Tako/Tako-bot-vocali` (ramo `codex/manuel-bot-v3-1106`), menu «victoria», lettore Haiku finto («other»).
Ho provato **99 conversazioni v3** (1–5 messaggi, 9 con attesa) e **4 confronti v2** sullo stesso messaggio. I file di prova sono in
`tests/bot-v3/_rev3-{a..t}.test.ts`. Non ho toccato sorgenti, test esistenti o JSON.
Nota: nell'harness `{wait:n}` è in **minuti** (`route-harness.ts:100`, `t.wait*60000`).

Riepilogo: **1 BLOCCANTE, 6 ALTA, 3 MEDIA** + 3 scelte o comportamenti identici al v2.

---

## B1 — BLOCCANTE: la lista «Quale *Tagliata*?» arriva numerata e senza istruzione, dopo la domanda viva: un «2» scrive sulla domanda viva

**Conversazione** (`_rev3-n`)
1. `svuota i primi e la tagliata a 22`
2. `2`

**Oggi**
```
Nel *Menu Giorno* o nel *Menu Cena*?
Rispondi col nome del Menu.
Per «*Tagliata* a 22 €»:
Quale *Tagliata*?
1. *Tagliata di orata o branzino con rucola e grana* (Alla carta › Secondi di pesce)
2. *Tagliata rucola e grana* (Alla carta › Secondi di carne)
3. *Tagliata con funghi porcini e panna* (Alla carta › Secondi di carne)
```
stato `ask_menu` (svuota Primi). Poi `2` dà «*Menu Cena aggiornato* … *Eliminati:*». Il menu cambia così:
`- Menu Cena/Primi/Tagliolini cozze e pomodori ; - Gnocchi sorrentina ; - Orecchiette broccoli e pancetta`.
Stessa cosa con `togli le scaloppine e la tagliata a 22` poi `2`: viene eliminata *Scaloppine al limone*.
Con `la tagliata a 22 e svuota i primi` poi `2` la Cena viene svuotata lo stesso.

**Sequenza** (`svuota i primi` / `la tagliata a 22` / `2`): il v2 mostra «Quale Tagliata? … *Non ho cambiato niente: riscrivimi il nome intero del piatto.*», lo stato torna libero e `2` risponde «Non ho capito». Non scrive niente.
Per il ristoratore l'ultima cosa sullo schermo è una lista numerata di Tagliate: «2» vuol dire «Tagliata rucola e grana a 22». Invece si svuotano i Primi della Cena.

**Causa**
- `engine.ts:150`: la nota `infoQuestion` toglie con `.replace(/\n?\s*Non ho cambiato niente[^\n]*$/,'')` tutta la riga, compreso «riscrivimi il nome intero del piatto».
- `engine.ts:187`: le `notes` vanno in coda a `compose`, quindi dopo la domanda viva. La lista numerata «informativa» resta l'ultima cosa, mentre lo stato accetta numeri.

**Correzione minima**
- In `engine.ts:150` sostituire soltanto «Non ho cambiato niente:» e tenere «riscrivimi il nome intero del piatto».
- Mettere le note `infoQuestion` PRIMA della domanda viva: in `compose` come paragrafi non-domanda, oppure in `R.join` prima di `tail`.
- Più robusto: quando lo stato finale è `ask_menu`/`ask_dish`/`ask_pdf`/`propose`, rendere la lista di `priceWhich` a punti (•) e non numerata.

**Rischio**: V3R-121/122 (testo «Quale \*Tagliata\*» col soggetto), il fuzz 2 (atomo `la tagliata a 22`), `explore`.

---

## A1 — ALTA: una proposta scavalcata da una domanda va in coda E resta sotto la domanda. Dopo «sì» dice «Non ho fatto…», dopo «no» la riporta

**Conversazione** (`_rev3-d`, `_rev3-f`)
1. `svuota i dolci e togli la tagliata`
2. `1`
3. `sì` oppure `no`

**Oggi**
- Messaggio 1: «*Attenzione: non li ho ancora scritti* / Sono i piatti che mi hai mandato prima.», poi «Per «togliere *Tagliata*»: Quale *Tagliata* tolgo? 1…3», poi «(Ho un'altra domanda in sospeso…)». L'altra domanda è la stessa proposta.
- Messaggio 2: la Tagliata 1 viene tolta e la proposta (9 Dolci) si ripete, di nuovo con «(Ho un'altra domanda in sospeso…)».
- Messaggio 3 = `sì`: i 9 Dolci vengono eliminati, poi arriva «Non ho fatto: «Svuoto *Dolci* del Menu da dirmi (ti chiedo quale)» (nel frattempo il menu è cambiato): se serve, riscrivimela.» Il bot dice di non aver fatto quello che ha appena fatto.
- Messaggio 3 = `no`: «*Lascio stare* … Riprendo: Svuoto *Dolci* del Menu da dirmi (ti chiedo quale). Vuoi eliminare questi 9 piatti…?». La proposta rifiutata torna subito: un `sì` successivo elimina i 9 Dolci.

Lo stesso accade con `svuota i dolci e elimina il menu giorno`.

**Sequenza** (`svuota i dolci` / `togli la tagliata` / `1` / `sì|no`): «sì» elimina i Dolci senza altro testo; «no» lascia stare e basta.

**Causa**: `engine.ts:165` mette `lastProp` in `pending` quando il passo dopo apre una domanda (`r.state.kind!=='propose'`). Non controlla che la proposta sia ancora SOTTO la domanda (`prev` parcheggiato nel testo di `ask_dish`/`ask_menu`, letto da `under`). La proposta finisce così due volte nello stato.

**Correzione**: non accodare `lastProp` se `under(r.state)` è la stessa proposta (stessi `clearIds`/`lists`).

**Rischio**: casi con proposta sotto una domanda (§6c «Eccezione all'ordine»), V3R con «Attenzione», fuzz 2.

---

## A2 — ALTA: la domanda ereditata chiusa «di fatto» da un pezzo che non è il primo torna dalla coda

**Conversazione** (`_rev3-j`)
1. `togli la tagliata`
2. `togli la caprese e togli la tagliata rucola e grana`
3. `1`

**Oggi**
- Messaggio 2: Caprese e *Tagliata rucola e grana* eliminate, poi «Riprendo: Tolgo *Tagliata*. Quale *Tagliata* tolgo? 1. Tagliata di orata… 2. Tagliata con funghi porcini…».
- Messaggio 3 = `1`: elimina anche la *Tagliata di orata o branzino*.

Variante `svuota i contorni` / `togli la caprese e svuota i contorni del menu cena` / `giorno`: dopo aver svuotato i Contorni della Cena ripete «Riprendo: Svuoto *Contorni* … Nel *Menu Giorno* o nel *Menu Cena*?», e «giorno» svuota anche i Contorni del Giorno.
Variante `mandami il menu` / `togli la caprese e mandami il menu cena`: manda il PDF della Cena e richiede «Quale menu ti mando in PDF?».

**A poi B / ordine invertito**: `togli la tagliata rucola e grana e togli la caprese` (stessa richiesta, ordine inverso) chiude la domanda e basta. Il risultato dipende dall'ordine dei pezzi. Nella sequenza la domanda decade al primo comando (v2), quindi non torna mai.
Il titolare ha già scelto la Tagliata. La domanda che torna gli dice che c'è ancora da togliere «Tagliata» e lo invita a toglierne un'altra.

**Causa**
- `engine.ts:140-158`: `inheritedCmd`/`closedNow` si valuta soltanto sul pezzo in cui `lastQ===inh0 && lastQ.state===st`, cioè il primo pezzo-comando.
- Lì `pending.push(lastQ!)` (`:158`) è già avvenuto. Per i pezzi dopo, `st` è cambiato e nessuno toglie più `inh0` dalla coda.

**Correzione**: dopo ogni pezzo, se `inh0` è in `pending`, valutare lo stesso `closedNow` (opzioni di `ask_dish` toccate, stessa scheda col Menu fra le opzioni di `ask_menu`, PDF per `ask_pdf`) e toglierlo da `pending`.

**Rischio**: V3R sulle domande ereditate («mandami il menu, mandami quello di cena», «togli la tagliata rucola e grana chiude quale tagliata?»).

---

## A3 — ALTA: «svuota i dolci e svuota i primi del menu cena»: l'intero attribuisce i Dolci alla Cena e perde la richiesta

**Conversazione** (`_rev3-o`, `_rev3-p`): `svuota i dolci e svuota i primi del menu cena`. Succede anche con `, poi`.

**Oggi**: svuota i Primi della Cena (3 piatti eliminati), poi «*Sottomenu non trovato* / Nel *Menu Cena* non c'è il sottomenu *Dolci*: non ho cambiato nulla. / Ci sono: …». Il v2 dà lo stesso risultato sul messaggio unico.

**Sequenza**: `svuota i dolci` propone l'eliminazione dei 9 Dolci di *Alla carta*; `svuota i primi del menu cena` svuota la Cena e ripete la proposta; `sì` elimina i Dolci.
Nel messaggio unico la richiesta sui Dolci si perde: il bot dice «non c'è il sottomenu Dolci», che è falso, perché esiste in Alla carta. In più «non ho cambiato nulla» compare accanto a una scrittura, perché è un passo solo e `compose` non interviene.

**Causa**: `engine.ts:205` (`wholeWins`, `sectionsOk`) controlla che i sottomenu dei pezzi esistano nel Menu dell'intero solo per i pezzi `list` (`p.kind!=='list'||…`), non per i pezzi `clear`. Il commento a `:204` descrive proprio questa regola («i Dolci non sono nella Cena → due passi»).

**Correzione**: estendere `sectionsOk` ai pezzi `clear` con `sections` array (`p.kind==='clear'&&Array.isArray(p.sections)&&p.sections.every(s=>…)`).

**Rischio**: la lettura intera «svuota i primi e poi svuota i contorni del menu giorno» (STATO 06/11, «identiche al v2»). Lì Primi esiste nel Giorno, quindi resta intera.

---

## A4 — ALTA: falso conflitto §1.18 su un omonimo ancora presente

**Conversazione** (`_rev3-b`)
1. `svuota i contorni del menu cena e togli l'insalata mista`
2. `1` / `sì`

**Oggi**: «*Non ho cambiato nulla* / Nello stesso messaggio mi dici due cose diverse su *Insalata mista*. / Scrivimi solo quella giusta.» Niente scritto: anche lo svuota viene perso.

**Sequenza**: svuota i Contorni della Cena (3 piatti), poi «Quale *Insalata mista* tolgo? 1. Menu Giorno 2. Alla carta».
Il titolare ha detto una cosa sola sull'Insalata mista. Le altre due esistono ancora, quindi il messaggio di conflitto è fuorviante.

**Causa**: `engine.ts:95` (`conflicts`) segna conflitto se un nome detto da un passo fa `sameName` con un piatto eliminato prima, anche quando quel nome indica ancora altri piatti in carta (`sn.items`). §6c dice «nominato da un passo dopo», quindi il caso è in parte coperto dalla scelta documentata. Con gli omonimi però il testo «due cose diverse» è falso.

**Correzione**: conflitto per nome solo se, dopo il passo, nessun piatto rimasto ha quel nome, oppure se le azioni del passo toccano l'id eliminato (già coperto a `:99`). In alternativa, testo specifico: «Hai svuotato i Contorni della Cena (c'era Insalata mista): quale altra Insalata mista tolgo?».

**Rischio**: V3R sui conflitti «togli la bruschetta, la bruschetta è finita» (piatto unico: invariato).

---

## A5 — ALTA: lo stesso comando ripetuto («togli la caprese e togli la caprese») non fa niente e dice «non ho capito»

**Conversazione** (`_rev3-i`, `_rev3-j`): `togli la caprese e togli la caprese`

**Oggi**: «*Non ho capito una parte* … Le parti «togli la caprese» e «togli la caprese» non le ho capite: riscrivimele da sole, una per messaggio.» Niente scritto. Il v2 risponde «*togli la caprese* non c'è nel Menu Alla carta».

**Atteso (§1.18)**: «Stesso piatto ripetuto uguale → dedup silenzioso». La Caprese va tolta una volta, come fa la sequenza al primo messaggio. Una ripetizione del genere è frequente nei messaggi dettati.

**Causa**: `engine.ts:145`. Il secondo pezzo non trova più la Caprese, così `noEffect` con `strict` fa decadere il piano. L'intero (`remove` doppio) non «vince» e il messaggio va a Haiku.

**Correzione**: in `rulesTurn` (`engine.ts:298`) togliere da `prelim`/dalla piega i pezzi con scheda identica (JSON uguale) a uno precedente, come «skip».

**Rischio**: basso (fuzz 1 con atomi ripetuti).

---

## A6 — ALTA: una domanda promessa «te la faccio dopo» scade in silenzio

**Conversazione** (`_rev3-q`)
1. `svuota i primi e togli l'insalata mista`
2. `{wait:8}` poi `togli la tagliata`
3. `{wait:4}` poi `1`

**Oggi**
- Messaggio 2: «Quale *Tagliata* tolgo? … (Ho un'altra domanda in sospeso: te la faccio dopo.)»
- Messaggio 3: la Tagliata viene tolta e basta. La richiesta «togli l'insalata mista» sparisce senza una parola: era stata posta al minuto 0 e al minuto 12 è scaduta.

La scadenza a 10 minuti è una scelta documentata (§6c). Il silenzio non lo è: il bot l'aveva promessa 4 minuti prima.

**Causa**: `route.ts:97` (`older=(saved?.pending??[]).filter(p=>fresh(p.at,PENDING_MS,now))`) scarta le voci scadute senza dirlo. `at` non si rinnova quando `resumePending` ripete la promessa (`engine.ts:410`).

**Correzione**: per le voci scartate aggiungere una riga del tipo «La domanda su «togliere *Insalata mista*» l'ho lasciata perdere (è passato troppo tempo): riscrivimela se serve.». In alternativa far partire i 10 minuti dall'ultima promessa.

**Rischio**: nessun caso esistente con attese sulla coda, salvo quelli di scadenza (verificare `multi.json` con `wait`).

---

## A7 — ALTA: il «soggetto» di una domanda andata in coda resta appeso in testa alla risposta e nomina la domanda sbagliata

**Conversazione** (`_rev3-g`): `nei dolci metti il tiramisù e togli la tagliata`, poi `1`

**Oggi**
```
Per «togliere *Tagliata*»:
Una domanda (1 di 2):
Per «mettere *tiramisù* nei *Dolci*»:
A che prezzo metto *Tiramisù* nei *Dolci*?
```
Poi `1` diventa *Tiramisù* a 1 €. Il paragrafo «Per «togliere *Tagliata*»:» non è seguito da nessuna domanda e sta in cima: chi risponde «1» pensando alla Tagliata scrive un prezzo di 1 €.

Il paragrafo appeso compare in quasi ogni messaggio con due domande:
- `svuota i primi e togli l'insalata mista`
- `togli la tagliata e togli le scaloppine`
- `svuota i primi e togli le penne`

Variante: in `togli la caprese e elimina il menu giorno`, «Per «eliminare il *Menu Giorno*»:» si separa dalla domanda e fra i due finisce «Per tornare come prima scrivi *annulla*…».

**Causa**
- `engine.ts:161-162`: il soggetto viene messo nel testo del passo con `withSubject`.
- `engine.ts:177`: quando la domanda va in coda, `R3.stripQuestions` (`replies.ts:16`) tiene «Per «…»:» perché il paragrafo non ha «?».
- `replies.ts:116/136`: `isQuestion` di `compose` non riconosce il soggetto, quindi `UNDO_TAIL` finisce fra soggetto e domanda.

**Correzione**: aggiungere `^Per «[^\n]*»:$` ai paragrafi-domanda in `stripQuestions`/`stripToQuestions` e in `isQuestion` di `compose`.

**Rischio**: testi attesi in V3R-117…122 e nei casi con «Per «».

---

## M1 — MEDIA: «*Attenzione: non li ho ancora scritti*» senza i piatti

**Conversazione**: `svuota i dolci e togli la tagliata` (anche con `… e elimina il menu giorno`).

**Oggi**: «*Attenzione: non li ho ancora scritti* / Sono i piatti che mi hai mandato prima.» e nessun elenco dei piatti. Segue la domanda sulla Tagliata.

**Causa**: `replies.ts:126` (ramo `keep`). Tiene solo i paragrafi non-domanda della proposta, ma per uno svuota l'elenco dei piatti sta dentro «Vuoi eliminare questi 9 piatti…?\n• …», che ha «?».

**Correzione**: nel ramo `keep` tenere il paragrafo con l'elenco (`/\n• /`) togliendo soltanto le righe di istruzione («Rispondi…», «Va bene?»).

**Rischio**: casi con «Attenzione».

## M2 — MEDIA: il conteggio «Una domanda (1 di N)» non conta la coda dei turni prima

**Conversazione** (`_rev3-t`): `svuota i primi e togli l'insalata mista` / `togli la tagliata e togli le scaloppine`

**Oggi**: «Una domanda (1 di 3): Riprendo: Svuoto *Primi*… (Ho altre 3 domande in sospeso…)». Le domande sono 4 in tutto.

**Causa**: `engine.ts:182` usa il `total` locale della piega; `resumePending` (`engine.ts:410`) aggiunge `older` solo nella nota.

## M3 — MEDIA: testo «Riprendo: Svuoto *Primi* del Menu da dirmi (ti chiedo quale).» e «Non ho fatto: «Svuoto *Dolci* del Menu da dirmi…»»

La frase è brutta e, nel caso dei Dolci, sbagliata: i Dolci esistono solo in Alla carta. Viene da `describeIntent`/`menuOf` (`replies.ts`) usati da `resumed()`/`questionGone()` (`engine.ts:122`) con il contesto di quando la domanda fu posta.
**Correzione**: per `clear`/`list` senza Menu dentro `resumed` usare `subjectOf` («svuotare *Primi*»).

---

## Scelte documentate o identiche al v2 (non sono difetti del v3)

- **«scelta» (V3R-88, §6c)**: `nei dolci metti il tiramisù e la cotoletta a 13` crea *Cotoletta* a 13 € **nei Dolci** e chiede il prezzo del Tiramisù. La sequenza chiederebbe «Quale Cotoletta?» (3 in carta). È la regola documentata «con « e »/«,» = piatto nuovo col prezzo». Rischio da segnalare: quando il nome parziale coincide con piatti di ALTRI sottomenu (Secondi di carne), un piatto nuovo nei Dolci è quasi sempre sbagliato.
- **v2**: un `ask_dish` le cui opzioni stanno tutte in un Menu imposta il Menu di contesto.
  - `togli la tagliata e togli l'insalata mista` elimina direttamente l'Insalata mista di *Alla carta*.
  - `togli le penne e svuota i primi` propone di svuotare i 18 Primi piatti di Alla carta.
  - In entrambi i casi la sequenza fa lo stesso. Il §1.20 tiene, ma il Menu di contesto ereditato da una DOMANDA cambia il senso del passo dopo: da valutare nel v2.
- **v2**: `svuota i primi` (aperta «Giorno o Cena?") poi `togli la caprese e cena` → «*caprese* e *cena* non ci sono nel menu». Il v2 risponde uguale.

## Provati senza difetti (estratto)

- PDF più domanda di prezzo («Il PDF di adesso non contiene ancora *Tiramisù*»).
- `cena e togli la caprese` / `la cena, poi togli la caprese` con «quale Menu?» aperta.
- `1 e togli la caprese` con «quale Tagliata?» aperta.
- «annulla» dopo un messaggio a più passi: disfa tutto il turno, svuota la coda, dopo «annulla» `cena`/`giorno` non scrivono.
- «annulla» dopo la risposta a una domanda tornata dalla coda: disfa solo quella risposta.
- Coda scaduta a 11 minuti.
- Piatto creato e toccato nello stesso messaggio: va al modello.
- «elimina» + «sì, togli la caprese».
- Domanda della coda con opzioni aggiornate («Quale Insalata mista?» con 2 opzioni dopo lo svuota della Cena).
- `rimetti la caprese` dentro un messaggio a più passi: uguale alla sequenza.
- Piano vocale con domanda ereditata sotto.
- «Troppe cose» con proposta sotto: la proposta viene ripetuta.
