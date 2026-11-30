import {
  extractScriptAlerts,
  getSavedOpCredentials,
  isLockAlertMessage,
  isSessionTimeoutMessage,
  loginToMos,
} from "./opAuth.js";

export const SPK_ENDPOINT = "/mos-proxy/administrator/index.php?form=dokumen&option=spk";
export const SPK_JSON_ENDPOINT = "/mos-proxy/administrator/JSON/data-spk.php";

export const MOS_FILTER_PRESETS = [
  { key: "1", label: "Belum DO", rbt_tipe: "1", hid_all: "0" },
  { key: "2", label: "Pending", rbt_tipe: "2", hid_all: "0" },
  { key: "3", label: "Batal", rbt_tipe: "3", hid_all: "0" },
  { key: "4", label: "Semua", rbt_tipe: "4", hid_all: "1" },
];

function pad2(n) {
  return String(n).padStart(2, "0");
}

export function getDefaultSpkDateRange() {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = pad2(now.getMonth() + 1);
  const dd = pad2(now.getDate());
  return {
    startIso: `${yyyy}-${mm}-01`,
    endIso: `${yyyy}-${mm}-${dd}`,
  };
}

function isoToMosDate(isoDate) {
  if (!isoDate || !isoDate.includes("-")) return isoDate || "";
  const [yyyy, mm, dd] = isoDate.split("-");
  return `${dd}-${mm}-${yyyy}`;
}

function stripHtml(value) {
  if (value == null) return "";
  const str = String(value);
  if (!str.includes("<")) return str.trim();
  const doc = new DOMParser().parseFromString(str, "text/html");
  return (doc.body.textContent || "").replace(/\s+/g, " ").trim();
}

function buildDataTablesQuery(start = 0, length = 500, columnCount = 18) {
  const params = new URLSearchParams();
  params.set("draw", "1");
  for (let i = 0; i < columnCount; i += 1) {
    params.set(`columns[${i}][data]`, String(i));
    params.set(`columns[${i}][name]`, "");
    params.set(`columns[${i}][searchable]`, i === 0 || i >= 15 ? "false" : "true");
    params.set(`columns[${i}][orderable]`, i === 0 || i >= 16 ? "false" : "true");
    params.set(`columns[${i}][search][value]`, "");
    params.set(`columns[${i}][search][regex]`, "false");
  }
  params.set("order[0][column]", "3");
  params.set("order[0][dir]", "asc");
  params.set("start", String(start));
  params.set("length", String(length));
  params.set("search[value]", "");
  params.set("search[regex]", "false");
  params.set("_", String(Date.now()));
  return params.toString();
}

function parseSpkHeadersFromHtml(html) {
  try {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const tables = Array.from(doc.querySelectorAll("table"));

    let bestTable = null;
    let bestCols = 0;

    for (const table of tables) {
      if (table.querySelector("table")) continue;
      const headerTr = table.querySelector("thead tr") || table.querySelector("tr");
      if (!headerTr) continue;
      const cols = headerTr.querySelectorAll("th, td").length;
      if (cols > bestCols) {
        bestCols = cols;
        bestTable = table;
      }
    }

    if (!bestTable) return [];
    const headerTr = bestTable.querySelector("thead tr") || bestTable.querySelector("tr");
    return Array.from(headerTr.querySelectorAll("th, td")).map((cell, i) => {
      const text = cell.textContent.replace(/\s+/g, " ").trim();
      return text || `Kolom ${i + 1}`;
    });
  } catch {
    return [];
  }
}

async function fetchSingleFilter(preset, { useDateRange, startDate, endDate, progressFilter }) {
  const body = new URLSearchParams({
    form: "dokumen",
    option: "spk",
    rbt_tipe: preset.rbt_tipe,
    hid_all: preset.hid_all,
    txt_tglspkAwal: useDateRange ? isoToMosDate(startDate) : "",
    txt_tglspkAkhir: isoToMosDate(endDate),
    cbo_filter_progress: progressFilter,
    cmd_filter: "Filter",
  });

  const response = await fetch(SPK_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    credentials: "include",
    body: body.toString(),
  });

  const html = await response.text();
  const alerts = extractScriptAlerts(html);
  const lockAlert = alerts.find((msg) => isLockAlertMessage(msg));

  if (lockAlert || isLockAlertMessage(html)) {
    throw new Error("LOCK::" + (lockAlert || "Aktivitas belum mencukupi / terkunci. Hubungi SPV."));
  }

  const isShortAlertOnlyPage = html.trim().length < 600;
  if (
    (isShortAlertOnlyPage && alerts.some((msg) => isSessionTimeoutMessage(msg))) ||
    (/name=["']txt_username["']/i.test(html) && /name=["']cmd_login["']/i.test(html))
  ) {
    throw new Error("SESSION_EXPIRED");
  }

  if (!response.ok) {
    throw new Error(`HTTP ${response.status} pada ${preset.label}`);
  }

  const parsedHeaders = parseSpkHeadersFromHtml(html);
  const columnCount = parsedHeaders.length || 18;

  const jsonRows = [];
  const pageSize = 500;
  let start = 0;
  let totalRecords = Infinity;

  while (start < totalRecords) {
    const query = buildDataTablesQuery(start, pageSize, columnCount);
    const jsonRes = await fetch(`${SPK_JSON_ENDPOINT}?${query}`, {
      method: "GET",
      headers: {
        Accept: "application/json, text/javascript, */*; q=0.01",
        "X-Requested-With": "XMLHttpRequest",
      },
      credentials: "include",
    });

    const jsonText = await jsonRes.text();
    if (!jsonRes.ok) {
      throw new Error(`HTTP ${jsonRes.status} saat ambil JSON SPK (${preset.label})`);
    }

    let payload;
    try {
      payload = JSON.parse(jsonText);
    } catch {
      if (/name=["']txt_username["']/i.test(jsonText)) {
        throw new Error("SESSION_EXPIRED");
      }
      throw new Error(`Respons JSON SPK tidak valid pada ${preset.label}.`);
    }

    const batch = Array.isArray(payload?.data) ? payload.data : [];
    for (const row of batch) {
      if (Array.isArray(row)) {
        jsonRows.push(row.map(stripHtml));
      } else if (row && typeof row === "object") {
        jsonRows.push(Object.values(row).map(stripHtml));
      }
    }

    const filteredCount = Number(payload?.recordsFiltered ?? payload?.recordsTotal ?? batch.length);
    totalRecords = Number.isFinite(filteredCount) ? filteredCount : batch.length;
    if (batch.length < pageSize) break;
    start += batch.length;
  }

  const fallbackHeaders =
    parsedHeaders.length > 0
      ? parsedHeaders
      : Array.from(
          { length: jsonRows[0]?.length || columnCount },
          (_, i) => `Kolom ${i + 1}`
        );

  return { preset, headers: fallbackHeaders, rows: jsonRows };
}

export async function fetchSpkWithAutoLogin({
  userId,
  presetChoice = "1",
  useDateRange = false,
  startDate = getDefaultSpkDateRange().startIso,
  endDate = getDefaultSpkDateRange().endIso,
  progressFilter = "0",
}) {
  const creds = getSavedOpCredentials(userId);
  if (!creds.username || !creds.password) {
    throw new Error("NO_OP_CREDS");
  }

  const targets =
    presetChoice === "all"
      ? MOS_FILTER_PRESETS
      : MOS_FILTER_PRESETS.filter((p) => p.key === presetChoice);

  const run = async () => {
    const results = [];
    for (const preset of targets) {
      const res = await fetchSingleFilter(preset, {
        useDateRange,
        startDate,
        endDate,
        progressFilter,
      });
      results.push(res);
    }

    let mergedHeaders = [];
    for (const res of results) {
      if (res.headers.length > mergedHeaders.length) {
        mergedHeaders = res.headers;
      }
    }

    const seen = new Map();
    const summary = [];

    for (const res of results) {
      summary.push({ label: res.preset.label, count: res.rows.length });
      for (const cells of res.rows) {
        const normalizedKey = cells.map((c) => c.trim().toLowerCase()).join("||");
        if (seen.has(normalizedKey)) {
          const existing = seen.get(normalizedKey);
          if (!existing.sources.includes(res.preset.label)) {
            existing.sources.push(res.preset.label);
          }
        } else {
          seen.set(normalizedKey, {
            sources: [res.preset.label],
            cells,
          });
        }
      }
    }

    return {
      headers: mergedHeaders,
      rows: Array.from(seen.values()),
      summary,
    };
  };

  try {
    return await run();
  } catch (err) {
    if (err?.message === "SESSION_EXPIRED") {
      const loginRes = await loginToMos(creds.username, creds.password);
      if (!loginRes.ok) {
        if (loginRes.locked) {
          throw new Error("LOCK::" + loginRes.error);
        }
        throw new Error(loginRes.error || "Gagal login OP.");
      }
      return await run();
    }
    throw err;
  }
}
