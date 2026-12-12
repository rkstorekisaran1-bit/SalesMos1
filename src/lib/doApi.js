import { getSavedOpCredentials, loginToMos } from "./opAuth.js";

export const DO_PAGE_ENDPOINT = "/mos-proxy/administrator/index.php?form=doc-do";
export const DO_JSON_ENDPOINT = "/mos-proxy/administrator/JSON/data-doc-do.php";

function stripHtml(value) {
  if (value == null) return "";
  const str = String(value);
  if (!str.includes("<")) return str.trim();
  const doc = new DOMParser().parseFromString(str, "text/html");
  return (doc.body.textContent || "").replace(/\s+/g, " ").trim();
}

function buildDoQuery({ draw = 1, start = 0, length = 100, search = "" } = {}) {
  const params = new URLSearchParams();
  params.set("draw", String(draw));
  for (let i = 0; i < 23; i += 1) {
    params.set(`columns[${i}][data]`, String(i));
    params.set(`columns[${i}][name]`, "");
    params.set(`columns[${i}][searchable]`, "true");
    params.set(`columns[${i}][orderable]`, "true");
    params.set(`columns[${i}][search][value]`, "");
    params.set(`columns[${i}][search][regex]`, "false");
  }
  params.set("order[0][column]", "0");
  params.set("order[0][dir]", "desc");
  params.set("start", String(start));
  params.set("length", String(length));
  params.set("search[value]", search);
  params.set("search[regex]", "false");
  params.set("_", String(Date.now()));
  return params.toString();
}

function normalizeDoRow(row) {
  const cells = Array.isArray(row) ? row : [];
  const g = (idx) => stripHtml(cells[idx] ?? "");
  return {
    tglDo: g(0),
    noDo: g(1),
    tipe: g(2),
    noSo: g(3),
    noSeri: g(4),
    noMesin: g(5),
    noRangka: g(6),
    warna: g(7),
    namaCustomer: g(8),
    kecamatan: g(9),
    kabKota: g(10),
    tenagaPenjual: g(11),
    atasan: g(12),
    ck: g(13).toUpperCase(),
    leasing: g(14),
    namaStnk: g(15),
    noPolisi: g(16),
    jenisUsaha: g(17),
    sektorUsaha: g(18),
    sumberProspek: g(19),
    tglMf: g(20),
    mfVia: g(21),
    tglUploadPkt: g(22),
  };
}

let doPageWarmed = false;

async function fetchDoOnce(opts) {
  const qs = buildDoQuery(opts);
  const res = await fetch(`${DO_JSON_ENDPOINT}?${qs}`, {
    method: "GET",
    credentials: "include",
    headers: {
      "X-Requested-With": "XMLHttpRequest",
      Accept: "application/json, text/javascript, */*; q=0.01",
    },
  });

  const text = await res.text();
  if (res.status === 401 || res.status === 403) {
    throw new Error("SESSION_EXPIRED");
  }

  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    const low = text.toLowerCase();
    if (low.includes("login") || low.includes("password") || low.includes("sign in")) {
      throw new Error("SESSION_EXPIRED");
    }
    throw new Error("Respons Data DO OP bukan JSON yang valid.");
  }

  if (json?.error && String(json.error).toLowerCase().includes("permission")) {
    throw new Error("SESSION_EXPIRED");
  }

  const rawRows = Array.isArray(json?.data) ? json.data : [];
  return {
    items: rawRows.map(normalizeDoRow),
    recordsTotal: Number(json?.recordsTotal ?? rawRows.length) || 0,
    recordsFiltered: Number(json?.recordsFiltered ?? rawRows.length) || 0,
  };
}

export async function fetchDoWithAutoLogin({ userId, start = 0, length = 200, search = "" } = {}) {
  const creds = getSavedOpCredentials(userId);
  if (!creds.username || !creds.password) {
    throw new Error("NO_OP_CREDS");
  }

  const opts = { start, length, search };
  try {
    if (!doPageWarmed) {
      await fetch(DO_PAGE_ENDPOINT, { method: "GET", credentials: "include" }).catch(() => {});
      doPageWarmed = true;
    }
    return await fetchDoOnce(opts);
  } catch (err) {
    if (err?.message !== "SESSION_EXPIRED") throw err;
    doPageWarmed = false;
    const loginRes = await loginToMos(creds.username, creds.password);
    if (!loginRes?.ok) {
      throw new Error(loginRes?.error || "Gagal login ulang ke OP.");
    }
    await fetch(DO_PAGE_ENDPOINT, { method: "GET", credentials: "include" }).catch(() => {});
    doPageWarmed = true;
    return await fetchDoOnce(opts);
  }
}
