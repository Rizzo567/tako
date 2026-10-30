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
