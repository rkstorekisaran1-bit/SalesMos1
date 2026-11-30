export const LOCAL_DOCX_TEMPLATES = [
  "Form Permohonan Faktur Kendaraan & BBN.docx",
  "SP BPKB CASH BEDA NAMA (NAMA PERUSAHAAN).docx",
  "SP BPKB CASH BEDA NAMA (NAMA PRIBADI).docx",
  "SP BPKB LEASING LAIN NON DSF- SURAT KUASA PENYERAHAN BPKB NON DSF (AN PERUSAHAAN).docx",
  "SP BPKB LEASING LAIN NON DSF- SURAT KUASA PENYERAHAN BPKB NON DSF (AN PRIBADI).docx",
  "SP FAKTUR PAJAK DAN BPKB.docx",
  "SP JTO (NAMA PERUSAHAAN).docx",
  "SP JTO (NAMA PRIBADI).docx",
  "SP TANPA PLAT - AN. PERUSAHAAN.docx",
  "SP TANPA PLAT - CUSTOMER RETAIL.docx",
  "SP TRANSFER (BATAL) - PEMBAYARAN TRANSFER.docx",
  "SP TRANSFER (BATAL) - PEMBAYARAN TUNAI.docx",
  "SP TRANSFER BEDA NAMA (1 ORG YANG SAMA, KURANG MARGA DLL).docx",
  "SURAT KEPEMILIKAN PERUSAHAAN.docx",
  "SURAT KUASA PENGAMBILAN BPKB (CASH) - PIHAK KE 3.docx",
  "SURAT KUASA PENUNJUKAN DO & PENGIRIMAN UNIT LANGSUNG DARI JAKARTA.docx",
  "SURAT KUASA PENUNJUKKAN DO- AN. PERUSAHAAN.docx",
  "SURAT KUASA PENUNJUKKAN DO- AN. PRIBADI.docx",
  "Surat Permohonan Pengembalian Dana.docx",
  "SURAT PERMOHONAN TRANSFER LEBIH BAYAR (AN PERUSAHAAN).docx",
  "SURAT PERMOHONAN TRANSFER LEBIH BAYAR (AN PRIBADI).docx",
  "SURAT PERNYATAAN ANTAR KENDARAAN OLEH SPV KE TEMPAT KONSUMEN.docx",
  "SURAT PERNYATAAN BEDA TANDA TANGAN (CASH).docx",
  "SURAT PERNYATAAN BEDA TANDA TANGAN (KREDIT).docx",
  "SURAT PERNYATAAN BEDA TRANSFER - KESALAHAN PENCATATAN DI KETERANGAN.docx",
  "SURAT PERNYATAAN BEDA TRANSFER.docx",
  "SURAT PERNYATAAN IDENTITAS KTP.docx",
  "Surat Pernyataan Kwitansi Hilang.docx",
  "Surat Pernyataan Pembatalan Blibli & Finpay.docx",
  "SURAT PERNYATAAN POT DP.docx",
];

function normalizeName(text = "") {
  return String(text)
    .replace(/\.docx$/i, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();
}

export function findTemplateFileByName(templateName = "") {
  const target = normalizeName(templateName);
  if (!target) return null;

  for (const file of LOCAL_DOCX_TEMPLATES) {
    if (normalizeName(file) === target) {
      return file;
    }
  }

  const targetTokens = new Set(target.split(" ").filter(Boolean));
  let bestFile = null;
  let bestScore = 0;

  for (const file of LOCAL_DOCX_TEMPLATES) {
    const fileTokens = new Set(normalizeName(file).split(" ").filter(Boolean));
    let overlap = 0;
    for (const token of targetTokens) {
      if (fileTokens.has(token)) overlap += 1;
    }
    const unionSize = new Set([...targetTokens, ...fileTokens]).size || 1;
    const score = overlap / unionSize;
    if (score > bestScore && score >= 0.55) {
      bestScore = score;
      bestFile = file;
    }
  }

  return bestFile;
}
