import React, { useState } from "react";
import {
  Eye,
  EyeOff,
  CheckCircle2,
  AlertTriangle,
  Lock,
  Save,
  PlugZap,
  Trash2,
} from "lucide-react";
import { apiRequest, isApiCloudConfigured } from "./lib/apiClient.js";
import {
  clearOpCredentials,
  getSavedDefaultCity,
  getSavedOpCredentials,
  loginToMos,
  saveDefaultCity,
  saveOpCredentials,
} from "./lib/opAuth.js";
import {
  clearNeoCrmConfig,
  getSavedNeoCrmConfig,
  loginNeoCrm,
  saveNeoCrmConfig,
} from "./lib/neoCrmApi.js";

const roleLabels = {
  admin: "Administrator",
  manager: "Manager",
  sales_manager: "SPV / Supervisor",
  sales_admin: "Sales Admin",
  sales: "Sales Consultant",
};

export default function SettingsPage({
  profile,
  session,
  manager,
  onManagerChange,
  opStatus,
  onOpStatusChange,
}) {
  const userId = profile?.id || session?.user?.id || "default";
  const role = profile?.role || "sales";

  const initialCreds = getSavedOpCredentials(userId);
  const [opUsername, setOpUsername] = useState(initialCreds.username);
  const [opPassword, setOpPassword] = useState(initialCreds.password);
  const [showPassword, setShowPassword] = useState(false);
  const [defaultCity, setDefaultCity] = useState(() => getSavedDefaultCity(userId));

  const [testing, setTesting] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [lockMessage, setLockMessage] = useState("");

  const initialNeo = getSavedNeoCrmConfig(userId);
  const [neoEmail, setNeoEmail] = useState(initialNeo.email);
  const [neoPassword, setNeoPassword] = useState(initialNeo.password);

  // Ganti Password Akun (Semua Role, tanpa password lama)
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPwdForm, setShowPwdForm] = useState(false);
  const [savingPwd, setSavingPwd] = useState(false);

  async function handleChangePassword(e) {
    e.preventDefault();
    setNotice("");
    setError("");
    if (!newPassword || !confirmPassword) {
      setError("Isi password baru dan konfirmasi password baru.");
      return;
    }
    if (newPassword.length < 6) {
      setError("Password baru minimal 6 karakter.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Konfirmasi password baru tidak sama.");
      return;
    }
    setSavingPwd(true);
    try {
      const res = await apiRequest("/api/auth/change-password", {
        method: "POST",
        body: { newPassword },
      });
      setNewPassword("");
      setConfirmPassword("");
      setNotice(res?.message || "Password akun berhasil diperbarui.");
    } catch (err) {
      setError(err?.message || "Gagal mengganti password akun.");
    } finally {
      setSavingPwd(false);
    }
  }
  const [showNeoPassword, setShowNeoPassword] = useState(false);
  const [neoInfo, setNeoInfo] = useState(initialNeo);
  const [testingNeo, setTestingNeo] = useState(false);
  const [neoNotice, setNeoNotice] = useState("");
  const [neoError, setNeoError] = useState("");

  React.useEffect(() => {
    const creds = getSavedOpCredentials(userId);
    setOpUsername(creds.username);
    setOpPassword(creds.password);
    setDefaultCity(getSavedDefaultCity(userId));
    const neo = getSavedNeoCrmConfig(userId);
    setNeoEmail(neo.email);
    setNeoPassword(neo.password);
    setNeoInfo(neo);
  }, [userId]);

  const isAdmin = role === "admin";
  const isManagerOrAdmin = role === "admin" || role === "sales_manager";

  function handleSaveCity(value) {
    setDefaultCity(value);
    saveDefaultCity(userId, value);
  }

  async function handleSaveAndTestOp(event) {
    event.preventDefault();
    setNotice("");
    setError("");
    setLockMessage("");

    if (!opUsername.trim() || !opPassword) {
      setError("Username dan password OP wajib diisi.");
      return;
    }

    saveOpCredentials(userId, { username: opUsername, password: opPassword });
    setTesting(true);

    try {
      const res = await loginToMos(opUsername, opPassword);
      if (res.ok) {
        onOpStatusChange?.({ connected: true, locked: false, message: "Terhubung ke OP" });
        setNotice("Akun OP tersimpan dan berhasil terhubung ke sistem Online Prospecting.");
      } else if (res.locked) {
        onOpStatusChange?.({ connected: false, locked: true, message: res.error });
        setLockMessage(res.error);
      } else {
        onOpStatusChange?.({ connected: false, locked: false, message: res.error });
        setError(res.error || "Gagal terhubung ke OP.");
      }
    } catch (err) {
      const msg =
        "Gagal terhubung ke server OP (103.160.12.43). Pastikan jaringan/VPN kantor aktif. Detail: " +
        (err?.message || "Network error");
      onOpStatusChange?.({ connected: false, locked: false, message: msg });
      setError(msg);
    } finally {
      setTesting(false);
    }
  }

  function handleClearOp() {
    clearOpCredentials(userId);
    setOpUsername("");
    setOpPassword("");
    setNotice("Kredensial OP lokal dihapus.");
    setError("");
    setLockMessage("");
    onOpStatusChange?.({ connected: false, locked: false, message: "Belum diatur" });
  }

  async function handleSaveAndTestNeo(event) {
    event.preventDefault();
    setNeoNotice("");
    setNeoError("");
    if (!neoEmail.trim() || !neoPassword) {
      setNeoError("Email dan password Neo CRM wajib diisi.");
      return;
    }
    setTestingNeo(true);
    const baseCfg = {
      ...getSavedNeoCrmConfig(userId),
      email: neoEmail.trim(),
      password: neoPassword,
    };
    saveNeoCrmConfig(userId, baseCfg);
    try {
      const res = await loginNeoCrm(neoEmail.trim(), neoPassword);
      const nextCfg = {
        email: neoEmail.trim(),
        password: neoPassword,
        cookie: String(res?.cookie || ""),
        ownerId: String(res?.owner?.id || ""),
        ownerName: String(res?.owner?.name || ""),
        dimDepart: String(res?.dimDepart?.id || ""),
        dimDepartName: String(res?.dimDepart?.name || ""),
      };
      saveNeoCrmConfig(userId, nextCfg);
      setNeoInfo(nextCfg);
      setNeoNotice(
        `Terhubung ke Neo CRM sebagai ${nextCfg.ownerName || "-"} (${nextCfg.dimDepartName || "-"}).`
      );
    } catch (err) {
      setNeoError(err?.message || "Gagal login ke Neo CRM.");
    } finally {
      setTestingNeo(false);
    }
  }

  function handleClearNeo() {
    clearNeoCrmConfig(userId);
    setNeoEmail("");
    setNeoPassword("");
    setNeoInfo({ email: "", password: "", cookie: "", ownerId: "", ownerName: "", dimDepart: "", dimDepartName: "" });
    setNeoNotice("Akun Neo CRM dihapus.");
    setNeoError("");
  }

  return (
    <div className="settings-page">
      <div className="panel settings">
        <div className="panelhead">
          <div>
            <h3>Profil & Role Akun</h3>
            <p>Informasi akun aktif yang sedang digunakan.</p>
          </div>
          <span className="tag good">{roleLabels[role] || role}</span>
        </div>
        <div className="settingrow">
          <div>
            <b>Nama Pengguna</b>
            <small>{profile?.full_name || "-"}</small>
          </div>
          <span className="tag">{session?.user?.email || "-"}</span>
        </div>
      </div>

      <div className="panel settings">
        <div className="panelhead">
          <div>
            <h3>Akun Online Prospecting (OP / MOS)</h3>
            <p>
              Simpan akun OP pribadi kamu di sini. Saat login ke sistem atau membuka Data SPK, koneksi OP akan berjalan otomatis.
            </p>
          </div>
          <span className={`tag ${opStatus?.connected ? "good" : ""}`}>
            {opStatus?.connected ? "OP Terhubung" : opStatus?.locked ? "OP Terkunci" : "Belum Terhubung"}
          </span>
        </div>

        {lockMessage && (
          <div className="alert-box lock">
            <Lock size={18} style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <strong>Tidak Bisa Login OP — Silahkan Hubungi SPV Anda untuk Buka Lock!</strong>
              <p>{lockMessage}</p>
            </div>
          </div>
        )}

        {error && (
          <div className="alert-box error">
            <AlertTriangle size={18} style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div className="notice" style={{ alignItems: "center" }}>
            <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <CheckCircle2 size={16} />
              {notice}
            </span>
            <button type="button" onClick={() => setNotice("")}>×</button>
          </div>
        )}

        <form onSubmit={handleSaveAndTestOp}>
          <div className="formgrid">
            <div className="field">
              <label>Username OP</label>
              <input
                type="text"
                value={opUsername}
                onChange={(e) => setOpUsername(e.target.value)}
                placeholder="Contoh: Gunarto"
                required
              />
            </div>

            <div className="field">
              <label>Password OP</label>
              <div className="password-wrap">
                <input
                  type={showPassword ? "text" : "password"}
                  value={opPassword}
                  onChange={(e) => setOpPassword(e.target.value)}
                  placeholder="Masukkan password OP"
                  required
                />
                <button
                  type="button"
                  className="iconbtn"
                  onClick={() => setShowPassword((v) => !v)}
                  title={showPassword ? "Sembunyikan password" : "Lihat password"}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>
          </div>

          <div className="btn-row">
            <button type="submit" className="primary" disabled={testing}>
              {testing ? <PlugZap size={16} /> : <Save size={16} />}
              {testing ? "Menghubungkan ke OP..." : "Simpan & Tes Koneksi OP"}
            </button>
            {(opUsername || opPassword) && (
              <button type="button" className="secondary" onClick={handleClearOp}>
                <Trash2 size={15} />
                Hapus Akun OP
              </button>
            )}
          </div>
        </form>
      </div>

      <div className="panel settings">
        <div className="panelhead">
          <div>
            <h3>Akun Neo CRM (Chery Xiaoshouyi)</h3>
            <p>
              Masukkan akun Gmail dan password Neo CRM kamu untuk login otomatis saat cek &amp; input prospek ke Neo CRM.
            </p>
          </div>
          <span className={`tag ${neoInfo?.cookie || neoInfo?.ownerId ? "good" : ""}`}>
            {neoInfo?.cookie || neoInfo?.ownerId
              ? `Terhubung: ${neoInfo.ownerName || neoInfo.email || "Aktif"}`
              : "Belum Terhubung"}
          </span>
        </div>

        {neoError && (
          <div className="alert-box error">
            <AlertTriangle size={18} style={{ flexShrink: 0 }} />
            <span>{neoError}</span>
          </div>
        )}

        {neoNotice && (
          <div className="notice" style={{ alignItems: "center" }}>
            <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <CheckCircle2 size={16} />
              {neoNotice}
            </span>
            <button type="button" onClick={() => setNeoNotice("")}>×</button>
          </div>
        )}

        <form onSubmit={handleSaveAndTestNeo}>
          <div className="formgrid">
            <div className="field">
              <label>Email Neo CRM (Gmail)</label>
              <input
                type="email"
                value={neoEmail}
                onChange={(e) => setNeoEmail(e.target.value)}
                placeholder="Contoh: ritasundari343@gmail.com"
                required
              />
            </div>

            <div className="field">
              <label>Password Neo CRM</label>
              <div className="password-wrap">
                <input
                  type={showNeoPassword ? "text" : "password"}
                  value={neoPassword}
                  onChange={(e) => setNeoPassword(e.target.value)}
                  placeholder="Masukkan password Neo CRM"
                  required
                />
                <button
                  type="button"
                  className="iconbtn"
                  onClick={() => setShowNeoPassword((v) => !v)}
                  title={showNeoPassword ? "Sembunyikan password" : "Lihat password"}
                >
                  {showNeoPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>
          </div>

          {neoInfo?.dimDepartName && (
            <div style={{ fontSize: 12, color: "#475569", marginBottom: 10 }}>
              Tim / Departemen: <b>{neoInfo.dimDepartName}</b>
            </div>
          )}

          <div className="btn-row">
            <button type="submit" className="primary" disabled={testingNeo}>
              {testingNeo ? <PlugZap size={16} /> : <Save size={16} />}
              {testingNeo ? "Menghubungkan ke Neo CRM..." : "Simpan & Tes Koneksi Neo CRM"}
            </button>
            {(neoEmail || neoPassword) && (
              <button type="button" className="secondary" onClick={handleClearNeo}>
                <Trash2 size={15} />
                Hapus Akun Neo CRM
              </button>
            )}
          </div>
        </form>
      </div>

      <div className="panel settings">
        <h3>Preferensi Cetak Dokumen</h3>
        <p>Nilai bawaan saat membuat surat atau PDF.</p>
        <div className="settingrow">
          <div>
            <b>Kota Penerbitan Surat</b>
            <small>Otomatis mengisi kolom Kota pada form Generator Dokumen</small>
          </div>
          <input
            className="shortinput"
            value={defaultCity}
            onChange={(e) => handleSaveCity(e.target.value)}
            placeholder="Medan"
          />
        </div>

        {isManagerOrAdmin && (
          <div className="settingrow">
            <div>
              <b>Nama Sales Manager</b>
              <small>Digunakan pada area tanda tangan dokumen</small>
            </div>
            <input
              className="shortinput"
              value={manager}
              onChange={(e) => onManagerChange?.(e.target.value)}
              placeholder="Nama pejabat"
            />
          </div>
        )}
      </div>

      {/* Ganti Password Mandiri (Semua User) */}
      <div className="panel settings">
        <h3>Keamanan Akun &amp; Ganti Password</h3>
        <p>
          Semua pengguna dapat mengganti password login mereka secara mandiri di sini.
        </p>

        <form onSubmit={handleChangePassword} style={{ marginTop: 14 }}>
          <div className="formgrid">
            <div className="field">
              <label>Password Baru (min. 6 karakter)</label>
              <div style={{ position: "relative" }}>
                <input
                  type={showPwdForm ? "text" : "password"}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Masukkan password baru"
                  autoComplete="new-password"
                  style={{ paddingRight: 38 }}
                />
                <button
                  type="button"
                  onClick={() => setShowPwdForm((p) => !p)}
                  style={{
                    position: "absolute",
                    right: 8,
                    top: "50%",
                    transform: "translateY(-50%)",
                    border: 0,
                    background: "none",
                    cursor: "pointer",
                    color: "#64748b",
                    padding: 4,
                  }}
                  title={showPwdForm ? "Sembunyikan" : "Lihat"}
                >
                  {showPwdForm ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            <div className="field">
              <label>Konfirmasi Password Baru</label>
              <input
                type={showPwdForm ? "text" : "password"}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Ulangi password baru"
                autoComplete="new-password"
              />
            </div>
          </div>

          <div className="btn-row" style={{ marginTop: 8 }}>
            <button type="submit" className="primary" disabled={savingPwd}>
              <Lock size={15} /> {savingPwd ? "Menyimpan..." : "Simpan Password Baru"}
            </button>
          </div>
        </form>
      </div>

      {isAdmin && (
        <div className="panel settings">
          <h3>Pengaturan Sistem & Database (Administrator)</h3>
          <p>Konfigurasi global aplikasi dealer.</p>
          <div className="settingrow">
            <div>
              <b>Nama dealer</b>
              <small>PT Medan Oriental Stars | Amplas</small>
            </div>
            <span className="tag">Aktif</span>
          </div>
          <div className="settingrow">
            <div>
              <b>Database</b>
              <small>{isApiCloudConfigured() ? "Backend API Proxy (Terproteksi)" : "Local Storage (Demo)"}</small>
            </div>
            <span className={`tag ${isApiCloudConfigured() ? "good" : ""}`}>
              {isApiCloudConfigured() ? "Terhubung" : "Belum dikonfigurasi"}
            </span>
          </div>
          <div className="warning">
            <b>Penting sebelum digunakan bersama:</b>
            <p>
              Konfigurasikan Supabase sesuai panduan README dan jalankan SQL schema. Mode lokal menyimpan data hanya di browser/perangkat yang digunakan.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
