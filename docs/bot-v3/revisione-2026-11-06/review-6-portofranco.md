# Revisione 6 — giornate lunghe sul menu VERO di PortoFranco (bot v3, ramo codex/manuel-bot-v3-1106 @ 80afa9d8 = b41894dc + docs)

**Cosa ho provato.** **319 conversazioni, 1.832 turni** sul menu reale di PortoFranco (CENA 110 piatti, MENU PRANZO 31, DRINKS 23; copia stabile in `tests/fixtures/portofranco-1106.json`), con `runConversation` e un lettore finto a piano. **133 conversazioni hanno da 6 a 13 turni**: 43 scritte apposta (giornate, file `f`/`h`) e 90 ottenute concatenando conversazioni più brevi in «giornate» con pause di 2–3 minuti (file `i`/`j`), per far emergere gli effetti dello stato che si trascina da un messaggio all'altro. Le altre 186 hanno da 2 a 5 turni e isolano un comportamento. Ci sono 103 vocali (trascrizioni senza punteggiatura), 9 attese oltre i 10 minuti e 32 conversazioni con lo script del lettore (passi come li darebbe Haiku). Gli altri messaggi che finiscono al lettore ricevono `other` 0,9, come `FakePlanReader`, e nell'uscita sono marcati «LETTORE (non scritto)»: in quei casi non giudico la lettura del modello, solo ciò che il motore fa con lei.
- Banco: `tests/bot-v3/_rev6-portofranco.test.ts` (non asserisce; `REV6_RUN=1 REV6_OUT=… [REV6_CASES=file] [REV6_ONLY=regex]`).
- Casi: `tests/bot-v3/corpus/_rev6-{a-giornata,b-contesto,c-nomi,d-multi,e-domande,f-lunghe,g-lettore,h-giornate,i-giornate-unite,j-giornate-unite,z-sonde}.json`.
- **Ogni difetto qui sotto ha una riproduzione minima in `_rev6-z-sonde.json`** (nome del caso tra parentesi). Le uscite complete sono in `scratchpad/rev6/out-tutto.txt`, `oi.txt` e `oj.txt` della sessione.
- Non ho toccato `apps/server/src`. Nessuna rete, nessun DB vero.
- Molte cause stanno nel **v2** (il v3 lo usa per ogni passo). Le indico come «v2»: sul v3 contano allo stesso modo, perché PortoFranco gira sul v3.

---
## BLOCCANTI

### B1. «nei X [metti] <piatto che c'è già> a N» crea un DOPPIONE invece di cambiare il prezzo, scritto subito (z: Z-B1)
- `«nei desserts il tiramisù a 6»` → `*Menu CENA aggiornato*`; menu: `CENA / DESSERTS / Tiramisù: — → 6` (nuovo, accanto a TIRAMISÙ 5 €).
- `«nei desserts metti il tiramisù a 6»` crea un terzo Tiramisù. `«nelle pinse la classica a 10»` → `PINSE / Classica: — → 10`. A voce, `🎤«nei burger il vegan a 16 e 50»` → `BURGER / Vegan: — → 16.5`.
- `«negli starters metti gli arrosticini a 8 e le onion rings a 5,5»`: ARROSTICINI diventa un doppione `(nuovo)`, mentre ONION RINGS cambia prezzo (incoerente nello stesso messaggio).
- Dopo, `«il tiramisù a 7»` → `Quale *Tiramisù*? 1. TIRAMISÙ 2. Tiramisù 3. Tiramisù … riscrivimi il nome intero`: **il prezzo di quel piatto non si può più cambiare dal bot**. Lo stesso succede con «Philly» (F23).
- Nelle giornate unite (J24) il secondo «metti pasta al forno a 0» crea `Pasta al forno+` e lo svuota successivo cancella il Minestrone.
- **Cosa deve fare:** un piatto già nel sottomenu, detto con un prezzo, è un cambio di prezzo (o al massimo «*Tiramisù* c'è già a 5 €: lo metto a 6?»). Mai un secondo piatto con lo stesso nome.
- **Causa (v2):** `bot-v2/engine.ts:186`. `buildWrite` chiama `findExisting(n,…)` con il prezzo ancora attaccato al nome («il tiramisù a 6»), quindi non trova niente. Il prezzo si stacca solo dopo (`:192`), e a quel punto il piatto viene creato come nuovo.
- **Correzione minima:** staccare `PRICE_TAIL` prima di `findExisting`. Se il piatto esiste ed è visibile con un prezzo diverso, emettere `{kind:'price',id,price}` (e la riga «Prezzo cambiato»). Se il prezzo è uguale, scrivere «già in carta».
- **Rischio:** basso-medio. Cambia solo gli elenchi con nomi già in carta; gli elenchi di piatti nuovi restano come sono.

### B2. Catena di «A che prezzo metto…?»: un messaggio che non risponde fa sparire in silenzio uno o più piatti nuovi (z: Z-B2, Z-B2b)
- `«nei primi del menu pranzo metti pasta e fagioli, carbonara»` → `A che prezzo metto *Pasta e fagioli*…?`. Poi `«mandami il pranzo»` → PDF e `A che prezzo metto *Carbonara*…?`. Poi `«10»` → solo `Carbonara: — → 10`. **Pasta e fagioli è persa senza una parola.**
- È il flusso del pranzo vero (F02, Z-B2b): `«i secondi del pranzo sono pollo arrosto, polpette al sugo»` → «sì» (cancella i secondi vecchi) → domanda su Pollo arrosto → `«0»` → `Non ho capito` e domanda su **Polpette**. Il pollo arrosto non tornerà più.
- In H29 (vocale col lettore: 2 primi e 2 secondi) un «0» salta da Pasta e fagioli direttamente a Cotoletta: **3 piatti persi su 4**.
- **Cosa deve fare:** il messaggio che non risponde si esegue, e la domanda corrente si ripete. Così fa già con una domanda sola (A12, P5: «Cannolo»).
- **Causa (v2):** `bot-v2/engine.ts:931-934`. `stepInner(prev,…)` riceve come `prev` la domanda successiva della catena (`ask_price` Carbonara), che risponde a sua volta con `out.state.kind==='ask_price'`; a `:934` si fa `return out` e la domanda corrente cade.
- **Correzione minima:** se `state.prev` è un `ask_price`/`ask_section`, eseguire il comando sulla base della catena (il primo stato che non è una domanda), poi rimettere tutta la catena intatta e ripetere `askText(state)`.
- **Rischio:** basso.

### B3. «svuota i primi e metti A, B» a voce: l'elenco viene scritto PRIMA e lo svuota rimandato cancella anche i piatti appena messi (z: Z-B3, Z-B3b)
- `🎤«nel menu pranzo svuota i primi e metti pasta al forno a 0 e minestrone»`. Il piano annuncia: 1 PDF, 2 svuota, 3 aggiungi.
- «sì» → parte il PDF (del menu vecchio, vedi M1) e arriva una proposta del solo elenco. «sì» → scrive Pasta al forno e chiede il prezzo del Minestrone. «6» → scrive il Minestrone, poi `Riprendo: Svuoto i *Primi*…  Vuoi eliminare questi 4 piatti?`. «sì» → `Fusilli…, Zuppa…, Pasta al forno: 0 → —`.
- **Il piatto appena chiesto dal titolare viene cancellato.**
- Scritto (`«nel menu pranzo svuota i primi e metti pasta al forno a 7, minestrone a 6»`): il risultato finale è giusto, ma la proposta dice «Vuoi eliminare questi **4** piatti» (con i due nuovi) e poi ne elimina 2. Il testo non dice il vero.
- Con il lettore (G12 e I30) la proposta «Vuoi eliminare questi 9 piatti» più «In quale sottomenu metto *Tiramisù a 5*…» (il prezzo resta dentro il nome) si **ripete in coda a ogni messaggio dopo**, per 5 messaggi di fila (spritz, hugo, negroni…). Basta un «sì» qualsiasi per cancellare tutti i dolci.
- **Cosa deve fare:** «svuota X e metti A, B» è UN elenco `replace:true`: la stessa regola che `PLAN_RULES` dà a Haiku.
- **Causa:**
  - `bot-v3/segment.ts:28-29`: il taglio «e + verbo» separa «svuota…» da «metti…»;
  - `bot-v3/engine.ts:181-189`: la domanda dello svuota va in coda e l'elenco si scrive;
  - `engine.ts:114-129`: `activate` rigioca lo svuota sullo snapshot di ADESSO, quindi con i piatti nuovi.
- **Correzione minima:** in `rulesTurn`, due pezzi consecutivi `clear(sezioni S, Menu M)` + `list` sullo stesso S/M (o senza sottomenu) diventano un solo `list` con `replace:true`. In più, `activate` non deve mai includere tra i piatti da svuotare quelli creati dopo `q.at`.
- **Rischio:** medio (tocca il segmentatore). Va provato con il corpus V3R degli svuota.

### B4. «sprite» = SPRITZ: una lettera di differenza vale come nome esatto. Prezzo e «finito» scritti senza conferma né «hai detto» (z: Z-B4)
- `«la sprite a 4»` → `*SPRITZ*: ora costa 4,00 €` (menu: `SPRITZ: 6.5 → 4`). `«la sprite è finita»` → SPRITZ finito. Solo «togli la sprite» chiede «Intendi *SPRITZ*?».
- Nel piano (lettore `[availability fanta, price sprite 4]`): `1. *SPRITZ* a 4 €` **senza «(hai detto «sprite»)»**, e al «sì» `SPRITZ: 6.5 → 4`.
- Lo stesso meccanismo fa scrivere senza conferma «capriciosa», «margerita», «churro». Lì è un bene, ma per la stessa via passa qualsiasi parola a una lettera da un piatto di 5+ lettere.
- **Cosa deve fare:** se il nome detto è uguale solo «a meno di una lettera», si tratta come refuso: «Intendi *SPRITZ*?» (come fa il togli), oppure `near` con «hai detto» nel piano.
- **Causa:**
  - `lib/owner-brain-svuota.ts:134-135`: `sameName` accetta `lev1` per parola;
  - v2: `bot-v2/engine.ts:403` (`ty` di `findDish`, considerato «nome», non refuso) per prezzo e disponibilità;
  - v3: `bot-v3/replies.ts:120` (`exact` di `resolveDish` con `sameName`).
- **Correzione minima:**
  - in `findDish`, tenere `ty` solo per le differenze di articoli, preposizioni e plurali. Le corrispondenze `lev1` vanno a `ty2`, cioè al ramo che per prezzo e disponibilità chiede «Intendi…?»;
  - in `resolveDish`, `exact` solo con `plain` uguale; `sameName` diverso da `plain` vale `near`.
- **Rischio:** medio. Più domande «Intendi…?» sui refusi veri, ma mai una scrittura sul piatto sbagliato.

### B5. «togli la classica» (CENA) → «rimettila» rende visibile la CLASSICA nascosta del PRANZO; quella della cena resta eliminata (z: Z-B5)
- `«togli la classica»` → `CENA / PINSE / CLASSICA: 9.5 → —`.
- `«rimettila»` → `*Menu PRANZO aggiornato* … Rimesso: *CLASSICA*.`; menu: `MENU PRANZO / PINSE / CLASSICA: 9.5 FINITO NASCOSTO → 9.5 FINITO`. La pinsa della Cena resta eliminata.
- **Cosa deve fare:** «rimettila» = il piatto appena tolto (qui l'annulla).
- **Causa (v2):** `bot-v2/engine.ts:592`. `cmdRestore` cerca PRIMA un piatto nascosto con quel nome in tutto il locale, e se lo trova salta il ramo dell'annulla (`:595`).
- **Correzione minima:** se `recentRemoval(n)` trova il piatto tolto da poco, vince sul nascosto. Il nascosto si considera solo nello stesso Menu del tolto, oppure se il Menu è stato detto.
- **Rischio:** basso.

### B6. «nel pranzo la caesar salad di gamberi a 12» → proposta «Tolgo le 4 insalate, metto *Gamberi a 12*»; il «sì» la scrive (z: Z-B6)
- Risposta: `*Ho capito così* / *Tolgo:* • CAESAR SALAD DI GAMBERI Iceberg… (+3) / Nei *SALAD* del *Menu PRANZO* metto: • Gamberi a 12 / Va bene?`.
- «sì» → le 4 insalate del pranzo `11 → —`, `SALAD / Gamberi: — → 12`.
- **Cosa deve fare:** un prezzo per *CAESAR SALAD DI GAMBERI Iceberg…* (il nome del pranzo contiene la descrizione; via lettore `price` funziona, G14), oppure la domanda «Intendi …?».
- **Causa (v2):** `bot-v2/reader.ts:472-476`. Un sottomenu di una parola («SALAD») detto in mezzo al nome del piatto si tiene comunque (`||W.includes(k)`), e la frase diventa «i SALAD sono: gamberi a 12», un elenco che sostituisce. Il prezzo esatto fallisce prima, perché i nomi del pranzo sono lunghi.
- **Correzione minima:**
  - togliere `||W.includes(k)` (il sottomenu vale solo «dopo nei/nel/…», all'inizio o prima dei «:»);
  - se il resto dopo «X a N» è il principio di un piatto in carta, leggere un prezzo.
- **Rischio:** medio (lettura degli elenchi): va provato col corpus del v2.

### B7. «nei desserts metti la crostata a 5 e la panna cotta a 4» → UN piatto «Crostata a 5 e la panna cotta» a 4 €, scritto subito (z: Z-B7)
- Scritto: `CENA / DESSERTS / Crostata a 5 e la panna cotta: — → 4`, senza domande.
- Vocale (H25): il piano dice `1. Nei *DESSERTS* … aggiungo: crostata a 5 e la panna cotta a 4`, una frase che sembra giusta. Al «sì» scrive lo stesso piatto unico, e dopo «quali piatti ho messo oggi?» risponde `• Crostata a 5 e la panna cotta`.
- Senza articoli («crostata a 5 e panna cotta a 4») funziona.
- **Cosa deve fare:** il prezzo chiude un piatto; «e + articolo» dopo un prezzo apre il piatto successivo.
- **Causa (v2):** `bot-v2/reader.ts:442-448`. Il prezzo in coda diventa un segnaposto, ma il taglio sulla «e» che segue lascia unito «la crostata ‹prezzo› e la panna cotta» quando dopo la «e» c'è un articolo (dish-split non taglia: «la «e» divide solo se…»).
- **Correzione minima:** dopo un segnaposto di prezzo, una « e » (con o senza articolo) taglia sempre.
- **Rischio:** basso.

### B8. Una domanda «Quale X? 1. (CENA) 2. (PRANZO)» sposta il Menu di contesto sulla CENA: il comando dopo agisce sul piatto della cena (z: Z-A1, prova Q1)
- `«nel menu pranzo il pulled pork è finito»` (contesto PRANZO) → `«il doppio cheese burger è finito»` → `Quale…? 1. (CENA) 2. (MENU PRANZO)`.
- Poi `«togli il chicken burger»` → `*Menu CENA aggiornato* Eliminato: *CHICKEN BURGER*` (menu: `CENA / BURGER / CHICKEN BURGER: 14 → —`).
- Senza la domanda in mezzo (P6, Q2) toglie quello del PRANZO.
- **Cosa deve fare:** il contesto resta PRANZO. Al massimo il bot chiede «quale», visto che esistono due Chicken burger.
- **Causa (v2):** `bot-v2/engine.ts:895` (`ctxOf`): per `ask_dish` il contesto diventa il Menu della **prima opzione**, anche quando le opzioni sono in due Menu.
- **Correzione minima:** `ask_dish` imposta il contesto solo se tutte le opzioni stanno nello stesso Menu.
- **Rischio:** basso.

---
## ALTI

### A1. Il Menu di contesto non vale per prezzo e «finito» (vale solo per il togli) (z: Z-A1)
- `«nel menu pranzo il pulled pork è finito»` → `«il chicken burger a 14»` → `Quale *Chicken burger*? 1. CENA 2. PRANZO … riscrivimi il nome intero`.
- Lo stesso succede dopo `«mandami il menu cena»` (B02), `«a pranzo …»` (B03) e `«mandami il menu pranzo»` (B19), e per «il doppio cheese burger è finito».
- Invece `«togli il chicken burger»` usa il contesto (P6).
- Con il lettore (G07) i due prezzi vengono rifiutati entrambi con «Riscrivimi il nome intero».
- A PortoFranco gli omonimi CENA/PRANZO sono tanti: PULLED PORK, CHICKEN BURGER, DOPPIO CHEESE BURGER, CAESAR, pizze e pinse.
- **Causa (v2):** `bot-v2/engine.ts:497-498` (`const c=…; void c;`: il contesto viene calcolato e buttato) e `:477-481` (`dishHits` senza contesto). Può darsi che sia una scelta: va decisa, perché è incoerente con `dishScopes` (`:415-419`), che il togli usa.
- **Correzione minima:** mettere `itemsOf(ctx)` come primo ambito di `dishHits` per prezzo e disponibilità, quando il contesto è fresco (10 minuti). La risposta dice già «(MENU PRANZO › …)».
- **Rischio:** medio (scrive dove prima chiedeva). Il Menu è visibile nella riga di conferma, e c'è «annulla».

### A2. «Quale X? … Non ho cambiato niente: riscrivimi il nome intero del piatto» per i PREZZI: una domanda a cui non si può rispondere (z: Z-A2)
- Gli omonimi hanno lo stesso nome intero: CHICKEN BURGER in due Menu; PINK, T-ANGUS, FRESCO, HUMMUS 3–4 volte nella CENA (Antipasti e due volte in TACOZ).
- Non resta nessuno stato:
  - `«1»` e `«tutti»` → `Non ho capito`;
  - `«della cena»` → **PDF della cena** (F22, Z-A2) e il prezzo non cambia;
  - `«l hummus degli starters a 6,5»` → `Non ho capito`.
- Con i dati reali di PortoFranco, il prezzo di tacos e hummus **non si può cambiare dal bot**.
- **Causa (v2):** `bot-v2/engine.ts:490` (`priceWhich` senza stato), testo in `bot-v2/replies.ts:146`.
- **Correzione minima:** la stessa domanda del «finito» (`ask_dish` con i numeri e «tutti»), con la scheda del prezzo parcheggiata. Accettare anche «della cena», «del pranzo», «quello degli starters».
- **Rischio:** basso.

### A3. Il nome esatto non vince sulla variante di genere o di numero: FRESCA, VEGANA, VEGAN (z: Z-A3)
- `«la fresca a 15»` → `Quale *Fresca*? 1-3. Fresco (tacos) 4. FRESCA` + «riscrivimi il nome intero»: FRESCA è già il nome intero.
- `«la vegana è finita»` / `«togli il vegan»` → domanda VEGAN/VEGANA.
- A voce, `«togli il vegan e la margherita a 9»` → `Per «vegan» ci sono più piatti in carta: *VEGAN* e *VEGANA*. Questa parte non la faccio: riscrivimela col nome intero.` Il titolare non può farlo.
- **Causa:** v2 `bot-v2/engine.ts:401` (`ex` confronta le radici: `stem('fresca')=stem('fresco')`); v3 `bot-v3/replies.ts:120` (`sameName`).
- **Correzione minima:** prima l'uguaglianza `plain` letterale (senza articolo); se trova un piatto solo, è quello. Le radici solo dopo.
- **Rischio:** basso.

### A4. Menu PRANZO di PortoFranco (piatti a 0 €, si paga il «Menu Completo»): «A che prezzo metto X?» non accetta «0», «senza prezzo», «niente» (z: Z-A4)
- `«nel menu pranzo nei primi metti pasta e patate»` → domanda sul prezzo.
- `«0»` e `«senza prezzo»` → `Non ho capito` e la domanda ripetuta. La sola uscita è un prezzo finto (che finisce pubblicato) oppure saperlo e scrivere «a 0» nella frase, che funziona.
- È l'aggiornamento quotidiano del pranzo, e si combina con B2.
- **Causa (v2):** `bot-v2/engine.ts:192` (si chiede il prezzo se il Menu non è `pricing:'fisso'`; il MENU PRANZO reale non lo è) e `:716` (`!(price>0)`).
- **Correzione minima:** se tutti i piatti visibili del sottomenu (o del Menu) costano 0, creare a 0 senza chiedere; in ogni caso accettare «0», «senza», «niente» come risposta.
- **Rischio:** basso.

### A5. Piatti che si chiamano «Menu …» (Menu Completo 15 €, «menù primo + secondo» 12 €): risposta «?», «Niente prezzi fissi», domanda di svuotare o eliminare il Menu PRANZO intero (z: Z-A5)
- `«il menu completo a 16»` → la risposta è letteralmente `?` + `Rispondi col nome del Menu.` (stato `ask_menu` senza opzioni). `«pranzo»` → **PDF del pranzo**.
- `«nel pranzo il menu completo a 16»` (anche via lettore, G15) → `*Niente prezzi fissi* Nel *Menu PRANZO* ogni piatto ha il suo prezzo.`
- `«nel menu pranzo togli il menù primo + secondo»` → `Vuoi *svuotare* il *Menu PRANZO* o *eliminarlo*… 31 piatti`. Dopo un PDF ritorna come `Riprendo: Elimino il *Menu PRANZO* intero`.
- **Causa (v2):**
  - `bot-v2/engine.ts:862`: con 0 Menu fissi, `options` è vuoto e la domanda esce vuota;
  - il lettore v2 trasforma «il menu X a N» in `formula_price` e «togli il menù …» in `delete_menu` anche quando X è un piatto.
- **Correzione minima:**
  - `cmdFormula` senza Menu fissi → `cmdPrice` sul piatto con quel nome, se esiste; mai un `ask_menu` con 0 opzioni;
  - nel lettore, «togli il menu X» dove X è il nome di un piatto → `remove`.
- **Rischio:** basso.

### A6. «rimetti X» su un piatto FINITO o ancora in carta: «Non lo trovo fra i piatti tolti… scrivimi «negli antipasti inserisci X»» (z: Z-A6)
- `«la margherita è finita»` → `«rimetti la margherita»` → `Per rimettere *Margherita* scrivimi «negli antipasti inserisci margherita»`. La pizza resta finita, e seguire il consiglio creerebbe un doppione negli Antipasti.
- Lo stesso succede con «rimetti anche le onion rings» (A02, G04), «rimetti il vegan a 15» (A04) e «rimetti la marinara» (H06).
- Nel piano (G01, G02): `5. Rimetto *pittsburgh*` (già in carta); al «sì» `Per rimettere *Pittsburgh* scrivimi «nei cocktails inserisci pittsburgh»`.
- **Causa (v2):** `bot-v2/engine.ts:600-601` (`restoreNotFound` con il primo sottomenu del Menu nella cronologia). Nel v3, `describeIntent` promette «Rimetto» senza controllare.
- **Correzione minima:**
  - prima di `restoreNotFound`, `findDish` sul visibile: se è finito → `available:true`; se è in carta → «*X* è già in carta»;
  - mai un consiglio di inserimento quando il piatto esiste.
- **Rischio:** basso.

### A7. Nel piano «mandami tutti e due i menu» dopo un passo sulla Cena diventa il PDF della sola Cena (z: Z-A7)
- Lettore `[remove trippa {pranzo}, availability pulled pork {stasera}, pdf 'all']`. Il piano dice `3. Ti mando il PDF del tutti i Menu`; al «sì» arriva `Nel PDF c'è il Menu *CENA*`.
- **Causa (v3):** `bot-v3/engine.ts:298`. `m` è la stringa `'all'`, non un oggetto, quindi si entra nell'`else` e `ctxMenu` sovrascrive il PDF (`s={...s0,menu:{id:im.id}}`).
- **Correzione minima:** applicare il Menu implicito solo quando `m==null`. Correggere anche la grammatica: «il PDF di tutti i Menu».
- **Rischio:** basso.

### A8. Falso conflitto tra omonimi di Menu diversi: «il chicken burger della cena a 15, il chicken burger del pranzo a 14» (z: Z-A8)
- Risposta: `Su *CHICKEN BURGER* mi dici due cose diverse (a 15 € e a 14 €): questa parte non la faccio`. Lo stesso col lettore (G10).
- A PortoFranco i prezzi CENA/PRANZO degli stessi burger sono diversi, quindi è una frase naturale.
- **Causa (v3):** `bot-v3/engine.ts:233-254` (`planConflicts` usa come chiave il solo nome, senza il Menu).
- **Correzione minima:** chiave `nome|menuId risolto` (alias risolto). Due Menu diversi non sono in conflitto.
- **Rischio:** basso.

### A9. Piano con «nascondi il menu pranzo»: la riga dice `1. Menu_visible`, e il «sì» nasconde il Menu PRANZO intero (z: Z-A9)
- Il titolare non può sapere che cosa conferma, e l'azione è grossa: il pranzo sparisce per i clienti.
- **Causa (v3):** `bot-v3/replies.ts:131-166` (`describeIntent` non ha il caso `menu_visible`; il ripiego mostra il `kind`).
- **Correzione minima:** `case 'menu_visible'` → «Nascondo il *Menu PRANZO* (i clienti non lo vedono)» / «Pubblico …». Un test che nessun `kind` arrivi grezzo nel piano.
- **Rischio:** nullo.

### A10. Risposte parziali al piano: il piano viene buttato, oppure il «sì» successivo fa anche i passi esclusi (z: Z-A10)
- Piano di 3 passi (togli pittsburgh, margherita a 9, tiramisù finito).
- Solo con le regole:
  - `«solo la 2»`, `«tutte tranne la 3»`, `«no la 2 a 9,5»` → `Lascio stare quello che ti avevo elencato (non l'ho fatto). *Non ho capito*`. Va riscritto tutto;
  - `«sì ma la margherita a 9,5»` → piano buttato e solo la margherita scritta.
- Col lettore che legge «solo la 2» come `number`: `Qui mi serve solo *sì* o *no*:` + il piano ripetuto. Il «sì» seguente **toglie anche il Pittsburgh**, che il titolare aveva escluso.
- Col lettore `[no, price]` per «no la 2 a 9,5»: il piano cade e restano solo la conferma della margherita, così il resto si perde.
- **Causa (v3):** `bot-v3/engine.ts:312-334` (`answerPlan`: niente selezione dei passi) e `:432`. `PLAN_YES_OR_NO` non dice che «sì» vuol dire tutto.
- **Correzione minima:**
  - leggere con le regole «solo la N», «la N no», «tutte tranne la N» e filtrare `state.steps`, poi ripresentare il piano ridotto;
  - in alternativa, tenere il piano con «Non posso farne solo una parte: *sì* = tutti i N, *no* = niente; poi riscrivimi solo quello che vuoi».
- **Rischio:** basso-medio.

### A11. «sono finiti i churros, l'apple pie e la mini sacher» → «*churros, l apple pie e la mini sacher* non c'è nel menu»; il modello non viene chiamato (z: Z-A11)
- Tutti e tre i piatti esistono, e il messaggio di fine servizio è tipico. Vale anche per «sono tornati …».
- Lo script del lettore con i tre passi è pronto, ma il lettore non viene chiamato: le regole «possiedono» il messaggio e rispondono il falso.
- **Causa:** v2, la disponibilità prende tutto il resto come un nome unico; nel v3, `rulesTurn` (`bot-v3/engine.ts:340…`) accetta un `dishNotFound` del v2 come risposta finale.
- **Correzione minima:** se il nome di una disponibilità contiene «,» o « e », e così com'è non è un piatto, si spezza in più disponibilità (piano). Altrimenti `rulesTurn` restituisce null e decide il modello.
- **Rischio:** basso.

### A12. «nei dolci metti la torta caprese a 6» → «*Non trovo questo Menu* … Scrivimi il nome del Menu»; la risposta «cena» manda il PDF (z: Z-A12)
- «dolci» è un sottomenu (DESSERTS), non un Menu. Il titolare segue l'istruzione, scrive «cena» e riceve **un PDF**, mentre la torta non viene messa (F26).
- Con il Menu detto: `nel Menu *CENA* non c'è il sottomenu *Dolci*`, seguito dall'elenco dei sottomenu (dove c'è DESSERTS).
- **Causa (v2):** `bot-v2/engine.ts:365` (`resolveMenu` con le parole di sottomenu: nessun Menu ha «dolci», quindi `menuNotFound` senza stato). Mancano i sinonimi della portata: dolci↔desserts, antipasti↔starters, panini↔sandwich.
- **Correzione minima:**
  - sinonimi della portata in `secOf`/`resolveMenu`;
  - con il sottomenu sconosciuto, `ask_section` sul Menu di contesto, non `menuNotFound`.
- **Rischio:** basso.

### A13. 3 MILA FAHRENHEITH: con il nome intero le regole non capiscono; con il lettore «la 3mila è finita» risponde «già finito» sulla pizza NASCOSTA del pranzo (z: Z-A13)
- `«la 3 mila fahrenheith è finita»` (il nome in carta) → `*Non ho capito*`.
- Col lettore → `*Già finito* *3MILA FAHRENHEIT Spianata…* era già segnato finito`, ma è la copia nascosta del pranzo. La pizza della cena resta ordinabile, e il titolare crede il contrario.
- **Causa:** v2, il lettore non regge un nome che comincia con «3 mila» (l'inizio numerico viene preso come quantità); per il lettore vedi `bot-v2/engine.ts:477-481` (`dishHits`: il piatto nascosto vince quando il visibile si trova solo per refuso). È il M8 del revisore 5, ancora aperto.
- **Correzione minima:** preferire i visibili in tutti i livelli di `findDish`; una prova col nome intero che comincia con una cifra.
- **Rischio:** basso.

---
## MEDI

- **M1. Nel vocale «nel menu pranzo togli …» compare un passo fantasma «1. Ti mando il PDF del *Menu PRANZO*»** (B13, P3, Z-M1, D20). Quando gli altri passi chiedono conferme, quel PDF parte al primo «sì» col menu **vecchio** (Z-B3).
  - **Causa:** `bot-v3/segment.ts:27` (`NOT_BEFORE_VOICE` copre «nel X [del Y]» ma non «nel menu pranzo»: il pezzo «nel menu pranzo» viene letto come PDF).
  - **Correzione:** aggiungere `(?:menu\s+)?\S+` alla locuzione; oppure scartare un pezzo che sia solo «nel/nella menu X».
- **M2. Le domande cadono in silenzio** e la risposta dopo diventa «Non ho capito»:
  - `ask_dish`/`ask_menu` seguiti da un altro comando o da un PDF (E04, H26, Z-M2): «1» → «Non ho capito»;
  - dopo 10 minuti (A11, E06): niente «la domanda è scaduta». Lo dice solo per le domande in coda (F14), non per quella aperta;
  - un numero fuori intervallo («3» con 2 opzioni; «3» alla domanda del crea-menu) chiude la domanda (E23, E19).
  - **Causa:** `bot-v2/engine.ts:935` («non è una risposta: la domanda decade»), `expireState` nel route, `chosenMenu`/`ask_dish` senza controllo dell'intervallo.
  - **Correzione:** una riga «(La domanda su *Pulled pork* l'ho lasciata: se serve, riscrivimela.)»; il numero fuori intervallo ripete la domanda.
- **M3. Quando il modello fallisce, il ripiego dice di non aver capito parti che le regole capiscono:** `🎤«togli il baby burger e il wagyu mettilo a 21»` → `Le parti «togli il baby burger» e «il wagyu mettilo a 21» non le ho capite` (F01, D14, F24, F29, C16 «il pittsburgh è finito»).
  - **Causa:** `bot-v3/engine.ts:464` (`PLAN_UNCLEAR` + `partLost` su tutti i pezzi).
  - **Correzione:** con il modello fallito, fare un piano con i pezzi che le regole leggono e nominare solo gli altri.
- **M4. Sostituzione letta dal modello, nota falsa:** `Tolgo BABY BURGER. Nei BURGER metto: Philly cheesesteak a 15 … La parte «metti il philly cheesesteak a 15» non l'ho capita`. Poi il «sì» lo fa (G09, Z-M4).
  - **Causa:** `bot-v3/engine.ts:420-422` (ogni passo copre al massimo un pezzo: lo `swap` copre «togli…» e lascia scoperto «metti…»).
  - **Correzione:** uno `swap` può coprire due pezzi, uno per `out` e uno per `in`.
- **M5. Piano incoerente sugli omonimi:** `2. *CHICKEN BURGER* a 15 € (ce n'è più di uno: ti chiedo quale al sì)` e sotto `Riscrivimi il nome intero del piatto`. Al «sì» non chiede e non fa (A25, P3b, Z-M5). Il «ti chiedo quale al sì» compare anche quando il Menu è già detto (`del Menu *CENA* (ce n'è più di uno…)`, P3 di G-file).
  - **Causa:** `bot-v3/engine.ts:272` e `:294` (`homonym` calcolato senza il Menu e senza sapere che il v2 per i prezzi non chiede).
  - **Correzione:** con un omonimo su un prezzo (finché A2 non c'è), il passo esce dal piano con la nota; con il Menu detto, niente frase.
- **M6. Testi della coda di domande in disordine:**
  - l'istruzione `Non ho ancora cambiato niente: rispondi col numero…` viene PRIMA di `Una domanda (1 di 3):` (E01, F14);
  - una riga orfana `: rispondi col numero, oppure *tutti*.` (E01, E22, H04, I44);
  - `Questa parte non l'ho fatta.: rispondi` (D13, F08, H04).
  - **Cause:** `bot-v3/replies.ts:17` (`stripQuestions` non riconosce «rispondi» minuscolo), `bot-v3/engine.ts:484` (taglia «Non ho ancora cambiato niente» e lascia i «:»), `bot-v3/replies.ts:201` (sostituisce lasciando i «:»).
- **M7. Nomi con davanti la categoria, il sottomenu o il Menu:** «la pizza margherita», «la pinsa classica», «pizza marinara a 7», «nelle pinse la strafica è finita», «nella cena il pulled pork è finito», «la quattro stagioni» → `*… * non c'è nel menu` (falso). È il M7 del revisore 5, ancora aperto; per PortoFranco pesa di più («pinsa classica» distingue proprio la pinsa).
  - **Correzione:** togliere «pizza/pinsa/il panino» davanti e il sottomenu o Menu detti come «nelle X / nella cena»; i numeri in lettere fino a 10.
- **M8. «mandami il menu» dopo un passo su un altro Menu:** nel piano G01 (sei passi quasi tutti sulla Cena, l'ultimo prima del PDF sul NEGRONI) il PDF diventa quello del Menu *DRINKS*. Si vede nel piano, ma è la scelta sbagliata.
  - **Causa:** `bot-v3/engine.ts:303` (il Menu implicito è quello del passo **immediatamente** prima).
  - **Correzione:** per il PDF senza Menu, chiedere se i passi toccano più Menu.
- **M9. «svuota i desserts e metti …» (piano, G12/P3):** il piano dice `Svuoto il *DESSERTS* del Menu da dirmi (ti chiedo quale…)` anche se DESSERTS esiste in un Menu solo. Poi due domande insieme, con «Tiramisù a 5» come nome. Il risultato è giusto solo dopo 4 turni (stessa radice di B3).

## BASSI
- `«rinomina il baby burger in mini burger»` → `*Si fa dalla dashboard* I nomi dei Menu e dei sottomenu si cambiano dalla dashboard: qui cambio solo i piatti.` È il soggetto sbagliato e il testo si contraddice (H23).
- Il sottomenu ripetuto in partenza: «Quale *L hummus*?» e «*l angus praim*» (l'elisione «l » non viene tolta in `availWhich`/`dishNotFound`).
- `«mandami le bevande»`, `«mandami la carta»` → «Quale menu ti mando?» anche col lettore (nessun alias bevande→DRINKS) (G05).
- «c'è il wagyu?» risponde senza il prezzo; «quanto costa il wagyu» non esiste come domanda (F27).

## Fuori dal mio perimetro, visto di passaggio
- «nascondi il fish and chips» = elimina: la scelta di Manuel è ancora aperta (A23).
- «abbassa tutte le pinse di un euro»: già nota.
- `«il nachos sono finiti»` → NACHOS CHEDDAR senza chiedere (c'è anche GUACAMOLE NACHOS): scelta del v2 sul principio del nome.

---
## Cosa funziona bene
1. I piani vocali puliti (fino a 6 passi, prezzi in lettere letti dal modello, «sì va bene», «ok vai», «si si») scrivono esattamente ciò che annunciano, e un «annulla» li disfa in blocco.
2. Il tetto dei 6 passi, i conflitti veri («margherita a 9 e a 9,50», «togli e prezzo»), il piano scaduto dopo 10 minuti e «annulla» dentro il piano vengono detti chiaramente, senza scritture.
3. Le domande con numeri per «finito» e togli sugli omonimi reggono «1», «2», «tutti», «tutti e due», «entrambi», «quello della cena», «pranzo», anche a catena e con «1 di N» corretto.
4. I nomi parziali e i refusi della carta vera (costata, polpo, nuggets, guacamole, hobgoblin, trooper, tiramisu, cheesecake→«Intendi…?») funzionano; le richieste scritte multiple su righe diverse si scrivono tutte, insieme al PDF.
5. Gli alias «stasera», «a pranzo», «a cena», «del pranzo» e «della cena» detti nella frase vengono rispettati, nel piano e al «sì».

## Quanto manca alla perfezione
Sul menu di PortoFranco **non ci siamo ancora**: direi un 70%. Con 8 bloccanti ancora aperti, il bot non è sicuro da lasciare da solo su questo locale.
- Quattro bloccanti scrivono qualcosa di sbagliato senza nessuna conferma:
  - B1, doppioni dagli elenchi;
  - B4, sprite→spritz;
  - B5, la pinsa del pranzo rimessa al posto di quella della cena;
  - B7, «crostata a 5 e la panna cotta».
- Due perdono piatti in silenzio o cancellano piatti appena messi (B2, B3); B8 sposta il contesto sul Menu sbagliato.
- Il pranzo di PortoFranco (piatti a 0 €, «Menu Completo» come piatto, nomi con la descrizione dentro) è il punto più debole: A4 + A5 + B2 + B6 si incontrano in **ogni** aggiornamento del pranzo.
- Sulla cena, omonimi e doppioni (tacos ×3, hummus ×4, burger in due Menu) più A1/A2/A3 rendono impossibili alcuni cambi di prezzo: il bot chiede di «riscrivere il nome intero» quando il nome intero è già quello.
- Quasi tutte le correzioni sono locali, da 1 a 10 righe nei file indicati. Le più delicate sono B3 (segmentatore) e B6 (lettura degli elenchi), da provare con il corpus V3R e con quello del v2.
- Chiusi i bloccanti e A1–A5, stimo il 90%. Il resto è soprattutto chiarezza delle domande (A10, M2, M6) e nomi con la categoria davanti (M7).
