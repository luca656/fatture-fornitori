/*
 * Leggi Fattura · interfaccia
 * Apre i file scelti dall'utente con il motore (fattura.js) e mostra ogni
 * documento come un foglio leggibile. Tutto avviene nel browser.
 */
(function () {
  'use strict';

  var M = self.FatturaMotore;
  var T = M.tabelle;
  var ANTEPRIMA = self.LEGGI_FATTURA_ANTEPRIMA === true;

  var stato = { elementi: [], ignorati: [], scelto: 0, esempio: false, occupato: false };

  function $(id) {
    return document.getElementById(id);
  }

  // ------------------------------------------------------------------
  // Costruzione del DOM: solo nodi di testo, mai HTML preso dai file
  // ------------------------------------------------------------------
  function h(tag, attributi) {
    var el = document.createElement(tag);
    if (attributi) {
      Object.keys(attributi).forEach(function (k) {
        var valore = attributi[k];
        if (valore === null || valore === undefined || valore === false) return;
        if (k === 'class') el.className = valore;
        else if (k.slice(0, 2) === 'on' && typeof valore === 'function') el.addEventListener(k.slice(2), valore);
        else el.setAttribute(k, valore === true ? '' : String(valore));
      });
    }
    for (var i = 2; i < arguments.length; i++) aggiungi(el, arguments[i]);
    return el;
  }

  function aggiungi(el, figlio) {
    if (figlio === null || figlio === undefined || figlio === false || figlio === '') return;
    if (Array.isArray(figlio)) {
      figlio.forEach(function (f) {
        aggiungi(el, f);
      });
      return;
    }
    el.appendChild(typeof figlio === 'object' && figlio.nodeType ? figlio : document.createTextNode(String(figlio)));
  }

  function vuoto(v) {
    return v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);
  }

  // Elenco di coppie etichetta/valore; salta i valori vuoti.
  function coppie(lista, classe) {
    var dl = h('dl', { class: classe || 'coppie' });
    var quante = 0;
    lista.forEach(function (c) {
      if (vuoto(c[1])) return;
      quante++;
      dl.appendChild(h('dt', null, c[0]));
      dl.appendChild(h('dd', null, c[1]));
    });
    return quante ? dl : null;
  }

  function blocco(titolo, contenuto, extra) {
    if (vuoto(contenuto)) return null;
    return h('section', { class: 'blocco' + (extra ? ' ' + extra : '') }, titolo ? h('h3', null, titolo) : null, contenuto);
  }

  function codice(tabella, valore) {
    if (!valore) return '';
    var testo = M.etichetta(tabella, valore);
    return h('span', { class: 'codice' }, h('code', { class: 'sigla' }, valore), testo || null);
  }

  function mono(testo) {
    return testo ? h('span', { class: 'mono' }, testo) : '';
  }

  function importo(v, divisa) {
    return M.formattaImporto(v, divisa);
  }

  function data(v) {
    return M.formattaData(v);
  }

  function dataOraLocale(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('it-IT') + ' alle ' + d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  }

  function dimensione(byte) {
    if (byte < 1024) return byte + ' byte';
    if (byte < 1024 * 1024) return Math.round(byte / 1024) + ' kB';
    return (byte / (1024 * 1024)).toFixed(1).replace('.', ',') + ' MB';
  }

  function nomeSicuro(nome, ripiego) {
    var base = String(nome || '')
      .split(/[\\/]/)
      .pop()
      .replace(/[\u0000-\u001f<>:"|?*]+/g, '')
      .replace(/^\.+/, '')
      .trim();
    return (base || ripiego || 'documento').slice(0, 120);
  }

  function percorsoFile(el) {
    return el.archivio ? el.archivio + ' › ' + el.nome : el.nome;
  }

  // ------------------------------------------------------------------
  // Pezzi della fattura
  // ------------------------------------------------------------------
  function righeIndirizzo(s) {
    if (!s) return null;
    var via = [s.indirizzo, s.civico].filter(Boolean).join(', ');
    var luogo = [s.cap, s.comune, s.provincia ? '(' + s.provincia + ')' : ''].filter(Boolean).join(' ');
    var righe = [via, luogo, s.nazione && s.nazione !== 'IT' ? 'Paese: ' + s.nazione : ''].filter(Boolean);
    if (!righe.length) return null;
    var p = h('p', { class: 'indirizzo' });
    righe.forEach(function (r, i) {
      if (i) p.appendChild(h('br'));
      p.appendChild(document.createTextNode(r));
    });
    return p;
  }

  function indirizzoInRiga(s) {
    if (!s) return '';
    return [[s.indirizzo, s.civico].filter(Boolean).join(', '), [s.cap, s.comune, s.provincia ? '(' + s.provincia + ')' : ''].filter(Boolean).join(' '), s.nazione && s.nazione !== 'IT' ? s.nazione : '']
      .filter(Boolean)
      .join(', ');
  }

  function testoRea(r) {
    if (!r) return '';
    var parti = [];
    if (r.ufficio || r.numero) parti.push([r.ufficio, r.numero].filter(Boolean).join('-'));
    if (r.capitale) parti.push('capitale sociale ' + importo(r.capitale, 'EUR'));
    if (r.socioUnico) parti.push(M.etichetta(T.socioUnico, r.socioUnico) || r.socioUnico);
    if (r.liquidazione) parti.push((M.etichetta(T.statoLiquidazione, r.liquidazione) || r.liquidazione).toLowerCase());
    return parti.join(' · ');
  }

  function schedaSoggetto(titolo, nota, s) {
    var corpo = [];
    if (!s) {
      corpo.push(h('p', { class: 'nota-piccola' }, 'Dati non presenti nel file.'));
    } else {
      corpo.push(h('p', { class: 'soggetto-nome' }, s.nome || 'Nome non indicato'));
      corpo.push(righeIndirizzo(s.sede));
      var stessoCodice = s.idFiscale && s.codiceFiscale === s.idFiscale.codice;
      corpo.push(
        coppie([
          ['Partita IVA', s.idFiscale ? mono(M.idFiscaleTesto(s.idFiscale)) : ''],
          ['Codice fiscale', s.codiceFiscale && !stessoCodice ? mono(s.codiceFiscale) : ''],
          ['Regime fiscale', codice(T.regimeFiscale, s.regimeFiscale)],
          ['Albo', s.albo ? [s.albo.nome, s.albo.provincia ? '(' + s.albo.provincia + ')' : '', s.albo.numero ? 'n. ' + s.albo.numero : ''].filter(Boolean).join(' ') : ''],
          ['REA', testoRea(s.rea)],
          ['Codice EORI', s.eori],
          ['Telefono', s.telefono],
          ['Email', s.email],
          ['Stabile organizzazione', indirizzoInRiga(s.stabile)],
          ['Rappresentante fiscale', s.rappresentante ? [s.rappresentante.nome, M.idFiscaleTesto(s.rappresentante.idFiscale)].filter(Boolean).join(' · ') : ''],
          ['Riferimento amministrativo', s.riferimentoAmministrazione]
        ])
      );
    }
    return h('section', { class: 'soggetto' }, h('h3', { class: 'occhiello' }, titolo, h('span', { class: 'occhiello-nota' }, nota)), corpo);
  }

  function testoSconto(s, divisa) {
    var parola = s.tipo === 'MG' ? 'Maggiorazione' : 'Sconto';
    if (s.percentuale) return parola + ' ' + M.formattaPercentuale(s.percentuale);
    if (s.importo) return parola + ' ' + importo(s.importo, divisa);
    return parola;
  }

  function dettagliRiga(r, d) {
    var voci = [];
    (r.codici || []).forEach(function (c) {
      if (c.valore) voci.push(h('span', null, 'Codice ' + (c.tipo ? c.tipo.toLowerCase() + ' ' : ''), mono(c.valore)));
    });
    if (r.tipoCessione) voci.push(h('span', null, codice(T.tipoCessione, r.tipoCessione)));
    if (r.periodoDa || r.periodoA) {
      voci.push(h('span', null, r.periodoDa && r.periodoA ? 'Periodo dal ' + data(r.periodoDa) + ' al ' + data(r.periodoA) : r.periodoDa ? 'Dal ' + data(r.periodoDa) : 'Fino al ' + data(r.periodoA)));
    }
    (r.sconti || []).forEach(function (s) {
      voci.push(h('span', null, testoSconto(s, d.divisa)));
    });
    if (r.ritenuta === 'SI') voci.push(h('span', null, 'Soggetta a ritenuta'));
    if (r.riferimentoAmministrazione) voci.push(h('span', null, 'Riferimento amministrativo ' + r.riferimentoAmministrazione));
    if (r.riferimentoNormativo) voci.push(h('span', null, r.riferimentoNormativo));
    (r.altriDati || []).forEach(function (a) {
      var valore = [a.testo, a.numero ? M.formattaNumero(a.numero, 0) : '', a.data ? data(a.data) : ''].filter(Boolean).join(' · ');
      voci.push(h('span', null, (a.tipo || 'Dato') + (valore ? ': ' + valore : '')));
    });
    return voci.length ? h('div', { class: 'dettagli-riga' }, voci) : null;
  }

  function ivaRiga(r) {
    if (r.natura) {
      var testo = M.etichetta(T.natura, r.natura);
      return h('code', { class: 'sigla', title: testo || null }, r.natura);
    }
    if (r.aliquota) return M.formattaPercentuale(r.aliquota);
    if (r.imposta) return 'IVA ' + importo(r.imposta);
    return '';
  }

  function tabellaRighe(d) {
    if (!d.righe.length) return blocco('Righe', h('p', { class: 'nota-piccola' }, 'Il documento non contiene righe.'));
    var semplice = d.semplificata;
    var colonne = semplice
      ? [['#', 'num tenue'], ['Descrizione', ''], ['Importo', 'num'], ['IVA', 'num']]
      : [['#', 'num tenue'], ['Descrizione', ''], ['Quantità', 'num'], ['Prezzo unitario', 'num'], ['Importo', 'num'], ['IVA', 'num']];
    var corpo = h('tbody');
    d.righe.forEach(function (r) {
      var descrizione = h('td', null, h('div', { class: 'descrizione' }, r.descrizione || ''), dettagliRiga(r, d));
      var celle = semplice
        ? [h('td', { class: 'num tenue' }, r.numero), descrizione, h('td', { class: 'num' }, importo(r.importo, d.divisa)), h('td', { class: 'num' }, ivaRiga(r))]
        : [
            h('td', { class: 'num tenue' }, r.numero),
            descrizione,
            h('td', { class: 'num' }, r.quantita ? M.formattaNumero(r.quantita, 0) + (r.unita ? ' ' + r.unita : '') : ''),
            h('td', { class: 'num' }, r.prezzoUnitario ? importo(r.prezzoUnitario, d.divisa) : ''),
            h('td', { class: 'num' }, importo(r.prezzoTotale, d.divisa)),
            h('td', { class: 'num' }, ivaRiga(r))
          ];
      corpo.appendChild(h('tr', null, celle));
    });
    var testata = h(
      'thead',
      null,
      h(
        'tr',
        null,
        colonne.map(function (c) {
          return h('th', { class: c[1] || null, scope: 'col' }, c[0]);
        })
      )
    );
    var quante = d.righe.length;
    return h(
      'section',
      { class: 'blocco' },
      h('h3', null, 'Righe', h('span', { class: 'conteggio' }, quante + (quante === 1 ? ' riga' : ' righe'))),
      h('div', { class: 'scorri' }, h('table', { class: 'tabella tabella-righe' }, testata, corpo))
    );
  }

  function tabellaRiepilogo(d) {
    if (d.semplificata || !d.riepiloghi.length) return null;
    var corpo = h('tbody');
    d.riepiloghi.forEach(function (r) {
      var note = [
        r.riferimentoNormativo,
        r.speseAccessorie ? 'spese accessorie ' + importo(r.speseAccessorie, d.divisa) : '',
        r.arrotondamento ? 'arrotondamento ' + importo(r.arrotondamento, d.divisa) : ''
      ]
        .filter(Boolean)
        .join(' · ');
      corpo.appendChild(
        h(
          'tr',
          null,
          h('td', null, M.formattaPercentuale(r.aliquota), r.natura ? [' ', codice(T.natura, r.natura)] : null),
          h('td', { class: 'num' }, importo(r.imponibile, d.divisa)),
          h('td', { class: 'num' }, importo(r.imposta, d.divisa)),
          h('td', null, r.esigibilita ? M.etichetta(T.esigibilitaIva, r.esigibilita) || r.esigibilita : ''),
          h('td', null, note)
        )
      );
    });
    var testata = h(
      'thead',
      null,
      h(
        'tr',
        null,
        h('th', { scope: 'col' }, 'Aliquota o natura'),
        h('th', { class: 'num', scope: 'col' }, 'Imponibile'),
        h('th', { class: 'num', scope: 'col' }, 'Imposta'),
        h('th', { scope: 'col' }, 'Esigibilità'),
        h('th', { scope: 'col' }, 'Note')
      )
    );
    return blocco('Riepilogo IVA', h('div', { class: 'scorri' }, h('table', { class: 'tabella' }, testata, corpo)));
  }

  function bloccoTotali(d) {
    var t = d.totali;
    var voci = [];
    function voce(etichetta, valore, classe) {
      if (vuoto(valore)) return;
      voci.push(h('div', { class: classe || null }, h('dt', null, etichetta), h('dd', null, valore)));
    }
    if (!d.semplificata) {
      voce('Imponibile', importo(t.imponibile, d.divisa));
      voce('IVA', importo(t.imposta, d.divisa));
      d.casse.forEach(function (c) {
        var nome = M.etichetta(T.tipoCassa, c.tipo) || c.tipo || 'cassa previdenziale';
        voce('di cui contributo ' + nome + (c.aliquota ? ' ' + M.formattaPercentuale(c.aliquota) : ''), importo(c.importo, d.divisa), 'nota-voce');
      });
      d.sconti.forEach(function (s) {
        voce(s.tipo === 'MG' ? 'Maggiorazione sul totale' : 'Sconto sul totale', s.percentuale ? M.formattaPercentuale(s.percentuale) : importo(s.importo, d.divisa));
      });
      voce('Arrotondamento', importo(d.arrotondamento, d.divisa));
    }
    voce(d.semplificata ? 'Totale degli importi' : t.documentoCalcolato ? 'Totale (calcolato)' : 'Totale documento', importo(t.documento, d.divisa), 'forte');
    d.ritenute.forEach(function (r) {
      voce((M.etichetta(T.tipoRitenuta, r.tipo) || 'Ritenuta') + (r.aliquota ? ' ' + M.formattaPercentuale(r.aliquota) : ''), r.importo ? '− ' + importo(r.importo, d.divisa) : '');
    });
    if (d.bollo) voce('Imposta di bollo' + (d.bollo.virtuale === 'SI' ? ' (virtuale)' : ''), d.bollo.importo ? importo(d.bollo.importo, d.divisa) : 'sì');
    voce('Da pagare', importo(t.daPagare, d.divisa), 'forte');
    var note = [];
    if (
      d.riepiloghi.some(function (r) {
        return r.esigibilita === 'S';
      })
    ) {
      note.push(h('p', { class: 'nota-piccola' }, 'IVA in scissione dei pagamenti: la versa direttamente il cliente, per questo non è compresa nell’importo da pagare.'));
    }
    if (t.documentoCalcolato && !d.semplificata) {
      note.push(h('p', { class: 'nota-piccola' }, 'Il file non indica il totale del documento: è calcolato come imponibile più IVA.'));
    }
    return h('section', { class: 'blocco totali' }, h('dl', { class: 'totali-elenco' }, voci), note);
  }

  function raggruppaIban(iban) {
    return iban.replace(/(.{4})(?=.)/g, '$1 ');
  }

  function bloccoPagamenti(d) {
    if (!d.pagamenti.length) return null;
    var contenuto = [];
    d.pagamenti.forEach(function (p) {
      if (p.condizioni) contenuto.push(h('p', null, codice(T.condizioniPagamento, p.condizioni)));
      var rate = p.rate.map(function (r) {
        var scadenza = r.scadenza ? data(r.scadenza) : r.giorni ? r.giorni + ' giorni' + (r.dataRiferimento ? ' dal ' + data(r.dataRiferimento) : '') : '';
        var iban = r.iban
          ? [
              h('span', { class: 'mono iban' }, raggruppaIban(r.iban)),
              h(
                'button',
                {
                  type: 'button',
                  class: 'pulsante-mini',
                  'aria-label': 'Copia IBAN',
                  onclick: function () {
                    copia(r.iban, 'IBAN copiato.');
                  }
                },
                'Copia'
              )
            ]
          : '';
        return h(
          'div',
          { class: 'rata' },
          coppie([
            ['Modalità', codice(T.modalitaPagamento, r.modalita)],
            ['Scadenza', scadenza],
            ['Importo', r.importo ? h('strong', null, importo(r.importo, d.divisa)) : ''],
            ['IBAN', iban],
            ['Banca', r.istituto],
            ['ABI e CAB', r.abi || r.cab ? [r.abi, r.cab].filter(Boolean).join(' / ') : ''],
            ['BIC', r.bic ? mono(r.bic) : ''],
            ['Beneficiario', r.beneficiario],
            ['Codice di pagamento', r.codice ? mono(r.codice) : ''],
            ['Sconto se paghi prima', r.scontoAnticipato ? importo(r.scontoAnticipato, d.divisa) + (r.limiteAnticipato ? ' entro il ' + data(r.limiteAnticipato) : '') : ''],
            ['Penale per ritardo', r.penale ? importo(r.penale, d.divisa) + (r.decorrenzaPenale ? ' dal ' + data(r.decorrenzaPenale) : '') : '']
          ])
        );
      });
      contenuto.push(h('div', { class: 'rate' }, rate));
    });
    return blocco('Pagamento', contenuto);
  }

  function testoRiferimento(r) {
    return [
      r.id ? 'n. ' + r.id : '',
      r.data ? 'del ' + data(r.data) : '',
      r.voce ? 'voce ' + r.voce : '',
      r.cup ? 'CUP ' + r.cup : '',
      r.cig ? 'CIG ' + r.cig : '',
      r.commessa ? 'commessa ' + r.commessa : '',
      r.linee && r.linee.length ? (r.linee.length === 1 ? 'riga ' : 'righe ') + r.linee.join(', ') : ''
    ]
      .filter(Boolean)
      .join(' · ');
  }

  function bloccoRiferimenti(d) {
    var voci = [];
    [
      ['ordini', 'Ordine d’acquisto'],
      ['contratti', 'Contratto'],
      ['convenzioni', 'Convenzione'],
      ['ricezioni', 'Ricezione'],
      ['fattureCollegate', 'Fattura collegata']
    ].forEach(function (tipo) {
      d.riferimenti[tipo[0]].forEach(function (r) {
        voci.push([tipo[1], testoRiferimento(r)]);
      });
    });
    d.ddt.forEach(function (x) {
      voci.push(['Documento di trasporto', testoRiferimento({ id: x.numero, data: x.data, linee: x.linee })]);
    });
    d.sal.forEach(function (fase) {
      voci.push(['Stato avanzamento lavori', 'fase ' + fase]);
    });
    if (d.fatturaPrincipale) voci.push(['Fattura principale', testoRiferimento({ id: d.fatturaPrincipale.numero, data: d.fatturaPrincipale.data })]);
    if (d.rettificata) {
      voci.push(['Fattura rettificata', [testoRiferimento({ id: d.rettificata.numero, data: d.rettificata.data }), d.rettificata.elementi].filter(Boolean).join(' · ')]);
    }
    if (d.trasporto) {
      var tr = d.trasporto;
      voci.push([
        'Trasporto',
        [
          tr.vettore && tr.vettore.nome ? 'vettore ' + tr.vettore.nome : '',
          tr.mezzo,
          tr.causale,
          tr.colli ? tr.colli + ' colli' : '',
          tr.descrizione,
          tr.pesoLordo ? 'peso lordo ' + M.formattaNumero(tr.pesoLordo, 0) + ' ' + (tr.unitaPeso || 'kg') : '',
          tr.pesoNetto ? 'peso netto ' + M.formattaNumero(tr.pesoNetto, 0) + ' ' + (tr.unitaPeso || 'kg') : '',
          tr.resa ? 'resa ' + tr.resa : '',
          tr.inizio ? 'inizio il ' + data(tr.inizio) : '',
          tr.ritiro ? 'ritiro ' + M.formattaDataOra(tr.ritiro) : '',
          tr.consegna ? 'consegna ' + M.formattaDataOra(tr.consegna) : '',
          tr.indirizzoResa ? 'a ' + indirizzoInRiga(tr.indirizzoResa) : ''
        ]
          .filter(Boolean)
          .join(' · ')
      ]);
    }
    if (d.veicoli) voci.push(['Veicolo nuovo', [d.veicoli.data ? 'prima immatricolazione ' + data(d.veicoli.data) : '', d.veicoli.percorso ? d.veicoli.percorso + ' km o ore' : ''].filter(Boolean).join(' · ')]);
    if (d.art73 === 'SI') voci.push(['Numerazione', 'emessa secondo l’articolo 73 (stesso numero per più documenti nello stesso anno)']);
    return blocco('Riferimenti', coppie(voci));
  }

  function bloccoCausale(d) {
    if (!d.causali.length) return null;
    return blocco(
      d.causali.length > 1 ? 'Causali' : 'Causale',
      d.causali.map(function (c) {
        return h('p', { class: 'descrizione' }, c);
      })
    );
  }

  function bloccoAllegati(d) {
    if (!d.allegati.length) return null;
    var elenco = h(
      'ul',
      { class: 'allegati' },
      d.allegati.map(function (a) {
        var nome = nomeSicuro(a.nome, 'allegato');
        if (a.formato && !/\.[A-Za-z0-9]{2,5}$/.test(nome)) nome += '.' + a.formato.toLowerCase();
        var info = [a.formato, dimensione(a.dimensione), a.compressione ? 'compresso ' + a.compressione : '', a.descrizione].filter(Boolean).join(' · ');
        return h(
          'li',
          null,
          mono(nome),
          h('span', { class: 'nota-piccola' }, info),
          ANTEPRIMA
            ? null
            : h(
                'button',
                {
                  type: 'button',
                  class: 'pulsante-mini',
                  onclick: function () {
                    scarica(a.leggi(), nome, /pdf/i.test(a.formato) || /\.pdf$/i.test(nome) ? 'application/pdf' : 'application/octet-stream');
                  }
                },
                'Scarica'
              )
        );
      })
    );
    return blocco('Allegati', [elenco, ANTEPRIMA ? h('p', { class: 'nota-piccola' }, 'Nell’anteprima il download degli allegati è disattivato.') : null]);
  }

  function bloccoTrasmissione(el) {
    var f = el.fattura;
    var tr = f.trasmissione || {};
    var terzo = f.terzoIntermediario;
    var rapp = f.rappresentanteFiscale;
    return blocco(
      'Dati di trasmissione',
      coppie([
        ['Formato', codice(T.formatoTrasmissione, tr.formato || f.versione)],
        ['Codice destinatario', mono(tr.codiceDestinatario)],
        ['PEC destinatario', tr.pecDestinatario],
        ['Progressivo di invio', mono(tr.progressivo)],
        ['Trasmittente', tr.idTrasmittente ? mono(M.idFiscaleTesto(tr.idTrasmittente)) : ''],
        ['Contatti del trasmittente', [tr.telefono, tr.email].filter(Boolean).join(' · ')],
        ['Emessa da', codice(T.soggettoEmittente, f.soggettoEmittente)],
        ['Terzo intermediario', terzo ? [terzo.nome, M.idFiscaleTesto(terzo.idFiscale)].filter(Boolean).join(' · ') : ''],
        ['Rappresentante fiscale', rapp && rapp.nome ? [rapp.nome, M.idFiscaleTesto(rapp.idFiscale)].filter(Boolean).join(' · ') : ''],
        ['Programma di emissione', f.sistemaEmittente],
        ['File', mono(percorsoFile(el))]
      ])
    );
  }

  function bloccoFirma(firma) {
    if (!firma) return null;
    var contenuto = [];
    if (firma.firmatari && firma.firmatari.length) {
      contenuto.push(
        h(
          'ul',
          { class: 'firmatari' },
          firma.firmatari.map(function (s) {
            return h('li', null, h('strong', null, s.nome || 'Firmatario senza nome'), s.organizzazione ? ' · ' + s.organizzazione : '', s.dataFirma ? ' · firmato il ' + dataOraLocale(s.dataFirma) : '');
          })
        )
      );
    } else {
      contenuto.push(h('p', null, firma.tipo === 'XAdES' ? 'Il file contiene una firma digitale nel formato XAdES.' : 'Il file è firmato digitalmente.'));
    }
    contenuto.push(h('p', { class: 'nota-piccola' }, 'Leggi Fattura mostra chi ha firmato, ma non verifica la validità della firma né del certificato.'));
    return blocco('Firma digitale', contenuto);
  }

  function striscia(el) {
    var f = el.fattura;
    var tr = f.trasmissione || {};
    var sinistra = [tr.formato || f.versione, tr.progressivo ? 'progressivo ' + tr.progressivo : '', tr.codiceDestinatario ? 'destinatario ' + tr.codiceDestinatario : tr.pecDestinatario ? 'PEC ' + tr.pecDestinatario : '']
      .filter(Boolean)
      .join(' · ');
    return h('div', { class: 'striscia', 'aria-hidden': 'true' }, h('span', null, sinistra || 'Fattura elettronica'), h('span', null, percorsoFile(el)));
  }

  function etichettaDocumento(el) {
    var d = el.documento;
    return (M.etichetta(T.tipoDocumento, d.tipoDocumento) || 'Documento') + (d.numero ? ' n. ' + d.numero : '') + (d.data ? ' del ' + data(d.data) : '');
  }

  function testaDocumento(el) {
    var d = el.documento;
    var t = d.totali;
    var tipo = M.etichetta(T.tipoDocumento, d.tipoDocumento);
    var genere = h(
      'p',
      { class: 'testa-genere' },
      d.tipoDocumento ? h('code', { class: 'sigla' }, d.tipoDocumento) : null,
      h('span', null, tipo || 'Documento'),
      stato.esempio ? h('span', { class: 'timbro' }, 'Esempio') : null,
      el.quanti > 1 ? h('span', { class: 'testa-lotto' }, 'documento ' + (el.indice + 1) + ' di ' + el.quanti + ' nello stesso file') : null
    );
    var titolo = h('h2', { class: 'testa-titolo' }, d.numero ? 'N. ' + d.numero : 'Senza numero', d.data ? h('span', { class: 'testa-data' }, ' del ' + data(d.data)) : null);
    var rate = 0;
    d.pagamenti.forEach(function (p) {
      rate += p.rate.length;
    });
    var sotto = [];
    if (t.daPagare && t.daPagare !== t.documento) sotto.push('da pagare ' + importo(t.daPagare, d.divisa));
    if (rate > 1) sotto.push(rate + ' rate');
    if (d.primaScadenza) sotto.push((rate > 1 ? 'prima scadenza ' : 'scadenza ') + data(d.primaScadenza));
    var riquadro = h(
      'div',
      { class: 'totale-riquadro' },
      h('span', { class: 'totale-etichetta' }, d.semplificata ? 'Totale degli importi' : t.documentoCalcolato ? 'Totale calcolato' : 'Totale documento'),
      h('strong', { class: 'totale-cifra' }, t.documento ? importo(t.documento, d.divisa) : '—'),
      sotto.length ? h('span', { class: 'totale-nota' }, sotto.join(' · ')) : null
    );
    return h('header', { class: 'testa' }, h('div', { class: 'testa-sinistra' }, genere, titolo), riquadro);
  }

  function vistaFattura(el) {
    var f = el.fattura;
    var d = el.documento;
    return h(
      'article',
      { class: 'foglio', 'aria-label': etichettaDocumento(el) },
      striscia(el),
      el.avvisi && el.avvisi.length
        ? h(
            'div',
            { class: 'avvisi', role: 'note' },
            el.avvisi.map(function (a) {
              return h('p', null, a);
            })
          )
        : null,
      testaDocumento(el),
      h('div', { class: 'soggetti' }, schedaSoggetto('Fornitore', 'cedente o prestatore', f.cedente), schedaSoggetto('Cliente', 'cessionario o committente', f.cessionario)),
      tabellaRighe(d),
      tabellaRiepilogo(d),
      bloccoTotali(d),
      bloccoPagamenti(d),
      bloccoRiferimenti(d),
      bloccoCausale(d),
      bloccoAllegati(d),
      bloccoTrasmissione(el),
      bloccoFirma(el.firma)
    );
  }

  function valoreGenerico(v) {
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) return M.formattaDataOra(v);
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return data(v);
    return v;
  }

  function albero(nodo) {
    if (!nodo.figli.length) return nodo.valore ? h('p', null, valoreGenerico(nodo.valore)) : null;
    var dl = h('dl', { class: 'albero' });
    nodo.figli.forEach(function (f) {
      if (f.figli.length) dl.appendChild(h('div', { class: 'albero-gruppo' }, h('dt', null, f.etichetta), h('dd', null, albero(f))));
      else dl.appendChild(h('div', { class: 'albero-voce' }, h('dt', null, f.etichetta), h('dd', null, valoreGenerico(f.valore))));
    });
    return dl;
  }

  function vistaAlbero(el) {
    return h(
      'article',
      { class: 'foglio', 'aria-label': el.titolo },
      h('div', { class: 'striscia', 'aria-hidden': 'true' }, h('span', null, el.genere === 'notifica' ? 'Sistema di Interscambio' : 'XML'), h('span', null, percorsoFile(el))),
      el.avvisi && el.avvisi.length
        ? h(
            'div',
            { class: 'avvisi', role: 'note' },
            el.avvisi.map(function (a) {
              return h('p', null, a);
            })
          )
        : null,
      h(
        'header',
        { class: 'testa' },
        h('div', { class: 'testa-sinistra' }, h('p', { class: 'testa-genere' }, el.genere === 'notifica' ? 'Messaggio del Sistema di Interscambio' : 'File XML'), h('h2', { class: 'testa-titolo' }, el.titolo))
      ),
      el.genere === 'xml' ? h('p', { class: 'nota-piccola' }, 'Il contenuto è mostrato così com’è, campo per campo.') : null,
      blocco(null, albero(el.albero)),
      bloccoFirma(el.firma)
    );
  }

  function vistaDocumento(el) {
    return h(
      'div',
      { class: 'scheda' },
      h('p', { class: 'occhiello' }, 'Documento firmato digitalmente'),
      h('h2', null, el.nome),
      h('p', null, el.descrizione + ' · ' + dimensione(el.bytes.length) + '. Non è una fattura elettronica: è un documento chiuso in una busta firmata, che puoi scaricare e aprire con il programma adatto.'),
      ANTEPRIMA
        ? h('p', { class: 'nota-piccola' }, 'Nell’anteprima il download è disattivato.')
        : h(
            'p',
            null,
            h(
              'button',
              {
                type: 'button',
                class: 'pulsante pulsante-primario',
                onclick: function () {
                  scarica(el.bytes, nomeSicuro(el.nome), el.tipoMime);
                }
              },
              'Scarica il documento'
            )
          ),
      bloccoFirma(el.firma)
    );
  }

  function vistaErrore(el) {
    return h(
      'div',
      { class: 'scheda scheda-errore', role: 'alert' },
      h('h2', null, 'Non si apre: ' + percorsoFile(el)),
      h('p', null, el.messaggio),
      h('p', { class: 'nota-piccola' }, 'Si aprono le fatture elettroniche .xml, i file firmati .p7m e gli archivi .zip che le contengono.')
    );
  }

  function vista(el) {
    if (el.genere === 'fattura') return vistaFattura(el);
    if (el.genere === 'notifica' || el.genere === 'xml') return vistaAlbero(el);
    if (el.genere === 'documento') return vistaDocumento(el);
    return vistaErrore(el);
  }

  // ------------------------------------------------------------------
  // Elenco dei file aperti
  // ------------------------------------------------------------------
  function scegli(indice) {
    stato.scelto = indice;
    mostra();
    var doc = $('documento');
    if (doc && doc.firstChild && typeof doc.firstChild.focus === 'function') {
      doc.firstChild.setAttribute('tabindex', '-1');
      doc.firstChild.focus({ preventScroll: true });
      doc.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
  }

  function vistaElenco() {
    var n = stato.elementi.length;
    var fatture = stato.elementi.filter(function (e) {
      return e.genere === 'fattura';
    }).length;
    var errori = stato.elementi.filter(function (e) {
      return e.genere === 'errore';
    }).length;
    var corpo = h('tbody');
    stato.elementi.forEach(function (el, i) {
      var scelto = i === stato.scelto;
      var titolo;
      var celle;
      if (el.genere === 'fattura') {
        var d = el.documento;
        titolo = (M.etichetta(T.tipoDocumento, d.tipoDocumento) || 'Documento') + (d.numero ? ' n. ' + d.numero : '');
        celle = [data(d.data), el.fattura.cedente ? el.fattura.cedente.nome : '', el.fattura.cessionario ? el.fattura.cessionario.nome : '', h('span', null, importo(d.totali.documento, d.divisa))];
      } else {
        titolo = el.genere === 'errore' ? 'Non leggibile' : el.genere === 'documento' ? 'Documento firmato' : el.titolo;
        celle = ['', el.genere === 'errore' ? h('span', { class: 'etichetta-stato' }, el.messaggio.length > 80 ? el.messaggio.slice(0, 80) + '…' : el.messaggio) : '', '', ''];
      }
      corpo.appendChild(
        h(
          'tr',
          { class: scelto ? 'scelta' : null, 'aria-current': scelto ? 'true' : null },
          h(
            'td',
            null,
            h(
              'button',
              {
                type: 'button',
                class: 'collegamento',
                onclick: function () {
                  scegli(i);
                }
              },
              titolo
            )
          ),
          h('td', { class: 'num' }, celle[0]),
          h('td', null, celle[1]),
          h('td', null, celle[2]),
          h('td', { class: 'num' }, celle[3]),
          h('td', { class: 'file' }, percorsoFile(el))
        )
      );
    });
    var riassunto = n + ' documenti' + (fatture && fatture !== n ? ', di cui ' + fatture + ' fatture' : '') + (errori ? ' · ' + errori + ' non leggibili' : '');
    var ignorati = stato.ignorati.length
      ? h(
          'p',
          { class: 'ignorati' },
          'File degli archivi saltati perché non sono fatture: ',
          stato.ignorati
            .slice(0, 12)
            .map(function (x) {
              return x.nome;
            })
            .join(', ') + (stato.ignorati.length > 12 ? ' e altri ' + (stato.ignorati.length - 12) : '') + '.'
        )
      : null;
    return h(
      'section',
      { class: 'elenco-blocco', 'aria-labelledby': 'titolo-elenco' },
      h('h2', { class: 'elenco-titolo', id: 'titolo-elenco' }, 'File aperti', h('span', { class: 'conteggio' }, riassunto)),
      h(
        'div',
        { class: 'scorri' },
        h(
          'table',
          { class: 'tabella elenco-tabella' },
          h(
            'thead',
            null,
            h(
              'tr',
              null,
              h('th', { scope: 'col' }, 'Documento'),
              h('th', { class: 'num', scope: 'col' }, 'Data'),
              h('th', { scope: 'col' }, 'Fornitore'),
              h('th', { scope: 'col' }, 'Cliente'),
              h('th', { class: 'num', scope: 'col' }, 'Totale'),
              h('th', { scope: 'col' }, 'File')
            )
          ),
          corpo
        )
      ),
      ignorati
    );
  }

  // ------------------------------------------------------------------
  // Disegno della pagina
  // ------------------------------------------------------------------
  function mostra() {
    var n = stato.elementi.length;
    var scelto = stato.elementi[stato.scelto] || null;
    var ciSonoFatture = stato.elementi.some(function (e) {
      return e.genere === 'fattura';
    });

    $('nota-esempio').hidden = !stato.esempio;
    $('nota-anteprima').hidden = !ANTEPRIMA || !n;

    var elenco = $('elenco');
    elenco.textContent = '';
    elenco.hidden = n < 2 && !stato.ignorati.length;
    if (!elenco.hidden) elenco.appendChild(vistaElenco());

    $('comandi').hidden = !n;
    $('cmd-stampa').hidden = ANTEPRIMA || !scelto || scelto.genere === 'errore';
    $('cmd-excel').hidden = ANTEPRIMA || !ciSonoFatture;
    $('cmd-copia').hidden = !ciSonoFatture;
    $('cmd-xml').hidden = ANTEPRIMA || !scelto || !scelto.xml || !(scelto.firma || scelto.archivio);
    $('cmd-chiudi').hidden = stato.esempio || !n;
    $('copia-manuale').hidden = true;

    var documento = $('documento');
    documento.textContent = '';
    if (scelto) documento.appendChild(vista(scelto));
    else {
      documento.appendChild(
        h(
          'div',
          { class: 'vuoto-area' },
          h('p', null, 'Nessun documento aperto. Scegli o trascina qui sopra i tuoi file.'),
          h(
            'button',
            {
              type: 'button',
              class: 'pulsante',
              onclick: function () {
                caricaEsempio();
              }
            },
            'Mostra la fattura di esempio'
          )
        )
      );
    }
  }

  function annuncia(testo) {
    var s = $('stato');
    s.textContent = '';
    // un piccolo ritardo fa leggere di nuovo il messaggio ai lettori di schermo
    setTimeout(function () {
      s.textContent = testo;
    }, 30);
  }

  function riassunto(nuovi, ignorati) {
    var fatture = nuovi.filter(function (e) {
      return e.genere === 'fattura';
    }).length;
    var altri = nuovi.filter(function (e) {
      return e.genere === 'notifica' || e.genere === 'xml' || e.genere === 'documento';
    }).length;
    var errori = nuovi.filter(function (e) {
      return e.genere === 'errore';
    }).length;
    var parti = [];
    if (fatture) parti.push(fatture === 1 ? '1 fattura aperta' : fatture + ' fatture aperte');
    if (altri) parti.push(altri === 1 ? '1 altro documento' : altri + ' altri documenti');
    if (errori) parti.push(errori === 1 ? '1 file non leggibile' : errori + ' file non leggibili');
    if (ignorati) parti.push(ignorati === 1 ? '1 file saltato' : ignorati + ' file saltati');
    return parti.length ? parti.join(', ') + '.' : 'Nessun documento trovato.';
  }

  // ------------------------------------------------------------------
  // Apertura dei file
  // ------------------------------------------------------------------
  async function apriFile(lista) {
    var file = Array.prototype.slice.call(lista || []);
    if (!file.length || stato.occupato) return;
    stato.occupato = true;
    annuncia(file.length === 1 ? 'Lettura di ' + file[0].name + '…' : 'Lettura di ' + file.length + ' file…');
    if (stato.esempio) {
      stato.elementi = [];
      stato.ignorati = [];
      stato.esempio = false;
    }
    var primo = stato.elementi.length;
    var nuovi = [];
    var nuoviIgnorati = 0;
    try {
      for (var i = 0; i < file.length; i++) {
        var f = file[i];
        try {
          var bytes = new Uint8Array(await f.arrayBuffer());
          var r = await M.apri(f.name, bytes);
          nuovi = nuovi.concat(r.elementi);
          stato.ignorati = stato.ignorati.concat(r.ignorati);
          nuoviIgnorati += r.ignorati.length;
        } catch (e) {
          nuovi.push({ genere: 'errore', nome: f.name, archivio: '', messaggio: 'Il file non si può leggere.', firma: null });
        }
      }
    } finally {
      stato.occupato = false;
    }
    stato.elementi = stato.elementi.concat(nuovi);
    stato.scelto = primo;
    for (var k = primo; k < stato.elementi.length; k++) {
      if (stato.elementi[k].genere !== 'errore') {
        stato.scelto = k;
        break;
      }
    }
    mostra();
    annuncia(riassunto(nuovi, nuoviIgnorati));
    if (nuovi.length) $('area').scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  async function caricaEsempio() {
    var es = self.FATTURA_ESEMPIO;
    if (!es) return;
    var r = await M.apri(es.nome, new TextEncoder().encode(es.xml));
    stato.elementi = r.elementi;
    stato.ignorati = [];
    stato.scelto = 0;
    stato.esempio = true;
    mostra();
  }

  // ------------------------------------------------------------------
  // Esportazioni
  // ------------------------------------------------------------------
  function scarica(bytes, nome, tipo) {
    var url = URL.createObjectURL(new Blob([bytes], { type: tipo || 'application/octet-stream' }));
    var a = h('a', { href: url, download: nome, hidden: true });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 60000);
  }

  function oggi() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function scaricaExcel() {
    var fogli = M.fogliDaFatture(stato.elementi);
    var quante = fogli[0].righe.length;
    if (!quante) {
      annuncia('Non ci sono fatture da esportare.');
      return;
    }
    var nome;
    if (quante === 1) {
      var unica = stato.elementi.filter(function (e) {
        return e.genere === 'fattura';
      })[0].documento;
      nome = 'fattura-' + String(unica.numero || 'senza-numero').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) + '.xlsx';
    } else {
      nome = 'fatture-' + oggi() + '.xlsx';
    }
    scarica(M.creaXlsx(fogli), nome, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    annuncia('Scaricato ' + nome + ' con ' + quante + (quante === 1 ? ' fattura.' : ' fatture.'));
  }

  // Testo da incollare in Excel o Fogli: separato da tabulazioni, decimali con la virgola.
  function testoRighe() {
    var foglio = M.fogliDaFatture(stato.elementi)[1];
    var righe = [
      foglio.colonne
        .map(function (c) {
          return c.titolo;
        })
        .join('\t')
    ];
    foglio.righe.forEach(function (riga) {
      righe.push(
        riga
          .map(function (valore, i) {
            var tipo = foglio.colonne[i].tipo;
            var v = valore === null || valore === undefined ? '' : String(valore);
            if (!v) return '';
            if (tipo === 'data') return data(v);
            if ((tipo === 'importo' || tipo === 'numero') && /^-?\d*\.?\d+$/.test(v)) return v.replace('.', ',');
            v = v.replace(/[\t\r\n]+/g, ' ');
            // evita che il foglio di calcolo scambi il testo per una formula
            if (/^[=+\-@]/.test(v)) v = '⁠' + v;
            return v;
          })
          .join('\t')
      );
    });
    return { testo: righe.join('\n'), quante: foglio.righe.length };
  }

  function copia(testo, messaggio) {
    var mostraRipiego = function () {
      var area = $('copia-manuale');
      var t = $('copia-testo');
      t.value = testo;
      area.hidden = false;
      t.focus();
      t.select();
      annuncia('Seleziona il testo e copialo a mano.');
    };
    if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
      mostraRipiego();
      return;
    }
    navigator.clipboard.writeText(testo).then(function () {
      $('copia-manuale').hidden = true;
      annuncia(messaggio);
    }, mostraRipiego);
  }

  function copiaRighe() {
    var r = testoRighe();
    if (!r.quante) {
      annuncia('Non ci sono righe da copiare.');
      return;
    }
    copia(r.testo, (r.quante === 1 ? '1 riga copiata' : r.quante + ' righe copiate') + ': incollale in Excel o in Fogli Google.');
  }

  function scaricaXml() {
    var el = stato.elementi[stato.scelto];
    if (!el || !el.xml) return;
    var nome = nomeSicuro(el.nome, 'fattura.xml');
    if (!/\.xml$/i.test(nome)) nome += '.xml';
    scarica(el.xml, nome, 'application/xml');
    annuncia('Scaricato ' + nome + '.');
  }

  // ------------------------------------------------------------------
  // Avvio
  // ------------------------------------------------------------------
  function avvia() {
    var input = $('file');
    var zona = $('zona');
    var scegliFile = $('scegli');

    input.addEventListener('change', function () {
      var lista = input.files;
      apriFile(lista).then(function () {
        input.value = '';
      });
    });

    scegliFile.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        input.click();
      }
    });

    var profondita = 0;
    document.addEventListener('dragenter', function (e) {
      if (!e.dataTransfer || Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') < 0) return;
      e.preventDefault();
      profondita++;
      zona.classList.add('sopra');
    });
    document.addEventListener('dragover', function (e) {
      if (!e.dataTransfer || Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') < 0) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    });
    document.addEventListener('dragleave', function () {
      profondita = Math.max(0, profondita - 1);
      if (!profondita) zona.classList.remove('sopra');
    });
    document.addEventListener('drop', function (e) {
      if (!e.dataTransfer || !e.dataTransfer.files || !e.dataTransfer.files.length) return;
      e.preventDefault();
      profondita = 0;
      zona.classList.remove('sopra');
      apriFile(e.dataTransfer.files);
    });

    $('cmd-stampa').addEventListener('click', function () {
      window.print();
    });
    $('cmd-excel').addEventListener('click', scaricaExcel);
    $('cmd-copia').addEventListener('click', copiaRighe);
    $('cmd-xml').addEventListener('click', scaricaXml);
    $('cmd-chiudi').addEventListener('click', function () {
      stato.elementi = [];
      stato.ignorati = [];
      stato.scelto = 0;
      mostra();
      annuncia('Documenti chiusi.');
    });

    caricaEsempio();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', avvia);
  else avvia();
})();
