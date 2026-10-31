# Bot v2 — stato (aggiornato 30/10/2026, notte)

Capitolato: `SPEC.md` (§1–6 disegno, §7 decisioni dell'orchestratore sui punti incerti). Decisione nel Brain:
`decisioni/2026-10-30-takomenu-bot-motore-v2-da-rifare.md`.

## Dove siamo (30/10 notte)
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
