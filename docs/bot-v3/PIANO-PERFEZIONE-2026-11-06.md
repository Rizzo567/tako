# Bot v3 — piano «alla perfezione» (analisi del 06/11/2026, APPROVATO da Manuel il 06/11: «decidi tu … procedi»)

Richiesta di Manuel (06/11): v3 con tempi di risposta uguali o migliori del v2, richieste multiple senza possibilità di sbaglio, domande dove non
capisce, nessuna regressione. Approvato il 06/11 con le scelte §6 delegate (vedi SPEC §7). **Stato**: fase 0 fatta, fase 1 misurata, fase 2 fatta
(copertura + fuzz 600), fase 5 avviata (v232 online, PortoFranco su v3); fasi 3–4 in `STATO.md` «Prossimi passi».

## 1. Dove siamo davvero
- **Correttezza**: 840 prove verdi (corpus v2 675/675 attraverso il v3, 117 casi misti, 40 proprietà «A e B» = «A» poi «B»), 19 revisioni, 85 difetti.
  Col modello vero il v3 è stato usato solo da Manuel la sera del 03/11 (poi il locale di prova è tornato al v2 per le prove di latenza). Dal 06/11
  PortoFranco è su v3 col numero di Ale: primo uso vero continuativo.
- **Latenza**: il motore non pesa (4,6 ms v3 contro 4,9 ms v2 sul corpus; 30 ms sui misti). Il tempo del turno è tubatura (18–23 query, boot edge
  0,2 s, Twilio ~1 s) + Haiku quando entra (1,2–1,8 s). Il v3 chiama Haiku MENO del v2 sui messaggi misti (10% contro 24%: i pezzi li leggono le regole).
  Quindi v3 ≈ v2 sui tempi; dove entra Haiku col piano `{steps}` (max_tokens 2000, schema più lungo) la lettura è più lunga: +0,3–1 s stimati, MAI misurati
  col modello vero (manca `ANTHROPIC_API_KEY` in locale).
- **Rischio strutturale**: il worktree `Tako-bot-v3` è fermo alla base v223 e non committato; online c'è l'edge v229 (rilascio v231: foto, crea menu, vocali,
  layout). Il v3 online vive solo nel bundle fuso. Ogni lavoro nuovo parte da un worktree riallineato all'online, non da questo.

## 2. Le cinque classi di errore e come si chiudono
1. **Taglio sbagliato del segmentatore** («torta di ricotta e mandorle a 6»). Oggi: pezzo senza effetto = piano dei pezzi decade, decide l'intero o Haiku.
   Da aggiungere: fuzz generativo (vedi §4 fase 2), mai nuove regole al modello.
2. **Scrittura non vista** (il titolare non l'ha confermata). Oggi: tutto-o-niente quando legge il modello, piano = domanda sì/no, «sì ma…» non è sì. Si tiene.
3. **Richiesta persa in silenzio** (la più insidiosa: «togli la lasagna e mandami il menu» → solo PDF). Oggi coperta caso per caso dalle revisioni.
   Proposta forte: **contabilità delle richieste a runtime**. Ogni pezzo del messaggio deve finire in UNA di quattro uscite: scritto / letto (PDF, «c'è») /
   domanda in coda / «non ho capito la parte «…»». Un pezzo senza uscita → risposta fissa che lo nomina, mai silenzio. È un invariante verificato dal
   motore dopo la piega, non una regola in più: chiude la classe intera, non il singolo caso.
4. **Conflitto nello stesso messaggio** (stesso piatto tolto e messo). Oggi: domanda con le due letture. Si tiene.
5. **Vocali** (trascrizione senza punteggiatura, «a nulla» per «annulla»). Oggi: sempre piano da confermare. Da aggiungere: alias fonetici del 03/11.

## 3. «Perfetto» = tre cancelli misurabili, non zero bug astratto
- **G1 Sicurezza**: zero scritture non viste su corpus + chat vere + fuzz. (Già criterio di uscita delle revisioni.)
- **G2 Copertura**: ogni richiesta del messaggio ha un'uscita (contabilità §2.3), provato come proprietà su migliaia di messaggi generati.
- **G3 Tempi**: p50 e p95 per turno scritto non peggiori dell'oro v2 sullo stesso banco dal vivo (sequenza del 03/11), misurati prima e dopo ogni rilascio.

## 4. Piano in fasi (in ordine; ogni fase ha un ritorno in un comando)
**Fase 0 — Base pulita (1 giorno).** Worktree v3 riallineato alla sorgente online v231; commit del ramo; banco di rilascio ricostruito
(`build-operational-candidate` + fusione a tre vie); differenziale «oro» testo-per-testo esteso al v3 (già previsto per il v2 dalla decisione del 03/11).

**Fase 1 — Modello vero.** Serve `ANTHROPIC_API_KEY` in locale (o si misura sul locale di prova). Banco `haiku-live.test.ts` sulle frasi miste: come Haiku
separa i passi (mai un passo per piatto), latenza del piano, casi `other`. Tagli alla lettura senza toccare la logica: max_tokens 2000 → ~600 (sei schede
corte bastano), schema del piano più compatto, prompt in cache (già), effort low e thinking disabled (già). Nessun modello più grande: costa tempo.

**Fase 2 — Copertura e fuzz.** Invariante di contabilità (§2.3) + test di proprietà generativo: coppie e terne a caso di casi del corpus v2 unite con
connettivi diversi («e», «poi», virgola, a capo, «;») e mutazioni «da rincoglionito» (refusi, accenti, maiuscole, emoji, punteggiatura assente = vocali).
Da 40 coppie a migliaia; ogni rosso diventa un caso `V3R-*` prima della correzione.

**Fase 3 — Chat vere.** Ale su PortoFranco + Manuel sul locale di prova. Ogni sera replay delle chat nel corpus; metriche: % messaggi multi-richiesta,
% domande poste, % «non ho capito», % «annulla» entro 1 minuto (proxy di errore). Stop alle revisioni automatiche a tappeto (ultimi giri: 1–3 difetti).

**Fase 4 — Tempi.** Solo tubatura, motore intoccabile (regola oro vale anche per il v3): dedupe ×4 e settings ×2 in un giro solo, snapshot letto per primo
e il resto (storico, proposte) in parallelo con la chiamata Haiku. Obiettivo 2–3 s per turno scritto; sotto i 2 s no (Twilio ~1 s).

**Fase 5 — Accensione a gradini.** PortoFranco (Ale) → locale di prova → Victoria di mattina con rilettura serale per una settimana → tutti.
G1–G3 verdi prima di ogni gradino; un solo cambiamento per rilascio; monitor Twilio acceso; ritorno con la chiave a `'v2'`.

## 5. Cosa NON fare
- Regole in più al modello (indicazione di Manuel del 02/11): la sicurezza sta nel motore deterministico, Haiku resta lettore.
- Revisioni automatiche all'infinito: rendimenti decrescenti; l'uso vero trova il resto.
- Toccare il motore per la latenza: il guadagno sta nella tubatura.
- Rilasciare dal worktree fermo a v223.

## 6. Da decidere con Manuel (SPEC §7)
- Menu diversi nello stesso messaggio: ammessi (proposta) o «un Menu alla volta».
- «annulla» dopo un piano: tutto il piano (proposta) o solo l'ultimo passo.
- Tetto 6 passi.
- «sì» al piano scrive gli elenchi letti da Haiku senza seconda conferma (i nomi sono già nel piano numerato).

## Nota a margine (06/11)
Alle 09:42 Ale ha mandato un media a PortoFranco (ancora su v2): risposta «Non ho capito». I media non passano dal v3; da verificare il percorso foto
(v228+) con quel messaggio prima di attribuirlo al motore.
