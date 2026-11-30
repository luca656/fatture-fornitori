// Crea una versione in un solo file della pagina, per l'anteprima privata su claude.ai.
// Uso:  node tools/anteprima.cjs [percorso-di-uscita]
// Il sito vero resta in site/: questo file serve solo per provarlo.
const fs = require('fs');
const path = require('path');

const SITO = path.join(__dirname, '..', 'site');
const uscita = process.argv[2] || path.join(__dirname, '..', 'anteprima', 'leggi-fattura.html');

const html = fs.readFileSync(path.join(SITO, 'index.html'), 'utf8');
let css = fs.readFileSync(path.join(SITO, 'assets', 'stile.css'), 'utf8');
css = css.replace(/url\('fonts\/([^']+)'\)/g, (_, f) => 'url(data:font/woff2;base64,' + fs.readFileSync(path.join(SITO, 'assets', 'fonts', f)).toString('base64') + ')');

const corpo = /<body[^>]*>([\s\S]*)<\/body>/i.exec(html)[1];
const script = [...corpo.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
const senzaScript = corpo.replace(/\s*<script src="[^"]+"><\/script>/g, '').trim();
const inline = (codice) => '<script>\n' + codice.replace(/<\/script/gi, '<\\/script') + '\n</script>';

const parti = [
  '<title>Leggi Fattura</title>',
  '<meta name="claude:viewport-fit-sides" content="cover">',
  '<style>\n' + css + '\n</style>',
  senzaScript,
  inline('self.LEGGI_FATTURA_ANTEPRIMA = true;'),
  ...script.map((s) => inline(fs.readFileSync(path.join(SITO, s), 'utf8')))
];
fs.mkdirSync(path.dirname(uscita), { recursive: true });
fs.writeFileSync(uscita, parti.join('\n') + '\n');
console.log('Anteprima scritta in ' + uscita + ' (' + Math.round(fs.statSync(uscita).size / 1024) + ' kB)');
