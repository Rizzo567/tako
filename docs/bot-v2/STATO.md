# Bot v2 — stato (aggiornato 31/10/2026 notte)

Capitolato: `SPEC.md` (§1–6 disegno, §7 decisioni dell'orchestratore sui punti incerti). Decisione nel Brain:
`decisioni/2026-10-30-takomenu-bot-motore-v2-da-rifare.md`.

## Dove siamo
- Codice in `apps/server/src/bot-v2/` (`types` contratto · `reader` lettore deterministico · `haiku` lettore Haiku 5.5 + `FakeReader` ·
  `engine` macchina a stati pura · `replies` testi fissi · `route` integrazione · `harness` banco di prova). ~1.600 righe.
- Acceso solo con `settings.botEngine='v2'` (agganci: messaggi scritti e vocali in `routes/twilio-menu.ts`). v1 intatto altrimenti.
- Corpus di accettazione `tests/bot-v2/corpus/*.json` (625 casi: prove v1 + 164 frasi vere + decisioni §7), runner `corpus.test.ts`.
- Risultato: 605/625 (97%) al commit `af47c19a`; residui = frasi che il lettore non legge ancora (in lavorazione). Suite completa: nessun rosso
  nuovo rispetto alla base v1 (279) oltre ai residui del corpus.
- Revisione indipendente: 12 difetti (2 gravi) trovati e corretti.

## Prossimi passi (in ordine)
1. Corpus 625/625 → commit.
2. Bundle candidato (procedura `release-backend-vNNN.mjs`: base = online, controllo hash, `verify-candidate-lazy-boot`), deploy. v2 resta SPENTO per
   tutti; Victoria continua su v1.
3. QA su v2: `node scripts/serverless/qa-deploy-sql.mjs engine-v2-on` (solo QA, con RAISE se tocca altri locali) → giri dal vivo col numero finto
   (`~/.config/tako-webapp/bot-rl-20261029/rl-live.mjs scenari-real.mjs` + r3/r7–r11) → leggere OGNI risposta, non solo i punteggi (le attese
   degli scenari v1 hanno il lessico v1) → `engine-v2-off`, QA ripristinato.
4. Seconda revisione indipendente sul codice finale. Poi, solo con l'OK di Manuel, Victoria su v2 (`settings.botEngine='v2'` sul suo locale, v1 pronto).

## Limiti noti
- `restore` di un piatto eliminato da tempo alla carta richiede il prezzo (serve `Snapshot.removed` per ricordarlo).
- Due domande nello stesso messaggio (prezzo + sottomenu): si chiede prima il sottomenu, la domanda sul prezzo si perde.
- «tutti» su una sostituzione con omonimi in più Menu: «Una cosa alla volta».
- Haiku gira dentro la transazione del webhook (lock per telefono fino a ~8 s).
