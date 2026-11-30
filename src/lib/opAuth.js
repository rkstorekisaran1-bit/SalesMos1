const OP_CREDS_PREFIX = "csa_op_creds_v1_";
const OP_CITY_PREFIX = "csa_op_city_v1_";

const LOCK_PATTERNS = [
  "supervisor anda belum menginput aktivitas harian",
  "jumlah aktivitas anda tidak mencukupi",
  "tidak dapat melakukan login",
  "hubungi supervisor",
  "hubungi manager",
];

const SESSION_TIMEOUT_PATTERNS = [
  "session timed out",
  "logged off automatically",
  "sign in again",
];

export function isLockAlertMessage(text = "") {
  const lower = text.toLowerCase();
  return LOCK_PATTERNS.some((pattern) => lower.includes(pattern));
}

export function isSessionTimeoutMessage(text = "") {
  const lower = text.toLowerCase();
  return SESSION_TIMEOUT_PATTERNS.some((pattern) => lower.includes(pattern));
}

export function extractScriptAlerts(html) {
  const alerts = [];
  const regex = /alert\((['"])([\s\S]*?)\1\)/gi;
  let match;
  while ((match = regex.exec(html)) !== null) {
    if (match[2]) alerts.push(match[2].trim());
  }
  return alerts;
}

export function getSavedOpCredentials(userId) {
  if (!userId) return { username: "", password: "" };
  try {
    const raw = localStorage.getItem(`${OP_CREDS_PREFIX}${userId}`);
    if (!raw) return { username: "", password: "" };
    const parsed = JSON.parse(raw);
    return {
      username: parsed?.username || "",
      password: parsed?.password || "",
    };
  } catch {
    return { username: "", password: "" };
  }
}

export function saveOpCredentials(userId, { username, password }) {
  if (!userId) return;
  localStorage.setItem(
    `${OP_CREDS_PREFIX}${userId}`,
    JSON.stringify({
      username: (username || "").trim(),
      password: password || "",
    })
  );
}

export function clearOpCredentials(userId) {
  if (!userId) return;
  localStorage.removeItem(`${OP_CREDS_PREFIX}${userId}`);
}

export function getSavedDefaultCity(userId) {
  if (!userId) return "Medan";
  return localStorage.getItem(`${OP_CITY_PREFIX}${userId}`) || "Medan";
}

export function saveDefaultCity(userId, city) {
  if (!userId) return;
  localStorage.setItem(`${OP_CITY_PREFIX}${userId}`, (city || "").trim());
}

export async function loginToMos(username, password) {
  if (!username?.trim() || !password) {
    return { ok: false, error: "Username dan password OP belum diisi." };
  }

  await fetch("/mos-proxy/reset-session", { credentials: "include" }).catch(() => {});
  await fetch("/mos-proxy/login.php", { method: "GET", credentials: "include" });

  const body = new URLSearchParams({
    txt_username: username.trim(),
    txt_password: password,
    cmd_login: "Log In",
  });

  const response = await fetch("/mos-proxy/login.php", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    credentials: "include",
    body: body.toString(),
  });

  const html = await response.text();
  const alerts = extractScriptAlerts(html);
  const isShortAlertOnlyPage = html.trim().length < 600;
  const stillOnLoginForm =
    /name=["']txt_username["']/i.test(html) &&
    /name=["']cmd_login["']/i.test(html);
  const lockAlert = alerts.find((msg) => isLockAlertMessage(msg));

  if ((isShortAlertOnlyPage || stillOnLoginForm) && (lockAlert || isLockAlertMessage(html))) {
    return {
      ok: false,
      locked: true,
      error:
        lockAlert ||
        "Aktivitas harian belum mencukupi / belum diinput. Silahkan hubungi SPV atau Manager Anda.",
    };
  }

  if ((isShortAlertOnlyPage || stillOnLoginForm) && alerts.length > 0) {
    return { ok: false, error: alerts.join(" ") };
  }

  if (!response.ok) {
    return { ok: false, error: `Server OP mengembalikan status ${response.status}.` };
  }

  if (stillOnLoginForm) {
    return {
      ok: false,
      error: "Login OP gagal. Periksa kembali username dan password OP.",
    };
  }

  return { ok: true };
}
