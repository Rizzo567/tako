# Bot v2 — stato (aggiornato 31/10/2026 notte)

Capitolato: `SPEC.md` (§1–6 disegno, §7 decisioni dell'orchestratore sui punti incerti). Decisione nel Brain:
`decisioni/2026-10-30-takomenu-bot-motore-v2-da-rifare.md`.

## Dove siamo (31/10 mattina presto)
- Codice in `apps/server/src/bot-v2/` (~2.000 righe). Acceso solo con `settings.botEngine='v2'` (agganci: messaggi scritti, vocali e coda in
  `routes/twilio-menu.ts`). v1 intatto altrimenti.
- Corpus di accettazione `tests/bot-v2/corpus/*.json`: **647 casi** (prove v1 + 164 frasi vere + decisioni §7 + casi dal vivo), **647/647**
  (`corpus.test.ts`). Prove dei moduli: reader 149, engine 24, route 16. Suite completa 5.217 test: nessun rosso nuovo rispetto alla base v1 (279).
- Due revisioni indipendenti: 12 + 12 difetti (4 gravi) trovati e corretti. Dal vivo sul QA (v211, modello vero): trovato e corretto il rifiuto dei
  nomi di piatti non noti alla lista di parole («cardi e cime»).
- Online: v211 (v2 spento per tutti; QA acceso su v2). Candidato v212 (commit `c921ee77`) pronto: `~/.config/tako-webapp/bot-rl-20261029/release-backend-v212.mjs`.
- Strumenti: `~/.config/tako-webapp/bot-rl-20261029/qa-engine.mjs v2-on|v2-off|status` (connessione diretta; il tool `qa-deploy-sql.mjs` ha il token
  scaduto); `TAKO_V2=1 node rl-live.mjs …` manda «no» prima di «grazie» fra gli scenari (la proposta v2 sopravvive ai comandi).

## Prossimi passi (in ordine)
1. Corpus 625/625 → commit.
2. Bundle candidato (procedura `release-backend-vNNN.mjs`: base = online, controllo hash, `verify-candidate-lazy-boot`), deploy. v2 resta SPENTO per
   tutti; Victoria continua su v1.
3. QA su v2: `node scripts/serverless/qa-deploy-sql.mjs engine-v2-on` (solo QA, con RAISE se tocca altri locali) → giri dal vivo col numero finto
   (`~/.config/tako-webapp/bot-rl-20261029/rl-live.mjs scenari-real.mjs` + r3/r7–r11) → leggere OGNI risposta, non solo i punteggi (le attese
   degli scenari v1 hanno il lessico v1) → `engine-v2-off`, QA ripristinato.
4. Seconda revisione indipendente sul codice finale. Poi, solo con l'OK di Manuel, Victoria su v2 (`settings.botEngine='v2'` sul suo locale, v1 pronto).

## Da decidere con Manuel
- §7.6: «annulla» con una proposta aperta disfa l'ULTIMA SCRITTURA e tiene la proposta. Alternativa: «annulla» scarta la proposta.

## Limiti noti
- `restore` di un piatto eliminato da tempo alla carta richiede il prezzo (serve `Snapshot.removed` per ricordarlo).
- Due domande nello stesso messaggio (prezzo + sottomenu): si chiede prima il sottomenu, la domanda sul prezzo si perde.
- «tutti» su una sostituzione con omonimi in più Menu: «Una cosa alla volta».
- Haiku gira dentro la transazione del webhook (lock per telefono fino a ~8 s).
