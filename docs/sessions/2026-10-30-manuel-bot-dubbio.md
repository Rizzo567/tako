# 30/10/2026 — Manuel — bot WhatsApp: nel dubbio chiede al ristoratore

Richiesta di Manuel, dopo la chat vera di Luisa (Victoria) delle 10:30–10:39: «ogni volta che c'è un dubbio, il modello deve chiedere
informazioni al ristoratore… avrebbe dovuto chiedere fagiolini e patate sono separati o insieme? fai una run di test e dammi un report».
Decisione nel Brain: `decisioni/2026-10-30-takomenu-bot-nel-dubbio-chiede.md`.

- Ramo `codex/manuel-bot-luisa-1028`, commit locali non pushati: `18989e0e`, `697388a8`, `1b2144dd` → **v203**; `67840dc4` → **v204** (online).
- Rilascio come sempre: online + solo il delta (merge a tre vie, delta identico verificato), avvio locale PASS, controllo versione e hash
  dell'online prima, sorgente online riscaricato = candidato dopo. Rollback: `bot-rl-20261029/pre-release-*` più recente (v203) e
  quello prima (v202). Ricevute `release-receipt-v203.json`, `-v204.json`.

## Cosa fa adesso
- Nei Contorni «fagiolini e patate» (due ortaggi con la «e», senza preparazione su entrambi i lati) → proposta col piatto intero e
  «Un dubbio: *Fagiolini e patate* è un piatto solo o sono due piatti separati (Fagiolini, Patate)? Rispondi *1* … *2* …».
  Risposte: 1, 2, insieme, separati, «i contorni sono separati», «fagiolini e patate insieme», «è un contorno solo». «sì» da solo
  (anche «sì scrivi», «ok va bene così») non basta: si richiede. La risposta si impara (lessico del locale) e non si richiede più.
- Due contorni completi («patate al forno e insalata mista», «cicoria ripassata e peperonata») restano due piatti senza domanda.
- Virgole scritte: il pezzo fra due virgole è un piatto; se sembra contenere più piatti (virgola dimenticata) → domanda «1 o N?».
  Con le virgole «risotto funghi porcini e castelmagno», «gnocchi … e salsiccia» restano un piatto senza domanda. L'a capo non conta
  come virgola (token `⏎`).
- Mentre una proposta aspetta: «I secondi sono …» si unisce alla proposta; «I contorni sono …» (stesso sottomenu) = elenco nuovo,
  «… anche …» aggiunge; solo con nomi da cibo («i contorni sono giusti» non è un elenco). Correzione su un piatto → poi si chiede il
  dubbio rimasto. «sono contorni» sposta anche il dubbio.
- Un contorno conosciuto da solo («Zucchine» in carta) non divide più il condimento di un primo («tagliolini panna spek e zucchine»).

## Verifiche
| Banco | prima (v202) | dopo (v204) |
|---|---|---|
| Liste CON virgole, nomi veri (1200 × 4 semi, nuovo `tests/eval/split-comma-1030.test.ts`) | 43–45 scritture sbagliate / 1200 | **0**; 1025–1030 scritte subito giuste, 95–101 domande |
| Liste senza virgole (banco 29/10) | 0 sbagliate, 1050–1073 esatte | 0 sbagliate, 1108–1133 esatte |
| Suite completa | 279 rossi (base) | 279 rossi identici, nessuno nuovo (4319 test) |
| Dal vivo QA: chat di oggi (`scenari-r7/r8.mjs`) | — | 7/7 scenari giusti alla fine |
| Dal vivo QA: mattina Luisa 29/10 (r3) / modo d'uso (r5) / svuota-elimina (r6) | 11/11, 12/12, 10/12 | 11/11, 12/12, 10/12 |

Test nuovi: `tests/bot-dubbio-1030.test.ts` (D1–D4 chat vera, R/R2 due giri di revisione indipendente, L banco dal vivo).
Aggiornati alla decisione: `tests/dish-split-1023.test.ts` (Contorni «e» = dubbio), `tests/bot-luisa-1028.test.ts` (#7).
Due revisioni indipendenti: 7 difetti (5 gravi) nel primo giro, 1 regressione grave + 3 vecchi nel secondo: tutti corretti con test.

## Restano (non corretti)
- Dopo una scrittura diretta (coppia già imparata) «separati» da solo va al modello, che ha aggiunto «Patate» invece di dividere.
- Con la proposta aperta, un messaggio con prezzi o per un altro Menu («nel menu cena i secondi sono …») riceve «Non ho ancora scritto
  niente» e il suo contenuto si perde (c'era già).
- Percorsi senza domanda (sostituzione giornaliera / sessione «stasera contorni …», `ask:false`): nel dubbio usano ancora l'ipotesi.
- Liste senza virgole: 6–8% di proposte imperfette (sempre da confermare, mai scritte).
- Tempi nella chat vera 10–16 s per risposta (dal vivo sul QA 1–9 s).
- Sul QA restano le regole imparate durante il banco (fagiolini e patate = 1; zucchine e carote, spinaci e bietole = 2).
- Strumenti: `qa-link-1024.mjs` e `qa-api.mjs` fondono ora i cookie (lo switch del locale perdeva la sessione); copie `.bak-1030`.

## Sera — v205: qualsiasi dubbio si chiede (Manuel: «qualsiasi dubbio può avere il bot, deve chiedere al ristoratore»)
Commit `aef5ec8e`, online **v205** (sorgente riscaricato = candidato, sha `a1151fdf…`). Chiusi i percorsi che indovinavano ancora:
- Sostituzione del giorno «stasera a cena contorni X e Y, …»: pezzo dubbio/confine indovinato → proposta di sostituzione con la domanda; la risposta scrive.
- Sessione «cambiamo il menu cena di stasera»: pezzi dubbi interi in `SessState.doubts`, chiesti prima di scrivere; risposta imparata; le parti
  si scrivono col nome esatto (`sectionReplace(…, exact)`, mai «Patate» → «Patate al forno»).
- Proposta in attesa + messaggio per un altro Menu o con prezzi: letto come nuovo + avviso «NON l’ho inserito» (prima perso).
- «separati»/«insieme» da soli dopo una scrittura: divide l'unico piatto nuovo con la «e», altrimenti «Quale piatto divido?».
- Sostituzione «togli X metti Y» con X trovato solo come refuso → «Intendi *X*?» (scelte conservate fra più domande); «<portata> invece …» = elenco.
- Sessione applicata: «contorni A, B» (elenco pulito) sostituisce; frasi non-elenco («sono buoni?», «costano 15», «sono finite», «nascondi …») non toccano più il sottomenu.
Verifiche: `tests/bot-dubbio-1030b.test.ts` 41 verdi; suite 4360 test, 279 rossi = base; due revisioni indipendenti (8 difetti + 2 preesistenti gravi, corretti);
dal vivo QA (modello vero) `scenari-r9.mjs` 19/19 passi, 6/6 finali.
Restano: refuso di una lettera in un nome intero passa senza domanda (`sameName`); sessione NON applicata con frasi come «nei contorni senza le carote» → piatti strani
(prima era uguale); liste senza virgole 6–8% proposte imperfette (sempre confermate); tempi di risposta.

### v206 e v207 (stessa sera)
- v206 (`542b9bcd`): «nei contorni (del menu cena) senza le patate al forno» / «le carote no» con la portata e senza verbo → domanda «Vuoi togliere *X*?»
  (prima Contorni sostituiti da «Patate al forno» o piatti «Senza le carote»); «insieme» da solo riunisce la coppia divisa da una regola imparata.
- v207 (`d7a3c72f`), dalla chat vera di Luisa 18:41–18:52 (era ancora v204): «penne salsiccia con melanzane» = un piatto (formato di pasta + condimento);
  PDF con una proposta in attesa → avviso + la domanda ripetuta; Menu vuoto chiesto per nome → «è vuoto»; «Menù cena» da solo non perde la proposta;
  l'attesa «scrivimi i piatti nuovi» non blocca più la sostituzione di un altro Menu.
- Suite 4369 test, 279 rossi = base. Dal vivo QA su v207: chat di Luisa della sera (r11) 7/7, r3 11/11; su v206 r10 7/7. QA ripristinato (rev 7675, menu
  identici al backup `qa-before-1030b.json`), numero finto scollegato. Sul QA restano altre coppie imparate dal banco (cicoria e broccoletti, finocchi e
  carciofi, cardi e cime = separati; rape e cavoli = un piatto; verza e cavolo nero = separati).

### v208–v209 (notte): replay di TUTTE le chat vere
Manuel: «non va bene… quando chiede il menu deve sempre mandare il pdf… stiamo regredendo?». Rigiocate tutte le 164 frasi vere dei titolari di
Victoria (21–30/10) sul codice attuale (`tests/eval/replay-real.test.ts`, dati fuori dal repo in `~/.config/tako-webapp/bot-rl-20261029/replay-real-1030.json`)
e, dal vivo sul QA col modello vero, le 81 frasi di Luisa dal 28/10 sera (`scenari-real.mjs`).
Regressione trovata: dal 28/10 gli elenchi senza virgole chiedono «Va bene?», Luisa non risponde «sì» e passa alla portata dopo → ogni proposta cadeva,
a fine serata niente scritto. Corretto (v208 `3ea8deda`, v209 `cdf1bda1`): la proposta resta e si ripete, gli elenchi si uniscono (un «sì» scrive tutto);
richiesta di menu = sempre PDF (anche «manda», «stampa», «fammi vedere», «la carta», senza nome = Menu appena modificato); «i primi sono …» senza Menu
usa quello del discorso; pasta + ingredienti = un piatto; «No» da solo non annulla più (il modello aveva tolto i Secondi); «Contorni» non è un piatto.
Suite 4378, rossi = base. Dal vivo v209: 81/81 frasi vere senza errori, proposte mai perse. QA ripristinato, numero scollegato.

## Notte 30→31/10 — motore v2 (vedi `docs/bot-v2/SPEC.md` e `docs/bot-v2/STATO.md`)
Decisione Manuel: rifare il motore («a prova di rincoglionito»), Haiku resta. Orchestrazione: 4 agenti Opus 5.5 in parallelo (reader/engine/route/corpus) +
2 revisioni indipendenti (12 + N difetti). Corpus 628/628, suite 5.177 test rossi = base. v210 online (v2 spento per tutti); QA acceso su v2 per il
giro dal vivo (`qa-deploy-sql.mjs engine-v2-on/off`).
