import React, { useEffect, useMemo, useState } from "react";
import PizZip from "pizzip";
import Docxtemplater from "docxtemplater";
import { saveAs } from "file-saver";
import { supabase, isCloudConfigured } from "./lib/supabase.js";

const BUCKET = "chery-documents";
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const PDF_MIME = "application/pdf";
const WORD_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

const FIELD_MAPPING = {
  "nama": "full_name",
  "nama pemesan": "full_name",
  "alamat": "address",
  "no ktp": "nik",
  "nomor ktp": "nik",
  "nik": "nik",
  "nama rekening": "bank_account_name",
  "bank": "bank_name",
  "nominal panjar": "payment.down_payment",
  "uang muka": "payment.down_payment",
  "tgl transfer": "transfer_date",
  "tanggal transfer": "transfer_date",
  "nama stnk": "stnk_name",
  "tipe": "vehicle.variant",
  "tipe kendaraan": "vehicle.variant",
  "nama sales": "sales_name",
  "nomor telepon": "phone",
  "telepon": "phone",
  "email": "email",
  "nomor spk": "vehicle.spk_no",
  "no spk": "vehicle.spk_no",
  "nomor rangka": "vehicle.vin",
  "nomor mesin": "vehicle.engine_no"
};

const FIELD_OPTIONS = [
  ["full_name", "Nama Pelanggan"],
  ["nik", "NIK"],
  ["address", "Alamat"],
  ["phone", "Nomor Telepon"],
  ["email", "Email"],
  ["birth_place", "Tempat Lahir"],
  ["birth_date", "Tanggal Lahir"],
  ["occupation", "Pekerjaan"],
  ["sales_name", "Nama Sales"],
  ["bank_account_name", "Nama Rekening"],
  ["bank_name", "Nama Bank"],
  ["transfer_date", "Tanggal Transfer"],
  ["stnk_name", "Nama STNK"],
  ["vehicle.model", "Model Kendaraan"],
  ["vehicle.variant", "Tipe / Varian"],
  ["vehicle.color", "Warna Kendaraan"],
  ["vehicle.year", "Tahun Kendaraan"],
  ["vehicle.vin", "Nomor Rangka"],
  ["vehicle.engine_no", "Nomor Mesin"],
  ["vehicle.spk_no", "Nomor SPK"],
  ["payment.price", "Harga Kendaraan"],
  ["payment.discount", "Diskon"],
  ["payment.down_payment", "DP / Panjar"],
  ["payment.payment_method", "Metode Pembayaran"],
  ["payment.leasing", "Leasing"],
  ["payment.receipt_no", "Nomor Kwitansi"]
];

function normalizeLabel(value) {
  return String(value || "").toLowerCase()
    .replace(/[.:]/g, "").replace(/\s+/g, " ").trim();
}

function getFileExtension(name) {
  return String(name || "").split(".").pop().toLowerCase();
}

function safeFileName(value) {
  return String(value || "Dokumen")
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, "_")
    .replace(/\s+/g, "_").slice(0, 120);
}

function parseDetectedFields(value) {
  let parsed = value;

  // Mendukung array JSONB, string JSON, dan JSON yang tersimpan berlapis.
  for (let i = 0; i < 2; i += 1) {
    if (Array.isArray(parsed)) return parsed;
    if (typeof parsed !== "string") break;
    try {
      parsed = JSON.parse(parsed);
    } catch {
      return [];
    }
  }

  if (parsed && typeof parsed === "object") {
    if (Array.isArray(parsed.candidates)) return parsed.candidates;
    if (Array.isArray(parsed.fields)) return parsed.fields;
    if (Array.isArray(parsed.detected_fields)) return parsed.detected_fields;
  }
  return [];
}

function serializeDetectedFields(existingValue, candidates) {
  return typeof existingValue === "string"
    ? JSON.stringify(candidates)
    : candidates;
}

function formatDate(value) {
  if (!value) return "-";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString("id-ID");
}

function getErrorMessage(error) {
  if (!error) return "Kesalahan tidak diketahui.";
  if (typeof error === "string") return error;
  return [
    error.message,
    error.code ? `Kode: ${error.code}` : "",
    error.details ? `Detail: ${error.details}` : "",
    error.hint ? `Petunjuk: ${error.hint}` : ""
  ].filter(Boolean).join(" | ");
}

function getCustomerField(customer, path) {
  return String(path || "").split(".")
    .reduce((value, key) => value?.[key], customer);
}

function getTemplateData(customer) {
  return {
    ...customer,
    vehicle: { ...(customer?.vehicle || {}) },
    payment: { ...(customer?.payment || {}) }
  };
}

// =====================================================
// ANALISIS DOCX
// =====================================================

async function analyzeDocxTemplate(fileBlob, fileName) {
  const zip = new PizZip(await fileBlob.arrayBuffer());
  const xmlFiles = Object.keys(zip.files).filter(name =>
    /^word\/(document|header\d*|footer\d*)\.xml$/.test(name)
  );

  if (!xmlFiles.length) {
    throw new Error("Struktur dokumen Word tidak ditemukan.");
  }

  const candidates = [];
  const diagnostics = [];
  const markerPattern = /X{3,}|_{3,}|\.{3,}|[-–—]{4,}/i;

  // Word sering memecah satu baris menjadi beberapa run dan menyimpan TAB
  // sebagai elemen <w:tab/>, bukan sebagai teks. Gabungkan seluruh isi paragraf.
  function readParagraphText(paragraph) {
    let output = "";
    function walk(node) {
      if (node.nodeType === 1 && node.namespaceURI === WORD_NS) {
        if (node.localName === "t") {
          output += node.textContent || "";
          return;
        }
        if (node.localName === "tab" || node.localName === "br" || node.localName === "cr") {
          output += " ";
          return;
        }
      }
      for (const child of Array.from(node.childNodes || [])) walk(child);
    }
    walk(paragraph);
    return output.replace(/\s+/g, " ").trim();
  }

  for (const xmlName of xmlFiles) {
    const xmlFile = zip.file(xmlName);
    if (!xmlFile) continue;

    const xmlDoc = new DOMParser().parseFromString(xmlFile.asText(), "application/xml");
    if (xmlDoc.getElementsByTagName("parsererror").length) {
      throw new Error(`XML dokumen tidak dapat dibaca: ${xmlName}`);
    }

    const paragraphs = xmlDoc.getElementsByTagNameNS(WORD_NS, "p");
    for (let i = 0; i < paragraphs.length; i += 1) {
      const text = readParagraphText(paragraphs[i]);
      if (!text || !text.includes(":")) continue;

      const separator = text.indexOf(":");
      const label = text.slice(0, separator).trim();
      const value = text.slice(separator + 1).trim();
      const normalizedLabel = normalizeLabel(label);
      const markerMatch = value.match(markerPattern);

      // Simpan diagnostik agar bila dokumen tidak cocok, kita dapat melihat
      // teks yang benar-benar berhasil dibaca dari file di Storage.
      diagnostics.push({
        source: xmlName,
        paragraphIndex: i,
        label,
        normalizedLabel,
        hasMarker: Boolean(markerMatch),
        mapped: Boolean(FIELD_MAPPING[normalizedLabel])
      });

      // Semua label yang memiliki pola label:isian dan penanda kosong menjadi
      // kandidat. Label tak dikenal tetap ditampilkan agar Admin dapat memilih
      // field secara manual, bukan langsung menggagalkan pemindaian.
      if (!label || !/[a-zA-ZÀ-ÿ]/.test(label) || !markerMatch) continue;
      if (label.length > 80 || value.length > 300) continue;

      const mapping = FIELD_MAPPING[normalizedLabel] || "";
      candidates.push({
        id: `${xmlName}:${i}`,
        source: xmlName,
        paragraphIndex: i,
        label,
        originalText: text,
        originalValue: value,
        marker: markerMatch[0],
        suggestedField: mapping,
        requiresAdminReview: true,
        mappingSuggested: Boolean(mapping)
      });
    }
  }

  console.log("[SCAN] Diagnostik paragraf berlabel:", diagnostics);
  return { fileName, totalCandidates: candidates.length, candidates, diagnostics };
}

// =====================================================
// MENYIAPKAN TEMPLATE BARU - FILE ASLI TIDAK DIUBAH
// =====================================================

function replaceMarkerInParagraph(paragraph, marker, placeholder) {
  const nodes = Array.from(paragraph.getElementsByTagNameNS(WORD_NS, "t"));
  const combinedText = nodes.map(node => node.textContent || "").join("");
  const markerIndex = combinedText.indexOf(marker);
  if (markerIndex < 0) return false;

  const markerEnd = markerIndex + marker.length;
  let currentOffset = 0;
  let inserted = false;

  for (const node of nodes) {
    const text = node.textContent || "";
    const nodeStart = currentOffset;
    const nodeEnd = nodeStart + text.length;
    const overlapStart = Math.max(nodeStart, markerIndex);
    const overlapEnd = Math.min(nodeEnd, markerEnd);

    if (overlapStart < overlapEnd) {
      const localStart = overlapStart - nodeStart;
      const localEnd = overlapEnd - nodeStart;
      node.textContent = inserted
        ? text.slice(0, localStart) + text.slice(localEnd)
        : text.slice(0, localStart) + placeholder + text.slice(localEnd);
      if (!inserted) inserted = true;
      node.setAttributeNS(
        "http://www.w3.org/XML/1998/namespace",
        "xml:space",
        "preserve"
      );
    }
    currentOffset = nodeEnd;
  }
  return inserted;
}

async function prepareDocxTemplate(fileBlob, candidates) {
  const zip = new PizZip(await fileBlob.arrayBuffer());
  const grouped = {};

  for (const candidate of candidates) {
    if (!candidate.suggestedField) {
      throw new Error(`Field untuk label "${candidate.label}" belum dipilih.`);
    }
    if (!grouped[candidate.source]) grouped[candidate.source] = [];
    grouped[candidate.source].push(candidate);
  }

  for (const [xmlName, items] of Object.entries(grouped)) {
    const xmlFile = zip.file(xmlName);
    if (!xmlFile) throw new Error(`File XML tidak ditemukan: ${xmlName}`);

    const xmlDoc = new DOMParser().parseFromString(xmlFile.asText(), "application/xml");
    const paragraphs = xmlDoc.getElementsByTagNameNS(WORD_NS, "p");

    for (const candidate of items) {
      const paragraph = paragraphs[candidate.paragraphIndex];
      if (!paragraph) {
        throw new Error(`Paragraf untuk ${candidate.label} tidak ditemukan.`);
      }
      const success = replaceMarkerInParagraph(
        paragraph, candidate.marker, `{${candidate.suggestedField}}`
      );
      if (!success) {
        throw new Error(`Penanda ${candidate.marker} pada "${candidate.label}" tidak ditemukan.`);
      }
    }
    zip.file(xmlName, new XMLSerializer().serializeToString(xmlDoc));
  }

  return zip.generate({
    type: "blob",
    mimeType: DOCX_MIME,
    compression: "DEFLATE"
  });
}

// =====================================================
// GENERATOR DOCX
// =====================================================

async function generateCustomerDocument(templateBlob, customer) {
  const zip = new PizZip(await templateBlob.arrayBuffer());
  const doc = new Docxtemplater(zip, {
    paragraphLoop: true,
    linebreaks: true,
    delimiters: { start: "{", end: "}" },
    nullGetter() { return "-"; }
  });
  doc.render(getTemplateData(customer));
  return doc.getZip().generate({
    type: "blob",
    mimeType: DOCX_MIME,
    compression: "DEFLATE"
  });
}

// =====================================================
// KOMPONEN UTAMA
// =====================================================

export default function DocumentLibrary({ profile, customers = [] }) {
  const isAdmin = String(profile?.role || "").trim().toLowerCase() === "admin";

  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [scanningId, setScanningId] = useState(null);
  const [processingApproval, setProcessingApproval] = useState(false);
  const [generating, setGenerating] = useState(false);

  const [query, setQuery] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const [reviewDoc, setReviewDoc] = useState(null);
  const [reviewCandidates, setReviewCandidates] = useState([]);

  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const [selectedTemplateId, setSelectedTemplateId] = useState("");

  // LOAD DATA
  async function loadDocuments() {
    if (!supabase) {
      setDocuments([]);
      setError("Supabase belum dikonfigurasi.");
      return [];
    }

    setLoading(true);
    try {
      const { data, error: loadError } = await supabase
        .from("document_library")
        .select("*")
        .order("created_at", { ascending: false });
      if (loadError) throw loadError;
      const rows = data || [];
      setDocuments(rows);
      return rows;
    } catch (err) {
      console.error("[DOCUMENT] Load error:", err);
      setError(`Gagal memuat pustaka dokumen: ${getErrorMessage(err)}`);
      return [];
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDocuments();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredDocuments = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    if (!keyword) return documents;
    return documents.filter(doc =>
      [doc.title, doc.file_name, doc.category, doc.description]
        .filter(Boolean).join(" ").toLowerCase().includes(keyword)
    );
  }, [documents, query]);

  const preparedTemplates = useMemo(() =>
    documents.filter(doc =>
      doc.document_type === "auto" && doc.scan_status === "success"
    ), [documents]);

  const selectedCustomer = customers.find(
    customer => String(customer.id) === String(selectedCustomerId)
  );
  const selectedTemplate = preparedTemplates.find(
    doc => String(doc.id) === String(selectedTemplateId)
  );

  // UPLOAD
  async function handleUpload(event) {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    if (!files.length) return;

    if (!isAdmin) {
      setError("Hanya Admin yang dapat mengunggah dokumen.");
      return;
    }
    if (!supabase) {
      setError("Supabase belum dikonfigurasi.");
      return;
    }

    setError("");
    setMessage("");
    setUploading(true);

    try {
      let uploadedCount = 0;
      for (const file of files) {
        const extension = getFileExtension(file.name);
        const isDocx = extension === "docx" && (file.type === DOCX_MIME || file.type === "");
        const isPdf = extension === "pdf" && (file.type === PDF_MIME || file.type === "");
        if (!isDocx && !isPdf) {
          throw new Error(`${file.name}: hanya PDF dan DOCX yang diperbolehkan.`);
        }
        if (file.size > MAX_FILE_SIZE) {
          throw new Error(`${file.name}: ukuran melebihi batas 10 MB.`);
        }

        const contentType = isDocx ? DOCX_MIME : PDF_MIME;
        const uniqueName = `${crypto.randomUUID()}_${safeFileName(file.name)}`;
        const { error: uploadError } = await supabase.storage
          .from(BUCKET)
          .upload(uniqueName, file, { upsert: false, contentType });
        if (uploadError) throw uploadError;

        const userId = profile?.id || profile?.user_id || null;
        const { error: insertError } = await supabase
          .from("document_library")
          .insert({
            title: file.name.replace(/\.[^.]+$/, ""),
            category: "Umum",
            description: "",
            document_type: "direct_print",
            detected_fields: "[]",
            scan_status: "not_scanned",
            scan_error: null,
            file_name: file.name,
            file_path: uniqueName,
            file_size: file.size,
            mime_type: contentType,
            created_by: userId
          });

        if (insertError) {
          await supabase.storage.from(BUCKET).remove([uniqueName]);
          throw insertError;
        }
        uploadedCount += 1;
      }
      setMessage(`${uploadedCount} dokumen berhasil diunggah.`);
      await loadDocuments();
    } catch (err) {
      console.error("[DOCUMENT] Upload error:", err);
      setError(`Upload gagal: ${getErrorMessage(err)}`);
      await loadDocuments();
    } finally {
      setUploading(false);
    }
  }

  // DOWNLOAD / OPEN
  async function handleDownload(doc, open = false) {
    if (!supabase) {
      setError("Supabase belum dikonfigurasi.");
      return;
    }
    setError("");
    setMessage("");
    try {
      const { data, error: downloadError } = await supabase.storage
        .from(BUCKET).download(doc.file_path);
      if (downloadError) throw downloadError;
      if (!data) throw new Error("File tidak ditemukan di Storage.");

      if (open) {
        const url = URL.createObjectURL(data);
        const newWindow = window.open(url, "_blank");
        if (!newWindow) {
          URL.revokeObjectURL(url);
          throw new Error("Browser memblokir pop-up. Izinkan pop-up lalu coba lagi.");
        }
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      } else {
        saveAs(data, doc.file_name || `${doc.title}.docx`);
      }
    } catch (err) {
      console.error("[DOCUMENT] Download error:", err);
      setError(`Gagal mengambil dokumen: ${getErrorMessage(err)}`);
    }
  }

  // DELETE
  async function handleDelete(doc) {
    if (!isAdmin) {
      setError("Hanya Admin yang dapat menghapus dokumen.");
      return;
    }
    if (!window.confirm(`Hapus dokumen "${doc.title}"?`)) return;
    if (!supabase) return;

    setError("");
    setMessage("");
    try {
      const { error: deleteError } = await supabase
        .from("document_library").delete().eq("id", doc.id);
      if (deleteError) throw deleteError;

      if (doc.file_path) {
        const { error: storageError } = await supabase.storage
          .from(BUCKET).remove([doc.file_path]);
        if (storageError) {
          console.error("[DOCUMENT] Storage cleanup error:", storageError);
          setMessage("Record dihapus, tetapi file Storage belum berhasil dibersihkan.");
        } else {
          setMessage("Dokumen berhasil dihapus.");
        }
      } else {
        setMessage("Record dokumen berhasil dihapus.");
      }

      if (reviewDoc?.id === doc.id) {
        setReviewDoc(null);
        setReviewCandidates([]);
      }
      await loadDocuments();
    } catch (err) {
      console.error("[DOCUMENT] Delete error:", err);
      setError(`Gagal menghapus dokumen: ${getErrorMessage(err)}`);
    }
  }

  // SCAN DOCX
  async function handleScanLibraryDoc(doc) {
    if (!isAdmin) {
      setError("Hanya Admin yang dapat memindai dokumen.");
      return;
    }
    if (doc.mime_type !== DOCX_MIME) {
      setError("Hanya dokumen DOCX yang dapat dipindai.");
      return;
    }
    if (scanningId !== null) return;
    if (!supabase) {
      setError("Supabase belum dikonfigurasi.");
      return;
    }

    setScanningId(doc.id);
    setReviewDoc(null);
    setReviewCandidates([]);
    setError("");
    setMessage("");

    try {
      console.log("[SCAN] Mulai:", { id: doc.id, title: doc.title, file: doc.file_name });
      if (!doc.file_path) throw new Error("file_path tidak tersedia.");

      const { data: fileBlob, error: downloadError } = await supabase.storage
        .from(BUCKET).download(doc.file_path);
      if (downloadError) throw downloadError;
      if (!fileBlob) throw new Error("File DOCX tidak ditemukan.");

      const result = await analyzeDocxTemplate(fileBlob, doc.file_name);
      console.log("[SCAN] Hasil:", result);
      if (!result.candidates.length) {
        const readableLabels = (result.diagnostics || [])
          .slice(0, 12)
          .map(item => `${item.label || "(tanpa label)"}: ${item.hasMarker ? "ada penanda" : "tanpa penanda"}`)
          .join("; ");
        throw new Error(
          `Tidak ditemukan kandidat field pada file yang diunduh dari Storage. ` +
          `Paragraf berlabel yang terbaca: ${result.diagnostics?.length || 0}. ` +
          (readableLabels ? `Contoh: ${readableLabels}` : "Tidak ada paragraf dengan tanda titik dua yang terbaca.")
        );
      }

      const detectedValue = serializeDetectedFields(doc.detected_fields, result.candidates);
      const { data: updatedRow, error: updateError } = await supabase
        .from("document_library")
        .update({
          document_type: "auto",
          detected_fields: detectedValue,
          scan_status: "needs_review",
          scan_error: null
        })
        .eq("id", doc.id)
        .select("id, title, document_type, scan_status, detected_fields")
        .maybeSingle();

      if (updateError) throw updateError;
      if (!updatedRow) {
        throw new Error(
          "Analisis selesai, tetapi UPDATE tidak mengembalikan record. Periksa policy UPDATE dan SELECT RLS untuk dokumen ini."
        );
      }
      if (updatedRow.scan_status !== "needs_review") {
        throw new Error(`Status hasil pemindaian tidak sesuai: ${updatedRow.scan_status || "(kosong)"}.`);
      }

      console.log("[SCAN] Database berhasil diperbarui:", updatedRow);
      await loadDocuments();
      setMessage(
        `Pemindaian ${doc.title} berhasil disimpan. Ditemukan ${result.candidates.length} kandidat field. Silakan klik Review untuk pemeriksaan Admin.`
      );
    } catch (err) {
      console.error("[SCAN] Gagal:", err);
      const detail = getErrorMessage(err);

      // Jangan mengganti status menjadi failed jika UPDATE mungkin sudah berhasil
      // tetapi respons tidak mengembalikan row karena policy SELECT.
      const noReturnedRow = String(err?.message || "").includes("tidak mengembalikan record");
      if (!noReturnedRow) {
        const { error: failedUpdateError } = await supabase
          .from("document_library")
          .update({ scan_status: "failed", scan_error: detail })
          .eq("id", doc.id);
        if (failedUpdateError) {
          console.error("[SCAN] Gagal menyimpan status error:", failedUpdateError);
        }
      }
      await loadDocuments();
      setError(`Pemindaian gagal: ${detail}`);
    } finally {
      setScanningId(null);
    }
  }

  // OPEN ADMIN REVIEW
  async function handleOpenReview(doc) {
    console.log("[REVIEW] Tombol diklik:", doc?.id, doc?.title);
    console.log("[REVIEW] role:", profile?.role, "isAdmin:", isAdmin);

    if (!isAdmin) {
      setError("Akun yang digunakan tidak terdeteksi sebagai Admin.");
      return;
    }
    if (!supabase) {
      setError("Supabase belum dikonfigurasi.");
      return;
    }

    setError("");
    setMessage("");
    try {
      // Ambil record terbaru agar tidak menggunakan data tabel yang kedaluwarsa.
      const { data: freshDoc, error: readError } = await supabase
        .from("document_library").select("*").eq("id", doc.id).maybeSingle();
      if (readError) throw readError;
      if (!freshDoc) {
        throw new Error("Record tidak dapat dibaca. Periksa policy SELECT RLS.");
      }

      const candidates = parseDetectedFields(freshDoc.detected_fields);
      console.log("[REVIEW] detected_fields:", freshDoc.detected_fields);
      console.log("[REVIEW] parsed candidates:", candidates);

      if (!candidates.length) {
        throw new Error(
          "Data kandidat field tidak ditemukan atau format detected_fields tidak sesuai."
        );
      }

      setReviewDoc(freshDoc);
      setReviewCandidates(candidates.map((candidate, index) => ({
        ...candidate,
        id: candidate.id || `candidate-${index}`,
        suggestedField: candidate.suggestedField || ""
      })));

      console.log("[REVIEW] Panel Review berhasil disiapkan.");
    } catch (err) {
      console.error("[REVIEW] Gagal membuka panel:", err);
      setReviewDoc(null);
      setReviewCandidates([]);
      setError(`Gagal membuka Review: ${getErrorMessage(err)}`);
    }
  }

  function updateCandidateField(candidateId, field) {
    setReviewCandidates(current => current.map(candidate =>
      candidate.id === candidateId
        ? { ...candidate, suggestedField: field }
        : candidate
    ));
  }

  // APPROVE: SIMPAN TEMPLATE TERPISAH
  async function handleApproveTemplate() {
    if (!isAdmin || !reviewDoc) return;
    if (!supabase) {
      setError("Supabase belum dikonfigurasi.");
      return;
    }
    if (!reviewCandidates.length) {
      setError("Tidak ada kandidat untuk disetujui.");
      return;
    }

    const missingField = reviewCandidates.find(
      candidate => !candidate.suggestedField?.trim()
    );
    if (missingField) {
      setError(`Pemetaan field "${missingField.label}" belum dipilih.`);
      return;
    }
    if (!window.confirm(
      "Setujui hasil pemetaan dan buat file template DOCX baru? Dokumen asli tidak akan diubah."
    )) return;

    setProcessingApproval(true);
    setError("");
    setMessage("");
    let uploadedPath = null;

    try {
      const { data: originalBlob, error: downloadError } = await supabase.storage
        .from(BUCKET).download(reviewDoc.file_path);
      if (downloadError) throw downloadError;
      if (!originalBlob) throw new Error("Dokumen asli tidak ditemukan.");

      const preparedBlob = await prepareDocxTemplate(originalBlob, reviewCandidates);
      const preparedName = `${safeFileName(reviewDoc.title)}_TEMPLATE_SIAP.docx`;
      uploadedPath = `${crypto.randomUUID()}_${preparedName}`;

      const { error: uploadError } = await supabase.storage
        .from(BUCKET).upload(uploadedPath, preparedBlob, {
          upsert: false,
          contentType: DOCX_MIME
        });
      if (uploadError) throw uploadError;

      const userId = profile?.id || profile?.user_id || null;
      const preparedFields = serializeDetectedFields(
        reviewDoc.detected_fields, reviewCandidates
      );

      const { error: insertError } = await supabase
        .from("document_library")
        .insert({
          title: `${reviewDoc.title} - Template Siap`,
          category: reviewDoc.category || "Umum",
          description: `Template hasil persetujuan Admin. Sumber dokumen ID: ${reviewDoc.id}`,
          document_type: "auto",
          detected_fields: preparedFields,
          scan_status: "success",
          scan_error: null,
          file_name: preparedName,
          file_path: uploadedPath,
          file_size: preparedBlob.size,
          mime_type: DOCX_MIME,
          created_by: userId
        });
      if (insertError) throw insertError;

      setReviewDoc(null);
      setReviewCandidates([]);
      setMessage("Template baru berhasil dibuat dan disimpan. Dokumen asli tetap tidak berubah.");
      await loadDocuments();
    } catch (err) {
      console.error("[APPROVAL] Gagal:", err);
      if (uploadedPath) {
        const { error: cleanupError } = await supabase.storage
          .from(BUCKET).remove([uploadedPath]);
        if (cleanupError) console.error("[APPROVAL] Cleanup gagal:", cleanupError);
      }
      setError(`Gagal menyiapkan template: ${getErrorMessage(err)}`);
    } finally {
      setProcessingApproval(false);
    }
  }

  // GENERATE DOKUMEN PELANGGAN
  async function handleGenerate() {
    if (!selectedCustomer) {
      setError("Silakan pilih pelanggan.");
      return;
    }
    if (!selectedTemplate) {
      setError("Silakan pilih template.");
      return;
    }
    if (!supabase) {
      setError("Supabase belum dikonfigurasi.");
      return;
    }

    setGenerating(true);
    setError("");
    setMessage("");
    try {
      const { data: templateBlob, error: downloadError } = await supabase.storage
        .from(BUCKET).download(selectedTemplate.file_path);
      if (downloadError) throw downloadError;
      if (!templateBlob) throw new Error("File template tidak ditemukan.");

      const generatedBlob = await generateCustomerDocument(templateBlob, selectedCustomer);
      const customerName = safeFileName(selectedCustomer.full_name);
      const outputName = `${safeFileName(selectedTemplate.title)}_${customerName}.docx`;
      saveAs(generatedBlob, outputName);
      setMessage(`Dokumen untuk ${selectedCustomer.full_name} berhasil dibuat.`);
    } catch (err) {
      console.error("[GENERATOR] Gagal:", err);
      setError(`Gagal membuat dokumen: ${getErrorMessage(err)}`);
    } finally {
      setGenerating(false);
    }
  }

  // RENDER
  return (
    <div className="document-library">
      <div className="panel">
        <div className="panelhead">
          <div>
            <h3>Pustaka Dokumen</h3>
            <p>Kelola dokumen PDF dan DOCX untuk kebutuhan administrasi penjualan.</p>
          </div>
          {isAdmin && (
            <label className="primary" style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              cursor: uploading ? "wait" : "pointer"
            }}>
              {uploading ? "Mengunggah..." : "Upload Dokumen"}
              <input
                type="file"
                accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                multiple
                hidden
                disabled={uploading}
                onChange={handleUpload}
              />
            </label>
          )}
        </div>

        {error && (
          <div className="notice" style={{
            background: "#fff0f0", color: "#a32626", marginBottom: 12
          }}>
            {error}
            <button onClick={() => setError("")}>×</button>
          </div>
        )}
        {message && (
          <div className="notice" style={{
            background: "#edf9f0", color: "#176b34", marginBottom: 12
          }}>
            {message}
            <button onClick={() => setMessage("")}>×</button>
          </div>
        )}
        {!isCloudConfigured && (
          <div className="warning">
            Supabase belum dikonfigurasi. Pustaka dokumen memerlukan koneksi cloud.
          </div>
        )}

        <div className="toolbar">
          <div className="search">
            <input
              value={query}
              onChange={event => setQuery(event.target.value)}
              placeholder="Cari nama dokumen..."
            />
          </div>
          <button className="secondary" onClick={loadDocuments} disabled={loading}>
            {loading ? "Memuat..." : "Refresh"}
          </button>
        </div>

        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>Nama Dokumen</th>
                <th>Jenis</th>
                <th>Status</th>
                <th>Ukuran</th>
                <th>Tanggal</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {filteredDocuments.map(doc => {
                const isDocx = doc.mime_type === DOCX_MIME;
                const isPrepared = doc.document_type === "auto" && doc.scan_status === "success";
                return (
                  <tr key={doc.id}>
                    <td>
                      <b>{doc.title}</b>
                      <small>{doc.file_name}</small>
                    </td>
                    <td>
                      {isDocx ? "DOCX" : "PDF"}
                      {isPrepared && <small>Template siap digunakan</small>}
                    </td>
                    <td><span className="tag">{doc.scan_status || "-"}</span></td>
                    <td>{((Number(doc.file_size) || 0) / 1024).toFixed(1)} KB</td>
                    <td>{formatDate(doc.created_at)}</td>
                    <td>
                      <div className="actions">
                        <button title="Download" onClick={() => handleDownload(doc)}>↓</button>
                        {doc.mime_type === PDF_MIME && (
                          <button title="Buka / Cetak PDF" onClick={() => handleDownload(doc, true)}>
                            <span>PDF</span>
                          </button>
                        )}
                        {isAdmin && isDocx && !isPrepared && (
                          <button
                            title="Scan DOCX"
                            disabled={scanningId !== null}
                            onClick={() => handleScanLibraryDoc(doc)}
                          >
                            {scanningId === doc.id ? "Memindai..." : "Scan"}
                          </button>
                        )}
                        {isAdmin && doc.scan_status === "needs_review" && (
                          <button title="Review hasil scan" onClick={() => handleOpenReview(doc)}>
                            Review
                          </button>
                        )}
                        {isAdmin && (
                          <button title="Hapus dokumen" onClick={() => handleDelete(doc)}>×</button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!filteredDocuments.length && (
            <div className="empty">
              {loading ? "Sedang memuat dokumen..." : "Belum ada dokumen yang tersedia."}
            </div>
          )}
        </div>
      </div>

      {/* REVIEW ADMIN */}
      {reviewDoc && isAdmin && (
        <div className="panel" style={{ marginTop: 20 }}>
          <div className="panelhead">
            <div>
              <h3>Review Hasil Pemindaian</h3>
              <p>{reviewDoc.title}</p>
              <small>{reviewCandidates.length} kandidat field ditemukan</small>
            </div>
            <button className="secondary" onClick={() => {
              setReviewDoc(null);
              setReviewCandidates([]);
            }}>
              Tutup
            </button>
          </div>

          <div className="warning">
            Periksa setiap pemetaan sebelum menyetujui template.
            Sistem akan membuat file DOCX baru dan tidak mengubah dokumen asli.
          </div>

          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th>Label Dokumen</th>
                  <th>Penanda</th>
                  <th>Field Tujuan</th>
                </tr>
              </thead>
              <tbody>
                {reviewCandidates.map(candidate => (
                  <tr key={candidate.id}>
                    <td>
                      <b>{candidate.label || "(Label tidak tersedia)"}</b>
                      <small>{candidate.originalText || ""}</small>
                    </td>
                    <td>{candidate.marker || "-"}</td>
                    <td>
                      <select
                        value={candidate.suggestedField || ""}
                        onChange={event => updateCandidateField(candidate.id, event.target.value)}
                        style={{ width: "100%", minWidth: 180, padding: 8 }}
                      >
                        <option value="">Pilih field tujuan</option>
                        {FIELD_OPTIONS.map(([value, label]) => (
                          <option key={value} value={value}>
                            {label} ({value})
                          </option>
                        ))}
                      </select>
                      <small>Field: {candidate.suggestedField || "Belum dipilih"}</small>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div style={{
            display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 16
          }}>
            <button className="secondary" onClick={() => {
              setReviewDoc(null);
              setReviewCandidates([]);
            }}>
              Batal
            </button>
            <button
              className="primary"
              disabled={processingApproval}
              onClick={handleApproveTemplate}
            >
              {processingApproval ? "Membuat Template..." : "Setujui dan Buat Template"}
            </button>
          </div>
        </div>
      )}

      {/* DOCUMENT GENERATOR */}
      <div className="panel" style={{ marginTop: 20 }}>
        <div className="panelhead">
          <div>
            <h3>Document Generator</h3>
            <p>Buat dokumen berdasarkan data pelanggan dan template yang telah disetujui Admin.</p>
          </div>
        </div>

        <div className="formgrid">
          <div className="field">
            <label>Pilih Pelanggan</label>
            <select
              value={selectedCustomerId}
              onChange={event => setSelectedCustomerId(event.target.value)}
              style={{ width: "100%", padding: 10 }}
            >
              <option value="">-- Pilih Pelanggan --</option>
              {customers.map(customer => (
                <option key={customer.id} value={customer.id}>
                  {customer.full_name}{customer.nik ? ` - ${customer.nik}` : ""}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label>Pilih Template DOCX</label>
            <select
              value={selectedTemplateId}
              onChange={event => setSelectedTemplateId(event.target.value)}
              style={{ width: "100%", padding: 10 }}
            >
              <option value="">-- Pilih Template --</option>
              {preparedTemplates.map(template => (
                <option key={template.id} value={template.id}>{template.title}</option>
              ))}
            </select>
          </div>
        </div>

        {selectedCustomer && (
          <div className="tip" style={{ marginTop: 12 }}>
            <b>Pelanggan:</b> {selectedCustomer.full_name}
            <br />
            <b>NIK:</b> {selectedCustomer.nik || "-"}
            <br />
            <b>Kendaraan:</b> {selectedCustomer.vehicle?.model || "-"}
          </div>
        )}

        {!preparedTemplates.length && (
          <div className="warning" style={{ marginTop: 12 }}>
            Belum tersedia template yang disetujui Admin.
          </div>
        )}

        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 16 }}>
          <button
            className="primary"
            disabled={generating || !selectedCustomer || !selectedTemplate}
            onClick={handleGenerate}
          >
            {generating ? "Membuat Dokumen..." : "Generate dan Download DOCX"}
          </button>
        </div>
      </div>
    </div>
  );
}
