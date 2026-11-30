// Akun bawaan/hardcode sudah dinonaktifkan; seluruh autentikasi menggunakan Supabase Auth & tabel public.profiles.

export function getLocalUsersRaw() {
  return [];
}

export function getLocalUsers() {
  return [];
}

export function createLocalUser() {
  throw new Error("Pembuatan user lokal dinonaktifkan. Gunakan Supabase.");
}

export function authenticateLocalUser() {
  return null;
}

export function getLocalSession() {
  return null;
}

export function setLocalSession() {}

export function clearLocalSession() {
  try {
    localStorage.removeItem("csa_local_session_v1");
  } catch {
    // Ignore
  }
}

export function isLocalSession() {
  return false;
}
