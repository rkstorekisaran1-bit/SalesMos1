import PizZip from "pizzip";
import Docxtemplater from "docxtemplater";
import InspectModule from "docxtemplater/js/inspect-module.js";

const WORD_NS =
  "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

// =====================================================
// MEMBACA PLACEHOLDER YANG SUDAH ADA
// =====================================================

export async function scanDocxTemplate(file) {
  const arrayBuffer = await file.arrayBuffer();
  const zip = new PizZip(arrayBuffer);
  const inspectModule = InspectModule();

  new Docxtemplater(zip, {
    modules: [inspectModule],
    paragraphLoop: true,
    linebreaks: true
  });

  const tags = inspectModule.getAllTags();

  function extractFields(obj, prefix = "") {
    const fields = [];

    for (const [key, value] of Object.entries(obj || {})) {
      const fieldName = prefix
        ? `${prefix}.${key}`
        : key;

      if (
        value &&
        typeof value === "object" &&
        Object.keys(value).length > 0
      ) {
        fields.push(...extractFields(value, fieldName));
      } else {
        fields.push(fieldName);
      }
    }

    return fields;
  }

  return [...new Set(extractFields(tags))];
}

// =====================================================
// PEMETAAN LABEL DOKUMEN KE FIELD APLIKASI
// =====================================================

const FIELD_MAPPING = {
  "nama": {
    field: "full_name",
    available: true
  },
  "nama pemesan": {
    field: "full_name",
    available: true
  },
  "alamat": {
    field: "address",
    available: true
  },
  "no ktp": {
    field: "nik",
    available: true
  },
  "nomor ktp": {
    field: "nik",
    available: true
  },
  "nik": {
    field: "nik",
    available: true
  },
  "nama rekening": {
    field: "bank_account_name",
    available: false
  },
  "bank": {
    field: "bank_name",
    available: false
  },
  "nominal panjar": {
    field: "payment.down_payment",
    available: true
  },
  "tgl transfer": {
    field: "transfer_date",
    available: false
  },
  "tanggal transfer": {
    field: "transfer_date",
    available: false
  },
  "nama stnk": {
    field: "stnk_name",
    available: false
  },
  "tipe": {
    field: "vehicle.variant",
    available: true
  }
};

// =====================================================
// NORMALISASI LABEL
// =====================================================

function normalizeLabel(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[.:]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

// =====================================================
// ANALISIS DOCX DAN DETEKSI KANDIDAT FIELD
// =====================================================

export async function analyzeDocxTemplate(file) {
  if (!file) {
    throw new Error("File DOCX belum dipilih.");
  }

  const arrayBuffer = await file.arrayBuffer();
  const zip = new PizZip(arrayBuffer);

  const candidates = [];

  const xmlFiles = Object.keys(zip.files).filter(name =>
    /^word\/(document|header\d*|footer\d*)\.xml$/.test(name)
  );

  if (xmlFiles.length === 0) {
    throw new Error("Struktur dokumen Word tidak ditemukan.");
  }

  for (const fileName of xmlFiles) {
    const xmlFile = zip.file(fileName);

    if (!xmlFile) continue;

    const xmlText = xmlFile.asText();

    const xml = new DOMParser().parseFromString(
      xmlText,
      "application/xml"
    );

    if (xml.getElementsByTagName("parsererror").length) {
      throw new Error(
        `XML dokumen tidak dapat dibaca: ${fileName}`
      );
    }

    const paragraphs = xml.getElementsByTagNameNS(
      WORD_NS,
      "p"
    );

    for (let i = 0; i < paragraphs.length; i++) {
      const paragraph = paragraphs[i];

      const text = Array.from(
        paragraph.getElementsByTagNameNS(WORD_NS, "t")
      )
        .map(node => node.textContent || "")
        .join("")
        .replace(/\s+/g, " ")
        .trim();

      if (!text || !text.includes(":")) continue;

      const separator = text.indexOf(":");

      const label = text.slice(0, separator).trim();
      const value = text.slice(separator + 1).trim();

      const normalizedLabel = normalizeLabel(label);

      const mapping = FIELD_MAPPING[normalizedLabel];

      if (!mapping) continue;

      // Mengenali XXXXX, XXXXXX, Rp XXXXX,
      // serta penanda kosong berupa garis bawah.
      const marker = value.match(
        /X{3,}|_{3,}|\.{3,}/i
      );

      if (!marker) continue;

      candidates.push({
        id: `${fileName}:${i}`,
        source: fileName,
        paragraphIndex: i,
        label,
        originalText: text,
        originalValue: value,
        marker: marker[0],
        suggestedField: mapping.field,
        availableInCustomerData: mapping.available,
        requiresAdminReview: true
      });
    }
  }

  return {
    fileName: file.name,
    totalCandidates: candidates.length,
    candidates
  };
}