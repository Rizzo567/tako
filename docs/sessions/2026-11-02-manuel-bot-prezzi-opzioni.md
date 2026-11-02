# 02/11/2026 — bot v2: prezzi delle opzioni del Menu fisso senza la cifra (SPEC §7.38)

Richiesta di Manuel (per Victoria): «è possibile chiedere di cambiare i prezzi del menu pranzo? e il bot chiede completo / solo primo / solo secondo
e quanto si vuole mettere». Ramo `codex/manuel-bot-luisa-1028`.

## Stato di partenza (v222 online)
- Con la cifra nel comando («metti menù giorno 16.90») il bot chiedeva già l'opzione e confermava (§7.33). Chat vera di Luisa 01/11 11:45: ha scritto
  «Metti menù giorno 16.90», il bot ha chiesto «Quale opzione del *Menu Giorno*? 1. Completo 12 € …» e lei è passata a «Svuota menù cena».
- Senza la cifra («voglio cambiare i prezzi del menu pranzo», «cambia il prezzo del menu giorno») il lettore non capiva e il motore rispondeva con la
  guida «Ok, il *Menu Giorno*: scrivimi i piatti per portata…»; «tutti» alla domanda sull'opzione → «Non ho capito».
- Dati vivi di Victoria: Menu Giorno Completo 12 / Solo primo 9 / Solo secondo 10; Menu Cena 16,90 / 12 / 14 (dump in sola lettura).

## Fatto
- `types.ts`: `formula_price.price:0` = cifra non detta, `formula:'*'` = tutte le opzioni; stato `ask_formula_price`.
- `reader.ts`: `readFormulaAsk` (prezzo/prezzi + Menu o opzione, verbi cambia/modifica/…; mai con cifra o «?»); in `ask_formula_price` «16», «16,50 euro»
  → `formula_price`.
- `haiku.ts`: `price:null` ammesso (= 0); scheda e descrizione dello stato.
- `engine.ts`: `cmdFormula` chiede la cifra (`R.askFormulaPrice`, con il prezzo attuale), «tutti» in `ask_menu` modo formula, `formula:'*'` (cifra →
  conferma; senza cifra → domanda su tutte); la risposta alla cifra scrive subito con «annulla»; la domanda sopravvive a un comando nuovo (§7.22).
- Prove: `tests/bot-v2/reader.test.ts`, `engine.test.ts` (§7.38), corpus `altro.json` FP-1/FP-2/FP-3 (674 casi, tutti verdi), 15 conversazioni sul
  harness (route vero, Twilio finto). `tsc` server pulito.
- Documenti: SPEC §7.38, STATO, README del corpus.

## Rilascio — v223 ONLINE dal 02/11 (Manuel: «procedi»; ricevuta `release-receipt-v223.json`, verify-post matches:true)
- Bundle = online v222 + solo il delta del ramo (merge a tre vie con i percorsi temporanei della build normalizzati; delta identico, 64 righe), avvio
  locale Deno PASS. sha256 `b90992ce957b5fc66d45fb8cc5236c9dced9c11ed1ba3f514a79023aca346576`.
- `~/.config/tako-webapp/bot-rl-20261029/release-backend-v223.mjs --apply` (controlla online = v222 sha `596ec4c6…` prima di pubblicare), poi
  `verify-post-v223.mjs`. Rollback: `pre-release-*` creato dal rilascio (sorgente v222) o `candidate-v222-backup.ts`.

## Non fatto
- Nessuna scrittura sui dati di Victoria: il «menu pranzo a 16 come la cena» lo scrive Luisa in chat o lo autorizza Manuel.
- «il menu pranzo a 16 euro come il menu cena» / «metti il menu pranzo come il menu cena» (copiare i prezzi dell'altro Menu) non è gestito dalle regole:
  va a Haiku o «Non ho capito».

## Revisione indipendente (Opus 5.5, 02/11) e correzioni
Cinque bug riprodotti sul harness, tutti nello stato `ask_formula_price`, tutti chiusi: (1) «la margherita a 8» scriveva 8 € sull'opzione; (2) «il completo
del menu cena a 18» / «il menu cena costa 20» scrivevano sul Menu della domanda; (3) con «tutte» le opzioni, «il completo a 16» o un piatto cambiavano tutte
e tre; (4) «1650», «3,5», «1,50» scritti senza conferma; (5) scheda di Haiku scritta senza conferma. Ora: piatto / altro Menu / altra opzione non sono la
risposta (vanno per la loro strada, domanda ripetuta in coda); cifra fuori misura o da Haiku → conferma; «alza/aumenta/abbassa» non letti dalle regole;
«volevo/bisogna/serve» accettati. Prove: engine.test §7.38, corpus FP-4 (675 casi). Candidato v223 ricostruito (hash nello STATO).
