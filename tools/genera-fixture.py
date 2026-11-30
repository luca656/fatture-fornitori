#!/usr/bin/env python3
"""Genera i file di prova derivati dentro tests/fixtures/.

I file XML di base (esempio.xml, parcella.xml, ...) sono scritti a mano e
restano in tests/fixtures/. Questo script ne ricava i casi difficili:
codifiche diverse, file firmati P7M in più varianti, archivi ZIP, file rovinati.

Uso:  python3 tools/genera-fixture.py

Serve OpenSSL per i file firmati. La chiave privata usata per firmare viene
creata in una cartella temporanea e cancellata alla fine: nel repository
finiscono solo i file firmati, che contengono il certificato pubblico di prova.
Tutti i dati sono inventati.
"""
import base64
import json
import pathlib
import shutil
import subprocess
import tempfile
import zipfile

RADICE = pathlib.Path(__file__).resolve().parent.parent
FIX = RADICE / "tests" / "fixtures"


def pdf_minimo(testo: str) -> bytes:
    """Un PDF valido di una pagina, con una riga di testo."""
    flusso = f"BT /F1 18 Tf 20 100 Td ({testo}) Tj ET".encode("latin-1")
    oggetti = [
        b"<</Type/Catalog/Pages 2 0 R>>",
        b"<</Type/Pages/Kids[3 0 R]/Count 1>>",
        b"<</Type/Page/Parent 2 0 R/MediaBox[0 0 320 144]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>",
        b"<</Length " + str(len(flusso)).encode() + b">>stream\n" + flusso + b"\nendstream",
        b"<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
    ]
    out = bytearray(b"%PDF-1.4\n")
    posizioni = []
    for i, corpo in enumerate(oggetti, start=1):
        posizioni.append(len(out))
        out += f"{i} 0 obj".encode() + corpo + b"endobj\n"
    inizio_xref = len(out)
    out += f"xref\n0 {len(oggetti) + 1}\n".encode()
    out += b"0000000000 65535 f \n"
    for p in posizioni:
        out += f"{p:010d} 00000 n \n".encode()
    out += f"trailer<</Size {len(oggetti) + 1}/Root 1 0 R>>\nstartxref\n{inizio_xref}\n%%EOF\n".encode()
    return bytes(out)


PA = """<?xml version="1.0" encoding="UTF-8"?>
<?xml-stylesheet type="text/xsl" href="fatturapa_v1.2.xsl"?>
<p:FatturaElettronica versione="FPA12" xmlns:ds="http://www.w3.org/2000/09/xmldsig#" xmlns:p="http://ivaservizi.agenziaentrate.gov.it/docs/xsd/fatture/v1.2" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <FatturaElettronicaHeader>
    <DatiTrasmissione>
      <IdTrasmittente><IdPaese>IT</IdPaese><IdCodice>01234567890</IdCodice></IdTrasmittente>
      <ProgressivoInvio>PA012</ProgressivoInvio>
      <FormatoTrasmissione>FPA12</FormatoTrasmissione>
      <CodiceDestinatario>UFABCD</CodiceDestinatario>
    </DatiTrasmissione>
    <CedentePrestatore>
      <DatiAnagrafici>
        <IdFiscaleIVA><IdPaese>IT</IdPaese><IdCodice>01234567890</IdCodice></IdFiscaleIVA>
        <Anagrafica><Denominazione>Forniture Esempio S.r.l.</Denominazione></Anagrafica>
        <RegimeFiscale>RF01</RegimeFiscale>
      </DatiAnagrafici>
      <Sede><Indirizzo>Via dell'Esempio 12</Indirizzo><CAP>20100</CAP><Comune>Milano</Comune><Provincia>MI</Provincia><Nazione>IT</Nazione></Sede>
      <RiferimentoAmministrazione>FORN-0042</RiferimentoAmministrazione>
    </CedentePrestatore>
    <CessionarioCommittente>
      <DatiAnagrafici>
        <CodiceFiscale>80000000000</CodiceFiscale>
        <Anagrafica><Denominazione>Comune di Esempio</Denominazione></Anagrafica>
      </DatiAnagrafici>
      <Sede><Indirizzo>Piazza del Municipio 1</Indirizzo><CAP>00100</CAP><Comune>Esempio</Comune><Provincia>RM</Provincia><Nazione>IT</Nazione></Sede>
    </CessionarioCommittente>
    <TerzoIntermediarioOSoggettoEmittente>
      <DatiAnagrafici>
        <IdFiscaleIVA><IdPaese>IT</IdPaese><IdCodice>55566677788</IdCodice></IdFiscaleIVA>
        <Anagrafica><Denominazione>Servizi Contabili Esempio S.r.l.</Denominazione></Anagrafica>
      </DatiAnagrafici>
    </TerzoIntermediarioOSoggettoEmittente>
    <SoggettoEmittente>TZ</SoggettoEmittente>
  </FatturaElettronicaHeader>
  <FatturaElettronicaBody>
    <DatiGenerali>
      <DatiGeneraliDocumento>
        <TipoDocumento>TD01</TipoDocumento>
        <Divisa>EUR</Divisa>
        <Data>2026-11-25</Data>
        <Numero>PA/12</Numero>
        <ImportoTotaleDocumento>1098.00</ImportoTotaleDocumento>
      </DatiGeneraliDocumento>
      <DatiOrdineAcquisto>
        <RiferimentoNumeroLinea>1</RiferimentoNumeroLinea>
        <IdDocumento>DET-2026-118</IdDocumento>
        <Data>2026-10-15</Data>
        <CodiceCUP>J11B26000010001</CodiceCUP>
        <CodiceCIG>Z1234567AB</CodiceCIG>
      </DatiOrdineAcquisto>
    </DatiGenerali>
    <DatiBeniServizi>
      <DettaglioLinee>
        <NumeroLinea>1</NumeroLinea>
        <Descrizione>Fornitura di arredi per ufficio: scrivania operativa 160 x 80 cm</Descrizione>
        <Quantita>2.00</Quantita>
        <UnitaMisura>PZ</UnitaMisura>
        <DataInizioPeriodo>2026-11-01</DataInizioPeriodo>
        <DataFinePeriodo>2026-11-30</DataFinePeriodo>
        <PrezzoUnitario>450.00</PrezzoUnitario>
        <PrezzoTotale>900.00</PrezzoTotale>
        <AliquotaIVA>22.00</AliquotaIVA>
        <RiferimentoAmministrazione>CAP-1042</RiferimentoAmministrazione>
      </DettaglioLinee>
      <DatiRiepilogo>
        <AliquotaIVA>22.00</AliquotaIVA>
        <ImponibileImporto>900.00</ImponibileImporto>
        <Imposta>198.00</Imposta>
        <EsigibilitaIVA>S</EsigibilitaIVA>
        <RiferimentoNormativo>Scissione dei pagamenti</RiferimentoNormativo>
      </DatiRiepilogo>
    </DatiBeniServizi>
    <DatiPagamento>
      <CondizioniPagamento>TP02</CondizioniPagamento>
      <DettaglioPagamento>
        <ModalitaPagamento>MP05</ModalitaPagamento>
        <DataRiferimentoTerminiPagamento>2026-11-25</DataRiferimentoTerminiPagamento>
        <GiorniTerminiPagamento>30</GiorniTerminiPagamento>
        <DataScadenzaPagamento>2026-12-25</DataScadenzaPagamento>
        <ImportoPagamento>900.00</ImportoPagamento>
        <IBAN>IT60X0542811101000000123456</IBAN>
      </DettaglioPagamento>
    </DatiPagamento>
    <Allegati>
      <NomeAttachment>dettaglio-fornitura.pdf</NomeAttachment>
      <FormatoAttachment>PDF</FormatoAttachment>
      <DescrizioneAttachment>Dettaglio della fornitura</DescrizioneAttachment>
      <Attachment>@@ALLEGATO@@</Attachment>
    </Allegati>
  </FatturaElettronicaBody>
</p:FatturaElettronica>
"""

# Fattura breve con lettere accentate e simbolo dell'euro, per provare le codifiche.
ACCENTI = """<?xml version="1.0" encoding="@@CODIFICA@@"?>
<p:FatturaElettronica versione="FPR12" xmlns:p="http://ivaservizi.agenziaentrate.gov.it/docs/xsd/fatture/v1.2">
  <FatturaElettronicaHeader>
    <DatiTrasmissione>
      <IdTrasmittente><IdPaese>IT</IdPaese><IdCodice>33344455566</IdCodice></IdTrasmittente>
      <ProgressivoInvio>A1</ProgressivoInvio>
      <FormatoTrasmissione>FPR12</FormatoTrasmissione>
      <CodiceDestinatario>0000000</CodiceDestinatario>
    </DatiTrasmissione>
    <CedentePrestatore>
      <DatiAnagrafici>
        <IdFiscaleIVA><IdPaese>IT</IdPaese><IdCodice>33344455566</IdCodice></IdFiscaleIVA>
        <Anagrafica><Denominazione>Società Agricola Perché No S.s.</Denominazione></Anagrafica>
        <RegimeFiscale>RF04</RegimeFiscale>
      </DatiAnagrafici>
      <Sede><Indirizzo>Località Cà di Sotto 4</Indirizzo><CAP>37100</CAP><Comune>Verona</Comune><Provincia>VR</Provincia><Nazione>IT</Nazione></Sede>
    </CedentePrestatore>
    <CessionarioCommittente>
      <DatiAnagrafici>
        <IdFiscaleIVA><IdPaese>IT</IdPaese><IdCodice>09876543210</IdCodice></IdFiscaleIVA>
        <Anagrafica><Denominazione>Officina Dimostrativa S.n.c.</Denominazione></Anagrafica>
      </DatiAnagrafici>
      <Sede><Indirizzo>Viale della Prova 5</Indirizzo><CAP>10100</CAP><Comune>Torino</Comune><Provincia>TO</Provincia><Nazione>IT</Nazione></Sede>
    </CessionarioCommittente>
  </FatturaElettronicaHeader>
  <FatturaElettronicaBody>
    <DatiGenerali>
      <DatiGeneraliDocumento>
        <TipoDocumento>TD01</TipoDocumento>
        <Divisa>EUR</Divisa>
        <Data>2026-09-30</Data>
        <Numero>A/1</Numero>
        <Causale>Caffè, tè e più qualità@@EURO@@: già consegnati.</Causale>
      </DatiGeneraliDocumento>
    </DatiGenerali>
    <DatiBeniServizi>
      <DettaglioLinee>
        <NumeroLinea>1</NumeroLinea>
        <Descrizione>Caffè tostato in grani, qualità arabica</Descrizione>
        <Quantita>2.50</Quantita>
        <UnitaMisura>KG</UnitaMisura>
        <PrezzoUnitario>18.00</PrezzoUnitario>
        <PrezzoTotale>45.00</PrezzoTotale>
        <AliquotaIVA>10.00</AliquotaIVA>
      </DettaglioLinee>
      <DatiRiepilogo>
        <AliquotaIVA>10.00</AliquotaIVA>
        <ImponibileImporto>45.00</ImponibileImporto>
        <Imposta>4.50</Imposta>
      </DatiRiepilogo>
    </DatiBeniServizi>
  </FatturaElettronicaBody>
</p:FatturaElettronica>
"""


def scrivi(nome: str, dati: bytes) -> None:
    (FIX / nome).write_bytes(dati)
    print(f"  {nome:42s} {len(dati):>8d} byte")


def openssl(*argomenti: str) -> None:
    subprocess.run(["openssl", *argomenti], check=True, capture_output=True)


def main() -> None:
    FIX.mkdir(parents=True, exist_ok=True)
    esempio = (FIX / "esempio.xml").read_bytes()
    print("File di prova generati:")

    # --- fattura di esempio mostrata all'apertura della pagina --------------
    js = (
        "/* Fattura di esempio con dati inventati, mostrata all'apertura della pagina.\n"
        "   File generato da tools/genera-fixture.py a partire da tests/fixtures/esempio.xml. */\n"
        "self.FATTURA_ESEMPIO = "
        + json.dumps({"nome": "fattura-di-esempio.xml", "xml": esempio.decode("utf-8")}, ensure_ascii=False)
        + ";\n"
    )
    (RADICE / "site" / "assets" / "esempio.js").write_text(js, encoding="utf-8")
    print(f"  {'site/assets/esempio.js':42s} {len(js.encode()):>8d} byte")

    # --- fattura verso la pubblica amministrazione, con allegato PDF -------
    allegato = pdf_minimo("Dettaglio della fornitura (documento di prova)")
    b64 = base64.encodebytes(allegato).decode("ascii")
    scrivi("pa.xml", PA.replace("@@ALLEGATO@@", b64).encode("utf-8"))

    # --- codifiche ---------------------------------------------------------
    senza_euro = ACCENTI.replace("@@EURO@@", "")
    con_euro = ACCENTI.replace("@@EURO@@", " a 18 €/kg")
    scrivi("codifica-latin1.xml", senza_euro.replace("@@CODIFICA@@", "ISO-8859-1").encode("latin-1"))
    # dichiara UTF-8 ma è scritto in Windows-1252 (errore frequente dei gestionali)
    scrivi("codifica-dichiarata-utf8-reale-1252.xml", con_euro.replace("@@CODIFICA@@", "UTF-8").encode("cp1252"))
    # dichiara ISO-8859-1 ma è scritto in UTF-8
    scrivi("codifica-dichiarata-latin1-reale-utf8.xml", con_euro.replace("@@CODIFICA@@", "ISO-8859-1").encode("utf-8"))
    scrivi("codifica-utf8-bom.xml", b"\xef\xbb\xbf" + con_euro.replace("@@CODIFICA@@", "UTF-8").encode("utf-8"))
    scrivi("codifica-utf16.xml", b"\xff\xfe" + con_euro.replace("@@CODIFICA@@", "UTF-16").encode("utf-16-le"))

    # --- file rovinati o non pertinenti ------------------------------------
    scrivi("rotto-troncato.xml", esempio[: len(esempio) * 6 // 10])
    scrivi("non-fattura.xml", "<?xml version=\"1.0\"?>\n<catalogo><libro anno=\"2026\"><titolo>Un titolo</titolo></libro></catalogo>\n".encode())
    scrivi("vuoto.xml", b"")
    scrivi("testo.txt", "Questo non è un file di fattura.\n".encode("utf-8"))
    documento_pdf = pdf_minimo("Contratto di prova firmato digitalmente")
    scrivi("copia-di-cortesia.pdf", pdf_minimo("Copia di cortesia (documento di prova)"))

    # --- file firmati P7M ---------------------------------------------------
    if shutil.which("openssl") is None:
        raise SystemExit("OpenSSL non trovato: impossibile generare i file firmati.")
    with tempfile.TemporaryDirectory() as tmp:
        t = pathlib.Path(tmp)
        chiave, cert = str(t / "chiave.pem"), str(t / "cert.pem")
        openssl(
            "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", chiave, "-out", cert, "-days", "3650",
            "-subj", "/C=IT/O=Forniture Esempio S.r.l./CN=ROSSI MARIO/GN=MARIO/SN=ROSSI/serialNumber=TINIT-RSSMRA80A01H501U",
        )
        chiave2, cert2 = str(t / "chiave2.pem"), str(t / "cert2.pem")
        openssl(
            "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", chiave2, "-out", cert2, "-days", "3650",
            "-subj", "/C=IT/O=Studio Esempio/CN=VERDI ANNA",
        )

        def firma(sorgente: bytes, *extra: str, firmatario=(cert, chiave), formato="DER") -> bytes:
            ingresso, uscita = t / "in.bin", t / "out.bin"
            ingresso.write_bytes(sorgente)
            openssl(
                "cms", "-sign", "-binary", "-nodetach", "-md", "sha256", "-in", str(ingresso), "-signer", firmatario[0],
                "-inkey", firmatario[1], "-outform", formato, "-out", str(uscita), *extra,
            )
            return uscita.read_bytes()

        der = firma(esempio)
        scrivi("esempio.xml.p7m", der)
        # codifica BER a lunghezza indefinita, contenuto spezzato in blocchi
        scrivi("esempio-ber.xml.p7m", firma(esempio, "-stream", "-indef"))
        # stessa busta in Base64, come la salvano alcuni programmi
        scrivi("esempio-base64.xml.p7m", base64.encodebytes(der))
        scrivi("esempio-pem.xml.p7m", firma(esempio, formato="PEM"))
        # firma di una firma (due firmatari, due buste)
        scrivi("esempio-doppia.xml.p7m.p7m", firma(der, firmatario=(cert2, chiave2)))
        # un documento qualsiasi (PDF) dentro la busta
        scrivi("contratto.pdf.p7m", firma(documento_pdf))
        # busta grande spezzata in molti blocchi
        scrivi("pa-ber.xml.p7m", firma((FIX / "pa.xml").read_bytes(), "-stream", "-indef"))
        # solo la firma, senza il documento
        ingresso, uscita = t / "in.bin", t / "out.bin"
        ingresso.write_bytes(esempio)
        openssl("cms", "-sign", "-binary", "-md", "sha256", "-in", str(ingresso), "-signer", cert, "-inkey", chiave, "-outform", "DER", "-out", str(uscita))
        scrivi("firma-separata.p7s", uscita.read_bytes())
        # busta troncata a metà
        scrivi("rotto-troncato.xml.p7m", der[: len(der) // 2])

    # --- archivio ZIP -------------------------------------------------------
    percorso = FIX / "fatture.zip"
    with zipfile.ZipFile(percorso, "w") as z:
        z.writestr(zipfile.ZipInfo("esempio.xml"), esempio, compress_type=zipfile.ZIP_DEFLATED)
        z.writestr(zipfile.ZipInfo("novembre/parcella.xml"), (FIX / "parcella.xml").read_bytes(), compress_type=zipfile.ZIP_STORED)
        z.writestr(zipfile.ZipInfo("novembre/esempio.xml.p7m"), (FIX / "esempio.xml.p7m").read_bytes(), compress_type=zipfile.ZIP_DEFLATED)
        z.writestr(zipfile.ZipInfo("novembre/lotto.xml"), (FIX / "lotto.xml").read_bytes(), compress_type=zipfile.ZIP_DEFLATED)
        z.writestr(zipfile.ZipInfo("ricevute/IT01234567890_00184_RC_001.xml"), (FIX / "IT01234567890_00184_RC_001.xml").read_bytes(), compress_type=zipfile.ZIP_DEFLATED)
        z.writestr(zipfile.ZipInfo("rotto.xml"), (FIX / "rotto-troncato.xml").read_bytes(), compress_type=zipfile.ZIP_DEFLATED)
        z.writestr(zipfile.ZipInfo("leggimi.txt"), "File di prova.\n".encode(), compress_type=zipfile.ZIP_STORED)
        z.writestr(zipfile.ZipInfo("copia-di-cortesia.pdf"), (FIX / "copia-di-cortesia.pdf").read_bytes(), compress_type=zipfile.ZIP_DEFLATED)
        z.writestr(zipfile.ZipInfo("__MACOSX/._esempio.xml"), b"\x00\x05\x16\x07", compress_type=zipfile.ZIP_STORED)
        z.writestr(zipfile.ZipInfo("novembre/"), b"")
    print(f"  {'fatture.zip':42s} {percorso.stat().st_size:>8d} byte")


if __name__ == "__main__":
    main()
