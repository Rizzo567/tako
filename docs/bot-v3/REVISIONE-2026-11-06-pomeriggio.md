# Revisione del pomeriggio 06/11 — bot v3 «è ancora migliorabile?» (v246)

Richiesta di Manuel: «revisiona tutto il motore v3 per capire se è ancora migliorabile». Quattro revisori Opus 5.5 in parallelo, poi un lotto di correzioni
(v3 e route foto: thread principale; motore v2: costruttore Opus 5.5 su file disgiunti), gate completi, rilascio v246 (edge v244, sha `754a73ba…`).

## Cosa hanno trovato (rapporti in `revisione-2026-11-06/`)
| revisore | perimetro | bloccanti | alti | medi | bassi | numeri |
|---|---|---|---|---|---|---|
| 6 `review-6-portofranco.md` | menu vero di PortoFranco, conversazioni lunghe | 8 | 13 | 9 | 4 | 319 conversazioni, 1.832 turni, 103 vocali |
| 7 `review-7-haiku.md` | Haiku 5.5 vero end-to-end + varianti del prompt | 3 | 8 | 13 | — | 155 messaggi, 352 chiamate; prompt v3: difficili ok 2 → 24 su 29 |
| 8 `review-8-ciclo.md` | piano, coda «1 di N», scadenze, annulla, stati v2, foto | 1 | 11 | 13 | 9 | 267 conversazioni, 726 messaggi |
| 9 `review-9-codice.md` | lettura statica di segment/engine/replies/route + foto v245 | 3 | 5 | 6 | 6 | latenza ≤30 ms su 328 piatti e 2000 caratteri |
| **totale** | | **15** | **37** | **41** | **19** | |

## Cosa è stato corretto (tutto in v246)
**Bloccanti 15/15.** rev6: doppione invece del prezzo («nei desserts il tiramisù a 6»), catena «A che prezzo metto…?» che perdeva piatti, «sprite»=SPRITZ scritto senza
conferma (ora «Intendi *SPRITZ*?»), «rimettila» che rendeva visibile il nascosto di un altro Menu, «la caesar salad di gamberi a 12» letto come elenco che sostituisce,
«la crostata a 5 e la panna cotta a 4» un piatto solo, «Quale X? 1. CENA 2. PRANZO» che spostava il contesto. rev7: due prezzi di opzione dello stesso Menu (uno sparito
in silenzio), PDF promesso ≠ mandato («tutti i Menu»), regole che scrivevano piatti spazzatura («Primo», «Pesce»: ora non si leggono, decide il modello). rev8:
«rimetti X» dopo il «sì» a un piano annullava tutto il piano (`recent.mixed`). rev9: emoji che spostavano i tagli («a 15» → «a 1»), foto «Cena di Natale» che riscriveva
il Menu Cena, vocale + «sì» letto dal modello che scriveva senza la conferma del v2 (`voice` nello snapshot v3).

**Alti 37/37** (2 parziali). Fra gli altri: Menu di contesto anche per prezzo/finito; omonimi sul prezzo → «Quale *Tagliata* metto a 22 €? 1. … tutti» (prima «riscrivimi
il nome intero», impossibile con 4 «Hummus»); nome letterale vince su genere/numero (VEGANA ≠ VEGAN); prezzo «0»/«senza prezzo» accettato e sottomenu a 0 € senza
domanda; piatti «Menu Completo»; «rimetti X» su un finito; «sono finiti A, B e C»; sinonimi delle portate (dolci=DESSERTS, antipasti=STARTERS…); «no, 14»/«anzi 14» sul
v3; stesso prezzo due volte non svuota la pila «annulla»; foto col piano/coda aperti (conservati, o detti se la foto scrive); «Come lo facciamo?» torna dopo un piano;
«nuovo» con la creazione aperta; domanda scavalcata rigiocata col momento giusto (mai «nel frattempo il menu è cambiato» falso); «Non ho capito» ripete la stessa
domanda; la coda buttata da «annulla» si dice; doppio «elimina il menu X» ripete la domanda; elenco doppio alla carta = «già in carta»; prezzo del piatto nuovo che il
modello metteva nel campo `price` (prompt + rete nel parser); nota falsa «non l'ho capita» sugli elenchi (un passo copre tanti pezzi quanti nomi); domande e comandi
sotto 0,8 (prompt); «quanto costa X?» col prezzo; falso conflitto fra omonimi di Menu diversi; «sì» inventato dal modello a bot libero; Menu descritto nel piano =
eseguito; «ok, togli anche X» col piano aperto = sì + resto; «nascondi il menu pranzo» descritto (mai `Menu_visible`); risposte parziali al piano («solo la 2», «tutte
tranne la 3», «la 2 no» → piano ridotto da confermare); «svuota i primi e metti A, B» a voce = un elenco che sostituisce. Parziali: «no la 2 a 9,5» (cambio di prezzo
dentro la risposta) non gestito; «la torta caprese a 6» spezzata dalla funzione dei nomi in `lib` (esce una proposta, mai una scrittura sbagliata).

**Medi ~15/41**: «menù» con accento (4 punti), «alla carta» dentro «con primi e secondi», «?» ai pezzi-domanda, soggetto della prima domanda in coda, `create_menu`
descritto, «4» alla domanda di creazione, «nei dessert», PDF delle bevande, «pizza/pinsa X», `planUnsure` tagliato a metà parola, «nel menu pranzo» da solo non è un PDF,
«svuota i contorni» e poi un contorno = si dice che lo svuota lo porta via.

**Prompt del piano (rev7)**: blocco «Prezzi, domande e conferme» aggiunto a `PLAN_RULES` (prezzo nel nome del piatto nuovo, `price` solo per piatti in carta, domande
→ `ask_info` sicure, mai `yes` senza niente in sospeso, swap unico, vocali senza punteggiatura). Prova del revisore: difficili ok 2 → 24 su 29, controlli 11/11,
latenza mediana 1,90 → 1,73 s.

**Regola nuova**: «Non trovo il piatto» dalle regole a bot libero → si chiede al modello; se nemmeno lui legge, resta la risposta delle regole.

## Non fatto (da decidere o da un prossimo giro)
- rev8 M11 (un piano sopra la coda sposta la domanda viva in fondo), rev8 M8/M9 (frasi del «Riprendo» e «1 di N» col bot non libero), rev7 M1 (omonimo esatto scelto
  fra Menu diversi), M8 (doppia conferma: piano a un passo + proposta del v2), M12 (togliere 11 piatti: una domanda per omonimo senza dire quanti mancano), M13 (v2:
  sottomenu svuotato resta pubblicato vuoto finché arrivano i prezzi), rev6 medi/bassi di sola forma.
- Scelte aperte per Manuel: «nascondi X» = togliere o segnare finito; «abbassa tutte le pinse di un euro»; gradini v3 (prova → Victoria → tutti).
- Stima dei revisori prima del lotto: 70–80% della perfezione. Dopo il lotto i banchi che la misuravano cambiano tutti (rev9 12/12, rev8 bloccante+alti, rev6
  sonde riprodotte nelle prove nuove); la misura vera è un altro giro con Haiku vero, da fare.

## Prove
tests/bot-v3 988/988 (nuove: `revisione-0611.test.ts` 27 casi; banchi `_rev6…9` saltano senza env), tests/bot-v2 1101/1101 (nuove: `revisione-0611.test.ts` 24),
replay reale, tsc, lazy-boot. Aspettative cambiate: V3R-46/121/122 (domanda a numeri sul prezzo), REV-21c (contesto del Menu Cena detto nel messaggio prima),
`find-dish-inner` (testo della domanda), `_rev9-codice` (comportamento vecchio: solo con REV9_RUN).
