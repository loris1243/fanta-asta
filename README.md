# FantAsta

Applicazione web per organizzare una lega di fantacalcio: gestione partecipanti e rose, aste live, listone giocatori e obiettivi.

## Funzionalità

- **Utenti:** accesso, consultazione della rosa, listone con filtri, gestione degli obiettivi e partecipazione alle aste.
- **Amministratori:** gestione dei partecipanti e delle rose, importazione CSV delle rose, configurazione della lega, importazione Excel del listone, anagrafica delle squadre di Serie A ed esportazione delle rose.
- **Aste:** aste live e modalità demo, con rose e transazioni demo separate da quelle reali.
- **FantaAwards:** gestione e votazione dei premi della lega.

Negli scambi tra squadre, ogni giocatore mantiene il proprio costo d'acquisto e i budget residui non cambiano.

## Requisiti

- Node.js `>=20.9.0`
- npm
- Un progetto Supabase configurato con lo schema e le policy richieste dall'applicazione

## Configurazione locale

1. Installa le dipendenze:

   ```bash
   npm ci
   ```

2. Crea `.env.local` nella root del progetto e inserisci le credenziali del tuo progetto Supabase:

   ```dotenv
   NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<publishable-key>
   SUPABASE_SECRET_KEY=<secret-key>
   ```

   `SUPABASE_SECRET_KEY` è usata solo dal server: non rinominarla con il prefisso `NEXT_PUBLIC_` e non inserirla nel codice o in file versionati.

3. Avvia l'applicazione in sviluppo:

   ```bash
   npm run dev
   ```

   Apri [http://localhost:3000](http://localhost:3000).

## Database Supabase

Il repository **non contiene uno script completo per creare da zero lo schema del database**. L'istanza Supabase deve avere già le tabelle, le funzioni, gli utenti e le policy richieste dall'applicazione. Gli script in `db/` sono modifiche incrementali da eseguire nel SQL Editor di Supabase:

| Script | Scopo |
| --- | --- |
| `db/demo_mode.sql` | Aggiunge il supporto alle aste demo e crea le relative tabelle. |
| `db/place_bid.sql` | Installa la funzione atomica per le offerte; eseguirlo dopo `db/demo_mode.sql`. |
| `db/disable_users.sql` | Aggiunge il campo per disabilitare i partecipanti. |
| `db/add_players_pgv.sql` | Aggiunge `players.pgv`, le partite giocate a voto importate dal listone. |
| `db/release_notes.sql` | Crea la tabella e le policy per ricordare le novità già lette da ogni utente. |
| `db/import_team_roster.sql` | Installa la funzione atomica per sostituire una rosa importata e aggiornare il budget. |
| `db/release_players.sql` | Configura i rimborsi e installa la funzione atomica per gli svincoli. |

Esegui gli script necessari una sola volta per ogni database (o ambiente). In particolare, applica `db/add_players_pgv.sql` prima di importare un listone che include la colonna `PGv`.

## Importazione rose CSV

Gli amministratori possono avviare l’importazione dal pulsante nella card della squadra in **Squadre Lega**. Il CSV deve essere separato da punto e virgola e contenere le colonne `Ruolo`, `Nome`, `Squadra` e `Costo d'acquisto`. L’importazione sostituisce integralmente la rosa della squadra selezionata e ricalcola il budget residuo dal budget iniziale meno il costo totale importato. I giocatori devono esistere nel listone, non essere duplicati e non appartenere a un’altra squadra.

Prima di usare la funzione, esegui `db/import_team_roster.sql` nel SQL Editor di Supabase. Lo script richiede anche il refresh dello schema cache di PostgREST; se la funzione era già stata creata senza essere rilevata, esegui `notify pgrst, 'reload schema';` nel SQL Editor.

## Svincoli

Applica `db/release_players.sql` prima di utilizzare gli svincoli o modificare le impostazioni. L'amministratore verifica manualmente la sessione e seleziona il tipo:

- **Fuori sessione:** il rimpiazzo, libero e dello stesso ruolo, è obbligatorio e mantiene il costo del giocatore svincolato; il budget non cambia.
- **Asta di riparazione:** si libera il giocatore e si riceve il rimborso; il rimpiazzo si acquista all'asta. In configurazione lega si impostano separatamente per giocatori in lista e fuori lista percentuale, arrotondamento e minimo. I valori iniziali sono 50%, per difetto e minimo 1 FM per entrambi.

## Novità delle release

Al primo accesso dopo una release, gli utenti vedono un modal con le novità. La conferma **Ho letto** viene salvata per account e release, quindi non viene riproposta allo stesso utente su un altro dispositivo. Applica `db/release_notes.sql` per creare la tabella dei read receipt.

Il contenuto è versionato in `src/lib/releaseNotes.ts`: per ogni release aggiorna l'ID, la data, il titolo e l'elenco delle novità. L'ID deve essere diverso da quelli delle release precedenti affinché il modal venga mostrato di nuovo.

## Comandi disponibili

```bash
npm run dev     # server di sviluppo
npm run lint    # ESLint
npm run build   # build di produzione
npm run start   # avvia la build di produzione
node --test tests/release-rules.test.mjs # verifica le regole degli svincoli
```

Non è configurato uno script di test nel `package.json`.

## Note per il deploy

- Configura le tre variabili d'ambiente sopra indicate anche nell'ambiente di hosting.
- Applica gli script SQL richiesti al database Supabase di destinazione.
- Mantieni la chiave segreta Supabase solo tra le variabili server-side.
