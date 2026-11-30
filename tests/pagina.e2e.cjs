// Test della pagina nel browser (Chromium con Playwright).
// Uso:  node tests/pagina.e2e.cjs
// Serve la cartella site/ con le stesse intestazioni di sicurezza del sito
// pubblicato (site/_headers) e verifica che tutto funzioni anche così.
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');

const SITO = path.join(__dirname, '..', 'site');
const FIX = path.join(__dirname, 'fixtures');
const TIPI = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain' };

function intestazioni() {
  const righe = fs.readFileSync(path.join(SITO, '_headers'), 'utf8').split('\n').slice(1);
  const out = {};
  for (const r of righe) {
    const m = /^\s+([A-Za-z-]+):\s*(.+)$/.exec(r);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const file = path.join(SITO, p);
  if (!file.startsWith(SITO) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404);
    res.end();
    return;
  }
  res.writeHead(200, { 'Content-Type': TIPI[path.extname(file)] || 'application/octet-stream', ...intestazioni() });
  res.end(fs.readFileSync(file));
});

const risultati = [];
async function prova(nome, fn) {
  try {
    await fn();
    risultati.push(['ok', nome]);
  } catch (e) {
    risultati.push(['NO', nome, e.message.split('\n')[0]]);
  }
}

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch();
  const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base.slice(0, -1) });
  const page = await context.newPage();
  const errori = [];
  page.on('pageerror', (e) => errori.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errori.push(m.text());
  });
  page.on('dialog', (d) => {
    errori.push('finestra di dialogo: ' + d.message());
    d.dismiss();
  });

  await page.goto(base);
  await page.waitForSelector('.foglio');
  await page.waitForLoadState('networkidle');

  // Da qui in poi registriamo ogni richiesta di rete.
  const richieste = [];
  page.on('request', (r) => richieste.push(r.method() + ' ' + r.url()));

  const testo = (sel) => page.locator(sel).first().innerText();
  const apri = async (...nomi) => {
    const prima = await page.locator('#stato').innerText();
    await page.setInputFiles('#file', nomi.map((n) => path.join(FIX, n)));
    await page.waitForFunction((p) => {
      const s = document.getElementById('stato').textContent;
      return s && s !== p && !/^Lettura/.test(s);
    }, prima);
  };
  const chiudi = async () => {
    if (await page.locator('#cmd-chiudi').isVisible()) await page.click('#cmd-chiudi');
  };

  await prova('all’apertura si vede la fattura di esempio, segnata come tale', async () => {
    assert.match(await testo('.foglio'), /Forniture Esempio S\.r\.l\./);
    assert.match(await testo('.foglio .totale-cifra'), /443,00/);
    assert.ok(await page.locator('.timbro').isVisible());
    assert.ok(await page.locator('#nota-esempio').isVisible());
    assert.ok(!(await page.locator('#cmd-chiudi').isVisible()));
  });

  await prova('fattura XML: dati, codici tradotti, rate', async () => {
    await apri('esempio.xml');
    const f = await testo('.foglio');
    assert.ok(!(await page.locator('.timbro').count()));
    assert.ok(!(await page.locator('#nota-esempio').isVisible()));
    for (const atteso of ['N. 2026/0184', 'Officina Dimostrativa S.n.c.', 'Ordinario', 'Pagamento a rate', 'Bonifico', 'IT60 X054 2811', '112,32', 'Sconto 10%', 'LOTTO: L2611A', 'Spesa accessoria', '368,72', '74,28']) {
      assert.ok(f.includes(atteso), 'manca: ' + atteso);
    }
  });

  await prova('P7M firmato: stessa fattura, firmatario mostrato, XML scaricabile', async () => {
    await chiudi();
    await apri('esempio-ber.xml.p7m');
    const f = await testo('.foglio');
    assert.match(f, /N\. 2026\/0184/);
    assert.match(f, /ROSSI MARIO/);
    assert.match(f, /non verifica la validità della firma/);
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#cmd-xml')]);
    assert.equal(dl.suggestedFilename(), 'esempio-ber.xml');
    const contenuto = fs.readFileSync(await dl.path());
    assert.deepEqual(contenuto, fs.readFileSync(path.join(FIX, 'esempio.xml')));
  });

  await prova('ZIP con più file: elenco, scelta di un documento, file saltati', async () => {
    await chiudi();
    await apri('fatture.zip');
    const righe = page.locator('.elenco-tabella tbody tr');
    assert.equal(await righe.count(), 7);
    assert.match(await testo('.ignorati'), /leggimi\.txt/);
    await righe.nth(1).locator('button').click();
    assert.match(await testo('.foglio'), /Avv\. Mario Rossi/);
    assert.match(await testo('.foglio'), /1\.068,80/);
    await righe.nth(6).locator('button').click();
    assert.match(await testo('.scheda-errore'), /non è leggibile/);
  });

  await prova('Excel: file .xlsx valido con le fatture aperte', async () => {
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#cmd-excel')]);
    assert.match(dl.suggestedFilename(), /^fatture-\d{4}-\d{2}-\d{2}\.xlsx$/);
    const b = fs.readFileSync(await dl.path());
    assert.equal(b.subarray(0, 4).toString('latin1'), 'PK\u0003\u0004');
    const M = require('../site/assets/fattura.js');
    const voci = M.elencoZip(new Uint8Array(b)).map((v) => v.nome);
    assert.ok(voci.includes('xl/worksheets/sheet3.xml'));
  });

  await prova('Copia righe: testo pronto per Excel negli appunti', async () => {
    await page.click('#cmd-copia');
    await page.waitForFunction(() => /copiate/.test(document.getElementById('stato').textContent));
    const appunti = await page.evaluate(() => navigator.clipboard.readText());
    const righe = appunti.split('\n');
    assert.match(righe[0], /^Fornitore\tPartita IVA fornitore\tNumero fattura/);
    assert.ok(appunti.includes('Guarnizione in gomma EPDM'));
    assert.ok(appunti.includes('\t112,32\t'));
    assert.ok(appunti.includes('\t12/11/2026\t'));
  });

  await prova('testo pericoloso nel file mostrato come testo, mai eseguito', async () => {
    await chiudi();
    const xml = fs
      .readFileSync(path.join(FIX, 'esempio.xml'), 'utf8')
      .replace('Spese di trasporto', '&lt;img src=x onerror="window.__attacco=1"&gt;&lt;script&gt;window.__attacco=2&lt;/script&gt;')
      .replace('<Denominazione>Forniture Esempio S.r.l.</Denominazione>', '<Denominazione>=HYPERLINK("http://esempio.invalid")</Denominazione>');
    const tmp = path.join(require('os').tmpdir(), 'attacco.xml');
    fs.writeFileSync(tmp, xml);
    const prima = await page.locator('#stato').innerText();
    await page.setInputFiles('#file', tmp);
    await page.waitForFunction((p) => document.getElementById('stato').textContent !== p && !/^Lettura/.test(document.getElementById('stato').textContent), prima);
    assert.match(await testo('.foglio'), /<img src=x onerror=/);
    assert.equal(await page.evaluate(() => window.__attacco), undefined);
    assert.equal(await page.locator('.foglio img, .foglio script').count(), 0);
    await page.click('#cmd-copia');
    await page.waitForFunction(() => /copiate/.test(document.getElementById('stato').textContent));
    const appunti = await page.evaluate(() => navigator.clipboard.readText());
    assert.ok(!/(^|\t)=HYPERLINK/m.test(appunti), 'una formula arriverebbe al foglio di calcolo');
  });

  await prova('altri tipi: semplificata, lotto, PA con allegato, ricevuta, PDF firmato, errori', async () => {
    await chiudi();
    await apri('semplificata.xml', 'lotto.xml', 'pa.xml', 'IT01234567890_00185_NS_001.xml', 'contratto.pdf.p7m', 'testo.txt', 'codifica-dichiarata-utf8-reale-1252.xml');
    const righe = page.locator('.elenco-tabella tbody tr');
    assert.equal(await righe.count(), 8);
    const vai = async (i) => {
      await righe.nth(i).locator('button').click();
      return testo('#documento');
    };
    assert.match(await vai(0), /Totale degli importi[\s\S]*67,20/);
    assert.match(await vai(2), /Nota di credito[\s\S]*Fattura collegata/);
    const pa = await vai(3);
    assert.match(pa, /Scissione dei pagamenti/);
    assert.match(pa, /CUP J11B26000010001/);
    assert.match(pa, /dettaglio-fornitura\.pdf/);
    const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('.allegati button').first().click()]);
    assert.equal(fs.readFileSync(await dl.path()).subarray(0, 5).toString('latin1'), '%PDF-');
    assert.match(await vai(4), /Ricevuta di scarto[\s\S]*Fattura duplicata/);
    assert.match(await vai(5), /Documento firmato digitalmente[\s\S]*contratto\.pdf/i);
    assert.match(await vai(6), /Formato non riconosciuto/);
    assert.match(await vai(7), /Società Agricola Perché No/);
  });

  await prova('nessuna richiesta di rete mentre si leggono i file', async () => {
    assert.deepEqual(richieste, []);
  });

  await prova('stampa: si stampa solo il documento', async () => {
    await page.emulateMedia({ media: 'print' });
    assert.ok(!(await page.locator('#comandi').isVisible()));
    assert.ok(!(await page.locator('.apertura').isVisible()));
    assert.ok(await page.locator('#documento').isVisible());
    await page.emulateMedia({ media: 'screen' });
  });

  await prova('nessun errore nella console', async () => {
    assert.deepEqual(errori, []);
  });

  // Telefono, tema scuro
  const tel = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, colorScheme: 'dark' });
  const p2 = await tel.newPage();
  await p2.goto(base);
  await p2.waitForSelector('.foglio');
  await prova('telefono: niente scorrimento orizzontale della pagina', async () => {
    await p2.setInputFiles('#file', [path.join(FIX, 'pa.xml'), path.join(FIX, 'fatture.zip')]);
    await p2.waitForSelector('.elenco-tabella');
    const l = await p2.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    assert.ok(l[0] <= l[1], 'larghezza ' + l[0] + ' > ' + l[1]);
  });
  await prova('tema scuro: sfondo scuro e testo chiaro', async () => {
    const colori = await p2.evaluate(() => [getComputedStyle(document.body).backgroundColor, getComputedStyle(document.body).color]);
    const luce = (c) => c.match(/\d+/g).slice(0, 3).reduce((a, b) => a + +b, 0);
    assert.ok(luce(colori[0]) < 150 && luce(colori[1]) > 500, colori.join(' / '));
  });

  await browser.close();
  server.close();
  for (const r of risultati) console.log(r[0] === 'ok' ? '  ok  ' : '  NO  ', r[1], r[2] ? '\n        ' + r[2] : '');
  const falliti = risultati.filter((r) => r[0] !== 'ok').length;
  console.log(`\n${risultati.length - falliti} superati, ${falliti} falliti`);
  process.exit(falliti ? 1 : 0);
})();
