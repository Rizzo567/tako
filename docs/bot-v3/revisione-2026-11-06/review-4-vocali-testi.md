# Revisione 4 — bot v3: vocali e testi (worktree `Tako-bot-vocali`, ramo `codex/manuel-bot-v3-1106`, HEAD 607ea9b2)

Ho provato **221 conversazioni** con `runConversation(…,'victoria')`, in 12 lotti. Il banco è `tests/bot-v3/_rev4-explore.test.ts`: legge i casi da `REV4_CASES` (JSON nello scratchpad) e scrive l'output in `REV4_OUT`. Circa 40 conversazioni usano un lettore finto che imita il modello.
Non ho toccato sorgenti, test esistenti o JSON. Niente commit, rete o DB.
Le citazioni sono copiate dall'output vero. Ho omesso solo gli elenchi a puntini dei sottomenu e i link del PDF.
Dove scrivo «(regole)» il modello non viene chiamato, quindi il difetto è deterministico anche in produzione.

---

## BLOCCANTI

### B1. Vocale: «annulla» o «Quale *Tagliata*?» in mezzo al messaggio spariscono dal piano senza dirlo (regole)
**Conversazione 1:** `{voice:'la tagliata a 22 togli la caprese e mandami il menu cena'}`, poi `'sì'`
(lo stesso succede con `{voice:'la tagliata a 22 e mandami il menu cena'}`)

Oggi:
```
*Ho capito così, in ordine*

1. Tolgo *Caprese*
2. Ti mando il PDF del *Menu Cena*

*Non ho ancora fatto niente*: rispondi *sì* e faccio tutto, oppure *no* e rimandami tutto corretto.
```
Dopo «sì» toglie la caprese e manda il PDF. **Della tagliata a 22 non resta traccia.** Scritto, invece, il bot dice «Per «*Tagliata* a 22 €»: Quale *Tagliata*? 1… 2… 3…».

**Conversazione 2:** `{voice:'togli la caprese e annulla e mandami il menu cena'}`. Oggi il piano ha due passi (caprese, PDF) e **nessuna parola sull'«annulla»**. La SPEC §1.19 chiede di non passarlo mai sotto silenzio.

Cosa dovrebbe dire: il piano porta la parte in coda, prima dell'azione:
```
*Ho capito così, in ordine*

1. Tolgo *Caprese*
2. Ti mando il PDF del *Menu Cena*

Su «la tagliata a 22»: in carta ci sono tre Tagliate, te lo chiedo dopo il sì.

*Non ho ancora fatto niente*: rispondi *sì* e faccio tutto, oppure *no* e rimandami tutto corretto.
```
In alternativa la tagliata diventa un passo: «3. *Tagliata* a 22 € (ti chiedo quale)». Per l'annulla basta la nota `UNDO_IN_PLAN`.

**Causa:** nella piega, `engine.ts:150` (`infoQuestion` → `notes.push`, `continue`) e `engine.ts:143` (`undo` → `notes.push`) non mettono il passo in `o.intents`. Poi in `engine.ts:317`, con la voce, si chiama `plan(st,intents,snap)`, che riparte dalle sole schede e butta le `notes` della piega (anche `stopped`).

**Correzione minima:** esporre le note della piega (per esempio `PlanResult.notes`) e nel ramo voce di `rulesTurn` fare `R3.addNote(plan(...).reply, notes)`. Meglio ancora: per `infoQuestion` mettere anche `it` in `o.intents`, così dopo il «sì» la piega rifà la domanda.

**Rischio:** `fuzz-vocali` non ha atomi ambigui, quindi non dovrebbe cambiare. Le prove scritte V3R con «Per «\*Tagliata\* a 22 €»:» non passano da qui.

### B2. Vocale con «svuoto o elimino?» aperta: «elimina e togli la caprese» elimina il Menu intero senza piano (regole)
**Conversazione:** `'elimina il menu cena'`, poi `{voice:'elimina e togli la caprese'}`

Oggi il bot elimina subito tutto (3 sottomenu e 10 piatti):
```
*Menu Cena eliminato*

Ho eliminato il Menu intero: 3 sottomenu e 10 piatti.

Per tornare come prima scrivi *annulla* entro 10 minuti.

Ho eliminato il Menu e mi sono fermato lì: il resto del messaggio riscrivimelo da solo.
```
È un vocale con due richieste che scrive direttamente, contro §1.17 e §6c («vocali con più richieste: sempre il piano»). È vero che «elimina» risponde alla domanda di conferma. Ma un vocale storpiato («elimina» invece di «svuota») cancella un Menu intero senza piano da confermare.

Cosa dovrebbe fare: piano «1. Elimino il *Menu Cena* intero (con sottomenu e 10 piatti) 2. Tolgo *Caprese*», poi «sì».

**Causa:** `engine.ts:149` (`deletesMenu`) fa `break` prima di `o.intents?.push(it)`. Quindi `intents` resta vuoto e in `engine.ts:317` la condizione `o.voice&&f.steps>1&&intents.length>=1` è falsa: esce `f` e la scrittura passa.

**Correzione:** spingere `it` in `o.intents` prima del `break`, oppure con la voce usare la sola condizione `f.steps>1`. Va fatta insieme ad A3, altrimenti il passo diventa «Rispondo «2» alla domanda di prima».

**Rischio:** H14 scritto resta identico. Da verificare nel corpus i casi «elimina …» a voce, se ce ne sono.

---

## ALTA

### A1. «ok sì», «ok si», «ok fallo» col piano aperto buttano via il piano: «Non c'è niente da confermare» (regole)
**Conversazione:** `{voice:'togli la caprese e la margherita è finita'}` → piano, poi `{voice:'ok sì'}`. Vale anche `'ok si'`, `'ok fallo'`, e lo stesso a testo scritto.

Oggi (il modello non viene chiamato):
```
Lascio stare quello che ti avevo elencato (non l’ho fatto).

*Non c’è niente da confermare*

Dimmi cosa cambio nel menu, per esempio «i primi sono carbonara, lasagne».
```
Con `'ok così'` si ottiene «Lascio stare …» e poi «*Prego!*».

Il ristoratore ha detto sì. Il piano è perso e la risposta si contraddice («lascio stare» e insieme «non c'è niente da confermare»).

Altre forme comuni («sì sì sì», «sì tutto», «sì va benissimo», «Esatto, sì.», «Sì, fai pure.», «tutto ok», «ok fai», «ok dai», «bene») non le legge nessuna regola e vanno al modello. Con un lettore finto che risponde `yes` funzionano. Le metto solo come rischio di latenza.

Cosa dovrebbe fare: confermare il piano.

**Causa:** `engine.ts:267` riconosce il sì solo con `shortAnswer(plain(pieces[0]))`. Quando torna null, `withPlanOpen` rilegge il testo da stato vuoto con le regole del v2, che leggono `yes` e rispondono `NOTHING_PENDING`.

**Correzione:** in `answerPlan`, se `a` è null e `!YES_HEDGED.test(plain(t))`, usare `const w=readRules(t,snap,IDLE); if(w?.kind==='yes'||w?.kind==='no') a={kind:w.kind}`.

**Rischio:** basso. Il caso «sì ma» lo prende prima `YES_BUT`.

### A2. «no togli la X…» o «sì ma togli anche X» a voce: nel piano nuovo entra il passo «Lascio stare quello che avevo proposto» o «Confermo quello che avevo proposto» (regole)
**Conversazione 1:** `{voice:'togli la caprese e la margherita è finita'}`, poi `{voice:'no togli la bruschetta e mandami il menu cena'}`, poi `'sì'`
```
Lascio stare quello che ti avevo elencato (non l’ho fatto).

*Ho capito così, in ordine*

1. Lascio stare quello che avevo proposto
2. Tolgo *Bruschetta*
3. Ti mando il PDF del *Menu Cena*

*Non ho ancora fatto niente*: …
```
Dopo «sì»:
```
*Ok: questa parte non l’ho fatta.*

Se vuoi tornare indietro sull’ultima modifica scrivi *annulla*.

*Menu Alla carta aggiornato*
… Eliminato: *Bruschetta*. … *Ecco il PDF da stampare* …

Per tornare come prima scrivi *annulla* entro 10 minuti.
```
Ci sono due titoli e due «annulla», e una riga «questa parte non l'ho fatta» che non si capisce a cosa si riferisca.

**Conversazione 2:** `{voice:'sì ma togli anche la marinara'}` sullo stesso piano, poi `'sì'`
```
1. Confermo quello che avevo proposto
2. Tolgo *Marinara*
```
Dopo «sì»:
```
*Non c’è niente da confermare*

Dimmi cosa cambio nel menu, per esempio «i primi sono carbonara, lasagne».

*Menu Alla carta aggiornato*
… Eliminato: *Marinara*.
```
**Il piano prometteva «Confermo quello che avevo proposto» (caprese e margherita), ma il «sì» non le fa.**

Cosa dovrebbe fare:
- con «no togli la bruschetta …»: «*Lascio stare*» e poi il piano nuovo con soli «1. Tolgo *Bruschetta* 2. Ti mando il PDF del *Menu Cena*»;
- con «sì ma …»: per SPEC non è un sì (scelta), quindi il piano cade e resta solo «1. Tolgo *Marinara*». La SPEC permette anche un piano esteso: comunque mai il passo «Confermo quello che avevo proposto».

**Causa:**
- `engine.ts:267`: `answerPlan` taglia con `segment(t)` senza `{voice}`. «no togli…» resta un pezzo solo, `shortAnswer` dà null e la funzione esce con null.
- Poi `rulesTurn` taglia con la voce (`["no","togli la bruschetta",…]`) e la piega mette `{kind:'no'}` / `{kind:'yes'}` fra le schede del piano (`describeIntent` alle righe 94–95 di `replies.ts`).

**Correzione:**
1. `segment(t,{voice:o.voice})` in `answerPlan`;
2. in `plan()` togliere i passi `yes`/`no`/`number`/`all` quando lo stato sotto non ha niente a cui rispondere.

**Rischio:** casi V3R con «no, …» a voce, e «sì ma». Con la virgola il taglio non cambia.

### A3. Vocale che risponde alla domanda aperta più un'altra richiesta: il piano dice «Rispondo «1» alla domanda di prima», il «sì» la perde (regole)
**Conversazione 1:** `'togli la tagliata'` → «Quale *Tagliata* tolgo? 1… 2… 3…», poi `{voice:'uno e mandami il menu cena'}`, poi `'sì'`
```
*Ho capito così, in ordine*

1. Rispondo «1» alla domanda di prima
2. Ti mando il PDF del *Menu Cena*

*Non ho ancora fatto niente*: …

(Ho un’altra domanda in sospeso: te la faccio dopo.)
```
Dopo «sì»:
```
*Non ho capito*

*Ecco il PDF da stampare*

Nel PDF c’è il *Menu Cena* come è pubblicato adesso.

Riprendo: Tolgo *Tagliata*.

Quale *Tagliata* tolgo? …
```
**Conversazione 2:** `'svuota i contorni'` → «Nel *Menu Giorno* o nel *Menu Cena*?», poi `{voice:'del menu giorno e mandami il menu giorno'}`, poi `'sì'`. Il piano è lo stesso («1. Rispondo «1» …»). Dopo «sì»:
```
*Non ho capito*

*Ecco il PDF da stampare*

Nel PDF c’è il *Menu Giorno* come è pubblicato adesso.

Non ho fatto: «Svuoto *Contorni* del *Menu Giorno* (non l’hai detto: è quello di cui parliamo)» (nel frattempo il menu è cambiato): se serve, riscrivimela.
```
Il piano promette una cosa e il «sì» non la fa. «Nel frattempo il menu è cambiato» è falso.

Cosa dovrebbe dire il piano: «1. Tolgo *Tagliata di orata o branzino con rucola e grana*» (oppure «1. Svuoto i *Contorni* del *Menu Giorno*»), «2. Ti mando il PDF del *Menu Cena*», senza «domanda in sospeso». Il «sì» fa entrambi i passi.

**Causa:** `plan()` (`engine.ts:248–253`) tiene sotto solo `keepUnder(state)`, cioè proposta, sottomenu svuotato o prezzo. Le domande `ask_dish`/`ask_menu` vanno nei `pending`. Così al «sì» la piega parte da IDLE e `number` non ha niente a cui rispondere.

**Correzione:** in `plan()`, se il passo 0 è una risposta consumata dalla domanda ereditata (`consumed`/`closedBy`), metterlo nel piano già risolto: si fa `step(state,it,snap)` e si descrive l'effetto (le azioni, o l'intent parcheggiato col Menu scelto). In alternativa si salva `prev:state` e la piega del «sì» parte da lì. In entrambi i casi non si aggiunge `inh` ai `pending`.

**Rischio:** prove vocali con domanda aperta. I casi scritti «1 e mandami…» non passano da `plan()`.

### A4. Il piano dice «(ti chiedo quale)», il «sì» svuota il *Menu Cena* senza chiedere (regole)
**Conversazione:** `{voice:'svuota i primi e mandami il menu cena'}`, poi `'sì'`
```
1. Svuoto *Primi* del Menu da dirmi (ti chiedo quale)
2. Ti mando il PDF del *Menu Cena*
```
Dopo «sì»:
```
*Menu Cena aggiornato*

*Primi*

*Eliminati:*
• …

Ora scrivimi i piatti nuovi, per esempio «nei primi inserisci lasagna, carbonara».

*Ecco il PDF da stampare* …
```
Il menu cambia così: Menu Cena / Primi, 3 piatti → —. Scritto da solo, «svuota i primi» chiede «Nel *Menu Giorno* o nel *Menu Cena*?».

Cosa dovrebbe fare: o il piano dice già «Svuoto i *Primi* del *Menu Cena*», o il «sì» chiede davvero quale Menu. Ciò che si mostra è ciò che si fa.

**Causa:** al momento del piano la cronologia non contiene ancora il vocale. Al «sì» sì, e `resolveMenu` (`bot-v2/engine.ts:99`, `historyMenu`) prende Cena dal «mandami il menu cena» del vocale. `describeIntent`/`menuOf` (`replies.ts:62`) descrive quindi con un'istantanea diversa da quella con cui si esegue.

**Correzione:** in `plan()`, quando `describeIntent` risolve un Menu, fissarlo nella scheda salvata (`menu:{id}`). Se invece mostra «ti chiedo quale», al «sì» eseguire con la cronologia filtrata a prima di `state.at`.

**Rischio:** V3R-29 («Svuoto \*Contorni\* del \*Menu Cena\*») dovrebbe restare uguale.

### A5. Una domanda in coda viene rigiocata con la cronologia nuova e cambia senso (o cade con un motivo falso)
**Conversazione 1:** `'svuota i contorni'` → «Nel *Menu Giorno* o nel *Menu Cena*?», poi `{voice:'togli la caprese e mandami il menu alla carta'}` → piano, poi `'sì'`
```
… Eliminato: *Caprese*. … *Ecco il PDF da stampare* … Per tornare come prima scrivi *annulla* entro 10 minuti.

Riprendo: Svuoto *Contorni* del Menu *Alla carta* (non l’hai detto: è quello di cui parliamo).

Vuoi eliminare questi 3 piatti del Menu *Alla carta*?
…
Rispondi *sì* e li elimino, *no* per lasciare stare.
```
La domanda «Giorno o Cena?» è diventata una proposta sul Menu *Alla carta*, che non era fra le scelte. Se poi si scrive «giorno», il bot risponde «*Non ho capito*» e ripete la proposta.

**Conversazione 2:** stessa cosa con `{voice:'togli il merluzzo in umido e mandami il menu cena'}`. Dopo «sì»:
```
Non ho fatto: «Svuoto *Contorni* del *Menu Cena* (non l’hai detto: è quello di cui parliamo)» (nel frattempo il menu è cambiato): se serve, riscrivimela.
```
La domanda è persa con un motivo falso. A testo scritto lo stesso percorso funziona: «Riprendo: Svuoto *Contorni* del Menu da dirmi (ti chiedo quale).» seguito da «Nel *Menu Giorno* o nel *Menu Cena*?».

Cosa dovrebbe dire: «Riprendo: svuotare i *Contorni*.» e poi «Nel *Menu Giorno* o nel *Menu Cena*?».

**Causa:** `engine.ts:116`, `activate` toglie `ctxMenuId` ma non `history`. Con `historyMenu` il rigioco legge il Menu nominato nel vocale.

**Correzione:** `snQ={...sn0,history:sn.history.filter(h=>h.at<q.at),…}`.

**Rischio:** il caso V3R con «Riprendo: Svuoto \*Secondi\*» va riverificato. Il testo `describeIntent` va corretto insieme (M5).

### A6. Piano scaduto: dopo il «sì» il bot dice «Non c'è niente da confermare» senza spiegare
**Conversazione:** `{voice:'togli la caprese e la margherita è finita'}`, poi `{wait:660000}`, poi `'sì'`
```
*Non c’è niente da confermare*

Dimmi cosa cambio nel menu, per esempio «i primi sono carbonara, lasagne».
```
Il ristoratore non sa se le modifiche sono state fatte.

Cosa dovrebbe dire:
```
*Non ho fatto niente*

Le modifiche che ti avevo elencato sono scadute (più di 10 minuti): non ho scritto niente.

Se servono ancora, rimandami il messaggio.
```
**Causa:** `route.ts:98`, `expiredProposal` vale solo per `saved.state.kind==='propose'` (il v2 usa poi `PROPOSAL_EXPIRED`).

**Correzione:** estendere a `'ask_plan'`, con un testo v3 dedicato.

**Rischio:** basso.

### A7. «…e mandamelo» finisce nel nome del piatto (voce e scritto, regole)
**Conversazione:** `{voice:'nei dolci metti il tiramisù a 5 e mandamelo'}`, poi `'sì'`
```
1. Nei *Dolci* del Menu *Alla carta* aggiungo: tiramisù a 5 e mandamelo
```
Dopo «sì»:
```
A che prezzo metto *Tiramisù a 5 e mandamelo* nei *Dolci*?

Scrivimi per esempio «tiramisù a 5 e mandamelo 12».
```
A testo scritto la risposta è la stessa, subito. Il PDF chiesto è perso e il piatto ha un nome sbagliato. Con «e mandami il pdf» va tutto bene.

Cosa dovrebbe fare: «1. Nei *Dolci* del Menu *Alla carta* aggiungo: tiramisù a 5», «2. Ti mando il PDF del Menu *Alla carta*».

**Causa:** il pezzo «mandamelo» non viene letto dalle regole e finisce in `unread`. `wholeWins` (`engine.ts:203–206`) fa vincere l'elenco intero, che ne copre i nomi.

**Correzione:** in `rulesTurn`, se un pezzo non letto `startsRequest` e il suo testo compare dentro un nome dell'intero, non far vincere l'intero (`return null` → modello). Oppure leggere «mandamelo/mandameli/inviamelo» da solo come PDF del Menu di contesto.

**Rischio:** corpus v2 nullo (un pezzo solo).

### A8. Prezzo di un'opzione e PDF: il PDF parte col prezzo vecchio, senza avviso
**Conversazione:** `{voice:'il completo del menu giorno a 13 e mandami il menu giorno'}`, poi `'sì'`
```
1. *Completo* del *Menu Giorno* a 13 €
2. Ti mando il PDF del *Menu Giorno*
```
Dopo «sì»:
```
*Ecco il PDF da stampare*

Nel PDF c’è il *Menu Giorno* come è pubblicato adesso.

*Serve una conferma*

Per «il prezzo delle opzioni»:

Metto *Completo* del *Menu Giorno* a 13 €?
Non ho ancora cambiato niente.

Rispondi *sì* per cambiarlo, *no* per lasciare stare.
```
La seconda conferma è una scelta del v2 (§7.33). Però il piano non la annuncia e il PDF contiene ancora 12 €.

Cosa dovrebbe dire:
- nel piano: «1. *Completo* del *Menu Giorno* a 13 € (ti chiederò conferma)»;
- dopo il PDF: «Il PDF di adesso ha ancora il prezzo vecchio di *Completo*: te lo rimando quando mi confermi.».

**Causa:** `engine.ts:184`, `missing` copre solo `ask_section`/`ask_price`. `replies.ts:92` (`formula_price`) non dice della conferma.

**Correzione:** `missing` anche per `ask_confirm` con `intent.kind==='formula_price'` sullo stesso Menu, più una variante di `pdfWithout`.

**Rischio:** basso.

### A9. «Quale *Tagliata*?» senza istruzioni, e «2» non viene capito (scritto, regole)
**Conversazione:** `'la tagliata a 22 e mandami il menu cena'`, poi `'2'`
```
*Ecco il PDF da stampare*

Nel PDF c’è il *Menu Cena* come è pubblicato adesso.

Per «*Tagliata* a 22 €»:

Quale *Tagliata*?
1. *Tagliata di orata o branzino con rucola e grana* (Alla carta › Secondi di pesce)
2. *Tagliata rucola e grana* (Alla carta › Secondi di carne)
3. *Tagliata con funghi porcini e panna* (Alla carta › Secondi di carne)
```
Poi `'2'` → «*Non ho capito* Scrivimi per esempio: …». Le opzioni sono numerate, ma il numero non funziona e non c'è un'azione in coda.

Cosa dovrebbe dire, alla fine: «Scrivimi il nome intero, per esempio «tagliata rucola e grana a 22».». Meglio ancora, aprire uno stato che accetti il numero.

**Causa:** `engine.ts:150`, `.replace(/\n?\s*Non ho cambiato niente[^\n]*$/,'')` cancella tutta la riga di `priceWhich` (`bot-v2/replies.ts:146`): «Non ho cambiato niente: riscrivimi il nome intero del piatto.».

**Correzione:** sostituire invece di cancellare: `.replace(/Non ho cambiato niente: riscrivimi/,'Riscrivimi')`.

**Rischio:** le prove con «Per «\*Tagliata\* a 22 €»:» restano verdi.

---

## MEDIA

### M1. L'azione non è l'ultima riga: avvisi e note finiscono dopo «rispondi *sì*…»
- `{voice:'la bruschetta a 7 togli la caprese la bruschetta a 8'}` → «…*Non ho ancora fatto niente*: rispondi *sì* …⏎⏎Su *Bruschetta* mi dici due cose diverse (7 € e 8 €): questa parte non la faccio, riscrivimela con quella giusta.»
- Succede lo stesso con «Non sono sicuro di «*Bruschetta* a 7 €»: …» (modello), con «La parte «metti la bruschetta a sette euro» non l’ho capita…» e con «(Ho un’altra domanda in sospeso: te la faccio dopo.)», sempre dopo `PLAN_TAIL`.
- `'nei dolci metti il tiramisù e mandami il menu alla carta'` (voce, poi «sì»): «A che prezzo metto *Tiramisù* nei *Dolci*?⏎⏎Scrivimi per esempio «tiramisù 12».⏎⏎Il PDF di adesso non contiene ancora *Tiramisù*: te lo rimando quando mi rispondi.»
- `svuota … e mandami …`: «Ora scrivimi i piatti nuovi…» sta a metà messaggio, prima del PDF.

**Causa:**
- `replies.ts:56`: la regex di `addNote` non riconosce `PLAN_TAIL` («\*Non ho ancora fatto niente\*»);
- `engine.ts:185`: `pdfWithout` aggiunto con `R.join`;
- `resumePending`: `queued` in coda.

**Correzione:** aggiungere `|^\*Non ho ancora fatto niente\*` ad `addNote` e usare `addNote` anche per `pdfWithout` e `queued`.

**Rischio:** le regex del corpus controllano la presenza, non l'ordine.

### M2. Quando il modello non legge, la risposta dice «non ho capito» tre volte ed elenca anche le parti che le regole avevano capito
**Conversazione:** `{voice:'togli la caprese metti la bruschetta a sette euro e mandami il menù'}` (modello che fallisce o va in timeout)
```
*Non ho capito una parte*

Nel messaggio c’è una parte che non ho capito, quindi non ho fatto niente.

Mandami le richieste una per messaggio, per esempio «togli la lasagna» e poi «mandami il menu».

Le parti «togli la caprese», «metti la bruschetta a sette euro» e «mandami il menù» non le ho capite: riscrivimele da sole, una per messaggio.
```
Il titolo dice «una parte» ma l'elenco ne ha tre. Il testo lo dice tre volte.

Proposta:
```
*Non ho capito il messaggio*

Non sono riuscito a leggere «metti la bruschetta a sette euro». Non ho fatto niente.

Mandamelo in più messaggi, per esempio «togli la caprese» e poi «mandami il menu».
```
Nell'elenco va solo il pezzo che le regole non leggono.

**Causa:** `haikuTurn`, `withLost(fixed(R3.PLAN_UNCLEAR,…))` (`PLAN_UNCLEAR` più `partLost`).

**Rischio:** 4 prove con «Non ho capito una parte».

### M3. Più titoli in grassetto in una risposta, e titolo a metà
- `{voice:'la bruschetta a 7 e 50 e la margherita a 8'}` + «sì»:
  ```
  *Bruschetta*: ora costa 7,50 €.

  *Prezzo cambiato*

  *Margherita*: ora costa 8,00 €.
  ```
  Il titolo sta in mezzo. C'è anche «7,50 €» contro «8,00 €».
- Altri casi: «*Menu Alla carta aggiornato* … *Segnato finito* …» (A2); «*Segnato finito* … *Menu Alla carta aggiornato* …» (le carote finite più togli caprese).

**Causa:** `replies.ts:114`, `isTitle` riconosce solo «aggiornato|svuotato|eliminato». In `replies.ts:131` il titolo del primo passo viene saltato (`lastSet.has(p)`) perché è uguale a quello dell'ultimo.

**Correzione:** `isTitle` deve includere `Prezz[oi] cambiat[oi]|Segnat[oi] finit[oi]|Di nuovo disponibil[ei]|Già finito`, e il primo titolo deve restare in testa.

### M4. Grammatica nelle righe del piano e nei soggetti
Esempi:
- «2. *Margherita* finito»
- «1. *Siciliana* finito»
- «2. *Carote prezzemolate* finito»
- «Svuoto *Primi* del …», «Svuoto *Contorni* del *Menu Giorno*»
- «Per «svuotare *Primi*»:»

Proposta:
- «Segno finito: *Margherita*» / «Torna disponibile: *Nodino alla griglia*», che va bene per ogni genere e numero;
- «Svuoto i *Primi* del *Menu Giorno*» / «svuotare i *Contorni*», con l'articolo da una piccola tabella (i/gli/le), oppure «il sottomenu *Primi*».

**Causa:** `replies.ts:37`, `42`, `80`, `89`.

**Rischio:** regex in `multi.json` da aggiornare: «Merluzzo in umido\\* finito», «3\\. \\*Siciliana\\* finito», «Svuoto \\*Contorni\\* del \\*Menu Cena\\*», «Riprendo: Svuoto \\*Secondi\\*», «Per «svuotare \\*Primi\\*»:».

### M5. Nomi dei Menu e frasi tecniche tra parentesi che arrivano al ristoratore
- «Ti mando il PDF del Menu di cena» / «Menu del giorno» (alias non risolto, `replies.ts:66`), mentre la risposta dopo dice «*Menu Cena*» / «*Menu Giorno*».
- Al primo messaggio della conversazione `{voice:'togli la caprese e svuota i primi'}` → «2. Svuoto *Primi* del Menu *Alla carta* (non l’hai detto: è quello di cui parliamo)». Il Menu viene dal passo 1 dello stesso vocale, non da una conversazione precedente.
- Dentro altri testi: «Non ho fatto: «Svuoto *Contorni* del *Menu Cena* (non l’hai detto: è quello di cui parliamo)» …» e «Per «svuotare tutto il Menu da dirmi (ti chiedo quale)»:».

**Correzione:**
- `menuOf` con alias → `resolveMenu` → `menuLabel(nome vero)`;
- la parentesi solo se il Menu viene dal turno prima, con il testo «(quello di cui parlavamo)»;
- per `subjectOf`, `resumed` e `questionGone`, una variante senza parentesi.

### M6. Nomi storpiati che restano storpiati nel piano; piatti ambigui presentati come certi
- `{voice:'togli le capresi e mandami il menu cena'}` → «1. Tolgo *Capresi*». Il «sì» toglie *Caprese*.
- `{voice:'togli la brusketta …'}` → «1. Tolgo *Brusketta*». Dopo il «sì»: «Per «togliere *Brusketta*»:⏎⏎Quale *Brusketta* tolgo? 1. *Bruschetta* … 2. *Bruschetta Victoria* …».
- `{voice:'l insalata mista è finita e mandami il menu giorno'}` → il piano dice «1. *Insalata mista* finito» senza dubbi. Il «sì» chiede «Quale *L insalata mista*?» (3 Menu).

**Causa:** `inCarta` (`replies.ts:72`) accetta solo il nome esatto o contenuto.

**Correzione:** descrivere dal risultato del v2, cioè `step(IDLE,it,snap)`: un'azione su un piatto dà il suo nome in carta; `ask_dish` dà «*Bruschetta* (ti chiedo quale: ce ne sono 2)».

### M7. Passi doppi non tolti (SPEC §1.18: «stesso piatto ripetuto uguale → dedup silenzioso»)
Con il modello che legge due volte lo stesso passo: `{voice:'la margherita è finita e la margherita è finita'}`
```
1. *Margherita* finito
2. *Margherita* finito
```
Dopo «sì»: «*Segnato finito* *Margherita* … ⏎⏎*Già finito*⏎⏎*Margherita* era già segnato finito: questa parte non l’ho fatta.»

Con le regole, «togli togli la caprese» o «togli la caprese e togli la caprese e mandami…» vanno al modello: il secondo pezzo è senza effetto. Se il modello fallisce, il testo elenca ««togli la caprese», «togli la caprese» e …».

**Correzione:** in `plan()` (`engine.ts:248`) togliere i passi con JSON identico. Nel ramo dei pezzi, togliere i pezzi uguali prima della piega.

### M8. Conflitto senza titolo, e due testi diversi per lo stesso caso
`{voice:'togli la caprese e la caprese a 12'}` → il messaggio intero è
```
Su *Caprese* mi dici due cose diverse (12 € e tolto): questa parte non la faccio, riscrivimela con quella giusta.
```
Non c'è titolo, e «(12 € e tolto)» si legge male. Nella piega c'è invece `conflict()` («*Non ho cambiato nulla*…»).

Proposta:
```
*Non ho cambiato nulla*

Su *Caprese* mi dici due cose diverse (a 12 € e da togliere).

Scrivimi solo quella giusta.
```
**Causa:** `rulesTurn` → `fixed(R.join(cNotes))` e `plan()` → `fixed(R.join(notes))`; `planConflict` (`replies.ts:25`).

**Rischio:** le regex «due cose diverse», «Su \\*Bruschetta\\* mi dici due cose diverse \\(7 € e 8 €\\)» restano verdi solo se si cambia soltanto il testo fra parentesi del caso «tolto».

### M9. La nota «Per «…»:» ripete ciò che la domanda dice già, in un paragrafo a sé
- «Per «eliminare il *Menu Cena*»:⏎⏎Vuoi *svuotare* il *Menu Cena* o *eliminarlo* definitivamente?»
- «Per «il prezzo delle opzioni»:⏎⏎Metto *Completo* del *Menu Giorno* a 13 €?» (soggetto vago e ridondante)
- «Per «togliere *Brusketta*»:⏎⏎Quale *Brusketta* tolgo?»

**Correzione:** in `withSubject` (`replies.ts:49`) non aggiungere la nota se i nomi in grassetto del soggetto sono già nel paragrafo della domanda. Il soggetto di `formula_price` deve dire «*Completo* del *Menu Giorno* a 13 €».

**Rischio:** «Per «\\*Tagliata\\* a 22 €»:» resta (la domanda dice «Quale *Tagliata*?», non il prezzo).

### M10. «Sono i piatti che mi hai mandato prima» su una proposta di svuotare nata nello stesso messaggio
`{voice:'togli la tagliata svuota i primi e mandami il menu cena'}` + «sì» → «*Attenzione: non li ho ancora scritti*⏎Sono i piatti che mi hai mandato prima.⏎⏎Vuoi eliminare questi 18 piatti del Menu *Alla carta*? …».

I piatti non li ha mandati: sono quelli da eliminare.

**Causa:** `PENDING_HEAD` (`bot-v2/replies.ts:91`) usato anche per proposte di svuotamento (`clearIds`). Mostrato da `compose` e dal v2 col PDF.

**Correzione:** per proposte con `clearIds`, «*Attenzione: non li ho ancora eliminati*».

### M11. Tutto incerto: il testo dice «quella parte… poi il resto» e cita le parole del bot
Con modello che legge tutto sotto 0,8: «*Non ho capito una parte*⏎⏎Non sono sicuro di: «Tolgo *Caprese*» e «*Margherita* finito». Non ho fatto niente.⏎⏎Riscrivimi quella parte da sola, poi il resto.»

Proposta: «*Non sono sicuro di aver capito*⏎⏎Mi sembra: togliere *Caprese* e segnare finita *Margherita*, ma non ne sono sicuro: non ho fatto niente.⏎⏎Rimandamele una per messaggio.».

**Causa:** `planUnclear` (`replies.ts:21`).

### M12. «Il resto del messaggio» senza dire quale
`'elimina il menu cena'`, poi `'elimina e togli la caprese'` → «Ho eliminato il Menu e mi sono fermato lì: il resto del messaggio riscrivimelo da solo.»

Proposta: «… mi sono fermato lì: «togli la caprese» non l’ho fatto, riscrivimelo da solo.».

**Causa:** `AFTER_DELETE_MENU` costante (`replies.ts:10`). Lo stesso vale per `PART_SEPARATE`.

### M13. Piatto creato e toccato: il piano promette il passo 2, il «sì» non lo fa
Con modello: `{voice:'nei dolci metti il tiramisù a cinque euro e il tiramisù è finito'}` → «1. Nei *Dolci* … aggiungo: tiramisù a 5 ⏎2. *Tiramisù* finito». Dopo «sì»: solo il passo 1, poi «Un piatto appena messo lo cambio solo dal messaggio dopo: da qui in avanti non ho fatto niente. Riscrivimi quella parte da sola.».

Che il v2 non abbia ancora l'id del piatto nuovo è una **scelta** documentata (§6c). Il piano però dovrebbe dirlo prima («2. *Tiramisù* finito: questo lo faccio solo dal messaggio dopo») oppure non contare il passo.

### M14. Altri dettagli di testo
- «Lascio stare quello che ti avevo elencato (non l’ho fatto).» va prima del titolo della risposta nuova: il titolo non è più la prima riga.
- `swap` del modello: «1. Tolgo *Caprese* e metto *burrata a 12*» (minuscolo, col prezzo dentro il nome) → meglio «metto *Burrata* a 12 €».

---

## Note (non difetti, rischio robustezza)
- Riempitivi e forme vocali che le regole non leggono, per cui tutto va al modello:
  - «allora ehm …», «diciamo la margherita è finita», «quindi …», «togli togli la caprese», «togli la caprese cioè la bruschetta», «anzi no»;
  - numeri a parole: «a sette euro», «a sette e cinquanta», «a dodici».

  In produzione legge il modello. Ma i riempitivi e i numeri a parole si possono normalizzare in `tidy(…,{voice})`: togliere «ehm/allora/diciamo/cioè/quindi» isolati e tradurre i numeri da uno a cento.
- Un vocale con un passo solo segue il percorso v2 e scrive subito (`{voice:'togli la caprese'}`): **scelta** (SPEC §0, §1.17).
- Vocali che finiscono in un piano di un passo solo (l'intero vince): utili, perché mostrano errori come A7.
- Funzionano bene:
  - «sì», «si», «Sì.», «sì sì», «va bene», «ok», «perfetto grazie», «Sì, procedi.», «no», «no no», «No, lascia stare.», «a nulla», «annullare tutto»;
  - «sì e mandami il menu cena» e «si poi togli la marinara» → piano esteso;
  - «no e togli la bruschetta» → piano nuovo;
  - «annulla» dopo il piano confermato → disfa tutto il piano;
  - una domanda di prezzo aperta resta sotto il piano e torna dopo il «sì».
