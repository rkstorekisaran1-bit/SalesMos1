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
  sales_manager: { label: "Nama Sales Manager" },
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
  amount_words: { label: "Nominal Terbilang" },
  new_value: { label: "Perubahan Menjadi" },
  otr_price: { label: "Harga OTR (Rp)" },
  discount: { label: "Diskon (Rp)" },
  net_price: { label: "Harga Jual / Net (Rp)" },
  dp_amount: { label: "DP Pelunasan (Rp)" },
  remaining_amount: { label: "Sisa Pelunasan Leasing (Rp)" },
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

  return {
    spkNo: findCol(["no. so", "no so", "no. spk", "no spk", "spk"]),
    customerName: findCol(["nama pemesan", "pemesan", "nama pelanggan", "customer", "nama"]),
    vehicleType: findCol(["tipe", "model", "kendaraan"]),
    color: findCol(["warna", "color"]),
    year: findCol(["tahun", "year"]),
    vin: findCol(["rangka", "vin", "chassis"]),
    engineNo: findCol(["mesin", "engine"]),
    address: findCol(["alamat", "address"]),
    nik: findCol(["ktp", "nik"]),
    salesName: findCol(["sales", "wiraniaga", "consultant"]),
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
    else if (id === "car_license_name" && summary.customerName && !val) val = summary.customerName;
    else if (id === "address" && summary.address) val = summary.address;
    else if (id === "car_license_address" && summary.address && !val) val = summary.address;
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
    name: doc?.applicant_name || values.name || "-",
    spk_no: doc?.spk_no || "-",
    sales_person: doc?.sales_name || values.sales_person || "-",
    sales_manager: localStorage.getItem("csa_manager") || "-",
    ...values,
  };
}

async function renderFilledDocxInPrintWindow(matchedFile, doc) {
  const win = window.open("", "_blank", "width=980,height=780");
  if (!win) {
    throw new Error("Popup diblokir browser. Izinkan popup untuk mencetak/menyimpan PDF.");
  }

  win.document.open();
  win.document.write(`<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(doc?.template_name || "Dokumen")} - ${escapeHtml(doc?.applicant_name || "")}</title>
  <style>
    @page {
      size: A4;
      margin: 0;
    }
    body { margin: 0; background: #f1f5f9; font-family: Arial, sans-serif; }
    .docx-toolbar { position: sticky; top: 0; z-index: 20; display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 10px 18px; background: #111827; color: #fff; font-size: 13px; }
    .docx-toolbar button { border: 0; border-radius: 6px; padding: 7px 14px; font-weight: 700; cursor: pointer; background: #c9a45c; color: #111827; }
    #docx-status { padding: 32px; text-align: center; color: #475569; font-size: 14px; }
    #docx-container .docx-wrapper { background: #f1f5f9; padding: 16px; }
    @media print {
      html, body { background: #fff !important; margin: 0 !important; padding: 0 !important; }
      .docx-toolbar, #docx-status { display: none !important; }
      #docx-container .docx-wrapper { background: #fff !important; padding: 0 !important; }
      #docx-container section.docx { box-shadow: none !important; margin: 0 auto !important; page-break-after: always; }
      #docx-container section.docx:last-child { page-break-after: auto; }
    }
  </style>
</head>
<body>
  <div class="docx-toolbar">
    <span>${escapeHtml(doc?.template_name || "Dokumen")} — ${escapeHtml(doc?.applicant_name || "")}</span>
    <div style="display:flex;gap:8px;align-items:center;">
      <a id="docx-download-link" style="display:none;text-decoration:none;border-radius:6px;padding:7px 14px;font-weight:700;background:#334155;color:#fff;">Download Word (.docx)</a>
      <button type="button" onclick="window.print()">Cetak / Simpan PDF</button>
    </div>
  </div>
  <div id="docx-status">Memuat template dokumen asli...</div>
  <div id="docx-container"></div>
</body>
</html>`);
  win.document.close();

  try {
    const response = await fetch(`/templates/${encodeURIComponent(matchedFile)}`);
    if (!response.ok) {
      throw new Error(`Gagal memuat file template "${matchedFile}" (${response.status}).`);
    }

    const arrayBuffer = await response.arrayBuffer();
    const data = buildTemplateRenderData(doc);
    const docxBlob = await generateDocxFromTemplate({
      templateFile: arrayBuffer,
      data,
      fileName: `${doc?.template_name || "Dokumen"}_${doc?.applicant_name || "Customer"}`,
      download: false,
    });

    const { renderAsync } = await import("docx-preview");
    const dlLink = win.document.getElementById("docx-download-link");
    if (dlLink) {
      const docxUrl = win.URL.createObjectURL(docxBlob);
      dlLink.href = docxUrl;
      dlLink.download = `${(doc?.template_name || "Dokumen").replace(/[<>:"/\\|?*\x00-\x1F]/g, "_")}_${(doc?.applicant_name || "Customer").replace(/[<>:"/\\|?*\x00-\x1F]/g, "_")}.docx`;
      dlLink.style.display = "inline-block";
    }
    const container = win.document.getElementById("docx-container");
    const statusEl = win.document.getElementById("docx-status");
    if (container) {
      await renderAsync(docxBlob, container, null, {
        inWrapper: true,
        hideWrapperOnPrint: true,
        breakPages: true,
        ignoreWidth: false,
        ignoreHeight: false,
        ignoreLastRenderedPageBreak: false,
        experimental: true,
        useBase64URL: true,
      });
    }
    if (statusEl) statusEl.remove();
    setTimeout(() => {
      try {
        win.focus();
        win.print();
      } catch {
        // Ignore print trigger errors
      }
    }, 250);
  } catch (err) {
    const statusEl = win.document.getElementById("docx-status");
    if (statusEl) {
      statusEl.textContent = err?.message || "Gagal merender template DOCX.";
      statusEl.style.color = "#b91c1c";
    }
    throw err;
  }
}

export async function openMosPdfPrintWindow(doc) {
  const matchedFile =
    doc?.local_file_name ||
    doc?.form_values?._local_file_name ||
    findTemplateFileByName(doc?.template_name);
  const isLocalHost =
    typeof window !== "undefined" &&
    /^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname);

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
        const win = window.open(pdfUrl, "_blank");
        if (!win) {
          const a = document.createElement("a");
          a.href = pdfUrl;
          a.download = `${doc?.template_name || "Dokumen"}_${doc?.applicant_name || "Customer"}.pdf`;
          a.click();
        }
        return;
      }
    } catch {
      // Lanjut ke render docx-preview di browser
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
