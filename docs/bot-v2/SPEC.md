# Bot titolare — motore v2 (capitolato)

Decisione Manuel 30/10/2026 (Brain `decisioni/2026-10-30-takomenu-bot-motore-v2-da-rifare.md`): rifare il motore tenendo Haiku 5.5 e
tenendo come capitolato le prove esistenti (557), le decisioni e le 164 frasi vere dei titolari. Obiettivo: **a prova di rincoglionito**.
Il titolare scrive quello che vuole, nell'ordine che vuole, e il bot: non perde mai niente, non scrive mai niente che il titolare non abbia
visto, chiede nel dubbio (una domanda corta alla volta), manda sempre il PDF quando gli si chiede il menu, permette sempre «annulla».

Il motore v1 (`apps/server/src/lib/owner-brain-*.ts`, `routes/twilio-menu.ts`) resta intatto e online finché v2 non passa il 100% del
capitolato. v2 vive in `apps/server/src/bot-v2/` e si accende per locale (impostazione `botEngine:'v2'`, prima QA poi Victoria).

## 1. Principi non negoziabili
1. **Un solo percorso.** Ogni messaggio: (a) è letto come RISPOSTA allo stato in sospeso; se non lo è, (b) è un COMANDO nuovo. Mai due
   strade parallele che decidono per conto loro.
2. **Haiku legge, non scrive.** Il modello produce SOLO una scheda `Intent` (schema rigido, `output_config.format`). Non tocca il menu,
   non compone testo sul menu. Effort `low`, cache sul system. Se Haiku non risponde o la scheda non è valida → stato invariato +
   risposta fissa «Non ho capito, riscrivimelo…» (mai un'azione indovinata).
3. **Prima il lettore deterministico.** Le frasi dei percorsi noti si leggono senza modello (svuota, elenco «i primi sono…», «inserisci…»,
   «togli X metti Y», pdf, annulla, risposte sì/no/numero/1-2/insieme/separati). Il modello entra solo se il lettore deterministico non è
   sicuro, e la sua scheda vale solo se `confidence>=0.8`; sotto → domanda al titolare.
4. **Nel dubbio chiede.** Qualsiasi ambiguità (quale Menu, quale piatto, 1 piatto o 2, refuso) → UNA domanda, breve, con le opzioni; mai
   l'ipotesi. La risposta si impara dove ha senso (divisione piatti → lessico del locale, `dish-split.ts` + `dish-lexicon.ts`).
5. **Niente scritto senza visione.** Elenchi con confini certi (virgole, nomi già in carta, lessico) si scrivono subito e la risposta mostra
   il sottomenu com'è ora. Elenchi con confini indovinati → proposta «Ho capito così… *Non li ho ancora scritti*», scritta solo al «sì».
6. **Una proposta in sospeso, mai persa.** Un comando nuovo mentre la proposta aspetta: si esegue il comando, la proposta RESTA e viene
   ripetuta in coda alla risposta. Un elenco nuovo per un altro sottomenu dello stesso Menu si UNISCE alla proposta. Un solo «sì» scrive tutto.
7. **Richiesta di menu = PDF.** «mandami/manda/stampa/fammi vedere/inviami il menu X», «la carta», «la lista del menu X», «pdf» → PDF di
   quel Menu; senza nome → il Menu di cui si parla (ultimi 10 min), altrimenti domanda «quale?»; Menu vuoto → «è vuoto» + eventuale
   proposta in sospeso ripetuta. MAI i piatti scritti in chat.
8. **«annulla» sempre.** Finestra 10 minuti dall'ultima scrittura; «no» da solo NON è annulla.
9. **Risposte da modelli fissi** (`replies.ts`), formato v164: titolo `*Menu X aggiornato*`, blocchi per sottomenu con «• piatto», «(nuovo)»,
   «Eliminati: …», coda «Per tornare come prima scrivi *annulla* entro 10 minuti.». Niente emoji, niente «categoria» (test lessico).
10. **Nomi intatti.** I piatti nuovi si scrivono come li scrive il titolare (iniziale maiuscola, accenti del locale); mai correzioni di refusi
    sui nomi nuovi. I refusi servono solo a RITROVARE piatti già in carta (e se il riscontro è solo per refuso → «Intendi *X*?»).
11. **Menu a prezzo fisso**: piatti a 0 €, niente domande sul prezzo. Alla carta: piatto nuovo senza prezzo → si chiede il prezzo.

## 2. Stati (uno solo alla volta, salvato per numero di telefono, scade in 30 min)
```
idle                      nessuna attesa
propose   {menuId, lists:[{secId,names[]}], clearIds[], doubts:[{secId,one,parts[]}], ctxSec?}   proposta da confermare (+ dubbi «1 o 2?»)
ask_menu  {text, options:[menuId]}                                 «In quale Menu?» (il testo originale si riesegue col Menu scelto)
ask_dish  {text, word, options:[itemId], forced:{word:itemId}}     «Intendi *X*?» / «Quale X tolgo?» (refuso o omonimi)
ask_pdf   {options:[menuId]}                                       «Quale menu ti mando in PDF?»
names_ctx {menuId, secId}                                          sottomenu appena svuotato: il prossimo elenco senza sottomenu va lì (NON è una domanda)
```
Transizioni: la risposta valida chiude lo stato (o lo aggiorna: dubbio risolto → prossimo dubbio → scrittura). Un messaggio che NON è
risposta → comando nuovo; `propose` RESTA (principio 6), gli altri stati decadono (ask_* scadono; `names_ctx` resta finché non si scrive).

## 3. Scheda `Intent` (uscita del lettore deterministico o di Haiku)
```ts
type Intent=
 |{kind:'clear',menu:MenuRef_|null,sections:string[]|'all'}                    // svuota menu / elimina i primi
 |{kind:'list',menu:MenuRef_|null,lists:{section:string,names:string[]}[],replace:boolean} // «i primi sono A, B», «nei primi inserisci A, B», «stasera a cena primi: …»
 |{kind:'swap',menu:MenuRef_|null,out:string[],in:string[]}                    // togli X metti Y
 |{kind:'remove',menu:MenuRef_|null,names:string[]}                            // togli X
 |{kind:'pdf',menu:MenuRef_|null|'all'}
 |{kind:'undo'}|{kind:'yes'}|{kind:'no'}|{kind:'number',n:number}|{kind:'join'}|{kind:'split'}
 |{kind:'correction',phrase:string,how:'join'|'split'}                         // «X e Y sono due piatti», «pasta e fagioli è un piatto solo»
 |{kind:'price',name:string,price:number,menu:MenuRef_|null}                   // alla carta
 |{kind:'availability',name:string,available:boolean}
 |{kind:'other',text:string}                                                   // tutto il resto → risposta fissa, nessuna azione
MenuRef_ = {id:string}|{alias:'pranzo'|'cena'|'giorno'|'sera'…}   // risolto dal server con menusIn(); «stasera/sera» = Cena, «pranzo/mezzogiorno/giorno» = Giorno
```
Ogni Intent porta `confidence:0..1` e `source:'rules'|'haiku'`. I nomi dei piatti nella scheda sono i PEZZI così come li ha scritti il
titolare (le virgole dividono; senza virgole decide `dish-split.ts`: certi → nomi; dubbi → `doubts`; confini indovinati → `guessed:true`).

## 4. Esecuzione (motore puro, nessun DB): `step(state, intent, snapshot, lexicon) → {actions:MenuAction[], reply:string, state', learn:SplitRule[]}`
- `snapshot` = menus/sections/items pubblicati (come `RuleInput`: `RuleMenu[]`, `SectionRef[]`, `MenuRef[]`), più cronologia (ultimi 10 min)
  per il Menu di cui si parla.
- `clear`: Menu intero → tutti i piatti eliminati (soft), sottomenu e prezzi fissi restano, poi `names_ctx` se un solo sottomenu toccato;
  Menu ambiguo → `ask_menu`. Menu alla carta intero → serve conferma (proposta di eliminazione) — come v1.
- `list` con `replace=false` (inserisci): sottomenu detto o `names_ctx` o portata dal nome (`dishCourse`) se univoca, altrimenti domanda.
  `replace=true` («i primi sono…», «stasera a cena contorni…»): il sottomenu si sostituisce (i piatti attuali non nominati si eliminano);
  se il sottomenu ha piatti → proposta con «Tolgo …» da confermare; se è vuoto → scrittura diretta quando i confini sono certi.
- Dubbi (`doubts`) → la proposta li elenca uno alla volta: «Un dubbio: *X* è un piatto solo o sono due piatti separati (A, B)? Rispondi *1*… *2*…».
  «sì» con un dubbio aperto non scrive. Risposte accettate: 1/2/uno/due/insieme/separati/«sono due contorni»/«è un piatto solo»/numero + parola.
- `swap`: X trovato per nome intero → esegue; trovato solo per refuso o più omonimi → `ask_dish`; «<portata> invece …» NON è swap.
- `pdf`: come principio 7. `undo`: ultima scrittura entro 10 min. `other`: risposta fissa dal catalogo (saluto, grazie, «non ho capito»).
- Ogni scrittura: le azioni passano per il validatore esistente (`applyActions`) e la risposta è costruita dallo stato DOPO la scrittura.

## 5. Moduli e proprietà dei file (scritture parallele, nessuna sovrapposizione)
```
apps/server/src/bot-v2/types.ts        contratto (Intent, State, StepResult)                      — orchestratore (già scritto, NON modificare senza accordo)
apps/server/src/bot-v2/reader.ts       lettore deterministico: testo → Intent|null (riusa menusIn/mentions/dish-split/pdfIntent)   — agente «reader»
apps/server/src/bot-v2/haiku.ts        chiamata Haiku → Intent (schema JSON, cache, timeout, fallback) + `FakeReader` per i test           — agente «reader»
apps/server/src/bot-v2/engine.ts       `step()` puro: stato × intent × snapshot → azioni, risposta, stato'                          — agente «engine»
apps/server/src/bot-v2/replies.ts      tutti i testi fissi                                                                           — agente «engine»
apps/server/src/bot-v2/route.ts        integrazione: carica snapshot/stato, chiama reader→engine, applica azioni, salva stato, PDF   — agente «route»
apps/server/src/bot-v2/harness.ts      `runConversation(messages, menu, opts)` per i test (stesso DB finto di tests/eval/route-harness.ts) — agente «route»
tests/bot-v2/corpus/*.json             casi di accettazione (sequenza messaggi → stato finale del menu + classe di risposta)           — agente «corpus»
tests/bot-v2/corpus.test.ts            runner del corpus su `harness.ts`                                                              — agente «corpus»
docs/bot-v2/*.md                       capitolato e resoconti                                                                          — orchestratore
```
Regole per tutti: niente commit (committa l'orchestratore); non toccare `apps/server/src/lib/*` né `routes/twilio-menu.ts` (il «route»
può aggiungere UN solo aggancio in `routes/twilio-menu.ts`: se `botEngineOf(settings)==='v2'` → `bot-v2/route.ts`); niente scritture su
DB remoti, niente deploy; tutto deve girare nel bundle edge (no `node:*`, no Buffer nei moduli puri); `pnpm exec tsc --noEmit -p apps/server`
pulito; test con vitest solo sui propri file.

## 6. Accettazione (prima di accendere v2 anche solo sul QA)
1. `tests/bot-v2/corpus.test.ts` 100% verde: casi estratti da `tests/bot-dubbio-1030*.test.ts`, `bot-luisa-1028`, `bot-rl-1029`,
   `bot-sostituzioni-1024`, `owner-brain-svuota-1022`, `dish-split-1023`, `whatsapp-menu-pdf` + le 164 frasi vere
   (`~/.config/tako-webapp/bot-rl-20261029/replay-real-1030.json`, fuori dal repo: il corpus nel repo usa i nomi dei piatti ma nessun numero).
2. Suite completa: nessun rosso nuovo rispetto alla base (279).
3. Giro dal vivo sul QA (numero finto, modello vero): `scenari-real.mjs` 81/81 + r3/r7/r8/r9/r10/r11 ≥ v209.
4. Due revisioni indipendenti del motore.

## 7. Decisioni del 30/10 notte (orchestratore, sui punti incerti del corpus) — fanno parte del capitolato
1. **Eliminare un Menu intero** («elimina il menu pranzo»): domanda «Vuoi *svuotare* il *Menu X* o *eliminarlo* definitivamente?…» (decisione 29/10);
   «svuota» → svuota; «elimina» scritto → Menu eliminato con «annulla»; «sì»/«ok» da soli ripetono la domanda. Intent `delete_menu`.
2. **«rimetti X» / «metti di nuovo X»** dopo un «togli X» recente: intent `restore` → il piatto torna visibile nel suo sottomenu (azione `hidden:false` o
   ricreazione se eliminato); se non si trova → «Non trovo *X* fra i piatti tolti: scrivimi «nei <sottomenu> inserisci x»».
3. **Disponibilità** («le scaloppine del menu sera sono finite»): `availability.menu` opzionale; senza Menu → tutti i piatti con quel nome esatto; nomi
   diversi → «Quale…?».
4. **Prezzi negli elenchi** (alla carta: «nelle classiche la boscaiola a 9»): il nome resta «boscaiola a 9» nella scheda; il motore stacca il prezzo in coda
   (`X a 9`, `X 9`, `X 9,50 €`) e lo usa come prezzo del piatto nuovo; nei Menu fissi il prezzo si ignora con la riga fissa «I piatti del Menu a prezzo fisso
   non hanno un prezzo: il prezzo è delle opzioni.».
5. **Frasi composte**: «svuota i primi e inserisci A, B» = `list replace:true` con A, B; «togli tutto e metti solo A, B» = `list replace:true` su tutto il
   Menu (sottomenu non detti → vuoti solo se detto «tutto»); «togli tutto tranne X» = `clear` con `keep:[X]`.
6. **«annulla» ripetuto**: ogni «annulla» risale di una scrittura (pila di 3 come v1). Con una proposta aperta: annulla l'ULTIMA SCRITTURA e la proposta resta.
7. **«cambiamo il menu cena di stasera» (sessione v1)**: in v2 non esiste la sessione. Risposta fissa «Ok, il *Menu Cena*: scrivimi i piatti per portata,
   per esempio «i primi sono carbonara, lasagne». I sottomenu che non nomini restano come sono.»; poi ogni «contorni A, B» è una sostituzione di quel
   sottomenu (proposta con «Tolgo…» se ha piatti). Con una proposta aperta, «il resto resta uguale» / «gli altri restano così» / «basta così» = **sì**.
8. **Proposta che toglie piatti + dubbio**: dopo l'ultimo dubbio serve comunque il «sì» (`confirm`). Sicurezza prima della velocità.
9. **Elenco per un ALTRO Menu con proposta aperta**: se si può scrivere subito (confini certi, sottomenu vuoto) si scrive e la proposta resta ripetuta;
   se servirebbe una seconda proposta → «Prima finiamo i piatti che mi hai già mandato…» + proposta ripetuta.
10. **Nomi**: come scritti dal titolare, salvo: iniziale maiuscola; tutto MAIUSCOLO → forma normale; abbreviazioni note espanse («cotol» → Cotoletta);
    accenti dal vocabolario del locale. Title Case («Linguine Vongole E Pomodorini») resta com'è.
11. **Nome parziale per togliere/sostituire** («il merluzzo», «strozzapreti»): se è l'inizio del nome di UN solo piatto del Menu → diretto; più piatti →
    «Quale?»; solo per refuso → «Intendi *X*?».
12. **Piatto nascosto con nome simile**: non si riconosce per somiglianza: il piatto nuovo si crea con il nome scritto. Sottomenu dedotto dalla portata
    (`dishCourse`) se univoco → scrittura diretta (nessuna proposta).
13. **«elimina X» = «togli X»** per un piatto (diretto, con «annulla»). Sottomenu intero di un Menu alla carta → conferma come v1.
14. **Chat vere**: «Svuota i contorni» senza Menu → Menu della cronologia (10 min); «non eliminarlo, metti tutti i piatti che ti ho detto…» → `other`
    (risposta fissa, nessuna azione); lo stesso piatto riscritto con nome diverso ma `sameName` → sostituisce nella proposta; «togli lasagna metti
    rigatoni» con la lasagna solo nella proposta → sostituzione DENTRO la proposta; «MENU» / «stampa» / «vorrei il menu» da soli → `pdf` senza Menu (→ Menu
    della cronologia o «quale?»); «aggiungi gnocchi al ragù in menu pranzo a 10» → inserito a 0 € + riga fissa del punto 4; dopo «In quale Menu?» un messaggio
    che non è la risposta → la domanda decade, il messaggio è un comando nuovo.
15. **«sono contorni» / «vanno nei contorni»** con proposta aperta → i piatti della proposta (dell'unico sottomenu) si spostano in quel sottomenu; si ripropone.
16. **«i contorni sono quattro»**, «sono buoni», «costano 15»: non elenchi (nessun nome da cibo) → `other`, mai piatti. «nei contorni sostituisci A con B» → `swap`.
17. **PDF e nomi di Menu annidati**: con «menu cena» e un Menu «Cena di Natale», vince il nome più lungo SOLO se detto per intero; «menu cena» → Menu Cena.
18. **Menu di contesto**: il motore restituisce `ctxMenuId` quando agisce o chiede su un Menu; il route lo salva (`Saved.ctxMenuId`, 10 min) e lo passa
    in `Snapshot.ctxMenuId`. La cronologia si usa solo come ripiego e SOLO dai turni del titolare (mai dai testi fissi del bot, che contengono esempi).
19. **Solo il nome di un Menu** («Menù cena», «MENU GIORNO») senza niente in sospeso → PDF di quel Menu; con una proposta aperta su quel Menu → la
    proposta ripetuta; con `ask_pdf`/`ask_menu` aperti → la risposta. «menu»/«MENU» da solo → `pdf` senza Menu.
20. **Risposta numerica a un dubbio**: valgono solo `1` e il numero delle parti; altri numeri → la domanda si ripete.
21. **«X è finito/è tornato» con omonimi in più Menu** → domanda «Quale?» (o `tutti`), mai tutti insieme in silenzio; la risposta nomina Menu e sottomenu.
22. **`ask_price` / `ask_section` sopravvivono a un comando nuovo** come la proposta (si ripetono in coda); un «sì» che non risponde a una domanda con
    opzioni ripete la domanda.
23. **«è tornato» con nomi simili di cui uno solo è finito** → si rimette quello (come v1). **«metti X»** con X = piatto nascosto/tolto di recente con lo
    stesso nome → torna visibile (equivale a `restore`). **Accenti**: solo dal vocabolario del locale («ragu» resta «Ragu» se nessun piatto ha «ragù»).
    **«Menù mezzogiorno da 12 euro»** da solo = solo il nome del Menu → PDF (§7.19).
24. **«(nei contorni) le carote no» / «senza le carote»** = `remove`: nome parziale che individua un solo piatto del sottomenu → tolto subito con «annulla»
    (§7.11); più piatti → «Quale?».
25. **Niente scritture dirette da Haiku.** Ogni scheda con `source:'haiku'` che scriverebbe (`list`, `swap`, `remove`, `clear` di sottomenu/Menu, `price`,
    `availability`, `correction`, `restore`) diventa una proposta/domanda da confermare; `yes` da Haiku solo per conferme pure (nel prompt: «sì però…»,
    «sì ma togli…» NON sono `yes`). Un Menu non riconosciuto nella scheda di Haiku = scheda non valida → «Non trovo questo Menu».
26. **Elenchi senza verbo né virgole** (dopo uno svuota, o con `names_ctx`): sempre `guessed:true` (proposta), e scartati se contengono verbi coniugati,
    pronomi o avverbi di tempo («il pesce lo decido dopo», «la pasta la fa mia madre», «carbonara come ieri» → `other`). Il piatto nuovo di uno `swap`
    passa da `dish-split` come un elenco (dubbi → domanda; coda «nei secondi» = sottomenu, non parte del nome).
27. **Prezzi mai sui Menu a prezzo fisso** (§1.11): «il nodino 12» con il Nodino solo in un Menu fisso → riga fissa, nessuna azione. «Contorni» da solo
    (una parola) con proposta aperta NON sposta la proposta: §7.15 vale solo con un verbo («sono/vanno/mettili nei…»).
28. **Scadenze**: le domande `ask_*` valgono 10 minuti; la proposta 30. Una proposta scaduta si dice («La proposta di prima è scaduta: non ho scritto
    niente.») alla prima risposta dopo. I piatti appena tolti/creati stanno in `Saved.recent` (mai riletti dal testo delle risposte, che è troncato).
    Tempo massimo complessivo per Haiku nel webhook: 11 s (niente secondo tentativo se non c'è tempo); con turni in coda per quel numero, anche il
    testo v2 va in coda (ordine vocale/testo). Lessico e regole imparate dentro la transazione.
29. **«cancella tutto» / «svuota tutto» SENZA il nome del Menu** → mai diretto: «Svuoto tutto il *Menu Giorno* (tutti i piatti)? Rispondi *sì*…» (stato `ask_confirm`); con due Menu possibili → «Quale Menu svuoto?». «svuota menù pranzo» col nome resta diretto (con «annulla»).
30. **Elenco di soli piatti senza portata né virgole, subito dopo uno svuota del Menu** («lasagna al forno risotto ai funghi cotoletta alla milanese pollo arrosto patate al forno insalata»): si legge come elenco; la portata di ogni piatto si deduce dal nome (`dishCourse`); i piatti senza portata certa → `ask_section`; il tutto come PROPOSTA da confermare (mai scrittura diretta).
31. **Ripensamento sulla portata o sul Menu subito dopo una scrittura** («no erano i primi», «erano secondi», «no scusa era il menu pranzo», «era il menu cena») con `recent.created` ≤ 10 min → domanda di spostamento: «Sposto *Tagliata* e *Orata* dai *Secondi* ai *Primi* del *Menu Giorno*? Rispondi *sì*…» / «…dal *Menu Cena* al *Menu Giorno*?» (`ask_confirm`); il «sì» esegue (eliminazione dove stavano + creazione dove vanno, nello stesso turno, con «annulla»).
32. **Domande di lettura** (nessuna azione): «c'è la carbonara?» → c'è/non c'è e dove (come v1 `presenceAnswer`); «quanto costa il menu pranzo?» / «quali sono i prezzi del menu giorno» → le opzioni del Menu fisso con i prezzi («*Completo* 12 €, *Solo primo* 9 €, *Solo secondo* 10 €»); «cosa c'è nei primi?» → i piatti del sottomenu (unica risposta in cui si elencano piatti in chat, perché è una domanda, non una richiesta di menu).
33. **Prezzo delle opzioni del Menu fisso** («metti il menu pranzo a 15 euro», «il completo a 13», «solo primo a 10»): con una sola opzione o l'opzione detta → «Metto *Completo* del *Menu Giorno* a 15 €? Rispondi *sì*» (`ask_confirm`); più opzioni e nessuna detta → «Quale opzione? 1. Completo 12 € 2. Solo primo 9 € …».
34. **«metti X nei secondi»** con X già in carta in un altro sottomenu dello stesso Menu → spostamento con conferma («Sposto *Gricia* dai *Primi* ai
    *Secondi* del *Menu Giorno*?»), mai «è già nel Menu». **«quali piatti ho messo oggi?»** → `ask_info recent`: i piatti scritti negli ultimi 10 min
    (`recent.created`) o, se nessuno, i piatti visibili del Menu di contesto. **Rinomina** («cambia il nome del menu…», «rinomina…»): fuori dal v2 →
    risposta fissa «I nomi dei Menu e dei sottomenu si cambiano dalla dashboard: qui cambio solo i piatti.» (mai la guida §7.7). **«rimetti come ieri»**
    → `other` («Non posso tornare al menu di ieri: scrivimi i piatti…»), mai un piatto «Come ieri».
35. **Refusi nei nomi nuovi: chiedere, non correggere** (resta la regola del 28/10: mai correzioni automatiche). Se un piatto NUOVO contiene parole che
    `fixSpelling` (lib/owner-brain-sera) corregge di una lettera verso una parola nota («risoto» → risotto, «fungi» → funghi, «cotoleta» → cotoletta), la
    scrittura diretta diventa una proposta che mostra i nomi corretti con la riga «Ho letto «risoto ai fungi» come *Risotto ai funghi*. Va bene? Rispondi
    *sì*, oppure *così com'è* per scriverlo esattamente come l'hai scritto.» Il «sì» scrive i nomi corretti; «così com'è» / «lascia così» / «scrivilo come
    l'ho scritto» (intent `as_written`) scrive i nomi originali. Nessuna domanda se la parola è già nel vocabolario del locale.
36. **«Non ho capito» utile.** Se il messaggio contiene parole di un argomento che il bot non gestisce, la risposta dice cosa fa e dove si fa il resto:
    sconto/offerta/promo → «Gli sconti e le offerte si fanno dalla dashboard»; foto/immagine → «Le foto dei piatti si caricano dalla dashboard»;
    orario/apertura/chiuso → «Orari e giorni di apertura si cambiano dalla dashboard»; inglese/traduzione/tradurre → «Le traduzioni le fa la dashboard
    in automatico»; prenotazione/tavolo → «Le prenotazioni si vedono nella dashboard»; descrizione/ingredienti/allergeni → «Descrizioni e allergeni si
    scrivono dalla dashboard». Sempre seguito da «Qui cambio i piatti del menu: per esempio «i primi sono carbonara, lasagne».». Nessuna azione.
37. **«sì» / «ok» subito dopo una scrittura diretta** (`recent.created` ≤ 10 min, niente in sospeso) → «È già scritto: *Primi* • Carbonara • Lasagne. Vuoi
    cambiare qualcosa?» (il blocco dei piatti appena scritti), invece di «Non ho niente da confermare».
38. **Prezzo delle opzioni senza la cifra** (02/11, Manuel: il bot «chiede completo / solo primo / solo secondo e quanto si vuole mettere»):
    «voglio cambiare i prezzi del menu pranzo», «cambia il prezzo del menu giorno», «il prezzo del menu pranzo», «cambiare il completo» →
    `formula_price` con `price:0` (regole; Haiku: `price:null`). Il motore chiede prima l'opzione (se più d'una e non detta: «Quale opzione del *Menu
    Giorno*? 1. Completo 12 € …», vale anche «tutti»), poi la cifra: «A che prezzo metto *Completo* del *Menu Giorno* (ora 12 €)? Scrivimi per esempio
    «16» o «16,50».» (stato `ask_formula_price`). La cifra data in risposta scrive subito, con «annulla» (niente terza domanda: opzione e cifra le ha
    appena dette il titolare) **solo se la cifra è plausibile** (4–200 €, fra la metà e il doppio del prezzo attuale, non un intero ≤ 3 o ≤ numero delle
    opzioni) e viene dalle regole; altrimenti («2», «1650», «3,5», «45», scheda di Haiku) → conferma «Metto … a X €? Rispondi *sì*». NON è la risposta,
    e va per la sua strada con la domanda ripetuta in coda: il prezzo di un piatto («la margherita a 8» → cambia la Margherita alla carta), un'altra
    opzione o un altro Menu («il completo del menu cena a 18» → conferma sul Menu Cena; «il completo a 16» mentre si cambiano tutte → conferma sul solo
    Completo). «alza/aumenta/abbassa il completo» (variazione, non prezzo) non è letto dalle regole: va al modello. «no» chiude la domanda; un comando nuovo non la spegne, si ripete in coda (§7.22). «tutti» a «Quale opzione?» oppure
    «cambia tutti i prezzi del menu pranzo» (`formula:'*'`) = tutte le opzioni allo stesso prezzo: con la cifra nel comando → conferma «Metto *Completo*,
    *Solo primo* e *Solo secondo* del *Menu Giorno* a 16,90 €? Rispondi *sì*…»; senza → «A che prezzo metto tutte le opzioni del *Menu Giorno* (…)?».
    Restano com'erano: «quanto costa / quali sono i prezzi del menu…» = domanda di lettura (§7.32); «cambia il menu pranzo» senza «prezzo» = guida §7.7;
    la cifra nel comando («metti il menu pranzo a 15») = §7.33 con conferma. Caso vero: Luisa 01/11 11:45 «Metti menù giorno 16.90» → «Quale opzione?»
    senza risposta.
