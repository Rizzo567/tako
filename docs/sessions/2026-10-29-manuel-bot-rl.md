# 29/10/2026 — Manuel — bot WhatsApp: prove dal vivo e ciclo a ricompensa («RL»)

Richiesta di Manuel: «procedi con i test e il reinforcement learning» (piano del 28/10). Poi: «continua a risolvere per far sì che
questi problemi non si verifichino più».

- Ramo: `codex/manuel-bot-luisa-1028`.
- Online: **v202** (prima v196).
- Commit locali, non pushati: `41b072ac` → v197, `523db2aa` → v198, `19c68b56` → v199, commit «proposta lasciata cadere» → v200, commit «liste a prova di errore» → v201, `79c90d30` → v202.

## Cosa vuol dire «RL» qui
Haiku non si addestra: la decisione del 17/10 è memoria e regole, niente fine-tuning. Il ciclo lavora sul comportamento, a ricompensa:

1. Banco dal vivo sul QA: modello vero, frasi prese dalle chat reali.
2. Punteggio automatico: il menu finale è quello atteso e non c'è nessuna scrittura non voluta.
3. Ogni errore diventa un test fisso (route vero, modello finto che ripete la risposta vista dal vivo).
4. Correzione.
5. La correzione si tiene solo se il test passa, se la suite non ha rossi nuovi e se, dopo il rilascio, il punteggio dal vivo sale.

## Strumenti
Sono privati, fuori dal repo, in `~/.config/tako-webapp/bot-rl-20261029/`:

| File | A cosa serve |
|---|---|
| `rl-live.mjs` | banco dal vivo, con punteggio per passo e per scenario |
| `scenari-r1.mjs` | struttura di Victoria |
| `scenari-r2.mjs` | pizzeria e street food (copie lette in sola lettura) |
| `scenari-r3.mjs` | mattina vera di Luisa |
| `scenari-r5.mjs` | modo d'uso deciso per Luisa |
| `qa-api.mjs` | menu del QA via API dashboard, mai SQL in scrittura |
| `release-backend.mjs` | rilascio: controlla versione e hash dell'online prima di pubblicare |
| `pre-release-*` | sorgente di rollback |
| `corpus-piatti.json` | nomi veri dei piatti, privato |

Il banco delle liste è nel repo: `tests/eval/split-battery-1029.test.ts`. Legge il corpus da `TAKO_SPLIT_CORPUS`; senza il corpus si salta.

## Punteggi
| Giro | v196 | dopo le correzioni |
|---|---|---|
| R1 dal vivo (Victoria, 69 messaggi) | 57/69 passi, 15/20 scenari | 67/69, 20/20 (v201) |
| R2 dal vivo (pizzeria + street food, 28) | 22/28, 8/8 | 26/28, 8/8 (v201) |
| «togli tutto» / «elimina il menu» (12) | — | 5/5 scenari (v202) |
| Mattina di Luisa (11 messaggi veri) | — | 11/11 (v199) |
| Modo d'uso «svuota + i primi sono…» (12) | — | 12/12 (v201) |
| Banco liste senza virgole, nomi veri (1200 per seme, 4 semi) | **81 scritture sbagliate** su 1200, 818 esatte | **0 scritture sbagliate** su 4800, 1050–1073 esatte su 1200 |

## Errori trovati → corretti
I test sono in `tests/bot-rl-1029.test.ts` (RL1–RL15).

**Piatti finiti, omonimi e Menu**
- «il nodino è tornato» chiedeva fra 3 nodini. Ora, se un solo omonimo è finito, il «tornato» vale per lui.
- «le scaloppine del menu sera» chiedeva anche fra quelle alla carta. Ora conta solo il Menu detto con «menu», e si spostano tutte le azioni del piatto.

**Annulla e ripristino**
- «annulla» funzionava per un solo passo. Ora c'è una pila di 3 annullamenti, ognuno valido entro 10 minuti dalla sua modifica.
- «togli X» seguito da «rimetti X» o «metti X» (solo il nome) faceva una domanda, oppure rispondeva «Cosa vuoi cambiare?». Ora il piatto torna subito, al suo posto e al suo prezzo.

**Liste di piatti**
- Lista senza verbo né virgole dopo «elimina» → un piatto unico scritto subito (chat vera di Luisa).
  - Le cause: «Cotoletta» veniva abbassata dall'espansione delle abbreviazioni, la «e» dubbia bloccava i confini, accentize copiava la virgola («rucola,»).
- Nomi vicini senza virgola, divisi in modo sbagliato (chat vera di Luisa):
  - spazio doppio dopo una preposizione («impepata di␣␣␣cozze»);
  - «…melanzane fritto di anelli»;
  - «spek».
- «prezz…» e «cost…» scattavano su «Carote prezzemolate», «costata», «costine».
- «… ai 4 formaggi» veniva preso per un prezzo, e il bot chiedeva «Giorno o Cena?» (chat vera, 10:47).
- **Liste senza virgole, regola generale**: lo spazio doppio, un nome con dentro l'inizio di un altro piatto o un nome di 8 o più parole portano a una proposta da confermare, mai a una scrittura diretta.
  - Ci sono più parole che aprono un piatto (secondi e contorni) e l'articolo davanti a un piatto.
  - «con contorno» non è mai un sottomenu.
  - I pezzi dubbi restano al loro posto nell'elenco.

**Sottomenu e inserimenti**
- «sostituisci X con Y» mette Y al posto di X, non in fondo.
- «nelle classiche» non trovava «Le Classiche».
- «fuori menù: panino… a 10» veniva rifiutato. Ora vale solo se prima dei due punti c'è un sottomenu esistente, quindi «Tagliata: 22» resta escluso.

**Proposte lasciate a metà**
- Una proposta in attesa del «sì» cadeva in silenzio quando arrivava un altro comando: Secondi di Victoria rimasti vuoti, chat vera delle 10:55.
- Ora il bot avvisa: «⚠️ … NON l'ho inserito», con i piatti.

**Svuotare o eliminare un Menu (v202, decisione di Manuel 29/10)**
- «togli/leva tutto il menu pranzo» svuota subito: sottomenu e prezzi fissi restano, «annulla» per 10 minuti.
- «elimina (tutto) il menu pranzo», «cancella il menù», «togli il menu» → «Vuoi *svuotare* il Menu Giorno o *eliminarlo* definitivamente?».
  - «svuota» svuota; «elimina» elimina il Menu.
  - «sì», «ok» o 👍 da soli fanno richiedere quale; «no» non cambia niente.
- Supera la correzione del 22/10 sera. Test RL16, prova dal vivo `scenari-r6.mjs`.

## Revisione indipendente
Una revisione dei cambi di v197 ha trovato 4 difetti gravi e 2 medi. Sono tutti corretti prima del rilascio, con test (RL10):

- «aggiungi/metti whisky torbato» rimetteva il Whisky tolto;
- il prezzo poteva restare sull'omonimo sbagliato;
- un «finito» ripetuto finiva su un omonimo mai nominato;
- «Tagliata: 22» apriva una creazione;
- la pila di annulla rinfrescava l'ora delle modifiche.

## Dati dei clienti
- Victoria, Menu Giorno: Secondi reinseriti su richiesta di Manuel (Coppa alla griglia, Parmigiana di melanzane, Fritto di anelli con verdure).
  - API dashboard, rev 219 → 221.
  - Resto identico, verificato.
  - Backup prima e dopo in `bot-rl-20261029/victoria-*-secondi-*.json`.
- Nessun'altra scrittura sui clienti.
- QA ripristinato identico a ogni giro e numero finto scollegato.

## Verifiche
- Suite completa a ogni rilascio: 4243 test, 279 rossi identici alla base v191/v196, nessuno nuovo.
- Cambi di comportamento voluti, con test aggiornati:
  - `owner-bot-adversarial-round6b` annulla-31: due «annulla» = due passi;
  - `bot-luisa-1023`: «tagliata␣␣orata» diventa una proposta.
- A ogni rilascio:
  - pacchetto = online + solo il delta (merge a tre vie, delta identico verificato);
  - avvio locale del candidato: PASS;
  - controllo di versione e hash dell'online prima di pubblicare.

## Restano
- Dopo una chiacchiera col modello («Marco», «ciao come stai») il sottomenu in attesa si perde: costa solo una conferma in più.
- Alla carta, «aggiungi patatine con cheddar e jalapeños a 5,50» chiede in quale sottomenu.
- «togli i nuggets da 12» chiede conferma su un candidato unico.
- Banco liste: 11–12% di proposte imperfette, tutte da confermare (per esempio «gnocchi … e salsiccia» viene diviso).
- Non provati dal vivo: vocali veri e foto.
- Ogni giorno: leggere la chat vera di Luisa (sola lettura) e trasformare ogni intoppo in un test (`tw-read.mjs`, `tw-all.mjs` nella cartella privata).
