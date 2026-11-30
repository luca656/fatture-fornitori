// Test del motore di lettura. Si eseguono con:  node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { deflateRawSync } from 'node:zlib';

const require = createRequire(import.meta.url);
const M = require('../site/assets/fattura.js');

const fix = (nome) => new Uint8Array(readFileSync(new URL('./fixtures/' + nome, import.meta.url)));
const apri = (nome) => M.apri(nome, fix(nome));
// Il modello senza le funzioni (gli allegati hanno un metodo `leggi`), per i confronti.
const piatto = (x) => JSON.parse(JSON.stringify(x));

test('fattura ordinaria: tutti i dati principali', async () => {
  const { elementi, ignorati } = await apri('esempio.xml');
  assert.equal(elementi.length, 1);
  assert.equal(ignorati.length, 0);
  const el = elementi[0];
  assert.equal(el.genere, 'fattura');
  assert.equal(el.nome, 'esempio.xml');
  assert.equal(el.firma, null);
  assert.deepEqual(el.avvisi, []);
  const f = el.fattura;
  const d = el.documento;
  assert.equal(f.versione, 'FPR12');
  assert.equal(f.semplificata, false);
  assert.equal(f.cedente.nome, 'Forniture Esempio S.r.l.');
  assert.deepEqual(f.cedente.idFiscale, { paese: 'IT', codice: '01234567890' });
  assert.equal(f.cedente.regimeFiscale, 'RF01');
  assert.deepEqual(f.cedente.sede, { indirizzo: "Via dell'Esempio", civico: '12', cap: '20100', comune: 'Milano', provincia: 'MI', nazione: 'IT' });
  assert.deepEqual(f.cedente.rea, { ufficio: 'MI', numero: '1234567', capitale: '10000.00', socioUnico: 'SM', liquidazione: 'LN' });
  assert.equal(f.cedente.email, 'amministrazione@forniture-esempio.example');
  assert.equal(f.cessionario.nome, 'Officina Dimostrativa S.n.c.');
  assert.equal(f.cessionario.sede.comune, 'Torino');
  assert.equal(f.trasmissione.codiceDestinatario, 'ABC1234');
  assert.equal(f.trasmissione.progressivo, '00184');
  assert.equal(d.tipoDocumento, 'TD01');
  assert.equal(d.numero, '2026/0184');
  assert.equal(d.data, '2026-11-12');
  assert.equal(d.divisa, 'EUR');
  assert.deepEqual(d.causali, ['Fornitura di materiali come da vostro ordine n. 47 del 30/10/2026.']);
  assert.equal(d.righe.length, 5);
  assert.deepEqual(d.righe[0].codici, [{ tipo: 'INTERNO', valore: 'VT-0812' }]);
  assert.equal(d.righe[0].quantita, '6.00');
  assert.equal(d.righe[0].prezzoUnitario, '14.50');
  assert.equal(d.righe[0].prezzoTotale, '87.00');
  assert.deepEqual(d.righe[1].sconti, [{ tipo: 'SC', percentuale: '10.00', importo: '' }]);
  assert.deepEqual(d.righe[1].altriDati, [{ tipo: 'LOTTO', testo: 'L2611A', numero: '', data: '' }]);
  assert.equal(d.righe[4].tipoCessione, 'AC');
  assert.equal(d.riepiloghi.length, 2);
  assert.equal(d.riepiloghi[0].esigibilita, 'I');
  assert.equal(d.riepiloghi[0].speseAccessorie, '15.00');
  assert.deepEqual(d.riferimenti.ordini, [{ linee: [], id: '47', data: '2026-10-30', voce: '', commessa: '', cup: '', cig: '' }]);
  assert.deepEqual(d.ddt, [{ numero: '312', data: '2026-11-10', linee: [] }]);
  assert.equal(d.pagamenti.length, 1);
  assert.equal(d.pagamenti[0].condizioni, 'TP01');
  assert.equal(d.pagamenti[0].rate.length, 2);
  assert.equal(d.pagamenti[0].rate[0].iban, 'IT60X0542811101000000123456');
  assert.equal(d.pagamenti[0].rate[1].scadenza, '2027-01-12');
  assert.deepEqual(d.totali, {
    imponibile: '368.72',
    imposta: '74.28',
    documento: '443.00',
    documentoCalcolato: false,
    daPagare: '443.00',
    ritenute: '',
    casse: ''
  });
  assert.equal(d.primaScadenza, '2026-12-12');
});

test('i conti della fattura di esempio tornano', async () => {
  const d = (await apri('esempio.xml')).elementi[0].documento;
  assert.equal(M.somma(d.righe.map((r) => r.prezzoTotale)), d.totali.imponibile);
  assert.equal(M.somma([d.totali.imponibile, d.totali.imposta]), d.totali.documento);
});

for (const nome of ['esempio.xml.p7m', 'esempio-ber.xml.p7m', 'esempio-base64.xml.p7m', 'esempio-pem.xml.p7m']) {
  test('file firmato ' + nome + ': stesso contenuto dell\'XML e firmatario letto', async () => {
    const originale = (await apri('esempio.xml')).elementi[0];
    const { elementi } = await apri(nome);
    assert.equal(elementi.length, 1);
    const el = elementi[0];
    assert.equal(el.genere, 'fattura');
    assert.equal(el.nome, nome.replace(/\.p7m$/, ''));
    assert.deepEqual(piatto(el.fattura), piatto(originale.fattura));
    assert.equal(el.firma.tipo, 'CAdES');
    assert.equal(el.firma.firmatari.length, 1);
    assert.equal(el.firma.firmatari[0].nome, 'ROSSI MARIO');
    assert.equal(el.firma.firmatari[0].organizzazione, 'Forniture Esempio S.r.l.');
    assert.match(el.firma.firmatari[0].dataFirma, /^20\d\d-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
    assert.deepEqual(el.avvisi, []);
  });
}

test('contenuto estratto dal P7M identico byte per byte, anche a blocchi', () => {
  const xml = fix('esempio.xml');
  for (const nome of ['esempio.xml.p7m', 'esempio-ber.xml.p7m']) {
    assert.deepEqual(Buffer.from(M.estraiDaP7m(fix(nome)).contenuto), Buffer.from(xml), nome);
  }
  assert.deepEqual(Buffer.from(M.estraiDaP7m(fix('pa-ber.xml.p7m')).contenuto), Buffer.from(fix('pa.xml')));
});

test('firma di una firma: due firmatari, stessa fattura', async () => {
  const originale = (await apri('esempio.xml')).elementi[0];
  const { elementi } = await apri('esempio-doppia.xml.p7m.p7m');
  assert.equal(elementi.length, 1);
  assert.equal(elementi[0].nome, 'esempio-doppia.xml');
  assert.deepEqual(piatto(elementi[0].fattura), piatto(originale.fattura));
  assert.deepEqual(
    elementi[0].firma.firmatari.map((x) => x.nome),
    ['VERDI ANNA', 'ROSSI MARIO']
  );
});

test('P7M che contiene un PDF: il documento viene estratto', async () => {
  const { elementi } = await apri('contratto.pdf.p7m');
  assert.equal(elementi.length, 1);
  const el = elementi[0];
  assert.equal(el.genere, 'documento');
  assert.equal(el.nome, 'contratto.pdf');
  assert.equal(el.tipoMime, 'application/pdf');
  assert.equal(Buffer.from(el.bytes.subarray(0, 5)).toString('latin1'), '%PDF-');
  assert.equal(Buffer.from(el.bytes.subarray(el.bytes.length - 6)).toString('latin1'), '%%EOF\n');
  assert.equal(el.firma.firmatari[0].nome, 'ROSSI MARIO');
});

test('firma separata e busta troncata: errore chiaro, nessuna eccezione', async () => {
  const separata = (await apri('firma-separata.p7s')).elementi;
  assert.equal(separata.length, 1);
  assert.equal(separata[0].genere, 'errore');
  assert.match(separata[0].messaggio, /solo la firma/);
  const troncata = (await apri('rotto-troncato.xml.p7m')).elementi;
  assert.equal(troncata.length, 1);
  assert.equal(troncata[0].genere, 'errore');
  assert.match(troncata[0].messaggio, /non è leggibile/);
});

test('busta non standard: il contenuto viene recuperato con un avviso', async () => {
  // Una busta con la lunghezza sbagliata nell'intestazione, ma con l'XML intero dentro.
  const der = fix('esempio.xml.p7m').slice();
  der[2] = 0xff;
  der[3] = 0xff;
  const { elementi } = await M.apri('strana.xml.p7m', der);
  assert.equal(elementi.length, 1);
  assert.equal(elementi[0].genere, 'fattura');
  assert.equal(elementi[0].documento.numero, '2026/0184');
  assert.match(elementi[0].avvisi.join(' '), /recuperato in modo approssimativo/);
});

test('fattura verso la pubblica amministrazione, con allegato', async () => {
  const { elementi } = await apri('pa.xml');
  assert.equal(elementi.length, 1);
  const { fattura: f, documento: d } = elementi[0];
  assert.equal(f.versione, 'FPA12');
  assert.equal(f.cessionario.nome, 'Comune di Esempio');
  assert.equal(f.cessionario.idFiscale, null);
  assert.equal(f.cessionario.codiceFiscale, '80000000000');
  assert.equal(f.terzoIntermediario.nome, 'Servizi Contabili Esempio S.r.l.');
  assert.equal(f.soggettoEmittente, 'TZ');
  assert.equal(f.cedente.riferimentoAmministrazione, 'FORN-0042');
  assert.deepEqual(d.riferimenti.ordini[0], { linee: ['1'], id: 'DET-2026-118', data: '2026-10-15', voce: '', commessa: '', cup: 'J11B26000010001', cig: 'Z1234567AB' });
  assert.equal(d.riepiloghi[0].esigibilita, 'S');
  assert.equal(d.righe[0].periodoDa, '2026-11-01');
  assert.equal(d.righe[0].periodoA, '2026-11-30');
  assert.equal(d.pagamenti[0].rate[0].giorni, '30');
  assert.equal(d.totali.documento, '1098.00');
  assert.equal(d.totali.daPagare, '900.00');
  assert.equal(d.allegati.length, 1);
  const a = d.allegati[0];
  assert.equal(a.nome, 'dettaglio-fornitura.pdf');
  assert.equal(a.formato, 'PDF');
  const bytes = a.leggi();
  assert.equal(a.dimensione, bytes.length);
  assert.equal(Buffer.from(bytes.subarray(0, 5)).toString('latin1'), '%PDF-');
  assert.equal(Buffer.from(bytes.subarray(bytes.length - 6)).toString('latin1'), '%%EOF\n');
});

test('parcella con ritenuta e cassa previdenziale', async () => {
  const { fattura: f, documento: d } = (await apri('parcella.xml')).elementi[0];
  assert.equal(f.cedente.nome, 'Avv. Mario Rossi');
  assert.deepEqual(f.cedente.albo, { nome: 'Ordine degli Avvocati di Roma', provincia: 'RM', numero: 'A12345', data: '2010-01-15' });
  assert.equal(f.trasmissione.pecDestinatario, 'officina.dimostrativa@pec.example');
  assert.equal(d.tipoDocumento, 'TD06');
  assert.deepEqual(d.ritenute, [{ tipo: 'RT01', importo: '200.00', aliquota: '20.00', causale: 'A' }]);
  assert.equal(d.casse.length, 1);
  assert.equal(d.casse[0].tipo, 'TC01');
  assert.equal(d.casse[0].importo, '40.00');
  assert.equal(d.righe[0].ritenuta, 'SI');
  assert.equal(d.totali.documento, '1268.80');
  assert.equal(d.totali.ritenute, '200.00');
  assert.equal(d.totali.casse, '40.00');
  assert.equal(d.totali.daPagare, '1068.80');
  // totale documento meno ritenuta = netto da pagare
  assert.equal(M.somma([d.totali.documento, '-' + d.totali.ritenute]), d.totali.daPagare);
});

test('regime forfettario: natura, bollo, IBAN ripulito dagli spazi', async () => {
  const { fattura: f, documento: d } = (await apri('forfettario.xml')).elementi[0];
  assert.equal(f.cedente.regimeFiscale, 'RF19');
  assert.equal(M.etichetta(M.tabelle.regimeFiscale, 'RF19'), 'Regime forfettario');
  assert.deepEqual(d.bollo, { virtuale: 'SI', importo: '2.00' });
  assert.equal(d.righe[0].natura, 'N2.2');
  assert.equal(d.riepiloghi[0].natura, 'N2.2');
  assert.match(d.riepiloghi[0].riferimentoNormativo, /regime forfettario/);
  assert.equal(d.pagamenti[0].rate[0].iban, 'IT60X0542811101000000123456');
  assert.equal(d.totali.imposta, '0.00');
});

test('fattura semplificata', async () => {
  const { elementi } = await apri('semplificata.xml');
  assert.equal(elementi.length, 1);
  const { fattura: f, documento: d } = elementi[0];
  assert.equal(f.semplificata, true);
  assert.equal(f.versione, 'FSM10');
  assert.equal(f.cedente.nome, 'Trattoria Esempio S.a.s.');
  assert.deepEqual(f.cedente.idFiscale, { paese: 'IT', codice: '22233344455' });
  assert.equal(f.cedente.sede.civico, '21');
  assert.equal(f.cessionario.nome, 'Officina Dimostrativa S.n.c.');
  assert.deepEqual(f.cessionario.idFiscale, { paese: 'IT', codice: '09876543210' });
  assert.equal(f.cessionario.sede.comune, 'Torino');
  assert.equal(d.semplificata, true);
  assert.equal(d.tipoDocumento, 'TD07');
  assert.deepEqual(
    d.righe.map((r) => [r.descrizione, r.importo, r.imposta, r.aliquota]),
    [
      ['Pranzo di lavoro, 2 coperti', '55.00', '5.00', ''],
      ['Bevande', '12.20', '', '22.00']
    ]
  );
  assert.equal(d.totali.documento, '67.20');
  assert.equal(d.totali.documentoCalcolato, true);
  assert.deepEqual(elementi[0].avvisi, []);
});

test('lotto: due documenti nello stesso file', async () => {
  const { elementi } = await apri('lotto.xml');
  assert.equal(elementi.length, 2);
  assert.deepEqual(
    elementi.map((e) => [e.indice, e.quanti, e.documento.tipoDocumento, e.documento.numero]),
    [
      [0, 2, 'TD01', '10'],
      [1, 2, 'TD04', 'NC-3']
    ]
  );
  assert.equal(elementi[0].fattura, elementi[1].fattura);
  assert.equal(elementi[0].documento.righe[0].descrizione, 'Cerniere regolabili & accessori <serie A>');
  assert.equal(elementi[0].documento.totali.documento, '122.00');
  assert.equal(elementi[0].documento.totali.documentoCalcolato, true);
  assert.deepEqual(elementi[1].documento.causali, ['Reso parziale: 5 cerniere <serie A> difettose.', 'Rif. fattura n. 10 del 02/10/2026.']);
  assert.equal(elementi[1].documento.riferimenti.fattureCollegate[0].id, '10');
  assert.equal(elementi[1].documento.totali.documentoCalcolato, false);
});

for (const [nome, conEuro] of [
  ['codifica-latin1.xml', false],
  ['codifica-dichiarata-utf8-reale-1252.xml', true],
  ['codifica-dichiarata-latin1-reale-utf8.xml', true],
  ['codifica-utf8-bom.xml', true],
  ['codifica-utf16.xml', true]
]) {
  test('lettere accentate lette bene: ' + nome, async () => {
    const { elementi } = await apri(nome);
    assert.equal(elementi.length, 1);
    assert.equal(elementi[0].genere, 'fattura');
    const { fattura: f, documento: d } = elementi[0];
    assert.equal(f.cedente.nome, 'Società Agricola Perché No S.s.');
    assert.equal(f.cedente.sede.indirizzo, 'Località Cà di Sotto 4');
    assert.equal(d.righe[0].descrizione, 'Caffè tostato in grani, qualità arabica');
    assert.equal(d.causali[0], conEuro ? 'Caffè, tè e più qualità a 18 €/kg: già consegnati.' : 'Caffè, tè e più qualità: già consegnati.');
  });
}

test('archivio ZIP: fatture, ricevute, file rovinati e file ignorati', async () => {
  const { elementi, ignorati } = await apri('fatture.zip');
  assert.deepEqual(
    elementi.map((e) => [e.genere, e.nome]),
    [
      ['fattura', 'esempio.xml'],
      ['fattura', 'novembre/parcella.xml'],
      ['fattura', 'novembre/esempio.xml'],
      ['fattura', 'novembre/lotto.xml'],
      ['fattura', 'novembre/lotto.xml'],
      ['notifica', 'ricevute/IT01234567890_00184_RC_001.xml'],
      ['errore', 'rotto.xml']
    ]
  );
  assert.ok(elementi.every((e) => e.archivio === 'fatture.zip'));
  assert.equal(elementi[2].firma.firmatari[0].nome, 'ROSSI MARIO');
  assert.deepEqual(
    ignorati.map((i) => i.nome),
    ['leggimi.txt', 'copia-di-cortesia.pdf']
  );
  const originale = (await apri('esempio.xml')).elementi[0];
  assert.deepEqual(piatto(elementi[0].fattura), piatto(originale.fattura));
});

test('ZIP: un file che dichiara una dimensione falsa viene fermato', async () => {
  // 50 MB di spazi compressi in pochi kB, con la dimensione dichiarata ritoccata a 100 byte.
  const dati = deflateRawSync(Buffer.alloc(50 * 1024 * 1024, 0x20));
  const zip = M.creaZip([{ nome: 'grande.xml', dati: new Uint8Array(dati) }]);
  const dv = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const centrale = 30 + 'grande.xml'.length + dati.length;
  assert.equal(dv.getUint32(centrale, true), 0x02014b50);
  dv.setUint16(8, 8, true); // metodo "deflate" nell'intestazione locale
  dv.setUint16(centrale + 10, 8, true); // e nell'indice
  dv.setUint32(centrale + 24, 100, true); // dimensione dichiarata: 100 byte
  const { elementi } = await M.apri('bomba.zip', zip);
  assert.equal(elementi.length, 1);
  assert.equal(elementi[0].genere, 'errore');
  assert.match(elementi[0].messaggio, /troppo grande/);
});

test('ZIP onesto ma enorme: rifiutato prima di decomprimere', async () => {
  const dati = deflateRawSync(Buffer.alloc(50 * 1024 * 1024, 0x20));
  const zip = M.creaZip([{ nome: 'grande.xml', dati: new Uint8Array(dati) }]);
  const dv = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const centrale = 30 + 'grande.xml'.length + dati.length;
  dv.setUint16(8, 8, true);
  dv.setUint16(centrale + 10, 8, true);
  dv.setUint32(centrale + 24, 50 * 1024 * 1024, true);
  const { elementi } = await M.apri('grande.zip', zip);
  assert.equal(elementi[0].genere, 'errore');
  assert.match(elementi[0].messaggio, /troppo grande/);
});

test('ricevute del Sistema di Interscambio', async () => {
  const rc = (await apri('IT01234567890_00184_RC_001.xml')).elementi[0];
  assert.equal(rc.genere, 'notifica');
  assert.equal(rc.titolo, 'Ricevuta di consegna');
  const campo = (albero, etichetta) => albero.figli.find((x) => x.etichetta === etichetta);
  assert.equal(campo(rc.albero, 'Identificativo SdI').valore, '123456789');
  assert.equal(campo(rc.albero, 'Nome del file').valore, 'IT01234567890_00184.xml');
  assert.equal(campo(campo(rc.albero, 'Destinatario'), 'Codice').valore, 'ABC1234');
  const ns = (await apri('IT01234567890_00185_NS_001.xml')).elementi[0];
  assert.equal(ns.titolo, 'Ricevuta di scarto');
  const errore = campo(campo(ns.albero, 'Errori'), 'Errore');
  assert.equal(campo(errore, 'Codice').valore, '00404');
  assert.equal(campo(errore, 'Descrizione').valore, 'Fattura duplicata');
});

test('file che non sono fatture: messaggi chiari', async () => {
  const troncato = (await apri('rotto-troncato.xml')).elementi;
  assert.equal(troncato.length, 1);
  assert.equal(troncato[0].genere, 'errore');
  assert.match(troncato[0].messaggio, /non è leggibile/);
  assert.match(troncato[0].messaggio, /riga \d+/);

  const altro = (await apri('non-fattura.xml')).elementi;
  assert.equal(altro[0].genere, 'xml');
  assert.match(altro[0].titolo, /non è una fattura/);

  assert.match((await apri('vuoto.xml')).elementi[0].messaggio, /vuoto/);
  assert.match((await apri('testo.txt')).elementi[0].messaggio, /Formato non riconosciuto/);
  const pdf = (await apri('copia-di-cortesia.pdf')).elementi[0];
  assert.equal(pdf.genere, 'errore');
  assert.match(pdf.messaggio, /PDF/);
});

test('codici sconosciuti: mostrati così come sono, con un avviso', async () => {
  const testo = new TextDecoder().decode(fix('esempio.xml')).replace('<TipoDocumento>TD01<', '<TipoDocumento>TD99<').replaceAll('<ModalitaPagamento>MP05<', '<ModalitaPagamento>MP77<');
  const { elementi } = await M.apri('nuovo.xml', new TextEncoder().encode(testo));
  assert.equal(elementi[0].genere, 'fattura');
  assert.equal(elementi[0].documento.tipoDocumento, 'TD99');
  assert.equal(M.etichetta(M.tabelle.tipoDocumento, 'TD99'), '');
  assert.equal(elementi[0].avvisi.length, 1);
  assert.match(elementi[0].avvisi[0], /tipo di documento TD99/);
  assert.match(elementi[0].avvisi[0], /modalità di pagamento MP77/);
});

test('tabelle dei codici: voci attese', () => {
  assert.equal(M.etichetta(M.tabelle.tipoDocumento, 'TD04'), 'Nota di credito');
  assert.equal(M.etichetta(M.tabelle.tipoDocumento, 'TD29'), 'Comunicazione per omessa o irregolare fatturazione');
  assert.equal(M.etichetta(M.tabelle.modalitaPagamento, 'MP05'), 'Bonifico');
  assert.equal(M.etichetta(M.tabelle.modalitaPagamento, 'MP23'), 'PagoPA');
  assert.equal(M.etichetta(M.tabelle.esigibilitaIva, 'S'), 'Scissione dei pagamenti');
  assert.match(M.etichetta(M.tabelle.regimeFiscale, 'RF21'), /volontariato/);
  assert.equal(M.etichetta(M.tabelle.natura, 'N4'), 'Esenti');
  assert.equal(M.etichetta(M.tabelle.natura, 'toString'), '');
  assert.equal(M.etichetta(M.tabelle.natura, ''), '');
  assert.equal(Object.keys(M.tabelle.modalitaPagamento).length, 23);
  assert.equal(Object.keys(M.tabelle.tipoCassa).length, 22);
});

test('numeri e date all\'italiana', () => {
  assert.equal(M.formattaNumero('1234567.5'), '1.234.567,50');
  assert.equal(M.formattaNumero('1000'), '1.000,00');
  assert.equal(M.formattaNumero('999.999'), '999,999');
  assert.equal(M.formattaNumero('31.2000'), '31,20');
  assert.equal(M.formattaNumero('0.12345678'), '0,12345678');
  assert.equal(M.formattaNumero('-12.5'), '-12,50');
  assert.equal(M.formattaNumero('-0.00'), '0,00');
  assert.equal(M.formattaNumero('6.00', 0), '6');
  assert.equal(M.formattaNumero('2.50', 0), '2,5');
  assert.equal(M.formattaNumero('0012', 0), '12');
  assert.equal(M.formattaNumero('abc'), 'abc');
  assert.equal(M.formattaNumero(''), '');
  assert.equal(M.formattaPercentuale('22.00'), '22%');
  assert.equal(M.formattaPercentuale('8.50'), '8,5%');
  assert.equal(M.formattaPercentuale('0.00'), '0%');
  assert.equal(M.formattaImporto('443.00', 'EUR'), '443,00\u00a0€');
  assert.equal(M.formattaImporto('10', 'CHF'), '10,00\u00a0CHF');
  assert.equal(M.formattaImporto('', 'EUR'), '');
  assert.equal(M.formattaData('2026-11-30'), '30/11/2026');
  assert.equal(M.formattaData('2026-11-30+01:00'), '30/11/2026');
  assert.equal(M.formattaData('non una data'), 'non una data');
  assert.equal(M.formattaDataOra('2026-11-12T10:15:30.000+01:00'), '12/11/2026 10:15');
});

test('le somme sono esatte (niente errori di arrotondamento)', () => {
  assert.equal(M.somma(['0.10', '0.20']), '0.30');
  assert.equal(M.somma(['0.1', '0.2', '0.3']), '0.60');
  assert.equal(M.somma(['1000000.005', '-0.305']), '999999.70');
  assert.equal(M.somma(['-5.00', '2.00']), '-3.00');
  assert.equal(M.somma(['99999999999.99', '0.01']), '100000000000.00');
  assert.equal(M.somma(['0.12345678', '0.00000001']), '0.12345679');
  assert.equal(M.somma([]), '');
  assert.equal(M.somma(['', 'abc']), '');
  // lo stesso conto con i numeri in virgola mobile darebbe 0.30000000000000004
  assert.notEqual(String(0.1 + 0.2), '0.3');
});

test('lettore XML: casi particolari', () => {
  const x = M.analizzaXml(
    '<?xml version="1.0"?>\n<!DOCTYPE a [ <!ENTITY e "x"> ]>\n<!-- c --><p:a xmlns:p="u" v="1 &amp; 2"><b>t &lt; &#233; &#x20AC;<![CDATA[<raw> & co]]></b><c/><d x=\'a>b\' y = "q">z</d><e   /></p:a>\n'
  );
  assert.equal(x.nome, 'p:a');
  assert.equal(x.locale, 'a');
  assert.equal(x.attr.v, '1 & 2');
  assert.deepEqual(
    x.figli.map((f) => [f.locale, f.testo]),
    [
      ['b', 't < é €<raw> & co'],
      ['c', ''],
      ['d', 'z'],
      ['e', '']
    ]
  );
  assert.deepEqual(x.figli[2].attr, { x: 'a>b', y: 'q' });
  assert.throws(() => M.analizzaXml('<a>\n<b>\n</a>'), /chiusura di <a> ma era aperto <b> \(riga 3\)/);
  assert.throws(() => M.analizzaXml('<a><b>ciao'), /manca la chiusura di <b>/);
  assert.throws(() => M.analizzaXml('   '), /non contiene dati/);
  assert.throws(() => M.analizzaXml('<a><!-- mai chiuso </a>'), /Commento non chiuso/);
  // un'entità sconosciuta resta com'è, senza errori
  assert.equal(M.analizzaXml('<a>&boh; &amp;</a>').testo, '&boh; &');
  // annidamento esagerato: errore, non blocco del programma
  assert.throws(() => M.analizzaXml('<a>'.repeat(5000)), /troppo annidata/);
});

test('Base64 tollerante', () => {
  assert.equal(Buffer.from(M.decodificaBase64('Q2lhbw==')).toString(), 'Ciao');
  assert.equal(Buffer.from(M.decodificaBase64('Q2\r\nlh\n bw')).toString(), 'Ciao');
  assert.equal(Buffer.from(M.decodificaBase64('-----BEGIN X-----\nQ2lhbw==\n-----END X-----\n')).toString(), 'Ciao');
  assert.equal(M.decodificaBase64('').length, 0);
});

test('Excel: tre fogli con numeri e date veri', async () => {
  const elementi = [];
  for (const nome of ['esempio.xml', 'parcella.xml', 'semplificata.xml', 'lotto.xml']) elementi.push(...(await apri(nome)).elementi);
  const fogli = M.fogliDaFatture(elementi);
  assert.deepEqual(
    fogli.map((f) => [f.nome, f.righe.length]),
    [
      ['Fatture', 5],
      ['Righe', 5 + 1 + 2 + 1 + 1],
      ['Scadenze', 3]
    ]
  );
  const xlsx = M.creaXlsx(fogli);
  const voci = M.elencoZip(xlsx);
  assert.deepEqual(
    voci.map((v) => v.nome),
    ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml', 'xl/worksheets/sheet3.xml']
  );
  const leggi = async (nome) => M.analizzaXml(new TextDecoder().decode(await voci.find((v) => v.nome === nome).leggi()));
  for (const v of voci) await leggi(v.nome); // ogni parte è XML ben formato
  const foglio1 = await leggi('xl/worksheets/sheet1.xml');
  const righe = foglio1.figli.find((f) => f.locale === 'sheetData').figli;
  assert.equal(righe.length, 6);
  const cella = (riga, rif) => riga.figli.find((c) => c.attr.r === rif);
  assert.equal(cella(righe[0], 'A1').figli[0].figli[0].testo, 'Fornitore');
  assert.equal(cella(righe[1], 'A2').figli[0].figli[0].testo, 'Forniture Esempio S.r.l.');
  assert.equal(cella(righe[1], 'B2').attr.t, 'inlineStr'); // la partita IVA resta testo: non perde gli zeri iniziali
  assert.equal(cella(righe[1], 'B2').figli[0].figli[0].testo, 'IT01234567890');
  assert.equal(cella(righe[1], 'J2').figli[0].testo, '443'); // totale come numero
  assert.equal(cella(righe[1], 'J2').attr.s, '2');
  assert.equal(cella(righe[1], 'G2').figli[0].testo, '46338'); // 12/11/2026 come data di Excel
  assert.equal(cella(righe[1], 'G2').attr.s, '3');
  const foglio2 = await leggi('xl/worksheets/sheet2.xml');
  const righe2 = foglio2.figli.find((f) => f.locale === 'sheetData').figli;
  assert.equal(cella(righe2[2], 'J3').figli[0].testo, '31.2'); // prezzo unitario
  assert.equal(cella(righe2[2], 'K3').figli[0].figli[0].testo, '-10%');
});

test('Excel: testo con caratteri particolari non rompe il file', async () => {
  const xlsx = M.creaXlsx([{ nome: 'Prova [1]: a/b*c?', colonne: [{ titolo: 'A & B <c>', tipo: 'testo' }, { titolo: 'N', tipo: 'importo' }], righe: [['x\u0000y "z" <w> & k', 'non numero'], ['', '12.30']] }]);
  const voci = M.elencoZip(xlsx);
  const foglio = M.analizzaXml(new TextDecoder().decode(await voci.find((v) => v.nome === 'xl/worksheets/sheet1.xml').leggi()));
  const righe = foglio.figli.find((f) => f.locale === 'sheetData').figli;
  assert.equal(righe[1].figli[0].figli[0].figli[0].testo, 'xy "z" <w> & k');
  assert.equal(righe[1].figli[1].attr.t, 'inlineStr'); // "non numero" resta testo
  assert.equal(righe[2].figli.length, 1); // la cella vuota non viene scritta
  assert.equal(righe[2].figli[0].figli[0].testo, '12.3');
  const libro = M.analizzaXml(new TextDecoder().decode(await voci.find((v) => v.nome === 'xl/workbook.xml').leggi()));
  assert.equal(libro.figli[0].figli[0].attr.name, 'Prova  1   a b c ');
});

test('riconoscimento del tipo di file dai primi byte', () => {
  assert.equal(M.riconosci(fix('esempio.xml')), 'xml');
  assert.equal(M.riconosci(fix('codifica-utf16.xml')), 'xml');
  assert.equal(M.riconosci(fix('codifica-utf8-bom.xml')), 'xml');
  assert.equal(M.riconosci(fix('esempio.xml.p7m')), 'der');
  assert.equal(M.riconosci(fix('esempio-ber.xml.p7m')), 'der');
  assert.equal(M.riconosci(fix('esempio-base64.xml.p7m')), 'base64');
  assert.equal(M.riconosci(fix('esempio-pem.xml.p7m')), 'base64');
  assert.equal(M.riconosci(fix('fatture.zip')), 'zip');
  assert.equal(M.riconosci(fix('copia-di-cortesia.pdf')), 'pdf');
  assert.equal(M.riconosci(fix('testo.txt')), 'altro');
  assert.equal(M.riconosci(new Uint8Array(0)), 'vuoto');
  assert.equal(M.riconosci(new TextEncoder().encode('  \n\t <a/>')), 'xml');
});

test('dati casuali o malevoli non bloccano mai il programma', async () => {
  let seme = 12345;
  const casuale = () => (seme = (seme * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const basi = [fix('esempio.xml.p7m'), fix('esempio-ber.xml.p7m'), fix('fatture.zip'), fix('esempio.xml'), fix('pa.xml')];
  for (let giro = 0; giro < 400; giro++) {
    const base = basi[giro % basi.length].slice();
    const quanti = 1 + Math.floor(casuale() * 6);
    for (let k = 0; k < quanti; k++) base[Math.floor(casuale() * base.length)] = Math.floor(casuale() * 256);
    const tagliato = casuale() < 0.3 ? base.subarray(0, Math.floor(casuale() * base.length)) : base;
    const { elementi } = await M.apri('casuale.bin', tagliato);
    assert.ok(Array.isArray(elementi) && elementi.length >= 1, 'giro ' + giro);
    for (const e of elementi) assert.ok(['fattura', 'errore', 'xml', 'notifica', 'documento'].includes(e.genere));
  }
});
