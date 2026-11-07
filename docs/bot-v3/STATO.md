# Bot v3 — stato (aggiornato 07/11/2026 19:45 — v250 ONLINE; Panuzza's, PortoFranco e locale di prova su v3; numero di Manuel …0927 su Panuzza's per la demo)

## PROSSIMA SESSIONE — da fare (chiusura 07/11 sera, v250 online)
1. **Numero di Manuel**: alle 18:25 del 07/11 è stato spostato dal locale di prova a **Panuzza's** (demo al titolare, altra chat). I test dal telefono sul locale di prova
   richiedono il ritorno: `node ~/.config/tako-webapp/bot-rl-20261029/owner-phone-move-panuzza.mjs back-to-qa +39…0927` (solo col via di Manuel, a demo finita).
2. Leggere le chat con il bot (Ale/PortoFranco, Manuel, Panuzza's, Luisa/Victoria) e i vocali (`tw-transcribe.mjs`, Whisper via Groq) dopo v250; correggere ciò che esce.
3. Giro con Haiku vero (`REV7_LIVE=1`, 155 messaggi): dopo v246–v249 era 90/96 ok (6 scarti: V09 condizionale, V36 ora corretto in v250, P27 prezzi relativi,
   P36 omonimi a voce, P54 Menu fisso su alla carta, P63). Rimisurare dopo v250.
4. Casi lasciati APERTI del revisore B (`tests/bot-v2/corpus/_rev10-b-aperti.json.txt`): refusi «carbonaro»/«cotolleta» (regole del 28/10 e 04/11), «che c'è nel menu di
   stasera?», svuota+elenco in UN messaggio sul v2 (il v2 fa una cosa per messaggio; il v3 lo gestisce). Scelte aperte di prima: «abbassa tutte le pinse di un euro»; quando
   Victoria e tutti al v3.
5. Medi residui: rev8 M11/M8/M9, rev7 M1/M8/M12/M13 (vedi sotto, 06/11).
6. Repo: commit locali non pushati (ramo `codex/manuel-bot-v3-1106`); Brain aggiornato (decisione e sessione del 07/11).

## 07/11 19:40 — v250 online (edge v248, sha `69665273…`): chat vere 07/11, rinomina vera, revisione 10 (A/B/C)
- **Dalle chat vere** (Ale 00:13 PortoFranco v3; Luisa 10:31 e 17:40 Victoria v2, vocali trascritti): «petto di pollo» letto come «Pesto…» (spellFix non copriva le parole di
  5 lettere → `isFoodWord`, lista cibo estesa: petto, coscia, catalogna, gratinato…); «Suota menù cena.» a voce chiedeva «svuotare o eliminare?» → alias `suot/svot/sfuot`
  (reader v2 e tidy v3); «Riesci a cambiare il nome del piatto?» rispondeva dei Menu → `RENAME_DISH` spiega «rinomina X in Y»; «menucena/menucini» attaccati; «pizza bufala a
  10,50» creava «Pizza bufala» accanto a «Bufala» (Haiku vero V36) → `sansGeneric` in `findExisting`/`existingIn` (solo nei sottomenu che portano quel nome).
- **Rinomina vera** (`kind:'rename'` → azione `rename` sullo stesso piatto: foto, descrizione, allergeni e posizione restano; prima era «togli X, metti Y» e i revisori l'hanno
  bocciata: perdeva i dati e sovrascriveva il prezzo di un piatto omonimo). `readRename`: «rinomina X in Y», «cambia il nome (del piatto) X in Y», «X adesso/ora/da oggi si
  chiama Y» (senza avverbio «si chiama» NON è un comando: «si chiama come la regina» scriveva); il separatore «in» vince, X = il nome in carta più lungo; Y con prezzo in coda =
  rinomina + prezzo; Y già in carta → `renameTaken`; omonimi/refusi → `ask_dish` come il «togli» (resolveOuts accetta `rename`); Menu/sottomenu nel testo → dashboard.
  v3: descritta nel piano («Rinomino *X* in *Y*»), `EFFECTFUL`, il nome nuovo vale nei passi dopo (`createdBefore`) senza contare come «piatto nuovo».
- **Revisione 10** (tre revisori Opus 5.5 in parallelo, file `tests/bot-v3/_rev10-a-*`, `_rev10-c-*`, `tests/bot-v2/_rev10-b*`, corpus `_rev10-b-*.json`): 11 bloccanti, 14 alti,
  ~15 medi. Corretti: posizione di un PIATTO non sposta il Menu (`readMenuOrder` controlla le parole che restano; «sposta drinks in cima» senza «menu»; ordinali fino a
  «decimo»; Menu nascosto detto); `move_menu` fotografa anche l'ordine dei sottomenu (`visibleSectionOrder`, come la dashboard); foto a conferma unica: struttura prima del Menu
  omonimo, «sì, per la cena»/«va bene, alla carta» NON riscrivono un Menu esistente, «sì» a «Rispondi nuovo» = nuovo (a bot libero), foto scaduta detta anche a «sì»/«giorno»;
  titolo-frase del foglio («La nostra chef siciliana oggi propone») chiede il Menu; «Non ho capito» nomina il piatto prima del Menu e promette le opzioni solo ai Menu fissi;
  «corretto a 3» = il Corretto (l'esatto altrove vince sul simile nel Menu di contesto); piano: «1 e 3»/«fai la 1 e la 3», eredità del Menu del passo prima solo se quel
  sottomenu c'è, «Questa parte non l’ho fatta.:» corretto, coda dello svuota intera con testa «non li ho ancora eliminati» (`PENDING_HEAD_DELETE`); Luisa: «pure di patate» = purè,
  «modifica contorni menu cena» → aspetto i Contorni (regola + `names_ctx`), «dodici euro e cinquanta», nome di cibo nudo con proposta aperta = «aggiungi anche», «si chiama X, è
  un piatto solo» come risposta al dubbio.
- Prove: bot-v3 + bot-v2 **2282/2282** (con i test dei revisori), tsc, lazy-boot PASS. Delta 339 righe (fusione a tre vie 0 conflitti). Ritorno `release-v249/`. Commit 58de76db.

## (chiuso) PROSSIMA SESSIONE — da fare (chiusura 06/11 sera, v249 online)
1. Leggere le chat con il bot di Ale (PortoFranco, …7856) e di Manuel (locale di prova, …0927): hanno in mano i 20 test + i 4 di v249. Vocali: trascriverli con
   `scratchpad/tw-transcribe.mjs "<whatsapp:+39…>" <data>` (Whisper via Groq, chiave in `~/.config/tako-webapp/groq-key-test.txt`, mai stamparla). Correggere ciò che esce.
2. Giro con Haiku vero sul corpus del revisore 7 (`REV7_LIVE=1`, 155 messaggi): misurare dopo v246–v249 (prima: 81 ok / 17 sbagliati / 3 persi).
3. Gradini v3: se le chat sono pulite, Victoria su v3 (`qa`-script analogo a `pf-engine-v3.mjs` per Victoria, ritorno `off`), poi tutti dopo 3–4 giorni.
4. Messaggio per Luisa (crea menu + foto): testo pronto nella sessione del 06/11 (chat), Manuel decide quando mandarlo. Da aggiornare: ora la foto chiede UNA conferma sola.
5. Medi residui dei revisori: rev8 M11 (piano sopra la coda sposta la domanda viva in fondo), rev8 M8/M9 (testi del «Riprendo», «1 di N» col bot non libero),
   rev7 M1 (omonimo esatto fra Menu diversi), M8 (doppia conferma piano+proposta), M12 (togliere 11 piatti), M13 (sottomenu svuotato pubblicato vuoto).
6. Scelte aperte per Manuel: «abbassa tutte le pinse di un euro» (prezzi relativi su un sottomenu); quando passare Victoria e tutti al v3.
7. Repo: commit locali non pushati (ramo `codex/manuel-bot-v3-1106`, ultimo 4f50da67); Brain: modifiche non committate (decisioni/log/wiki del 06/11).

## 06/11 18:35 — v249 online (edge v247, sha `69b1070f…`): dai test di Manuel dal telefono (17:30)
- Decisione Manuel ([[decisioni/2026-11-06-takomenu-foto-conferma-unica-posizione-menu-non-ho-capito]]): (1) foto col titolo di un Menu che non esiste → UNA conferma sola:
  con la foto arriva il riepilogo (struttura dal foglio; senza prezzi = come il Menu fisso del locale, «1»/«3» per cambiarla), «sì» crea coi piatti, «giorno»/«cena» scrive il
  foglio su quel Menu; con una proposta/conferma/piano aperti resta la domanda «nuovo» (niente sostituzioni silenziose). (2) «sposta il menu X in prima posizione / per
  ultimo / in cima / al terzo posto»: azione `move_menu` (lib `twilio-menu-structure.ts`, copia server di `orderDayMenus`): l'ordine pubblico di adesso diventa manuale
  (`design.manualOrder`) e il Menu va al posto detto; intento `menu_order` (lettore `readMenuOrder`, `cmdMenuOrder`, `R.menuMoved`), descritto nel piano v3. (3) «Non ho
  capito» cita il testo e dice cosa sa fare col Menu / piatto nominato (`R3.notUnderstoodAbout`, in entrambi i route, solo a bot libero).
- Prove: `revisione-0611.test.ts` (+5), aspettative aggiornate: photo-new-menu (v2/v3), photo-route, photo-partial (proposta aperta → resta «nuovo»), price-correction
  (la risposta cita «no, 14»), `_rev1` A3. 999/999, 1101/1101, replay. Delta 125 righe. Ritorno `release-v248/`. Commit f32dca1b.

## 06/11 18:00 — v248 online (edge v246, sha `3aaf2cb6…`): «nascondi X» di un piatto = toglierlo dal menu
- Decisione Manuel («è giusto togliere, lo toglie dal menu», [[decisioni/2026-11-06-takomenu-nascondi-piatto-toglie-dal-menu]]): le regole lo facevano già (OUT_V);
  il modello leggeva «finito». Ora: frase nel prompt del lettore (`bot-v2/haiku.ts`, vale anche per il piano v3) e rete in `parseHaikuIntent` (availability(false)
  su «nascond…» senza «finito/esaurito/terminato/non c'è più» → remove). «Nascondi il menu X» resta la visibilità del Menu. Prove `tests/bot-v3/nascondi-toglie.test.ts`.
- 994/994, 1101/1101, replay. Delta 6 righe. Ritorno `release-v247/`.

## 06/11 17:45 — v247 online (edge v245, sha `760ded33…`): dalla chat di Ale (16:57–16:59, su v245)
- Vocali di Ale trascritti (Whisper via Groq, script scratch `tw-transcribe.mjs`): «mi riesci a modificare il prezzo degli rosticini a 6,50 euro, poi nascondimi i
  guacamole nachos e modificami le on your rings e mettili a 8 euro» → piano con 2 passi + «Non sono sicuro di *ARROSTICINI* a 6,50 €» (modello a 0,6 su «rosticini»);
  poi **«Corretto» buttava il piano** («Lascio stare…»), e il «Sì» dopo → «niente da confermare». Il secondo vocale (16:59, «arosticini… 6 ore 50… freggitelli a 11») è
  andato bene in 3 passi e al «Si» ha scritto tutto.
- Correzioni: `YES` del lettore v2 con corretto/giusto così/vai pure/fai pure/confermo tutto…; `resolveDish`: parola di 6+ lettere dentro UNA sola parola di un piatto
  più lunga di 2+ («rosticini» → ARROSTICINI) = vicino; `haikuTurn`: a voce (o con più passi) un passo poco sicuro (≥0,4) su prezzo/finito/togli col nome risolto
  entra nel piano (si conferma col «sì»), mai una scrittura diretta. Prove in `revisione-0611.test.ts` (3 casi). 991/991, 1101/1101, replay. Ritorno `release-v246/`.
- Nota per Manuel: Ale dice «nascondimi X» e il bot segna «finito» (scelta ancora aperta: nascondere = finito o togliere?).

## 06/11 17:15 — v246 online (edge v244, sha `754a73ba…`): revisioni 6–9, 15 bloccanti e 37 alti chiusi
- Manuel: «revisiona tutto il motore v3 per capire se è ancora migliorabile». Quattro revisori Opus 5.5 (PortoFranco multi-turno, Haiku vero, ciclo di vita, codice):
  15 bloccanti, 37 alti, 41 medi, 19 bassi. Rapporto unico `docs/bot-v3/REVISIONE-2026-11-06-pomeriggio.md`; dettagli in `revisione-2026-11-06/review-6…9`.
- Lotto v3 + foto (thread principale) e lotto motore v2 (costruttore Opus 5.5, file disgiunti): tutti i bloccanti e gli alti (2 parziali), ~15 medi, prompt del piano
  esteso (prezzi nel nome, domande sicure, niente «sì» inventati). Regola nuova: «Non trovo il piatto» dalle regole → modello, poi la risposta delle regole se serve.
- Prove: bot-v3 988/988, bot-v2 1101/1101, replay reale, tsc, lazy-boot. Delta 5998 righe = delta del codice. Ritorno `release-v245/`. Commit e440eaf6.
- Restano: rev8 M11/M8/M9, rev7 M1/M8/M12/M13, forma; scelte aperte («nascondi X», prezzi relativi, gradini v3). Prossima misura: giro con Haiku vero.

## 06/11 15:40 — v245 online (edge v243, sha `4758e5f6…`): foto col titolo nuovo → Menu nuovo; risposte alla foto anche sul v3
- Idea di Manuel: foglio con un titolo che non è un Menu del locale («Menu di Natale») → «Lo creo nuovo con i N piatti del foglio? Rispondi *nuovo*. Se invece è per un
  Menu che c'è già, rispondi «giorno», «cena»…». Al «nuovo» (o al nome del titolo «natale», o «crea il menu X», anche con un nome diverso dal titolo): intento
  `create_menu` forzato con i sottomenu del foglio e la struttura dedotta (prezzi sotto ai piatti = alla carta; `menu_prices` «Completo 45 / Solo primo 20» = opzioni
  fisse; prezzo nel titolo «Menu di Natale 45 €» = unico; niente prezzi = la domanda a numeri di v244). Riepilogo con «Ci metto subito i N piatti letti dal foglio.»,
  al «sì» Menu nascosto + piatti nella STESSA scrittura (`photoIntoCreated`). Foglio senza titolo + «nuovo» → «Come si chiama il Menu nuovo?». Titoli generici
  («Menù di oggi», «Menu fisso», «della casa») e fogli parziali/aggiunte restano come prima. Didascalia «ecco il menu di natale» senza titolo = titolo.
- Il foglio col titolo nuovo resta in sospeso mentre il motore chiede com'è fatto il Menu / la conferma (`photoCarry`); lì «come il menu giorno» è una risposta
  al motore e NON riscrive il Menu Giorno col foglio. Ogni altro messaggio lo fa decadere come prima; «nuovo» dopo 10 minuti → «La foto di prima è scaduta».
- **Falla chiusa sul v3**: `bot-v3/route.ts` non gestiva le risposte al foglio in sospeso («giorno»/«cena», «ripristina il menu di prima»): sui locali v3
  (PortoFranco, prova) si perdevano. Ora usa le stesse funzioni del v2 (`applyPhotoSheet`, `restoreBeforeSheet`, `photoFollowUp`…); harness v3 con le foto.
- Codice: `bot-v2/route.ts` (photoNewTitle, photoFollowUp, sheetIntent, photoConfirmNote, photoCarry, photoIntoCreated), `replies.ts` (photoMenuNew, PHOTO_NEW_NAME,
  PHOTO_NEW_EXPIRED, photoNewConfirmLine, photoIntoNewMenu), `reader.ts` (createMenuName, «menù» → «Menu»), `types.ts` (PendingPhoto.title/titlePrice).
  Prove: `tests/bot-v2/photo-new-menu.test.ts` (11), `tests/bot-v3/photo-new-menu.test.ts` (2); bot-v2 1077/1077, bot-v3 961/961, replay reale, tsc, lazy-boot.
- Rilascio: delta 254 righe identico a base→nuovo; primo `--apply` caduto prima del deploy (riprovato: ok). Ritorno `release-v244/`. Commit b41894dc.

## 06/11 15:05 — v244 online (edge v242, sha `80d3a950…`): «crea il menu» a domande (motore v2, vale per tutti)
- Decisione Manuel (per i due Menu nuovi di Luisa a Victoria): «crea il menu di Natale» senza struttura → «Come lo facciamo? 1. Un prezzo unico 2. Come il Menu Giorno:
  Completo 12 € / Solo primo 9 € / Solo secondo 10 € 3. Alla carta» (numero o parole: «come il menu giorno», «alla carta», «45»); prezzo unico → «Quanto costa il … completo?»;
  poi i sottomenu (copiati se «come il menu X»); poi la conferma. Tutto ciò che è già nella frase si salta. Tutto a regole. La domanda «tieni i prezzi copiati?» è stata
  provata e tolta (una domanda in più; il prezzo diverso si dice nella frase o si cambia dopo).
- Codice: `bot-v2/{types,reader,engine,replies}.ts` (stato `ask_create` con `stage` kind/price/sections). Corpus `tests/bot-v2/corpus/crea-menu.json` CM-6…CM-10; due prove
  unitarie allineate. Prove: bot-v2 1066/1066, replay reale 28/28, bot-v3 959/959 (benche `_rev4/_rev5` saltano senza `REV4_CASES`/`REV5_CASES`), tsc, lazy-boot.
- Rilascio: fusione a tre vie online v243 / base (albero committato) / nuovo: delta 74 righe tutte bot-v2, 0 righe bot-v3. `release-backend-v244.mjs --apply`, verify-post
  matches:true, probe eu-central-1. Ritorno `release-v243/`. Commit a154fc5a.
- Limite: la riga «compreso …» del PDF per un Menu nuovo va impostata dalla dashboard (non esiste un'azione del bot).

## 06/11 14:52 — v243 online (edge v241, sha `73e8efc2…`): revisione 5 (nomi e promesse del piano)
- Secondo giro di revisori Opus 5.5; il primo (nomi) ha trovato 7 bloccanti, 10 alti, 8 medi su 878 nomi e 110 conversazioni (rapporto `docs/bot-v3/revisione-2026-11-06/review-5-nomi.md`,
  prove `tests/bot-v3/_rev5-*`): la mia `resolveDish` di v242 accettava sottostringhe e prefissi di una lettera («smash burger» → U.S.A BURGER, «pomodoro» → una pizza), distanza 2 su
  nomi corti («fanta» → Fantasia), l'alias «stasera» sostituito dal Menu del passo prima, conflitti controllati prima della risoluzione, «togli X e Y» che perdeva Y se X era assente.
- Corretto: parole intere; prefissi e refusi solo fra parole di 5+ lettere (+2); distanza ≤1 sotto le 8 lettere e stessa iniziale; `sameName` del v2 per l'esatto; ingrediente dentro
  un nome = si chiede («in carta c'è solo *X*: se è quello…»); ambiguo = fuori dal piano con l'elenco dei candidati; omonimi esatti annunciati («ce n'è più di uno: ti chiedo quale al sì»);
  alias risolti nel piano e mai sovrascritti dal contesto; conflitti dopo la risoluzione; nomi assenti tolti uno a uno dal passo; «rimetti X» appena tolto = nota annulla già nel piano.
- Prove: 898/898, fuzz 0/600, 0/250, 0/300, banchi del revisore 5 senza falsi vicini. Delta 126 righe solo v3. Ritorno `release-v242/`.
- Restano dal revisore 5 (medi/edge): prezzo su piatto di Menu fisso promesso nel piano (A9), sostituzione verso piatto nuovo senza prezzo (A10), numeri in lettere («quattro formaggi»),
  «pizza/pinsa X», piatti nascosti preferiti ai visibili con nomi doppi (M8).


## 06/11 14:15 — v242 online (edge v240, sha `c13a09ea…`): dai test dal vivo di Manuel (10 vocali, locale di prova)
- Problemi trovati da Manuel (chat 13:42–13:51): nome storpiato dal vocale accettato nel piano e scoperto solo al «sì» («tagliata ru con le grane»); conflitto attribuito a
  Bruschetta Victoria per «bruschetta» (già tolta); «sì» a vuoto → «È già scritto… Patate lesse» di 4 minuti prima; vocale non capito senza dire cosa ha sentito;
  «nascondimi» letto «finito» dal modello (v2: togli) — scelta ancora aperta; «Svuoto i *primi*» minuscolo e doppie parentesi; nota informativa prima del titolo.
- Fatto: **risoluzione dei nomi sulla carta prima del piano** (`resolveDish`: esatto → unico (2+ parole) → vicino per distanza ≤2 o parole che combaciano →
  ambiguo → assente; nel piano «hai detto «…»», «ti chiedo quale al sì», oppure fuori dal piano con «non c'è in carta»); conflitto col nome esatto o la parola del
  titolare; «sì» a vuoto dopo una risposta senza domande né elenco appena scritto → «Non c'è niente da confermare» (dall'ultima risposta del bot, senza toccare
  il contesto «recenti» che serve a «rimettilo» e «quali piatti ho messo oggi?»); vocale non capito → «Ho sentito: «…»»; sottomenu come in carta, parentesi unica;
  `insertInfo` (nota dopo i blocchi, prima della prima domanda). Casi `V3R-127…130`, V3R-1/10 aggiornati.
- Prove: 893/893, fuzz 0/600, 0/250, vocali 0/300, revisore 1 33/33, tsc, lazy-boot. Delta 127 righe solo v3. Ritorno `release-v241/`.
- Il numero di Manuel (…0927) è sul locale di prova (`owner-phone-move-any.mjs move <San Galdino> <QA>`; era su San Galdino); locale di prova su v3 (`qa-engine-v3-solo.mjs on|off`).
  Il bot conserva solo le ultime trascrizioni (`tako_owner_brain_turns`): per rileggere i vocali vecchi servono gli audio Twilio.
- Da decidere: «nascondi» = togliere (v2) o segnare finito; «abbassa tutte le pinse di un euro».


## 06/11 13:20 — v241 online (edge v239, sha `594e5ed1…`): lotto 3, chiusi tutti i 67 difetti della batteria
- Gli 8 medi di sola forma (vedi report). Prove: 889/889, fuzz 0/600, 0/250, vocali 0/300, tsc, lazy-boot; casi del revisore 1: 33/33. Delta 76 righe solo v3. Ritorno `release-v240/`.
  Nota: il primo lancio dello script è stato interrotto dopo il deploy (ricevuta non scritta); verify-post conferma v239 col candidato. Il secondo lancio si è fermato da solo («BASE DRIFT: online v239»).
- Victoria (Luisa, v2) 3–6/11 letta: tutto scritto giusto (svuota, elenchi, PDF, annulla); attriti: due «un piatto o due?» (risposti «1»), una foto del foglio
  con titolo non riconosciuto («La nostra chef siciliana oggi propone» → «per quale Menu?» senza risposta, poi ha scritto a mano), un vocale «svuota menù cena» → «Non ho capito» (poi scritto a mano).
  Piè di pagina dei PDF di Victoria cambiato su richiesta di Manuel alle 13:25 (rev 364): «1/4 di vino oppure 1/2 di acqua + caffè».


## 06/11 13:00 — v240 online (edge v238, sha `9e267005…`): lotto 2 della batteria di revisione
- Chiusi tutti i 10 bloccanti e i 26 alti del report (`docs/bot-v3/REVISIONE-2026-11-06.md`, colonna «Esito»); dei 31 medi restano quelli di sola forma (elencati in coda al report).
- Prove: 889/889, fuzz 0/600, 0/250, vocali 0/300, tsc, lazy-boot; casi del revisore 1: 32/33. Delta 151 righe solo v3. Ritorno `release-v239/`.
- Da decidere con Manuel: «nascondi X» = togliere (v2 oggi) o segnare finito; cambi di prezzo relativi su un sottomenu («abbassa tutte le pinse di un euro»).


## 06/11 12:50 — v239 online (edge v237, sha `087d4668…`): lotto 1 della batteria di revisione
- Batteria: 4 revisori Opus 5.5 (561 conversazioni) → 10 bloccanti, 26 alti, 31 medi; report e piano in `docs/bot-v3/REVISIONE-2026-11-06.md`, rapporti completi in
  `docs/bot-v3/revisione-2026-11-06/`, prove dei revisori in `tests/bot-v3/_rev{1,2,3,4}-*.test.ts` (da tenere come banco; `_rev1-difetti` 24/33 verdi, i 9 rossi sono medi).
- Lotto 1 (tutti i bloccanti + 16 alti): vedi README di `release-v239/` e la colonna «Esito» del report. Delta 200 righe solo v3. Ritorno `release-v238/`.
- Lotto 2 (da fare, in ordine): A12 domanda ereditata chiusa da un pezzo non primo; A13 `sectionsOk` per gli svuota; A14 falso conflitto su omonimo rimasto; A7 togli X + metti X altrove nel piano;
  A20 risposta+richiesta a voce con domanda aperta; A21/A22 cronologia nel piano e nella coda; A16/A23 scadenze dette; A25 prezzo opzione + PDF; medi (grammatica «Segno finito: *X*», «Svuoto i *Primi*»,
  alias Menu, titoli, «in umido/alla griglia» a voce, «c'è X?» e «…», elenco per riga con prezzi, «basta così», «8 euro e 50», tetto 6 col ciao [fatto], «tutti» col piano, >12 passi, dedup passi, svuota nel piano con conferma annunciata).


## 06/11 12:52 — v238 online (edge v236, sha `aabf1945…`): confronto diretto v2 ↔ v3
- Banco testa a testa su 800 messaggi generati (stesso seme, stesso menu Victoria, sequenza scritta A, B, C come verità): scritti puliti 400, scritti con una
  domanda 200, vocali 200. Esito (v2 → v3): **persi in silenzio 17+9+2 → 0+2+0; scritti sbagliati 19+4+13 → 3+3+4; ok 6+6+3 → 387+166+180**. I 10 «sbagliati/persi»
  residui del v3 letti uno a uno: domande di conflitto §1.18, letture intere identiche al v2 («svuota i primi e poi svuota i contorni del menu giorno»),
  «elimina il menu cena + svuota i primi» (v3: svuota i primi e chiede dell'elimina; v2: legge «svuota» come risposta). Nel banco il modello è finto: il v2 su un
  messaggio misto in produzione fa UNA cosa e perde le altre (è il suo disegno), qui conta come «non capito e detto».
- Corretto da quel banco: «mandami il menu alla carta nei dolci metti il tiramisù a 5» (voce) scriveva senza piano (la guardia «alla carta» bloccava il taglio davanti
  a «nei dolci metti»); «in umido è finito» non è una locuzione; code di prezzo con nomi fino a 5 parole.
- Banco statistico (`BOT_V3_STATS=1`): corpus v2 680/680 per entrambi (v3 = v2 sui messaggi singoli, 105 vs 104 letture del modello); casi misti 140/140 v3 contro
  14/140 v2; coppie «A e B» 40/40 contro 0/40; ms per messaggio 7,7 (v3) vs 7,9 (v2) sul corpus, 24,9 vs 17,1 sui misti (più passi).
- Prove: 863 + 26 segmentatore, fuzz 0/600, 0/250, vocali 0/300, tsc, lazy-boot. Delta 14 righe. Ritorno `release-v237/`.


## 06/11 12:27 — v237 online (edge v235, sha `e6d85fa4…`): giro 5, dal modello vero sul menu di PortoFranco
- Banco vivo (8 frasi stile Ale sul menu vero di PortoFranco, 7 chiamate Haiku, media 1,6 s): letture buone; due migliorie fatte: (1) un passo incerto del modello
  non fa più cadere tutto il piano: i passi sicuri vanno nel piano numerato, la parte incerta si chiede a parte («Non sono sicuro di «…»: questa parte non la faccio,
  riscrivimela da sola»); (2) nel piano il Menu implicato da un passo vale per i passi dopo («mandami il pdf» → «PDF del *Menu Cena*», non «ti chiedo quale»).
- Visti e NON fatti (da decidere/da fare): «mi togli gli arrosticini e mi metti i nachos cheddar a 9» → il modello legge una sostituzione senza prezzo e il v2 chiede
  il prezzo del «piatto nuovo» anche se Nachos cheddar è già in carta (meglio: togli + prezzo); «abbassa tutte le pinse di un euro» → non esiste (cambio prezzo
  relativo su un sottomenu): risposta generica «Non ho capito», da rendere esplicita; «nascondi» = togli (v2) o finito? (scelta di Manuel).
- Prove: 886/886, fuzz 0/600, 0/250, 0/300, tsc, lazy-boot. Delta 43 righe solo v3. Ritorno `release-v236/`.


## 06/11 12:08 — v236 online (edge v234, sha `2fd53fdd…`): giro 4, banco fuzz dei vocali
- Nuovo banco `tests/bot-v3/fuzz-vocali.test.ts` (300 trascrizioni senza punteggiatura: atomi uniti da spazio/« e »/« poi », tutto minuscolo; proprietà: piano
  numerato senza scritture, dopo «sì» stesso menu della sequenza scritta): da 57 difetti a 0 (286 ok, 11 al modello, 3 conflitti).
- Segmentatore vocale: code «articolo + piatto + a N» e «articolo + piatto + è finito» senza separatore → pezzi separati (`splitTails`: coda più corta dall'ultimo
  articolo, solo se a sinistra resta una richiesta completa che non finisce con un verbo); «nei X [del menu Y] metti/togli» apre un pezzo; «dal menu cena» no
  (è la provenienza di un togli). Nel piano un elenco senza Menu il cui sottomenu esiste in un solo Menu si descrive con quel Menu («Nei *Dolci* del Menu *Alla carta*»).
- Prove: 861 + 23 segmentatore (V3R-124), fuzz vocali 0/300, fuzz 0/600, fuzz domande 0/250, tsc, lazy-boot. Delta 31 righe solo v3. Ritorno `release-v235/`.


## 06/11 11:48 — v235 online (edge v233, sha `a9673053…`): vocali senza punteggiatura
- Nelle trascrizioni un verbo di comando all'imperativo apre un pezzo anche senza virgola né «e» («togli la caprese metti la bruschetta a 7 mandami il menu» → 3 passi
  → piano da confermare), mai dopo «non/senza/da/di…» («non togliere») né quando chiude una locuzione («nei dolci metti», «nei dolci del menu giorno metti»); mai per
  il testo scritto (`segment(text,{voice})`, `SPLIT_VOICE`, `NOT_BEFORE_VOICE`). Il percorso modello riceve il flag vocale (copertura sui pezzi giusti).
- Prove: 871/871 (V3R-123, 6 prove del segmentatore vocale in `segment.test.ts`), fuzz 600 → 0, fuzz domande 250 → 0, tsc, lazy-boot. Delta 17 righe. Ritorno `release-v234/`.


## 06/11 11:33 — v234 online (edge v232, sha `11c62de5…`): giro 2 «mai regredire»
- Regola di Manuel (06/11): migliorare sempre, mai regredire; dove non può capire, domande sempre chiare per il ristoratore.
- **Domande col soggetto**: una domanda che segue altre azioni nello stesso messaggio, o che torna dalla coda, dice di cosa parla («Per «svuotare *Primi*»:
  nel *Menu Giorno* o nel *Menu Cena*?») — prima «Nel Menu Giorno o nel Menu Cena?» arrivava dopo «Segnato finito Merluzzo» senza contesto (`subjectOf`, `withSubject`).
- **Richieste senza verbo** aprono un pezzo e contano nella copertura: «niente più X», «via la X», «basta X», «stop X», «non c'è più X».
- **Vocali**: «a nulla» = annulla, «8 e 50» = 8,50, «annullare» (solo trascrizioni, `tidy(text,{voice})`).
- **Prezzo ambiguo dopo un elenco**: «…patate lesse⏎la tagliata a 22» (tre Tagliate) con separatore forte = «Quale Tagliata?» col soggetto, non «Tagliata (nuovo)»;
  con « e »/«,» resta la regola v2 (piatto nuovo col prezzo, V3R-88). La risposta-domanda senza stato del v2 («Quale X? … riscrivimi il nome intero») resta
  in coda alla risposta (`infoQuestion`) invece di far decadere il piano e perdere la richiesta.
- Nomi come in carta nel piano solo se univoci (`inCarta`); testi fissi più piani (UNDO_IN_PLAN, AFTER_DELETE_MENU, PART_SEPARATE).
- **Fuzz 2** (`tests/bot-v3/fuzz-domande.test.ts`): atomi che fanno domande × atomi puliti, 250 combinazioni, oracolo «mai regredire» = v2 sullo stesso
  messaggio unico (stesso menu e stessa domanda = lettura intera legittima): 242 ok, 4 al modello, 4 come il v2, 0 difetti. Fuzz 1: 600 → 0 difetti.
- Prove: 864/864 (V3R-117…122, V3R-46 aggiornato), tsc, lazy-boot, delta 92 righe solo v3. Ritorno: `release-v233/`.
- Riepiloghi dei fuzz su file con `BOT_V3_FUZZ_OUT=<file>` (vitest nasconde il console.log quando passano).


## 06/11 11:12 — v233 online (edge v231, sha `12094c82…`): dal primo vocale vero di Ale
- Ale (PortoFranco, 10:35, vocale): «Puoi cambiare il prezzo degli arrosticini a 7 euro, nascondermi guacamole nachos e cambiare il prezzo degli arrosticini a
  8 euro?» → v232: «Nel messaggio c’è una parte che non ho capito» (segmentatore senza infiniti/clitici → tutto a Haiku; Haiku leggeva bene ma dava fiducia
  0,7 al terzo passo, il conflitto 7 vs 8). Ora (verificato sul menu vero di PortoFranco, dalle regole, senza modello): «*Ho capito così, in ordine* 1. Tolgo
  *GUACAMOLE NACHOS* … Su *ARROSTICINI* mi dici due cose diverse (7 € e 8 €): questa parte non la faccio, riscrivimela con quella giusta.»
- Cambi (solo v3): segmentatore con infiniti e clitici («cambiare», «nascondermi», «mandarmi», …) e cortesia di richiesta («puoi…?», «mi potresti…», «riesci a…»,
  col «?» finale); `tidy` traduce gli infiniti in imperativo per il lettore v2; **conflitti §1.18 prima della piega e nel piano** (`planConflicts`: due prezzi,
  finito+tolto, prezzo+tolto sullo stesso piatto → quella parte si chiede, il resto si fa/propone; prima si buttava tutto); vocale misto = sempre piano anche
  con un passo solo rimasto; `planUnclear` nomina la parte non capita; nomi dei piatti come in carta nel piano (`inCarta`). Casi `V3R-114…116`, V3R-24/25/80/84 aggiornati.
- Prove: 858/858 + fuzz 600 (594 ok, 1 al modello, 3 conflitti, 0 difetti), tsc, lazy-boot. Delta 145 righe, zero `bot-v2/`. Ritorno: `release-v232/`.
- Il primo vocale di Ale (09:42, locale ancora su v2) ha avuto «Non ho capito» dal v2: trascrizione non salvata (il v2 non scrive la cronologia in quel caso).


## Handoff (06/11, piano «alla perfezione» fasi 0–2 fatte, 5 avviata)
- **Online**: v243 (edge v241, sha `73e8efc2…`; prima v242 14:15, v241 13:20, v240 13:00, v239 12:50, v238 12:52, v237 12:27, v236 12:08, v235 11:48, v234 11:33, v233 11:12, v232 11:00). Delta v232 sull'online v229: 124 righe,
  SOLO moduli v3 (zero righe `bot-v2/`): i 76 locali + locale di prova sul v2 hanno codice byte-identico. **PortoFranco su `botEngine='v3'`** dal 06/11
  mattina, unico numero collegato = Ale (…7856) → `~/.config/tako-webapp/bot-rl-20261029/pf-engine-v3.mjs on|off|status`. Ritorno edge: `release-v231/`.
- **Base pulita**: questo worktree (`Tako-bot-vocali`, ramo `codex/manuel-bot-v3-1106` da 3b0d30dd = sorgente v231). `Tako-bot-v3` (base v223) è storia.
  Cartella di rilascio `~/.config/tako-webapp/release-v232/` (README, candidato, script `release-backend-v232.mjs` / `verify-post-v232.mjs`, fusione in `merge/`).
- **Piano e scelte**: `docs/bot-v3/PIANO-PERFEZIONE-2026-11-06.md` (approvato da Manuel il 06/11; scelte §7 decise: Menu diversi ammessi, «annulla» disfa tutto il
  piano, tetto 6, «sì» al piano scrive senza seconda conferma). Brain: `decisioni/2026-11-06-takomenu-bot-v3-piano-perfezione-scelte-delegate.md`.
- **Prove**: `npx vitest run tests/bot-v3/` → 856 (corpus v2 675 attraverso il v3, 127 misti `V3R-1…113`, 40 proprietà, segmentatore, **fuzz 600 combinazioni**
  `tests/bot-v3/fuzz.test.ts`, `BOT_V3_FUZZ_N=…`); `tests/bot-v2/` 1061; replay chat vere verde; tsc pulito; lazy-boot PASS.
  Banco col modello vero (`BOT_V3_HAIKU_LIVE=1`, chiave in `~/.config/tako-webapp/anthropic.env`): 17/20, scarti solo semantici (swap ≡ togli+metti,
  svuota+elenco ≡ elenco-sostituzione, «ciao, come va?» other → ora saltato); lettura a piano 1,1–4,2 s (media ~2 s), ~5,8k token/chiamata (cache).
- **Fatto oggi (fase 0)**: schema corpus v3 accetta i Menu creati dalla chat (corpus «crea menu» v227); attese e testi fissi v3 sul layout v231 (titolo in grassetto);
  `repeatOpen` toglie i paragrafi fissi del v2 per identità (dal v231 «*Non ho capito*» e gli esempi sono paragrafi separati); via 2 prove scratch orfane.
- **Fatto oggi (fase 2, dal fuzz e dal banco vivo)**: (1) `other` di cortesia dal modello («ciao, come va?») non fa cadere il piano (`COURTESY`: ogni parola
  di cortesia; «quella cosa di ieri» resta non capito); (2) **copertura** (`uncovered`): ogni pezzo che comincia una richiesta deve essere coperto da un passo
  del modello per genere (verbo ↔ kind, `KIND_OF`) o per nome; un pezzo scoperto → «La parte «…» non l’ho capita: riscrivimela da sola» (nota sotto il piano o
  sotto il passo), un solo `other` con pezzi scoperti → «Non ho capito una parte» (mai «Prego!»); (3) `tidy()` all'ingresso del v3 per le regole (spazi
  doppi/tab → uno: «del  menu  giorno» diventava il piatto «Giorno»; «e finito» senza accento → «è»; cortesia in coda via) — il modello e la cronologia
  vedono il testo com'è; (4) segmentatore: «1,20» non taglia; «e anche/ed anche/e pure» tagliano davanti a «è finito»; «e» nuda taglia davanti a «è finito»
  se a sinistra c'è già un comando (`splitAvail`, ultima «e» utile); (5) l'intero «elenco» con Menu esplicito non vince su un pezzo senza Menu il cui
  sottomenu non è in quel Menu («nei dolci metti il tiramisù a 5, nei contorni del menu cena metti patate lesse» = due passi); (6) «carote finite, poi
  svuota i contorni» non è un conflitto §1.18: lo svuota vince (non nomina il piatto). Casi `V3R-104…113`.
- **Fuzz**: 600 combinazioni (coppie/terne di 23 atomi puliti × 10 connettivi × 7 mutazioni): 585 ok, 10 al modello (regole non bastano: in produzione legge
  Haiku), 4 domande di conflitto §1.18 (prezzo/finito poi togli lo stesso piatto: scelta del capitolato), 0 difetti. Seme fisso.

## Prossimi passi (in ordine)
1. **Fase 3 — chat vere**: ogni sera `tw-read.mjs <giorno> ce60ff85-57da-577d-aa39-aed9016d3ac8` (PortoFranco/Ale) e `26050ecd…` (prova): frasi miste vere →
   `multi.json`; metriche: % messaggi multi-richiesta, % domande, % «non ho capito», % «annulla» entro 1 minuto. Primo errore grave → `pf-engine-v3.mjs off`.
   Nota: alle 09:42 del 06/11 Ale ha mandato un media (locale ancora su v2): «Non ho capito» — i media non passano dal v3; verificare il percorso foto v228+.
2. **Fase 4 — tempi**, solo tubatura (regola oro): dedupe ×4 e settings ×2 in un giro, snapshot prima e storico/proposte in parallelo con Haiku; obiettivo
   2–3 s per turno scritto; p50/p95 prima/dopo sulla sequenza del 03/11 (locale di prova, numero di Manuel). Candidato a parte, un cambiamento per rilascio.
3. **Fase 5 — gradini**: PortoFranco (in corso) → locale di prova (`qa-engine-v3.mjs on`) → Victoria di mattina con rilettura serale per una settimana → tutti
   (`all-engine-v2.mjs` ha l'elenco; servirà un `all-engine-v3.mjs` con ritorno). Cancelli G1–G3 verdi prima di ogni gradino.
4. Lettura a piano: `HAIKU_PLAN_MAX_TOKENS` 2000 → ~600 e schema più compatto (nessun effetto sui test; da misurare dal vivo).

## Limiti noti (aggiornati)
- «togli la lasagna e pasta e fagioli è finita»: `splitAvail` prende l'ultima «e» → «togli la lasagna e pasta» + «fagioli è finita»: i pezzi non hanno effetto,
  il piano decade e decide Haiku (come prima). «pasta e fagioli è finita» da sola resta intera.
- La copertura (`uncovered`) è conservativa: verbo non in tabella = coperto; cerca perdite, non le inventa.
- Vale ancora: piatto creato e toccato nello stesso messaggio (si ferma e lo dice); con un piano di Haiku aperto, un altro piano lo sostituisce.

# (storico) stato al 03/11/2026 20:10 — v3 acceso sul locale di prova per il numero di Manuel

## Handoff (fine sessione 03/11 sera)
- **Online**: v225 (20:00, verify-post matches:true; v224 alle 19:53). v3 dentro, acceso SOLO su «Tako · Verifica web» (`botEngine='v3'`); 76 locali + Victoria
  sul v2. Numero di Manuel (…0927) collegato al locale di prova, tolto da Victoria (ritorno: `owner-phone-move.mjs back-to-victoria +39…`).
- **Prove**: 840 verdi (`npx vitest run tests/bot-v3/`): corpus v2 675/675 attraverso il v3, 117 casi misti (`V3R-1…103`), 40 proprietà, 6 segmentatore.
  19 revisioni indipendenti, 85 difetti corretti (8 identici al v2). Ventesima lanciata alle 20:00: esito NON letto in questa sessione → o rilanciarne una o
  considerarla persa. Suite completa: nessun rosso nuovo (confronto nome per nome, 271 rossi di base).
- **Scelte di Manuel (03/11 sera)**: Luisa/Victoria RESTANO sul v2 (scrive una richiesta per messaggio: il v3 non le serve ancora); Manuel prova il v3 sul
  suo numero con la lista di test (A regole, B domande in coda, C vocali/piano, D sicurezza, E frasi libere col modello vero: i punti E sono gli unici
  non provati col modello vero, manca la chiave Anthropic in locale).
- **Piano concordato («okk»)**: (1) prove manuali di Manuel; (2) stop alle revisioni automatiche (rendimenti decrescenti: l'uso vero col modello trova
  il resto); (3) tra 3–4 giorni, se pulito, Victoria al v3 di mattina + rilettura serale delle chat di Luisa per una settimana; (4) portare nel v2
  (v226) tre difetti del v2 emersi dai giri: «svuotare o eliminare?» chiusa da qualsiasi frase con «elimin/svuot» (`bot-v2/engine.ts` ~688),
  «mandami il menu cena» presa come scelta «svuota» (`bot-v2/reader.ts` ~176), proposta che sparisce dietro un comando; (5) committare il ramo
  `codex/manuel-bot-v3` (worktree non committato; v2 non toccato; modifiche fuori da bot-v3: `owner-brain-switch.ts`, tre righe in `twilio-menu.ts`).
- **Strumenti** in `~/.config/tako-webapp/bot-rl-20261029/`: `release-backend-v224/225.mjs`, `verify-post-v224/225.mjs`, `qa-engine-v3.mjs on|off|status`,
  `owner-phone-move.mjs status|to-qa|back-to-victoria +39…`, `all-engine-v2.mjs` (tutti su v2, 02/11). Candidato = online + delta del bundle
  (fusione a tre vie normalizzata; base per il prossimo: sorgente v225 sha `27bf9d8b…`, build v3 corrispondente salvata nello scratch di sessione: va
  RICOSTRUITA da zero la prossima volta: `scripts/serverless/build-operational-candidate.mjs`, normalizzare i percorsi temporanei, `git merge-file`
  online/base/v3, `verify-candidate-lazy-boot.mjs`).
- Banchi: `tests/bot-v3/explore.test.ts` (`BOT_V3_EXPLORE=1`), `haiku-live.test.ts` (`BOT_V3_HAIKU_LIVE=1 ANTHROPIC_API_KEY=…`), `stats.test.ts` (`BOT_V3_STATS=1`).


## 03/11 19:53 — rilascio v224 e accensione sul locale di prova
- Manuel («sta runnando da 8h, ci siamo o no»): dopo 18 giri di revisione (84 difetti corretti, gli ultimi giri senza errori né scritture non viste,
  solo casi via via più rari) si procede. **v224 online** (`release-backend-v224.mjs --apply`, sha `4dfcc9ac…`, verify-post matches:true):
  codice v3 dentro, spento per tutti. **Locale «Tako · Verifica web» su `botEngine='v3'`** (`qa-engine-v3.mjs on`). **Numero di Manuel spostato da
  Victoria Bar al locale di prova** via API dashboard (`owner-phone-move.mjs to-qa`; ritorno: `back-to-victoria`). Victoria resta con 3 numeri sul v2.
- Ritorno completo in tre comandi: `owner-phone-move.mjs back-to-victoria +39…`, `qa-engine-v3.mjs off`, rollback edge col `pre-release-*` del rilascio.
- Diciannovesima revisione ancora in corso al momento dell'accensione: ciò che trova va in un v225.


## 02/11 — avvio, prima implementazione, due revisioni, banco esplorativo
- Decisione Manuel: tutti i locali sul v2 (77/77 dalle 13:32, `all-engine-v2.mjs`); v3 = v2 + più richieste in un messaggio (`SPEC.md`). Manuel (sera):
  «procedi ma non rilasciare ancora, devi testare molto prima e con un senso, senza riempire il modello di regole». Nessun rilascio, nessun locale su v3.
- Worktree `Tako-bot-v3`, ramo `codex/manuel-bot-v3` da `codex/manuel-bot-luisa-1028`. Nessun commit ancora (Manuel decide quando).
- Codice in `apps/server/src/bot-v3/` (il v2 non è toccato): `segment.ts`, `engine.ts` (riscritto dopo le revisioni), `haiku.ts`, `replies.ts`, `route.ts`,
  `harness.ts`, `types.ts`. Fuori: `lib/owner-brain-switch.ts` (`'v3'`), tre righe in `routes/twilio-menu.ts` (due agganci + `voice:true`).
- Revisioni indipendenti del 02/11 sera (due agenti, contesto fresco): 17 difetti → tutti corretti, ciascuno con un caso `V3R-*` in `corpus/multi.json`.
  I più gravi: turno in errore con piatto creato e toccato nello stesso messaggio; «ok/va bene, …» che confermava una proposta aperta; «pasta e fagioli è
  finita» tagliata male che segnava finito il piatto sbagliato; `maxItems` non ammesso dall'API; `recent` duplicato; domande in coda senza scadenza.
- Banco esplorativo (`tests/bot-v3/explore.test.ts`, `BOT_V3_EXPLORE=1`): 4 difetti miei trovati e corretti (pezzo «senza effetto» che vinceva sull'intero,
  cortesia del v2 che rispondeva «Prego» a un comando, composizione fuori ordine, «e nel menu cena togli…» non tagliato).
- Terza revisione (motore riscritto): 14 difetti → tutti corretti (`V3R-17…31`). I più gravi: la lettura «forte» dell'intero («elimina il menu giorno
  e mandami il menu cena») eliminava il Menu sbagliato; due elenchi su due Menu finivano in uno; conflitti con le eliminazioni ignorati; domande sul
  prezzo perse dietro un'altra domanda; piano che buttava la domanda sul prezzo aperta. La coda ora memorizza la richiesta e la rigioca (testo fresco).
- Quarta revisione (codice finale): 8 difetti → tutti corretti (`V3R-32…39`). Quasi tutti nati dal «rigioco» delle domande in coda (scriveva, raddoppiava,
  cambiava Menu): ora una domanda che torna non scrive mai; «annulla» non riattiva la coda; l'intero vince solo se copre i nomi dei pezzi.
- Quinta revisione (giudizio di rilasciabilità): 9 difetti → tutti corretti (`V3R-40…48`). Sei erano scritture non viste intorno al piano da confermare
  («no, …» non chiudeva il piano; «sì ma…» eseguiva tutto; «sì» letto da Haiku confermava la proposta sotto; piano scaduto che faceva riemergere una proposta).
  Giudizio del revisore PRIMA delle correzioni: non rilasciabile sul QA; correzioni piccole e locali, poi regressione mirata.
- Sesta revisione: 6 bloccanti + 1 (`V3R-49…56`), tutti intorno al piano aperto che «sopravviveva» ai messaggi. Cambio di principio: il piano è una
  domanda sì/no, qualunque altro messaggio lo lascia cadere (SPEC §6c). Settima revisione in corso col criterio di uscita.
- Settima revisione: 3 bloccanti (`V3R-57…59`): un «sì ma…» letto [yes] dal modello applicato alla proposta sotto il piano; «annulla tutto»/«torna
  indietro» col piano aperto; «no» al piano che perdeva la domanda sul prezzo sotto. Corretti. Ottava revisione in corso col criterio di uscita.
- Ottava revisione: 3 bloccanti (`V3R-60…64`): una domanda nata da un pezzo del messaggio chiusa dal pezzo dopo (difetto anche del v2: «elimina il menu
  cena e mandami il menu cena» svuotava la Cena); un numero col piano aperto che rispondeva alla domanda sul prezzo sotto; una domanda tornata dalla coda
  con opzioni vecchie. Corrette: dentro lo stesso messaggio un pezzo non risponde mai a una domanda nata prima; «Qui mi serve solo sì o no»; una domanda
  che non vale più cade dicendolo. Nona revisione in corso.
- Nona revisione: 2 bloccanti (`V3R-65…69`): la regola dell'ottava si applicava anche alla domanda ereditata dal turno prima (che il titolare ha visto);
  «svuotare o eliminare?» + frase libera («non eliminarlo») decideva per il titolare (difetto del v2, in produzione: nel v3 si richiede la risposta).
  Decima revisione in corso.
- Decima revisione: 1 bloccante del v3 + 2 del v2 (`V3R-70…73`): con «svuotare o eliminare?»/«Giorno o Cena?» aperte, «mandami il menu cena (e togli
  la caprese)» veniva letto dal lettore v2 come scelta e svuotava il Menu (nel v2 in produzione lo stesso, a un messaggio); una frase libera letta
  «other» dal modello chiudeva «quale Menu?». Corretti lato v3 (pezzi con un verbo e 3+ parole = comandi, mai risposte; frase libera → si richiede).
  Undicesima revisione in corso.
- Undicesima revisione: 1 bloccante identico al v2 (`V3R-74…78`): uno «svuota» letto sull'intero vinceva quando un pezzo prima non aveva effetto («togli la
  lasagna, svuota il menu cena e mandami il menu cena» svuotava e perdeva PDF e lasagna). Ora i pezzi dopo uno stop si leggono a secco e contano; a
  voce l'intero passa dal piano; la proposta sotto una domanda resta visibile; un pezzo che risponde di fatto alla domanda ereditata la chiude.
  Dodicesima revisione in corso.
- Dodicesima revisione: 2 bloccanti propri del v3 (`V3R-79…82`): una nota «annulla» in coda al messaggio nascondeva la domanda viva; le risposte fisse
  («troppe cose», piano poco chiaro, conflitto) lasciavano proposta/domanda vive ma invisibili. Ora le note stanno fuori dalla composizione e ogni
  risposta fissa ripete ciò che resta aperto sotto (`repeatOpen`). Tredicesima revisione in corso.
- Tredicesima revisione: 2 bloccanti propri del v3 (`V3R-83…86`): risposte fisse senza snapshot non ripetevano ciò che restava sotto; «Intendi *X*?»
  non ripetibile restava aperta. Ora `fixed()` ripete sempre ciò che è aperto o lo fa decadere come nel v2; la domanda ripresa dalla coda dice per cosa;
  «la X a N» apre un pezzo. Quattordicesima revisione in corso.
- Quattordicesima revisione: nessuna scrittura non vista, zero turni in errore; 1 bloccante (b) (`V3R-87…89`): una domanda in coda rigiocata che
  diventava una conferma veniva buttata con un messaggio falso. Ora il rigioco accetta qualunque domanda, e se la richiesta cade la risposta la nomina;
  «Riprendo:» solo per le domande riprese da un turno prima, rigiocate senza il contesto di adesso. Quindicesima revisione in corso.
- Quindicesima revisione: zero turni in errore, zero scritture non viste; 3 bloccanti tutti identici al v2 in produzione (`V3R-90…94`): «la X a N»
  dopo un elenco che faceva sparire il PDF; «elimina/svuota» intero che inghiottiva un pezzo-richiesta non letto; «cena» a «svuotare o eliminare?»
  che svuotava. Corretti lato v3. Il criterio di uscita, da questo giro: i difetti IDENTICI al v2 in produzione si segnalano ma non bloccano
  (il v3 non deve essere peggio del v2). Sedicesima revisione in corso.
- Sedicesima revisione: zero scritture non viste, zero errori; 3 perdite silenziose proprie del v3 (`V3R-95…98`): catena di domande sul prezzo
  («metti tiramisù e panna cotta, poi…» perdeva il tiramisù), comando del modello buttato sotto «svuota o elimina?», proposta nata nel messaggio e
  scritta sopra. Corrette (coda anche per prezzo/sottomenu e proposte; comando eseguito sotto la domanda; ripiego sulle regole se il modello fallisce).
  Diciassettesima revisione in corso.
- Diciassettesima revisione: 1 bloccante proprio del v3 (`V3R-95/99`): un elenco in coda rigiocato dopo la catena v2 dei prezzi creava un doppione.
  Corretto (la catena v2 non va in coda se il suo elenco c'è già; un elenco rigiocato salta i piatti già in carta). Diciottesima revisione in corso.
- Diciottesima revisione: 2 bloccanti propri del v3 (`V3R-100…101`): un Menu eliminato dentro un messaggio con altri pezzi (errore 500 o prezzo sul
  Menu sbagliato: ora la piega si ferma e lo dice); un elenco ripreso dalla coda che perdeva i piatti omonimi di un altro Menu (ora salta solo quelli
  dello stesso sottomenu o creati nel turno). Diciannovesima revisione in corso.
- Prove: corpus v2 675/675 attraverso il v3; `multi.json` 115/115; proprietà 40/40; segmentatore 6/6; `tsc` pulito; suite completa senza rossi nuovi.
- **Rilascio preparato, non eseguito** (Manuel 03/11: «abilitami solo a me il v3 nel mio numero e collegamelo a un menu di prova togliendolo da Victoria»):
  candidato v224 = sorgente online v223 + delta del v3 (fusione a tre vie normalizzata, 1 conflitto risolto con la riga online, identificatori verificati,
  avvio locale Deno PASS); `release-backend-v224.mjs --apply`, `verify-post-v224.mjs`, `qa-engine-v3.mjs on|off|status` (solo QA), `owner-phone-move.mjs
  to-qa|back-to-victoria +39…` (via API dashboard, con guardie). Si esegue solo dopo un giro di revisione pulito e con il numero confermato da Manuel.
- Confronto v2 ↔ v3 sugli stessi casi (`stats.test.ts`): il v3 fa 675/675 sul corpus v2 come il v2, 62/62 sui casi misti dove il v2 fa 10/62, 40/40 sulle
  coppie «A e B» = «A» poi «B» dove il v2 fa 0/40; stesse chiamate al modello sul corpus v2 (106 contro 105), meno sui casi misti (12 contro 29, perché i
  pezzi li leggono le regole); tempo per messaggio uguale sul corpus v2 (4,6 contro 4,9 ms in locale), più alto sui misti (30 contro 20 ms: più passi).
- Principio tenuto: niente regole in più al modello. Il prompt del piano ha 7 righe sue; tutto il resto è lettura deterministica con una sola rete di
  sicurezza (pezzo senza effetto o non leggibile → intero solo se copre la frase, altrimenti Haiku).

## Prossimi passi (in ordine)
1. Diciannovesima revisione (i giri trovano 17 → 14 → 8 → 9 → 7 → 3 → 3 → 2 → 3 → 1 → 2 → 2 → 1 → 3 → 3 → 1 → 2 difetti): il locale di prova si accende solo con un giro senza scritture non viste, richieste perse o turni in errore.
   Difetti del v2 emersi dai giri (da correggere nel v2 a parte, oggi in produzione): «svuotare o eliminare?» chiusa da qualunque testo con «elimin»/«svuot» (`bot-v2/engine.ts` ~688); «mandami il menu cena» con «svuotare o eliminare?» aperta letto come scelta «svuota» (`bot-v2/reader.ts` ~176: la clausola «mandami/pdf…» vale anche con `ask_menu`); una scheda `other` che nomina un Menu presa come risposta a «quale Menu?» (`chosenMenu`, ~606).
2. **Banco col modello vero** sul lettore a piano: serve `ANTHROPIC_API_KEY` in locale (oggi assente) oppure il rilascio sul QA. Da misurare: come Haiku
   separa le richieste (mai un passo per piatto, elenchi interi), latenza con lo schema `{steps}`, casi `other`.
3. Frasi miste vere dalle chat (`tw-read.mjs`): oggi i titolari scrivono quasi sempre una richiesta per messaggio; aggiungere a `multi.json` quelle vere appena compaiono.
4. Accensione: QA (`settings.botEngine='v3'`) → un locale pilota scelto da Manuel. Ritorno: chiave a `'v2'`.

## Da decidere con Manuel
- §7: Menu diversi nello stesso messaggio (oggi ammessi), «annulla» dopo un piano (oggi disfa tutto il piano), tetto 6 passi.
- `asRules` al «sì» del piano toglie `guessed` agli elenchi letti da Haiku: si scrive senza una seconda conferma perché i nomi sono già nel piano numerato.

## Limiti noti
- Un passo che crea un piatto e un passo dopo che lo tocca: il piano si ferma lì e lo dice (il v2 non ha ancora l'id).
- Con una proposta sotto, l'ordine «prima domanda prima» non vale: resta viva l'ultima (porta la proposta ripetuta), le altre aspettano.
- La domanda ereditata dal turno prima torna in coda solo se la cronologia ha l'ultima risposta del bot (il suo testo viene da lì).
- La «e» nuda non taglia davanti a «è finito/sono finite» («togli X e Y è finito» va a Haiku).
- Con un piano di Haiku aperto, un altro piano di Haiku lo sostituisce.
