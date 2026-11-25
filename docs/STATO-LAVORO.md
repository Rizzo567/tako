# Victoria — menu festivi (25/11/2026)

Richiesta: Vigilia e Natale, Pesce a sinistra e Carne a destra, 50 € ciascuno; Primi, Secondi, Contorni, Dessert vuoti; in fondo ½ litro di vino, ½ litro d’acqua, caffè e amaro.

Dati pubblicati con optimistic revision e backup privato: rev 864. Solo i due menu festivi cambiati; prezzi dei piatti non mostrati perché pricing fisso. Ogni formula ha quattro sezioni proprie. Non inseriti piatti.

Frontend: branch codex/victoria-feste-colonne, base 51ba11eb (release pubblica v251). WorkspaceMenuRenderer riconosce la coppia Menu Pesce / Menu Carne con sezioni disgiunte e le mostra in due colonne anche su mobile; dicitura in fondo. Editor resta nella vista ordinaria. Nessun backend rilasciato.

Deploy pubblico Cloudflare: 21afd0b8-c032-4efe-9b10-48fbdda53106. Rollback: wrangler rollback 5803d3f9-2ec7-4c71-854a-9868adc5294d --config deploy/cloudflare/wrangler-public.jsonc. Asset di partenza preservati da Tako-bot-vocali/release/public-menus; renderer precedente confrontato SHA-256 col live (identico), aggiunti asset della nuova build. Non ricostruire da checkout storico.

Verifiche: build statico e tsc web PASS. Browser locale Vigilia/Natale e live entrambi verificati; a 390 px colonne x=20 e x=201, scrollWidth=390, quattro sezioni per alternativa e dicitura corretta. Nessun test su dispositivo fisico. verify-menu-header-motion non eseguibile nel banco corrente: esbuild non configura loader woff2 e percorso assoluto SVG; nessuna modifica alle primitive motion.

Limiti: traduzioni delle nuove sezioni/formule non compilate; PDF non verificato a due colonne. Layout a colonne riconosciuto dai nomi italiani Menu Pesce / Menu Carne e da sectionIds disgiunti. Piatti da inserire successivamente dalla titolare. Anteprima locale fermata.
