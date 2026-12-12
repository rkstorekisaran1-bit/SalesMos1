import React, { useEffect, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { apiRequest, setCloudConfigured } from "./lib/apiClient.js";

const roles = {
  admin: "Administrator",
  manager: "Manager",
  sales_manager: "SPV / Supervisor",
  sales_admin: "Sales Admin",
  sales: "Sales Consultant"
};

export default function AuthGate({ children }) {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [cloudReady, setCloudReady] = useState(true);
  const [loading, setLoading] = useState(true);
  const [loginLoading, setLoginLoading] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    try {
      localStorage.removeItem("csa_local_session_v1");
      localStorage.removeItem("csa_local_users_v1");
    } catch {
      // Ignore storage errors
    }

    let active = true;
    apiRequest("/api/auth/session")
      .then((res) => {
        if (!active) return;
        const configured = res?.cloudConfigured !== false;
        setCloudReady(configured);
        setCloudConfigured(configured);
        if (res?.authenticated && res?.user) {
          setSession({ user: res.user });
          setProfile(res.profile || null);
        } else {
          setSession(null);
          setProfile(null);
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(err.message || "Gagal memeriksa sesi login.");
        setSession(null);
        setProfile(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  async function handleLogin(event) {
    event.preventDefault();
    setError("");
    const rawIdentifier = email.trim().toLowerCase();
    if (!rawIdentifier) {
      setError("Masukkan email atau username.");
      return;
    }

    setLoginLoading(true);
    try {
      const res = await apiRequest("/api/auth/login", {
        method: "POST",
        body: { identifier: rawIdentifier, password },
      });
      setSession({ user: res.user });
      setProfile(res.profile || null);
      setPassword("");
    } catch (loginErr) {
      setError(loginErr.message || "Login gagal.");
    } finally {
      setLoginLoading(false);
    }
  }

  async function handleLogout() {
    try {
      await apiRequest("/api/auth/logout", { method: "POST" });
    } catch {
      // Ignore logout network errors
    }
    setSession(null);
    setProfile(null);
    setPassword("");
  }

  const page = { minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#101820", padding: 24, fontFamily: "Arial,sans-serif" };
  const card = { width: "100%", maxWidth: 420, background: "white", borderRadius: 14, padding: 36, boxShadow: "0 15px 45px rgba(0,0,0,.3)", boxSizing: "border-box" };
  const input = { width: "100%", padding: 13, marginTop: 8, marginBottom: 18, border: "1px solid #ccc", borderRadius: 7, boxSizing: "border-box", fontSize: 15 };
  const button = { width: "100%", padding: 14, background: "#c51f32", color: "white", border: 0, borderRadius: 7, fontWeight: "bold", cursor: "pointer" };

  if (!cloudReady) {
    return (
      <div style={page}>
        <div style={card}>
          <h2>CHERY SALES ADMIN</h2>
          <p>PT Medan Oriental Stars | Amplas</p>
          <p style={{ color: "#b00020" }}>
            Koneksi Supabase belum dikonfigurasi. Periksa environment variables.
          </p>
        </div>
      </div>
    );
  }

  if (loading) return <div style={page}><p style={{ color: "white" }}>Memeriksa akun...</p></div>;

  if (!session) {
    return (
      <div style={page}>
        <div style={card}>
          <div style={{ textAlign: "center", marginBottom: 28 }}>
            <h2>CHERY SALES ADMIN</h2>
            <p style={{ color: "#666", fontSize: 13 }}>PT Medan Oriental Stars | Amplas</p>
            <div style={{ width: 55, height: 4, background: "#c51f32", margin: "20px auto", borderRadius: 5 }} />
          </div>
          <h3>Login Pengguna MOS1</h3>
          <p style={{ color: "#666", fontSize: 14 }}>Masuk menggunakan akun yang terdaftar di Supabase.</p>
          {error && (
            <div style={{ background: "#ffe8e8", color: "#a00000", padding: 12, borderRadius: 7, marginBottom: 16, fontSize: 13 }}>
              {typeof error === "string" ? error : error?.message || "Terjadi kesalahan."}
            </div>
          )}
          <form onSubmit={handleLogin}>
            <label>Email / Username</label>
            <input
              type="text"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Masukkan email atau username (mis. alex)"
              autoComplete="username"
              required
              style={input}
            />
            <label>Password</label>
            <div style={{ position: "relative" }}>
              <input
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Masukkan password"
                autoComplete="current-password"
                required
                style={{ ...input, paddingRight: 44 }}
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Sembunyikan password" : "Lihat password"}
                title={showPassword ? "Sembunyikan password" : "Lihat password"}
                style={{
                  position: "absolute",
                  right: 10,
                  top: "50%",
                  transform: "translateY(-62%)",
                  border: 0,
                  background: "transparent",
                  cursor: "pointer",
                  color: "#64748b",
                  padding: 4,
                  display: "inline-flex",
                  alignItems: "center",
                }}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            <button type="submit" disabled={loginLoading} style={{ ...button, opacity: loginLoading ? 0.7 : 1 }}>
              {loginLoading ? "MEMPROSES..." : "MASUK"}
            </button>
          </form>
          <p style={{ textAlign: "center", color: "#888", fontSize: 12, marginTop: 25 }}>
            MOS1 Integrated Management System
          </p>
        </div>
      </div>
    );
  }

  if (!profile) {
    return (
      <div style={page}>
        <div style={card}>
          <h3>Profil pengguna belum tersedia</h3>
          <p>{error || "Akun berhasil login, tetapi belum memiliki profil dan role di tabel profiles."}</p>
          <button onClick={handleLogout} style={button}>KELUAR</button>
        </div>
      </div>
    );
  }

  return React.cloneElement(children, {
    profile,
    session,
    onLogout: handleLogout,
    roleLabel: roles[profile.role],
  });
}
