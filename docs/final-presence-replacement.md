# Caricamenti presenze: modalità e sostituzione del definitivo

La modalità impostata dall’amministratore rende visibile una sola scheda. In modalità settimanale compare la scheda delle presenze settimanali; in modalità definitivo compare solo quella mensile. Nei periodi chiusi e durante il controllo del calendario entrambe restano nascoste, con un messaggio di stato.

Il primo definitivo e la sua eventuale sostituzione sono comandi distinti. Dopo il primo invio il comando iniziale viene disabilitato e compare “Sostituisci foglio definitivo”. La sostituzione:
- è disponibile solo mentre la modalità definitivo è attiva;
- deve concludersi entro le 23:59:59 dell’ultimo giorno del mese di riferimento, ora Europe/Rome;
- mantiene stage=final e collega il precedente tramite replaces;
- conserva il precedente e crea un nuovo documento da verificare;
- è protetta da un controllo sul destinatario, sul mese e sull’ultima versione e da un lock sulle scritture concorrenti;
- viene controllata nuovamente al salvataggio, anche per gli invii delegati.

Il calendario esistente può aprire il primo invio del mese precedente il giorno 1. Questa apertura non prolunga il termine delle sostituzioni.

Verifiche:
- node --test tests/final-presence-mode.test.mjs tests/final-presence-selection.test.mjs
- tests/final-presence-replacement.sql: fixture transazionali per primo invio, sostituzione, duplicati, versione superata e scadenza.
- tests/colleague-final-replacement.sql: primo invio e sostituzione confermata per un collega.
I test SQL terminano con ROLLBACK e non spostano documenti reali.
