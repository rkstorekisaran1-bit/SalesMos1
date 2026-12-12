import { apiRequest, isApiCloudConfigured } from "./apiClient.js";
import { generateDocxFromTemplate } from "./templateGenerator.js";
import { findTemplateFileByName } from "./templateCatalog.js";

const LOCAL_DOCS_KEY = "csa_mos_generated_docs_v1";
const TEMPLATE_JSON_ENDPOINT = "/mos-proxy/administrator/JSON/data-template.php";
const INIT_GENERATOR_ENDPOINT = "/mos-proxy/administrator/init-doc-generator.php";

const TAG_LABELS = {
  city: { label: "Kota Penerbitan Surat", defaultValue: "Medan" },
  today: { label: "Tanggal Surat", type: "date" },
  dealer_name: { label: "Nama Dealer", defaultValue: "PT. Medan Oriental Stars" },
  name: { label: "Nama Pemohon" },
  address: { label: "Alamat Pemohon" },
  id_number: { label: "No. KTP / NIK" },
  company: { label: "Nama Perusahaan (Pemohon)" },
  position: { label: "Jabatan (Pemohon)" },
  brand: { label: "Merk", defaultValue: "CHERY" },
  type: { label: "Tipe Kendaraan" },
  color: { label: "Warna" },
  manufacture_year: { label: "Tahun Kendaraan" },
  engine_number: { label: "No. Mesin" },
  chassis_number: { label: "No. Rangka" },
  car_license_name: { label: "Nama Faktur/STNK/BPKB" },
  car_license_address: { label: "Alamat Faktur/STNK/BPKB" },
  car_license_district: { label: "Kabupaten/Kota Faktur/STNK/BPKB" },
  documents_receiver_name: { label: "Nama Penerima Dokumen" },
  documents_receiver_address: { label: "Alamat Penerima Dokumen" },
  receiver_company: { label: "Nama Perusahaan (Penerima)" },
  receiver_position: { label: "Jabatan (Penerima)" },
  sales_person: { label: "Nama Sales / Saksi" },
  sales_manager: { label: "Nama Sales Supervisor" },
  spk_no: { label: "No. SPK / DO" },
  phone: { label: "No. Telepon / HP" },
  email: { label: "Email" },
  birth_place: { label: "Tempat Lahir" },
  birth_date: { label: "Tanggal Lahir" },
  occupation: { label: "Pekerjaan" },
  kelurahan: { label: "Kelurahan" },
  kecamatan: { label: "Kecamatan" },
  provinsi: { label: "Provinsi" },
  receipt_no: { label: "No. Kwitansi" },
  leasing: { label: "Nama Leasing" },
  amount: { label: "Nominal (Rp)" },
  reason: { label: "Alasan" },
  do_date: { label: "Tanggal DO", type: "date" },
  do_no: { label: "No. DO" },
  serial_no: { label: "No. Seri" },
  plate_other: { label: "Plat Lainnya (Selain BK Hitam)" },
  plate_choice: { label: "No. Pilihan (Acc Nomor)" },
  due_date: { label: "Tanggal Jatuh Tempo Angsuran", type: "date" },
  transfer_date: { label: "Tanggal Transfer", type: "date" },
  receipt_date: { label: "Tanggal Kwitansi", type: "date" },
  bank_name: { label: "Nama Bank" },
  account_name: { label: "Nama Pemilik Rekening" },
  account_no: { label: "No. Rekening" },
  receiver_id_number: { label: "No. KTP Penerima Kuasa" },
  plate_no: { label: "No. Polisi" },
  expected_amount: { label: "Nominal Seharusnya (Rp)" },
  refund_amount: { label: "Nominal Lebih Bayar / Refund (Rp)" },
  dealer_bank_name: { label: "Nama Bank Tujuan (MOS)" },
  dealer_account_no: { label: "No. Rekening Tujuan (MOS)" },
  amount_words: { label: "Nominal Terbilang" },
  new_value: { label: "Perubahan Menjadi" },
  otr_price: { label: "Harga OTR (Rp)" },
  discount: { label: "Diskon (Rp)" },
  net_price: { label: "Harga Jual / Net (Rp)" },
  dp_amount: { label: "DP Pelunasan (Rp)" },
  remaining_amount: { label: "Sisa Pelunasan Leasing (Rp)" },
  street_address: { label: "Alamat Jalan (STNK)" },
  tax_invoice_name: { label: "Nama Faktur Pajak" },
  age: { label: "Umur" },
  gender: { label: "Jenis Kelamin" },
  nationality: { label: "Kewarganegaraan", defaultValue: "WNI" },
  third_party_name: { label: "Nama Pihak Ke-3" },
  third_party_address: { label: "Alamat Pihak Ke-3" },
  third_party_id_number: { label: "No. KTP Pihak Ke-3" },
  sender_name: { label: "Nama Pengirim Uang" },
  sender_address: { label: "Alamat Pengirim Uang" },
  sender_id_number: { label: "No. KTP Pengirim Uang" },
  ktp_attachment: { label: "Lampiran Foto KTP", type: "image" },
};

export function buildParamsFromTags(tags = []) {
  const uniqueTags = tags.length > 0 ? tags : ["city", "today", "name", "id_number", "address", "sales_person"];
  return uniqueTags.map((id) => {
    const meta = TAG_LABELS[id] || {};
    return {
      id,
      label: meta.label || id.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
      value: meta.defaultValue || "",
      ...(meta.type ? { type: meta.type } : {}),
    };
  });
}

export async function fetchLocalTemplates() {
  const res = await fetch("/api/local-templates");
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || "Gagal memuat template lokal.");
  return data.items || [];
}

export async function uploadLocalTemplate(file) {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  const base64 = btoa(binary);

  const res = await fetch("/api/local-templates/upload", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fileName: file.name, base64 }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || "Gagal mengunggah template DOCX.");
  return data;
}

export async function deleteLocalTemplate(fileName) {
  const res = await fetch("/api/local-templates/delete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fileName }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || "Gagal menghapus template.");
  return true;
}

function useCloud() {
  return isApiCloudConfigured();
}

function stripHtml(value) {
  if (value == null) return "";
  const str = String(value);
  if (!str.includes("<")) return str.trim();
  const doc = new DOMParser().parseFromString(str, "text/html");
  return (doc.body.textContent || "").replace(/\s+/g, " ").trim();
}

function extractTemplateIdFromRow(row) {
  for (const cell of row) {
    const str = String(cell || "");
    const match =
      str.match(/initDocGenerator\(\s*(\d+)/i) ||
      str.match(/data-id=["'](\d+)["']/i) ||
      str.match(/\bid\s*[:=]\s*["']?(\d+)/i) ||
      str.match(/\((\d+)\)/);
    if (match?.[1]) return Number(match[1]);
  }
  const firstNum = Number(stripHtml(row[0]));
  return Number.isFinite(firstNum) && firstNum > 0 ? firstNum : null;
}

export async function fetchMosTemplates({ start = 0, length = 10, search = "", draw = 1 } = {}) {
  const params = new URLSearchParams();
  params.set("draw", String(draw));
  for (let i = 0; i < 3; i += 1) {
    params.set(`columns[${i}][data]`, String(i));
    params.set(`columns[${i}][name]`, "");
    params.set(`columns[${i}][searchable]`, i === 1 ? "true" : "false");
    params.set(`columns[${i}][orderable]`, i === 1 ? "true" : "false");
    params.set(`columns[${i}][search][value]`, "");
    params.set(`columns[${i}][search][regex]`, "false");
  }
  params.set("order[0][column]", "1");
  params.set("order[0][dir]", "asc");
  params.set("start", String(start));
  params.set("length", String(length));
  params.set("search[value]", search.trim());
  params.set("search[regex]", "false");
  params.set("id", "0");
  params.set("_", String(Date.now()));

  const response = await fetch(`${TEMPLATE_JSON_ENDPOINT}?${params.toString()}`, {
    method: "GET",
    headers: {
      Accept: "application/json, text/javascript, */*; q=0.01",
      "X-Requested-With": "XMLHttpRequest",
    },
    credentials: "include",
  });

  const text = await response.text();
  if (!response.ok) {
    throw new Error(`Gagal memuat template MOS (HTTP ${response.status}).`);
  }

  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    if (/name=["']txt_username["']/i.test(text)) {
      throw new Error("SESSION_EXPIRED");
    }
    throw new Error("Respons daftar template MOS bukan JSON valid. Pastikan sudah login MOS.");
  }

  const rawRows = Array.isArray(payload?.data) ? payload.data : [];
  const items = rawRows.map((row, idx) => {
    const cells = Array.isArray(row) ? row : Object.values(row || {});
    const id = extractTemplateIdFromRow(cells) || start + idx + 1;
    const name = stripHtml(cells[1] ?? cells[0] ?? `Template #${id}`);
    return {
      no: stripHtml(cells[0]) || String(start + idx + 1),
      id,
      name,
    };
  });

  return {
    items,
    recordsTotal: Number(payload?.recordsTotal ?? items.length),
    recordsFiltered: Number(payload?.recordsFiltered ?? items.length),
  };
}

export async function initMosDocGenerator(templateId) {
  const body = new URLSearchParams({ id: String(templateId) });
  const response = await fetch(INIT_GENERATOR_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "X-Requested-With": "XMLHttpRequest",
    },
    credentials: "include",
    body: body.toString(),
  });

  const text = await response.text();
  if (!response.ok) {
    throw new Error(`Gagal membuka generator template (HTTP ${response.status}).`);
  }

  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    if (/name=["']txt_username["']/i.test(text)) {
      throw new Error("SESSION_EXPIRED");
    }
    throw new Error("Respons init-doc-generator tidak valid.");
  }

  if (!payload?.success) {
    throw new Error("Template gagal diinisialisasi oleh server MOS.");
  }

  let parsedParams = [];
  try {
    const inner = typeof payload.params === "string" ? JSON.parse(payload.params) : payload.params;
    parsedParams = Array.isArray(inner?.params) ? inner.params : [];
  } catch {
    parsedParams = [];
  }

  return {
    id: Number(payload.id ?? templateId),
    template: payload.template || `Template #${templateId}`,
    params: parsedParams,
  };
}

export function extractSpkSummary(headers = [], cells = []) {
  const findCol = (patterns) => {
    const idx = headers.findIndex((h) => {
      const lower = String(h || "").toLowerCase();
      return patterns.some((p) => lower.includes(p));
    });
    return idx >= 0 ? String(cells[idx] || "").trim() : "";
  };

  const rawSales = findCol(["tenaga penjual", "kode sales", "sales", "wiraniaga", "consultant"]);
  const fallbackCode =
    !rawSales && cells[7] && /^[A-Z0-9]{2,6}$/i.test(String(cells[7]).trim())
      ? String(cells[7]).trim().toUpperCase()
      : "";
  const rawDate = findCol(["tgl. spk", "tgl spk", "tgl. so", "tgl so", "tgl"]);
  const fallbackDate =
    !rawDate && cells[1] && /^\d{2}-\d{2}-\d{4}$/.test(String(cells[1]).trim())
      ? String(cells[1]).trim()
      : !rawDate && cells[3] && /^\d{2}-\d{2}-\d{4}$/.test(String(cells[3]).trim())
      ? String(cells[3]).trim()
      : "";

  return {
    spkNo: findCol(["no. so", "no so", "no. spk", "no spk", "spk"]),
    spkDate: rawDate || fallbackDate,
    customerName: findCol(["nama pemesan", "pemesan", "nama pelanggan", "nama customer", "customer", "nama"]),
    vehicleType: findCol(["tipe", "model", "kendaraan"]),
    color: findCol(["warna", "color"]),
    year: findCol(["tahun", "year"]),
    vin: findCol(["rangka", "vin", "chassis"]),
    engineNo: findCol(["mesin", "engine"]),
    address: findCol(["alamat", "address"]),
    nik: findCol(["ktp", "nik"]),
    salesName: rawSales || fallbackCode,
    paymentMethod: findCol(["c/k", "cara bayar", "pembayaran", "payment"]),
  };
}

export function mapSpkToParams(headers = [], cells = [], params = [], fallbackSalesName = "") {
  const summary = extractSpkSummary(headers, cells);
  const todayIso = new Date().toISOString().slice(0, 10);
  const addr = String(summary.address || "");
  const kelMatch = addr.match(/Kel\/Desa\s*:\s*([^,\n]+)/i);
  const kecMatch = addr.match(/Kecamatan\s*:\s*([^,\n]+)/i);
  const parsedKelurahan = kelMatch ? kelMatch[1].trim() : "";
  const parsedKecamatan = kecMatch ? kecMatch[1].trim() : "";

  const values = {};
  for (const field of params) {
    let val = field.value ?? "";
    const id = String(field.id || "").toLowerCase();

    if (id === "today" && !val) val = todayIso;
    else if (id === "name" && summary.customerName) val = summary.customerName;
    else if ((id === "car_license_name" || id === "tax_invoice_name") && summary.customerName && !val) val = summary.customerName;
    else if (id === "address" && summary.address) val = summary.address;
    else if ((id === "car_license_address" || id === "street_address") && summary.address && !val) val = summary.address;
    else if (id === "kelurahan" && parsedKelurahan && !val) val = parsedKelurahan;
    else if (id === "kecamatan" && parsedKecamatan && !val) val = parsedKecamatan;
    else if (id === "phone" && summary.phone && !val) val = summary.phone;
    else if (id === "email" && summary.email && !val) val = summary.email;
    else if ((id === "spk_no" || id === "do_no") && summary.spkNo && !val) val = summary.spkNo;
    else if (id === "id_number" && summary.nik) val = summary.nik;
    else if (id === "type" && summary.vehicleType) val = summary.vehicleType;
    else if (id === "color" && summary.color) val = summary.color;
    else if (id === "manufacture_year" && summary.year) val = summary.year;
    else if (id === "chassis_number" && summary.vin) val = summary.vin;
    else if (id === "engine_number" && summary.engineNo) val = summary.engineNo;
    else if (id === "leasing" && summary.leasing && !val) val = summary.leasing;
    else if (id === "documents_receiver_name" && summary.leasing && !val) val = summary.leasing;
    else if (id === "sales_person" && (summary.salesName || fallbackSalesName)) {
      val = summary.salesName || fallbackSalesName;
    }

    values[field.id] = val;
  }
  return values;
}

export async function getGeneratedMosDocs() {
  if (useCloud()) {
    const res = await apiRequest("/api/mos-documents?limit=50&offset=0");
    return res?.items || [];
  }

  try {
    return JSON.parse(localStorage.getItem(LOCAL_DOCS_KEY) || "[]");
  } catch {
    return [];
  }
}

export async function saveGeneratedMosDoc(record) {
  const normalizedSpk = String(record.spk_no || "").trim().toLowerCase();
  const normalizedApplicant = String(record.applicant_name || "").trim().toLowerCase();

  if (useCloud()) {
    const res = await apiRequest("/api/mos-documents", {
      method: "POST",
      body: record,
    });
    return res?.item || null;
  }

  const all = await getGeneratedMosDocs();
  const matchIdx = all.findIndex((item) => {
    if (record.id && String(item.id) === String(record.id)) return true;
    if (Number(item.mos_template_id) !== Number(record.mos_template_id)) return false;
    if (normalizedSpk) {
      return String(item.spk_no || "").trim().toLowerCase() === normalizedSpk;
    }
    return String(item.applicant_name || "").trim().toLowerCase() === normalizedApplicant;
  });

  if (matchIdx >= 0) {
    const updated = {
      ...all[matchIdx],
      ...record,
      id: all[matchIdx].id,
      created_by: all[matchIdx].created_by || userId || null,
      updated_at: new Date().toISOString(),
    };
    const nextList = [updated, ...all.filter((_, idx) => idx !== matchIdx)];
    localStorage.setItem(LOCAL_DOCS_KEY, JSON.stringify(nextList));
    return updated;
  }

  const item = {
    ...record,
    id: `doc-${crypto.randomUUID()}`,
    created_by: userId || null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  localStorage.setItem(LOCAL_DOCS_KEY, JSON.stringify([item, ...all]));
  return item;
}

export async function deleteGeneratedMosDoc(id) {
  if (useCloud()) {
    await apiRequest(`/api/mos-documents/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    return true;
  }

  const all = await getGeneratedMosDocs();
  localStorage.setItem(
    LOCAL_DOCS_KEY,
    JSON.stringify(all.filter((item) => String(item.id) !== String(id)))
  );
  return true;
}

function escapeHtml(text = "") {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildTemplateRenderData(doc) {
  const values = { ...(doc?.form_values || {}) };
  for (const [key, val] of Object.entries(values)) {
    if (typeof val === "string" && /^\d{4}-\d{2}-\d{2}$/.test(val.trim())) {
      values[key] = formatIndoDate(val.trim());
    }
  }

  return {
    city: "Medan",
    dealer_name: "PT. Medan Oriental Stars",
    brand: "CHERY",
    name: doc?.applicant_name || values.name || "",
    spk_no: doc?.spk_no || "",
    sales_person: doc?.sales_name || values.sales_person || "",
    sales_manager: localStorage.getItem("csa_manager") || "",
    ...values,
  };
}

function sanitizeDownloadName(value) {
  return String(value || "Dokumen")
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, "_")
    .replace(/\s+/g, "_")
    .slice(0, 120);
}

async function renderFilledDocxInPrintWindow(matchedFile, doc) {
  const response = await fetch(`/templates/${encodeURIComponent(matchedFile)}`);
  if (!response.ok) {
    throw new Error(`Gagal memuat file template "${matchedFile}" (${response.status}).`);
  }

  const arrayBuffer = await response.arrayBuffer();
  const data = buildTemplateRenderData(doc);
  const baseName = `${sanitizeDownloadName(doc?.template_name)}_${sanitizeDownloadName(
    doc?.applicant_name || "Customer"
  )}`;
  const docxBlob = await generateDocxFromTemplate({
    templateFile: arrayBuffer,
    data,
    fileName: baseName,
    download: false,
  });

  const host = document.createElement("div");
  host.style.position = "fixed";
  host.style.left = "-99999px";
  host.style.top = "0";
  host.style.width = "794px";
  host.style.background = "#ffffff";
  host.style.zIndex = "-1";
  document.body.appendChild(host);

  try {
    const [{ renderAsync }, html2pdfMod] = await Promise.all([
      import("docx-preview"),
      import("html2pdf.js"),
    ]);
    const html2pdf = html2pdfMod.default || html2pdfMod;

    await renderAsync(docxBlob, host, null, {
      inWrapper: false,
      hideWrapperOnPrint: true,
      breakPages: true,
      ignoreWidth: false,
      ignoreHeight: false,
      ignoreLastRenderedPageBreak: false,
      experimental: true,
      useBase64URL: true,
    });

    const pages = host.querySelectorAll("section.docx");
    pages.forEach((sec) => {
      sec.style.boxShadow = "none";
      sec.style.margin = "0 auto";
    });

    const targetEl = pages.length === 1 ? pages[0] : host;

    await html2pdf()
      .set({
        margin: 0,
        filename: `${baseName}.pdf`,
        image: { type: "jpeg", quality: 0.98 },
        html2canvas: {
          scale: 2,
          useCORS: true,
          backgroundColor: "#ffffff",
        },
        jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
        pagebreak: { mode: ["css", "legacy"] },
      })
      .from(targetEl)
      .save();
  } finally {
    host.remove();
  }
}

export async function downloadOverlayPdfForDoc(
  doc,
  { onlyFields = [], offsetXmm = 0, offsetYmm = 0 } = {}
) {
  const matchedFile =
    doc?.local_file_name ||
    doc?.form_values?._local_file_name ||
    findTemplateFileByName(doc?.template_name);
  if (!matchedFile) {
    throw new Error(`Template DOCX untuk "${doc?.template_name}" tidak ditemukan.`);
  }
  if (!Array.isArray(onlyFields) || onlyFields.length === 0) {
    throw new Error("Pilih minimal 1 kolom yang ingin dicetak susulan.");
  }

  const response = await fetch(`/templates/${encodeURIComponent(matchedFile)}`);
  if (!response.ok) {
    throw new Error(`Gagal memuat file template "${matchedFile}" (${response.status}).`);
  }

  const arrayBuffer = await response.arrayBuffer();
  const data = buildTemplateRenderData(doc);
  const keepSet = new Set(onlyFields);
  const START_MARK = "\uE000";
  const END_MARK = "\uE001";

  for (const fieldId of keepSet) {
    if (fieldId === "ktp_attachment") continue;
    const raw = data[fieldId];
    if (raw !== undefined && raw !== null && String(raw) !== "") {
      data[fieldId] = `${START_MARK}${String(raw)}${END_MARK}`;
    }
  }

  const baseName = `${sanitizeDownloadName(doc?.template_name)}_${sanitizeDownloadName(
    doc?.applicant_name || "Customer"
  )}_SUSULAN`;

  const docxBlob = await generateDocxFromTemplate({
    templateFile: arrayBuffer,
    data,
    fileName: baseName,
    download: false,
  });

  const host = document.createElement("div");
  host.style.position = "fixed";
  host.style.left = "-99999px";
  host.style.top = "0";
  host.style.width = "794px";
  host.style.background = "#ffffff";
  host.style.zIndex = "-1";
  document.body.appendChild(host);

  try {
    const [{ renderAsync }, html2pdfMod] = await Promise.all([
      import("docx-preview"),
      import("html2pdf.js"),
    ]);
    const html2pdf = html2pdfMod.default || html2pdfMod;

    await renderAsync(docxBlob, host, null, {
      inWrapper: false,
      hideWrapperOnPrint: true,
      breakPages: true,
      ignoreWidth: false,
      ignoreHeight: false,
      ignoreLastRenderedPageBreak: false,
      experimental: true,
      useBase64URL: true,
    });

    // Ganti teks bertanda \uE000...\uE001 dengan span hitam agar koordinatnya bisa diukur persis
    const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
    const textNodes = [];
    let currentNode;
    while ((currentNode = walker.nextNode())) {
      if (currentNode.nodeValue && currentNode.nodeValue.includes(START_MARK)) {
        textNodes.push(currentNode);
      }
    }

    for (const node of textNodes) {
      const text = node.nodeValue || "";
      const frag = document.createDocumentFragment();
      let cursor = 0;
      while (cursor < text.length) {
        const sIdx = text.indexOf(START_MARK, cursor);
        if (sIdx === -1) {
          frag.appendChild(document.createTextNode(text.slice(cursor)));
          break;
        }
        if (sIdx > cursor) {
          frag.appendChild(document.createTextNode(text.slice(cursor, sIdx)));
        }
        const eIdx = text.indexOf(END_MARK, sIdx + 1);
        if (eIdx === -1) {
          const span = document.createElement("span");
          span.className = "mos-keep-text";
          span.textContent = text.slice(sIdx + 1);
          frag.appendChild(span);
          break;
        }
        const span = document.createElement("span");
        span.className = "mos-keep-text";
        span.textContent = text.slice(sIdx + 1, eIdx);
        frag.appendChild(span);
        cursor = eIdx + 1;
      }
      node.parentNode?.replaceChild(frag, node);
    }

    const mmToPx = 96 / 25.4;
    const shiftX = (Number(offsetXmm) || 0) * mmToPx;
    const shiftY = (Number(offsetYmm) || 0) * mmToPx;

    const pages = host.querySelectorAll("section.docx");
    pages.forEach((sec) => {
      const secRect = sec.getBoundingClientRect();
      const keptNodes = [];

      sec.querySelectorAll(".mos-keep-text").forEach((el) => {
        const r = el.getBoundingClientRect();
        const cs = window.getComputedStyle(el);
        keptNodes.push({
          type: "text",
          text: el.textContent || "",
          left: r.left - secRect.left + shiftX,
          top: r.top - secRect.top + shiftY,
          width: Math.max(r.width + 6, 40),
          fontFamily: cs.fontFamily || "Calibri, Arial, sans-serif",
          fontSize: cs.fontSize || "11pt",
          fontWeight: cs.fontWeight || "400",
          lineHeight: cs.lineHeight || "1.2",
        });
      });

      if (keepSet.has("ktp_attachment")) {
        sec.querySelectorAll("img").forEach((img) => {
          const r = img.getBoundingClientRect();
          keptNodes.push({
            type: "img",
            src: img.src,
            left: r.left - secRect.left + shiftX,
            top: r.top - secRect.top + shiftY,
            width: r.width,
            height: r.height,
          });
        });
      }

      // Kosongkan seluruh isi section lalu gambar ulang HANYA elemen yang dicentang
      // di koordinat pixel persisnya sehingga 100% elemen lain tidak mungkin tercetak
      sec.innerHTML = "";
      sec.style.position = "relative";
      sec.style.background = "#ffffff";
      sec.style.boxShadow = "none";
      sec.style.margin = "0 auto";
      sec.style.padding = "0";
      sec.style.width = `${secRect.width}px`;
      sec.style.height = `${secRect.height}px`;
      sec.style.minHeight = "0";
      sec.style.overflow = "hidden";

      for (const item of keptNodes) {
        if (item.type === "text") {
          const box = document.createElement("div");
          box.textContent = item.text;
          box.style.position = "absolute";
          box.style.left = `${item.left}px`;
          box.style.top = `${item.top}px`;
          box.style.width = `${item.width}px`;
          box.style.fontFamily = item.fontFamily;
          box.style.fontSize = item.fontSize;
          box.style.fontWeight = item.fontWeight;
          box.style.lineHeight = item.lineHeight;
          box.style.color = "#000000";
          box.style.whiteSpace = "pre-wrap";
          box.style.wordBreak = "break-word";
          sec.appendChild(box);
        } else if (item.type === "img") {
          const im = document.createElement("img");
          im.src = item.src;
          im.style.position = "absolute";
          im.style.left = `${item.left}px`;
          im.style.top = `${item.top}px`;
          im.style.width = `${item.width}px`;
          im.style.height = `${item.height}px`;
          im.style.objectFit = "contain";
          sec.appendChild(im);
        }
      }
    });

    const targetEl = pages.length === 1 ? pages[0] : host;

    await html2pdf()
      .set({
        margin: 0,
        filename: `${baseName}.pdf`,
        image: { type: "jpeg", quality: 0.98 },
        html2canvas: {
          scale: 2,
          useCORS: true,
          backgroundColor: "#ffffff",
        },
        jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
        pagebreak: { mode: ["css", "legacy"] },
      })
      .from(targetEl)
      .save();
  } finally {
    host.remove();
  }
}

export async function downloadOverlayDocxForDoc(
  doc,
  { onlyFields = [] } = {}
) {
  const matchedFile =
    doc?.local_file_name ||
    doc?.form_values?._local_file_name ||
    findTemplateFileByName(doc?.template_name);
  if (!matchedFile) {
    throw new Error(`Template DOCX untuk "${doc?.template_name}" tidak ditemukan.`);
  }
  if (!Array.isArray(onlyFields) || onlyFields.length === 0) {
    throw new Error("Pilih minimal 1 kolom yang ingin dicetak susulan.");
  }

  const response = await fetch(`/templates/${encodeURIComponent(matchedFile)}`);
  if (!response.ok) {
    throw new Error(`Gagal memuat file template "${matchedFile}" (${response.status}).`);
  }

  const arrayBuffer = await response.arrayBuffer();
  const data = buildTemplateRenderData(doc);
  const keepSet = new Set(onlyFields);
  const START_MARK = "\uE000";
  const END_MARK = "\uE001";

  for (const fieldId of keepSet) {
    if (fieldId === "ktp_attachment") continue;
    const raw = data[fieldId];
    if (raw !== undefined && raw !== null && String(raw) !== "") {
      data[fieldId] = `${START_MARK}${String(raw)}${END_MARK}`;
    }
  }

  const baseName = `${sanitizeDownloadName(doc?.template_name)}_${sanitizeDownloadName(
    doc?.applicant_name || "Customer"
  )}_SUSULAN`;

  const filledBlob = await generateDocxFromTemplate({
    templateFile: arrayBuffer,
    data,
    fileName: baseName,
    download: false,
  });

  const [{ default: PizZip }, { saveAs }] = await Promise.all([
    import("pizzip"),
    import("file-saver"),
  ]);

  const zip = new PizZip(await filledBlob.arrayBuffer());
  const xmlText = zip.file("word/document.xml")?.asText();
  if (xmlText) {
    const parser = new window.DOMParser();
    const xmlDoc = parser.parseFromString(xmlText, "text/xml");
    const W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

    // Hilangkan garis tabel pada dokumen susulan
    const tblBorders = xmlDoc.getElementsByTagName("w:tblBorders");
    for (let i = 0; i < tblBorders.length; i += 1) {
      const sides = tblBorders[i].childNodes;
      for (let j = 0; j < sides.length; j += 1) {
        if (sides[j]?.nodeType === 1) {
          sides[j].setAttribute("w:val", "none");
          sides[j].setAttribute("w:color", "FFFFFF");
        }
      }
    }

    const runs = Array.from(xmlDoc.getElementsByTagName("w:r"));
    for (const run of runs) {
      const ts = Array.from(run.getElementsByTagName("w:t"));
      const joined = ts.map((t) => t.textContent || "").join("");
      const hasKeep = joined.includes(START_MARK);

      if (hasKeep) {
        for (const t of ts) {
          t.textContent = (t.textContent || "")
            .replaceAll(START_MARK, "")
            .replaceAll(END_MARK, "");
        }
      }

      let rPr = run.getElementsByTagName("w:rPr")[0];
      if (!rPr) {
        rPr = xmlDoc.createElementNS(W_NS, "w:rPr");
        run.insertBefore(rPr, run.firstChild);
      }
      let colorEl = rPr.getElementsByTagName("w:color")[0];
      if (!colorEl) {
        colorEl = xmlDoc.createElementNS(W_NS, "w:color");
        rPr.appendChild(colorEl);
      }
      colorEl.setAttribute("w:val", hasKeep ? "000000" : "FFFFFF");
    }

    if (!keepSet.has("ktp_attachment")) {
      const drawings = Array.from(xmlDoc.getElementsByTagName("w:drawing"));
      for (const d of drawings) {
        d.parentNode?.removeChild(d);
      }
    }

    zip.file(
      "word/document.xml",
      new window.XMLSerializer().serializeToString(xmlDoc)
    );
  }

  const outBlob = zip.generate({
    type: "blob",
    mimeType:
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    compression: "DEFLATE",
  });
  saveAs(outBlob, `${baseName}.docx`);
}

export async function openMosPdfPrintWindow(doc) {
  const matchedFile =
    doc?.local_file_name ||
    doc?.form_values?._local_file_name ||
    findTemplateFileByName(doc?.template_name);
  const isLocalHost =
    typeof window !== "undefined" &&
    /^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname);
  const pdfFileName = `${sanitizeDownloadName(doc?.template_name)}_${sanitizeDownloadName(
    doc?.applicant_name || "Customer"
  )}.pdf`;

  if (matchedFile && isLocalHost) {
    try {
      const res = await fetch("/api/docx-to-pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          templateFileName: matchedFile,
          data: buildTemplateRenderData(doc),
        }),
      });

      if (res.ok) {
        const pdfBlob = await res.blob();
        const pdfUrl = URL.createObjectURL(pdfBlob);
        const a = document.createElement("a");
        a.href = pdfUrl;
        a.download = pdfFileName;
        a.click();
        setTimeout(() => URL.revokeObjectURL(pdfUrl), 2000);
        return;
      }
    } catch {
      // Lanjut ke render docx-preview + html2pdf di browser
    }
  }

  if (matchedFile) {
    await renderFilledDocxInPrintWindow(matchedFile, doc);
    return;
  }

  const fields = Array.isArray(doc.form_fields) ? doc.form_fields : [];
  const values = doc.form_values || {};
  const rowsHtml =
    fields.length > 0
      ? fields
          .map(
            (f) => `
        <tr>
          <td style="width:38%;font-weight:600;color:#334155;">${escapeHtml(f.label || f.id)}</td>
          <td>${escapeHtml(values[f.id] || "-")}</td>
        </tr>`
          )
          .join("")
      : Object.entries(values)
          .map(
            ([k, v]) => `
        <tr>
          <td style="width:38%;font-weight:600;color:#334155;">${escapeHtml(k)}</td>
          <td>${escapeHtml(v || "-")}</td>
        </tr>`
          )
          .join("");

  const html = `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(doc.template_name)} - ${escapeHtml(doc.applicant_name)}</title>
  <style>
    @page { size: A4; margin: 18mm; }
    body { font-family: Arial, sans-serif; color: #111827; font-size: 12px; line-height: 1.5; }
    .header { border-bottom: 2px solid #111827; padding-bottom: 10px; margin-bottom: 18px; }
    .header h1 { margin: 0; font-size: 16px; letter-spacing: 0.5px; }
    .header p { margin: 2px 0 0; font-size: 11px; color: #4b5563; }
    .title { text-align: center; margin: 16px 0; }
    .title h2 { margin: 0; font-size: 14px; text-transform: uppercase; text-decoration: underline; }
    .meta { font-size: 11px; color: #4b5563; margin-bottom: 14px; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    td { border: 1px solid #d1d5db; padding: 7px 10px; vertical-align: top; }
    .signatures { display: flex; justify-content: space-between; margin-top: 42px; text-align: center; }
    .sig-box { width: 42%; }
    .sig-space { height: 68px; }
  </style>
</head>
<body>
  <div class="header">
    <h1>PT. MEDAN ORIENTAL STARS | AMPLAS</h1>
    <p>Chery Sales Administration — Dokumen Penjualan Kendaraan</p>
  </div>
  <div class="title">
    <h2>${escapeHtml(doc.template_name)}</h2>
  </div>
  <div class="meta">
    <strong>Pemohon:</strong> ${escapeHtml(doc.applicant_name)}
    ${doc.spk_no ? ` &nbsp;|&nbsp; <strong>No. SPK:</strong> ${escapeHtml(doc.spk_no)}` : ""}
    ${doc.sales_name ? ` &nbsp;|&nbsp; <strong>Sales:</strong> ${escapeHtml(doc.sales_name)}` : ""}
  </div>
  <table>${rowsHtml}</table>
  <div class="signatures">
    <div class="sig-box">
      <div>Pemohon,</div>
      <div class="sig-space"></div>
      <div><strong>(${escapeHtml(doc.applicant_name || "....................")})</strong></div>
    </div>
    <div class="sig-box">
      <div>Saksi / Sales Consultant,</div>
      <div class="sig-space"></div>
      <div><strong>(${escapeHtml(values.sales_person || doc.sales_name || "....................")})</strong></div>
    </div>
  </div>
  <script>window.onload = function() { window.print(); };</script>
</body>
</html>`;

  const win = window.open("", "_blank", "width=900,height=700");
  if (!win) {
    throw new Error("Popup diblokir browser. Izinkan popup untuk mencetak/menyimpan PDF.");
  }
  win.document.open();
  win.document.write(html);
  win.document.close();
}

function formatIndoDate(value) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return value || "";
  const [y, m, d] = value.split("-");
  const months = [
    "Januari", "Februari", "Maret", "April", "Mei", "Juni",
    "Juli", "Agustus", "September", "Oktober", "November", "Desember",
  ];
  const monthName = months[Number(m) - 1] || m;
  return `${Number(d)} ${monthName} ${y}`;
}

export async function downloadMosDocxFromOriginalTemplate(doc) {
  const matchedFile =
    doc?.local_file_name ||
    doc?.form_values?._local_file_name ||
    findTemplateFileByName(doc?.template_name);
  if (!matchedFile) {
    throw new Error(`Template DOCX ori untuk "${doc?.template_name}" belum tersedia.`);
  }

  const response = await fetch(`/templates/${encodeURIComponent(matchedFile)}`);
  if (!response.ok) {
    throw new Error(`Gagal memuat file template "${matchedFile}" (${response.status}).`);
  }

  const arrayBuffer = await response.arrayBuffer();
  const data = buildTemplateRenderData(doc);

  const outName = `${doc?.template_name || "Dokumen"}_${doc?.applicant_name || "Customer"}`;
  await generateDocxFromTemplate({
    templateFile: arrayBuffer,
    data,
    fileName: outName,
    download: true,
  });

  return matchedFile;
}
