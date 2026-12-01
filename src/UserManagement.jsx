import React, { useEffect, useMemo, useRef, useState } from "react";
import { createUser, getUsers, importUsers } from "./lib/users.js";

const roleLabels = {
  admin: "Administrator",
  manager: "Manager",
  sales_manager: "SPV / Supervisor",
  sales_admin: "Sales Admin",
  sales: "Sales Consultant",
};

const initialForm = {
  full_name: "",
  username: "",
  initials: "",
  dms_sales_code: "",
  email: "",
  phone: "",
  password: "",
  role: "sales",
  reports_to: "",
  is_active: true,
};

function formatDateTimeId(value) {
  if (!value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "-";
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()} ${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function parseDelimitedRow(line, delimiter) {
  const cells = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function mapMatrixToUserRows(matrix) {
  if (!Array.isArray(matrix) || matrix.length < 2) {
    throw new Error("File harus memiliki baris header dan minimal 1 baris data.");
  }

  const headers = (matrix[0] || []).map((h) =>
    String(h || "").toLowerCase().replace(/[^a-z0-9]/g, "")
  );

  const findIndex = (candidates) =>
    headers.findIndex((h) => candidates.some((c) => h.includes(c)));

  const idxName = findIndex(["namalengkap", "fullname", "nama"]);
  const idxUsername = findIndex(["namalogin", "username", "login"]);
  const idxInitials = findIndex(["inisial", "initials"]);
  const idxDms = findIndex(["kodesalesdms", "dmssalescode", "kodedms", "dms"]);
  const idxEmail = findIndex(["alamatemail", "email"]);
  const idxPhone = findIndex(["notelp", "telp", "phone", "hp"]);
  const idxRole = findIndex(["role"]);
  const idxSupervisor = findIndex(["atasan", "supervisor", "spv", "reportsto"]);
  const idxActive = findIndex(["statusaktif", "aktif", "status", "isactive"]);
  const idxPassword = findIndex(["password", "sandi"]);

  if (idxName === -1 || (idxEmail === -1 && idxUsername === -1)) {
    throw new Error(
      "Format header tidak dikenali. Gunakan tombol 'Download Template Excel (.xlsx)' terlebih dahulu."
    );
  }

  const rows = [];
  for (let i = 1; i < matrix.length; i += 1) {
    const cols = matrix[i] || [];
    const get = (idx) => (idx >= 0 ? String(cols[idx] ?? "").trim() : "");
    const fullName = get(idxName);
    const email = get(idxEmail);
    const username = get(idxUsername);
    if (!fullName && !email && !username) continue;

    rows.push({
      full_name: fullName,
      username,
      initials: get(idxInitials),
      dms_sales_code: get(idxDms),
      email,
      phone: get(idxPhone),
      role: get(idxRole) || "User",
      supervisor: get(idxSupervisor),
      is_active: get(idxActive) || "Ya",
      password: get(idxPassword) || "CheryMos123!",
    });
  }
  return rows;
}

function parseUsersImportText(text) {
  const cleanText = String(text || "").replace(/^\uFEFF/, "");
  const lines = cleanText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) {
    throw new Error("File harus memiliki baris header dan minimal 1 baris data.");
  }

  const headerLine = lines[0];
  const delimiter = headerLine.includes("\t")
    ? "\t"
    : headerLine.includes(";")
    ? ";"
    : ",";

  const matrix = lines.map((line) => parseDelimitedRow(line, delimiter));
  return mapMatrixToUserRows(matrix);
}

export default function UserManagement({ profile }) {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [form, setForm] = useState(initialForm);
  const importInputRef = useRef(null);

  const isAdmin = profile?.role === "admin";
  const isManager = profile?.role === "manager";
  const isSpv = profile?.role === "sales_manager";
  const canManageUsers = isAdmin || isManager || isSpv;

  async function loadUsers() {
    setLoading(true);
    setError("");

    try {
      const data = await getUsers();
      setUsers(data);
    } catch (err) {
      setError(err.message || "Gagal memuat daftar pengguna.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadUsers();
  }, []);

  const managers = useMemo(
    () => users.filter((user) => user.role === "sales_manager"),
    [users]
  );

  const filteredUsers = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    if (!keyword) return users;

    return users.filter((user) =>
      [
        user.full_name,
        user.username,
        user.initials,
        user.dms_sales_code,
        user.email,
        user.phone,
        roleLabels[user.role],
      ]
        .filter(Boolean)
        .some((value) => value.toLowerCase().includes(keyword))
    );
  }, [users, search]);

  function updateForm(event) {
    const { name, value } = event.target;
    setForm((current) => ({
      ...current,
      [name]: name === "is_active" ? value === "true" : value,
    }));
  }

  async function handleDownloadImportTemplate() {
    const XLSX = await import("xlsx");
    const headers = [
      "Nama Lengkap",
      "Nama Login",
      "Inisial",
      "Kode Sales DMS",
      "Alamat Email",
      "No. Telp.",
      "Role",
      "Atasan",
      "Status Aktif",
      "Password",
    ];
    const example = [
      "Rizky Sultan Abdullah",
      "rizkysultan",
      "KY",
      "",
      "sultanr879@gmail.com",
      "0895627076718",
      "User",
      "RAY",
      "Ya",
      "CheryMos123!",
    ];
    const ws = XLSX.utils.aoa_to_sheet([headers, example]);
    ws["!cols"] = [
      { wch: 26 },
      { wch: 16 },
      { wch: 10 },
      { wch: 16 },
      { wch: 26 },
      { wch: 16 },
      { wch: 14 },
      { wch: 20 },
      { wch: 12 },
      { wch: 16 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Users");
    XLSX.writeFile(wb, "template_import_users.xlsx");
  }

  async function handleImportFile(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setError("");
    setMessage("");
    setImporting(true);

    try {
      let rows = [];
      if (/\.(xlsx|xls)$/i.test(file.name)) {
        const XLSX = await import("xlsx");
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, { type: "array" });
        const firstSheet = wb.Sheets[wb.SheetNames[0]];
        const matrix = XLSX.utils.sheet_to_json(firstSheet, {
          header: 1,
          defval: "",
          raw: false,
        });
        rows = mapMatrixToUserRows(matrix);
      } else {
        const text = await file.text();
        rows = parseUsersImportText(text);
      }
      if (rows.length === 0) {
        throw new Error("Tidak ada baris pengguna yang valid di dalam file.");
      }
      const res = await importUsers(rows);
      const summary = `Import selesai: ${res.importedCount || 0} berhasil${
        res.failedCount ? `, ${res.failedCount} gagal` : ""
      }.`;
      setMessage(summary);
      if (res.errors?.length) {
        setError(res.errors.join(" | "));
      }
      await loadUsers();
    } catch (err) {
      setError(err?.message || "Gagal mengimpor file pengguna.");
    } finally {
      setImporting(false);
    }
  }

  async function handleCreateUser(event) {
    event.preventDefault();
    setMessage("");
    setError("");

    if (!form.full_name.trim() || !form.email.trim() || !form.password) {
      setError("Nama lengkap, email/username, dan password wajib diisi.");
      return;
    }

    if (form.password.length < 8) {
      setError("Password minimal 8 karakter.");
      return;
    }

    if ((isAdmin || isManager) && form.role === "sales" && !form.reports_to) {
      setError("Pilih Sales Manager / SPV untuk Sales Consultant.");
      return;
    }

    const payload = {
      full_name: form.full_name.trim(),
      username: form.username.trim(),
      initials: form.initials.trim().toUpperCase(),
      dms_sales_code: form.dms_sales_code.trim(),
      email: form.email.trim(),
      phone: form.phone.trim(),
      password: form.password,
      role: form.role,
      is_active: Boolean(form.is_active),
      reports_to:
        form.role === "sales"
          ? isSpv
            ? profile?.id || null
            : form.reports_to
          : null,
    };

    setSaving(true);

    try {
      await createUser(payload);
      setMessage(`Akun ${payload.full_name} berhasil dibuat.`);
      setForm(initialForm);
      setShowForm(false);
      await loadUsers();
    } catch (err) {
      setError(err.message || "Gagal membuat akun pengguna.");
    } finally {
      setSaving(false);
    }
  }

  if (!canManageUsers) {
    return (
      <section className="panel">
        <h2>User Management</h2>
        <p>Anda tidak memiliki akses untuk mengelola akun pengguna.</p>
      </section>
    );
  }

  return (
    <div className="user-management">
      <section className="panel">
        <div className="toolbar">
          <div>
            <h2>Manajemen Pengguna</h2>
            <p>Kelola akun, kode DMS, struktur tim penjualan, dan import data user.</p>
          </div>

          <div className="user-actions">
            <input
              ref={importInputRef}
              type="file"
              accept=".xlsx,.xls,.csv,.tsv,.txt"
              style={{ display: "none" }}
              onChange={handleImportFile}
            />
            <button
              type="button"
              className="secondary"
              onClick={handleDownloadImportTemplate}
            >
              Download Template Excel (.xlsx)
            </button>
            <button
              type="button"
              className="secondary"
              disabled={importing}
              onClick={() => importInputRef.current?.click()}
            >
              {importing ? "Mengimpor..." : "Import Excel / CSV"}
            </button>
            <button type="button" className="secondary" onClick={loadUsers}>
              Refresh Data
            </button>
            <button
              type="button"
              className="primary"
              onClick={() => {
                setMessage("");
                setError("");
                setShowForm((value) => !value);
              }}
            >
              {showForm ? "Tutup Form" : "Tambah Pengguna"}
            </button>
          </div>
        </div>

        {message && <div className="user-message">{message}</div>}
        {error && <div className="user-error">{error}</div>}

        {showForm && (
          <form className="user-form" onSubmit={handleCreateUser}>
            <h3>Tambah Akun Pengguna</h3>

            <div className="user-form-grid">
              <label>
                Nama Lengkap
                <input
                  name="full_name"
                  value={form.full_name}
                  onChange={updateForm}
                  placeholder="Contoh: Rizky Sultan Abdullah"
                  required
                />
              </label>

              <label>
                Nama Login
                <input
                  name="username"
                  value={form.username}
                  onChange={updateForm}
                  placeholder="Contoh: rizkysultan"
                />
              </label>

              <label>
                Inisial
                <input
                  name="initials"
                  value={form.initials}
                  onChange={updateForm}
                  placeholder="Contoh: KY"
                  maxLength={10}
                />
              </label>

              <label>
                Kode Sales DMS
                <input
                  name="dms_sales_code"
                  value={form.dms_sales_code}
                  onChange={updateForm}
                  placeholder="Opsional"
                />
              </label>

              <label>
                Alamat Email
                <input
                  name="email"
                  type="text"
                  value={form.email}
                  onChange={updateForm}
                  placeholder="nama@email.com atau username"
                  required
                />
              </label>

              <label>
                No. Telp.
                <input
                  name="phone"
                  value={form.phone}
                  onChange={updateForm}
                  placeholder="Contoh: 0895627076718"
                />
              </label>

              <label>
                Password
                <input
                  name="password"
                  type="password"
                  value={form.password}
                  onChange={updateForm}
                  placeholder="Minimal 8 karakter"
                  minLength={8}
                  required
                />
              </label>

              <label>
                Role Pengguna
                <select name="role" value={form.role} onChange={updateForm}>
                  {isAdmin ? (
                    <>
                      <option value="admin">Administrator</option>
                      <option value="manager">Manager</option>
                      <option value="sales_manager">SPV / Supervisor</option>
                      <option value="sales_admin">Sales Admin</option>
                      <option value="sales">Sales Consultant</option>
                    </>
                  ) : isManager ? (
                    <>
                      <option value="sales_manager">SPV / Supervisor</option>
                      <option value="sales">Sales Consultant</option>
                    </>
                  ) : (
                    <option value="sales">Sales Consultant</option>
                  )}
                </select>
              </label>

              {(isAdmin || isManager) && form.role === "sales" && (
                <label>
                  Atasan / Sales Manager
                  <select
                    name="reports_to"
                    value={form.reports_to}
                    onChange={updateForm}
                    required
                  >
                    <option value="">Pilih Sales Manager</option>
                    {managers.map((manager) => (
                      <option key={manager.id} value={manager.id}>
                        {manager.full_name}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <label>
                Status Aktif
                <select
                  name="is_active"
                  value={String(form.is_active)}
                  onChange={updateForm}
                >
                  <option value="true">Ya (Aktif)</option>
                  <option value="false">Tidak (Nonaktif)</option>
                </select>
              </label>

              {isSpv && (
                <p className="user-info">
                  Akun Sales Consultant yang dibuat akan otomatis terhubung
                  dengan akun SPV / Sales Manager Anda.
                </p>
              )}
            </div>

            <div className="user-actions">
              <button type="submit" className="primary" disabled={saving}>
                {saving ? "Menyimpan..." : "Simpan Akun"}
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => setShowForm(false)}
                disabled={saving}
              >
                Batal
              </button>
            </div>
          </form>
        )}

        <div className="user-list-header">
          <h3>Daftar Pengguna ({filteredUsers.length})</h3>
          <input
            className="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Cari nama, login, inisial, email, telp, atau role..."
          />
        </div>

        {loading ? (
          <p>Memuat data pengguna...</p>
        ) : (
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th>Nama Lengkap</th>
                  <th>Nama Login</th>
                  <th>Inisial</th>
                  <th>Kode Sales DMS</th>
                  <th>Alamat Email</th>
                  <th>No. Telp.</th>
                  <th>Role</th>
                  <th>Atasan</th>
                  <th>Status Aktif</th>
                  <th>Login Terakhir</th>
                </tr>
              </thead>
              <tbody>
                {filteredUsers.map((user) => {
                  const manager = users.find(
                    (item) => item.id === user.reports_to
                  );
                  const active = user.is_active !== false;

                  return (
                    <tr key={user.id}>
                      <td><b>{user.full_name || "-"}</b></td>
                      <td>{user.username || "-"}</td>
                      <td>{user.initials || "-"}</td>
                      <td>{user.dms_sales_code || "-"}</td>
                      <td>{user.email || "-"}</td>
                      <td>{user.phone || "-"}</td>
                      <td>{roleLabels[user.role] || user.role}</td>
                      <td>{manager?.full_name || "-"}</td>
                      <td>
                        <span className={`tag ${active ? "good" : ""}`}>
                          {active ? "Ya" : "Tidak"}
                        </span>
                      </td>
                      <td>{formatDateTimeId(user.last_login_at)}</td>
                    </tr>
                  );
                })}

                {filteredUsers.length === 0 && (
                  <tr>
                    <td colSpan="10">Tidak ada data pengguna.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
