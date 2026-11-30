import PizZip from "pizzip";
import Docxtemplater from "docxtemplater";
import { saveAs } from "file-saver";

const MIME_DOCX =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

function sanitizeFileName(value) {
  return String(value || "Dokumen")
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, "_")
    .replace(/\s+/g, "_")
    .slice(0, 120);
}

function normalizeTemplateData(data) {
  const result = {};

  for (const [key, value] of Object.entries(data || {})) {
    result[key] =
      value === null || value === undefined || value === ""
        ? "-"
        : value;
  }

  return result;
}

/**
 * Membuat DOCX dari template yang sudah diunggah.
 *
 * templateFile : File / Blob / ArrayBuffer
 * data         : Object berisi placeholder dan nilainya
 * fileName     : Nama file hasil generate
 *
 * Return       : Blob DOCX
 */
export async function generateDocxFromTemplate({
  templateFile,
  data,
  fileName = "Dokumen_Chery",
  download = true
}) {
  if (!templateFile) {
    throw new Error("File template DOCX belum dipilih.");
  }

  if (!data || typeof data !== "object") {
    throw new Error("Data untuk mengisi template tidak tersedia.");
  }

  try {
    const content =
      templateFile instanceof ArrayBuffer ||
      templateFile instanceof Uint8Array
        ? templateFile
        : await templateFile.arrayBuffer();

    const zip = new PizZip(content);

    const doc = new Docxtemplater(zip, {
      paragraphLoop: true,
      linebreaks: true,
      delimiters: {
        start: "{",
        end: "}"
      },
      nullGetter() {
        return "-";
      }
    });

    doc.render(normalizeTemplateData(data));

    const blob = doc.getZip().generate({
      type: "blob",
      mimeType: MIME_DOCX,
      compression: "DEFLATE"
    });

    if (download) {
      const safeName = sanitizeFileName(fileName);
      saveAs(blob, `${safeName}.docx`);
    }

    return blob;

  } catch (error) {
    console.error("Template generation error:", error);

    const detail =
      error.properties?.errors
        ?.map(item => item.properties?.explanation || item.message)
        .filter(Boolean)
        .join("; ");

    throw new Error(
      detail ||
      error.message ||
      "Gagal membuat dokumen dari template DOCX."
    );
  }
}