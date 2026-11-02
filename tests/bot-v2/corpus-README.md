# Corpus di accettazione del motore v2

Capitolato eseguibile del bot titolare v2 (`docs/bot-v2/SPEC.md` §6.1). Ogni caso è una conversazione: messaggi del titolare →
stato atteso dei sottomenu dopo ogni passo e classe della risposta. Il corpus **non dipende dal codice v1**: gira su
`runConversation` di `apps/server/src/bot-v2/harness.ts` con `FakeReader(script)` (`apps/server/src/bot-v2/haiku.ts`) al posto di Haiku.

```
npx vitest run tests/bot-v2/corpus.test.ts -t corpus-schema   # solo validazione dei JSON (sempre eseguibile)
npx vitest run tests/bot-v2/corpus.test.ts                    # tutte le conversazioni + riepilogo per gruppo
```

## File

| file | casi | contenuto |
|---|---|---|
| `corpus/svuota-elenco.json` | 145 | svuota Menu/sottomenu, «i primi sono…», «inserisci…», contesto del sottomenu appena svuotato, liste senza virgole |
| `corpus/dubbi.json` | 146 | «1 piatto o 2?», risposte, correzioni («… sono due piatti»), lessico imparato, batteria «e ambigue» |
| `corpus/proposte.json` | 16 | proposta in sospeso: mai persa, unita, ripetuta; «sì»/«no» |
| `corpus/pdf.json` | 125 | richiesta di menu = PDF, «quale?», Menu vuoto, frasi che NON sono richieste |
| `corpus/sostituzioni.json` | 32 | «togli X metti Y», refusi («Intendi *X*?»), omonimi |
| `corpus/sessione-stasera.json` | 40 | «stasera a cena contorni …», sostituzione del giorno, sessione «cambiamo il menu cena» |
| `corpus/chat-vere.json` | 28 | le 28 sessioni vere (164 messaggi, `replay-real-1030.json`), una sessione = un caso |
| `corpus/altro.json` | 126 | disponibilità, prezzi, annulla a più passi, togli/rimetti, eliminare un Menu, carta con articoli, casi «revisione 30/10» e «revisione2 31/10», «migliorie 31/10» (SPEC §7.18–37), «prezzi opzioni 02/11» (§7.38) |
| `corpus/titolare-1031.json` | 7 | le 7 conversazioni «alla titolare» del 31/10 dal vivo, attesi senza lessico imparato |
| `corpus/rinco-1031.json` | 9 | le 8 conversazioni «da rincoglionito» del 31/10 dal vivo (SPEC §7.29–33) + le frasi per Haiku (§7.34), attesi senza lessico imparato |
| `corpus/_fixtures.json` | — | menu di partenza diversi da Victoria (non è un gruppo) |

Totale 674 casi. Gli attesi seguono anche SPEC §7 (decisioni del 30/10 notte): ogni incertezza decisa è diventata una nota «Deciso in SPEC §7.x»; dove §7 cambia l'atteso v1 il caso ha `changedFromV1` che comincia con «§7.x».

## Formato di un caso

```json
{"id":"D1-2","source":"bot-dubbio-1030 D1 risposta «2»","start":"victoria","script":{},
 "steps":[
  {"m":"Svuota menù pranzo","expect":{"noModel":true}},
  {"m":"I contorni sono fagiolini e patate, piselli in umido, melanzane fritte con aglio","expect":{"same":true,"reply":["piatto solo o sono (?:due|\\d) piatti separati"]}},
  {"m":"2","expect":{"noModel":true}}],
 "final":{"sections":{"Menu Giorno › Contorni":["Fagiolini","Patate","Piselli in umido","Melanzane fritte con aglio"]}}}
```

Campi del caso: `id` (unico in tutto il corpus), `source` (test o chat d'origine, obbligatorio), `start`, `steps`, `final`,
facoltativi `script`, `changedFromV1`, `uncertain`, `note`, `at` (giorno e ora della chat vera, `"2026-10-28 18:59 Europe/Rome"`:
il runner ci mette l'orologio finto; senza `at` → 30/10/2026 09:00Z), `caseInsensitive` (confronto dei nomi senza maiuscole).

Campi del passo: `m` (testo del messaggio, invariato), `expect`, `added:true` (passo che nella fonte non c'è: tipicamente il «sì»
che nella chat vera manca), `wait` (minuti di silenzio PRIMA del messaggio), `voice:true` (era un vocale: il testo è la trascrizione),
`note`, `uncertain`, `changedFromV1`.

### `start`
- `"victoria"` = `tests/fixtures/victoria-struttura-1029.json` (Menu Giorno e Menu Cena a prezzo fisso con Primi/Secondi/Contorni, Drinks, Alla carta).
- un nome di `corpus/_fixtures.json`: `victoria-1023` (struttura del 23/10, quella dei test di titolare 28/10), `sost-now`/`sost-base`
  (documenti di `docs/webapp/bot-sostituzioni-2026-10-24/`), `vicx` (svuota 22/10, con piatti nascosti), `vicd*` (divisione 23/10),
  `split`/`split-vic` (un solo Menu con 5 sottomenu vuoti; `-vic` ha i nomi «già in carta» in un Menu alla carta), `pizzeria`, `street`,
  `pdf-a`/`pdf-b`/`pdf-one`/`pdf-natale`/`pdf-giorno-vini` (Menu dei test PDF). Formato «struct» come le fixture di Victoria; id deterministici.

### `expect` (passo) e `final` (dopo l'ultimo passo)
Chiavi dei sottomenu: `"Menu › Sottomenu"` (separatore ` › `, U+203A); dei piatti: `"Menu › Sottomenu › Piatto"`.
Si guardano solo i piatti visibili (`hidden` esclusi). Nomi confrontati dopo NFC, spazi compattati e apostrofo tipografico `’` → `'`.

| chiave | significato |
|---|---|
| `sections` | piatti visibili ESATTI del sottomenu (ordine ignorato, salvo `ordered:true`) |
| `has` / `hasNot` | questi piatti ci sono / non ci sono (gli altri non contano) |
| `keep` | sottomenu identici alla partenza |
| `untouched` | Menu identici alla partenza (nome, prezzo, disponibilità dei visibili); `["*"]` = tutto il locale |
| `same` | (solo passo) nessun piatto cambiato rispetto al passo prima |
| `reply` / `notReply` | (solo passo) espressioni regolari JS sulla risposta: tutte devono / nessuna deve combaciare. Prefisso `(?i)` = senza maiuscole |
| `pdf` | (solo passo) `true` = la risposta contiene il link PDF (`whatsapp-pdf` o `….pdf`); `false` = non lo contiene |
| `noModel` | (solo passo) ogni lettura di quel messaggio deve uscire dal lettore deterministico (`source:'rules'`) |
| `prices` / `available` | prezzo / disponibilità di un piatto |
| `menuAbsent` / `menuPresent` | Menu eliminato / presente |

Le regex di risposta usano solo testi ancorati al capitolato (SPEC §1, §4): la domanda del dubbio («piatto solo o sono due piatti separati»),
«Non li ho ancora scritti» / «Ho capito così» (proposta), «Tolgo», «Intendi *X*?», «è vuoto», «annulla», «(nuovo)», i nomi dei Menu in grassetto
(anche nella forma «*Menu Cena*» per un Menu chiamato «Cena»). Mai le frasi di sola v1 («Ho unito tutto», «NON l'ho inserito»…).

### `script`
Mappa `{frase: Intent}` per i passi che nei test v1 passavano dal modello finto (planner): è la scheda che Haiku dovrebbe dare.
Il runner fa `new FakeReader(script)`: prima il lettore deterministico, poi lo script (chiave confrontata in forma normalizzata), altrimenti
`{kind:'other'}`. Mancano `confidence` → 0.95, `source` → `'haiku'`. **Un passo senza script deve essere letto dalle regole** (nei test v1
il modello finto rispondeva «MODELLO» senza azioni: ogni scrittura veniva dal server).

### Convenzioni
- `changedFromV1`: l'atteso v2 è diverso da quello che il test v1 fissava (motivo nel testo). Le fonti v1 restano la provenienza.
- `uncertain`: l'atteso non è ricavabile con certezza da capitolato/decisioni: si tiene la scelta indicata nel testo finché Manuel non decide.
- `added:true`: passo aggiunto dal corpus (nella chat vera o nel test non c'è), es. il «sì» finale che verifica che la proposta scriva tutto.
- Chat vere: solo i messaggi (`m`) e `at`; mai il numero di telefono né nomi di persone. Il test schema confronta i messaggi con
  `~/.config/tako-webapp/bot-rl-20261029/replay-real-1030.json` quando il file c'è.
- Le batterie v1 di funzioni pure (es. `parseInsert`, `pdfIntent`) entrano solo come conversazioni di un messaggio sul menu giusto.
- Non entrati: sovrapposizione di messaggi in lavorazione (`overlapMs`, il runner è sequenziale), piano del modello con due azioni in un
  messaggio («la tagliata è tornata e costa 20»), testi delle risposte di sola v1, i 4 casi «lessico imparato» della batteria «e ambigue»
  (coperti dai casi D4-2, DS-2, DS-3, E2-learn che imparano dentro la conversazione), funzioni pure di firma/token/TwiML del PDF.

## Runner (`tests/bot-v2/corpus.test.ts`)
- `describe('corpus-schema')`: JSON validi, campi conosciuti, regex compilabili, ogni sottomenu/Menu/piatto citato esiste nella fixture,
  script con `kind` valido e legato a un passo, chat vere complete (28 sessioni, 164 messaggi), conteggi per gruppo.
- `describe('corpus <gruppo>')`: un `it` per caso. Se `harness.ts` o `FakeReader` mancano i casi sono saltati (lo schema gira comunque).
  In fondo stampa `gruppo passati/totali` con la prima differenza di ogni caso (`atteso … / ottenuto …`, più la risposta del bot).
