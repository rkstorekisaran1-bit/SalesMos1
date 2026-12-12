import {
  getSavedOpCredentials,
  loginToMos,
} from "./opAuth.js";

export const LEADS_PAGE_ENDPOINT = "/mos-proxy/administrator/index.php?form=lead";
export const LEADS_JSON_ENDPOINT = "/mos-proxy/administrator/JSON/data-leads.php";
export const LEADS_DETAIL_ENDPOINT = "/mos-proxy/administrator/account-detail.php";

function stripHtml(value) {
  if (value == null) return "";
  const str = String(value);
  if (!str.includes("<")) return str.trim();
  const doc = new DOMParser().parseFromString(str, "text/html");
  return (doc.body.textContent || "").replace(/\s+/g, " ").trim();
}

function extractLeadId(value) {
  const str = String(value || "");
  const m = str.match(/value=["'](\d+)["']|getAccountDetail\((\d+)\)/i);
  return m ? (m[1] || m[2] || "") : "";
}

function extractActionLabels(html) {
  const str = String(html || "");
  if (!str.trim()) return [];
  const doc = new DOMParser().parseFromString(str, "text/html");
  const btns = Array.from(doc.querySelectorAll("button, a"));
  if (btns.length > 0) {
    return btns
      .map((el) => (el.textContent || "").replace(/\s+/g, " ").trim())
      .filter(Boolean);
  }
  const plain = (doc.body.textContent || "").replace(/\s+/g, " ").trim();
  return plain ? [plain] : [];
}

function buildLeadsDataTablesQuery({
  draw = 1,
  start = 0,
  length = 10,
  search = "",
  orderColumn = 5,
  orderDir = "desc",
} = {}) {
  const params = new URLSearchParams();
  params.set("draw", String(draw));

  for (let i = 0; i < 8; i += 1) {
    const searchable = i >= 1 && i <= 5;
    const orderable = i >= 1 && i <= 6;
    params.set(`columns[${i}][data]`, String(i));
    params.set(`columns[${i}][name]`, "");
    params.set(`columns[${i}][searchable]`, searchable ? "true" : "false");
    params.set(`columns[${i}][orderable]`, orderable ? "true" : "false");
    params.set(`columns[${i}][search][value]`, "");
    params.set(`columns[${i}][search][regex]`, "false");
  }

  params.set("order[0][column]", String(orderColumn));
  params.set("order[0][dir]", orderDir === "asc" ? "asc" : "desc");
  params.set("start", String(Math.max(0, start)));
  params.set("length", String(length));
  params.set("search[value]", String(search || ""));
  params.set("search[regex]", "false");
  params.set("_", String(Date.now()));
  return params.toString();
}

function normalizeLeadRow(rawRow, idx, start) {
  const arr = Array.isArray(rawRow)
    ? rawRow
    : rawRow && typeof rawRow === "object"
    ? Object.values(rawRow)
    : [];

  // Endpoint bisa mengembalikan 8 kolom (dengan No di index 0) atau 7 kolom (mulai Nama di index 0)
  const hasIndexCol = arr.length >= 8;
  const offset = hasIndexCol ? 1 : 0;

  const no = hasIndexCol ? stripHtml(arr[0]) : String(start + idx + 1);
  const namaRaw = arr[offset] ?? "";
  const ketRaw = arr[offset + 1] ?? "";
  const stsAwalRaw = arr[offset + 2] ?? "";
  const stsAkhirRaw = arr[offset + 3] ?? "";
  const tglProspekRaw = arr[offset + 4] ?? "";
  const lastFollowUpRaw = arr[offset + 5] ?? "";
  const aksiRaw = arr[offset + 6] ?? "";

  const aksiList = extractActionLabels(aksiRaw);

  return {
    id: extractLeadId(arr[0]) || extractLeadId(namaRaw),
    no: no || String(start + idx + 1),
    nama: stripHtml(namaRaw),
    keterangan: stripHtml(ketRaw),
    stsAwal: stripHtml(stsAwalRaw),
    stsAkhir: stripHtml(stsAkhirRaw),
    tglProspek: stripHtml(tglProspekRaw),
    lastFollowUp: stripHtml(lastFollowUpRaw),
    aksi: aksiList.join(" · "),
    aksiList,
    raw: arr,
  };
}

async function warmUpLeadsPage() {
  const res = await fetch(LEADS_PAGE_ENDPOINT, {
    method: "GET",
    credentials: "include",
  });
  const html = await res.text();
  if (/name=["']txt_username["']/i.test(html) && /name=["']cmd_login["']/i.test(html)) {
    throw new Error("SESSION_EXPIRED");
  }
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} saat membuka halaman Leads OP.`);
  }
  return html;
}

async function fetchLeadsOnce(opts) {
  const query = buildLeadsDataTablesQuery(opts);
  const res = await fetch(`${LEADS_JSON_ENDPOINT}?${query}`, {
    method: "GET",
    headers: {
      Accept: "application/json, text/javascript, */*; q=0.01",
      "X-Requested-With": "XMLHttpRequest",
    },
    credentials: "include",
  });

  const text = await res.text();
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} saat mengambil Data Prospek.`);
  }

  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    if (/name=["']txt_username["']/i.test(text) || /login/i.test(text)) {
      throw new Error("SESSION_EXPIRED");
    }
    throw new Error("Respons Data Prospek dari server OP bukan JSON yang valid.");
  }

  if (payload?.error) {
    if (/permission|access|login|session/i.test(String(payload.error))) {
      throw new Error("SESSION_EXPIRED");
    }
    throw new Error(String(payload.error));
  }

  const data = Array.isArray(payload?.data) ? payload.data : [];
  const start = Number(opts?.start || 0);
  const rows = data.map((row, idx) => normalizeLeadRow(row, idx, start));
  const recordsTotal = Number(payload?.recordsTotal ?? rows.length) || 0;
  const recordsFiltered = Number(payload?.recordsFiltered ?? recordsTotal) || 0;

  return {
    draw: Number(payload?.draw ?? opts?.draw ?? 1),
    rows,
    recordsTotal,
    recordsFiltered,
  };
}

let leadsPageWarmed = false;

export async function fetchLeadsWithAutoLogin({
  userId,
  page = 1,
  pageSize = 10,
  search = "",
  orderColumn = 5,
  orderDir = "desc",
  draw = 1,
} = {}) {
  const creds = getSavedOpCredentials(userId);
  if (!creds.username || !creds.password) {
    throw new Error("NO_OP_CREDS");
  }

  const start = Math.max(0, (page - 1) * pageSize);
  const opts = {
    draw,
    start,
    length: pageSize,
    search,
    orderColumn,
    orderDir,
  };

  try {
    if (!leadsPageWarmed) {
      await warmUpLeadsPage();
      leadsPageWarmed = true;
    }
    return await fetchLeadsOnce(opts);
  } catch (err) {
    if (err?.message !== "SESSION_EXPIRED") {
      throw err;
    }
    leadsPageWarmed = false;
    const loginRes = await loginToMos(creds.username, creds.password);
    if (!loginRes?.ok) {
      throw new Error(loginRes?.error || "Gagal login ulang ke OP.");
    }
    await warmUpLeadsPage();
    leadsPageWarmed = true;
    return await fetchLeadsOnce(opts);
  }
}

function parseLeadDetailHtml(html) {
  const doc = new DOMParser().parseFromString(String(html || ""), "text/html");
  const fields = {};

  // Parse <tr> label -> value pairs
  for (const tr of Array.from(doc.querySelectorAll("tr"))) {
    const cells = Array.from(tr.querySelectorAll("th, td"));
    if (cells.length >= 2) {
      const label = (cells[0].textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
      const valCell = cells[cells.length - 1];
      const input = valCell.querySelector("input, textarea, select");
      const val = input
        ? String(input.value || input.textContent || "").trim()
        : (valCell.textContent || "").replace(/\s+/g, " ").trim();
      if (label && val && val !== "-") {
        fields[label] = val;
      }
    }
  }

  // Parse <label> + sibling/input pairs
  for (const el of Array.from(doc.querySelectorAll("input[name], textarea[name], select[name]"))) {
    const name = String(el.getAttribute("name") || "").toLowerCase();
    const val = String(el.value || "").trim();
    if (name && val) fields[name] = val;
  }

  const findByKeywords = (keywords) => {
    for (const [k, v] of Object.entries(fields)) {
      if (keywords.some((kw) => k.includes(kw))) return v;
    }
    return "";
  };

  const textAll = (doc.body?.textContent || "").replace(/\s+/g, " ").trim();
  const phoneRegex = textAll.match(/(?:\+62|62|0)8[1-9][0-9]{7,11}/);
  const emailRegex = textAll.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);

  // Parse tabel riwayat aktivitas OP (Tanggal | Aktivitas | Deskripsi | Hasil | Feedback | Status)
  let latestActivity = null;
  for (const table of Array.from(doc.querySelectorAll("table"))) {
    const headerRow = table.querySelector("thead tr") || table.querySelector("tr");
    if (!headerRow) continue;
    const headers = Array.from(headerRow.querySelectorAll("th, td")).map((c) =>
      (c.textContent || "").replace(/\s+/g, " ").trim().toLowerCase()
    );
    const idxTgl = headers.findIndex((h) => h.includes("tanggal"));
    const idxAkt = headers.findIndex((h) => h.includes("aktivitas") || h.includes("aktifitas"));
    if (idxTgl !== -1 && idxAkt !== -1) {
      const idxDesc = headers.findIndex((h) => h.includes("deskripsi"));
      const idxHasil = headers.findIndex((h) => h.includes("hasil"));
      const idxFeedback = headers.findIndex((h) => h.includes("feedback"));
      const idxStatus = headers.findIndex((h) => h.includes("status"));
      const bodyRows = Array.from(table.querySelectorAll("tbody tr"));
      const dataRows = bodyRows.length > 0 ? bodyRows : Array.from(table.querySelectorAll("tr")).slice(1);
      for (const tr of dataRows) {
        const tds = Array.from(tr.querySelectorAll("td"));
        if (tds.length < 2) continue;
        const getCell = (i) => (i >= 0 && tds[i] ? (tds[i].textContent || "").replace(/\s+/g, " ").trim() : "");
        const tgl = getCell(idxTgl);
        const akt = getCell(idxAkt);
        if (tgl || akt) {
          latestActivity = {
            tanggal: tgl,
            aktivitas: akt,
            deskripsi: getCell(idxDesc),
            hasil: getCell(idxHasil),
            feedback: getCell(idxFeedback),
            status: getCell(idxStatus),
          };
          break;
        }
      }
      if (latestActivity) break;
    }
  }

  const sumberProspek = findByKeywords(["sumber prospek", "sumber", "source"]);

  return {
    name: findByKeywords(["nama", "customer", "prospek"]),
    phone:
      findByKeywords(["hp", "telp", "telepon", "phone", "whatsapp", "wa", "mobile"]) ||
      (phoneRegex ? phoneRegex[0] : ""),
    email: findByKeywords(["email", "e-mail"]) || (emailRegex ? emailRegex[0] : ""),
    address: findByKeywords(["alamat", "address"]),
    sales: findByKeywords(["sales", "wiraniaga"]),
    model: findByKeywords(["model", "tipe", "unit", "kendaraan", "minat"]),
    sumberProspek,
    latestActivity,
    rawFields: fields,
  };
}

export async function fetchLeadDetailWithAutoLogin({ leadId, userId } = {}) {
  if (!leadId) return null;
  const creds = getSavedOpCredentials(userId);
  if (!creds.username || !creds.password) {
    throw new Error("NO_OP_CREDS");
  }

  const runFetch = async () => {
    const body = new URLSearchParams({
      order_id: String(leadId),
      prev: "false",
    });
    const res = await fetch(LEADS_DETAIL_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
        "X-Requested-With": "XMLHttpRequest",
      },
      credentials: "include",
      body: body.toString(),
    });
    const html = await res.text();
    if (/name=["']txt_username["']/i.test(html) && /name=["']cmd_login["']/i.test(html)) {
      throw new Error("SESSION_EXPIRED");
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} saat mengambil detail prospek OP.`);
    }
    return parseLeadDetailHtml(html);
  };

  try {
    if (!leadsPageWarmed) {
      await warmUpLeadsPage();
      leadsPageWarmed = true;
    }
    return await runFetch();
  } catch (err) {
    if (err?.message !== "SESSION_EXPIRED") throw err;
    leadsPageWarmed = false;
    const loginRes = await loginToMos(creds.username, creds.password);
    if (!loginRes?.ok) throw new Error(loginRes?.error || "Gagal login ulang ke OP.");
    await warmUpLeadsPage();
    leadsPageWarmed = true;
    return await runFetch();
  }
}
