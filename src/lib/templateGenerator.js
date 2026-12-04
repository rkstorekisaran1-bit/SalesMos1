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
    if (key === "ktp_attachment") {
      result[key] = "";
      continue;
    }
    result[key] =
      value === null || value === undefined || value === ""
        ? ""
        : value;
  }

  return result;
}

function injectKtpAttachmentImage(zip, dataUrl) {
  const match = String(dataUrl || "").match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/i);
  if (!match) return false;
  const rawExt = match[1].toLowerCase();
  const ext = rawExt === "jpeg" ? "jpg" : rawExt;
  const mime = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
  const binStr = atob(match[2]);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i += 1) {
    bytes[i] = binStr.charCodeAt(i);
  }

  const mediaName = `ktp_attachment.${ext}`;
  zip.file(`word/media/${mediaName}`, bytes);

  const ctXml = zip.file("[Content_Types].xml")?.asText() || "";
  if (ctXml && !ctXml.includes(`Extension="${ext}"`)) {
    zip.file(
      "[Content_Types].xml",
      ctXml.replace(
        "</Types>",
        `<Default Extension="${ext}" ContentType="${mime}"/></Types>`
      )
    );
  }

  const relsPath = "word/_rels/document.xml.rels";
  const relsXml = zip.file(relsPath)?.asText() || "";
  const rId = "rIdKtpAttachment";
  if (relsXml && !relsXml.includes(rId)) {
    zip.file(
      relsPath,
      relsXml.replace(
        "</Relationships>",
        `<Relationship Id="${rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${mediaName}"/></Relationships>`
      )
    );
  }

  const docXml = zip.file("word/document.xml")?.asText() || "";
  const cx = 3657600; // ~10.1 cm
  const cy = 2316480; // ~6.4 cm
  const drawingRun = `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="901" name="KTP"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="901" name="KTP"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rId}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;

  const replaced = docXml.replace(
    /<w:r[^>]*>(?:(?!<\/w:r>).)*?\{ktp_attachment\}(?:(?!<\/w:r>).)*?<\/w:r>/s,
    drawingRun
  );
  zip.file("word/document.xml", replaced);
  return true;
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

    if (data?.ktp_attachment) {
      injectKtpAttachmentImage(zip, data.ktp_attachment);
    }

    const doc = new Docxtemplater(zip, {
      paragraphLoop: true,
      linebreaks: true,
      delimiters: {
        start: "{",
        end: "}"
      },
      nullGetter() {
        return "";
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