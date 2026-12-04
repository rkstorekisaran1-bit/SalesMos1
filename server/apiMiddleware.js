import fs from "node:fs";
import path from "node:path";
import https from "node:https";
import PizZip from "pizzip";
import Docxtemplater from "docxtemplater";
import { createClient } from "@supabase/supabase-js";

const VALID_ROLES = new Set([
  "admin",
  "manager",
  "sales_manager",
  "sales_admin",
  "sales",
]);

const ACCESS_COOKIE = "mos_access_token";
const REFRESH_COOKIE = "mos_refresh_token";
const MAX_LIMIT = 50;

const CUSTOMER_COLS =
  "id, full_name, nik, birth_place, birth_date, occupation, address, phone, email, sales_name, created_by, created_at, updated_at";
const CUSTOMER_COLS_EXT = `${CUSTOMER_COLS}, doc_fields`;

function isMissingDocFieldsColumnError(err) {
  const msg = String(err?.message || err?.details || "").toLowerCase();
  return err?.code === "42703" || msg.includes("doc_fields");
}
const VEHICLE_COLS =
  "id, customer_id, model, variant, color, year, vin, engine_no, spk_no, created_at";
const PAYMENT_COLS =
  "id, customer_id, price, discount, down_payment, payment_method, leasing, receipt_no, created_at";
const MOS_DOC_COLS =
  "id, mos_template_id, template_name, applicant_name, spk_no, vehicle_info, sales_name, form_values, form_fields, created_by, created_at, updated_at";
const ACTIVITY_COLS =
  "id, user_id, user_name, spv_id, action, template_name, applicant_name, spk_no, details, created_at";
const PROFILE_COLS = "id, full_name, role, reports_to";

const rateBuckets = new Map();

function setSecurityHeaders(res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Cache-Control", "no-store");
}

function sendJson(res, statusCode, payload) {
  setSecurityHeaders(res);
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(payload));
}

function checkRateLimit(req, res, bucketName, maxRequests, windowMs = 60_000) {
  const ip =
    String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() ||
    req.socket?.remoteAddress ||
    "unknown";
  const key = `${bucketName}:${ip}`;
  const now = Date.now();

  // Bersihkan bucket lama agar memori tetap ringan
  if (rateBuckets.size > 1000) {
    for (const [k, list] of rateBuckets.entries()) {
      const fresh = list.filter((ts) => now - ts < windowMs);
      if (fresh.length === 0) rateBuckets.delete(k);
      else rateBuckets.set(k, fresh);
    }
  }

  const timestamps = (rateBuckets.get(key) || []).filter(
    (ts) => now - ts < windowMs
  );

  res.setHeader("X-RateLimit-Limit", String(maxRequests));

  if (timestamps.length >= maxRequests) {
    const oldest = timestamps[0] || now;
    const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
    res.setHeader("X-RateLimit-Remaining", "0");
    res.setHeader("Retry-After", String(retryAfterSec));
    return false;
  }

  timestamps.push(now);
  rateBuckets.set(key, timestamps);
  res.setHeader("X-RateLimit-Remaining", String(Math.max(0, maxRequests - timestamps.length)));
  return true;
}

function parseCookies(req) {
  const header = req.headers.cookie || "";
  const out = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function buildCookie(name, value, maxAgeSeconds) {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
  ];
  if (typeof maxAgeSeconds === "number") {
    parts.push(`Max-Age=${maxAgeSeconds}`);
  }
  if (process.env.VERCEL === "1" || process.env.NODE_ENV === "production") {
    parts.push("Secure");
  }
  return parts.join("; ");
}

function setSessionCookies(res, session) {
  if (!session?.access_token) return;
  const cookies = [
    buildCookie(ACCESS_COOKIE, session.access_token, session.expires_in || 3600),
  ];
  if (session.refresh_token) {
    cookies.push(
      buildCookie(REFRESH_COOKIE, session.refresh_token, 60 * 60 * 24 * 14)
    );
  }
  res.setHeader("Set-Cookie", cookies);
}

function clearSessionCookies(res) {
  res.setHeader("Set-Cookie", [
    buildCookie(ACCESS_COOKIE, "", 0),
    buildCookie(REFRESH_COOKIE, "", 0),
  ]);
}

function readJsonBody(req, maxBytes = 2 * 1024 * 1024) {
  if (req.body !== undefined) {
    if (typeof req.body === "object" && req.body !== null) {
      return Promise.resolve(req.body);
    }
    if (typeof req.body === "string") {
      try {
        return Promise.resolve(JSON.parse(req.body || "{}"));
      } catch {
        return Promise.reject(new Error("INVALID_JSON"));
      }
    }
  }

  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let aborted = false;

    req.on("data", (chunk) => {
      if (aborted) return;
      total += chunk.length;
      if (total > maxBytes) {
        aborted = true;
        reject(new Error("PAYLOAD_TOO_LARGE"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (aborted) return;
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"));
      } catch {
        reject(new Error("INVALID_JSON"));
      }
    });
    req.on("error", () => {
      if (!aborted) reject(new Error("READ_ERROR"));
    });
  });
}

function parseLimit(raw, fallback = MAX_LIMIT) {
  const num = Number.parseInt(String(raw ?? fallback), 10);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return Math.min(num, MAX_LIMIT);
}

function parseOffset(raw) {
  const num = Number.parseInt(String(raw ?? 0), 10);
  if (!Number.isFinite(num) || num < 0) return 0;
  return num;
}

function isUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    String(value || "")
  );
}

function createAnonClient(config) {
  return createClient(config.url, config.key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function createAuthedClient(config, accessToken) {
  return createClient(config.url, config.key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  });
}

async function resolveSession(req, res, config) {
  const cookies = parseCookies(req);
  const accessToken = cookies[ACCESS_COOKIE];
  const refreshToken = cookies[REFRESH_COOKIE];

  if (!accessToken && !refreshToken) {
    return null;
  }

  const baseClient = createAnonClient(config);

  if (accessToken) {
    const { data, error } = await baseClient.auth.getUser(accessToken);
    if (!error && data?.user) {
      const authed = createAuthedClient(config, accessToken);
      const { data: profile } = await authed
        .from("profiles")
        .select(PROFILE_COLS)
        .eq("id", data.user.id)
        .maybeSingle();

      if (!profile || !VALID_ROLES.has(profile.role)) {
        return { user: data.user, profile: null, supabase: authed };
      }
      return { user: data.user, profile, supabase: authed };
    }
  }

  if (refreshToken) {
    const { data: refreshed, error: refreshErr } =
      await baseClient.auth.refreshSession({ refresh_token: refreshToken });
    if (!refreshErr && refreshed?.session?.access_token && refreshed.user) {
      setSessionCookies(res, refreshed.session);
      const authed = createAuthedClient(config, refreshed.session.access_token);
      const { data: profile } = await authed
        .from("profiles")
        .select(PROFILE_COLS)
        .eq("id", refreshed.user.id)
        .maybeSingle();

      if (!profile || !VALID_ROLES.has(profile.role)) {
        return { user: refreshed.user, profile: null, supabase: authed };
      }
      return { user: refreshed.user, profile, supabase: authed };
    }
  }

  clearSessionCookies(res);
  return null;
}

async function requireAuth(req, res, config) {
  const ctx = await resolveSession(req, res, config);
  if (!ctx?.user) {
    sendJson(res, 401, { error: "Sesi berakhir atau tidak terautentikasi." });
    return null;
  }
  if (!ctx.profile) {
    sendJson(res, 403, { error: "Profil pengguna tidak memiliki role yang valid." });
    return null;
  }
  return ctx;
}

function normalizeCustomerRow(row) {
  return {
    ...row,
    vehicle: Array.isArray(row.vehicles) ? row.vehicles[0] || {} : {},
    payment: Array.isArray(row.payments) ? row.payments[0] || {} : {},
  };
}

function pickRelatedPayload(values, allowedKeys) {
  const out = {};
  if (!values || typeof values !== "object") return out;
  for (const key of allowedKeys) {
    if (key in values) {
      out[key] = values[key] === "" ? null : values[key];
    }
  }
  return out;
}

const VEHICLE_ALLOWED = [
  "model",
  "variant",
  "color",
  "year",
  "vin",
  "engine_no",
  "spk_no",
];
const PAYMENT_ALLOWED = [
  "price",
  "discount",
  "down_payment",
  "payment_method",
  "leasing",
  "receipt_no",
];

async function upsertRelated(supabase, table, customerId, values, allowedKeys) {
  const clean = pickRelatedPayload(values, allowedKeys);
  if (!Object.values(clean).some((v) => v !== null && v !== undefined && v !== "")) {
    return;
  }
  const { data: existing, error: readErr } = await supabase
    .from(table)
    .select("id")
    .eq("customer_id", customerId)
    .limit(1);
  if (readErr) throw readErr;

  if (existing?.length) {
    const { error } = await supabase
      .from(table)
      .update(clean)
      .eq("id", existing[0].id);
    if (error) throw error;
  } else {
    const { error } = await supabase
      .from(table)
      .insert({ ...clean, customer_id: customerId });
    if (error) throw error;
  }
}

function resolveConfig(env = {}) {
  const supabaseUrl = String(
    env.SUPABASE_URL ||
      process.env.SUPABASE_URL ||
      env.VITE_SUPABASE_URL ||
      process.env.VITE_SUPABASE_URL ||
      ""
  ).trim();
  const supabaseKey = String(
    env.SUPABASE_PUBLISHABLE_KEY ||
      env.SUPABASE_ANON_KEY ||
      env.SUPABASE_KEY ||
      process.env.SUPABASE_PUBLISHABLE_KEY ||
      process.env.SUPABASE_ANON_KEY ||
      process.env.SUPABASE_KEY ||
      env.VITE_SUPABASE_PUBLISHABLE_KEY ||
      process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
      ""
  ).trim();

  return {
    url: supabaseUrl,
    key: supabaseKey,
    configured: Boolean(supabaseUrl && supabaseKey),
    crmAccount: String(env.CRM_Account || process.env.CRM_Account || "").trim(),
    crmPwd: String(env.CRM_PWD || process.env.CRM_PWD || "").trim(),
  };
}

let cachedCrmAuth = { cookie: "", token: "" };

function requestCrmHttps({ path: targetPath, method = "GET", headers = {}, body = "" }) {
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        hostname: "103.160.12.43",
        port: 443,
        path: targetPath,
        method,
        headers: {
          host: "103.160.12.43",
          origin: "https://103.160.12.43",
          referer: "https://103.160.12.43/crm-mos/",
          ...headers,
          ...(body ? { "content-length": String(Buffer.byteLength(body)) } : {}),
        },
        rejectUnauthorized: false,
        timeout: 20000,
      },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          resolve({
            status: res.statusCode || 502,
            headers: res.headers,
            text: Buffer.concat(chunks).toString("utf8"),
          });
        });
      }
    );
    req.on("timeout", () => req.destroy(new Error("CRM_TIMEOUT")));
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

async function loginCrmServer(config) {
  if (!config.crmAccount || !config.crmPwd) {
    throw new Error("CRM_ENV_MISSING");
  }
  const payload = JSON.stringify({
    username: config.crmAccount,
    password: config.crmPwd,
  });
  const res = await requestCrmHttps({
    path: "/crm-mos/api.php?r=authn",
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: payload,
  });

  if (res.status < 200 || res.status >= 300) {
    throw new Error(`CRM_AUTH_FAILED_${res.status}`);
  }

  const setCookies = res.headers["set-cookie"];
  if (Array.isArray(setCookies) && setCookies.length > 0) {
    cachedCrmAuth.cookie = setCookies
      .map((c) => c.split(";")[0].trim())
      .filter(Boolean)
      .join("; ");
  }

  try {
    const parsed = JSON.parse(res.text || "{}");
    const token =
      parsed?.token ||
      parsed?.access_token ||
      parsed?.jwt ||
      parsed?.data?.token ||
      "";
    if (token) cachedCrmAuth.token = String(token);
  } catch {
    // Cookie-only auth is fine
  }
}

function extractDocxTags(buffer) {
  try {
    const zip = new PizZip(buffer);
    const doc = new Docxtemplater(zip, {
      paragraphLoop: true,
      linebreaks: true,
      delimiters: { start: "{", end: "}" },
    });
    const fullText = doc.getFullText() || "";
    const matches = fullText.match(/\{([a-zA-Z0-9_.\s-]+)\}/g) || [];
    const seen = new Set();
    for (const m of matches) {
      const key = m.slice(1, -1).trim();
      if (key) seen.add(key);
    }
    return Array.from(seen);
  } catch {
    return [];
  }
}

export async function handleApiRequest(req, res, env = {}, next = null) {
  const config = resolveConfig(env);
  const reqUrl = new URL(req.url || "/", "http://localhost");
  const rawPathname = reqUrl.pathname;
  const pathname = rawPathname.replace(/^\/api(?=\/|$)/, "") || "/";

  if (
    typeof next === "function" &&
    (pathname === "/docx-to-pdf" ||
      pathname === "/ocr-ktp" ||
      pathname === "/ocr" ||
      pathname === "/local-templates" ||
      pathname.startsWith("/local-templates/"))
  ) {
    next();
    return;
  }

  const isLogin = pathname === "/auth/login";
  if (!checkRateLimit(req, res, isLogin ? "login" : "api", isLogin ? 15 : 120)) {
    sendJson(res, 429, { error: "Terlalu banyak permintaan. Coba lagi sebentar." });
    return;
  }

  if (!config.configured) {
    if (pathname === "/auth/session" && req.method === "GET") {
      sendJson(res, 200, {
        authenticated: false,
        cloudConfigured: false,
        missingEnv: [
          !config.url ? "SUPABASE_URL" : null,
          !config.key ? "SUPABASE_PUBLISHABLE_KEY" : null,
        ].filter(Boolean),
      });
      return;
    }
    sendJson(res, 503, { error: "Layanan backend belum dikonfigurasi." });
    return;
  }

  try {
      // --- AUTH ROUTES ---
      if (pathname === "/auth/session" && req.method === "GET") {
        const ctx = await resolveSession(req, res, config);
        if (!ctx?.user) {
          sendJson(res, 200, { authenticated: false, cloudConfigured: true });
          return;
        }
        sendJson(res, 200, {
          authenticated: true,
          cloudConfigured: true,
          user: { id: ctx.user.id, email: ctx.user.email },
          profile: ctx.profile,
        });
        return;
      }

      if (pathname === "/auth/login" && req.method === "POST") {
        const body = await readJsonBody(req, 32 * 1024);
        const rawIdentifier = String(body?.identifier || body?.email || "")
          .trim()
          .toLowerCase();
        const password = String(body?.password || "");

        if (!rawIdentifier || !password) {
          sendJson(res, 400, { error: "Email/username dan password wajib diisi." });
          return;
        }

        const client = createAnonClient(config);
        let loginEmail = rawIdentifier;
        if (!rawIdentifier.includes("@")) {
          const { data: resolvedEmail } = await client.rpc("resolve_login_email", {
            p_identifier: rawIdentifier,
          });
          loginEmail =
            typeof resolvedEmail === "string" && resolvedEmail.includes("@")
              ? resolvedEmail
              : `${rawIdentifier}@mosamplas.local`;
        }

        const { data, error } = await client.auth.signInWithPassword({
          email: loginEmail,
          password,
        });

        if (error || !data?.session || !data?.user) {
          sendJson(res, 401, { error: "Email/username atau password salah." });
          return;
        }

        const authed = createAuthedClient(config, data.session.access_token);
        const { data: profile, error: profileErr } = await authed
          .from("profiles")
          .select(`${PROFILE_COLS}, is_active`)
          .eq("id", data.user.id)
          .maybeSingle();

        if (profileErr || !profile || !VALID_ROLES.has(profile.role)) {
          sendJson(res, 403, {
            error: "Profil belum memiliki role yang valid. Hubungi administrator.",
          });
          return;
        }

        if (profile.is_active === false) {
          sendJson(res, 403, {
            error: "Akun Anda dinonaktifkan. Hubungi administrator.",
          });
          return;
        }

        await authed
          .from("profiles")
          .update({ last_login_at: new Date().toISOString() })
          .eq("id", data.user.id);

        setSessionCookies(res, data.session);
        sendJson(res, 200, {
          authenticated: true,
          cloudConfigured: true,
          user: { id: data.user.id, email: data.user.email },
          profile,
        });
        return;
      }

      if (pathname === "/auth/logout" && req.method === "POST") {
        clearSessionCookies(res);
        sendJson(res, 200, { ok: true });
        return;
      }

      // Semua route di bawah wajib terautentikasi
      const ctx = await requireAuth(req, res, config);
      if (!ctx) return;

      // --- CRM SO VALIDATION (Server-side dengan CRM_Account & CRM_PWD) ---
      if (pathname === "/crm/so-validation" && req.method === "GET") {
        const soNumber = String(reqUrl.searchParams.get("soNumber") || "")
          .trim()
          .toUpperCase();
        if (!soNumber.startsWith("AM") || soNumber.length < 3) {
          sendJson(res, 400, {
            error: "Kode SPK wajib diawali 'AM' (contoh: AM260349).",
          });
          return;
        }
        if (!config.crmAccount || !config.crmPwd) {
          sendJson(res, 503, {
            error: "Kredensial CRM_Account / CRM_PWD belum dikonfigurasi di server.",
          });
          return;
        }

        const pParam = encodeURIComponent(
          JSON.stringify({ datasource: "MEDAN", soNumber })
        );
        const crmPath = `/crm-mos/api.php?r=so-validations&p=${pParam}`;

        const callSoValidation = () =>
          requestCrmHttps({
            path: crmPath,
            method: "GET",
            headers: {
              Accept: "application/json",
              ...(cachedCrmAuth.cookie ? { Cookie: cachedCrmAuth.cookie } : {}),
              ...(cachedCrmAuth.token
                ? { Authorization: `Bearer ${cachedCrmAuth.token}` }
                : {}),
            },
          });

        if (!cachedCrmAuth.cookie && !cachedCrmAuth.token) {
          await loginCrmServer(config);
        }

        let crmRes = await callSoValidation();
        let parsed = null;
        try {
          parsed = JSON.parse(crmRes.text || "{}");
        } catch {
          parsed = null;
        }

        if (
          crmRes.status === 401 ||
          crmRes.status === 403 ||
          !parsed ||
          !Array.isArray(parsed.records)
        ) {
          await loginCrmServer(config);
          crmRes = await callSoValidation();
          try {
            parsed = JSON.parse(crmRes.text || "{}");
          } catch {
            parsed = null;
          }
        }

        if (crmRes.status < 200 || crmRes.status >= 300 || !parsed) {
          sendJson(res, 502, {
            error: "Gagal mengambil data CRM dari server MOS.",
          });
          return;
        }

        const records = Array.isArray(parsed.records) ? parsed.records : [];
        if (records.length === 0) {
          sendJson(res, 404, {
            error: `Data CRM untuk SPK ${soNumber} tidak ditemukan.`,
          });
          return;
        }

        sendJson(res, 200, { soNumber, record: records[0] });
        return;
      }

      // --- RAPID OCR PROXY (untuk Vercel -> RapidOCR service eksternal gratis) ---
      if (pathname === "/ocr-ktp" && req.method === "POST") {
        const rapidUrl = String(
          env.RAPID_OCR_URL || process.env.RAPID_OCR_URL || ""
        )
          .trim()
          .replace(/\/+$/, "");

        if (!rapidUrl) {
          sendJson(res, 200, { available: false, lines: [], rawText: "" });
          return;
        }

        const body = await readJsonBody(req, 10 * 1024 * 1024);
        const rapidSecret = String(
          env.RAPID_OCR_SECRET || process.env.RAPID_OCR_SECRET || ""
        ).trim();

        const upstream = await fetch(`${rapidUrl}/ocr`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(rapidSecret ? { "X-OCR-Secret": rapidSecret } : {}),
          },
          body: JSON.stringify({ base64: String(body?.base64 || "") }),
        });

        if (!upstream.ok) {
          sendJson(res, 200, { available: false, lines: [], rawText: "" });
          return;
        }

        const data = await upstream.json();
        sendJson(res, 200, {
          available: true,
          lines: Array.isArray(data?.lines) ? data.lines : [],
          rawText: String(data?.rawText || ""),
        });
        return;
      }

      // --- LOCAL TEMPLATES (untuk Vercel & list template) ---
      if (pathname === "/local-templates" && req.method === "GET") {
        const publicDir = path.join(process.cwd(), "public", "templates");
        const rootDir = path.join(process.cwd(), "templates");
        const targetDir = fs.existsSync(publicDir)
          ? publicDir
          : fs.existsSync(rootDir)
            ? rootDir
            : null;

        if (!targetDir) {
          sendJson(res, 200, { items: [] });
          return;
        }

        const files = fs
          .readdirSync(targetDir)
          .filter((f) => f.toLowerCase().endsWith(".docx"));

        const items = files.map((fileName, idx) => {
          const fullPath = path.join(targetDir, fileName);
          let tags = [];
          try {
            tags = extractDocxTags(fs.readFileSync(fullPath));
          } catch {
            tags = [];
          }
          const stat = fs.statSync(fullPath);
          return {
            no: String(idx + 1),
            fileName,
            name: fileName.replace(/\.docx$/i, ""),
            tags,
            size: stat.size,
          };
        });

        sendJson(res, 200, { items });
        return;
      }

      if (
        pathname === "/local-templates/delete" &&
        req.method === "POST"
      ) {
        if (["sales", "sales_manager"].includes(ctx.profile.role)) {
          sendJson(res, 403, {
            error: "Sales dan SPV tidak memiliki izin menghapus template.",
          });
          return;
        }
        sendJson(res, 400, {
          error:
            "Hapus template langsung hanya tersedia di mode lokal (npm run dev). Untuk Vercel, hapus di lokal lalu push folder public/templates ke GitHub.",
        });
        return;
      }

      if (pathname === "/local-templates/upload" && req.method === "POST") {
        sendJson(res, 400, {
          error:
            "Upload template langsung hanya tersedia di mode lokal (npm run dev). Untuk Vercel, upload di lokal lalu push folder public/templates ke GitHub.",
        });
        return;
      }

      // --- CUSTOMERS ---
      if (pathname === "/customers" && req.method === "GET") {
        const limit = parseLimit(reqUrl.searchParams.get("limit"), MAX_LIMIT);
        const offset = parseOffset(reqUrl.searchParams.get("offset"));
        let { data, error } = await ctx.supabase
          .from("customers")
          .select(`${CUSTOMER_COLS_EXT}, vehicles(${VEHICLE_COLS}), payments(${PAYMENT_COLS})`)
          .order("created_at", { ascending: false })
          .range(offset, offset + limit - 1);

        if (error && isMissingDocFieldsColumnError(error)) {
          const fallback = await ctx.supabase
            .from("customers")
            .select(`${CUSTOMER_COLS}, vehicles(${VEHICLE_COLS}), payments(${PAYMENT_COLS})`)
            .order("created_at", { ascending: false })
            .range(offset, offset + limit - 1);
          data = fallback.data;
          error = fallback.error;
        }

        if (error) throw error;
        sendJson(res, 200, {
          items: (data || []).map(normalizeCustomerRow),
        });
        return;
      }

      if (pathname === "/customers" && req.method === "POST") {
        const body = await readJsonBody(req);
        if (!String(body?.full_name || "").trim()) {
          sendJson(res, 400, { error: "Nama pelanggan wajib diisi." });
          return;
        }

        const basePayload = {
          full_name: String(body.full_name).trim(),
          nik: body.nik || null,
          birth_place: body.birth_place || null,
          birth_date: body.birth_date || null,
          occupation: body.occupation || null,
          address: body.address || null,
          phone: body.phone || null,
          email: body.email || null,
          sales_name: body.sales_name || ctx.profile.full_name || null,
          created_by: ctx.user.id,
        };
        const extPayload = {
          ...basePayload,
          doc_fields: body.doc_fields && typeof body.doc_fields === "object" ? body.doc_fields : {},
        };

        let { data: customer, error } = await ctx.supabase
          .from("customers")
          .insert(extPayload)
          .select(CUSTOMER_COLS_EXT)
          .single();

        if (error && isMissingDocFieldsColumnError(error)) {
          const fallback = await ctx.supabase
            .from("customers")
            .insert(basePayload)
            .select(CUSTOMER_COLS)
            .single();
          customer = fallback.data;
          error = fallback.error;
        }

        if (error) throw error;
        await upsertRelated(ctx.supabase, "vehicles", customer.id, body.vehicle, VEHICLE_ALLOWED);
        await upsertRelated(ctx.supabase, "payments", customer.id, body.payment, PAYMENT_ALLOWED);

        sendJson(res, 201, {
          item: {
            ...customer,
            doc_fields: customer.doc_fields || extPayload.doc_fields || {},
            vehicle: body.vehicle || {},
            payment: body.payment || {},
          },
        });
        return;
      }

      const customerMatch = pathname.match(/^\/customers\/([^/]+)$/);
      if (customerMatch) {
        const customerId = customerMatch[1];
        if (!isUuid(customerId)) {
          sendJson(res, 400, { error: "ID pelanggan tidak valid." });
          return;
        }

        if (req.method === "PUT") {
          const body = await readJsonBody(req);
          if (!String(body?.full_name || "").trim()) {
            sendJson(res, 400, { error: "Nama pelanggan wajib diisi." });
            return;
          }
          const basePayload = {
            full_name: String(body.full_name).trim(),
            nik: body.nik || null,
            birth_place: body.birth_place || null,
            birth_date: body.birth_date || null,
            occupation: body.occupation || null,
            address: body.address || null,
            phone: body.phone || null,
            email: body.email || null,
            sales_name: body.sales_name || null,
          };
          const extPayload = {
            ...basePayload,
            ...(body.doc_fields && typeof body.doc_fields === "object"
              ? { doc_fields: body.doc_fields }
              : {}),
          };

          let { data: customer, error } = await ctx.supabase
            .from("customers")
            .update(extPayload)
            .eq("id", customerId)
            .select(CUSTOMER_COLS_EXT)
            .maybeSingle();

          if (error && isMissingDocFieldsColumnError(error)) {
            const fallback = await ctx.supabase
              .from("customers")
              .update(basePayload)
              .eq("id", customerId)
              .select(CUSTOMER_COLS)
              .maybeSingle();
            customer = fallback.data;
            error = fallback.error;
          }

          if (error) throw error;
          if (!customer) {
            sendJson(res, 404, { error: "Data pelanggan tidak ditemukan atau akses ditolak." });
            return;
          }

          await upsertRelated(ctx.supabase, "vehicles", customer.id, body.vehicle, VEHICLE_ALLOWED);
          await upsertRelated(ctx.supabase, "payments", customer.id, body.payment, PAYMENT_ALLOWED);
          sendJson(res, 200, {
            item: {
              ...customer,
              doc_fields: customer.doc_fields || extPayload.doc_fields || {},
              vehicle: body.vehicle || {},
              payment: body.payment || {},
            },
          });
          return;
        }

        if (req.method === "DELETE") {
          const { data, error } = await ctx.supabase
            .from("customers")
            .delete()
            .eq("id", customerId)
            .select("id");

          if (error) throw error;
          if (!data?.length) {
            sendJson(res, 404, {
              error: "Data tidak terhapus atau Anda tidak memiliki izin.",
            });
            return;
          }
          sendJson(res, 200, { deletedId: data[0].id });
          return;
        }
      }

      // --- MOS DOCUMENTS ---
      if (pathname === "/mos-documents" && req.method === "GET") {
        const limit = parseLimit(reqUrl.searchParams.get("limit"), MAX_LIMIT);
        const offset = parseOffset(reqUrl.searchParams.get("offset"));
        const { data, error } = await ctx.supabase
          .from("mos_generated_documents")
          .select(MOS_DOC_COLS)
          .order("created_at", { ascending: false })
          .range(offset, offset + limit - 1);

        if (error) throw error;
        sendJson(res, 200, { items: data || [] });
        return;
      }

      if (pathname === "/mos-documents" && req.method === "POST") {
        const body = await readJsonBody(req);
        const hasTemplateId =
          body?.mos_template_id !== undefined &&
          body?.mos_template_id !== null &&
          body?.mos_template_id !== "" &&
          Number.isFinite(Number(body.mos_template_id));
        if (!hasTemplateId || !body?.template_name || !body?.applicant_name) {
          sendJson(res, 400, { error: "Data dokumen MOS tidak lengkap." });
          return;
        }

        let targetId = isUuid(body.id) ? body.id : null;
        const spkNo = body.spk_no ? String(body.spk_no).trim() : null;

        if (!targetId && spkNo) {
          const { data: existing } = await ctx.supabase
            .from("mos_generated_documents")
            .select("id")
            .eq("mos_template_id", body.mos_template_id)
            .eq("spk_no", spkNo)
            .limit(1);
          if (existing?.length) {
            targetId = existing[0].id;
          }
        }

        const nextFormValues = { ...(body.form_values || {}) };
        if (body.local_file_name) {
          nextFormValues._local_file_name = body.local_file_name;
        }

        const rowPayload = {
          mos_template_id: Number(body.mos_template_id),
          template_name: String(body.template_name),
          applicant_name: String(body.applicant_name),
          spk_no: spkNo,
          vehicle_info: body.vehicle_info || null,
          sales_name: body.sales_name || ctx.profile.full_name || null,
          form_values: nextFormValues,
          form_fields: Array.isArray(body.form_fields) ? body.form_fields : [],
          updated_at: new Date().toISOString(),
        };

        if (targetId) {
          const { data, error } = await ctx.supabase
            .from("mos_generated_documents")
            .update(rowPayload)
            .eq("id", targetId)
            .select(MOS_DOC_COLS)
            .maybeSingle();

          if (error) throw error;
          if (!data) {
            sendJson(res, 403, { error: "Tidak memiliki izin mengubah dokumen ini." });
            return;
          }
          sendJson(res, 200, { item: data });
          return;
        }

        const { data, error } = await ctx.supabase
          .from("mos_generated_documents")
          .insert({
            ...rowPayload,
            created_by: ctx.user.id,
          })
          .select(MOS_DOC_COLS)
          .single();

        if (error) throw error;
        sendJson(res, 201, { item: data });
        return;
      }

      const mosDocMatch = pathname.match(/^\/mos-documents\/([^/]+)$/);
      if (mosDocMatch && req.method === "DELETE") {
        const docId = mosDocMatch[1];
        if (!isUuid(docId)) {
          sendJson(res, 400, { error: "ID dokumen tidak valid." });
          return;
        }
        const { error } = await ctx.supabase
          .from("mos_generated_documents")
          .delete()
          .eq("id", docId);
        if (error) throw error;
        sendJson(res, 200, { ok: true });
        return;
      }

      // --- ACTIVITY LOGS ---
      if (pathname === "/activity-logs" && req.method === "GET") {
        const limit = parseLimit(reqUrl.searchParams.get("limit"), MAX_LIMIT);
        const { data, error } = await ctx.supabase
          .from("sales_activity_logs")
          .select(ACTIVITY_COLS)
          .order("created_at", { ascending: false })
          .limit(limit);

        if (error) throw error;
        sendJson(res, 200, { items: data || [] });
        return;
      }

      if (pathname === "/activity-logs" && req.method === "POST") {
        const body = await readJsonBody(req);
        if (!body?.action) {
          sendJson(res, 400, { error: "Aksi aktivitas wajib diisi." });
          return;
        }

        const { error } = await ctx.supabase.from("sales_activity_logs").insert({
          user_id: ctx.user.id,
          user_name: ctx.profile.full_name || body.user_name || null,
          spv_id: ctx.profile.reports_to || body.spv_id || null,
          action: String(body.action),
          template_name: body.template_name || null,
          applicant_name: body.applicant_name || null,
          spk_no: body.spk_no || null,
          details: body.details && typeof body.details === "object" ? body.details : {},
        });

        if (error) throw error;
        sendJson(res, 201, { ok: true });
        return;
      }

      // --- TEAM MEMBERS (for TeamActivityPage) ---
      if (pathname === "/team-members" && req.method === "GET") {
        const { data, error } = await ctx.supabase
          .from("profiles")
          .select(PROFILE_COLS)
          .order("full_name", { ascending: true })
          .limit(MAX_LIMIT);

        if (error) throw error;
        sendJson(res, 200, { items: data || [] });
        return;
      }

      // --- USER MANAGEMENT ---
      if (pathname === "/users" && req.method === "GET") {
        if (!["admin", "manager", "sales_manager"].includes(ctx.profile.role)) {
          sendJson(res, 403, { error: "Akses ditolak." });
          return;
        }
        const { data, error } = await ctx.supabase.rpc("admin_list_users");
        if (error) throw error;
        sendJson(res, 200, { users: Array.isArray(data) ? data : [] });
        return;
      }

      if (pathname === "/users" && req.method === "POST") {
        if (!["admin", "manager", "sales_manager"].includes(ctx.profile.role)) {
          sendJson(res, 403, { error: "Akses ditolak." });
          return;
        }
        const body = await readJsonBody(req);
        const { data, error } = await ctx.supabase.rpc("admin_create_user", {
          p_email: String(body?.email || ""),
          p_password: String(body?.password || ""),
          p_full_name: String(body?.full_name || ""),
          p_role: String(body?.role || ""),
          p_reports_to: body?.reports_to || null,
          p_username: body?.username ? String(body.username) : null,
          p_initials: body?.initials ? String(body.initials) : null,
          p_dms_sales_code: body?.dms_sales_code ? String(body.dms_sales_code) : null,
          p_phone: body?.phone ? String(body.phone) : null,
          p_is_active: body?.is_active !== false,
        });
        if (error) {
          sendJson(res, 400, { error: error.message || "Gagal membuat akun pengguna." });
          return;
        }
        sendJson(res, 201, data || { ok: true });
        return;
      }

      if (pathname === "/users/import" && req.method === "POST") {
        if (!["admin", "manager", "sales_manager"].includes(ctx.profile.role)) {
          sendJson(res, 403, { error: "Akses ditolak." });
          return;
        }
        const body = await readJsonBody(req);
        const rows = Array.isArray(body?.rows) ? body.rows.slice(0, 100) : [];
        if (rows.length === 0) {
          sendJson(res, 400, { error: "Tidak ada baris data pengguna untuk diimpor." });
          return;
        }

        const { data: existingList } = await ctx.supabase.rpc("admin_list_users");
        const existingUsers = Array.isArray(existingList) ? existingList : [];
        const supervisorLookup = new Map();
        for (const u of existingUsers) {
          for (const key of [u.full_name, u.username, u.initials, u.email]) {
            const norm = String(key || "").trim().toLowerCase();
            if (norm) supervisorLookup.set(norm, u.id);
          }
        }

        const mapImportedRole = (raw) => {
          const val = String(raw || "").trim().toLowerCase();
          if (val === "admin" || val === "administrator") return "admin";
          if (val === "manager") return "manager";
          if (val === "spv" || val === "supervisor" || val === "sales_manager" || val === "sales manager") return "sales_manager";
          if (val === "sales_admin" || val === "sales admin") return "sales_admin";
          return "sales";
        };

        let importedCount = 0;
        const errors = [];

        for (let i = 0; i < rows.length; i += 1) {
          const r = rows[i] || {};
          const fullName = String(r.full_name || "").trim();
          const username = String(r.username || "").trim();
          const email = String(r.email || "").trim() || (username ? `${username}@mosamplas.local` : "");
          const password = String(r.password || "CheryMos123!");
          const role = mapImportedRole(r.role);
          const atasanKey = String(r.supervisor || r.reports_to || "").trim().toLowerCase();
          const reportsTo =
            role === "sales"
              ? ctx.profile.role === "sales_manager"
                ? ctx.user.id
                : supervisorLookup.get(atasanKey) || null
              : null;
          const activeRaw = String(r.is_active ?? "Ya").trim().toLowerCase();
          const isActive = !["tidak", "no", "false", "0", "nonaktif"].includes(activeRaw);

          const { data: created, error: createErr } = await ctx.supabase.rpc(
            "admin_create_user",
            {
              p_email: email,
              p_password: password,
              p_full_name: fullName,
              p_role: role,
              p_reports_to: reportsTo,
              p_username: username || null,
              p_initials: r.initials ? String(r.initials).trim() : null,
              p_dms_sales_code: r.dms_sales_code ? String(r.dms_sales_code).trim() : null,
              p_phone: r.phone ? String(r.phone).trim() : null,
              p_is_active: isActive,
            }
          );

          if (createErr) {
            errors.push(`Baris ${i + 1} (${fullName || email}): ${createErr.message}`);
          } else {
            importedCount += 1;
            const createdUser = created?.user;
            if (createdUser?.id) {
              for (const k of [createdUser.full_name, createdUser.username, createdUser.initials, createdUser.email]) {
                const norm = String(k || "").trim().toLowerCase();
                if (norm) supervisorLookup.set(norm, createdUser.id);
              }
            }
          }
        }

        sendJson(res, 200, {
          importedCount,
          failedCount: errors.length,
          errors: errors.slice(0, 20),
        });
        return;
      }

      sendJson(res, 404, { error: "Endpoint tidak ditemukan." });
    } catch (err) {
      const code = err?.message;
      if (code === "PAYLOAD_TOO_LARGE") {
        sendJson(res, 413, { error: "Ukuran payload terlalu besar." });
        return;
      }
      if (code === "INVALID_JSON") {
        sendJson(res, 400, { error: "Format JSON tidak valid." });
        return;
      }
    console.error("[API Proxy Error]", err?.code || "", err?.message || err);
    sendJson(res, 500, { error: "Terjadi kesalahan pada server." });
  }
}

export function registerApiMiddleware(middlewares, env = {}) {
  middlewares.use("/api", (req, res, next) => {
    handleApiRequest(req, res, env, next);
  });
}
