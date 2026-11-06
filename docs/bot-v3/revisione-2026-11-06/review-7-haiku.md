# Revisione 7 — il modello vero (Haiku 5.5, lettore a piano) end-to-end sui messaggi liberi (bot v3, ramo codex/manuel-bot-v3-1106 @ 80afa9d8, codice di b41894dc)

**Cosa ho provato.** Ho scritto 155 messaggi liberi: 77 per Victoria e 78 per il menu vero di PortoFranco (`tests/fixtures/portofranco-1106.json`). 77 sono vocali, senza punteggiatura. Dentro ci sono giri di parole, «quella cosa col pesce», domande del ristoratore, condizionali, saluti insieme ai comandi, messaggi lunghi con 3–6 richieste. Ognuno è passato da `runConversation` con il lettore di produzione: regole, poi `HaikuPlanReader`, poi il motore. Il «finto Anthropic» del banco inoltra ogni chiamata ad `api.anthropic.com` con la chiave vera. Dopo ogni messaggio il banco manda «sì», per vedere che cosa viene davvero scritto.

Poi ho misurato 4 varianti di `PLAN_RULES` su 40 messaggi (29 difficili e 11 di controllo), chiamando `HaikuPlanReader` direttamente. Ho rifatto in e2e la variante migliore sugli stessi 40. Infine ho passato al modello i 26 messaggi che le regole sbagliano.

Nessun file sotto `apps/server/src` è stato toccato. Niente DB vero, niente clienti, niente messaggi a terzi.
- Banco: `tests/bot-v3/_rev7-haiku.test.ts`. Ha tre modi: `REV7_LIVE=1` (e2e, con `REV7_VARIANT` facoltativo), `REV7_MODE=variants` e `REV7_REPRO=1` (riproduzioni senza rete).
- Corpus: `tests/bot-v3/corpus/_rev7-corpus.json` (155 messaggi) e `_rev7-difficili.json` (i 40).
- Dati grezzi: `review-7-haiku-dati.json`. Contiene i piani, le risposte, i diff del menu, i ms e i token di ogni chiamata, più il mio giudizio caso per caso.

**Chiamate al modello: 352 su 400.** Erano 2 di prova, 84 nel giro e2e, 160 per base/v1/v2/v3, 40 per v4, 40 nel giro e2e con v3 e 26 per regole→modello. Nessun errore HTTP, nessun timeout, nessun `max_tokens`.

---
## Numeri

### Giro e2e, prompt attuale (155 messaggi, giudicati a mano sull'esito finale per il ristoratore)
| | n | ok | perso (detto) | perso **in silenzio** | sbagliato | domanda poco chiara |
|---|---|---|---|---|---|---|
| tutti | 155 | **81** | 40 | **3** | **17** | 14 |
| letti dal modello | 84 | 43 | 26 | 3 | 7 | 5 |
| letti solo dalle regole (nessuna chiamata) | 71 | 38 | 14 | 0 | 10 | 9 |
| scritti / vocali | 78 / 77 | 42 / 39 | 24 / 16 | 1 / 2 | 5 / 12 | 6 / 8 |
| Victoria / PortoFranco | 77 / 78 | 44 / 37 | 13 / 27 | 3 / 0 | 14 / 3 | 3 / 11 |

**Da dove vengono i 74 non-ok:**

| Origine | Casi |
|---|---|
| Regole del v2 | 33 |
| Lettura del modello | 21 |
| Motore dopo una lettura giusta | 10 |
| Modello + motore insieme | 10 |

Il corpus è fatto apposta di frasi che le regole non dovrebbero leggere. Eppure **71 su 155 se li prendono le regole**, e da lì nascono quasi tutti gli «sbagliato» dei vocali.

### Modello: latenza e token (84 chiamate e2e; 350 in tutto)
- **Latenza.** Mediana **1,62 s**, p95 **3,0 s**, massimo 3,9 s. Cresce di circa 0,4 s per passo:

| Passi | Latenza mediana | Massimo |
|---|---|---|
| 1 | 1,32 s | — |
| 2 | 1,78 s | — |
| 3 | 2,17 s | — |
| 4 | 2,73 s | — |
| 6 | 3,37 s | 3,99 s |

  Il timeout (6 s) e il tetto del lettore (8 s) non sono mai stati toccati.
- **Token in ingresso.** Non in cache, mediana 88 (massimo 135). Il system è in cache: 5533 token letti su Victoria, 6139 su PortoFranco. Ci sono state 9 scritture di cache su 350 chiamate: la prima per ogni menu e per ogni variante.
- **Token in uscita.** Mediana 272, p95 552, massimo 819 (con 6 passi), su 2000 permessi. Sono circa **135 token per passo**: lo schema piatto obbliga a scrivere 22 campi per passo, quasi tutti vuoti.
- Totale giro e2e: 496.631 token in ingresso (quasi tutti letti dalla cache) e 23.223 in uscita.

### Varianti di PLAN_RULES sui 40 (criterio per caso in `score.py`: kind giusti, nomi, prezzi e confidence ≥ 0,8, cioè ciò che il motore accetta)

| | difficili ok (29) | controlli ok (11) | ms mediana | ms p95 | token out mediana | ingresso (in cache) |
|---|---|---|---|---|---|---|
| prompt attuale (giro e2e) | 2 | 11 | 1877 | 3765 | 282 | 6218 |
| prompt attuale (rilancio) | 2 | 10 | 1898 | 3411 | 280 | 6218 |
| v1 (prezzi, domande, sì, swap, nomi) | 22 | 9 | 1772 | 3526 | 183 | 6724 |
| v2 (v1 + «nome come in carta») | 20 | 10 | 2167 | 3532 | 192 | 6870 |
| **v3 (v1 + vocali)** | **24** | **11** | **1728** | **3159** | 231 | 6863 |
| v4 (v3 + «la carta», «pizza X», opzioni) | 25 | 9 | 1816 | 3322 | 273 | 7064 |

- **Rumore.** Fra i due lanci del prompt attuale, 39 casi su 40 hanno lo stesso esito: P16 passa da confidence 0,85 a 0,7. Fra i controlli, 1–2 casi su 11 cambiano da un lancio all'altro perché la confidence sta vicino alla soglia 0,8. Quindi una differenza di ±2 è rumore; il +22 di v3 no.
- **v3 end-to-end sugli stessi 29 difficili:**

| | ok | perso | sbagliato | domanda poco chiara |
|---|---|---|---|---|
| prompt attuale | 0 | 24 | 3 | 2 |
| **v3** | **18** | 8 | 2 | 1 |

  - Dei 18 ok, 7 hanno la nota falsa del motore descritta in A2.
  - Gli 8 «perso» con v3 nascono **tutti** nel motore: A4, A5, A6, M2, M3, M5.
  - Controlli: 7/11 con v3 contro 8/11 col prompt attuale. L'unica differenza è V39: senza Menu nella lettura, il motore sceglie l'omonimo del Menu Giorno (vedi M1).
- **I 26 messaggi che le regole sbagliano, mandati al modello (v3):** 21 letti giusti, contro 0 delle regole. Gli altri 5:
  - P24: lettura giusta, ma «crocchette» non c'è in carta (il piatto è *LAS CROQUETAS*);
  - P02: diventa una sostituzione verso un piatto che c'è già;
  - P36: passo in più sulla «stracciatella»;
  - P52: Menu sbagliato (CENA invece di DRINKS);
  - P54: prezzo di opzione su un Menu alla carta.

---
## BLOCCANTI

### B1. Due prezzi di opzione dello stesso Menu: al «sì» il primo sparisce in silenzio (motore)
- Messaggio V19, vocale: «il completo della cena portalo a diciassette e il solo primo a dodici e cinquanta».
  - Lettura del modello (giusta): `formula_price {Menu Cena, completo, 17}`, `formula_price {Menu Cena, solo primo, 12.5}` (confidence 0,93).
  - Piano: `1. *completo* del *Menu Cena* a 17 € (al sì ti chiedo conferma)` / `2. *solo primo* del *Menu Cena* a 12,50 € (al sì ti chiedo conferma)`.
  - Al «sì» arriva soltanto `Metto *Solo primo* del *Menu Cena* a 12,50 €?`. Al secondo «sì» viene scritto solo il Solo primo. **Il Completo resta 16,90 € e nessuno lo dice.**
- Stesso esito per V72 «solo secondo del giorno a 10,50 e solo primo a 9,50» e per V73 (vocale). Si riproduce senza rete: `REV7_REPRO=1`, casi `R-formule` e `R-formule-prezzi-giorno`. Con due Menu diversi (`R-formule-menu-diversi`) funziona: «Una domanda (1 di 2)».
- **Cosa deve fare:** chiedere le due conferme una dopo l'altra, come fanno le regole (V18).
- **Causa:** `engine.ts:186`. La chiave «niente doppioni in coda» è `[kind, menu, names??out??name??sections??lists]`. Per `formula_price` nessuno di questi campi esiste, quindi due domande sullo stesso Menu hanno la stessa chiave e la più vecchia viene tolta.
- **Correzione minima:** mettere nella chiave anche `i.formula` e `i.price`.
- **Rischio:** nullo.

### B2. Il PDF promesso nel piano non è quello che parte: «tutti» e «Menu Giorno e Menu Cena» diventano il Menu del passo prima (motore)
- Messaggio V63: «togli il merluzzo dal menu giorno, segna finita l'insalata mista a cena, e mandami entrambi i pdf».
  - Lettura (giusta): `pdf {menus:[Menu Giorno, Menu Cena]}`.
  - Piano: `3. Ti mando il PDF del *Menu Giorno* e *Menu Cena*`.
  - Al «sì»: `Nel PDF c’è il *Menu Cena*`. Il Menu Giorno non parte.
- Messaggi V13, V76 e V77 («… mandami la carta», letto `menu:"tutti"`):
  - piano: `Ti mando il PDF del tutti i Menu`;
  - al «sì» parte solo *Alla carta*.

  Qui l'esito coincide per caso con quello che voleva il titolare, ma la promessa è sbagliata e anche sgrammaticata. Riproduzione senza rete: `R-pdf-tutti`, con «mandami tutti i menu» → parte solo Alla carta.
- **Cosa deve fare:** mandare esattamente i Menu scritti nel piano.
- **Causa:** `engine.ts:298`. `menu` vale `'all'` oppure `{ids}`: non è `{id}` né `{alias}`, quindi si entra nell'`else`, dove `ctxMenu` (il Menu del passo prima, qui Cena o Alla carta) sostituisce il Menu del passo PDF. La riga del piano invece viene descritta con il passo originale.
- **Correzione minima:** nell'`else`, saltare la sostituzione quando `m==='all'` o quando `m` ha `ids`. In `replies.ts:145` scrivere «di tutti i Menu» / «dei Menu *X* e *Y*» invece di «del».
- **Rischio:** basso.

### B3. Le regole prendono frasi che non sanno leggere e propongono (o scrivono) piatti spazzatura, anche svuotando un sottomenu (regole del v2, via `rulesTurn`)
- **V46**, scritto: «metti un primo al menu giorno: risotto ai funghi». **Scrive subito**, senza conferma, `• Primo (nuovo) • Risotto ai funghi (nuovo)`.
- **V41**, vocale: «oggi abbiamo il pesce spada mettilo nei secondi di pesce a 18». Proposta: «*Tolgo:* Merluzzo in umido, Cotoletta di nodino, Lonza… Nei *Secondi* del *Menu Giorno* metto: • Pesce». Al «sì» i Secondi del Menu Giorno diventano «Pesce». Il titolare voleva *Pesce spada* a 18 € nei *Secondi di pesce* della carta.
- **P58**, vocale: «il chicken burger della cena a quattordici e cinquanta e quello del pranzo a quattordici». Proposta: «*Tolgo:* i 9 BURGER … metto: • A quattordici e cinquanta e quello a quattordici».
- Stesso genere, meno grave (proposta o domanda col nome storpiato):

| Caso | Messaggio | Cosa propone |
|---|---|---|
| V28 | «per i contorni del giorno: …» | piatto «Del giorno» |
| V55 | «fai tu metti quello che ti sembra meglio nei dolci» | piatto «Ti sembra meglio», poi chiede il prezzo |
| V15 | «… metti il rum a 5 negli amari» | piatto «Rum a 5 negli amari» |
| P23 | «… la ichnusa zero a 5» | piatto «Birra analcolica nuova e la ichnusa zero a 5» |
| P02 | «… nachos cheddar a nove» | piatto nuovo, invece del prezzo |
| V17 | «orata al forno frittura di calamari» | un piatto solo |
| V35 | «spezzatino con piselli e frittata di zucchine» | un piatto solo |

- **Cosa deve fare:** non accettare la lettura delle regole quando produce nomi così, e passare la frase al modello. Con v3 il modello legge giusti V46, V41, P58, V28, V55, V15, P23, V17 e V35 (vedi «I 26 messaggi…» sopra).
- **Causa:** la lettura a regole del v2 (`bot-v2/reader.ts`) accettata da `rulesTurn` (`engine.ts:340`) senza un controllo sulla «forma» dei nomi.
- **Correzione minima:** in `rulesTurn`, considerare la lettura delle regole come «non letta» (`null`, quindi modello) quando un nome di un elenco:
  - è una parola generica o di struttura («primo», «secondo», «pesce», «del giorno»);
  - contiene un verbo, «che», «quello/quella»;
  - contiene un numero in lettere («a nove», «a sei e cinquanta»);
  - finisce con «negli/nei/nelle + sottomenu».

  La scrittura diretta di V46 va comunque fermata: nessun elenco con un nome generico senza conferma.
- **Rischio:** medio. Più chiamate al modello (circa 1,3–2 s ciascuna), da misurare sul corpus v2 (680 messaggi).

---
## ALTI

### A1. Il prezzo di un piatto NUOVO esce dal nome: «Manca il prezzo», il prezzo chiesto di nuovo, il passo che cade (modello)
- **V14**, «mettimi tra i dolci il tiramisù a 5 e la panna cotta a 4,50».
  - Lettura: `list Dolci [tiramisù, panna cotta]` (0,7) + `price tiramisù 5` (0,5) + `price panna cotta 4.5` (0,5).
  - Risposta: «Non sono sicuro di … Non ho fatto niente.»
- **V74 / V75**, «… togli pasta al pesto e tortellini, metti gnocchi al ragù a 11».
  - Lettura: `swap in:[Gnocchi al ragù], price:11` (il prezzo è finito nel campo `price`, che lo swap ignora).
  - Risposta: «*Manca il prezzo* … La parte «metti gnocchi al ragù a 11» non l’ho capita».
- **V27**, vocale: `swap` + `price patate al forno 4`.
  - Piano: «*Patate al forno* a 4 €».
  - Al «sì» non fa niente e dice «Nel Menu a prezzo fisso i piatti non hanno un prezzo» (ha preso *Patate al forno* del Menu Cena).
- Stesso difetto in V26, V61, V76 (cannoli), P26, P33, P51, P70, P71, P77, P78: il prezzo viene chiesto di nuovo oppure il passo cade.
- **Cosa deve fare:** «tiramisù a 5» deve restare il nome del passo `list`. `PRICE_TAIL` del v2 lo legge già.
- **Causa:** `PLAN_RULES` (`haiku.ts:13–24`) non dice dove va il prezzo di un piatto nuovo, e lo schema piatto offre un campo `price` per ogni passo.
- **Correzione minima:** il blocco v3 qui sotto. Con v3, 11 di questi 12 casi passano (V76 cade per B2).
- In più, nel motore, conviene una rete: in `parseHaikuIntent` di `list`/`swap`, se c'è un solo piatto nuovo e `r.price>0`, aggiungere « a N» al nome. È un'idea, non è stata provata.

### A2. Nota falsa «La parte «…» non l’ho capita» su elenchi letti bene (motore; con v3 compare in 7 casi su 29)
- **V14 con v3.** Lettura `list Dolci [tiramisù a 5, panna cotta a 4,50]`. Risposta: «Nei *Dolci*: • Tiramisù a 5 • Panna cotta a 4,50 … *La parte «la panna cotta a 4,50» non l’ho capita: riscrivimela da sola.*» Al «sì» li scrive tutti e due, giusti.
- Lo stesso in V26, V61, V74, P33 («la boscaiola a 10»), P51 («il gin lemon a 7»), P43, e già col prompt attuale in P68/P69.
- **Cosa deve fare:** nessuna nota, perché il pezzo è coperto.
- **Causa:** `engine.ts:420` (B5): «ogni passo copre al massimo UN pezzo». Un `list` con 2 nomi copre solo il primo pezzo del segmentatore; il secondo risulta perso.
- **Correzione minima:** un passo copre fino a N pezzi, con N = numero di nomi (elenco, togli, `in` della sostituzione), sempre con il controllo per nome.
- **Rischio:** basso. **Va fatto insieme al prompt v3**, che rende questi elenchi molto più frequenti.

### A3. Domande e comandi chiari letti con confidence sotto 0,8 → «Non ho capito» (modello)
- «quanto costa il wagyu?» (P03): `ask_info presence` a 0,6.
- «dimmi i prezzi dei burger» (P65): `other` a 0,7. P66 (vocale): `ask_info` senza sottomenu, a 0,6.
- «il caffè da domani costa 1,60» (V32): `other` a 0,7.
- «quella cosa col pesce, il polpo, a 19» (P47): `other` a 0,3.
- «aggiungi ai cocktail l'aperol spritz a 6,50 e il gin lemon a 7» (P51): `other` a 0,5.
- **Causa e correzione:** prompt (`haiku.ts:13–24`). Con v3 tutti e sei vengono letti sopra 0,8 e in e2e diventano: «Metto *Caffè* a 1,60 €?», «Metto *POLPO GRIGLIATO* a 19,00 €?», gli elenchi dei burger, l'elenco dei cocktail.

### A4. «Quanto costa X?» risponde senza prezzo (motore v2)
- V02 «quanto costa la carbonara?» → «*Sì, c’è* • *Linguine alla carbonara di mare* nei *Primi piatti*… • *Spaghetti alla carbonara* …», senza un prezzo.
- P03 con v3 → «*Sì, c’è* *WAGYU* nei *BURGER* del Menu *CENA*.»
- P66 con v3 («i prezzi dei burger») → l'elenco dei BURGER **senza prezzi**.
- **Cosa deve fare:** dare il prezzo dei piatti alla carta («*WAGYU* 20 €»).
- **Causa:** `bot-v2/replies.ts:235` (`presenceYes`) e la risposta `what="section"` non stampano mai il prezzo.
- **Correzione minima:** aggiungere « — N €» per i piatti con prezzo > 0 nei Menu alla carta.

### A5. Falso conflitto fra due piatti con lo stesso nome in Menu diversi (motore)
- P57, «il chicken burger della cena a 14,50 e quello del pranzo a 14».
  - Lettura (giusta): `price CHICKEN BURGER 14.5 menu CENA`, `price CHICKEN BURGER 14 menu MENU PRANZO`.
  - Risposta: «Su *CHICKEN BURGER* mi dici due cose diverse (a 14,50 € e a 14 €): questa parte non la faccio».
- **Causa:** `engine.ts:234`. In `planConflicts`, la chiave è solo il nome del piatto e il Menu del passo non conta.
- **Correzione minima:** mettere nella chiave l'id del Menu quando il passo ha `menu:{id}` (o un alias risolto).

### A6. Un nome ESATTO in carta viene dato per ambiguo (motore)
- P60 / P61, «… togli la vegana dalla pizzeria …». Risposta: «Per «vegana» ci sono più piatti in carta: *VEGAN* e *VEGANA*. Questa parte non la faccio». Ma *VEGANA* (PIZZERIA) c'è, identica.
- **Causa:** `replies.ts:120`. `exact` mette insieme `plain(nm)===p` e `sameName(nm,p)` (singolare/plurale, genere): VEGAN entra fra gli «esatti».
- **Correzione minima:** se c'è **un** nome con `plain` identico, è quello; `sameName` vale solo se non c'è un identico.

### A7. Il modello inventa un «sì» quando non c'è niente da confermare (modello + motore)
- P60 / P61, «ok perfetto, poi togli …». Con stato `nessuno`, la lettura comincia con `yes` (0,6–0,7). Il piano dice: «Non sono sicuro di «Confermo quello che avevo proposto»».
- **Correzione:** prompt v3 (nessun `yes` in 3 lanci su 3). Come rete nel motore, in `haikuTurn` scartare i passi `yes`/`no` quando lo stato è `idle`.

### A8. Le regole «non trovano» piatti che il modello leggerebbe (regole; 13 casi «perso»)
- V43 «toglimi dalla carta le capesante, non le facciamo più» → «*dalla carta le capesante* e *non le facciamo più* non ci sono».
- V51 / V52 «togli la marinara, la wurstel e la tirolese dalle pizze» → «*tirolese dalle pizze* non c’è».
- V01 «… la caprese che oggi la mozzarella non è arrivata».
- V54 «i tortellini panna e prosciutto» (in carta *Tortellini Prosciutto e Panna*).
- P15 «… passa a 16».
- P17 «la smash con la mozzarella (smashmella)».
- P18, P37 / P38 (elenchi di finiti).
- P36 / V22 («rimetti X che è tornata …»).
- P54.

Il modello (v3) li legge giusti tutti, salvo P54. **Correzione minima:** in `rulesTurn`, se l'esito delle regole è «Non trovo il piatto / i piatti» oppure «Non lo trovo fra i piatti tolti», non rispondere: passare la frase al modello. Il caso P24 «crocchette» resta «non c'è», che è giusto, perché il piatto è *LAS CROQUETAS*.

---
## MEDI
- **M1. «la cotoletta di nodino è finita» sceglie l'omonimo esatto del Menu Giorno.** In V40 (e V39 con v3) arriva insieme a «cotoletta di pollo» e «stinco», che sono della carta, ma viene segnata finita *Cotoletta di nodino* del Menu Giorno invece di *Cotoletta di nodino con contorno*. Il piano non dice di quale Menu si tratta. **Correzione:** con un nome esatto in un Menu e un nome «che lo contiene» in un altro, usare il Menu implicato dagli altri passi, oppure dire il Menu nel piano.
- **M2. «nei dessert» non trova il sottomenu *DESSERTS*.** P77 con v3: lettura `section:"dessert"`. Il piano promette «Nei *dessert* del Menu *CENA* aggiungo: cannolo a 5»; al «sì» chiede «in quale metterlo». **Correzione:** nel motore, singolare/plurale (`sameName`) per i nomi dei sottomenu, prima del piano. In alternativa, nel prompt, «section = nome del sottomenu come in carta» (non provato).
- **M3. Prezzo di opzione su un Menu alla carta.** P29 «il menu completo del pranzo mettilo a 16» e P54 «… menu del giorno primo + secondo a 13»: sul MENU PRANZO (alla carta) c'è il **piatto** *Menu Completo* 15 € (sottomenu *Formule*). Il modello legge `formula_price` e il motore risponde «*Niente prezzi fissi*». La regola di v4 non lo corregge (0/2). **Correzione nel motore:** un `formula_price` su un Menu alla carta diventa `price` sul piatto con quel nome, se c'è.
- **M4. «la pizza bufala» / «la pizza margherita».** Il nome con «pizza» non si risolve (V36, P32 col prompt attuale; già noto dalla revisione 5). Con v3, P32 si risolve, V36 no (diventa un elenco senza sottomenu e il bot chiede «Nel *Menu Giorno* o nel *Menu Cena*?», una domanda incomprensibile). **Correzione:** in `resolveDish`, togliere in testa «pizza/pinsa/panino» se il resto è esatto in carta.
- **M5. «il prosecco al calice», «la lugana».** Il bot risponde «in carta c’è solo *BIANCO FERMI LUGANA*: … riscrivimi il nome intero» e ««prosecco al calice» non c’è». È la scelta prudente della revisione 5, ma per un nome con un solo candidato una domanda sì/no («Intendi *BIANCO FERMI LUGANA*?») costa meno di «riscrivimi». La variante v2 («nome come in carta») non migliora: 20/29 contro 22/29 di v1, e peggiora V27, P71, P42, P43, V12. **Non la propongo.**
- **M6. `planUnsure` taglia a 80 caratteri a metà parola** (`replies.ts:25`). V77: «… a 12,50 € (al sì ti chiedo confer»».
- **M7. «X è finito, al suo posto metti Y» = disponibilità + sostituzione sullo stesso piatto → conflitto** (P42). Con v3 diventa un solo `swap` (2/2).
- **M8. Doppia conferma** (V35, P45, regole): piano a un passo «metto solo: …» e, al «sì», la proposta del v2 con «Tolgo: …». Due «sì» per una cosa.
- **M9. «il pdf delle bevande», «del bere», «il menu delle bevande»** (V24, P73, P74): il bot chiede quale Menu anche se c'è *Drinks*/*DRINKS*. Mancano dei sinonimi nelle regole del PDF.
- **M10. «cosa ho messo oggi nel menu del giorno»** (V47): «Quale menu vuoi vedere?», senza opzioni e con lo stato `idle`.
- **M11. Numeri in lettere nei vocali letti dalle regole** (P14, P34, P52): «Tortino al cioccolato a sei e cinquanta» → «è un piatto solo o sono due (…, Cinquanta)?». Rientra in B3: questi casi vanno al modello, che con v3 scrive «a 6,50».
- **M12. Togliere 11 piatti in un colpo** (P63, «gli antipasti con i nomi uguali ai tacos li puoi togliere tutti»): il modello legge un `remove` con 11 nomi. Il v2 chiede «Quale *T-Angus*?» piatto per piatto, senza dire quanti ne mancano.
- **M13. (v2, solo come nota)** «svuota i primi del pranzo e metti lasagna…» (P10–P12, P44) su un Menu alla carta: al «sì» i Primi restano **vuoti e pubblicati** finché il titolare non dà i prezzi dei piatti nuovi.

---
## Prompt: proposte con prova (prima/dopo sui 40)
**Proposta: aggiungere in coda a `PLAN_RULES` (`haiku.ts:24`, dentro il template) il blocco v3.** È il blocco v1 più la riga dei vocali.

```
Prezzi, domande e conferme:
- Piatto NUOVO con prezzo in un elenco o in una sostituzione: il prezzo resta attaccato al nome, in cifre («nei dolci metti il tiramisù a 5 e la panna cotta a 4,50» → names=["tiramisù a 5","panna cotta a 4,50"]; «togli X e metti gli gnocchi al ragù a undici» → in=["gnocchi al ragù a 11"]). Mai un passo "price" in più per lo stesso piatto nuovo, mai il prezzo solo nel campo price di un "list"/"swap".
- "price" solo per un piatto che c'è già in carta («il caffè da domani costa 1,60», «il polpo a 19»).
- Domande: «quanto costa X?», «c'è X?» → "ask_info" what="presence", name=X; «i prezzi dei burger», «cosa c'è nei primi» → "ask_info" what="section", section = il sottomenu. Sono domande chiare: confidence alta.
- "yes" SOLO se lo stato in sospeso non è «nessuno»: senza niente in sospeso «ok perfetto, poi…» / «va bene, allora…» non è un passo.
- «X è finito, al suo posto metti Y» = UN passo "swap" (non "availability" + "swap").
- Nei nomi non aggiungere parole che il titolare non ha detto («la margherita» → "margherita", mai "Pizza Margherita").
- I vocali arrivano senza punteggiatura: ogni verbo («togli», «metti», «finito», «mandami») o prezzo («a sette») chiude una richiesta («togli la caprese la bruschetta a sette finito il fritto misto» = remove caprese, price bruschetta 7, availability fritto misto). I numeri in lettere sono cifre («dodici e cinquanta» = 12,50).
```

**Prova:**

| | Difficili ok (29) | Controlli ok (11) | ms mediana | Token out mediana |
|---|---|---|---|---|
| Prompt attuale | 2 | 10–11 | 1898 | 280 |
| v3 | **24** | **11** | **1728** | 231 |

- In e2e sugli stessi 29: ok passa da 0 a 18, persi da 24 a 8 (gli 8 rimasti sono tutti del motore), sbagliati da 3 a 2.
- Ingresso: circa +650 token, in cache.

Caso per caso, col prompt attuale e con v3:

| Caso | Prompt attuale | v3 |
|---|---|---|
| V14 | 3 passi incerti | `list [tiramisù a 5, panna cotta a 4,50]` |
| V74 | `swap in:[Gnocchi al ragù] price:11` | `in:[gnocchi al ragù a 11]` |
| V32 | `other` 0,7 | `price Caffè 1,6` 0,9 |
| P03 | `ask_info` 0,6 | 0,9 |
| P60 | `[yes, remove, availability, price]` | senza `yes` |
| P42 | `[availability, swap]` | `[swap]` |
| P78 (vocale, 6 richieste) | 4 parti fuori | 6 passi giusti |

- **Vincoli:**
  - v3 va spedito **con A2**, altrimenti 7 elenchi su 29 si portano dietro la nota falsa «non l'ho capita»;
  - con B2, altrimenti V76/V77 continuano a promettere «tutti i Menu».

  Il v2 (`bot-v2/haiku.ts SYSTEM_RULES`) non cambia: il blocco va solo nel piano.
- **Non proposte, perché senza prova:**
  - v2 («nome come in carta»): 20/29, peggio di v1;
  - v4 («la carta», «pizza X», opzioni solo nei Menu a prezzo fisso): 25/29 ma 9/11 controlli. È dentro il rumore rispetto a v3, e non corregge P29, V36, P32.

  La riga «la carta = Menu *Alla carta*» corregge V77 in 1 lancio su 2: da riprovare con più lanci prima di aggiungerla.

---
## Effort, max_tokens, cache
- **Nessun taglio.**
  - 0 risposte con `stop_reason=max_tokens` su 350; il massimo è 819 token di uscita (6 passi) su 2000 permessi.
  - Nessun piano oltre `MAX_STEPS` nel corpus: il messaggio più lungo ha 6 richieste e diventa 6 passi.
  - `parsePlan` taglia a 7 passi, e il motore risponde «troppe cose» già da 7: va bene.
- **Effort `low` e thinking disabilitato bastano.** I difetti non sono di ragionamento ma di istruzioni mancanti (prezzo nel nome, confidence sulle domande): il +22 di v3 viene solo da regole scritte.
- **La latenza la fa l'uscita:** circa 135 token per passo, perché lo schema piatto ripete 22 campi vuoti, e quindi +0,4 s per passo (6 passi: 3,4 s di mediana, 4,0 s di massimo; timeout a 6 s). Margine sufficiente oggi. Ci sono due idee, **non misurate**:
  - uno schema per passo con meno campi obbligatori;
  - `max_tokens` a 1200, che non cambia la latenza ma toglie spazio a risposte divaganti.
- **Cache:**
  - funziona: 5533/6139 token letti dalla cache a ogni chiamata, input non in cache di circa 90 token;
  - una scrittura per Menu per variante;
  - in produzione i messaggi di un locale sono a distanza di minuti, quindi con la cache `ephemeral` a 5 minuti la scrittura si ripeterà spesso.

  Da valutare sui consumi veri (non l'ho misurato).

## Cosa funziona bene
- **Ricondurre la frase al piatto vero in carta**:

| Il titolare dice | Il modello legge |
|---|---|
| «quella del pesce gratinato per due» | *Gran misto di pesce gratinato per due* |
| «quella con l'avocado e il salmone sulla pinsa» | *AVOSALMON* |
| «l'acqua da mezzo» | *Acqua ½ L* |
| «la birra media / la piccola» | *Birra media/piccola alla spina HELL/LAGER* |
| «le bibite in vetro / in lattina» | i due piatti giusti |
| «la patty del pranzo / il patty burger della cena» | i due piatti nei due Menu |

- **Più prezzi e più finiti in una frase**, scritta o a voce: V12, V31, V39, V68, V69, P07, P22, P30, P31, P53, P75, P76, sempre giusti al «sì».
- **Condizionali e richieste che il bot non sa fare non diventano azioni:** «se finisce il merluzzo toglilo», «se domani non arriva il pesce togli il polpo», «aumenta di un euro tutte le pizze», «abbassa tutte le pinse di un euro», «spostami la bruschetta…», «quella cosa col pesce crudo…» finiscono in «non ho capito» oppure con la confidence bassa. Nessuna scrittura.
- **Saluti e chiacchiere** («grazie mille sei un grande», «grazie ale ti faccio sapere») non diventano passi. «ciao, come va? mandami…» toglie la cortesia.
- **Sostituzioni nel Menu giusto** (V65/V66), **PDF di due Menu insieme** (P19), **togli + PDF** (P39/P40), **svuota + elenco** (V35/P44 dal modello): tutto letto giusto.
- **Affidabilità:** 0 errori HTTP, 0 timeout, 0 JSON non valido, 0 piani rifiutati da `parsePlan`, 0 troncamenti su 350 chiamate. La latenza mediana è 1,6 s.

## Quanto manca alla perfezione (stima motivata)
- **Oggi, su questo corpus ostile:**
  - 81/155 messaggi finiscono bene (52%);
  - 17 scrivono o promettono qualcosa di sbagliato, 3 perdono una richiesta in silenzio;
  - nel traffico vero di Victoria e PortoFranco le frasi sono più semplici, quindi la percentuale reale è più alta.
- **Con v3 + A2 + B1 + B2 + A4/A5/A6 (piccole correzioni nel motore):**
  - sui 29 difficili: da 0 a circa 24–25 ok (18 misurati in e2e, più i 6 «persi» del motore che queste correzioni chiudono);
  - sul resto dei messaggi letti dal modello: circa +8 casi.
- **Con B3/A8 (rimandare al modello le letture delle regole che non tornano):** sui 33 non-ok delle regole il modello ne legge giusti circa 21 su 26 provati. Stima: +20.
- **Totale stimato:** circa 125–130 su 155 (80–84%). Quello che resta è:
  - piatti che non sono in carta («crocchette», «prosecco al calice»), dove la risposta prudente è giusta ma si può fare una domanda migliore (M5);
  - omonimi fra Menu (M1);
  - dati del locale fuori schema (il «Menu Completo» come piatto, M3);
  - casi davvero ambigui («nachos», «hummus»), dove la domanda è giusta.
- **Ordine consigliato, per rischio e resa:**
  1. B1 e B2 (poche righe ciascuno, chiudono i silenzi e le promesse false);
  2. A2 insieme al prompt v3;
  3. A4, A5, A6;
  4. B3/A8, da misurare sui corpus v2/v3 per il costo in chiamate.
