# Anteprima approvata sfondo v2 — 26/11

Manuel approva sfondo-victoria-natale-imagegen-v2.png e richiede anteprima PDF con piatti Vigilia. Script ora usa v2; PDF in output/pdf/anteprima-imagegen-v2/victoria-vigilia-2026.pdf, PNG verificato visivamente. Dati riletti in produzione rev908, tutti16piatti presenti nel testo del PDF, prezzi50/50/25 e bibita inclusa. Una pagina A4. Solo anteprima locale, nessun deploy o invio WhatsApp.

---
# Sfondo imagegen — anteprima 26/11

Richiesta successiva di Manuel: generare uno sfondo con il motore immagini, conservando lo stile Victoria e inserendo ghirlande/immagini natalizie. Eseguito image_gen integrato sul modello originale, logo e cornice blu mantenuti; sfondo salvato in design/victoria-natale-20261126/sfondo-victoria-natale-imagegen.png, note/prompt in GENERAZIONE.md.

Script PDF ora usa lo sfondo generato senza aggiungere decorazioni manuali. Anteprima Vigilia con i16piatti e Natale vuoto in output/pdf/anteprima-imagegen. PDF Vigilia renderizzato e ispezionato, testo estratto conserva tutti16piatti, una pagina A4. Questa nuova variante è SOLO LOCALE/ANTEPRIMA: nessun deploy né scrittura menu effettuati in questo passaggio; sito e bot restano allo stato descritto sotto.

---
# Victoria — correzione grafica PDF 26/11

Manuel rifiuta completamente la prima impaginazione natalizia verde. Nuova versione basata sull’immagine del modello reale Menu Cena (stessa cornice blu e logo), Playfair Regular/Bold/Black con compressione86% e palette identica (#033266/#0b1f78, gigli #f4c21f). Titolo Menu della Vigilia, dettagli natalizi laterali al logo, Pesce/Carne affiancati, Bimbi sotto. Tutti16piatti di Luisa verificati nel testo estratto, una pagina A4. Nessuna modifica ai piatti.

Sostituiti i due PDF natalizi negli stessi percorsi pubblici. Eliminati i vecchi preview locali e le copie standard come-in-chat. I PDF normali di riferimento preservati. Script scripts/victoria-festive-pdf.py ora usa soltanto la grafica Victoria; background locale output/pdf/assets/victoria-menu-cena-modello.jpg da /uploads/528e263c-634e-4695-9632-6c5cc6a3302f/NO-P9tCivLvoSPPP.jpg.

Deploy pubblico 0c1d4787-9642-4fa7-bbf0-715cb73af0ea; PDF online confrontato byte per byte con quello renderizzato: identico.

Questa correzione riguarda il PDF pubblico/anteprima. L’allegato dinamico WhatsApp non è stato modificato e continua a usare il generatore standard finché non si integra il layout nel backend. Non dichiarare che il bot invia già questa grafica festiva. Natale resta senza piatti finché Manuel non conferma la copia.

---
# Victoria — aggiornamento 26/11/2026

Due audio di Luisa letti dalla chat personale di Manuel tramite Computer Use: 13:10 (33 s), 13:14 (10 s), salvati da UI WhatsApp. Trascrizione locale whisper small e large-v3-turbo. Non sono turni inviati al bot, quindi non dimostrano da soli un fallimento del bot. Richieste accertate dal contesto: Bimbi 25 € con bibita, scritte più grandi e zoom, sfondo natalizio per stampare Vigilia/Natale per clienti senza smartphone.

Dati produzione: lettura rev 897, pubblicazione rev 899. Vigilia conteneva 16 piatti in 14 sezioni importate nuove, scollegate dalle vecchie formule; eliminate solo le otto sezioni scaffold vuote, rinominate e collegate le sezioni vere alle alternative Pesce/Carne/Bimbi, stessi 16 oggetti piatto invariati. Bimbi 25 € e nota Una bibita inclusa anche nel menu Natale. Bevande alcoliche esplicitamente riservate alle due formule adulti. Natale senza piatti: domanda asincrona a Manuel se copiare dalla Vigilia ancora senza risposta; NON copiati.

Frontend: supporto terza formula Bimbi sotto le due colonne; testi dei piatti a 20 px per Victoria e minuscolo nei festivi, intestazioni 16 px; tolto maximum-scale=1/user-scalable=no dal menu pubblico. Link Apri menu da stampare per i due menu festivi di Victoria. Nessun backend/bot rilasciato.

PDF A4 singola pagina, bordi natalizi vettoriali, nomi/prezzi verificati: output/pdf/victoria-vigilia-2026.pdf e victoria-natale-2026.pdf; script scripts/victoria-festive-pdf.py, input snapshot privato fuori Git. Vigilia ha i 16 piatti; Natale riporta Piatti in definizione. Copie statiche della rev 899, NON PDF dinamici: rigenerare a nuove modifiche dei piatti. Le route PDF backend esistenti non sono state cambiate; il nuovo link pubblico serve i PDF natalizi dedicati.

Deploy pubblico e2a39d7a-d120-4b3c-934d-8a908abcfd48, precedente 21afd0b8-c032-4efe-9b10-48fbdda53106. Rollback con wrangler rollback della versione precedente (non cambia i dati rev899).

Verifiche: build statico e tsc PASS. Browser locale mobile 390 px: 16 righe, due colonne, Bimbi25/bibita, nessun overflow, font20; browser live: 16 righe, nota Bimbi e link PDF, meta viewport senza blocco zoom. Pinch su dispositivo fisico non provato. PDF renderizzati e ispezionati, testo estratto contiene tutti i 16 piatti; entrambi i file online hanno stesso SHA256 dei file verificati. Nessun messaggio inviato a Luisa. Preview locale fermata.

Priorità proposte per il bot (non implementate): alternative/prezzi/inclusi come dati canonici, aggancio alle sezioni esistenti invece di duplicarle, conferma mirata sul menu destinatario, comandi naturali a più intenti con riepilogo unico, PDF sempre dalla stessa revisione pubblicata con tema natalizio selezionabile. Servono prove sul codice attuale prima di dichiararle tutte funzionalità mancanti.

---
## Stato precedente del 25/11


Richiesta: Vigilia e Natale, Pesce a sinistra e Carne a destra, 50 € ciascuno; Primi, Secondi, Contorni, Dessert vuoti; in fondo ½ litro di vino, ½ litro d’acqua, caffè e amaro.

Dati pubblicati con optimistic revision e backup privato: rev 864. Solo i due menu festivi cambiati; prezzi dei piatti non mostrati perché pricing fisso. Ogni formula ha quattro sezioni proprie. Non inseriti piatti.

Frontend: branch codex/victoria-feste-colonne, base 51ba11eb (release pubblica v251). WorkspaceMenuRenderer riconosce la coppia Menu Pesce / Menu Carne con sezioni disgiunte e le mostra in due colonne anche su mobile; dicitura in fondo. Editor resta nella vista ordinaria. Nessun backend rilasciato.

Deploy pubblico Cloudflare: 21afd0b8-c032-4efe-9b10-48fbdda53106. Rollback: wrangler rollback 5803d3f9-2ec7-4c71-854a-9868adc5294d --config deploy/cloudflare/wrangler-public.jsonc. Asset di partenza preservati da Tako-bot-vocali/release/public-menus; renderer precedente confrontato SHA-256 col live (identico), aggiunti asset della nuova build. Non ricostruire da checkout storico.

Verifiche: build statico e tsc web PASS. Browser locale Vigilia/Natale e live entrambi verificati; a 390 px colonne x=20 e x=201, scrollWidth=390, quattro sezioni per alternativa e dicitura corretta. Nessun test su dispositivo fisico. verify-menu-header-motion non eseguibile nel banco corrente: esbuild non configura loader woff2 e percorso assoluto SVG; nessuna modifica alle primitive motion.

Limiti: traduzioni delle nuove sezioni/formule non compilate; PDF non verificato a due colonne. Layout a colonne riconosciuto dai nomi italiani Menu Pesce / Menu Carne e da sectionIds disgiunti. Piatti da inserire successivamente dalla titolare. Anteprima locale fermata.
