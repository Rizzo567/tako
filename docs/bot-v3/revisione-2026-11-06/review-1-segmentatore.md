# Revisione 1 — segmentatore e tidy del bot v3 (06/11)

Perimetro: `apps/server/src/bot-v3/segment.ts` e l'ingresso dei pezzi in `rulesTurn` (`engine.ts`). Worktree `Tako-bot-vocali`, ramo `codex/manuel-bot-v3-1106`, menu «victoria». Il lettore Haiku è finto e risponde «other».
Nessun sorgente, test esistente o JSON toccato.

**Prove.** Circa 140 messaggi distinti (≈155 esecuzioni, scritti e vocali), ognuno confrontato col v2 sugli stessi messaggi. 42 rientrano nei difetti qui sotto. Gli altri ~98 non mostrano difetti del segmentatore: o sono stati letti e scritti giusti (circa 45: prezzi «1,20», «½ L», «66 cl», «4 formaggi», «mezzo metro margherita», «tagliata di orata o branzino con rucola e grana è finita», maiuscole, «...», a capo multipli, messaggi con 4–6 richieste, «ma la X è finita», «è finita la X e togli Y»), o sono limiti del lettore v2 identici in produzione, o sono andati al modello per un motivo legittimo.

**File di prova** (li lascio):
- `tests/bot-v3/_rev1-difetti.test.ts`: 33 casi, uno per difetto, che controllano l'esito giusto. Oggi sono tutti ROSSI, cioè ogni difetto è riprodotto. Ogni caso stampa pezzi, risposta e differenze di menu.
- `tests/bot-v3/_rev1-explore.test.ts`: banco libero, si salta da solo senza `REV1_CASES=<file.json>`. Opzioni: `REV1_V2=1` per il confronto col v2, `REV1_EXTRA='[["Pasta e fagioli",9]]'` per aggiungere piatti alla carta.

---

## BLOCCANTI

### B1. `splitAvail` taglia dentro un nome con « e » e il bot elimina il piatto (o ne segna finito un altro)
- **Messaggi (scritti):**
  - «togli la bruschetta e la tagliata rucola e grana è finita»
  - «togli la caprese e la porcini e salsiccia è finita»
  - «togli la marinara e le orecchiette broccoli e pancetta sono finite»
  - «togli la caprese e le tagliatelle zucchine e gamberi sono finite»
  - con «Pasta e fagioli» in carta: «togli la caprese e pasta e fagioli è finita»
- **Cosa fa oggi (output reale):**
  - pezzi `["togli la bruschetta e la tagliata rucola","grana è finita"]` → «Eliminati: *Bruschetta* e *Tagliata rucola e grana*. … Quale *Grana*? 1. *Gran misto di pesce gratinato per due* 2. *Gran misto di carne per due*». Menu: `Bruschetta 6 → —`, `Tagliata rucola e grana 20 → —`.
  - porcini: «Eliminati: *Caprese* e *Porcini*» (un'altra pizza) e «Intendi *Porcini e salsiccia*?».
  - orecchiette: `Menu Cena / Orecchiette broccoli e pancetta → —`, `Marinara → —`, `Paoletta → FINITO` (da «pancetta»).
  - tagliatelle: «Eliminati: *Caprese* e *Tagliatelle zucchine e gamberi*», poi una domanda su «*Cocktail di gamberi* finito».
  - pasta e fagioli: `Fagiolini lessi → FINITO` e «Quale *Pasta* tolgo? 1. Pasta al pesto 2. Pasta e fagioli…».
  - Il v2 sugli stessi messaggi risponde «Non trovo il piatto», senza scrivere nulla.
- **Cosa dovrebbe fare:** togliere X e segnare finito il piatto intero (per esempio «la tagliata rucola e grana»). In alternativa, non tagliare e passare il messaggio al modello. Mai eliminare il piatto dichiarato finito, mai toccarne un altro.
- **Gravità:** BLOCCANTE (scritture sbagliate, anche cancellazioni definitive).
- **Causa:**
  - `segment.ts:53` `AVAIL_TAIL=^(.*\S)\s+e\s+(…é|sono finit…)`: il `.*` goloso prende l'ULTIMA «e», cioè quella interna al nome.
  - `segment.ts:55` controlla solo che la parte sinistra cominci una richiesta.
  - La rete di sicurezza non scatta: in `engine.ts:43/145` il pezzo destro («grana è finita») produce una domanda o un abbinamento approssimativo, quindi `noEffect` è falso e la piega scrive il pezzo sinistro.
- **Correzione minima:** a destra della «e» esigere un articolo:
  `\s+e\s+((?:la|il|lo|le|i|gli|l|un|una)\s+(?:\S+\s+){0,4}?(?:é|sono)\s+…)`.
  Il `.*` goloso sceglie allora l'ultima «e» seguita da articolo:
  - «…bruschetta | la tagliata rucola e grana è finita» → giusto
  - «togli pasta e fagioli | e la caprese è finita» → resta giusto
- **Rischio di regressione:** «svuota i contorni e merluzzo è finito» (senza articolo) non verrebbe più tagliato e andrebbe al modello. Nel corpus `multi.json` e in `segment.test.ts` non ci sono casi di questo tipo: tutti gli atomi dei fuzz hanno l'articolo.

### B2. Una virgola dentro il nome, seguita da «è finito», taglia il nome
- **Messaggio (scritto):** con «Tagliata di manzo, rucola e grana» in carta, «togli la caprese, la tagliata di manzo, rucola e grana è finita». Victoria ha già un nome con la virgola: «Penne cremose con rucola, carne e zafferano».
- **Cosa fa oggi:**
  - pezzi `["togli la caprese, la tagliata di manzo","rucola e grana è finita"]` → «Eliminati: *Caprese* e *Tagliata di manzo, rucola e grana*», poi «Per «*Rucola e grana* finito»: …».
  - Su victoria, «le penne cremose con rucola, carne e zafferano sono finite» → pezzi `["le penne cremose con rucola","carne e zafferano sono finite"]` → «Non ho capito una parte», mentre il **v2 lo legge giusto** («Segnato finito *Penne cremose con rucola, carne e zafferano*»). Regressione, gravità MEDIA.
- **Cosa dovrebbe fare:** togliere la caprese e segnare finita la tagliata; nel caso delle penne, segnarle finite come fa il v2.
- **Gravità:** BLOCCANTE (eliminazione sbagliata); MEDIA la regressione sulle penne.
- **Causa:** `segment.ts:23` (e `:24`), ramo `\s*,\s*(?=(?:CONN\s+)?START)` con `AVAIL='(?:\S+\s+){1,5}?(?:é|sono)…'` (`:10`). Dopo una virgola, qualunque gruppo di 1–5 parole seguito da «è finito» apre un pezzo, anche senza articolo.
- **Correzione minima:** solo per la virgola, esigere che la disponibilità cominci con un articolo, cioè un'alternativa `AVAIL_ART` = `(?:la|il|lo|le|i|gli|l)\s+…` al posto di AVAIL nel ramo della virgola. A capo, «;» e punto restano come oggi.
- **Rischio:** «togli la caprese, merluzzo in umido è finito» (senza articolo) non verrebbe più tagliato. Nessun caso del genere nei test esistenti; i fuzz usano sempre l'articolo.

### B3. Cortesia davanti al comando, nello scritto senza virgola (o con «!» o emoji): «Prego!» e la richiesta si perde in silenzio
- **Messaggi (scritti):** «grazie togli la caprese», «perfetto togli la caprese», «ok grazie togli la caprese», «grazie mille! togli la caprese», «perfetto grazie 🙏 togli la caprese», «ok perfetto grazie! la marinara è finita».
- **Cosa fa oggi:** un pezzo solo, risposta «*Prego!* Se ti serve altro scrivimi pure.», menu invariato. Il v2 fa lo stesso. Per il ristoratore il messaggio sembra ricevuto, ma la caprese resta.
  - A voce lo stesso testo viene tagliato: «grazie mille togli la caprese» → `["grazie mille","togli la caprese"]`.
  - Con la virgola funziona: «grazie, poi togli…».
- **Cosa dovrebbe fare:** saltare la cortesia ed eseguire il comando.
- **Gravità:** BLOCCANTE. È identico al v2 in produzione, ma il segmentatore del v3 lo può chiudere.
- **Causa:**
  - `flat()` (`segment.ts:29`) trasforma «!», «?», «…» ed emoji in spazio.
  - `SPLIT` (`:23`) nello scritto taglia solo su `[;\n.,]` o su un connettivo; il verbo nudo dopo la cortesia non taglia mai.
  - A quel punto `rulesTurn` (`engine.ts:333`) legge l'intero e il v2 vede «grazie».
- **Correzione minima:**
  1. In `flat` tenere `!?…` ed emoji come separatori (mapparli su «!») e aggiungere a SPLIT/SPLIT_VOICE il ramo `\s*[!?…]+\s*(?=(?:CONN\s+)?START)`.
  2. In SPLIT (scritto) aggiungere `^(?:ciao|grazie(?:\s+mille)?|ok|okay|perfetto|va\s+bene|bene|buongiorno|…)(?:\s+(?:grazie|perfetto|ok|mille))*\s+(?=START)`. La lista è quella di `CHIT` (`engine.ts:40`).
- **Rischio:**
  - «c'è la caprese? togli la bruschetta» passerebbe da uno a due pezzi (è voluto).
  - Il «?» nella copia piana arriva anche a `startsRequest` e `AVAIL_TAIL`: va controllato, ma sono ancorati sul testo pulito ai bordi.
  - Le prove di `segment.test.ts` non hanno «!» o «?».

---

## ALTA

### A1. «e mi mandi», «e me lo mandi», «mi togli / mi metti»: il clitico e il presente non sono comandi
- **Messaggi:** «togli la caprese e mi mandi il menu alla carta», «togli la caprese e me lo mandi il menu alla carta» (scritti).
- **Oggi:** un pezzo solo → «*Non trovo il piatto* *mi mandi* non c'è nel Menu *Alla carta*: non ho cambiato niente.» La caprese non viene tolta e il PDF non parte. Il v2 dà la stessa risposta.
  - Varianti MEDIA, che vanno al modello: «mi togli la caprese e mi metti la bruschetta a 8» (scritto e vocale), «togli la caprese e ci metti la bruschetta a 8», «togli la caprese, mi mandi il menu alla carta?». Neanche il v2 legge «mi togli la caprese» da solo.
- **Dovrebbe:** togliere la caprese e mandare il PDF della Alla carta.
- **Gravità:** ALTA (risposta fuorviante: «mi mandi» trattato come nome di piatto).
- **Causa:**
  - `VERB` (`segment.ts:8`) e `VOICE_VERB` (`:20`) non hanno il clitico davanti né il presente «mandi/metti».
  - `NOT_BEFORE_NEG` (`:21`) blocca anche il taglio a voce dopo «mi»/«ci».
  - `tidy` toglie «mi» solo dentro `ASK_COURTESY` («mi puoi…»).
- **Correzione minima:** in `tidy` normalizzare `\b(?:mi|ci|me\s+lo|me\s+la|ce\s+lo)\s+(mandi|metti|togli|levi|cambi|segni)\b` in imperativo («manda», «metti», «togli»…), come già si fa per gli infiniti (`IMPERATIVE`).
- **Rischio:** «non mi togli la caprese» diventa «non togli…», che resta un pezzo letto male come oggi (va al modello). Nessuna prova esistente usa «mi mandi».

### A2. «metti la caprese e la bruschetta a 8»: scrive metà e fa una domanda sbagliata
- **Messaggio (scritto):** «metti la caprese e la bruschetta a 8» (prezzo comune).
- **Oggi:** pezzi `["metti la caprese","la bruschetta a 8"]` → «*Bruschetta*: ora costa 8,00 €. … Per «mettere *caprese*»: Nel *Menu Giorno* o nel *Menu Cena*?». La Caprese esiste già nella Alla carta: rispondendo «cena» si crea un doppione e il prezzo della caprese non cambia. Il v2 risponde «Non trovo il piatto».
- **Dovrebbe:** chiedere, oppure leggere entrambi i prezzi. Mai proporre di creare la Caprese come piatto nuovo.
- **Gravità:** ALTA.
- **Causa:** `VERB` (`segment.ts:8`), ramo `(?:la|il|…)\s+\S+(?:\s+\S+){0,3}?\s+a\s+\d`, più `CONN` «e» (`:23`): «e la bruschetta a 8» apre un pezzo anche quando il «a 8» vale per entrambi.
- **Correzione minima:** non tagliare su « e » + coda di prezzo quando la parte sinistra è «metti/inserisci/aggiungi + nome» senza locuzione «nei X» e senza prezzo proprio. L'intero allora va al modello.
- **Rischio:** il caso «nei dolci metti tiramisù a 5 e il fritto misto a 15» (`segment.test.ts`, V3R) ha la locuzione «nei», quindi non cambia; «metti il completo a 16.90 e mandami il menu» non ha coda di prezzo a destra.

### A3. `tidy` trasforma una domanda in un comando
- **Messaggi (scritti):** «mi puoi dire se il merluzzo in umido è finito?», «potresti controllare se la caprese è finita?».
- **Oggi:** tidy produce «dire se il merluzzo in umido è finito», che il lettore prende per disponibilità → «*Non trovo il piatto* *dire se il merluzzo in umido* non c'è nel menu … Scrivimi il nome come è in carta.». Il v2 risponde «Non ho capito».
- **Dovrebbe:** trattarla come domanda (al modello o risposta informativa), non come un piatto sconosciuto.
- **Gravità:** ALTA (risposta fuorviante). Oggi non scrive, ma con un nome che combacia per approssimazione la stessa forma scriverebbe un «finito».
- **Causa:** `segment.ts:38–40`: `ASK_COURTESY` toglie «mi puoi»/«potresti» e il «?» finale qualunque sia il verbo che segue.
- **Correzione minima:** applicarla solo se segue un comando, con il lookahead `(?=(?:<chiavi di IMPERATIVE>|<VERB>)\b)` al posto di `(?=\S)`. Dopo «dire/controllare/vedere/sapere» si lascia tutto com'è, «?» compreso.
- **Rischio:** il vocale di Ale «Puoi cambiare… nascondermi…» resta coperto (verbi in IMPERATIVE). Nessuna prova esistente usa «puoi dire».

### A4. «no, …» e «sì, …» con niente aperto: testo che contraddice la scrittura
- **Messaggi (scritti):** «no, togli la caprese», «sì, togli la caprese».
- **Oggi:**
  - pezzi `["no","togli la caprese"]` → «*Ok: questa parte non l'ho fatta.* Se vuoi tornare indietro… *Menu Alla carta aggiornato* … Eliminato: *Caprese*.» Il v2 elimina e basta.
  - per il «sì»: «*Non c'è niente da confermare* Dimmi cosa cambio nel menu… Eliminato: *Caprese*.»
- **Dovrebbe:** saltare il «no/sì» quando non c'è domanda né piano, come si fa per la cortesia (§6c).
- **Gravità:** ALTA (il ristoratore legge «non l'ho fatta» o «niente da confermare» e poi vede la scrittura).
- **Causa:** il segmentatore isola «no»/«sì» (virgola + START, `segment.ts:23`); `CHIT` (`engine.ts:40`) non li comprende, quindi in `rulesTurn` (`engine.ts:302`) il pezzo diventa una risposta fissa.
- **Correzione minima:** in `rulesTurn`, con stato IDLE senza `pending`, saltare i pezzi «sì/si/no/ok sì» come `CHIT`.
- **Rischio:** il corpus V3R su «no, togli X» e «sì, e mandami…» con una domanda o un piano aperto non cambia, perché la regola vale solo da stato vuoto.

---

## MEDIA (letto dalle regole se tagliato bene, oggi va al modello o rifiuta)

1. **A voce, i nomi «… al/alla/in + parola» bloccano il taglio.**
   - Messaggi (vocali): «togli il merluzzo in umido mandami il menu giorno», «togli il nodino alla griglia mandami il menu cena», «togli gli spaghetti alla carbonara mandami il menu alla carta», «togli la pasta al pesto metti la marinara a 7», «mandami il menu alla carta togli la caprese».
   - Oggi: un pezzo → «*Non ho capito*». Con «e» in mezzo funziona.
   - Causa: `NOT_BEFORE_VOICE` (`segment.ts:22`), il secondo lookbehind `(?:…|al|alla|ai|agli|alle|in|…)\s+\S+` prende «in umido», «alla griglia», «al pesto», «alla carta».
   - Correzione: togliere `al|alla|ai|agli|alle|in` dalla lista e aggiungere solo `(?<!\balla\s+carta)` quando è preceduto da «menu/nel menu».
   - Rischio: «nel menu alla carta metti…» va riprovato; le prove di `segment.test.ts` con «nei dolci (del menu giorno) metti» non cambiano.
2. **«!», «?», «…» fra due richieste non tagliano (scritto).**
   - Messaggi: «togli la caprese! mandami il menu alla carta», «togli la caprese? mandami…», «c'è la caprese? togli la bruschetta», «quanto costa la caprese? togli la bruschetta», «togli la caprese…mandami il menu alla carta».
   - Oggi: «Non ho capito». La correzione è quella di B3, punto 1.
3. **Disponibilità invertita come seconda richiesta.**
   - Messaggi: «togli la caprese, è finito il merluzzo in umido», «togli la caprese, sono finite le carote prezzemolate».
   - Oggi: «Non ho capito». Da sole il v2 le legge («è finito il merluzzo in umido» → Segnato finito).
   - Causa: START (`segment.ts:10–11`) non ha `(?:é|sono)\s+(?:finit|esaurit|terminat)\w*\s+(?=[a-z])`; aggiungerlo.
   - Rischio: basso.
4. **Elenco «un piatto per riga» con l'articolo e il prezzo.**
   - Messaggio: «nei primi del menu cena metti⏎la carbonara a 10⏎l'amatriciana a 9».
   - Oggi: pezzi `["nei primi del menu cena metti","la carbonara a 10","l'amatriciana a 9"]` → «Non ho capito una parte». Il **v2 scrive l'elenco**; senza articoli il v3 lo legge bene.
   - Contraddice §6c («un elenco un piatto per riga resta intero»).
   - Causa: il ramo a capo di `SPLIT` (`:23`) con la coda di prezzo di `VERB`.
   - Correzione: non tagliare l'a capo quando il pezzo prima finisce con il verbo di una locuzione («… metti», «… inserisci», «sono:»).
5. **Riempitivi a voce e «basta così».**
   - Messaggi: vocale «ciao allora niente volevo dirti che la caprese è finita» → pezzo «niente volevo dirti che»; scritto «togli la caprese e basta così» → pezzo «basta così». Entrambi vanno al modello.
   - Causa: `VERB` `niente\s+(?:piu\s+)?(?=[a-z])` e `basta\s+…(?=[a-z])` (`:8`) accettano qualunque parola dopo.
   - Correzione: esigere un articolo o un nome dopo «niente/basta», escludendo «così», «volevo», «ti», «senti».
6. **Il tetto di 6 passi conta anche il «ciao».**
   - Messaggio: «ciao, togli la caprese, la bruschetta a 7, la margherita è finita, la marinara è finita, il merluzzo in umido è finito, mandami il menu alla carta».
   - Oggi: «*Troppe cose in un messaggio* Non ho cambiato nulla.». Lo stesso messaggio senza «ciao,» fa tutte e 6 le cose.
   - Causa: `engine.ts:292` controlla `pieces.length>MAX_STEPS` prima di scartare `CHIT`; contare solo i pezzi non di cortesia.
7. **Vocale «grazie mille togli la caprese» (una richiesta sola): piano numerato da confermare.** Probabilmente la cortesia conta come passo (`engine.ts:317`); da verificare. È una conferma in più, non un errore.
8. **«la margherita a 8 euro e 50» (scritto e vocale) → «Non ho capito».** `tidy` (`segment.ts:42`) normalizza solo «8 e 50» e solo a voce; aggiungere `(\d{1,3})\s*(?:euro|€)\s+e\s+(\d{2})\b` → `$1,$2 euro` per tutti e due. Il v2 legge «a 8,50 euro».

## Scelte documentate (non difetti)
- La «e» nuda non taglia davanti a «è finito» (§6c): «pasta e fagioli è finita» resta un piatto solo. Verificato.
- Un vocale con più pezzi diventa sempre un piano da confermare (§1.17, §6c).

## Nota fuori perimetro (risposte)
Nei casi di B1 la domanda arriva spezzata: «Per «*Grana* finito»: ⏎ Per tornare come prima scrivi *annulla*… ⏎ Quale *Grana*? … Questa parte non l'ho fatta.: rispondi col numero». Il soggetto è separato dalla sua domanda dalla riga «annulla», e «fatta.:» ha la punteggiatura doppia.
