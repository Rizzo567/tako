# Revisione 2: percorso modello e piano numerato (bot v3)

**Bersaglio**: `/Users/manuel/Projects/Tako/Tako-bot-vocali`, ramo `codex/manuel-bot-v3-1106`, codice com'è oggi (nessun file sorgente toccato).
**Prove**: 86 conversazioni in tutto.
- 30 messaggi singoli di sondaggio, per vedere quali arrivano al modello: `tests/bot-v3/_rev2-probe.test.ts`, con `PROBE='m1||m2'` e `CONF=` per la fiducia del passo `other`.
- 50 scenari con il lettore finto a piano: `tests/bot-v3/_rev2-scen.test.ts`, con `SC=<prefisso>`.
- 7 conversazioni con il **lettore Haiku vero** (`HaikuPlanReader` + `parsePlan`) e l'API Anthropic finta (`runConversation({anthropic})`): `tests/bot-v3/_rev2-haiku.test.ts`.

Comando: `cd /Users/manuel/Projects/Tako/Tako-bot-vocali && SC=Q npx vitest run tests/bot-v3/_rev2-scen.test.ts`. Menu di prova: Victoria.

Per mandare il messaggio al modello ho usato frasi che le regole non leggono («quella roba della …»): in ogni scenario ho controllato con un contatore che il lettore fosse chiamato. Nelle conversazioni con il lettore finto, `{alias:'alla carta'}` si vede come «Menu «alla carta»»: è un effetto del lettore finto (il parser vero dà `{id}`), non un difetto.

---

## BLOCCANTI

### B1. Il modello fallisce → si torna alla lettura «golosa» che le regole avevano scartato → «cena» svuota l'intero Menu Cena
**Conversazione**: «togli caprese e bruschetta e mandami tutto», poi «cena».
- Lettore finto: `[{kind:'other',confidence:0}]`, cioè errore, timeout o piano non valido.
- Riprodotto anche **con il lettore Haiku vero** (`_rev2-haiku.test.ts`, caso `H-invalid-step-fallback`): Haiku risponde con un piano di 3 passi, uno dei quali è `remove` con `names:['']`. `parsePlan` scarta tutto il piano e `fail()` restituisce `other` a fiducia 0.

**Cosa fa oggi**
- Al primo messaggio: «Nel *Menu Giorno* o nel *Menu Cena*? Rispondi col nome del Menu.» (stato `ask_menu`). La domanda non dice di cosa si parla e non accenna a caprese o PDF.
- A «cena»: «*Menu Cena svuotato* Ho eliminato tutti i 10 piatti…».
- Menu: i 10 piatti del Menu Cena passano da presenti a eliminati (Tagliolini, Gnocchi, Orecchiette, Impepata, Fritto di anelli, Scaloppine, Nodino, Zucchine, Insalata mista, Patate al forno). Caprese e bruschetta restano.
- Da vocale (Q2) succede lo stesso.

**Cosa dovrebbe fare**: «Non ho capito una parte… non ho fatto niente», con l'elenco delle parti. Mai una scrittura nata da una lettura che `rulesTurn` aveva rifiutato apposta. Mai una scrittura diretta da un vocale con più richieste.

**Causa**: `apps/server/src/bot-v3/engine.ts:384`. Se il modello fallisce, `readRules(text)` sull'intero messaggio viene eseguito subito con `fold(...)`, senza `withLost` e senza piano a voce. Con più pezzi, però, `rulesTurn` arriva al modello solo se l'intero NON vince (`wholeWins` falso, :325, oppure :322). Il ripiego quindi esegue proprio la lettura scartata. In più, a `haiku.ts:38` un solo passo non valido rende non valido tutto il piano, quindi questo ramo scatta anche senza timeout.

**Correzione minima**: a :384 usare il ripiego solo se `segment(text)`, tolti i pezzi CHIT/COURTESY, dà ≤1 pezzo e il messaggio non è un vocale. Altrimenti `withLost(fixed(R3.PLAN_UNCLEAR,st,snap))`.

**Rischio di regressione**: il caso V3R-98 di `multi.json` (riga ~4505, «ok perfetto, nei dolci del menu giorno inserisci…», nota «piano a fiducia 0 = modello fallito: si ripiega…») ha un solo pezzo dopo la cortesia: con la condizione proposta resta verde. Da riguardare `fuzz*.test.ts`, se qualche lettore finto restituisce fiducia 0.

### B2. Copertura troppo larga: un passo di un altro genere «copre» una richiesta persa, che sparisce in silenzio
**Conversazione 1 (B1)**: «quella roba della bruschetta finita, la caprese toglila».
- Lettore finto: `[availability bruschetta false]`. Il modello ha perso «togli la caprese».

Cosa fa oggi: «*Serve una conferma* Segno *Bruschetta* finito? … Rispondi *sì*…». Della caprese non dice nulla e il menu resta invariato.

**Conversazione 2 (B2)**: «la caprese a 12, tiramisu mettilo nei dolci a 5, quella roba della bruschetta a 7».
- Lettore finto: `[price caprese 12, price bruschetta 7]`.

Cosa fa oggi: piano «1. *Caprese* a 12 € 2. *Bruschetta* a 7 € … rispondi *sì*». Il tiramisù manca e non c'è nessuna nota.

**Cosa dovrebbe fare**: «La parte «la caprese toglila» non l'ho capita: riscrivimela da sola» (e lo stesso per il tiramisù).

**Causa**: `engine.ts:358` (`if(classes.some(k=>kinds.has(k)))return false`). Basta che ci sia **un** passo qualsiasi di un genere compatibile, anche se appartiene a un altro pezzo. Le classi sono larghe (`KIND_OF`, :339–350): «togli» comprende `availability`, `list`, `swap`, `clear`; «metti» comprende `price`.

**Correzione minima**: in `uncovered`, se i pezzi-richiesta sono più numerosi dei passi non-`other`, il genere da solo non basta. Un pezzo è coperto solo per nome (`names`/`sigWords`) o da un passo «senza nome» (pdf, clear) del genere giusto. Ogni passo copre al massimo un pezzo.

**Rischio di regressione**: casi V3R con pronomi («toglila», «mettilo») in cui il modello usa il nome in carta. Da girare `multi.json` (casi con `partLost`, righe ~4810, ~4843, ~5208) e `fuzz-vocali`.

### B3. Cortesia contata, non riconosciuta: una parte non capita viene buttata senza dirlo
**Conversazione**: «ok perfetto. togli la caprese. quella cosa della bruschetta di ieri».
- Lettore finto: `[remove caprese, other 'quella cosa della bruschetta di ieri' conf 0.3]`.

**Cosa fa oggi**: «*Serve una conferma* Tolgo *Caprese* dagli *Antipasti di terra* del Menu *Alla carta*? …». Della parte sulla bruschetta non dice nulla. Menu invariato.

**Cosa dovrebbe fare**: «Non sono sicuro di «quella cosa della bruschetta di ieri»: questa parte non la faccio…». È lo stesso commento del codice: «quella cosa di ieri» NO, è una richiesta non capita.

**Causa**: `engine.ts:377–378`. Se `others<=chatty` (il numero di pezzi di sola cortesia, qui «ok perfetto»), si tolgono **tutti** i passi `other`, senza guardare quale pezzo rappresentino. In produzione `other.text` è sempre l'intero messaggio (vedi A4), quindi l'abbinamento per testo è comunque impossibile. `uncovered` non recupera il caso perché «quella cosa…» non comincia una richiesta.

**Correzione minima**: togliere gli `other` solo se il numero di pezzi *non* di cortesia è ≤ al numero di passi non-`other`.

**Rischio di regressione**: casi «ciao, come va? mandami il menu cena» → `[other, pdf]` (un pezzo non di cortesia, un passo): restano verdi.

### B4. Vocale: un «sì» letto dal modello esegue subito il resto del messaggio, senza piano
**Conversazione (E1)**:
1. Messaggio scritto «quella roba della bruschetta a 7 e mandami il menu alla carta», lettore finto `[price bruschetta 7, pdf alla carta]`. Risposta: piano a 2 passi.
2. **Vocale** «procedi pure poi togli la caprese», lettore finto `[yes]`.

**Cosa fa oggi**: «*Prezzo cambiato* … *Ecco il PDF* … *Menu Alla carta aggiornato* … Eliminato: *Caprese*.»
- Bruschetta 6 → 7.
- **Caprese eliminata**, anche se non era in nessun piano mostrato.

**Cosa dovrebbe fare** (SPEC §6c: «Da un VOCALE il resto non si esegue: diventa un piano nuovo da confermare»): piano «1. Bruschetta a 7 € 2. PDF 3. Tolgo Caprese», da confermare.

**Causa**: `engine.ts:369`. Viene chiamato `answerPlan(state,text,snap,{forced:'yes'})` **senza** `voice:o.voice`, quindi il ramo di :279 non scatta e i pezzi restanti, letti dalle regole, vengono eseguiti subito con `fold` (:280).

**Correzione minima**: passare `{forced:'yes',voice:o.voice}` (e lo stesso per `forced:'no'`, :370).

**Rischio di regressione**: basso. Riguarda solo i vocali con piano aperto e «sì» letto dal modello.

Nota: nel testo scritto lo stesso caso (E2) esegue il resto dopo il «sì». È coerente con la regola «sì, e mandami il menu = piano poi il resto» (scelta), anche se qui il «sì» l'ha letto il modello.

---

## ALTA

### A1. Il Menu «implicito» del piano è il primo omonimo: il piano dice un Menu e al «sì» se ne usa un altro, oppure inventa «è quello di cui parliamo»
Causa comune: `engine.ts:243`. `impliedMenu` → `byName` prende il **primo** piatto con quel nome (`snap.items.find`). L'Insalata mista esiste in Giorno, Cena e Alla carta, quindi il primo trovato è sempre il Menu Giorno. L'esecuzione invece lascia decidere il v2: un prezzo va dove c'è un prezzo (Alla carta), «togli» chiede quale.

**H1**: «quella roba della insalata mista a 5 e poi il pdf» → `[price insalata mista 5 menu:null, pdf menu:null]`, poi «sì».
- Piano: «1. *Insalata mista* a 5 € 2. Ti mando il PDF del *Menu Giorno*».
- Al «sì»: «Nel PDF c'è il Menu *Alla carta*», e il prezzo cambia in Alla carta (4 → 5). **Il PDF non è quello promesso.**

**T2**: «quella roba della insalata mista a 5 e nei contorni metti patate lesse» → `[price…, list Contorni menu:null]`.
- Piano: «Nei *Contorni* del *Menu Giorno* (non l'hai detto: è quello di cui parliamo) aggiungo: patate lesse».
- Al «sì»: «A che prezzo metto *Patate lesse* nei *Contorni*?». Il Menu Giorno è a prezzo fisso, quindi i piatti vanno nell'Alla carta, non nel Giorno promesso.

**T1**: «quella roba della insalata mista finita e svuota i contorni» → `[availability insalata mista false, clear Contorni menu:null]`.
- Piano: «2. Svuoto *Contorni* del *Menu Giorno* (non l'hai detto: è quello di cui parliamo)». Il titolare non ha mai parlato del Menu Giorno; senza piano il v2 avrebbe chiesto quale Menu.
- Al «sì»: Carote prezzemolate, Fagiolini lessi e Insalata mista del Menu Giorno vengono eliminati, poi arriva «Quale *Insalata mista*? 1. Menu Cena 2. Alla carta… Questa parte non l'ho fatta.: rispondi col numero».

**T5**: stesso schema con «toglila e mandami il pdf»: PDF del Menu Giorno inventato.

**Cosa dovrebbe fare**: se il nome è in più Menu, nessun Menu implicito («ti chiedo quale»). Meglio ancora: ricavare il contesto da un'esecuzione a secco del passo (`step(IDLE,asRules(s),sn).ctxMenuId`), cioè dallo stesso v2 che poi eseguirà.

**Correzione minima**: `byName` restituisce `undefined` se i piatti trovati stanno in più Menu.

**Rischio di regressione**: il caso del giro 5 «mandami il pdf» dopo un passo sulla Cena (V3R del 06/11, `describeIntent` con `ctxMenu`) resta verde se il piatto è unico.

### A2. Conflitti §1.18 inventati fra piatti diversi che hanno una parola in comune (≥4 lettere)
Lettori finti con nomi esatti, tutti a fiducia 0,95:
- **A1** `[price insalata mista 5 (alla carta), price insalata verde 4]` → «Su *Insalata mista* mi dici due cose diverse (5 € e 4 €): questa parte non la faccio». Nessuno dei due prezzi viene scritto.
- **A2** `[price tagliata rucola e grana 22, price tagliata con funghi porcini e panna 26]` → «Su *Tagliata rucola e grana* mi dici due cose diverse (22 € e 26 €)».
- **R22** `[price bruschetta 7, price bruschetta victoria 9]` (due piatti veri in carta) → «Su *Bruschetta* mi dici due cose diverse (7 € e 9 €)».
- **A3** `[remove insalata verde, price insalata mista 5]` → «Su *Insalata mista* mi dici due cose diverse (5 € e **tolto**)». La richiesta «togli l'insalata verde» sparisce ed è attribuita al piatto sbagliato.
- Succede **anche dalle regole, senza modello**: «la bruschetta a 7, la bruschetta victoria a 9» e «togli la insalata verde, la insalata mista a 5» danno lo stesso esito, perché `rulesTurn` usa `planConflicts` (:299).

**Cosa dovrebbe fare**: due piatti diversi = due passi, nessun conflitto.

**Causa**: `engine.ts:227` (`removers`), `:230` (`hit`: basta una parola ≥4 lettere in comune), `:231` (`removed`).

**Correzione minima**: risolvere ogni nome nei piatti in carta (esatto, oppure unico per inclusione) e dare conflitto solo se gli insiemi di id si intersecano. Usare la vicinanza di parole solo se il nome non corrisponde a nessun piatto.

**Rischio di regressione**: V3R-114…116 (arrosticini 7/8, stesso nome) restano verdi. Da verificare i fuzz «3 conflitti».

### A3. «Togli X» + «metti X altrove» passa nel piano e al «sì» viene rifiutato
**Conversazione (D1)**: «quella roba della caprese toglila e rimettila negli antipasti di mare» → `[remove caprese, list Antipasti di mare ['caprese']]`, poi «sì».

**Cosa fa oggi**
- Piano: «1. Tolgo *Caprese* 2. Nei *Antipasti di mare* … aggiungo: caprese … rispondi *sì* e faccio tutto».
- Al «sì»: «*Non ho cambiato nulla* Nello stesso messaggio mi dici due cose diverse su *Caprese*.» Menu invariato.

**Cosa dovrebbe fare**: la domanda di conflitto va fatta **prima** del piano, mai dopo un «sì».

**Causa**: `planConflicts` (:223–239) guarda solo prezzo e disponibilità, mentre `conflicts()` nella piega (:94–95, :151) guarda anche `list`/`in`/`names` contro i piatti tolti.

**Correzione minima**: in `plan()` (:248), prova a secco della piega con `asRules` e `strict:false`. Se ne esce `conflict`, mostrare la domanda di conflitto invece del piano. In alternativa, estendere `removed` a `list.names`, `swap.in` e `restore`.

**Rischio di regressione**: basso. Nessun caso del corpus si aspetta un piano con «tolgo X» + «aggiungo X».

### A4. In produzione la parte «incerta» citata è l'intero messaggio
**Conversazione (lettore Haiku vero, `H-other-text-intero`)**: «ok perfetto, quella roba della bruschetta a 7 e poi quella cosa di ieri sulla caprese». Haiku risponde `[price bruschetta 7, other conf 0.3]`.

**Cosa fa oggi**: «1. *Bruschetta* a 7 € … Non sono sicuro di «ok perfetto, quella roba della bruschetta a 7 e poi quella cosa di ieri sulla ca»: questa parte non la faccio». Il titolare legge che non verrà fatta nemmeno la bruschetta, che però è nel piano.

**Cosa dovrebbe fare**: citare solo la parte incerta.

**Causa**: `apps/server/src/bot-v2/haiku.ts:185` (`case 'other':return done({kind:'other',text})` usa il testo intero) e lo schema senza un campo per la parte. Il corpus non lo vede perché i lettori finti mettono in `text` il pezzo giusto. Colpisce `planUnsure`/`planUnclear` (`replies.ts:21`, `:24`) e il caso B3.

**Correzione minima**: in `parsePlan` (`haiku.ts:38`), per `other` usare `phrase` se non è vuoto. In `PLAN_RULES` aggiungere: «per un passo other metti in phrase la parte che non capisci». Senza `phrase`, scrivere «una parte del messaggio» invece della citazione.

**Rischio di regressione**: nullo sul corpus. Il v2 non è toccato se la modifica sta in `parsePlan`.

### A5. «sì» del modello con riserve non riconosciute: «senza», «meno»
**Conversazioni (F1, R19)**: piano «1. *Bruschetta* a 7 € 2. Tolgo *Caprese*», poi «fai tutto senza la caprese» oppure «fai tutto meno la caprese». Lettore finto `[yes]`, cioè un modello che sbaglia.

**Cosa fa oggi**: bruschetta 6 → 7 e **Caprese eliminata**, contro quello che il titolare ha scritto.

**Cosa dovrebbe fare**: la guardia `YES_HEDGED` esiste proprio per questi errori del modello, quindi il piano dovrebbe cadere con «Lascio stare…».

**Causa**: `engine.ts:260`. Mancano `senza|meno|escluso|esclusa|salvo|fuorch[eé]|a parte`.

**Correzione minima**: aggiungere queste parole.

**Rischio di regressione**: «sì senza problemi» farebbe cadere il piano (lato sicuro).

### A6. Un «sì, e …» letto dal modello porta un passo `other` dentro il piano, e al «sì» il v2 lo esegue
**Conversazione (R1)**: piano a 2 passi, poi «ottimo fai pure, e poi quella cosa di ieri» → `[yes, other 'quella cosa di ieri' 0.3]`, poi «sì».

**Cosa fa oggi**
- Piano esteso: «3. Questa parte non l'ho capita: «quella cosa di ieri» … rispondi *sì* e faccio tutto».
- Al «sì»: oltre ai due passi, compare «*Non posso tornare al menu di ieri*… Scrivimi i piatti di oggi». È il v2 che reagisce al testo del passo `other`, eseguito come regola.

**Cosa dovrebbe fare**: tenere fuori dal piano i passi `other` e quelli con fiducia <0,8, con la nota `planUnsure` (come fa :401).

**Causa**: `engine.ts:369`, che chiama `plan(prev,[...state.steps,...rest])` senza il filtro sui passi incerti; poi `asRules` (:278) li rende «sicuri».

**Correzione minima**: dividere `rest` in sicuri e incerti; piano dei sicuri, nota per gli incerti.

**Rischio di regressione**: basso.

---

## MEDIA

- **M1. Il piano esteso supera il tetto di 6 passi (G1).** Piano di 5 prezzi + «ottimo fai pure, e togli anche wurstel, tonno e siciliana» → `[yes, remove×3]` → piano «1…8» da confermare; al «sì» si fanno tutti e 8 (§7: tetto 6). Causa: `engine.ts:369` e `:279`, che non controllano `MAX_STEPS`. Correzione: se il totale supera `MAX_STEPS`, rispondere `TOO_MANY` e lasciare aperto il piano di prima.
- **M2. 13 passi da Haiku danno «Non ho capito» invece di «Troppe cose in un messaggio».** Lettore vero, caso `H-13-steps`. Da 7 a 12 passi il messaggio è corretto. Causa: `haiku.ts:37` (`steps.length>12 → null`, quindi `fail`). Correzione: oltre 12 passi restituire un segnale che il motore traduce in `TOO_MANY`, oppure alzare il limite di `parsePlan`.
- **M3. «tutti» / «tutti e due» col piano aperto fanno cadere il piano.** Risposta: «Lascio stare quello che ti avevo elencato… *Non ho capito*». Lo SPEC §6c dice: «numero/insieme/tutti → Qui mi serve solo sì o no». «1» e «insieme» invece funzionano. Causa: `engine.ts:267–268`; `shortAnswer` non dà `all` per «tutti» (è in `CHIT` del v2). Correzione: in `answerPlan`, `/^tutt[ie](?: e (?:due|tre))?$/` → `PLAN_YES_OR_NO`.
- **M4. Passi uguali ripetuti non vengono deduplicati (R20).** `[price bruschetta 7, price bruschetta 7]` → piano «1. *Bruschetta* a 7 € 2. *Bruschetta* a 7 €» (§1.18: dedup silenzioso). Correzione: in `plan()`, togliere i passi con lo stesso JSON.
- **M5. Svuota nel piano: al «sì» arriva una seconda conferma non annunciata (T3).** Piano «2. Svuoto *Contorni* del Menu *Alla carta*»; al «sì»: «Vuoi eliminare questi 3 piatti…? Rispondi *sì*». Il lato è sicuro, ma il piano diceva «faccio tutto». Correzione: in `describeIntent` (`replies.ts:80`) aggiungere «(ti chiederò conferma)» come per `delete_menu`, quando il sottomenu ha piatti visibili.
- **M6. Sostituzione con un piatto già in carta + prezzo (R21).** `[swap out bruschetta in caprese, price caprese 12]`; al «sì»: «*Manca il prezzo*… questa parte non l'ho fatta» (la sostituzione non avviene) e Caprese 10 → 12. Il piano aveva promesso «Tolgo Bruschetta e metto caprese». È già annotato in STATO (caso «nachos cheddar»): lo riporto solo perché nel piano la promessa non viene mantenuta.
- **M7. Testi composti rotti dopo il «sì».**
  - H2/T2: «Per «mettere *patate lesse* nei *Contorni*»:» e poi, separato dalla domanda, «Per tornare come prima scrivi *annulla*…». Causa: `replies.ts:136`; `isQuestion` (:116) non riconosce il paragrafo «Per «…»:», quindi la riga sull'annulla finisce in mezzo.
  - T1: «Questa parte non l'ho fatta.: rispondi col numero». Causa: `replies.ts:143`; la sostituzione di «Non ho cambiato niente» lascia «.:».
- **M8. Piano Haiku non valido per un solo campo: la nota indica la parte sbagliata.** Caso `H-negative-price`, prezzo −7. Risposta: «La parte «mandami il menu alla carta» non l'ho capita», mentre il problema era il prezzo. Non viene scritto niente, quindi il danno è solo nel testo. Stessa radice di B1 (`haiku.ts:38`).

---

## Verificati e corretti (nessun difetto)
- Scadenza del piano a 10 minuti (K1): «sì» tardivo → «Non c'è niente da confermare», nessuna scrittura.
- «1» e «insieme» col piano aperto (K2, R15) → «Qui mi serve solo sì o no» con il piano ripetuto. `number` letto dal modello (R16): stesso esito.
- Messaggio nuovo col piano aperto (K3): «Lascio stare quello che ti avevo elencato», poi il comando; un «sì» successivo non scrive niente.
- «sì ma non la caprese» (K4): il piano cade (scelta SPEC).
- «no, mandami il menu cena» (K5) e «lascia stare, la caprese però toglila» letto dal modello (R17): piano scartato, poi PDF / conferma.
- «sì, e togli anche la marinara» scritto (K6): scelta SPEC. A voce (K7): piano esteso, poi «sì».
- Piano sopra una domanda «quale Menu?» (R8): con «no» la domanda ritorna, con il soggetto.
- Piano sopra «a che prezzo?» (R12) e sopra una proposta (O1): restano sotto e tornano dopo il «sì».
- 7 passi (M1 / `H-7-steps`) → «Troppe cose in un messaggio».
- Menu inesistente e prezzo negativo da Haiku: niente scritto.
- Lettore che lancia un'eccezione (P1) → «Non sono riuscito a leggere il menu».
- Passo incerto + passo sicuro (N1): piano con il solo passo sicuro, più la nota.
- Piatto creato e prezzato nello stesso piano (I1): ok.
- Disponibilità senza `available` (J1): il parser vero la rifiuta, quindi non si verifica in produzione. Scartato.

## Fuori perimetro (percorso delle sole regole, nessun modello): segnalati, non analizzati
- «togli la caprese, poi quella roba della bruschetta toglila pure» → «Non trovo il piatto *quella roba della bruschetta toglila pure*»: la **caprese non viene tolta e non se ne parla**.
- «elimina il menu cena, quella roba della caprese a 12» → solo la domanda svuota/elimina; il prezzo della caprese sparisce in silenzio.
- «metti carbonara nei primi del menu giorno e poi quella roba della caprese a 12» → crea il piatto «Quella roba della caprese» nei Primi del Menu Giorno.
- Vocale «togli la caprese poi mandami il menu cena poi quella roba» → piano a 2 passi; «quella roba» non viene nominata.

File di prova lasciati: `tests/bot-v3/_rev2-probe.test.ts`, `tests/bot-v3/_rev2-scen.test.ts`, `tests/bot-v3/_rev2-haiku.test.ts`. Nessun sorgente, test esistente o JSON modificato; niente commit, rete o DB.
