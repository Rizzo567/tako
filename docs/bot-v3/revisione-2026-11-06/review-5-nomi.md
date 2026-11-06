# Revisione 5 — risoluzione dei nomi e promesse del piano (bot v3, ramo codex/manuel-bot-v3-1106 @ 9dc926a8)

**Cosa ho provato.** 878 risoluzioni di nomi: 292 chiamate dirette a `resolveDish` su nomi presenti o vicini alla carta, più 586 su nomi comuni assenti, su Victoria e sul menu vero di PortoFranco (circa 440 nomi distinti). Poi **110 conversazioni** con `runConversation`. Nessun file sorgente, test o JSON modificato. I miei file sono `tests/bot-v3/_rev5-resolve.test.ts`, `_rev5-brute.test.ts` e `_rev5-conv.test.ts`; i casi sono in `scratchpad/rev5-c{1..5}.json` e le uscite in `scratchpad/rev5-o{1..5}.txt`. Per i casi «reader» il messaggio scritto è `qwerty asdfgh zxcvb`: le regole non lo leggono, quindi decide il lettore finto, che restituisce i passi indicati. Ogni passo ha `confidence 0.9`, `source 'haiku'` e `menu null`, salvo dove indicato.

---
## BLOCCANTI

### B1. Un Menu detto con l'alias («stasera», «pranzo», «sera») viene sostituito dal Menu del passo prima: il piano dice un Menu, il «sì» ne usa un altro
- Victoria, reader `[remove ['caprese'], pdf {alias:'sera'}]`, poi «sì».
  - Piano: `1. Tolgo *Caprese*` / `2. Ti mando il PDF del *Menu Cena*`.
  - Al «sì»: `Eliminato: *Caprese*.` … `Nel PDF c’è il Menu *Alla carta* come è pubblicato adesso.`
- Lo stesso succede con:
  - `[availability 'merluzzo in umido', pdf {alias:'sera'}]`: il piano annuncia «PDF del *Menu Cena*», arriva il *Menu Giorno*;
  - `[availability 'merluzzo in umido', clear {alias:'sera'} ['Primi']]`: il piano annuncia «Svuoto i *Primi* del *Menu Cena* (al sì ti chiedo conferma)», al «sì» risponde «I *Primi* del *Menu Giorno* sono già vuoti»;
  - `[price 'caprese' 11, list {alias:'sera'} Primi ['carbonara']]`: il piano annuncia «Nei *Primi* del *Menu Cena* aggiungo: carbonara», il «sì» chiede «A che prezzo metto *Carbonara* nei *Primi piatti*?» e con «12» scrive `Alla carta / Primi piatti / Carbonara: — → 12`;
  - PortoFranco, `[remove 'arrosticini', pdf {alias:'pranzo'}]`: il piano annuncia «PDF del *Menu PRANZO*», arriva il Menu *CENA*.
  - Con le regole (vocale «togli la caprese e mandami il menu di stasera») va bene: le regole danno già l'id del Menu.
- **Cosa deve fare:** usare il Menu annunciato nel piano.
- **Causa:** `engine.ts:287` (blocco A21 di oggi). Se `menu` non è `{id}`, si entra nell'`else`, e `ctxMenu` (il Menu implicito del passo prima) sovrascrive l'alias. La riga del piano invece viene descritta con l'alias (`describeIntent(s0,…)`).
- **Correzione minima:** se `m` è `{alias}`, risolverlo con `resolveMenu(m,snap)`. Se il risultato è `one`, impostare `s={...s0,menu:{id}}` e `ctxMenu` a quell'id; altrimenti lasciare `s0` com'è, senza mai applicare `ctxMenu`.
- **Rischio:** basso; tocca solo i passi con alias.

### B2. Il controllo «parole che combaciano» accetta prefissi di UNA lettera: «smash burger», «aperol», «sorbetto» finiscono su *U.S.A BURGER*
- PortoFranco, reader `[remove ['smash burger'], availability 'negroni']`, poi «sì».
  - Piano: `1. Tolgo *U.S.A BURGER* (hai detto «smash burger»)`.
  - Al «sì»: `Eliminato: *U.S.A BURGER*.` (menu: `CENA / BURGER / U.S.A BURGER: 14.5 → —`).
- `[availability 'aperol', price 'spritz' 7]`: `Segno finito: *U.S.A BURGER* (hai detto «aperol»)`, poi al «sì» `U.S.A BURGER: 14.5 → 14.5 FINITO`.
- `[price 'smash burger' 15, …]`: `U.S.A BURGER: 14.5 → 15`.
- Dalla prova diretta di `resolveDish` (PortoFranco):
  - verso *U.S.A BURGER*: «americano», «amatriciana», «arrosto», «affogato», «amaretto», «aranciata», «avola», «anelli», «salmone affumicato», «pinsa avocado e salmone»;
  - ambigui su *U.S.A BURGER* | *Hendrick's*: «salame», «speck», «sorbetto», «supplì», «strudel», «sangria», «sambuca», «succo», «spremuta», «scampi», «spaghetti», «salmone»;
  - ambigui su *T-Angus*/*T-ANGUS*: «tacos», «taco», «toast», «torta», «tortilla», «tartare», «tequila», «tisana», «totani», «tremila»;
  - ambiguo su *Z-Pulled*: «zucca»;
  - «lasagne» va su *LAS CROQUETAS*, «ginseng» su *Gin Mare*.
- Victoria: «classica» e «club» risultano ambigui sulle quattro birre (token «cl»); «pannacotta» risulta ambiguo sui piatti «…e panna».
- **Cosa deve fare:** «non c'è in carta» (o al massimo una domanda), mai un burger.
- **Causa:** `replies.ts:120`. In `d.startsWith(w)||w.startsWith(d)` il token del piatto `d` può essere lungo una lettera (U.S.A → `u`,`s`,`a`; T-Angus → `t`; `a` non è in STOP), e lo stesso vale per `lev(d,w)<=1`.
- **Correzione minima:** chiedere `d.length>=4` (oltre a `w.length>=4`) sia per il prefisso sia per `lev≤1`; per `w.startsWith(d)` (parola composta) chiedere anche `d.length>=w.length-3`.
- **Rischio:** il caso V3R di Manuel «grane»≈«grana» resta, perché sono 5 lettere e `lev` vale 1.

### B3. Un nome ambiguo viene sostituito con la sua «parola comune», ma se quella parola è a sua volta un piatto, al «sì» il bot scrive lì senza chiedere
- PortoFranco, reader `[price 'pastrami lover' 6, pdf {alias:'cena'}]`, poi «sì».
  - Piano: `1. *PASTRAMI* a 6 € (hai detto «pastrami lover»: ti chiedo quale al sì)`.
  - Al «sì»: `*PASTRAMI*: ora costa 6,00 €.` (menu: `CENA / SANDWICH / PASTRAMI: 16 → 6`).
  - Il piatto voluto era *Pastrami Lovers* (taco, 5,5 €).
- `[price 'nachos' 8, …]`: il piano dice `*Nachos* a 8 € (…: ti chiedo quale al sì)`, poi al «sì» `NACHOS CHEDDAR: 7.5 → 8` senza domanda (poteva essere GUACAMOLE NACHOS).
- `[price 'onion ring' 6]`: il piano dice `*Onion* a 6 € (…: ti chiedo quale al sì)`, poi al «sì» `ONION RINGS: 5 → 6` senza domanda.
- **Cosa deve fare:** fare davvero la domanda tra i candidati mostrati, oppure non mettere il passo nel piano.
- **Causa:** `engine.ts:274`. Nella scheda finisce `first` (la prima parola con 4+ lettere), che il v2 al «sì» risolve per conto suo (esatto, contenuto…) su un piatto qualunque.
- **Correzione minima:** se `resolveDish(common)` non è a sua volta `ambiguous` con gli stessi candidati, il passo esce dal piano con la nota «ci sono più *X* in carta: …, riscrivimi il nome intero». Meglio ancora: conservare nella scheda gli id dei candidati e chiedere al «sì» solo tra quelli.
- **Rischio:** cambia il testo del caso «tagliata ru con le grane» (vedi A1).

### B4. Il controllo §1.18 dei conflitti gira PRIMA della risoluzione dei nomi: il piano elenca due cose opposte sullo stesso piatto e il «sì» non fa niente
- Victoria, reader `[remove ['caprese'], availability 'capresi']`.
  - Piano: `1. Tolgo *Caprese*` / `2. Segno finito: *Caprese* (hai detto «capresi»)`.
  - Al «sì»: `*Non ho cambiato nulla* … Nello stesso messaggio mi dici due cose diverse su *Caprese*.`
- Stesso esito per:
  - `[remove 'capresi', price 'caprese' 12]`;
  - `[price 'capresi' 9, price 'caprese' 10]`, con piano `*Caprese* a 9 € (hai detto «capresi»)` / `*Caprese* a 10 €`;
  - `[availability 'brusketta', availability 'bruschetta' true]`.
- **Cosa deve fare:** nominare il conflitto già nel piano (come fa per «caprese a 9 e caprese a 10» scritti uguali) e non promettere quei passi.
- **Causa:** `engine.ts:265` (`planConflicts(steps0…)`) gira prima di `fix` (271–276); dentro `planConflicts`, `resolved` (240) non conosce i nomi vicini.
- **Correzione minima:** rifare `planConflicts` su `kept1`, cioè sui nomi già risolti, e unire le note.
- **Rischio:** basso.

### B5. Un nome contenuto come sottostringa (non come parola) viene risolto sul piatto sbagliato; con i nomi lunghi di PortoFranco (con la descrizione dentro) un ingrediente diventa un piatto nascosto
- PortoFranco, reader `[availability 'pomodoro', price 'tiramisù' 6]`.
  - Piano: `1. Segno finito: *EMMETT Salsa di pomodoro, mozzarella fordilatte, onion rings, …* (hai detto «pomodoro»)`.
  - Il «sì» lo esegue: risponde «era già segnato finito», ma la scrittura è sul piatto sbagliato.
- Dalla prova diretta:
  - «cotto» → *COSTATA DI SCOTTONA* («s**cotto**na»);
  - «peroni» → *EMMETT…* («pe**peroni**»);
  - «pancetta» → *ALFRED…*;
  - «olive» → *ALABAMA CAESAR SALAD…*;
  - «carpaccio» → *SCROCCHIARELLA…* (nascosta);
  - «latte» → ambiguo fra le pizze «fiordi**latte**»;
  - «cola» → ambiguo tra «ru**cola**» e «choco**la**te»;
  - Victoria: «ella» → *Pulcinella*/«d**ella** casa».
- **Cosa deve fare:** considerare solo parole intere, e per gli ingredienti al massimo chiedere.
- **Causa:** `replies.ts:115` (`plain(nm).includes(p)`, senza confini di parola); a `116` un contenuto unico di una sola parola diventa `near`.
- **Correzione minima:** `(' '+plain(nm)+' ').includes(' '+p+' ')`.
- **Rischio:** basso; «birra 33» → «birra 33 cl» resta.

### B6. Le stesse parole vanno su piatti diversi a seconda che passino o no dal piano («gnocchi alla sorrentina»)
- Victoria, messaggio scritto da solo «togli gli gnocchi alla sorrentina» (v2): `Eliminato: *Gnocchi sorrentina*.` (Menu Cena).
- Vocale «togli gli gnocchi alla sorrentina e la caprese a 11» (anche col reader):
  - Piano: `1. Tolgo *Gnocchi alla sorrentina al forno*`, senza «hai detto».
  - Al «sì»: `Alla carta / Primi piatti / Gnocchi alla sorrentina al forno: 10 → —`.
- **Cosa deve fare:** dare la stessa scelta del v2 (per `sameName`, «alla» non conta), oppure chiedere, visto che due piatti corrispondono.
- **Causa:** `replies.ts:114–116`. L'«esatto» confronta solo `plain`, senza `sameName` (che il v2 usa); il contenuto unico vince ed è segnato `unique`, quindi senza «hai detto».
- **Correzione minima:** prima del contenuto, raccogliere i piatti con `sameName(nm,n)`. Uno solo → `exact`. Più di uno, oppure uno per `sameName` e un altro contenuto → `ambiguous`.
- **Rischio:** medio (il v2 usa `sameName` ovunque, quindi il piano si avvicina al v2).

### B7. Correzione «vicina» con distanza 2 su nomi brevi: «fanta» → *Fantasia*, «patata» → *Pirata*, «polenta» → *Paoletta*
- Victoria, reader `[availability 'fanta', price 'caprese' 11]`.
  - Piano: `1. Segno finito: *Fantasia* (hai detto «fanta»)`.
  - Al «sì»: `Alla carta / Pizze e calzoni / Fantasia: 9 → 9 FINITO`.
- Dalla prova diretta:
  - Victoria: «patata» → *Pirata*, «polenta» → *Paoletta*, «grande» → *Grappe*, «totano» e «tonnato» → *Tonno*, «avola» → *Zola*;
  - PortoFranco: «pasta» → *PARMA*, «crostata» → *COSTATA DI SCOTTONA*, «mele» → *MOSCOW MULE*, «babà» → *BABY BURGER*, «sprite» → *SPRITZ*, «cotta» → *CAESAR…gamberi cotti*.
- Nel piano compare «(hai detto «…»)», quindi l'errore è visibile, ma un «sì» veloce scrive sul piatto sbagliato.
- **Causa:** `replies.ts:125`. `lev≤2` vale già da 5 lettere, e a `120` `lev≤1` vale per token di 4 lettere.
- **Correzione minima:**
  - distanza ≤1 sotto le 8 lettere, ≤2 solo da 8;
  - stessa iniziale;
  - `lev≤1` sui token solo per token di almeno 5 lettere.
- **Rischio:** «capresi»/«brusketta»/«scaloppina» restano (distanza 1, oppure 8+ lettere).

---
## ALTI

### A1. «ti chiedo quale al sì» promette una domanda che al «sì» non arriva
- **Il bot dice che il piatto non c'è:**
  - Victoria `[price 'birra 50 cl' 6, …]`: piano `*Birra 50 cl* a 6 € (hai detto «birra 50 cl»: ti chiedo quale al sì)`, poi al «sì» `*birra 50 cl* non c’è nel menu`;
  - lo stesso per «tacos» (PF), «classica» (Victoria), «tremila» (PF), «pannacotta» (G7).
- **Per i prezzi il v2 non chiede, informa:**
  - è il caso di Manuel. Piano `1. *Tagliata* a 22 € (hai detto «tagliata ru con le grane»: ti chiedo quale al sì)`, poi al «sì» `Per «*Tagliata* a 22 €»: ci sono più *Tagliata* in carta: • … Riscrivimi il nome intero del piatto.`: niente domanda, il passo non è fatto;
  - lo stesso con «mezzo metro»: piano `*Mezzo* a 22 €`.
- **Scrive direttamente** senza chiedere: «la margherita», «lo spritz», «la bruschetta», «le patate al forno» (quest'ultimo con piano `Segno finito: *Patate*` e PDF «ti chiedo quale», al «sì» Menu Cena senza domande); B3.
- **Causa:** `engine.ts:274` e `285`. La domanda viene promessa dal genere della risoluzione e non da ciò che il v2 farà con la parola messa nella scheda.
- **Correzione minima:**
  - per `price` (dove il v2 informa): togliere il passo dal piano con la nota «ci sono più *X*: …»;
  - per remove/availability: promettere la domanda solo se `resolveDish(common).kind==='ambiguous'`;
  - quando i candidati non hanno una parola comune, togliere il passo con la nota.

### A2. Nome esatto con omonimi (*Insalata mista* ×3, *T-Angus* ×3, *Hummus* ×4): il piano promette di scrivere, al «sì» arriva una domanda non annunciata
- Victoria `[availability 'insalata mista', price 'caprese' 11]`: piano `1. Segno finito: *Insalata mista*`, al «sì» `Quale *Insalata mista*? 1. … (Menu Giorno) 2. … (Menu Cena) 3. … (Alla carta)`.
- Lo stesso per PortoFranco *T-Angus* e *Hummus* (col PDF della Cena già partito).
- Lo stesso per un piatto appena aggiunto in un altro Menu nello stesso piano: `[list Contorni {alias:'giorno'} ['patate al forno'], availability 'patate al forno']` → `Quale *Patate al forno*? 1. (Menu Giorno) 2. (Menu Cena)`, dove una delle due è appena nata.
- **Causa:** `engine.ts:272`. `exact` ritorna il nome senza contare quanti piatti lo portano.
- **Correzione:** se `snap.items.filter(plain(name)===p).length>1`, aggiungere «(ce n'è più di uno: ti chiedo quale al sì)»; per `price` vale invece A1.

### A3. Un «togli» con più nomi, di cui uno solo assente, sparisce per intero, compresi i nomi validi
- Victoria `[remove ['caprese','lasagna'], pdf carta]`.
  - Piano: solo `1. Ti mando il PDF del Menu *Alla carta*`, più la nota `«lasagna» non c’è in carta: questa parte non la faccio`.
  - Al «sì»: solo il PDF. **La caprese resta in carta e nessuno lo dice.**
- **Causa:** `engine.ts:275–276`. `dropIdx.add(idx)` scarta l'intero passo.
- **Correzione:** togliere da `names` solo i nomi assenti; scartare il passo solo se non resta nessun nome.

### A4. Un articolo nel nome (dal modello) falsa la risoluzione
- «la caprese» → `(hai detto «la caprese»)`.
- «la bruschetta», «la margherita», «lo spritz» → ambigui, con la falsa promessa «ti chiedo quale».
- «le patate al forno» → *Patate*.
- **Causa:** `replies.ts:112`. Il primo confronto è `plain(n)` con l'articolo dentro; solo `tokens` lo toglie.
- **Correzione:** togliere gli articoli e le preposizioni iniziali (lista STOP) prima di tutti i confronti.

### A5. PortoFranco: le copie dello stesso piatto con maiuscole diverse (*Cryspi Chicken*/*CRYSPI CHICKEN*) contano come due piatti
- «crispy chicken» (distanza 2) → `«crispy chicken» non c’è in carta`: il passo viene scartato, ma il piatto c'è.
- «cryspi chiken», «indian chicken cury», «gambero alla catalan» → piano `Segno finito: *Cryspi*` / `*Indian*` / `*Gambero*`.
- Per «gambero», al «sì» il v2 propone anche *GAMBERI AL PANKO*, che non era tra i candidati.
- **Causa:** `replies.ts:113` e `125`. I doppioni si tolgono per stringa esatta e non per `plain`.
- **Correzione:** togliere i doppioni per `plain(name)` (gli omonimi veri li chiede poi il v2, con A2).

### A6. Un piatto appena creato da un elenco: il prezzo detto PRIMA dell'elenco salta la risoluzione
- Victoria `[price 'carbonara' 12, list Primi {alias:'cena'} ['carbonara']]`.
  - Piano: `1. *Carbonara* a 12 €`, senza domanda e senza «hai detto».
  - Al «sì»: `Per «*Carbonara* a 12 €»: ci sono più *Carbonara* in carta: … Riscrivimi il nome intero` (non fatto).
  - Poi l'elenco finisce nel Menu sbagliato (B1).
- **Causa:** `engine.ts:270–271`. `createdNow` salta `fix` anche per i passi che vengono prima dell'elenco.
- **Correzione:** saltare la risoluzione solo se l'elenco che crea quel nome viene prima del passo.

### A7. Falso conflitto «da togliere e da rimettere» quando il piatto nuovo è contenuto nel nome di quello tolto
- Victoria, scritto «togli il fritto misto con verdure e nei secondi di pesce metti fritto misto» → `Su *Fritto misto con verdure* mi dici due cose diverse (da togliere e da rimettere): questa parte non la faccio`.
- Lo stesso per una sostituzione sola: «al posto dello stinco di maiale al forno con contorno metti lo stinco di maiale» (il passo è in conflitto con se stesso).
- **Causa:** `engine.ts:240`. `resolved()` usa «l'unico che lo contiene», quindi «fritto misto» diventa «fritto misto con verdure»; inoltre `putBack` (238) confronta lo `swap.in` con il proprio `out`.
- **Correzione:** per `putBack` valgono solo i nomi esatti o `sameName`; escludere lo `out` dello stesso passo.

### A8. «Rimetti X» nel piano
Che dentro un piano «rimetti» valga «annulla» è una scelta dello SPEC (§161). Il difetto è che il piano lo promette.
- Dopo «togli la caprese», reader `[restore ['caprese'], price 'bruschetta' 7]`.
  - Piano: `1. Rimetto *caprese*`.
  - Al «sì»: `«Annulla» lo faccio solo da solo: questa parte non l’ho fatta.` (il titolare non ha mai detto «annulla»).
- `[restore ['capresi'], …]` (piatto mai tolto, nome non risolto): piano `Rimetto *capresi*`, al «sì» `*Non lo trovo fra i piatti tolti*`.
- **Causa:** `replies.ts:137` ed `engine.ts:276`. `restore` non passa da `fix` e non viene controllato.
- **Correzione:** nel piano, se il nome è tra quelli tolti nella finestra di «annulla», mettere subito la nota UNDO_IN_PLAN e scartare il passo; altrimenti verificare che sia tra i tolti.

### A9. Prezzo su un piatto di un Menu a prezzo fisso, promesso nel piano
- Victoria `[price 'patate al forno' 5, pdf cena]`: piano `1. *Patate al forno* a 5 €`, al «sì» `*Prezzo non scritto* Nel Menu a prezzo fisso i piatti non hanno un prezzo`.
- **Correzione:** nel piano, se tutti i piatti con quel nome sono in Menu `fisso`, il passo esce con il testo del v2.

### A10. Sostituzione verso un piatto nuovo senza prezzo in un Menu alla carta
È parente del medio già noto «swap … nachos cheddar».
- `[swap out ['capresi'] in ['burrata'], …]`: piano `Tolgo *Caprese* e metto *burrata*`, al «sì» `*Manca il prezzo* … questa parte non l’ho fatta`.
- **Correzione:** nel piano, «(ti chiedo il prezzo al sì)» oppure la nota.

---
## MEDI (testo)
- **M1.** `Tolgo *Caprese* e *Caprese* (hai detto «capresi»)`: due nomi risolti sullo stesso piatto non vengono unificati (`engine.ts:276`, nessuna deduplica dopo `fix`).
- **M2.** `Tolgo *Caprese* e *Tagliata* (hai detto «capresi», «tagliata»)`: manca «ti chiedo quale», perché viene guardato solo `sd[0]` (`engine.ts:285`); in più «hai detto «tagliata»» per un nome uguale a quello mostrato.
- **M3.** Il passo incerto mostra un sottostringa: `Non sono sicuro di «Segno finito: *Zola*»` per «gorgonzola» (`replies.ts:103`, `inCarta` con `p.includes(plain(it.name))`).
- **M4.** Conflitto col nome del titolare in minuscolo: `Su *birra 33* mi dici due cose diverse` (`engine.ts:251`, ripiego `?? k`).
- **M5.** Piatto nuovo nello stesso piano, scritto con l'articolo o in forma più corta: `«il tiramisù» non c’è in carta` mentre l'elenco lo sta aggiungendo; dovrebbe essere la nota createdTouched (`engine.ts:271`, confronto con `plain` senza togliere l'articolo).
- **M6.** La nota createdTouched perde l'accento: `*Tiramisu* è un piatto nuovo` (`engine.ts:282` usa il nome passato da `plain`).
- **M7.** «quattro formaggi», «pizza margherita», «pinsa classica», «crispy chicken» danno «non c'è in carta». Per i primi tre anche il v2 da solo dice «Non trovo il piatto», quindi non è una regressione; resta un miglioramento (numeri in lettere, parola di categoria «pizza/pinsa» davanti).
- **M8.** «3mila» → *3MILA FAHRENHEIT Spianata…* (pranzo, nascosta) e «PDF del *Menu PRANZO*», mentre in Cena c'è *3 MILA FAHRENHEITH* visibile: la risoluzione non preferisce i piatti visibili.

## Fuori dal mio perimetro (v2, visto di passaggio)
- Scritto Victoria «la polenta è finita e la caprese a 11» → il v2 segna **finita la *Paoletta*** senza chiedere.
- «la patata è finita» → segna *Patate al forno* senza chiedere.
- Scritto PortoFranco «togli la pinsa avocado e salmone…» → `Quale *Salmone* tolgo? 1. *Calzone liscio* 2. *Calzone Farcito*`.
- «Questa parte non l’ho fatta.: rispondi col numero» è già nei medi noti («fatta.:»).

## Ordine consigliato
1. B1, B2, B5, B7 (`replies.ts:115,120,125` più `engine.ts:287`): sono poche righe e bloccano scritture sul piatto o sul Menu sbagliato.
2. B4: rifare `planConflicts` dopo `fix`.
3. B3 e A1 insieme: la domanda si promette solo se il v2 la farà davvero.
4. B6 e A4/A5: `sameName`, articoli, doppioni con maiuscole diverse.
5. A3, A6–A10.

Ogni correzione va provata con i casi qui sopra (`_rev5-conv.test.ts` con `REV5_CASES=…/rev5-c{1..5}.json`) e con il corpus V3R.
