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
