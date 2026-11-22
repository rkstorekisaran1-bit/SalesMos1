import React, { useEffect, useState } from "react";
import { supabase, isCloudConfigured } from "./lib/supabase.js";

function AuthGate({ children }) {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loginLoading, setLoginLoading] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  // Memeriksa sesi pengguna
  useEffect(() => {
    if (!isCloudConfigured || !supabase) {
      setLoading(false);
      return;
    }

    let active = true;

    async function checkSession() {
      const { data, error } = await supabase.auth.getSession();

      if (!active) return;

      if (error) {
        setError(error.message);
      }

      setSession(data?.session ?? null);
      setLoading(false);
    }

    checkSession();

    const { data: authListener } =
      supabase.auth.onAuthStateChange((event, newSession) => {
        if (!active) return;

        setSession(newSession);

        if (!newSession) {
          setProfile(null);
        }

        setError("");
      });

    return () => {
      active = false;
      authListener.subscription.unsubscribe();
    };
  }, []);

  // Membaca profil pengguna
  useEffect(() => {
    if (!session?.user?.id || !supabase) {
      setProfile(null);
      return;
    }

    let active = true;

    async function getProfile() {
      setLoading(true);

      const { data, error } = await supabase
        .from("profiles")
        .select("id, full_name, role")
        .eq("id", session.user.id)
        .maybeSingle();

      if (!active) return;

      if (error) {
        setError("Gagal membaca profil: " + error.message);
        setProfile(null);
      } else {
        setProfile(data);
        setError("");
      }

      setLoading(false);
    }

    getProfile();

    return () => {
      active = false;
    };
  }, [session]);

  // Login
  async function handleLogin(event) {
    event.preventDefault();
    setError("");

    if (!supabase) {
      setError("Koneksi Supabase belum tersedia.");
      return;
    }

    setLoginLoading(true);

    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password: password
      });

      if (error) {
        setError("Login gagal: " + error.message);
      }
    } catch (err) {
      setError("Terjadi kesalahan: " + err.message);
    }

    setLoginLoading(false);
  }

  // Logout
  async function handleLogout() {
    const { error } = await supabase.auth.signOut();

    if (error) {
      setError("Logout gagal: " + error.message);
    }

    setSession(null);
    setProfile(null);
    setPassword("");
  }

  const pageStyle = {
    minHeight: "100vh",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background: "#101820",
    padding: "24px",
    fontFamily: "Arial, sans-serif"
  };

  const cardStyle = {
    width: "100%",
    maxWidth: "420px",
    background: "#ffffff",
    borderRadius: "14px",
    padding: "36px",
    boxShadow: "0 15px 45px rgba(0,0,0,0.3)",
    boxSizing: "border-box"
  };

  const inputStyle = {
    width: "100%",
    padding: "13px",
    marginTop: "8px",
    marginBottom: "18px",
    border: "1px solid #ccc",
    borderRadius: "7px",
    boxSizing: "border-box",
    fontSize: "15px"
  };

  const buttonStyle = {
    width: "100%",
    padding: "14px",
    background: "#c51f32",
    color: "#fff",
    border: "none",
    borderRadius: "7px",
    fontSize: "15px",
    fontWeight: "bold",
    cursor: "pointer"
  };

  // Database belum dikonfigurasi
  if (!isCloudConfigured || !supabase) {
    return (
      <div style={pageStyle}>
        <div style={cardStyle}>
          <h2>CHERY SALES ADMIN</h2>
          <p>PT Medan Oriental Stars | Amplas</p>
          <p style={{ color: "#b00020" }}>
            Koneksi Supabase belum dikonfigurasi.
            Periksa file .env.
          </p>
        </div>
      </div>
    );
  }

  // Memuat sesi atau profil
  if (loading) {
    return (
      <div style={pageStyle}>
        <p style={{ color: "#ffffff" }}>Memeriksa akun...</p>
      </div>
    );
  }

  // Halaman login
  if (!session) {
    return (
      <div style={pageStyle}>
        <div style={cardStyle}>
          <div style={{ textAlign: "center", marginBottom: "28px" }}>
            <h2>CHERY SALES ADMIN</h2>
            <p style={{ color: "#666", fontSize: "13px" }}>
              PT Medan Oriental Stars | Amplas
            </p>
            <div
              style={{
                width: "55px",
                height: "4px",
                background: "#c51f32",
                margin: "20px auto",
                borderRadius: "5px"
              }}
            />
          </div>

          <h3>Login Administrator</h3>
          <p style={{ color: "#666", fontSize: "14px" }}>
            Silakan masuk menggunakan akun yang terdaftar.
          </p>

          {error && (
            <div
              style={{
                background: "#ffe8e8",
                color: "#a00000",
                padding: "12px",
                borderRadius: "7px",
                marginBottom: "16px",
                fontSize: "13px"
              }}
            >
              {error}
            </div>
          )}

          <form onSubmit={handleLogin}>
            <label>Email</label>
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="Masukkan email"
              required
              style={inputStyle}
            />

            <label>Password</label>
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Masukkan password"
              required
              style={inputStyle}
            />

            <button
              type="submit"
              disabled={loginLoading}
              style={{
                ...buttonStyle,
                opacity: loginLoading ? 0.7 : 1
              }}
            >
              {loginLoading ? "MEMPROSES..." : "MASUK"}
            </button>
          </form>

          <p
            style={{
              textAlign: "center",
              color: "#888",
              fontSize: "12px",
              marginTop: "25px"
            }}
          >
            Chery Sales Administration System
          </p>
        </div>
      </div>
    );
  }

  // Profil tidak ditemukan atau gagal dibaca
  if (!profile) {
    return (
      <div style={pageStyle}>
        <div style={cardStyle}>
          <h3>Profil belum dapat diakses</h3>
          <p>Akun berhasil login, tetapi profil belum tersedia.</p>

          {error && (
            <p style={{ color: "#b00020" }}>{error}</p>
          )}

          <button onClick={handleLogout} style={buttonStyle}>
            KELUAR
          </button>
        </div>
      </div>
    );
  }

  // Hak akses admin
  if (profile.role !== "admin") {
    return (
      <div style={pageStyle}>
        <div style={cardStyle}>
          <h3>Akses Ditolak</h3>
          <p>Akun Anda belum memiliki hak akses administrator.</p>

          <button onClick={handleLogout} style={buttonStyle}>
            KELUAR
          </button>
        </div>
      </div>
    );
  }

  // Dashboard administrator
  return (
    <>
      <div
        style={{
          background: "#17232d",
          color: "#ffffff",
          padding: "10px 20px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "12px",
          flexWrap: "wrap",
          fontSize: "13px"
        }}
      >
        <span>
          Administrator: {profile.full_name || session.user.email}
        </span>

        <button
          onClick={handleLogout}
          style={{
            background: "#c51f32",
            color: "#ffffff",
            border: "none",
            padding: "8px 16px",
            borderRadius: "5px",
            cursor: "pointer"
          }}
        >
          Logout
        </button>
      </div>

      {children}
    </>
  );
}

export default AuthGate;