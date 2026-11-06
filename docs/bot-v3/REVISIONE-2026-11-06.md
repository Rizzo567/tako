# Bot v3 — batteria di revisione del 06/11/2026 (4 revisori Opus 5.5 orchestrati, 561 conversazioni)

Richiesta di Manuel: «batteria di test in ricerca di bug tramite un agente Opus 5.5 orchestrato; report finale di tutti i bug e come risolverli senza regredire».
Metodo: quattro revisori indipendenti con perimetri disgiunti (segmentatore/testo 140 msg; percorso modello e piano 86; piega/coda/domande 99; vocali e testi 221),
solo lettura dei sorgenti e prove scratch sul motore reale (menu Victoria, lettore Haiku finto; 6 prove col lettore vero e API finta). Ogni difetto è riprodotto
con l'output copiato. I rapporti completi: `scratchpad/review-{1,2,3,4}-*.md` della sessione (copiati in `docs/bot-v3/revisione-2026-11-06/`).
Stato: colonna «Esito» aggiornata man mano (FATTO = corretto, provato, online; PIANO = correzione decisa, da fare; SCELTA = comportamento documentato).
**Lotto 1 (v239, 06/11 12:50)**: tutti i 10 bloccanti e 16 alti corretti; 889/889, fuzz 0/600, 0/250, 0/300; casi del revisore 1: 24/33 verdi (erano 0/33). **Lotto 2 (v240, 06/11 13:00)**: tutti gli alti restanti + i medi che toccano il menu o le domande (grammatica «Segno finito: *X*», «Svuoto i *Primi*», nomi veri dei Menu, «tutti» col piano, >12 passi, passi identici, «in umido» a voce, «?!…» separano, elenco per riga, «basta così», «8 euro e 50»). **Lotto 3 (v241, 06/11 13:20)**: anche gli 8 medi di sola forma (titoli una volta in testa, «Attenzione» coi piatti e testo giusto per lo svuota, «1 di N» con la coda vecchia, conferme annunciate nel piano, piatto creato e toccato fuori dal piano con nota, nomi storpiati corretti se univoci, «c'è X? togli Y»). Tutti i 67 difetti della batteria chiusi.

## Bloccanti (scrittura sbagliata o richiesta persa in silenzio)
| # | Dove | Difetto | Causa | Correzione | Esito |
|---|---|---|---|---|---|
| B1 | segmentatore | «togli la bruschetta e la tagliata rucola e grana è finita» → taglio sull'ULTIMA «e» dentro il nome: elimina la Tagliata, chiede «Quale Grana?» | `splitAvail` (`AVAIL_TAIL`) non esige l'articolo a destra | a destra della «e» serve un articolo (la/il/le/…); stesso vincolo per il ramo virgola+«è finito» | FATTO v239 |
| B2 | segmentatore | «togli la caprese, la tagliata di manzo, rucola e grana è finita» → virgola dentro il nome taglia il nome | ramo virgola + `AVAIL` senza articolo | come B1 | FATTO v239 |
| B3 | segmentatore | «grazie togli la caprese», «perfetto grazie 🙏 togli la caprese» → «Prego!» e niente (identico al v2) | cortesia iniziale senza virgola; «!?…» ed emoji diventano spazi | taglio dopo la cortesia iniziale se segue una richiesta; «!», «?», «…» separano come il punto | FATTO v239 |
| B4 | modello | modello fallito (timeout, piano non valido) → ripiego sulla lettura intera che le regole avevano scartato: «togli caprese e bruschetta e mandami tutto» → «Giorno o Cena?» → «cena» SVUOTA il Menu Cena | `haikuTurn` ripiego `readRules(text)` senza condizioni | ripiego solo con ≤1 pezzo non di cortesia e non a voce; altrimenti «Non ho capito una parte» con le parti | FATTO v239 |
| B5 | modello | copertura troppo larga: un passo di genere compatibile «copre» un pezzo di un altro piatto → richiesta persa in silenzio | `uncovered` accetta il genere anche quando i pezzi-richiesta sono più dei passi | ogni passo copre al massimo un pezzo; genere da solo solo se i passi bastano; altrimenti serve il nome | FATTO v239 |
| B6 | modello | «ok perfetto. togli la caprese. quella cosa della bruschetta di ieri» → l'`other` viene buttato come cortesia | conteggio `others<=chatty` senza abbinare i pezzi | togliere gli `other` solo se i pezzi non di cortesia ≤ passi non-`other` | FATTO v239 |
| B7 | modello+voce | piano aperto + vocale «procedi pure poi togli la caprese» letto `[yes]` → la caprese eliminata senza piano | `answerPlan(..,{forced:'yes'})` senza `voice` | passare `voice` | FATTO v239 |
| B8 | piega | «svuota i primi e la tagliata a 22» → lista numerata «Quale Tagliata? 1. 2. 3.» DOPO la domanda viva «Giorno o Cena?»; «2» svuota i Primi della Cena | nota `infoQuestion` in coda, istruzione «riscrivimi il nome intero» cancellata | la nota diventa un paragrafo informativo a puntini (mai numerato), con l'istruzione, PRIMA della domanda viva | FATTO v239 |
| B9 | voce | «la tagliata a 22 togli la caprese e mandami il menu cena» a voce → piano con 2 passi, la tagliata sparisce; «annulla» in mezzo sparisce | le `notes` della piega non arrivano al piano | `PlanResult.notes`; il piano vocale porta le note | FATTO v239 |
| B10 | voce | «svuoto o elimino?» aperta + vocale «elimina e togli la caprese» → Menu eliminato senza piano | `deletesMenu` esce prima di `intents.push` → ramo voce non scatta | push prima del break; a voce con più pezzi sempre piano | FATTO v239 |

## Alta (piano che dice una cosa e ne fa un'altra, domanda fuorviante, «sì» letto male)
| # | Dove | Difetto | Correzione | Esito |
|---|---|---|---|---|
| A1 | segm. | «togli la caprese e mi mandi il menu» / «me lo mandi» / «mi togli» non sono comandi | `tidy`: clitico + presente → imperativo (mi mandi→mandami, me lo mandi→mandamelo, mi togli→togli…) | FATTO v239 |
| A2 | segm. | «metti la caprese e la bruschetta a 8» → prezzo bruschetta + «mettere caprese» in quale Menu? (doppione) | non tagliare « e »+coda prezzo se a sinistra c'è «metti/inserisci/aggiungi + nome» senza sottomenu né prezzo | FATTO v239 |
| A3 | segm. | «mi puoi dire se il merluzzo è finito?» → `tidy` toglie «mi puoi» e il «?» → letto come comando | `ASK_COURTESY` solo se segue un verbo di comando | FATTO v239 |
| A4 | segm. | «no, togli la caprese» / «sì, togli la caprese» senza niente aperto → testo contraddittorio | da stato libero «sì/no» iniziale si salta come cortesia | FATTO v239 |
| A5 | modello | `impliedMenu`/`inCarta` prendono il primo omonimo: piano «PDF del Menu Giorno», al sì PDF Alla carta | nessun Menu implicito se il nome è in più Menu | FATTO v239 |
| A6 | modello+piega | conflitti §1.18 inventati fra piatti diversi con una parola in comune («insalata mista»/«insalata verde», «bruschetta»/«bruschetta victoria») | conflitto solo su piatto risolto (esatto o unico); vicinanza di parole solo se il nome non è in carta | FATTO v239 |
| A7 | modello | «togli X» + «metti X altrove» passa nel piano e al sì è rifiutato | conflitto rilevato nel piano anche per elenchi/swap.in | FATTO v240 |
| A8 | modello | in produzione `other.text` = messaggio intero → «Non sono sicuro di «<tutto il messaggio>»» | se il testo coincide col messaggio: «una parte del messaggio» | FATTO v239 |
| A9 | modello | «fai tutto senza/meno la caprese» letto `[yes]` → caprese eliminata | `YES_HEDGED` + senza/meno/escluso/salvo/a parte/fuorché | FATTO v239 |
| A10 | modello | «sì, e …» del modello porta un `other` nel piano esteso; al sì il v2 lo esegue | piano esteso solo coi passi sicuri + nota | FATTO v239 |
| A11 | piega | proposta scavalcata da una domanda va in coda E resta sotto: al sì «Non ho fatto…», al no torna | non accodare la proposta se è già sotto la domanda | FATTO v239 |
| A12 | piega | domanda ereditata chiusa da un pezzo non primo torna dalla coda («Quale Tagliata?» dopo averla già tolta) | valutare `closedNow` su ogni pezzo e togliere `inh0` dalla coda | FATTO v240 |
| A13 | piega | «svuota i dolci e svuota i primi del menu cena» → l'intero mette i Dolci nella Cena | `sectionsOk` anche per i pezzi `clear` | FATTO v240 |
| A14 | piega | «svuota i contorni del menu cena e togli l'insalata mista» → falso conflitto (altre Insalate miste esistono) | conflitto per nome solo se nessun piatto rimasto ha quel nome | FATTO v240 |
| A15 | piega | «togli la caprese e togli la caprese» → «non ho capito» | pezzi/passi identici → uno solo (§1.18) | FATTO v239 |
| A16 | piega | domanda promessa «te la faccio dopo» scade in silenzio | dirlo: «la domanda su «…» è scaduta: riscrivimela se serve» | FATTO v240 |
| A17 | piega+testi | «Per «…»:» appeso in cima senza la sua domanda; «annulla» fra soggetto e domanda | il soggetto è parte della domanda in `stripQuestions`/`stripToQuestions`/`isQuestion`/`addNote` | FATTO v239 |
| A18 | voce | «ok sì» / «ok si» / «ok fallo» col piano aperto → piano buttato | `answerPlan`: ripiego `readRules` per yes/no | FATTO v239 |
| A19 | voce | «no togli la bruschetta…» / «sì ma togli anche X» a voce → passo finto «Lascio stare/Confermo quello che avevo proposto» nel piano | `answerPlan` taglia con `{voice}`; `plan()` scarta yes/no/number senza niente a cui rispondere | FATTO v239 |
| A20 | voce | risposta alla domanda aperta + richiesta a voce («uno e mandami il menu cena») → «Rispondo «1» alla domanda di prima», al sì persa | a voce con domanda aperta: la risposta si applica subito, il resto va nel piano | FATTO v240 |
| A21 | voce | piano «Svuoto Primi del Menu da dirmi (ti chiedo quale)», al sì svuota la Cena senza chiedere (cronologia col vocale) | fissare nel piano il Menu descritto; al sì cronologia filtrata a prima del piano | FATTO v240 |
| A22 | coda | domanda in coda rigiocata con la cronologia nuova cambia senso | `activate`: `history` filtrata a prima di `q.at` | FATTO v240 |
| A23 | voce | piano scaduto → «Non c'è niente da confermare» senza dire che non è stato fatto | testo dedicato per `ask_plan` scaduto | FATTO v240 |
| A24 | piega | «…metti il tiramisù a 5 e mandamelo» → piatto «Tiramisù a 5 e mandamelo», PDF perso | un pezzo non letto che comincia una richiesta e non è un piatto in carta → l'intero non vince (decide il modello) | FATTO v239 |
| A25 | piega | prezzo opzione + PDF: PDF col prezzo vecchio senza avviso | `missing` anche per `ask_confirm` su `formula_price`; riga nel piano «(ti chiederò conferma)» | FATTO v240 |
| A26 | piega | «Quale Tagliata?» senza istruzioni, «2» non capito | = B8 | FATTO v239 |

## Media (testo, grammatica, falsi allarmi, limiti noti)
Piano esteso oltre 6 passi; >12 passi da Haiku → «Non ho capito» invece di «Troppe cose»; «tutti» col piano → deve dare «solo sì o no»; passi doppi non deduplicati;
svuota nel piano chiede una seconda conferma non annunciata; swap con piatto già in carta + prezzo (nachos cheddar); «Per «…»:» separato dall'annulla, «fatta.:»;
nota di piano non valido sulla parte sbagliata; «Attenzione: non li ho ancora scritti» senza i piatti; «1 di N» non conta la coda dei turni prima; «Menu da dirmi (ti
chiedo quale)» nei soggetti; a voce «in umido/alla griglia/al pesto/alla carta» bloccano il taglio; «!?…» fra richieste; «togli la caprese, è finito il merluzzo»;
elenco un piatto per riga con articolo e prezzo tagliato; «niente volevo dirti», «basta così»; tetto 6 conta il «ciao»; «8 euro e 50»; azione non ultima riga
(note dopo «rispondi sì»); «non ho capito» tre volte; più titoli in una risposta; grammatica «*Margherita* finito», «Svuoto *Primi*»; alias «Menu di cena»,
«(non l'hai detto: è quello di cui parliamo)» al primo messaggio; nomi storpiati nel piano («*Capresi*»); conflitto senza titolo e «(12 € e tolto)»; «Per «…»:»
ridondante; «Sono i piatti che mi hai mandato prima» su uno svuota; «Il resto del messaggio» senza dire quale; piatto creato e toccato non annunciato nel piano.

## Scelte documentate confermate (non difetti)
«pasta e fagioli è finita» resta un piatto (la «e» nuda non taglia); vocale con più pezzi = sempre piano; «sì ma…» non è un sì; seconda conferma sul prezzo delle
opzioni (v2 §7.33); V3R-88 (dopo un elenco «e il X a N» = piatto nuovo); «l'intero vince» quando coincide con la lettura v2 dello stesso messaggio.

## Metodo per correggere senza regredire
1. Ogni difetto diventa prima un caso del corpus (`V3R-127…`) con l'esito giusto; poi la correzione; poi corpus v2 675 + misti + proprietà + 3 fuzz + replay + tsc +
   lazy-boot; delta del bundle solo moduli v3; rilascio con ritorno in un comando. 2. Ordine: bloccanti → alta → media; prima le cose che cambiano il menu, poi i testi.
3. Dove la correzione cambia un testo atteso dalle regex del corpus, si aggiorna il caso dicendo perché. 4. Rilettura dei quattro rapporti dopo ogni lotto: i file
`_rev*-*.test.ts` dei revisori si rigirano come prova di non-regressione sui casi riprodotti.
