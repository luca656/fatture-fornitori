/*
 * Motore di lettura delle fatture elettroniche italiane (formato FatturaPA).
 *
 * Legge file XML, file firmati P7M (CAdES) e archivi ZIP, e li trasforma in un
 * modello semplice da mostrare. Funziona nel browser e in Node, senza librerie
 * esterne e senza alcuna richiesta di rete: i file restano sul dispositivo.
 *
 * Le tabelle dei codici seguono le specifiche tecniche dell'Agenzia delle
 * Entrate (versione 1.9, più il codice RF21 della versione 1.10). Le descrizioni
 * sono in linguaggio corrente e non citano articoli di legge, che cambiano con
 * il Testo unico IVA. Un codice non presente in tabella non è un errore: viene
 * mostrato così com'è.
 */
(function (radice, fabbrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabbrica();
  else radice.FatturaMotore = fabbrica();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ------------------------------------------------------------------
  // Limiti di sicurezza (file malformati o costruiti apposta)
  // ------------------------------------------------------------------
  var LIMITI = {
    byteFile: 40 * 1024 * 1024, // dimensione massima di un singolo file
    vociZip: 3000, // numero massimo di file dentro uno ZIP
    byteZipTotali: 300 * 1024 * 1024, // totale decompresso da uno ZIP
    profondita: 6, // buste una dentro l'altra (firma di una firma, ecc.)
    nodiAsn1: 200000,
    profonditaXml: 200
  };

  // ------------------------------------------------------------------
  // Tabelle dei codici
  // ------------------------------------------------------------------
  var TIPO_DOCUMENTO = {
    TD01: 'Fattura',
    TD02: 'Acconto o anticipo su fattura',
    TD03: 'Acconto o anticipo su parcella',
    TD04: 'Nota di credito',
    TD05: 'Nota di debito',
    TD06: 'Parcella',
    TD07: 'Fattura semplificata',
    TD08: 'Nota di credito semplificata',
    TD09: 'Nota di debito semplificata',
    TD16: 'Integrazione fattura per inversione contabile interna',
    TD17: 'Integrazione o autofattura per acquisto di servizi dall’estero',
    TD18: 'Integrazione per acquisto di beni intracomunitari',
    TD19: 'Integrazione o autofattura per acquisto di beni da soggetto non residente',
    TD20: 'Autofattura per regolarizzazione e integrazione delle fatture',
    TD21: 'Autofattura per splafonamento',
    TD22: 'Estrazione di beni da deposito IVA',
    TD23: 'Estrazione di beni da deposito IVA con versamento dell’IVA',
    TD24: 'Fattura differita',
    TD25: 'Fattura differita (triangolazione interna)',
    TD26: 'Cessione di beni ammortizzabili e passaggi interni',
    TD27: 'Fattura per autoconsumo o cessioni gratuite senza rivalsa',
    TD28: 'Acquisti da San Marino con IVA (fattura cartacea)',
    TD29: 'Comunicazione per omessa o irregolare fatturazione'
  };

  var REGIME_FISCALE = {
    RF01: 'Ordinario',
    RF02: 'Contribuenti minimi',
    RF04: 'Agricoltura, attività connesse e pesca',
    RF05: 'Vendita di sali e tabacchi',
    RF06: 'Commercio di fiammiferi',
    RF07: 'Editoria',
    RF08: 'Gestione di servizi di telefonia pubblica',
    RF09: 'Rivendita di documenti di trasporto pubblico e di sosta',
    RF10: 'Intrattenimenti, giochi e altre attività soggette all’imposta sugli intrattenimenti',
    RF11: 'Agenzie di viaggi e turismo',
    RF12: 'Agriturismo',
    RF13: 'Vendite a domicilio',
    RF14: 'Rivendita di beni usati, oggetti d’arte, antiquariato o da collezione',
    RF15: 'Agenzie di vendite all’asta di oggetti d’arte, antiquariato o da collezione',
    RF16: 'IVA per cassa verso la pubblica amministrazione',
    RF17: 'IVA per cassa',
    RF18: 'Altro',
    RF19: 'Regime forfettario',
    RF20: 'Regime transfrontaliero di franchigia IVA',
    RF21: 'Regime forfettario per organizzazioni di volontariato e associazioni di promozione sociale'
  };

  var NATURA = {
    N1: 'Escluse dalla base imponibile',
    N2: 'Non soggette',
    'N2.1': 'Non soggette a IVA per mancanza del requisito di territorialità',
    'N2.2': 'Non soggette, altri casi',
    N3: 'Non imponibili',
    'N3.1': 'Non imponibili, esportazioni',
    'N3.2': 'Non imponibili, cessioni intracomunitarie',
    'N3.3': 'Non imponibili, cessioni verso San Marino',
    'N3.4': 'Non imponibili, operazioni assimilate alle esportazioni',
    'N3.5': 'Non imponibili, a seguito di dichiarazioni d’intento',
    'N3.6': 'Non imponibili, altre operazioni che non concorrono al plafond',
    N4: 'Esenti',
    N5: 'Regime del margine, IVA non esposta in fattura',
    N6: 'Inversione contabile',
    'N6.1': 'Inversione contabile, rottami e altri materiali di recupero',
    'N6.2': 'Inversione contabile, oro e argento',
    'N6.3': 'Inversione contabile, subappalto nel settore edile',
    'N6.4': 'Inversione contabile, cessione di fabbricati',
    'N6.5': 'Inversione contabile, telefoni cellulari',
    'N6.6': 'Inversione contabile, prodotti elettronici',
    'N6.7': 'Inversione contabile, prestazioni del comparto edile e settori connessi',
    'N6.8': 'Inversione contabile, settore energetico',
    'N6.9': 'Inversione contabile, altri casi',
    N7: 'IVA assolta in altro Stato UE'
  };

  var MODALITA_PAGAMENTO = {
    MP01: 'Contanti',
    MP02: 'Assegno',
    MP03: 'Assegno circolare',
    MP04: 'Contanti presso Tesoreria',
    MP05: 'Bonifico',
    MP06: 'Vaglia cambiario',
    MP07: 'Bollettino bancario',
    MP08: 'Carta di pagamento',
    MP09: 'RID',
    MP10: 'RID utenze',
    MP11: 'RID veloce',
    MP12: 'RIBA',
    MP13: 'MAV',
    MP14: 'Quietanza erario',
    MP15: 'Giroconto su conti di contabilità speciale',
    MP16: 'Domiciliazione bancaria',
    MP17: 'Domiciliazione postale',
    MP18: 'Bollettino di conto corrente postale',
    MP19: 'SEPA Direct Debit',
    MP20: 'SEPA Direct Debit CORE',
    MP21: 'SEPA Direct Debit B2B',
    MP22: 'Trattenuta su somme già riscosse',
    MP23: 'PagoPA'
  };

  var CONDIZIONI_PAGAMENTO = {
    TP01: 'Pagamento a rate',
    TP02: 'Pagamento completo',
    TP03: 'Anticipo'
  };

  var ESIGIBILITA_IVA = {
    I: 'Esigibilità immediata',
    D: 'Esigibilità differita',
    S: 'Scissione dei pagamenti'
  };

  var TIPO_RITENUTA = {
    RT01: 'Ritenuta persone fisiche',
    RT02: 'Ritenuta persone giuridiche',
    RT03: 'Contributo INPS',
    RT04: 'Contributo ENASARCO',
    RT05: 'Contributo ENPAM',
    RT06: 'Altro contributo previdenziale'
  };

  var TIPO_CASSA = {
    TC01: 'Cassa avvocati e procuratori legali',
    TC02: 'Cassa dottori commercialisti',
    TC03: 'Cassa geometri',
    TC04: 'Cassa ingegneri e architetti liberi professionisti',
    TC05: 'Cassa del notariato',
    TC06: 'Cassa ragionieri e periti commerciali',
    TC07: 'ENASARCO (agenti e rappresentanti di commercio)',
    TC08: 'ENPACL (consulenti del lavoro)',
    TC09: 'ENPAM (medici)',
    TC10: 'ENPAF (farmacisti)',
    TC11: 'ENPAV (veterinari)',
    TC12: 'ENPAIA (impiegati dell’agricoltura)',
    TC13: 'Fondo previdenza impiegati imprese di spedizione e agenzie marittime',
    TC14: 'INPGI (giornalisti)',
    TC15: 'ONAOSI (orfani dei sanitari)',
    TC16: 'CASAGIT (assistenza integrativa giornalisti)',
    TC17: 'EPPI (periti industriali)',
    TC18: 'EPAP (ente pluricategoriale)',
    TC19: 'ENPAB (biologi)',
    TC20: 'ENPAPI (professione infermieristica)',
    TC21: 'ENPAP (psicologi)',
    TC22: 'INPS'
  };

  var TIPO_CESSIONE = {
    SC: 'Sconto',
    PR: 'Premio',
    AB: 'Abbuono',
    AC: 'Spesa accessoria'
  };

  var FORMATO_TRASMISSIONE = {
    FPA12: 'Fattura verso la pubblica amministrazione',
    FPR12: 'Fattura verso privati',
    FSM10: 'Fattura semplificata'
  };

  var SOGGETTO_EMITTENTE = {
    CC: 'Emessa dal cliente (cessionario o committente)',
    TZ: 'Emessa da un terzo'
  };

  var SOCIO_UNICO = { SU: 'Socio unico', SM: 'Più soci' };
  var STATO_LIQUIDAZIONE = { LS: 'In liquidazione', LN: 'Non in liquidazione' };

  var NOTIFICHE_SDI = {
    RicevutaConsegna: 'Ricevuta di consegna',
    NotificaMancataConsegna: 'Notifica di mancata consegna',
    RicevutaImpossibilitaRecapito: 'Ricevuta di impossibilità di recapito',
    NotificaScarto: 'Notifica di scarto',
    RicevutaScarto: 'Ricevuta di scarto',
    NotificaEsito: 'Notifica di esito',
    NotificaEsitoCommittente: 'Notifica di esito del committente',
    ScartoEsitoCommittente: 'Scarto dell’esito del committente',
    NotificaDecorrenzaTermini: 'Notifica di decorrenza dei termini',
    AttestazioneTrasmissioneFattura: 'Attestazione di avvenuta trasmissione',
    FileMetadati: 'File dei metadati',
    MetadatiInvioFile: 'File dei metadati'
  };

  var ETICHETTE_GENERICHE = {
    IdentificativoSdI: 'Identificativo SdI',
    NomeFile: 'Nome del file',
    Hash: 'Impronta del file',
    DataOraRicezione: 'Data e ora di ricezione',
    DataOraConsegna: 'Data e ora di consegna',
    DataMessaInDisposizione: 'Data di messa a disposizione',
    Destinatario: 'Destinatario',
    Codice: 'Codice',
    Descrizione: 'Descrizione',
    Suggerimento: 'Suggerimento',
    MessageId: 'Identificativo del messaggio',
    PecMessageId: 'Identificativo del messaggio PEC',
    Note: 'Note',
    ListaErrori: 'Errori',
    Errore: 'Errore',
    RiferimentoFattura: 'Riferimento alla fattura',
    NumeroFattura: 'Numero fattura',
    AnnoFattura: 'Anno fattura',
    PosizioneFattura: 'Posizione nel file',
    RiferimentoArchivio: 'Riferimento all’archivio',
    Esito: 'Esito',
    EsitoCommittente: 'Esito del committente',
    CodiceDestinatario: 'Codice destinatario',
    Formato: 'Formato',
    TentativiInvio: 'Tentativi di invio',
    IdentificativoSdINotifica: 'Identificativo SdI della notifica'
  };

  function etichetta(tabella, codice) {
    if (!codice) return '';
    return Object.prototype.hasOwnProperty.call(tabella, codice) ? tabella[codice] : '';
  }

  // ------------------------------------------------------------------
  // Byte e testo
  // ------------------------------------------------------------------
  function comeBytes(dati) {
    if (dati instanceof Uint8Array) return dati;
    if (dati instanceof ArrayBuffer) return new Uint8Array(dati);
    if (dati && dati.buffer instanceof ArrayBuffer) return new Uint8Array(dati.buffer, dati.byteOffset, dati.byteLength);
    throw new Error('Dati non leggibili.');
  }

  function latin1(b, da, a) {
    var out = '';
    for (var i = da; i < a; i += 8192) {
      out += String.fromCharCode.apply(null, b.subarray(i, Math.min(a, i + 8192)));
    }
    return out;
  }

  function unisci(pezzi) {
    var totale = 0;
    for (var i = 0; i < pezzi.length; i++) totale += pezzi[i].length;
    var out = new Uint8Array(totale);
    var pos = 0;
    for (var j = 0; j < pezzi.length; j++) {
      out.set(pezzi[j], pos);
      pos += pezzi[j].length;
    }
    return out;
  }

  function cerca(b, ago, da, a) {
    var fine = (a === undefined ? b.length : a) - ago.length;
    esterno: for (var i = da || 0; i <= fine; i++) {
      for (var j = 0; j < ago.length; j++) if (b[i + j] !== ago[j]) continue esterno;
      return i;
    }
    return -1;
  }

  function cercaUltimo(b, ago) {
    esterno: for (var i = b.length - ago.length; i >= 0; i--) {
      for (var j = 0; j < ago.length; j++) if (b[i + j] !== ago[j]) continue esterno;
      return i;
    }
    return -1;
  }

  function asciiBytes(s) {
    var out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
    return out;
  }

  function esadecimale(b) {
    var out = '';
    for (var i = 0; i < b.length; i++) out += (b[i] < 16 ? '0' : '') + b[i].toString(16);
    return out;
  }

  // Salta BOM UTF-8 e spazi iniziali: restituisce la posizione del primo byte utile.
  function primoByteUtile(b) {
    var i = 0;
    if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) i = 3;
    while (i < b.length && (b[i] === 0x20 || b[i] === 0x09 || b[i] === 0x0a || b[i] === 0x0d)) i++;
    return i;
  }

  // ------------------------------------------------------------------
  // Base64 (tollerante: ignora a capo, spazi e intestazioni PEM)
  // ------------------------------------------------------------------
  var B64 = (function () {
    var t = new Int16Array(256).fill(-1);
    var alfabeto = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    for (var i = 0; i < alfabeto.length; i++) t[alfabeto.charCodeAt(i)] = i;
    t[45] = 62; // '-' (variante URL)
    t[95] = 63; // '_'
    return t;
  })();

  function decodificaBase64Bytes(b, da) {
    var out = new Uint8Array(Math.floor(((b.length - (da || 0)) * 3) / 4) + 3);
    var n = 0;
    var acc = 0;
    var bit = 0;
    for (var i = da || 0; i < b.length; i++) {
      var c = b[i];
      if (c === 0x2d && b[i + 1] === 0x2d) {
        // riga "-----BEGIN ...-----" o "-----END ...-----": salta fino a fine riga
        while (i < b.length && b[i] !== 0x0a) i++;
        continue;
      }
      var v = B64[c];
      if (v < 0) continue;
      acc = (acc << 6) | v;
      bit += 6;
      if (bit >= 8) {
        bit -= 8;
        out[n++] = (acc >> bit) & 0xff;
      }
    }
    return out.subarray(0, n);
  }

  function decodificaBase64(testo) {
    return decodificaBase64Bytes(asciiBytes(String(testo)), 0);
  }

  function sembraBase64(b, da) {
    var validi = 0;
    var fine = Math.min(b.length, da + 4000);
    for (var i = da; i < fine; i++) {
      var c = b[i];
      if (c === 0x0a || c === 0x0d || c === 0x20 || c === 0x09 || c === 0x3d) continue;
      if (B64[c] < 0 || c === 0x2d || c === 0x5f) return false;
      validi++;
    }
    return validi >= 24;
  }

  // ------------------------------------------------------------------
  // ASN.1 (BER/DER): serve per aprire le buste firmate P7M
  // ------------------------------------------------------------------
  function leggiAsn1(b, pos, limite, profondita, stato) {
    if (profondita > 64) throw new Error('struttura troppo annidata');
    if (++stato.nodi > LIMITI.nodiAsn1) throw new Error('struttura troppo grande');
    if (pos + 2 > limite) throw new Error('fine del file inattesa');
    var inizio = pos;
    var primo = b[pos++];
    var numero = primo & 0x1f;
    if (numero === 0x1f) {
      numero = 0;
      var c;
      do {
        if (pos >= limite) throw new Error('fine del file inattesa');
        c = b[pos++];
        numero = numero * 128 + (c & 0x7f);
      } while (c & 0x80);
    }
    if (pos >= limite) throw new Error('fine del file inattesa');
    var l = b[pos++];
    var lunghezza;
    if (l < 0x80) lunghezza = l;
    else if (l === 0x80) lunghezza = -1;
    else {
      var quanti = l & 0x7f;
      if (quanti > 6) throw new Error('lunghezza non valida');
      lunghezza = 0;
      for (var i = 0; i < quanti; i++) {
        if (pos >= limite) throw new Error('fine del file inattesa');
        lunghezza = lunghezza * 256 + b[pos++];
      }
    }
    var nodo = {
      classe: primo >> 6,
      costruito: (primo & 0x20) !== 0,
      numero: numero,
      inizio: inizio,
      da: pos,
      a: 0,
      fine: 0,
      figli: null
    };
    if (lunghezza >= 0) {
      if (pos + lunghezza > limite) throw new Error('il file è troncato');
      nodo.a = nodo.fine = pos + lunghezza;
      if (nodo.costruito) {
        nodo.figli = [];
        var p = pos;
        while (p < nodo.a) {
          var f = leggiAsn1(b, p, nodo.a, profondita + 1, stato);
          nodo.figli.push(f);
          p = f.fine;
        }
      }
    } else {
      if (!nodo.costruito) throw new Error('lunghezza indefinita non ammessa');
      nodo.figli = [];
      var q = pos;
      for (;;) {
        if (q + 2 > limite) throw new Error('il file è troncato');
        if (b[q] === 0 && b[q + 1] === 0) {
          nodo.a = q;
          nodo.fine = q + 2;
          break;
        }
        var g = leggiAsn1(b, q, limite, profondita + 1, stato);
        nodo.figli.push(g);
        q = g.fine;
      }
    }
    return nodo;
  }

  function universale(n, numero) {
    return !!n && n.classe === 0 && n.numero === numero;
  }

  function contesto(n, numero) {
    return !!n && n.classe === 2 && n.numero === numero;
  }

  function oidTesto(b, n) {
    if (!universale(n, 6)) return '';
    var parti = [];
    var valore = 0;
    var primo = true;
    for (var i = n.da; i < n.a; i++) {
      valore = valore * 128 + (b[i] & 0x7f);
      if (!(b[i] & 0x80)) {
        if (primo) {
          var x = valore < 40 ? 0 : valore < 80 ? 1 : 2;
          parti.push(x, valore - x * 40);
          primo = false;
        } else parti.push(valore);
        valore = 0;
      }
    }
    return parti.join('.');
  }

  function stringaAsn1(b, n) {
    if (!n || n.costruito || n.classe !== 0) return '';
    var dati = b.subarray(n.da, n.a);
    try {
      if (n.numero === 12) return new TextDecoder('utf-8').decode(dati);
      if (n.numero === 30) return new TextDecoder('utf-16be').decode(dati);
    } catch (e) {
      /* prosegue con la lettura semplice */
    }
    return latin1(dati, 0, dati.length);
  }

  // UTCTime (AAMMGGHHMMSSZ) o GeneralizedTime (AAAAMMGGHHMMSSZ) -> ISO 8601 UTC
  function tempoAsn1(b, n) {
    if (!n || n.classe !== 0 || (n.numero !== 23 && n.numero !== 24)) return '';
    var s = latin1(b, n.da, n.a);
    var m = n.numero === 23 ? /^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?/.exec(s) : /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?/.exec(s);
    if (!m) return '';
    var anno = m[1];
    if (n.numero === 23) anno = (parseInt(anno, 10) >= 50 ? '19' : '20') + anno;
    return anno + '-' + m[2] + '-' + m[3] + 'T' + m[4] + ':' + m[5] + ':' + (m[6] || '00') + 'Z';
  }

  var OID_BUSTA_FIRMATA = '1.2.840.113549.1.7.2';
  var OID_DATA_FIRMA = '1.2.840.113549.1.9.5';

  function raccogliOttetti(b, n, out) {
    if (!n) return;
    if (!n.costruito) {
      out.push(b.subarray(n.da, n.a));
      return;
    }
    for (var i = 0; i < n.figli.length; i++) raccogliOttetti(b, n.figli[i], out);
  }

  function leggiNomeX509(b, nome) {
    var out = {};
    if (!nome || !nome.figli) return out;
    for (var i = 0; i < nome.figli.length; i++) {
      var gruppo = nome.figli[i];
      if (!gruppo.figli) continue;
      for (var j = 0; j < gruppo.figli.length; j++) {
        var coppia = gruppo.figli[j];
        if (!coppia.figli || coppia.figli.length < 2) continue;
        var oid = oidTesto(b, coppia.figli[0]);
        if (oid && !(oid in out)) out[oid] = stringaAsn1(b, coppia.figli[1]).trim();
      }
    }
    return out;
  }

  function leggiCertificato(b, cert) {
    var tbs = cert.figli && cert.figli[0];
    if (!universale(tbs, 16) || !tbs.figli) return null;
    var t = tbs.figli;
    var k = 0;
    if (contesto(t[k], 0)) k++; // versione
    var seriale = t[k++];
    k++; // algoritmo di firma
    var emittente = t[k++];
    k++; // validità
    var soggetto = t[k];
    if (!universale(seriale, 2) || !universale(emittente, 16) || !universale(soggetto, 16)) return null;
    return {
      seriale: esadecimale(b.subarray(seriale.da, seriale.a)),
      emittente: esadecimale(b.subarray(emittente.inizio, emittente.fine)),
      soggetto: leggiNomeX509(b, soggetto)
    };
  }

  function nomeFirmatario(sog) {
    var nome = sog['2.5.4.3'] || [sog['2.5.4.42'], sog['2.5.4.4']].filter(Boolean).join(' ');
    return { nome: nome || '', organizzazione: sog['2.5.4.10'] || '' };
  }

  function leggiFirmatari(b, sd) {
    var certificati = [];
    var infoFirme = null;
    for (var i = 0; i < sd.figli.length; i++) {
      var n = sd.figli[i];
      if (contesto(n, 0) && n.figli) {
        for (var j = 0; j < n.figli.length; j++) {
          if (universale(n.figli[j], 16)) {
            var c = leggiCertificato(b, n.figli[j]);
            if (c) certificati.push(c);
          }
        }
      }
      if (universale(n, 17)) infoFirme = n; // l'ultimo SET è l'elenco delle firme
    }
    var firmatari = [];
    if (!infoFirme || !infoFirme.figli) return firmatari;
    for (var s = 0; s < infoFirme.figli.length; s++) {
      var si = infoFirme.figli[s];
      if (!universale(si, 16) || !si.figli || !universale(si.figli[0], 2)) continue;
      var sid = si.figli[1];
      var cert = null;
      if (universale(sid, 16) && sid.figli && sid.figli.length >= 2) {
        var emittente = esadecimale(b.subarray(sid.figli[0].inizio, sid.figli[0].fine));
        var seriale = esadecimale(b.subarray(sid.figli[1].da, sid.figli[1].a));
        for (var x = 0; x < certificati.length; x++) {
          if (certificati[x].seriale === seriale && certificati[x].emittente === emittente) cert = certificati[x];
        }
      }
      if (!cert && certificati.length === 1) cert = certificati[0];
      var dataFirma = '';
      for (var y = 2; y < si.figli.length; y++) {
        var attributi = si.figli[y];
        if (!contesto(attributi, 0) || !attributi.figli) continue;
        for (var z = 0; z < attributi.figli.length; z++) {
          var attr = attributi.figli[z];
          if (!attr.figli || attr.figli.length < 2) continue;
          if (oidTesto(b, attr.figli[0]) === OID_DATA_FIRMA && attr.figli[1].figli) {
            dataFirma = tempoAsn1(b, attr.figli[1].figli[0]);
          }
        }
      }
      var chi = cert ? nomeFirmatario(cert.soggetto) : { nome: '', organizzazione: '' };
      firmatari.push({ nome: chi.nome, organizzazione: chi.organizzazione, dataFirma: dataFirma });
    }
    return firmatari;
  }

  /**
   * Apre una busta firmata P7M (CMS SignedData) e restituisce il documento
   * contenuto. La firma NON viene verificata: si legge solo cosa c'è dentro.
   */
  function estraiDaP7m(dati) {
    var b = comeBytes(dati);
    var radiceAsn = leggiAsn1(b, 0, b.length, 0, { nodi: 0 });
    if (!universale(radiceAsn, 16) || !radiceAsn.figli || radiceAsn.figli.length < 2) throw new Error('non è una busta firmata');
    if (oidTesto(b, radiceAsn.figli[0]) !== OID_BUSTA_FIRMATA) throw new Error('non è una busta firmata');
    var esplicito = radiceAsn.figli[1];
    var sd = esplicito.figli && esplicito.figli[0];
    if (!universale(sd, 16) || !sd.figli) throw new Error('busta firmata non valida');
    var f = sd.figli;
    var i = 0;
    if (universale(f[i], 2)) i++; // versione
    if (universale(f[i], 17)) i++; // algoritmi di impronta
    var incapsulato = f[i];
    if (!universale(incapsulato, 16) || !incapsulato.figli) throw new Error('busta firmata non valida');
    var contenitore = incapsulato.figli[1];
    if (!contenitore) {
      var errore = new Error('firma separata');
      errore.firmaSeparata = true;
      throw errore;
    }
    var pezzi = [];
    if (contenitore.figli) for (var k = 0; k < contenitore.figli.length; k++) raccogliOttetti(b, contenitore.figli[k], pezzi);
    else pezzi.push(b.subarray(contenitore.da, contenitore.a));
    var contenuto = pezzi.length === 1 ? pezzi[0] : unisci(pezzi);
    var firmatari = [];
    try {
      firmatari = leggiFirmatari(b, sd);
    } catch (e) {
      firmatari = [];
    }
    return { contenuto: contenuto, firmatari: firmatari };
  }

  // Ultima risorsa per buste non standard: ritaglia l'XML cercandone inizio e fine.
  function recuperaXmlGrezzo(b) {
    var inizio = cerca(b, asciiBytes('<?xml'), 0);
    if (inizio < 0) {
      var p = cerca(b, asciiBytes('FatturaElettronica'), 0);
      if (p < 0) return null;
      inizio = p;
      while (inizio > 0 && b[inizio] !== 0x3c && p - inizio < 40) inizio--;
      if (b[inizio] !== 0x3c) return null;
    }
    var chiusura = cercaUltimo(b, asciiBytes('FatturaElettronicaSemplificata>'));
    var lunga = 'FatturaElettronicaSemplificata>'.length;
    if (chiusura < 0) {
      chiusura = cercaUltimo(b, asciiBytes('FatturaElettronica>'));
      lunga = 'FatturaElettronica>'.length;
    }
    if (chiusura < 0 || chiusura <= inizio) return null;
    return b.subarray(inizio, chiusura + lunga);
  }

  // ------------------------------------------------------------------
  // ZIP
  // ------------------------------------------------------------------
  function u16(b, p) {
    return b[p] | (b[p + 1] << 8);
  }

  function u32(b, p) {
    return (b[p] | (b[p + 1] << 8) | (b[p + 2] << 16) | (b[p + 3] << 24)) >>> 0;
  }

  function nomeZip(b, da, a, utf8) {
    var pezzo = b.subarray(da, a);
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(pezzo);
    } catch (e) {
      if (utf8) return new TextDecoder('utf-8').decode(pezzo);
      return new TextDecoder('windows-1252').decode(pezzo);
    }
  }

  async function decomprimi(dati, massimo) {
    if (typeof DecompressionStream !== 'function') {
      throw new Error('Questo browser non sa aprire gli archivi ZIP compressi. Aggiornalo oppure estrai i file e caricali uno per uno.');
    }
    var flusso = new Blob([dati]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    var lettore = flusso.getReader();
    var pezzi = [];
    var totale = 0;
    for (;;) {
      var passo = await lettore.read();
      if (passo.done) break;
      totale += passo.value.length;
      if (totale > massimo) {
        try {
          await lettore.cancel();
        } catch (e) {
          /* niente */
        }
        throw new Error('Il file è troppo grande.');
      }
      pezzi.push(passo.value);
    }
    return pezzi.length === 1 ? pezzi[0] : unisci(pezzi);
  }

  /**
   * Elenca i file di un archivio ZIP. Ogni voce ha `nome` e una funzione
   * `leggi()` che ne restituisce i byte (decomprimendo se serve).
   */
  function elencoZip(dati) {
    var b = comeBytes(dati);
    var firmaFine = -1;
    var minimo = Math.max(0, b.length - 22 - 65535);
    for (var i = b.length - 22; i >= minimo; i--) {
      if (b[i] === 0x50 && b[i + 1] === 0x4b && b[i + 2] === 0x05 && b[i + 3] === 0x06) {
        firmaFine = i;
        break;
      }
    }
    if (firmaFine < 0) throw new Error('L’archivio ZIP è danneggiato o incompleto.');
    var quante = u16(b, firmaFine + 10);
    var posizione = u32(b, firmaFine + 16);
    if (quante === 0xffff || posizione === 0xffffffff) throw new Error('Archivio ZIP troppo grande (formato ZIP64 non supportato).');
    var voci = [];
    var p = posizione;
    for (var n = 0; n < quante; n++) {
      if (p + 46 > b.length || u32(b, p) !== 0x02014b50) throw new Error('L’archivio ZIP è danneggiato.');
      var bandiere = u16(b, p + 8);
      var metodo = u16(b, p + 10);
      var compresso = u32(b, p + 20);
      var reale = u32(b, p + 24);
      var lungNome = u16(b, p + 28);
      var lungExtra = u16(b, p + 30);
      var lungCommento = u16(b, p + 32);
      var locale = u32(b, p + 42);
      var nome = nomeZip(b, p + 46, p + 46 + lungNome, (bandiere & 0x0800) !== 0);
      p += 46 + lungNome + lungExtra + lungCommento;
      voci.push(creaVoceZip(b, nome, bandiere, metodo, compresso, reale, locale));
    }
    return voci;
  }

  function creaVoceZip(b, nome, bandiere, metodo, compresso, reale, locale) {
    return {
      nome: nome,
      dimensione: reale,
      cartella: /\/$/.test(nome),
      protetto: (bandiere & 1) !== 0,
      leggi: async function () {
        if (bandiere & 1) throw new Error('Il file è protetto da password.');
        if (compresso === 0xffffffff || reale === 0xffffffff) throw new Error('File troppo grande.');
        if (reale > LIMITI.byteFile) throw new Error('Il file è troppo grande.');
        if (locale + 30 > b.length || u32(b, locale) !== 0x04034b50) throw new Error('L’archivio ZIP è danneggiato.');
        var inizio = locale + 30 + u16(b, locale + 26) + u16(b, locale + 28);
        if (inizio + compresso > b.length) throw new Error('L’archivio ZIP è incompleto.');
        var grezzo = b.subarray(inizio, inizio + compresso);
        if (metodo === 0) return grezzo;
        if (metodo === 8) return decomprimi(grezzo, LIMITI.byteFile);
        throw new Error('Metodo di compressione non supportato.');
      }
    };
  }

  // ------------------------------------------------------------------
  // XML
  // ------------------------------------------------------------------
  function decodificaXml(dati) {
    var b = comeBytes(dati);
    var da = 0;
    var utf16 = '';
    if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) da = 3;
    else if (b[0] === 0xff && b[1] === 0xfe) {
      da = 2;
      utf16 = 'utf-16le';
    } else if (b[0] === 0xfe && b[1] === 0xff) {
      da = 2;
      utf16 = 'utf-16be';
    } else if (b[0] === 0x3c && b[1] === 0x00) utf16 = 'utf-16le';
    else if (b[0] === 0x00 && b[1] === 0x3c) utf16 = 'utf-16be';
    var corpo = da ? b.subarray(da) : b;
    if (utf16) return { testo: new TextDecoder(utf16).decode(corpo), codifica: utf16 };
    // Molti programmi dichiarano una codifica e ne usano un'altra: prima si
    // prova UTF-8 in modo rigoroso, poi quella dichiarata, infine Windows-1252.
    try {
      return { testo: new TextDecoder('utf-8', { fatal: true }).decode(corpo), codifica: 'utf-8' };
    } catch (e) {
      /* non è UTF-8 valido */
    }
    var testa = latin1(corpo, 0, Math.min(corpo.length, 400));
    var m = /<\?xml[^>]*?encoding\s*=\s*["']\s*([A-Za-z0-9._:-]+)\s*["']/i.exec(testa);
    var dichiarata = m ? m[1].toLowerCase() : '';
    if (dichiarata && dichiarata !== 'utf-8' && dichiarata !== 'utf8') {
      try {
        return { testo: new TextDecoder(dichiarata).decode(corpo), codifica: dichiarata };
      } catch (e2) {
        /* etichetta sconosciuta */
      }
    }
    return { testo: new TextDecoder('windows-1252').decode(corpo), codifica: 'windows-1252' };
  }

  var ENTITA = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

  function sciogliEntita(s) {
    if (s.indexOf('&') < 0) return s;
    return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[A-Za-z]+);/g, function (tutto, nome) {
      if (nome.charAt(0) === '#') {
        var codice = nome.charAt(1) === 'x' || nome.charAt(1) === 'X' ? parseInt(nome.slice(2), 16) : parseInt(nome.slice(1), 10);
        if (!(codice >= 0 && codice <= 0x10ffff)) return tutto;
        try {
          return String.fromCodePoint(codice);
        } catch (e) {
          return tutto;
        }
      }
      return Object.prototype.hasOwnProperty.call(ENTITA, nome) ? ENTITA[nome] : tutto;
    });
  }

  function erroreXml(s, pos, messaggio) {
    var riga = 1;
    for (var i = 0; i < pos && i < s.length; i++) if (s.charCodeAt(i) === 10) riga++;
    var e = new Error(messaggio + ' (riga ' + riga + ')');
    e.xml = true;
    return e;
  }

  /**
   * Lettore XML essenziale e tollerante. Restituisce l'elemento radice:
   * { nome, locale, attr, figli, testo }. `locale` è il nome senza prefisso.
   * Non risolve DTD né entità esterne.
   */
  function analizzaXml(s) {
    var n = s.length;
    var documento = { nome: '#documento', locale: '#documento', attr: {}, figli: [], testo: '' };
    var pila = [documento];
    var i = 0;
    var reAttr = /([^\s=\/<>"']+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    while (i < n) {
      var lt = s.indexOf('<', i);
      var cima = pila[pila.length - 1];
      if (lt < 0) {
        if (pila.length > 1) cima.testo += sciogliEntita(s.slice(i));
        break;
      }
      if (lt > i && pila.length > 1) cima.testo += sciogliEntita(s.slice(i, lt));
      var secondo = s.charCodeAt(lt + 1);
      if (secondo === 33) {
        // '<!'
        if (s.startsWith('<!--', lt)) {
          var fineCommento = s.indexOf('-->', lt + 4);
          if (fineCommento < 0) throw erroreXml(s, lt, 'Commento non chiuso');
          i = fineCommento + 3;
          continue;
        }
        if (s.startsWith('<![CDATA[', lt)) {
          var fineCdata = s.indexOf(']]>', lt + 9);
          if (fineCdata < 0) throw erroreXml(s, lt, 'Sezione CDATA non chiusa');
          cima.testo += s.slice(lt + 9, fineCdata);
          i = fineCdata + 3;
          continue;
        }
        // DOCTYPE o simili: si salta, tenendo conto delle parentesi quadre
        var livello = 0;
        var j = lt + 2;
        for (; j < n; j++) {
          var ch = s.charCodeAt(j);
          if (ch === 91) livello++;
          else if (ch === 93) livello--;
          else if (ch === 62 && livello <= 0) break;
        }
        if (j >= n) throw erroreXml(s, lt, 'Dichiarazione non chiusa');
        i = j + 1;
        continue;
      }
      if (secondo === 63) {
        // '<?'
        var fineIstr = s.indexOf('?>', lt + 2);
        if (fineIstr < 0) throw erroreXml(s, lt, 'Intestazione XML non chiusa');
        i = fineIstr + 2;
        continue;
      }
      if (secondo === 47) {
        // '</'
        var fineChiusura = s.indexOf('>', lt + 2);
        if (fineChiusura < 0) throw erroreXml(s, lt, 'Il file è troncato');
        var nomeChiusura = s.slice(lt + 2, fineChiusura).trim();
        if (pila.length < 2) throw erroreXml(s, lt, 'Chiusura inattesa di <' + nomeChiusura + '>');
        if (cima.nome !== nomeChiusura) {
          throw erroreXml(s, lt, 'Trovata la chiusura di <' + nomeChiusura + '> ma era aperto <' + cima.nome + '>');
        }
        pila.pop();
        i = fineChiusura + 1;
        continue;
      }
      // Tag di apertura: cerca '>' fuori dalle virgolette
      var k = lt + 1;
      var virgoletta = 0;
      for (; k < n; k++) {
        var c = s.charCodeAt(k);
        if (virgoletta) {
          if (c === virgoletta) virgoletta = 0;
        } else if (c === 34 || c === 39) virgoletta = c;
        else if (c === 62) break;
      }
      if (k >= n) throw erroreXml(s, lt, 'Il file è troncato');
      var autochiuso = s.charCodeAt(k - 1) === 47;
      var interno = s.slice(lt + 1, autochiuso ? k - 1 : k);
      var fineNome = interno.search(/[\s\/]/);
      var nome = fineNome < 0 ? interno : interno.slice(0, fineNome);
      if (!nome) throw erroreXml(s, lt, 'Tag senza nome');
      var attr = {};
      if (fineNome >= 0) {
        reAttr.lastIndex = 0;
        var resto = interno.slice(fineNome);
        var ma;
        while ((ma = reAttr.exec(resto))) attr[ma[1]] = sciogliEntita(ma[2] !== undefined ? ma[2] : ma[3]);
      }
      var duePunti = nome.indexOf(':');
      var elemento = { nome: nome, locale: duePunti < 0 ? nome : nome.slice(duePunti + 1), attr: attr, figli: [], testo: '' };
      cima.figli.push(elemento);
      if (!autochiuso) {
        if (pila.length > LIMITI.profonditaXml) throw erroreXml(s, lt, 'Struttura troppo annidata');
        pila.push(elemento);
      }
      i = k + 1;
    }
    if (pila.length > 1) throw erroreXml(s, n, 'Il file è incompleto: manca la chiusura di <' + pila[pila.length - 1].nome + '>');
    if (!documento.figli.length) throw erroreXml(s, 0, 'Il file non contiene dati');
    return documento.figli[0];
  }

  function figlio(el, nome) {
    if (!el) return null;
    for (var i = 0; i < el.figli.length; i++) if (el.figli[i].locale === nome) return el.figli[i];
    return null;
  }

  function figliDi(el, nome) {
    var out = [];
    if (!el) return out;
    for (var i = 0; i < el.figli.length; i++) if (el.figli[i].locale === nome) out.push(el.figli[i]);
    return out;
  }

  // Valore di testo seguendo un percorso di nomi: v(el, 'Sede', 'Comune')
  function v(el) {
    var corrente = el;
    for (var i = 1; i < arguments.length && corrente; i++) corrente = figlio(corrente, arguments[i]);
    return corrente ? corrente.testo.trim() : '';
  }

  function valori(el, nome) {
    return figliDi(el, nome)
      .map(function (e) {
        return e.testo.trim();
      })
      .filter(Boolean);
  }

  // ------------------------------------------------------------------
  // Numeri e date
  // ------------------------------------------------------------------
  var RE_DECIMALE = /^([+-]?)(\d*)(?:\.(\d*))?$/;

  function eNumero(s) {
    if (s === null || s === undefined) return false;
    var m = RE_DECIMALE.exec(String(s).trim());
    return !!m && (m[2] !== '' || (m[3] !== undefined && m[3] !== ''));
  }

  /**
   * Formatta un numero scritto con il punto ("1234.5") all'italiana ("1.234,50").
   * Lavora sul testo, senza passare da numeri in virgola mobile.
   */
  function formattaNumero(s, minimoDecimali) {
    if (s === null || s === undefined) return '';
    var t = String(s).trim();
    var m = RE_DECIMALE.exec(t);
    if (!m || (m[2] === '' && (m[3] === undefined || m[3] === ''))) return t;
    var min = minimoDecimali === undefined ? 2 : minimoDecimali;
    var intero = (m[2] || '0').replace(/^0+(?=\d)/, '');
    var decimali = (m[3] || '').replace(/0+$/, '');
    while (decimali.length < min) decimali += '0';
    var negativo = m[1] === '-' && /[1-9]/.test(intero + decimali);
    var gruppi = intero.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return (negativo ? '-' : '') + gruppi + (decimali ? ',' + decimali : '');
  }

  function formattaPercentuale(s) {
    if (!eNumero(s)) return s ? String(s) : '';
    return formattaNumero(s, 0) + '%';
  }

  function simboloValuta(divisa) {
    return !divisa || divisa === 'EUR' ? '€' : divisa;
  }

  function formattaImporto(s, divisa) {
    if (s === '' || s === null || s === undefined) return '';
    if (!eNumero(s)) return String(s);
    return formattaNumero(s, 2) + '\u00a0' + simboloValuta(divisa);
  }

  function formattaData(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || '');
    return m ? m[3] + '/' + m[2] + '/' + m[1] : s || '';
  }

  function formattaDataOra(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(s || '');
    return m ? m[3] + '/' + m[2] + '/' + m[1] + ' ' + m[4] + ':' + m[5] : formattaData(s);
  }

  var SCALA = 8;

  function inScala(s) {
    var m = RE_DECIMALE.exec(String(s).trim());
    if (!m || (m[2] === '' && (m[3] === undefined || m[3] === ''))) return null;
    var decimali = (m[3] || '').slice(0, SCALA);
    while (decimali.length < SCALA) decimali += '0';
    var valore = BigInt((m[2] || '0') + decimali);
    return m[1] === '-' ? -valore : valore;
  }

  function daScala(valore) {
    var negativo = valore < 0n;
    var testo = (negativo ? -valore : valore).toString();
    while (testo.length <= SCALA) testo = '0' + testo;
    var intero = testo.slice(0, testo.length - SCALA);
    var decimali = testo.slice(testo.length - SCALA).replace(/0+$/, '');
    while (decimali.length < 2) decimali += '0';
    return (negativo ? '-' : '') + intero + '.' + decimali;
  }

  // Somma esatta di importi decimali scritti come testo. I valori non numerici sono ignorati.
  function somma(lista) {
    var totale = 0n;
    var trovati = 0;
    for (var i = 0; i < lista.length; i++) {
      if (lista[i] === '' || lista[i] === null || lista[i] === undefined) continue;
      var x = inScala(lista[i]);
      if (x === null) continue;
      totale += x;
      trovati++;
    }
    return trovati ? daScala(totale) : '';
  }

  // ------------------------------------------------------------------
  // Modello della fattura
  // ------------------------------------------------------------------
  function leggiIdFiscale(e) {
    if (!e) return null;
    var paese = v(e, 'IdPaese');
    var codice = v(e, 'IdCodice');
    return paese || codice ? { paese: paese, codice: codice } : null;
  }

  function nomeDaAnagrafica(a) {
    if (!a) return '';
    var denominazione = v(a, 'Denominazione');
    if (denominazione) return denominazione;
    return [v(a, 'Titolo'), v(a, 'Nome'), v(a, 'Cognome')].filter(Boolean).join(' ');
  }

  function leggiIndirizzo(e) {
    if (!e) return null;
    var out = {
      indirizzo: v(e, 'Indirizzo'),
      civico: v(e, 'NumeroCivico'),
      cap: v(e, 'CAP'),
      comune: v(e, 'Comune'),
      provincia: v(e, 'Provincia'),
      nazione: v(e, 'Nazione')
    };
    return out.indirizzo || out.comune || out.cap ? out : null;
  }

  function leggiSoggetto(e) {
    // Vale per cedente, cessionario, rappresentante fiscale, terzo intermediario, vettore.
    if (!e) return null;
    var da = figlio(e, 'DatiAnagrafici') || e;
    var anagrafica = figlio(da, 'Anagrafica');
    var rea = figlio(e, 'IscrizioneREA');
    var contatti = figlio(e, 'Contatti');
    var rappresentante = figlio(e, 'RappresentanteFiscale');
    return {
      nome: nomeDaAnagrafica(anagrafica) || nomeDaAnagrafica(da),
      idFiscale: leggiIdFiscale(figlio(da, 'IdFiscaleIVA')),
      codiceFiscale: v(da, 'CodiceFiscale'),
      eori: anagrafica ? v(anagrafica, 'CodEORI') : '',
      regimeFiscale: v(da, 'RegimeFiscale'),
      albo: v(da, 'AlboProfessionale')
        ? {
            nome: v(da, 'AlboProfessionale'),
            provincia: v(da, 'ProvinciaAlbo'),
            numero: v(da, 'NumeroIscrizioneAlbo'),
            data: v(da, 'DataIscrizioneAlbo')
          }
        : null,
      sede: leggiIndirizzo(figlio(e, 'Sede')),
      stabile: leggiIndirizzo(figlio(e, 'StabileOrganizzazione')),
      rea: rea
        ? {
            ufficio: v(rea, 'Ufficio'),
            numero: v(rea, 'NumeroREA'),
            capitale: v(rea, 'CapitaleSociale'),
            socioUnico: v(rea, 'SocioUnico'),
            liquidazione: v(rea, 'StatoLiquidazione')
          }
        : null,
      telefono: contatti ? v(contatti, 'Telefono') : '',
      fax: contatti ? v(contatti, 'Fax') : '',
      email: contatti ? v(contatti, 'Email') : '',
      riferimentoAmministrazione: v(e, 'RiferimentoAmministrazione'),
      rappresentante: rappresentante
        ? {
            nome: v(rappresentante, 'Denominazione') || [v(rappresentante, 'Nome'), v(rappresentante, 'Cognome')].filter(Boolean).join(' '),
            idFiscale: leggiIdFiscale(figlio(rappresentante, 'IdFiscaleIVA'))
          }
        : null
    };
  }

  function leggiCessionarioSemplificato(e) {
    if (!e) return null;
    var ids = figlio(e, 'IdentificativiFiscali');
    var altri = figlio(e, 'AltriDatiIdentificativi');
    var rappresentante = altri ? figlio(altri, 'RappresentanteFiscale') : null;
    return {
      nome: altri ? v(altri, 'Denominazione') || [v(altri, 'Nome'), v(altri, 'Cognome')].filter(Boolean).join(' ') : '',
      idFiscale: ids ? leggiIdFiscale(figlio(ids, 'IdFiscaleIVA')) : null,
      codiceFiscale: ids ? v(ids, 'CodiceFiscale') : '',
      eori: '',
      regimeFiscale: '',
      albo: null,
      sede: altri ? leggiIndirizzo(figlio(altri, 'Sede')) : null,
      stabile: altri ? leggiIndirizzo(figlio(altri, 'StabileOrganizzazione')) : null,
      rea: null,
      telefono: '',
      fax: '',
      email: '',
      riferimentoAmministrazione: '',
      rappresentante: rappresentante
        ? {
            nome: v(rappresentante, 'Denominazione') || [v(rappresentante, 'Nome'), v(rappresentante, 'Cognome')].filter(Boolean).join(' '),
            idFiscale: leggiIdFiscale(figlio(rappresentante, 'IdFiscaleIVA'))
          }
        : null
    };
  }

  function leggiCedenteSemplificato(e) {
    if (!e) return null;
    var base = leggiSoggetto(e);
    base.nome = v(e, 'Denominazione') || [v(e, 'Nome'), v(e, 'Cognome')].filter(Boolean).join(' ');
    base.idFiscale = leggiIdFiscale(figlio(e, 'IdFiscaleIVA'));
    base.codiceFiscale = v(e, 'CodiceFiscale');
    base.regimeFiscale = v(e, 'RegimeFiscale');
    return base;
  }

  function leggiSconti(e) {
    return figliDi(e, 'ScontoMaggiorazione').map(function (s) {
      return { tipo: v(s, 'Tipo'), percentuale: v(s, 'Percentuale'), importo: v(s, 'Importo') };
    });
  }

  function leggiRiferimenti(dg, nome) {
    return figliDi(dg, nome).map(function (r) {
      return {
        linee: valori(r, 'RiferimentoNumeroLinea'),
        id: v(r, 'IdDocumento'),
        data: v(r, 'Data'),
        voce: v(r, 'NumItem'),
        commessa: v(r, 'CodiceCommessaConvenzione'),
        cup: v(r, 'CodiceCUP'),
        cig: v(r, 'CodiceCIG')
      };
    });
  }

  function leggiRiga(l) {
    return {
      numero: v(l, 'NumeroLinea'),
      tipoCessione: v(l, 'TipoCessionePrestazione'),
      codici: figliDi(l, 'CodiceArticolo').map(function (c) {
        return { tipo: v(c, 'CodiceTipo'), valore: v(c, 'CodiceValore') };
      }),
      descrizione: v(l, 'Descrizione'),
      quantita: v(l, 'Quantita'),
      unita: v(l, 'UnitaMisura'),
      periodoDa: v(l, 'DataInizioPeriodo'),
      periodoA: v(l, 'DataFinePeriodo'),
      prezzoUnitario: v(l, 'PrezzoUnitario'),
      sconti: leggiSconti(l),
      prezzoTotale: v(l, 'PrezzoTotale'),
      aliquota: v(l, 'AliquotaIVA'),
      ritenuta: v(l, 'Ritenuta'),
      natura: v(l, 'Natura'),
      riferimentoAmministrazione: v(l, 'RiferimentoAmministrazione'),
      altriDati: figliDi(l, 'AltriDatiGestionali').map(function (a) {
        return { tipo: v(a, 'TipoDato'), testo: v(a, 'RiferimentoTesto'), numero: v(a, 'RiferimentoNumero'), data: v(a, 'RiferimentoData') };
      })
    };
  }

  function leggiPagamenti(corpo) {
    return figliDi(corpo, 'DatiPagamento').map(function (p) {
      return {
        condizioni: v(p, 'CondizioniPagamento'),
        rate: figliDi(p, 'DettaglioPagamento').map(function (d) {
          return {
            beneficiario: v(d, 'Beneficiario'),
            modalita: v(d, 'ModalitaPagamento'),
            dataRiferimento: v(d, 'DataRiferimentoTerminiPagamento'),
            giorni: v(d, 'GiorniTerminiPagamento'),
            scadenza: v(d, 'DataScadenzaPagamento'),
            importo: v(d, 'ImportoPagamento'),
            istituto: v(d, 'IstitutoFinanziario'),
            iban: v(d, 'IBAN').replace(/\s+/g, ''),
            abi: v(d, 'ABI'),
            cab: v(d, 'CAB'),
            bic: v(d, 'BIC'),
            scontoAnticipato: v(d, 'ScontoPagamentoAnticipato'),
            limiteAnticipato: v(d, 'DataLimitePagamentoAnticipato'),
            penale: v(d, 'PenalitaPagamentiRitardati'),
            decorrenzaPenale: v(d, 'DataDecorrenzaPenale'),
            codice: v(d, 'CodicePagamento')
          };
        })
      };
    });
  }

  function dimensioneBase64(testo) {
    var utili = 0;
    var riempimento = 0;
    for (var i = 0; i < testo.length; i++) {
      var c = testo.charCodeAt(i);
      if (c === 61) riempimento++;
      else if (c > 32) utili++;
    }
    return Math.max(0, Math.floor(((utili + riempimento) * 3) / 4) - riempimento);
  }

  function leggiAllegati(corpo) {
    return figliDi(corpo, 'Allegati').map(function (a) {
      var contenuto = figlio(a, 'Attachment');
      var testo = contenuto ? contenuto.testo : '';
      return {
        nome: v(a, 'NomeAttachment'),
        compressione: v(a, 'AlgoritmoCompressione'),
        formato: v(a, 'FormatoAttachment'),
        descrizione: v(a, 'DescrizioneAttachment'),
        dimensione: dimensioneBase64(testo),
        leggi: function () {
          return decodificaBase64(testo);
        }
      };
    });
  }

  function leggiCorpoOrdinario(corpo) {
    var dg = figlio(corpo, 'DatiGenerali');
    var gen = figlio(dg, 'DatiGeneraliDocumento');
    var beni = figlio(corpo, 'DatiBeniServizi');
    var bollo = figlio(gen, 'DatiBollo');
    var trasporto = figlio(dg, 'DatiTrasporto');
    var principale = figlio(dg, 'FatturaPrincipale');
    var veicoli = figlio(corpo, 'DatiVeicoli');
    var righe = figliDi(beni, 'DettaglioLinee').map(leggiRiga);
    var riepiloghi = figliDi(beni, 'DatiRiepilogo').map(function (r) {
      return {
        aliquota: v(r, 'AliquotaIVA'),
        natura: v(r, 'Natura'),
        speseAccessorie: v(r, 'SpeseAccessorie'),
        arrotondamento: v(r, 'Arrotondamento'),
        imponibile: v(r, 'ImponibileImporto'),
        imposta: v(r, 'Imposta'),
        esigibilita: v(r, 'EsigibilitaIVA'),
        riferimentoNormativo: v(r, 'RiferimentoNormativo')
      };
    });
    var pagamenti = leggiPagamenti(corpo);
    var doc = {
      semplificata: false,
      tipoDocumento: v(gen, 'TipoDocumento'),
      divisa: v(gen, 'Divisa') || 'EUR',
      data: v(gen, 'Data'),
      numero: v(gen, 'Numero'),
      causali: valori(gen, 'Causale'),
      art73: v(gen, 'Art73'),
      ritenute: figliDi(gen, 'DatiRitenuta').map(function (r) {
        return { tipo: v(r, 'TipoRitenuta'), importo: v(r, 'ImportoRitenuta'), aliquota: v(r, 'AliquotaRitenuta'), causale: v(r, 'CausalePagamento') };
      }),
      bollo: bollo ? { virtuale: v(bollo, 'BolloVirtuale'), importo: v(bollo, 'ImportoBollo') } : null,
      casse: figliDi(gen, 'DatiCassaPrevidenziale').map(function (c) {
        return {
          tipo: v(c, 'TipoCassa'),
          aliquota: v(c, 'AlCassa'),
          importo: v(c, 'ImportoContributoCassa'),
          imponibile: v(c, 'ImponibileCassa'),
          aliquotaIva: v(c, 'AliquotaIVA'),
          ritenuta: v(c, 'Ritenuta'),
          natura: v(c, 'Natura')
        };
      }),
      sconti: leggiSconti(gen),
      totaleDichiarato: v(gen, 'ImportoTotaleDocumento'),
      arrotondamento: v(gen, 'Arrotondamento'),
      riferimenti: {
        ordini: leggiRiferimenti(dg, 'DatiOrdineAcquisto'),
        contratti: leggiRiferimenti(dg, 'DatiContratto'),
        convenzioni: leggiRiferimenti(dg, 'DatiConvenzione'),
        ricezioni: leggiRiferimenti(dg, 'DatiRicezione'),
        fattureCollegate: leggiRiferimenti(dg, 'DatiFattureCollegate')
      },
      sal: figliDi(dg, 'DatiSAL')
        .map(function (s) {
          return v(s, 'RiferimentoFase');
        })
        .filter(Boolean),
      ddt: figliDi(dg, 'DatiDDT').map(function (d) {
        return { numero: v(d, 'NumeroDDT'), data: v(d, 'DataDDT'), linee: valori(d, 'RiferimentoNumeroLinea') };
      }),
      trasporto: trasporto
        ? {
            vettore: leggiSoggetto(figlio(trasporto, 'DatiAnagraficiVettore')),
            mezzo: v(trasporto, 'MezzoTrasporto'),
            causale: v(trasporto, 'CausaleTrasporto'),
            colli: v(trasporto, 'NumeroColli'),
            descrizione: v(trasporto, 'Descrizione'),
            unitaPeso: v(trasporto, 'UnitaMisuraPeso'),
            pesoLordo: v(trasporto, 'PesoLordo'),
            pesoNetto: v(trasporto, 'PesoNetto'),
            ritiro: v(trasporto, 'DataOraRitiro'),
            inizio: v(trasporto, 'DataInizioTrasporto'),
            resa: v(trasporto, 'TipoResa'),
            indirizzoResa: leggiIndirizzo(figlio(trasporto, 'IndirizzoResa')),
            consegna: v(trasporto, 'DataOraConsegna')
          }
        : null,
      fatturaPrincipale: principale ? { numero: v(principale, 'NumeroFatturaPrincipale'), data: v(principale, 'DataFatturaPrincipale') } : null,
      veicoli: veicoli ? { data: v(veicoli, 'Data'), percorso: v(veicoli, 'TotalePercorso') } : null,
      righe: righe,
      riepiloghi: riepiloghi,
      pagamenti: pagamenti,
      allegati: leggiAllegati(corpo)
    };
    completaTotali(doc);
    return doc;
  }

  function leggiCorpoSemplificato(corpo) {
    var dg = figlio(corpo, 'DatiGenerali');
    var gen = figlio(dg, 'DatiGeneraliDocumento');
    var rettificata = figlio(dg, 'DatiFatturaRettificata');
    var doc = {
      semplificata: true,
      tipoDocumento: v(gen, 'TipoDocumento'),
      divisa: v(gen, 'Divisa') || 'EUR',
      data: v(gen, 'Data'),
      numero: v(gen, 'Numero'),
      causali: [],
      art73: '',
      ritenute: [],
      bollo: v(gen, 'BolloVirtuale') ? { virtuale: v(gen, 'BolloVirtuale'), importo: '' } : null,
      casse: [],
      sconti: [],
      totaleDichiarato: '',
      arrotondamento: '',
      riferimenti: { ordini: [], contratti: [], convenzioni: [], ricezioni: [], fattureCollegate: [] },
      sal: [],
      ddt: [],
      trasporto: null,
      fatturaPrincipale: null,
      veicoli: null,
      rettificata: rettificata ? { numero: v(rettificata, 'NumeroFR'), data: v(rettificata, 'DataFR'), elementi: v(rettificata, 'ElementiRettificati') } : null,
      righe: figliDi(corpo, 'DatiBeniServizi').map(function (r, indice) {
        var iva = figlio(r, 'DatiIVA');
        return {
          numero: String(indice + 1),
          descrizione: v(r, 'Descrizione'),
          importo: v(r, 'Importo'),
          imposta: iva ? v(iva, 'Imposta') : '',
          aliquota: iva ? v(iva, 'Aliquota') : '',
          natura: v(r, 'Natura'),
          riferimentoNormativo: v(r, 'RiferimentoNormativo')
        };
      }),
      riepiloghi: [],
      pagamenti: [],
      allegati: leggiAllegati(corpo)
    };
    completaTotali(doc);
    return doc;
  }

  function completaTotali(doc) {
    var rate = [];
    doc.pagamenti.forEach(function (p) {
      p.rate.forEach(function (r) {
        rate.push(r);
      });
    });
    var totali = {
      imponibile: '',
      imposta: '',
      documento: '',
      documentoCalcolato: false,
      daPagare: somma(
        rate.map(function (r) {
          return r.importo;
        })
      ),
      ritenute: somma(
        doc.ritenute.map(function (r) {
          return r.importo;
        })
      ),
      casse: somma(
        doc.casse.map(function (c) {
          return c.importo;
        })
      )
    };
    if (doc.semplificata) {
      totali.documento = somma(
        doc.righe.map(function (r) {
          return r.importo;
        })
      );
      totali.documentoCalcolato = true;
    } else {
      totali.imponibile = somma(
        doc.riepiloghi.map(function (r) {
          return r.imponibile;
        })
      );
      totali.imposta = somma(
        doc.riepiloghi.map(function (r) {
          return r.imposta;
        })
      );
      if (doc.totaleDichiarato) totali.documento = doc.totaleDichiarato;
      else if (totali.imponibile !== '') {
        totali.documento = somma([totali.imponibile, totali.imposta]);
        totali.documentoCalcolato = true;
      }
    }
    doc.totali = totali;
    var scadenze = rate
      .map(function (r) {
        return r.scadenza;
      })
      .filter(Boolean)
      .sort();
    doc.primaScadenza = scadenze[0] || '';
  }

  /**
   * Trasforma l'albero XML di una fattura nel modello. Un file può contenere
   * più documenti (lotto): `documenti` ne ha uno per ogni corpo.
   */
  function leggiFattura(radiceXml) {
    var semplificata = radiceXml.locale === 'FatturaElettronicaSemplificata';
    var testata = figlio(radiceXml, 'FatturaElettronicaHeader');
    var corpi = figliDi(radiceXml, 'FatturaElettronicaBody');
    if (!testata || !corpi.length) throw new Error('Il file ha la radice di una fattura elettronica ma mancano l’intestazione o il corpo.');
    var tr = figlio(testata, 'DatiTrasmissione');
    var contattiTr = tr ? figlio(tr, 'ContattiTrasmittente') : null;
    var versione = radiceXml.attr.versione || (tr ? v(tr, 'FormatoTrasmissione') : '');
    var firmaXml = !!figlio(radiceXml, 'Signature');
    var terzo = figlio(testata, 'TerzoIntermediarioOSoggettoEmittente');
    return {
      semplificata: semplificata,
      versione: versione,
      sistemaEmittente: radiceXml.attr.SistemaEmittente || '',
      firmaXml: firmaXml,
      trasmissione: tr
        ? {
            idTrasmittente: leggiIdFiscale(figlio(tr, 'IdTrasmittente')),
            progressivo: v(tr, 'ProgressivoInvio'),
            formato: v(tr, 'FormatoTrasmissione'),
            codiceDestinatario: v(tr, 'CodiceDestinatario'),
            pecDestinatario: v(tr, 'PECDestinatario'),
            telefono: contattiTr ? v(contattiTr, 'Telefono') : '',
            email: contattiTr ? v(contattiTr, 'Email') : ''
          }
        : null,
      cedente: semplificata ? leggiCedenteSemplificato(figlio(testata, 'CedentePrestatore')) : leggiSoggetto(figlio(testata, 'CedentePrestatore')),
      rappresentanteFiscale: semplificata ? null : leggiSoggetto(figlio(testata, 'RappresentanteFiscale')),
      cessionario: semplificata ? leggiCessionarioSemplificato(figlio(testata, 'CessionarioCommittente')) : leggiSoggetto(figlio(testata, 'CessionarioCommittente')),
      terzoIntermediario: terzo ? leggiSoggetto(terzo) : null,
      soggettoEmittente: v(testata, 'SoggettoEmittente'),
      documenti: corpi.map(semplificata ? leggiCorpoSemplificato : leggiCorpoOrdinario)
    };
  }

  // Codici presenti nel documento ma assenti dalle tabelle (versione più recente del formato?)
  function codiciSconosciuti(fattura, doc) {
    var out = [];
    function controlla(tabella, codice, campo) {
      if (codice && !etichetta(tabella, codice) && out.indexOf(campo + ' ' + codice) < 0) out.push(campo + ' ' + codice);
    }
    controlla(TIPO_DOCUMENTO, doc.tipoDocumento, 'tipo di documento');
    if (fattura.cedente) controlla(REGIME_FISCALE, fattura.cedente.regimeFiscale, 'regime fiscale');
    doc.righe.forEach(function (r) {
      controlla(NATURA, r.natura, 'natura');
    });
    doc.riepiloghi.forEach(function (r) {
      controlla(NATURA, r.natura, 'natura');
    });
    doc.pagamenti.forEach(function (p) {
      controlla(CONDIZIONI_PAGAMENTO, p.condizioni, 'condizioni di pagamento');
      p.rate.forEach(function (r) {
        controlla(MODALITA_PAGAMENTO, r.modalita, 'modalità di pagamento');
      });
    });
    return out;
  }

  // ------------------------------------------------------------------
  // XML generico (ricevute e notifiche del Sistema di Interscambio)
  // ------------------------------------------------------------------
  function etichettaGenerica(nome) {
    if (Object.prototype.hasOwnProperty.call(ETICHETTE_GENERICHE, nome)) return ETICHETTE_GENERICHE[nome];
    var parole = nome.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
    return parole.charAt(0).toUpperCase() + parole.slice(1).toLowerCase();
  }

  function alberoGenerico(el, profondita) {
    var livello = profondita || 0;
    var nodo = { nome: el.locale, etichetta: etichettaGenerica(el.locale), valore: '', figli: [] };
    if (el.locale === 'Signature') return null;
    if (!el.figli.length || livello > 12) {
      var testo = el.testo.trim();
      nodo.valore = testo.length > 600 ? testo.slice(0, 600) + '…' : testo;
      return nodo;
    }
    for (var i = 0; i < el.figli.length; i++) {
      var f = alberoGenerico(el.figli[i], livello + 1);
      if (f && (f.valore || f.figli.length)) nodo.figli.push(f);
    }
    return nodo;
  }

  // ------------------------------------------------------------------
  // Riconoscimento del tipo di file
  // ------------------------------------------------------------------
  function riconosci(b) {
    if (!b.length) return 'vuoto';
    if (b[0] === 0x50 && b[1] === 0x4b && (b[2] === 3 || b[2] === 5 || b[2] === 7)) return 'zip';
    if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return 'pdf';
    if (b[0] === 0x30 && b.length > 16 && (b[1] >= 0x80 || b[1] === b.length - 2)) return 'der';
    if ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff)) return 'xml';
    if ((b[0] === 0x3c && b[1] === 0x00) || (b[0] === 0x00 && b[1] === 0x3c)) return 'xml';
    var i = primoByteUtile(b);
    if (i >= b.length) return 'vuoto';
    if (b[i] === 0x3c) return 'xml';
    var testa = latin1(b, i, Math.min(b.length, i + 64));
    if (/^-----BEGIN /.test(testa)) return 'base64';
    if (/^(MIME-Version|Content-Type|Content-Transfer-Encoding|Content-Disposition)\s*:/i.test(testa)) return 'mime';
    if (sembraBase64(b, i)) return 'base64';
    return 'altro';
  }

  var FIRME_FILE = [
    { test: [0x25, 0x50, 0x44, 0x46], tipo: 'application/pdf', estensione: 'pdf', nome: 'Documento PDF' },
    { test: [0x89, 0x50, 0x4e, 0x47], tipo: 'image/png', estensione: 'png', nome: 'Immagine PNG' },
    { test: [0xff, 0xd8, 0xff], tipo: 'image/jpeg', estensione: 'jpg', nome: 'Immagine JPEG' },
    { test: [0x50, 0x4b, 0x03, 0x04], tipo: 'application/zip', estensione: 'zip', nome: 'Archivio ZIP o documento Office' },
    { test: [0xd0, 0xcf, 0x11, 0xe0], tipo: 'application/octet-stream', estensione: 'doc', nome: 'Documento Office (vecchio formato)' },
    { test: [0x7b, 0x5c, 0x72, 0x74, 0x66], tipo: 'application/rtf', estensione: 'rtf', nome: 'Documento RTF' }
  ];

  function tipoDiContenuto(b) {
    for (var i = 0; i < FIRME_FILE.length; i++) {
      var f = FIRME_FILE[i];
      var ok = true;
      for (var j = 0; j < f.test.length; j++) if (b[j] !== f.test[j]) ok = false;
      if (ok) return f;
    }
    return { tipo: 'application/octet-stream', estensione: '', nome: 'Documento' };
  }

  function senzaEstensioneFirma(nome) {
    var out = nome;
    while (/\.(p7m|p7s|b64)$/i.test(out)) out = out.replace(/\.(p7m|p7s|b64)$/i, '');
    return out || nome;
  }

  function nomeBase(percorso) {
    var parti = String(percorso).split(/[\\/]/);
    return parti[parti.length - 1] || String(percorso);
  }

  // ------------------------------------------------------------------
  // Apertura di un file qualsiasi
  // ------------------------------------------------------------------
  function elementoErrore(nome, messaggio, ctx) {
    return { genere: 'errore', nome: nome, archivio: ctx.archivio || '', messaggio: messaggio, firma: ctx.firma || null };
  }

  function apriXml(nome, b, ctx, out) {
    var decodificato;
    var radiceXml;
    try {
      decodificato = decodificaXml(b);
      radiceXml = analizzaXml(decodificato.testo);
    } catch (e) {
      out.push(elementoErrore(nome, 'Il file XML non è leggibile. ' + e.message + '.', ctx));
      return;
    }
    var avvisi = (ctx.avvisi || []).slice();
    if (radiceXml.locale === 'FatturaElettronica' || radiceXml.locale === 'FatturaElettronicaSemplificata') {
      var fattura;
      try {
        fattura = leggiFattura(radiceXml);
      } catch (e2) {
        out.push(elementoErrore(nome, e2.message, ctx));
        return;
      }
      var firma = ctx.firma || (fattura.firmaXml ? { tipo: 'XAdES', firmatari: [] } : null);
      fattura.documenti.forEach(function (doc, indice) {
        var sconosciuti = codiciSconosciuti(fattura, doc);
        out.push({
          genere: 'fattura',
          nome: nome,
          archivio: ctx.archivio || '',
          firma: firma,
          fattura: fattura,
          documento: doc,
          xml: b,
          indice: indice,
          quanti: fattura.documenti.length,
          avvisi: avvisi.concat(
            sconosciuti.length
              ? ['Alcuni codici non sono nelle tabelle di questo strumento e sono mostrati senza descrizione: ' + sconosciuti.join(', ') + '.']
              : []
          )
        });
      });
      return;
    }
    var titolo = Object.prototype.hasOwnProperty.call(NOTIFICHE_SDI, radiceXml.locale) ? NOTIFICHE_SDI[radiceXml.locale] : '';
    out.push({
      genere: titolo ? 'notifica' : 'xml',
      nome: nome,
      archivio: ctx.archivio || '',
      firma: ctx.firma || null,
      titolo: titolo || 'File XML (non è una fattura elettronica)',
      xml: b,
      radice: radiceXml.locale,
      albero: alberoGenerico(radiceXml, 0),
      avvisi: avvisi
    });
  }

  async function apriBytes(nome, dati, ctx, out, livello) {
    var b = comeBytes(dati);
    if (livello > LIMITI.profondita) {
      out.push(elementoErrore(nome, 'Il file contiene troppe buste una dentro l’altra.', ctx));
      return;
    }
    if (b.length > LIMITI.byteFile) {
      out.push(elementoErrore(nome, 'Il file è troppo grande (massimo 40 MB).', ctx));
      return;
    }
    var tipo = riconosci(b);

    if (tipo === 'vuoto') {
      out.push(elementoErrore(nome, 'Il file è vuoto.', ctx));
      return;
    }

    if (tipo === 'xml') {
      apriXml(nome, b, ctx, out);
      return;
    }

    if (tipo === 'der') {
      var estratto = null;
      try {
        estratto = estraiDaP7m(b);
      } catch (e) {
        if (e.firmaSeparata) {
          out.push(elementoErrore(nome, 'Questo file contiene solo la firma: il documento firmato è in un file separato.', ctx));
          return;
        }
        var grezzo = recuperaXmlGrezzo(b);
        if (grezzo) {
          var ctxRecupero = Object.assign({}, ctx, {
            firma: { tipo: 'CAdES', firmatari: [] },
            avvisi: (ctx.avvisi || []).concat(['La busta firmata non è in formato standard: il contenuto è stato recuperato in modo approssimativo. Controlla i dati con attenzione.'])
          });
          apriXml(senzaEstensioneFirma(nome), grezzo, ctxRecupero, out);
          return;
        }
        out.push(elementoErrore(nome, 'Il file firmato non è leggibile (' + e.message + ').', ctx));
        return;
      }
      var firma = { tipo: 'CAdES', firmatari: estratto.firmatari };
      if (ctx.firma && ctx.firma.firmatari) firma.firmatari = ctx.firma.firmatari.concat(estratto.firmatari);
      await apriBytes(senzaEstensioneFirma(nome), estratto.contenuto, Object.assign({}, ctx, { firma: firma }), out, livello + 1);
      return;
    }

    if (tipo === 'base64' || tipo === 'mime') {
      var da = primoByteUtile(b);
      if (tipo === 'mime') {
        var vuota = cerca(b, asciiBytes('\r\n\r\n'), da);
        var salto = 4;
        if (vuota < 0) {
          vuota = cerca(b, asciiBytes('\n\n'), da);
          salto = 2;
        }
        if (vuota < 0) {
          out.push(elementoErrore(nome, 'Formato del file non riconosciuto.', ctx));
          return;
        }
        da = vuota + salto;
      }
      var decodificato = decodificaBase64Bytes(b, da);
      var interno = riconosci(decodificato);
      if (interno === 'altro' || interno === 'vuoto' || interno === 'base64' || interno === 'mime') {
        out.push(elementoErrore(nome, 'Formato del file non riconosciuto.', ctx));
        return;
      }
      await apriBytes(nome, decodificato, ctx, out, livello + 1);
      return;
    }

    if (tipo === 'zip') {
      if (ctx.firma) {
        out.push(documentoEstratto(nome, b, ctx));
        return;
      }
      if (ctx.archivio) {
        out.push(elementoErrore(nome, 'Archivio ZIP dentro un altro archivio: estrailo e caricalo separatamente.', ctx));
        return;
      }
      var voci;
      try {
        voci = elencoZip(b);
      } catch (e3) {
        out.push(elementoErrore(nome, e3.message, ctx));
        return;
      }
      var totale = 0;
      var contate = 0;
      for (var n = 0; n < voci.length; n++) {
        var voce = voci[n];
        var base = nomeBase(voce.nome);
        if (voce.cartella || /^__MACOSX\//.test(voce.nome) || /^\./.test(base)) continue;
        if (++contate > LIMITI.vociZip) {
          ctx.ignorati.push({ nome: '…', motivo: 'troppi file: gli altri sono stati saltati' });
          break;
        }
        if (!/\.(xml|p7m|zip)$/i.test(base) && /\.[A-Za-z0-9]{1,5}$/.test(base)) {
          ctx.ignorati.push({ nome: voce.nome, motivo: 'non è un file XML o P7M' });
          continue;
        }
        totale += voce.dimensione;
        if (totale > LIMITI.byteZipTotali) {
          ctx.ignorati.push({ nome: voce.nome, motivo: 'archivio troppo grande: i file restanti sono stati saltati' });
          break;
        }
        var ctxVoce = Object.assign({}, ctx, { archivio: nome });
        try {
          var contenuto = await voce.leggi();
          await apriBytes(voce.nome, contenuto, ctxVoce, out, livello + 1);
        } catch (e4) {
          out.push(elementoErrore(voce.nome, e4.message, ctxVoce));
        }
      }
      if (!contate) out.push(elementoErrore(nome, 'L’archivio ZIP è vuoto.', ctx));
      return;
    }

    // PDF o altro
    if (ctx.firma) {
      out.push(documentoEstratto(nome, b, ctx));
      return;
    }
    if (tipo === 'pdf') {
      out.push(
        elementoErrore(nome, 'Questo è un PDF, non una fattura elettronica: la fattura elettronica è il file XML (o XML.P7M). Il PDF si apre con un normale lettore PDF.', ctx)
      );
      return;
    }
    out.push(elementoErrore(nome, 'Formato non riconosciuto: servono file XML, P7M oppure ZIP.', ctx));
  }

  function documentoEstratto(nome, b, ctx) {
    var tipo = tipoDiContenuto(b);
    var nomeFinale = nome;
    if (tipo.estensione && !new RegExp('\\.' + tipo.estensione + '$', 'i').test(nomeFinale) && !/\.[A-Za-z0-9]{2,5}$/.test(nomeFinale)) {
      nomeFinale += '.' + tipo.estensione;
    }
    return {
      genere: 'documento',
      nome: nomeFinale,
      archivio: ctx.archivio || '',
      firma: ctx.firma,
      descrizione: tipo.nome,
      tipoMime: tipo.tipo,
      bytes: b,
      avvisi: (ctx.avvisi || []).slice()
    };
  }

  /**
   * Punto d'ingresso: apre un file (XML, P7M, ZIP) e restituisce
   * { elementi, ignorati }. Non lancia eccezioni per file illeggibili:
   * li riporta come elementi di genere 'errore'.
   */
  async function apri(nome, dati) {
    var out = [];
    var ctx = { archivio: '', firma: null, avvisi: [], ignorati: [] };
    try {
      await apriBytes(nomeBase(nome), dati, ctx, out, 0);
    } catch (e) {
      out.push(elementoErrore(nomeBase(nome), 'Non è stato possibile leggere il file (' + e.message + ').', ctx));
    }
    return { elementi: out, ignorati: ctx.ignorati };
  }

  // ------------------------------------------------------------------
  // Esportazione in Excel (.xlsx) senza librerie
  // ------------------------------------------------------------------
  var TABELLA_CRC = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(b) {
    var c = 0xffffffff;
    for (var i = 0; i < b.length; i++) c = TABELLA_CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  // Crea uno ZIP senza compressione (basta per un file Excel valido).
  function creaZip(file) {
    var pezzi = [];
    var indice = [];
    var posizione = 0;
    var data = ((2026 - 1980) << 9) | (1 << 5) | 1;
    file.forEach(function (f) {
      var nome = asciiBytes(f.nome);
      var crc = crc32(f.dati);
      var testa = new Uint8Array(30 + nome.length);
      var dv = new DataView(testa.buffer);
      dv.setUint32(0, 0x04034b50, true);
      dv.setUint16(4, 20, true);
      dv.setUint16(8, 0, true);
      dv.setUint16(12, data, true);
      dv.setUint32(14, crc, true);
      dv.setUint32(18, f.dati.length, true);
      dv.setUint32(22, f.dati.length, true);
      dv.setUint16(26, nome.length, true);
      testa.set(nome, 30);
      pezzi.push(testa, f.dati);
      var centrale = new Uint8Array(46 + nome.length);
      var dc = new DataView(centrale.buffer);
      dc.setUint32(0, 0x02014b50, true);
      dc.setUint16(4, 20, true);
      dc.setUint16(6, 20, true);
      dc.setUint16(14, data, true);
      dc.setUint32(16, crc, true);
      dc.setUint32(20, f.dati.length, true);
      dc.setUint32(24, f.dati.length, true);
      dc.setUint16(28, nome.length, true);
      dc.setUint32(42, posizione, true);
      centrale.set(nome, 46);
      indice.push(centrale);
      posizione += testa.length + f.dati.length;
    });
    var lunghezzaIndice = 0;
    indice.forEach(function (c) {
      lunghezzaIndice += c.length;
    });
    var fine = new Uint8Array(22);
    var df = new DataView(fine.buffer);
    df.setUint32(0, 0x06054b50, true);
    df.setUint16(8, file.length, true);
    df.setUint16(10, file.length, true);
    df.setUint32(12, lunghezzaIndice, true);
    df.setUint32(16, posizione, true);
    return unisci(pezzi.concat(indice, [fine]));
  }

  function xmlSicuro(s) {
    return String(s)
      .replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function letteraColonna(indice) {
    var out = '';
    var n = indice + 1;
    while (n > 0) {
      var r = (n - 1) % 26;
      out = String.fromCharCode(65 + r) + out;
      n = Math.floor((n - 1) / 26);
    }
    return out;
  }

  function serialeExcel(data) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(data || '');
    if (!m) return null;
    var giorni = (Date.UTC(+m[1], +m[2] - 1, +m[3]) - Date.UTC(1899, 11, 30)) / 86400000;
    return giorni > 0 ? giorni : null;
  }

  function numeroPerExcel(s) {
    var m = RE_DECIMALE.exec(String(s).trim());
    if (!m || (m[2] === '' && (m[3] === undefined || m[3] === ''))) return null;
    var intero = (m[2] || '0').replace(/^0+(?=\d)/, '');
    var decimali = (m[3] || '').replace(/0+$/, '');
    if (intero.length > 15) return null;
    return (m[1] === '-' ? '-' : '') + intero + (decimali ? '.' + decimali : '');
  }

  /**
   * Crea un file Excel. `fogli` è un elenco di
   * { nome, colonne: [{ titolo, tipo: 'testo'|'importo'|'numero'|'data', larghezza }], righe: [[...]] }.
   * Restituisce i byte del file .xlsx.
   */
  function creaXlsx(fogli) {
    var testo = new TextEncoder();
    var stileTipo = { importo: 2, data: 3, numero: 4 };
    var file = [];
    var tipi =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>';
    var libro =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>';
    var relazioni = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">';
    var fogliXml = [];
    fogli.forEach(function (foglio, i) {
      var id = i + 1;
      var nomeFoglio = String(foglio.nome)
        .replace(/[\[\]:*?\/\\]/g, ' ')
        .slice(0, 31);
      tipi += '<Override PartName="/xl/worksheets/sheet' + id + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>';
      libro += '<sheet name="' + xmlSicuro(nomeFoglio) + '" sheetId="' + id + '" r:id="rId' + id + '"/>';
      relazioni += '<Relationship Id="rId' + id + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + id + '.xml"/>';
      var x =
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>';
      foglio.colonne.forEach(function (c, k) {
        x += '<col min="' + (k + 1) + '" max="' + (k + 1) + '" width="' + (c.larghezza || 14) + '" customWidth="1"/>';
      });
      x += '</cols><sheetData><row r="1">';
      foglio.colonne.forEach(function (c, k) {
        x += '<c r="' + letteraColonna(k) + '1" t="inlineStr" s="1"><is><t>' + xmlSicuro(c.titolo) + '</t></is></c>';
      });
      x += '</row>';
      foglio.righe.forEach(function (riga, r) {
        var numeroRiga = r + 2;
        x += '<row r="' + numeroRiga + '">';
        foglio.colonne.forEach(function (c, k) {
          var valore = riga[k];
          if (valore === '' || valore === null || valore === undefined) return;
          var cella = letteraColonna(k) + numeroRiga;
          if (c.tipo === 'data') {
            var seriale = serialeExcel(valore);
            if (seriale !== null) {
              x += '<c r="' + cella + '" s="3"><v>' + seriale + '</v></c>';
              return;
            }
          } else if (c.tipo === 'importo' || c.tipo === 'numero') {
            var numero = numeroPerExcel(valore);
            if (numero !== null) {
              x += '<c r="' + cella + '" s="' + stileTipo[c.tipo] + '"><v>' + numero + '</v></c>';
              return;
            }
          }
          x += '<c r="' + cella + '" t="inlineStr"><is><t xml:space="preserve">' + xmlSicuro(valore) + '</t></is></c>';
        });
        x += '</row>';
      });
      x += '</sheetData>';
      if (foglio.colonne.length) x += '<autoFilter ref="A1:' + letteraColonna(foglio.colonne.length - 1) + (foglio.righe.length + 1) + '"/>';
      x += '</worksheet>';
      fogliXml.push(x);
    });
    tipi += '</Types>';
    libro += '</sheets></workbook>';
    relazioni +=
      '<Relationship Id="rId' +
      (fogli.length + 1) +
      '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>';
    var stili =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00######"/></numFmts>' +
      '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
      '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="5">' +
      '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
      '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
      '<xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
      '<xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
      '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
      '</cellXfs></styleSheet>';
    var radiceRel =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>';
    file.push({ nome: '[Content_Types].xml', dati: testo.encode(tipi) });
    file.push({ nome: '_rels/.rels', dati: testo.encode(radiceRel) });
    file.push({ nome: 'xl/workbook.xml', dati: testo.encode(libro) });
    file.push({ nome: 'xl/_rels/workbook.xml.rels', dati: testo.encode(relazioni) });
    file.push({ nome: 'xl/styles.xml', dati: testo.encode(stili) });
    fogliXml.forEach(function (x, i) {
      file.push({ nome: 'xl/worksheets/sheet' + (i + 1) + '.xml', dati: testo.encode(x) });
    });
    return creaZip(file);
  }

  function idFiscaleTesto(id) {
    return id ? id.paese + id.codice : '';
  }

  /**
   * Prepara i tre fogli (fatture, righe, scadenze) a partire dagli elementi
   * di genere 'fattura' restituiti da `apri`.
   */
  function fogliDaFatture(elementi) {
    var fatture = [];
    var righe = [];
    var scadenze = [];
    elementi.forEach(function (el) {
      if (el.genere !== 'fattura') return;
      var f = el.fattura;
      var d = el.documento;
      var fornitore = f.cedente ? f.cedente.nome : '';
      var pivaFornitore = f.cedente ? idFiscaleTesto(f.cedente.idFiscale) || f.cedente.codiceFiscale : '';
      var cliente = f.cessionario ? f.cessionario.nome : '';
      var pivaCliente = f.cessionario ? idFiscaleTesto(f.cessionario.idFiscale) || f.cessionario.codiceFiscale : '';
      var tipo = etichetta(TIPO_DOCUMENTO, d.tipoDocumento) || d.tipoDocumento;
      fatture.push([
        fornitore,
        pivaFornitore,
        cliente,
        pivaCliente,
        tipo,
        d.numero,
        d.data,
        d.totali.imponibile,
        d.totali.imposta,
        d.totali.documento,
        d.totali.daPagare,
        d.primaScadenza,
        d.divisa,
        el.nome
      ]);
      d.righe.forEach(function (r) {
        if (d.semplificata) {
          righe.push([fornitore, pivaFornitore, d.numero, d.data, r.numero, '', r.descrizione, '', '', '', '', r.importo, r.aliquota, r.natura, el.nome]);
          return;
        }
        var codici = r.codici
          .map(function (c) {
            return c.valore;
          })
          .filter(Boolean)
          .join(' / ');
        var sconti = r.sconti
          .map(function (s) {
            var segno = s.tipo === 'MG' ? '+' : '-';
            return s.percentuale ? segno + formattaNumero(s.percentuale, 0) + '%' : s.importo ? segno + formattaNumero(s.importo, 2) : '';
          })
          .filter(Boolean)
          .join(' ');
        righe.push([
          fornitore,
          pivaFornitore,
          d.numero,
          d.data,
          r.numero,
          codici,
          r.descrizione,
          r.quantita,
          r.unita,
          r.prezzoUnitario,
          sconti,
          r.prezzoTotale,
          r.aliquota,
          r.natura,
          el.nome
        ]);
      });
      d.pagamenti.forEach(function (p) {
        p.rate.forEach(function (r) {
          scadenze.push([
            fornitore,
            pivaFornitore,
            d.numero,
            d.data,
            r.scadenza,
            r.importo,
            etichetta(MODALITA_PAGAMENTO, r.modalita) || r.modalita,
            r.iban,
            r.istituto,
            r.beneficiario,
            el.nome
          ]);
        });
      });
    });
    return [
      {
        nome: 'Fatture',
        colonne: [
          { titolo: 'Fornitore', tipo: 'testo', larghezza: 32 },
          { titolo: 'Partita IVA fornitore', tipo: 'testo', larghezza: 18 },
          { titolo: 'Cliente', tipo: 'testo', larghezza: 32 },
          { titolo: 'Partita IVA cliente', tipo: 'testo', larghezza: 18 },
          { titolo: 'Tipo documento', tipo: 'testo', larghezza: 22 },
          { titolo: 'Numero', tipo: 'testo', larghezza: 16 },
          { titolo: 'Data', tipo: 'data', larghezza: 12 },
          { titolo: 'Imponibile', tipo: 'importo', larghezza: 14 },
          { titolo: 'Imposta', tipo: 'importo', larghezza: 14 },
          { titolo: 'Totale documento', tipo: 'importo', larghezza: 16 },
          { titolo: 'Da pagare', tipo: 'importo', larghezza: 14 },
          { titolo: 'Prima scadenza', tipo: 'data', larghezza: 14 },
          { titolo: 'Valuta', tipo: 'testo', larghezza: 8 },
          { titolo: 'File', tipo: 'testo', larghezza: 36 }
        ],
        righe: fatture
      },
      {
        nome: 'Righe',
        colonne: [
          { titolo: 'Fornitore', tipo: 'testo', larghezza: 32 },
          { titolo: 'Partita IVA fornitore', tipo: 'testo', larghezza: 18 },
          { titolo: 'Numero fattura', tipo: 'testo', larghezza: 16 },
          { titolo: 'Data fattura', tipo: 'data', larghezza: 12 },
          { titolo: 'Riga', tipo: 'numero', larghezza: 6 },
          { titolo: 'Codice articolo', tipo: 'testo', larghezza: 18 },
          { titolo: 'Descrizione', tipo: 'testo', larghezza: 50 },
          { titolo: 'Quantità', tipo: 'numero', larghezza: 10 },
          { titolo: 'Unità di misura', tipo: 'testo', larghezza: 10 },
          { titolo: 'Prezzo unitario', tipo: 'numero', larghezza: 14 },
          { titolo: 'Sconto o maggiorazione', tipo: 'testo', larghezza: 14 },
          { titolo: 'Importo', tipo: 'importo', larghezza: 14 },
          { titolo: 'Aliquota IVA %', tipo: 'numero', larghezza: 10 },
          { titolo: 'Natura', tipo: 'testo', larghezza: 8 },
          { titolo: 'File', tipo: 'testo', larghezza: 36 }
        ],
        righe: righe
      },
      {
        nome: 'Scadenze',
        colonne: [
          { titolo: 'Fornitore', tipo: 'testo', larghezza: 32 },
          { titolo: 'Partita IVA fornitore', tipo: 'testo', larghezza: 18 },
          { titolo: 'Numero fattura', tipo: 'testo', larghezza: 16 },
          { titolo: 'Data fattura', tipo: 'data', larghezza: 12 },
          { titolo: 'Scadenza', tipo: 'data', larghezza: 12 },
          { titolo: 'Importo', tipo: 'importo', larghezza: 14 },
          { titolo: 'Modalità di pagamento', tipo: 'testo', larghezza: 22 },
          { titolo: 'IBAN', tipo: 'testo', larghezza: 32 },
          { titolo: 'Istituto', tipo: 'testo', larghezza: 26 },
          { titolo: 'Beneficiario', tipo: 'testo', larghezza: 26 },
          { titolo: 'File', tipo: 'testo', larghezza: 36 }
        ],
        righe: scadenze
      }
    ];
  }

  return {
    LIMITI: LIMITI,
    tabelle: {
      tipoDocumento: TIPO_DOCUMENTO,
      regimeFiscale: REGIME_FISCALE,
      natura: NATURA,
      modalitaPagamento: MODALITA_PAGAMENTO,
      condizioniPagamento: CONDIZIONI_PAGAMENTO,
      esigibilitaIva: ESIGIBILITA_IVA,
      tipoRitenuta: TIPO_RITENUTA,
      tipoCassa: TIPO_CASSA,
      tipoCessione: TIPO_CESSIONE,
      formatoTrasmissione: FORMATO_TRASMISSIONE,
      soggettoEmittente: SOGGETTO_EMITTENTE,
      socioUnico: SOCIO_UNICO,
      statoLiquidazione: STATO_LIQUIDAZIONE
    },
    etichetta: etichetta,
    apri: apri,
    riconosci: function (dati) {
      return riconosci(comeBytes(dati));
    },
    estraiDaP7m: estraiDaP7m,
    elencoZip: elencoZip,
    decodificaXml: decodificaXml,
    analizzaXml: analizzaXml,
    leggiFattura: leggiFattura,
    decodificaBase64: decodificaBase64,
    formattaNumero: formattaNumero,
    formattaPercentuale: formattaPercentuale,
    formattaImporto: formattaImporto,
    formattaData: formattaData,
    formattaDataOra: formattaDataOra,
    simboloValuta: simboloValuta,
    somma: somma,
    idFiscaleTesto: idFiscaleTesto,
    creaXlsx: creaXlsx,
    creaZip: creaZip,
    fogliDaFatture: fogliDaFatture
  };
});
