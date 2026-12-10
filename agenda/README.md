# Agenda

Agenda personale con calendario, da installare sul telefono come app (app web installabile).

- Gli impegni restano salvati solo sul telefono (memoria del browser): nessun server, nessun account.
- Funziona anche senza internet dopo la prima apertura (`sw.js`).
- Backup: pulsanti «Salva backup» e «Ripristina backup» in fondo alla pagina (file `.json`).

## File

- `index.html`: tutta l'app.
- `manifest.webmanifest`, `icons/`: nome, colori e icona per l'installazione.
- `sw.js`: copia locale dei file per l'uso offline. Se modifichi un file, aumenta `VERSIONE` in `sw.js`.
- `fonts/`: caratteri Fraunces e Instrument Sans (SIL Open Font License).

## Pubblicazione

È un sito statico: basta servire la cartella `agenda/` in HTTPS (per esempio con GitHub Pages o Cloudflare Pages),
senza comandi di compilazione.
