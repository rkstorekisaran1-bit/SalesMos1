import React, { useEffect, useMemo, useState } from "react";
import { getUsers, createUser } from "./lib/users.js";

const roleLabels = {
  admin: "Administrator",
  manager: "Manager",
  sales_manager: "SPV / Supervisor",
  sales_admin: "Sales Admin",
  sales: "Sales Consultant",
};

const initialForm = {
  full_name: "",
  email: "",
  password: "",
  role: "sales",
  reports_to: "",
};

export default function UserManagement({ profile }) {
  const [users, setUsers] = useState([]);
  const [form, setForm] = useState(initialForm);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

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
        user.email,
        roleLabels[user.role],
      ]
        .filter(Boolean)
        .some((value) => value.toLowerCase().includes(keyword))
    );
  }, [users, search]);

  function updateForm(event) {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
  }

  async function handleCreateUser(event) {
    event.preventDefault();
    setMessage("");
    setError("");

    if (!form.full_name.trim() || !form.email.trim() || !form.password) {
      setError("Nama, email, dan password wajib diisi.");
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
      email: form.email.trim(),
      password: form.password,
      role: form.role,
      reports_to:
        form.role === "sales"
          ? isSpv
            ? profile?.id || null
            : form.reports_to
          : null,
    };

    setSaving(true);

    try {
      const result = await createUser(payload);
      setMessage(result.message || "Akun pengguna berhasil dibuat.");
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
            <p>Kelola akun dan struktur tim penjualan.</p>
          </div>

          <div className="user-actions">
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
                  placeholder="Masukkan nama lengkap"
                  required
                />
              </label>

              <label>
                Email / Username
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
                <select
                  name="role"
                  value={form.role}
                  onChange={updateForm}
                >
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
            placeholder="Cari nama, email, atau role..."
          />
        </div>

        {loading ? (
          <p>Memuat data pengguna...</p>
        ) : (
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th>Nama</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Atasan</th>
                  <th>Tanggal Dibuat</th>
                </tr>
              </thead>
              <tbody>
                {filteredUsers.map((user) => {
                  const manager = users.find(
                    (item) => item.id === user.reports_to
                  );

                  return (
                    <tr key={user.id}>
                      <td>{user.full_name || "-"}</td>
                      <td>{user.email || "-"}</td>
                      <td>{roleLabels[user.role] || user.role}</td>
                      <td>{manager?.full_name || "-"}</td>
                      <td>
                        {user.created_at
                          ? new Date(user.created_at).toLocaleDateString("id-ID")
                          : "-"}
                      </td>
                    </tr>
                  );
                })}

                {filteredUsers.length === 0 && (
                  <tr>
                    <td colSpan="5">Tidak ada data pengguna.</td>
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