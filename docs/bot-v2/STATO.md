# Bot v2 — stato (aggiornato 02/11/2026)

## 02/11 — prezzi delle opzioni senza la cifra (SPEC §7.38), candidato v223
- Richiesta di Manuel (Victoria): il titolare deve poter dire «voglio cambiare i prezzi del menu pranzo» e il bot chiede l'opzione (Completo / Solo primo /
  Solo secondo, anche «tutti») e poi la cifra. Con la cifra nel comando («metti menù giorno 16.90») il v222 già chiedeva l'opzione e confermava: Luisa l'ha
  fatto l'01/11 alle 11:45 e non ha risposto a «Quale opzione?». Senza cifra il v222 rispondeva con la guida «Ok, il Menu Giorno: scrivimi i piatti…».
- Fatto: lettore (`readFormulaAsk`, stato `ask_formula_price`, Haiku `price:null`), motore (`cmdFormula` chiede la cifra, «tutti» = tutte le opzioni,
  risposta alla cifra scrive subito con «annulla»), risposte nuove. Prove: reader/engine §7.38, corpus FP-1/2/3 (674 casi), banco harness 15 conversazioni.
- Candidato v223 = online v222 + solo il delta (merge a tre vie normalizzato, delta identico 64 righe, avvio locale PASS):
  sha256 `b90992ce957b5fc66d45fb8cc5236c9dced9c11ed1ba3f514a79023aca346576`, scripts `release-backend-v223.mjs` / `verify-post-v223.mjs` in
  `~/.config/tako-webapp/bot-rl-20261029/` (copia del candidato v222 in `candidate-v222-backup.ts`). **Online: v223 dal 02/11 (Manuel: «procedi»)**, ACTIVE, sorgente riscaricato = candidato. Rollback: `pre-release-*` più recente (sorgente v222) o `candidate-v222-backup.ts`.
- Il cambio prezzi vero di Victoria (pranzo come cena) non è stato fatto: lo fa Luisa in chat (anche col v222: «metti menù giorno 16.90» → «completo» → «sì»)
  oppure Manuel lo autorizza esplicitamente.

## Dove siamo (30/10 notte → 31/10)

Capitolato: `SPEC.md` (§1–6 disegno, §7 decisioni dell'orchestratore sui punti incerti). Decisione nel Brain:
`decisioni/2026-10-30-takomenu-bot-motore-v2-da-rifare.md`.

- Codice in `apps/server/src/bot-v2/` (~2.000 righe). Acceso solo con `settings.botEngine='v2'` (agganci: messaggi scritti, vocali e coda in
  `routes/twilio-menu.ts`). v1 intatto altrimenti.
- Corpus di accettazione `tests/bot-v2/corpus/*.json`: **671 casi** (prove v1 + 164 frasi vere + decisioni §7 + casi dal vivo + conversazioni «alla titolare», «da rincoglionito» e delle migliorie) → **671/671**.
  Prove dei moduli: reader 149, engine 24, route 16. Suite completa 5.217 test: nessun rosso nuovo rispetto alla base v1 (279).
- Due revisioni indipendenti: 12 + 12 difetti (4 gravi) trovati e corretti. Dal vivo sul QA (modello vero, v212): le 81 frasi vere di Luisa
  81/81 senza errori, mattina di Luisa (r3) 11/11; trovati e corretti il rifiuto dei nomi non noti alla lista di parole («cardi e cime») e le letture
  Haiku da 12 s (ora budget 8 s, scheda corta, senza ragionamento esteso: v213).
- Migliorie 31/10 approvate da Manuel (§7.35–37): refusi nei nomi nuovi → domanda con «così com'è» (solo parole comuni di cucina, mai il vocabolario del
  locale); «Non ho capito» per argomento (sconti/foto/orari/traduzioni/prenotazioni → dashboard); «sì» dopo una scrittura → «È già scritto…». Lessico del QA
  ripulito dalle coppie imparate nei banchi (resta solo «funghi misti e peperoni» del 23/10).
- Online: v222 (§7.29–37: conferma per «cancella tutto» senza Menu, elenchi senza portate per portata, spostamenti «no erano i primi», domande di lettura, prezzo delle opzioni). **Victoria Bar su v2 dal 31/10 00:45** (`settings.botEngine='v2'`, autorizzato da Manuel); QA e altri locali su v1. Ritorno al v1:
  `node ~/.config/tako-webapp/bot-rl-20261029/victoria-engine.mjs off` (toglie la chiave: com'era prima). Letture Haiku dal vivo 1,2–1,8 s, risposta 2–3 s, consumi registrati. Giro «alla titolare» (7 conversazioni nuove nel suo stile): 37/37 dal vivo.
- Causa delle letture Haiku da 9–12 s trovata e corretta (v214): nell'edge il pool DB ha UNA connessione; il turno v2 gira nella transazione del
  webhook e aspettava la scrittura del contatore dei consumi (`recordUsage`, connessione globale) → blocco fino al budget → «Non ho capito».
  Ora consumi ed errori si scrivono in background dopo il commit (`waitUntil`), mai attesi nel turno; saluti/«Tutti»/«Me»/«in che senso» li
  leggono le regole senza Haiku; timer di Haiku sempre puliti.
- Strumenti: `~/.config/tako-webapp/bot-rl-20261029/qa-engine.mjs v2-on|v2-off|status` (connessione diretta; `qa-deploy-sql.mjs` ha il token
  scaduto); `TAKO_V2=1 node rl-live.mjs …` manda «no» prima di «grazie» fra gli scenari (la proposta v2 sopravvive ai comandi); gli scenari
  r9/r10/r11 hanno attese col lessico v1 e regole già imparate sul QA: i «✗» vanno letti, non contati.

## Prossimi passi (in ordine)
1. Mattina del 31/10: leggere la chat vera di Luisa (`tw-read.mjs 2026-10-31`), confrontare con il corpus, aggiungere i casi; al primo errore grave → `victoria-engine.mjs off`.
2. Ogni sera: aggiungere le chat vere del giorno al corpus (`replay-real` → casi) e rigiocarle prima di ogni rilascio.
3. Pulire il lessico del QA dalle coppie imparate durante i banchi (cardi e cime, cicoria e broccoletti, verza e cavolo nero = separati; rape e cavoli = 1).

## Da decidere con Manuel
- §7.6: «annulla» con una proposta aperta disfa l'ULTIMA SCRITTURA e tiene la proposta. Alternativa: «annulla» scarta la proposta.

## Limiti noti
- `restore` di un piatto eliminato da tempo alla carta richiede il prezzo (serve `Snapshot.removed` per ricordarlo).
- Due domande nello stesso messaggio (prezzo + sottomenu): si chiede prima il sottomenu, la domanda sul prezzo si perde.
- «tutti» su una sostituzione con omonimi in più Menu: «Una cosa alla volta».
- Haiku gira dentro la transazione del webhook (lock per telefono fino a ~6 s; budget totale 8 s).

## Difetti dal test dal vivo 03/11 sera (numero di Manuel, locale di prova, v2) — per il prossimo rilascio
- Vocale con elenco lungo («…linguine aglio olio peperoncino acciughe e pomodori») trascritto senza virgole → spezzato per parole; il vocale successivo è
  stato letto come conferma e la divisione sbagliata è stata scritta. Proposta: per i vocali proporre sempre e accettare come conferma solo «sì» per testo
  o trascrizione che inizia con sì/ok/va bene.
- «annulla» a voce → «A nulla» (3 volte): alias fonetico nel lettore («a nulla» → annulla).
- «metti menù giorno a 16,90» a voce → «Mettimelo in un giorno a 16 e 90»: «in un giorno» → Menu Giorno; «16 e 90» → 16,90.
- Da decidere: «nei secondi metti fagiolini e patate» scritto come un piatto senza domanda (dubbio solo nei Contorni, §… del SPEC).

## Candidato v226 (03/11 notte, ramo `codex/manuel-bot-vocali`, worktree `Tako-bot-vocali`) — PREPARATO, NON RILASCIATO
Correzioni dei vocali dal test dal vivo del 03/11 (commit 661cb070): `voiceFix` nel lettore (a nulla → annulla, mettimelo → metti il,
«in un giorno»+prezzo → menu giorno, «16 e 90» → 16,90; UNDO accetta «ti ho detto» e la ripetizione), `Snapshot.voice` (da `V2Deps.voice`,
già passato dal webhook) e in `answerPropose` un «sì» con source ≠ rules su un vocale non scrive: chiede «scrivi sì»; `whisperTail` in
coda al prompt Whisper (elenco con virgole, annulla, menù giorno a 16,90). Prove: tests/bot-v2 923/923, replay chat vere verde, tsc pulito,
suite route con gli stessi 2 rossi del v225. Bundle = online v225 + delta a tre vie (23 righe), patch migrazione intatta, sha 86a6b4e2757bcdcc….
Rilascio: `~/.config/tako-webapp/release-v226/release-backend-v226.mjs --apply` (controlla online = v225), poi `verify-post-v226.mjs`;
rollback = ridistribuire `~/.config/tako-webapp/oro-20261103/edge-v225/`. Da fare di giorno, con monitor Twilio, dopo il via di Manuel.

## Candidato v227 (04/11 notte, stesso ramo `codex/manuel-bot-vocali`) — vocali + CREAZIONE DI MENU DALLA CHAT — PREPARATO, NON RILASCIATO
Richiesta Manuel/Luisa (03/11 notte): creare da zero menu delle feste, anche a prezzo fisso come il Menu Giorno. Scelta «più chiara per Luisa»:
- una frase sola: «crea il menu di Natale con antipasti, primi, secondi e dolci a 45 euro» → il bot propone (sottomenu, prezzo fisso *Completo* 45 €
  oppure «alla carta» se il prezzo non c'è), chiede «Va bene?», «sì» crea. Senza sottomenu chiede «Con quali sottomenu?».
- «come il menu giorno» copia sottomenu e opzioni di prezzo (Completo/Solo primo/Solo secondo con i loro prezzi); poi «metti il menu X a 60» cambia le opzioni come oggi.
- il nome è sempre «Menu …» (così valgono le frasi di sempre: «nei primi del menu di Natale metti …», «mandami il menu di Natale da stampare»).
- il Menu nasce NASCOSTO ai clienti; «pubblica il menu di Natale» lo mostra, «nascondi il menu di Natale» lo toglie (campo `active`).
Codice: `reader.ts` (`readCreateMenu`, `readMenuVisible`, `sectionWords`, stato `ask_create`), `engine.ts` (`cmdCreateMenu`, `cmdMenuVisible`,
azioni strutturali create_menu/create_section/set_menu_pricing/set_formula/set_menu_active già applicate da `applyStructAction`), `replies.ts`,
`types.ts`; `twilio-menu-structure.ts` ammette type `event`/`seasonal`. Corpus `tests/bot-v2/corpus/crea-menu.json` (CM-1…CM-5); il validatore
del corpus ammette i Menu creati in conversazione. Prove: 928/928 + lettore, replay verde, tsc pulito, lazy-boot PASS. Bundle = online v225 + 186 righe.
Rilascio: `~/.config/tako-webapp/release-v227/` (README). Non coperto: descrizioni, foto, date di validità (dashboard); «crea menu» a voce passa dalle stesse regole.

## Candidato v228 (04/11 mattina, stesso ramo `codex/manuel-bot-vocali`) — FOTO DEL FOGLIO COL MENU (Opus 5.5) — PREPARATO, NON RILASCIATO
Richiesta Manuel (04/11): Luisa scrive il menu su un foglio, lo fotografa, il bot svuota il Menu e mette i piatti letti. Decisioni di Manuel: modello
**Opus 5.5** (banco su 4 foto vere scritte a mano: Opus 46/46 piatti e prezzi, Sonnet 5.5 e Haiku 5.5 45/46; ~0,02 €/foto, ~1,20 €/mese a locale
con due foto al giorno), scrittura **immediata** (niente conferma), dentro il percorso v2.
- Come si manda: nessuna didascalia obbligatoria. Didascalia = nome di un piatto → foto del piatto, flusso di sempre, nessuna lettura. Altrimenti Opus
  guarda la foto: foglio con titolo e righe → cambio menu; foto di cibo (`is_menu=false`) → flusso «foto del piatto» di sempre («per quale piatto è?»).
- Menu di destinazione: didascalia («cambio menu cena») → titolo sul foglio («Menu Giorno») → unico Menu di contenuto. Titolo sconosciuto/ambiguo →
  risposta che chiede di rimandare la foto con la didascalia (nessuno stato nuovo).
- Scrittura come il «menu intero» di v1 (`replaceMenuContent`): il Menu viene svuotato e riscritto; copia di sicurezza «ripristina il menu di prima»;
  pila «annulla» di v1/v2; Menu di contesto per i messaggi dopo («nei primi metti…»). Menu a prezzo fisso: i prezzi del foglio si ignorano (valgono le
  opzioni). Alla carta: piatto senza prezzo NON va online ed è elencato in coda («Scrivimi «frittata di zucchine a 9»»).
- Risposta: elenco per sottomenu (prezzi solo alla carta) + «Non ero sicuro di: …» (dubbi veri del modello) + «Senza prezzo, non messi: …» + «annulla».
  Le correzioni si fanno con le frasi di sempre («tagliere a 12,50», «togli le patate»). Errore/timeout del modello → «non sono riuscito a leggere il
  foglio», menu intatto, riga in tako_whatsapp_errors (photo_failed). Senza chiave Anthropic → flusso di sempre.
Codice: `lib/menu-photo-read.ts` (richiesta Opus con output strutturato, prompt, rilettura; puro, edge), `bot-v2/route.ts` (`v2PhotoTurn`, `captionIsDish`,
`setPhotoReader`), `bot-v2/replies.ts` (testi `photoMenu*`), `routes/twilio-menu.ts` (aggancio nel ramo `kind==='image'` per titolare v2/v3, prima del
flusso foto del piatto). Motore (`engine.ts`, `reader.ts`) NON toccato. Banco: `tests/eval/route-harness.ts` e `bot-v2/harness.ts` accettano turni
`{photo:{caption,bytes}}`; fixture `tests/fixtures/foto-foglio-320.jpg`.
Prove: `tests/bot-v2/photo-read.test.ts` (8) e `photo-route.test.ts` (7: fisso, carta con dubbi e senza prezzo, didascalia-piatto, foto di cibo, titolo
sconosciuto + didascalia «cambio menu cena», Opus giù, senza chiave); tests/bot-v2 946/946; replay chat vere verde; tsc pulito; suite route con i 2 rossi
di sempre + `twilio-menu-ai-flow` «photos auto publish…» che fallisce UGUALE nel worktree online (preesistente, foto su omonimi v1). Prova dal vivo del
lettore con la richiesta esatta sulle 4 foto: 4/4, 4–9 s, dubbi asciutti.
Rilascio: `~/.config/tako-webapp/release-v228/` (README; contiene anche v226 e v227). Dopo il rilascio: foto vera dal telefono di Manuel sul locale
di prova (Menu Giorno vuoto, Completo a 12 €) e lettura dei consumi veri (`tako_ai_usage`, modello claude-opus-5-5) per confermare il costo per foto.
Non coperto: foto con più fogli, menu con descrizioni/allergeni, riduzione dell'immagine (si manda come arriva da WhatsApp).
Correzione 04/11 11:00 (stesso candidato v228, commit f3361966) dalla chat di Manuel su Victoria: «cambia prezzo menu giorno» → «Quale opzione?» →
«completo» → «Non ho capito» (poi «mettilo a 12 euro» funzionava via Haiku con la cronologia). Causa: la risposta con il nome dell'opzione non era una
regola (le opzioni sono formule, non Menu), finiva a Haiku e, sotto 0,8, il motore la declassava a «altro» SENZA testo. Ora: `reader.ts` legge nome/
numero dell'opzione (stato `ask_menu` in modalità `formula`) e «mettilo a 12 euro»/«facciamo 12,50»/«a 11 euro» alla domanda sul prezzo; `route.ts`
conserva il testo del messaggio nella scheda debole di Haiku. `engine.ts` non toccato. Test `tests/bot-v2/formula-answer.test.ts` (solo regole, niente
Haiku): 949/949, replay verde, tsc pulito. Bundle v228 rifuso: sha 092a32d8d454795ccf707fabf7297b5ae4788ab3715fe0ce11343269a44b5694, lazy-boot PASS.
Nota: la cifra data in risposta a «A che prezzo metto…?» si scrive SUBITO con «annulla» (§7.38, v223): è voluto, non una seconda conferma.
Revisione indipendente 04/11 ~11:30 (sottoagente con contesto fresco, confronto frase per frase c680ace4 ↔ candidato su 769 messaggi veri + corpus):
3 BLOCCANTI e 5 da sistemare, tutti corretti nel commit a4ec77f2 («revisione v228»), motore (`engine.ts`) toccato solo per l'alias «menu pranzo»:
- «mostra(mi)/fai vedere il menu X» pubblicava un Menu nascosto senza conferma → torna PDF; pubblica solo «pubblica», «metti online», «attiva», «mostra … ai clienti».
- «imposta/prepara/apri il menu giorno a 15» diventava «crea»/«c'è già» → torna cambio prezzo; «fai/vorrei/mi serve un menu…» creano solo con «nuovo»;
  «nuovo menu cena» con Menu esistente torna alle regole di sempre (Haiku), «mi serve un menu per stasera» torna PDF.
- flag `voice` NON passato dal webhook committato (era solo nel WIP v3): collegato; ora il «sì» da vocale letto da Haiku chiede davvero «scrivi sì».
- `ask_create` prendeva «annulla», «sì», «mandami il menu cena» come sottomenu → ora solo portate plausibili; «come il menu giorno» copia la struttura.
- voiceFix «12 e 14» → 12,14 anche nello scritto → solo nei vocali (`snap.voice`).
- foto: errori Opus / foto > 5 MB / menu non pubblicato bloccavano anche le foto dei piatti → flusso di sempre se la didascalia non parla di menu;
  scadenza del job rispettata prima di scrivere (`isExpired`/`beginWrite`), timeout Opus 30 s.
- scheda Haiku debole col testo solo durante una domanda aperta (con proposta/riposo come prima); coda Whisper senza «Annulla.»/«Svuota…»;
  «crea il menu pranzo» col Menu Giorno = «c'è già»; «Menu per la Cena di Natale» (articoli minuscoli).
Prove: tests/bot-v2 956/956 (nuovo `revisione-0411.test.ts`), replay verde, tsc pulito, suite route coi 3 rossi preesistenti, lazy-boot PASS.
**Candidato v228 definitivo: sha 8b4e9633e8ed4504c74e2d0d01b6ddc10914907227711391e0dd4df13cc027e3** (`~/.config/tako-webapp/release-v228/`).
Non coperto dalla revisione: prove dal vivo (serve il rilascio), i 3 rossi preesistenti della suite route, Whisper sui vocali muti (coda neutralizzata per prudenza).

## ONLINE 04/11 12:20 → v228 (edge v226) e 12:42 → v229 (edge v227, sha 97358a05…)
Rilascio col via di Manuel («procedi», «vai»), token Supabase nuovo in `~/.config/tako-webapp/supabase-token.env` (CLI 3.0 richiede `--yes`).
Verifica post: versione/ACTIVE/hash = candidato. Prove dal vivo sul locale di prova: «completo» → chiede il prezzo; «mostrami» = PDF; crea/pubblica/nascondi
Menu di Natale; «imposta il menu giorno a 15» = prezzo; 3 foto vere di Manuel lette giuste (~0,03 €/foto misurato: 13.500 token in ingresso per 3 foto).
v229 (commit 8f6a49f9) dalla prova dal telefono: sottomenu vuoti dopo la foto spariscono (tranne quelli delle opzioni di prezzo); «crea menu festa
mettilo come menu del giorno» → Menu Festa; «no, si chiama menu della festa» alla proposta → nuova proposta. Cartelle `release-v228/`, `release-v229/`.
Ritorno: ridistribuire `release-v228/release/...` (v228) o `oro-20261103/edge-v225/`. Numero di Manuel: sul locale di prova per i test (poi `back-to-victoria`).

## v230 — batteria adversariale (211 conversazioni, sottoagente Opus 5.5) + 3 revisioni indipendenti → ONLINE 04/11 ~17:55 (edge v228, sha d623cb7b…)
Richiesta Manuel: «trova altri problemi del genere» + foto parziale («foglio con solo Contorni → rimandala con «menu giorno» → cancellava Primi e Secondi»).
Commit 797af18d…5e411203 (dopo 8f6a49f9 online = edge v227):
- FOTO PARZIALE (797af18d): foglio col titolo = Menu intero (come prima); senza titolo, o con «solo…»/un sottomenu in didascalia = riscrive solo i
  sottomenu del foglio e lo dice; «aggiungi questi…» aggiunge; senza titolo né Menu in didascalia → «Per quale Menu è? Rispondi «giorno», «cena» o
  «alla carta»» e basta la risposta (lettura in sospeso 10 min in `Saved.photo`); «Primi piatti» → «Primi» senza doppioni; «PASTA AL SUGO» → «Pasta al
  sugo»; una foto con proposta aperta lo dice. Scelta prudente del correttore: foglio senza titolo + didascalia «menu giorno» = PARZIALE (da confermare).
- vocali: «a sedici e novanta» = 16,90 (solo voce); «aggiungi anche X» con proposta aperta si aggiunge; «elimina il menu X» inesistente → «Non trovo
  questo Menu: …» (prima chiedeva fra gli altri e poteva eliminarne uno!); «crea … come il menu X» copia opzioni con sottomenu+nota e il prezzo detto
  va sul Completo; «tutti e due» con 3 opzioni ripete la domanda; piatti trovati anche per parola interna («la puttanesca») solo se il prefisso non
  trova nulla; alla domanda «quale X tolgo?» il nome del Menu sceglie; «no, 14»/«anzi 14» entro 10 min corregge il prezzo appena scritto; «solo primi»,
  «primi secondi dolci», «no, anche i dolci» alla creazione; «annulla» con domanda/proposta aperta e niente da annullare la chiude; «ripristina il
  menu di prima» funziona nel v2; via «tolgo tutti i 0 piatti».
- Corpus: 2 attese corrette (RK-8 «c è la carbonara?» → alla carta sono due; CV-2310-1840 «la carbonara non è più disponibile» → chiede quale).
Prove del correttore e rifatte da me: tests/bot-v2 1006/1006, replay verde, tsc pulito, suite route coi 3 rossi preesistenti. Difetto nuovo NON corretto
(segnalato): con la domanda «Quale *Insalata mista* tolgo?» aperta, riscrivere «togli l'insalata mista» la toglie dal Menu Giorno senza chiedere
(Menu di contesto = prima opzione, `ctxOf`). Non fatti: alias in creazione («menu pranzo di lavoro» → «c'è già»), §7.22 domanda prezzo che non decade.
Revisioni indipendenti 1–2 (A/B su 1.235+106 conversazioni): 8 difetti del correttore corretti (sectionKey «di pesce/di carne», ricerca interna senza
domanda, «no, 14» tardivo, «proposta annullata» falsa, «anche» dentro elenco, vocale «da due», cmdPrice keep, lastPrice tolto al turno foto).
Revisione 3 (04/11 pomeriggio, 245 conversazioni nuove): 4 difetti veri + ridondanze → correttore Opus, 9 commit 6fe55255…00e2e1c2:
- didascalia foto: «menu cena, vale anche per domani» / «ecco anche il menu cena» = foglio intero (prima «anche» ovunque = aggiunta);
  «aggiungi…», «metti anche…», «anche questi…», «in aggiunta», «da aggiungere» = aggiunta in qualunque punto;
- «anche la tagliata» / «pure…» con proposta aperta = aggiunta anche quando legge Haiku (`withProposalAdd` nel route);
- «elimina il menu nuovo / appena creato / che ho creato» torna al contesto (prima «Non trovo questo Menu»); «di natale» inesistente resta «Non trovo»;
- «ripristina il menu di prima» con proposta aperta lo dice («La proposta di prima è annullata»); se non scrive la proposta resta viva;
- a voce «no, quattordici» / «anzi quattordici e cinquanta» corregge il prezzo appena scritto;
- pulizia: `PendingPhoto.caption` tolto (righe vecchie lette con `pendingMode`), FILL «è/e per», `cmdInfo` findDish doppio.
Nuovo (decisioni di Manuel, [[decisioni/2026-11-04-takomenu-foto-prezzo-titolo-completo]]):
- foto con titolo non trovato («Menù di oggi») o ambiguo («Menu») resta in sospeso 10 min come quella senza titolo: basta «giorno»/«cena»
  (titolo → Menu intero; senza titolo → parziale). `PendingPhoto.mode`.
- prezzi del menu sul foglio: schema `menu_prices` [{label,price}] (accanto al titolo o in riquadro, mai i prezzi dei piatti); etichetta → opzione con
  `formulaHits` (stesso riconoscimento di «quale opzione?»), senza etichetta → Completo; 4–200 €; stessa scrittura e stesso «annulla» dei piatti;
  sconosciute/doppie/alla carta → riga in coda. `matchSheetPrices` in route.ts. Opus vero: foto 04 (prezzi dei piatti) → [] ; foglio sintetico
  «MENU GIORNO 16,90 / Solo primo 9 / Solo secondo 11» → [null 16,9][Solo primo 9][Solo secondo 11].
Scelte confermate, NON cambiate: «aggiungi anche la caprese» durante una proposta sui Secondi va nei Secondi senza chiedere; prezzo piatto senza
soglia («no, 1» scrive 1 €). Limite noto: `sameName` tollera una lettera (≥5): «Polpo» aggiunto a una proposta con «Pollo» viene scartato in silenzio.
Prove: tests/bot-v2 1063/1063, replay verde, tsc pulito (working tree), suite route coi 3 rossi preesistenti, lazy-boot PASS. Bundle = online v227 +
delta a tre vie (patch migrazione 160 righe identica). Rilascio `release-backend-v230.mjs --apply` → edge v228 ACTIVE, `verify-post` matches:true.
Dal vivo (locale di prova, numero QA): «cambia prezzo menu giorno»→«completo»→chiede il prezzo; «elimina il menu nuovo» → «svuotare o eliminare il
Menu Giorno?»; «ripristina il menu di prima» ok. Da vedere con Manuel: «annulla» alla domanda svuota/elimina annulla l'ULTIMA SCRITTURA (10 min).
Ritorno: `release-v229/` (edge v227) o `oro-20261103/` (v225). Numero di Manuel ancora sul locale di prova (foto con prezzi da provare dal telefono).

## v231 — layout delle risposte (sola forma) → ONLINE 04/11 22:06 (edge v229, sha 9e885246…)
Manuel: «a volte mette testo disordinato, senza andare a capo» → «vai procedi». Cinque regole in `replies.ts` (titolo in grassetto, riga vuota tra i
blocchi, puntini oltre due voci, azione in coda, articoli giusti); domande numerate invariate. Correttore Opus (815a75e5, 91b8b372) + «*Lascio stare*»
per il «no» a una domanda (3b0d30dd): «*Annullato*» resta solo per il ritorno indietro vero. A/B 897 conversazioni/2132 turni: menù, stati e passi del
motore identici, cambiano solo i testi. Prove: tests/bot-v2 1069/1069, replay verde, tsc pulito, lazy-boot PASS, patch migrazione identica.
Rilascio: primo `--apply` → CLI «failed to deploy function: request timed out» con online ancora v228; secondo tentativo → edge v229 ACTIVE,
`verify-post-v231` matches:true (serve `mkdir post-release-v231` prima: spawn ENOENT con cwd mancante). Dal vivo (locale di prova, numero QA):
«ciao bla bla» → *Ciao!* con esempi a puntini; scrittura → *Menu Giorno aggiornato* + annulla in coda; «no» alla domanda sull'opzione → *Lascio stare*;
«crea il menu natale» → *Menu già presente*; PDF → *Ecco il PDF da stampare*. Scrittura di prova annullata.
Non fatto: «una sola azione per messaggio» nei messaggi composti dal motore (scrittura + proposta ripetuta in coda); testi v1 che arrivano ai titolari
v2 (annulla fatto, «Questa parte non è stata salvata», «sono due piatti») restano nel formato vecchio; v3 WIP rilavora i testi v2 (cerca «Non ho capito»/
«Ok,» a inizio paragrafo, può lasciare «**») → da adeguare prima di usarlo. Titolo «*Menu Alla carta aggiornato*» da decidere con Manuel.
Luisa 04/11: mattina (09:22–09:27) e sera (18:36–18:46, vocale «svuota menu cena» → domanda svuota/elimina → «Svuota»; dubbio «Gnocchi Zola e pistacchio»
→ «1»; annulla; «già vuoto»; PDF) senza un «Non ho capito», DB coerente con le chat (rev 338). Ritorno: `release-v230/` (edge v228, sha d623cb7b…).
