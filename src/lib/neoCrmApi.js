import { apiRequest } from "./apiClient.js";

const KEY_PREFIX = "mos_neocrm_cfg_v1_";

export const NEOCRM_DEALER_SOURCES = [
  { id: "4088257307400666", name: "Dealer Walk-in" },
  { id: "4088257307400679", name: "Dealer Line" },
  { id: "4088260031027735", name: "Dealer Facebook" },
  { id: "4175078388387776", name: "Dealer Tiktok Livestream" },
  { id: "4088260504721940", name: "Dealer Instagram" },
  { id: "4088260851128849", name: "Dealer Call in" },
  { id: "4175077266935776", name: "Dealer canvasing" },
  { id: "4179699020468188", name: "Dealer Reference" },
  { id: "4088260851128850", name: "Dealer Other" },
];

export const NEOCRM_PURCHASE_TIMES = [
  { value: 1, label: "Segera", level: 1 },
  { value: 2, label: "Dalam 1 bulan", level: 1 },
  { value: 3, label: "Dalam 3 bulan", level: 2 },
  { value: 4, label: "Lebih dari 3 bulan", level: 3 },
  { value: 6, label: "Tidak Ada Rencana", level: 3 },
];

export function getLeadLevelForPurchaseTime(value) {
  const num = Number(value);
  const found = NEOCRM_PURCHASE_TIMES.find((p) => p.value === num);
  if (found) return found.level;
  if (num >= 1 && num <= 2) return 1;
  if (num === 3) return 2;
  return 3;
}

export function getSavedNeoCrmConfig(userId = "default") {
  try {
    const raw = localStorage.getItem(`${KEY_PREFIX}${userId}`);
    if (!raw) {
      return { email: "", password: "", cookie: "", ownerId: "", ownerName: "", dimDepart: "", dimDepartName: "" };
    }
    const parsed = JSON.parse(raw);
    return {
      email: String(parsed.email || ""),
      password: String(parsed.password || ""),
      cookie: String(parsed.cookie || ""),
      ownerId: String(parsed.ownerId || ""),
      ownerName: String(parsed.ownerName || ""),
      dimDepart: String(parsed.dimDepart || ""),
      dimDepartName: String(parsed.dimDepartName || ""),
    };
  } catch {
    return { email: "", password: "", cookie: "", ownerId: "", ownerName: "", dimDepart: "", dimDepartName: "" };
  }
}

export function saveNeoCrmConfig(userId = "default", cfg = {}) {
  localStorage.setItem(
    `${KEY_PREFIX}${userId}`,
    JSON.stringify({
      email: String(cfg.email || "").trim(),
      password: String(cfg.password || ""),
      cookie: String(cfg.cookie || "").trim(),
      ownerId: String(cfg.ownerId || ""),
      ownerName: String(cfg.ownerName || ""),
      dimDepart: String(cfg.dimDepart || ""),
      dimDepartName: String(cfg.dimDepartName || ""),
    })
  );
}

export function clearNeoCrmConfig(userId = "default") {
  localStorage.removeItem(`${KEY_PREFIX}${userId}`);
}

export async function loginNeoCrm(email, password) {
  return apiRequest("/api/neocrm/login", {
    method: "POST",
    body: { email, password },
  });
}

async function callNeoWithAutoRelogin(endpoint, cfg, extraBody = {}, userId = "default") {
  try {
    return await apiRequest(endpoint, {
      method: "POST",
      body: {
        cookie: cfg?.cookie || "",
        email: cfg?.email || "",
        password: cfg?.password || "",
        ...extraBody,
      },
    });
  } catch (err) {
    const msg = String(err?.message || "").toLowerCase();
    const shouldRelogin =
      (msg.includes("401") || msg.includes("kedaluwarsa") || msg.includes("expired") || msg.includes("cookie")) &&
      cfg?.email &&
      cfg?.password;
    if (!shouldRelogin) throw err;

    const loginRes = await loginNeoCrm(cfg.email, cfg.password);
    const updatedCfg = {
      ...cfg,
      cookie: loginRes.cookie || "",
      ownerId: String(loginRes?.owner?.id || cfg.ownerId || ""),
      ownerName: String(loginRes?.owner?.name || cfg.ownerName || ""),
      dimDepart: String(loginRes?.dimDepart?.id || cfg.dimDepart || ""),
      dimDepartName: String(loginRes?.dimDepart?.name || cfg.dimDepartName || ""),
    };
    saveNeoCrmConfig(userId, updatedCfg);

    return await apiRequest(endpoint, {
      method: "POST",
      body: {
        cookie: updatedCfg.cookie,
        ...extraBody,
      },
    });
  }
}

export async function fetchNeoCrmOptions(cfgOrCookie, userId = "default") {
  const cfg = typeof cfgOrCookie === "string" ? { cookie: cfgOrCookie } : cfgOrCookie || {};
  return callNeoWithAutoRelogin("/api/neocrm/options", cfg, {}, userId);
}

export async function checkNeoCrmLeads(cfgOrCookie, keyword = "", userId = "default", opts = {}) {
  const cfg = typeof cfgOrCookie === "string" ? { cookie: cfgOrCookie } : cfgOrCookie || {};
  return callNeoWithAutoRelogin(
    "/api/neocrm/check-leads",
    cfg,
    {
      keyword,
      ownerId: opts.viewAll ? "" : cfg.ownerId || "",
      viewAll: Boolean(opts.viewAll),
      ...(opts.pageSize ? { pageSize: opts.pageSize } : {}),
    },
    userId
  );
}

export async function createNeoCrmLead(cfgOrCookie, lead, userId = "default") {
  const cfg = typeof cfgOrCookie === "string" ? { cookie: cfgOrCookie } : cfgOrCookie || {};
  return callNeoWithAutoRelogin("/api/neocrm/leads", cfg, { lead }, userId);
}
