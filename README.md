# Leggi Fattura

Visualizzatore gratuito di fatture elettroniche italiane. Apre file **XML**, file firmati **P7M** e archivi **ZIP** direttamente nel browser e mostra la fattura come un documento leggibile, con i codici tradotti in parole. Da lì si può stampare o salvare in PDF, scaricare un file Excel e copiare le righe.

I file non lasciano mai il dispositivo: la pagina non ha un server e le intestazioni di sicurezza vietano al browser qualsiasi invio di dati.

## Cosa sa fare

- Fatture tra privati (FPR12), verso la pubblica amministrazione (FPA12) e semplificate (FSM10), anche con più documenti nello stesso file.
- File P7M in tutte le varianti comuni: DER, BER a blocchi, Base64, PEM, firma di una firma. Mostra chi ha firmato e quando, ma non verifica la validità della firma.
- P7M che contengono altro (per esempio un PDF firmato): il documento si può scaricare.
- Archivi ZIP con molte fatture, comprese ricevute e notifiche del Sistema di Interscambio.
- Codifiche sbagliate, molto comuni nei file prodotti dai gestionali (per esempio un file che dichiara UTF-8 ma è scritto in Windows-1252).
- Esportazione Excel (.xlsx) su tre fogli: fatture, righe, scadenze. Importi e date sono numeri e date veri.

## Struttura

| Percorso | Contenuto |
|---|---|
| `site/` | Il sito da pubblicare, già pronto: nessuna compilazione. |
| `site/assets/fattura.js` | Il motore: legge XML, P7M e ZIP e crea il file Excel, senza librerie esterne. |
| `site/assets/app.js` | L'interfaccia della pagina. |
| `site/_headers` | Intestazioni di sicurezza per Cloudflare Pages. |
| `tests/` | Test del motore (Node) e della pagina (browser), con i file di prova. |
| `tools/genera-fixture.py` | Rigenera i file di prova derivati e la fattura di esempio. |
| `tools/anteprima.cjs` | Crea una versione in un solo file, per le anteprime. |

## Pubblicare il sito su Cloudflare Pages (gratis)

1. Crea un account gratuito su Cloudflare.
2. Nel pannello: **Workers & Pages → Crea → Pages → Collega a Git**, poi autorizza GitHub e scegli questo repository.
3. Impostazioni di compilazione:
   - Framework: **Nessuno**
   - Comando di compilazione: lascia vuoto
   - Cartella di output: `site`
4. Salva. Dopo un minuto il sito è online a un indirizzo gratuito del tipo `nome-progetto.pages.dev`.
5. Facoltativo, più avanti: in **Domini personalizzati** colleghi un dominio .it.

Ogni modifica salvata sul branch principale viene pubblicata da sola.

Se un giorno aggiungi le statistiche di Cloudflare (Web Analytics), aggiorna `site/_headers`: va permesso lo script di `static.cloudflareinsights.com` e l'invio verso `cloudflareinsights.com`. In quel caso aggiorna anche il testo sulla privacy nella pagina.

## Test

Serve Node 20 o successivo.

```sh
node --test tests/*.test.mjs   # motore: 36 test
node tests/pagina.e2e.cjs      # pagina nel browser: richiede Playwright con Chromium
```

Per rigenerare i file di prova serve anche OpenSSL: `python3 tools/genera-fixture.py`.

## Manutenzione

L'Agenzia delle Entrate aggiorna le specifiche tecniche della fattura elettronica più volte l'anno. La versione 1.10 si applica dall'11 gennaio 2027: aggiunge il regime fiscale RF21, già riconosciuto, e aggiorna i riferimenti normativi delle descrizioni. Le descrizioni dei codici in questo strumento sono in linguaggio corrente e non citano articoli di legge. Un codice nuovo non ancora in tabella non blocca nulla: viene mostrato così com'è, con un avviso.

Tutti i dati nei file di prova e nella fattura di esempio sono inventati.
