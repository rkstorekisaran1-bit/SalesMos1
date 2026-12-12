import React, { useEffect, useMemo, useState } from "react";
import {
  LayoutDashboard,
  Users,
  CarFront,
  Wallet,
  Files,
  Settings,
  Search,
  Plus,
  Trash2,
  Menu,
  X,
  ShieldCheck,
  RefreshCw,
  ClipboardList,
  FilePlus2,
  FileCheck2,
  LogOut,
  UserCog,
  Activity,
  Target,
  BarChart3,
  MapPin,
} from "lucide-react";
import { getCustomers, saveCustomer, deleteCustomer } from "./lib/storage.js";
import UserManagement from "./UserManagement.jsx";
import SpkPage from "./SpkPage.jsx";
import ProspekPage from "./ProspekPage.jsx";
import MonitoringPage from "./MonitoringPage.jsx";
import SalesDashboard from "./SalesDashboard.jsx";
import TrackingSalesPage from "./TrackingSalesPage.jsx";
import MosDocGeneratorPage from "./MosDocGeneratorPage.jsx";
import CustomersPage from "./CustomersPage.jsx";
import { extractSpkSummary } from "./lib/mosDocuments.js";
import { normalizeAmSpkCode } from "./lib/crmSpkApi.js";
import GeneratedDocsPage from "./GeneratedDocsPage.jsx";
import SettingsPage from "./SettingsPage.jsx";
import TeamActivityPage from "./TeamActivityPage.jsx";
import { getSavedOpCredentials, loginToMos } from "./lib/opAuth.js";
import { apiRequest } from "./lib/apiClient.js";

const empty = {
  full_name: "",
  nik: "",
  birth_place: "",
  birth_date: "",
  occupation: "",
  address: "",
  phone: "",
  email: "",
  sales_name: "",
  receipt_no: "",
  yellow_action: "",
  blue_action: "",
  vehicle: { model: "", variant: "", color: "", year: "", vin: "", engine_no: "", spk_no: "" },
  payment: { price: "", discount: "", down_payment: "", payment_method: "", leasing: "", receipt_no: "" },
};

const nav = [
  { id: "dashboard", label: "Dashboard", path: "/", icon: LayoutDashboard },
  { id: "spk", label: "Data SPK", path: "/data-spk", icon: ClipboardList },
  { id: "prospek", label: "Data Prospek", path: "/data-prospek", icon: Target },
  { id: "monitoring", label: "Aktivitas Sales", path: "/aktivitas-sales", icon: BarChart3 },
  { id: "tracking-sales", label: "Peta Tracking Sales", path: "/tracking-sales", icon: MapPin },
  { id: "mos-generator", label: "Generator Dokumen", path: "/generator-dokumen", icon: FilePlus2 },
  { id: "mos-history", label: "Dokumen Tergenerate", path: "/dokumen-tergenerate", icon: FileCheck2 },
  { id: "users", label: "User Management", path: "/user-management", icon: UserCog },
  { id: "settings", label: "Pengaturan", path: "/pengaturan", icon: Settings },
];

function getPageFromPath(pathname, role) {
  const clean = (pathname || "/").replace(/\/+$/, "") || "/";
  const found = nav.find((n) => n.path === clean);
  if (!found) return "dashboard";
  const isMgr = ["admin", "manager", "sales_manager"].includes(role);
  if ((found.id === "users" || found.id === "tracking-sales") && !isMgr) {
    return "dashboard";
  }
  if (isMgr && ["prospek", "mos-generator", "mos-history"].includes(found.id)) {
    return "dashboard";
  }
  return found.id;
}

export default function App({ profile, session, onLogout, roleLabel: passedRoleLabel }) {
  const userId = profile?.id || session?.user?.id || "default";

  const [page, setPage] = useState(() => getPageFromPath(window.location.pathname, profile?.role));

  function navigateTo(nextPage) {
    const target = nav.find((n) => n.id === nextPage) ? nextPage : "dashboard";
    setPage(target);
    const targetPath = nav.find((n) => n.id === target)?.path || "/";
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, "", targetPath);
    }
  }

  useEffect(() => {
    const onPopState = () => {
      setPage(getPageFromPath(window.location.pathname, profile?.role));
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [profile?.role]);
  const [customers, setCustomers] = useState([]);
  const [query, setQuery] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(empty);
  const [selected, setSelected] = useState(null);
  const [manager, setManager] = useState(localStorage.getItem("csa_manager") || "");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [mobileNav, setMobileNav] = useState(false);

  const [spkData, setSpkData] = useState({ headers: [], rows: [] });

  // Background Realtime GPS Ping untuk role sales
  useEffect(() => {
    if (profile?.role !== "sales" || !navigator?.geolocation) return;
    let cancelled = false;
    function pingPosition() {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (cancelled) return;
          apiRequest("/api/tracking/ping", {
            method: "POST",
            body: {
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              accuracy: pos.coords.accuracy,
              speed: pos.coords.speed,
            },
          }).catch(() => {});
        },
        () => {},
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 15000 }
      );
    }
    pingPosition();
    const timer = setInterval(pingPosition, 30000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [profile?.role]);
  const [selectedSpk, setSelectedSpkState] = useState(() => {
    try {
      const raw = sessionStorage.getItem("mos_selected_spk_v1");
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
  const [selectedCustomer, setSelectedCustomerState] = useState(() => {
    try {
      const raw = sessionStorage.getItem("mos_selected_customer_v1");
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
  const [crmDataBySpk, setCrmDataBySpk] = useState(() => {
    try {
      const raw = sessionStorage.getItem("mos_crm_cache_v1");
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });
  const [activeCrmRecord, setActiveCrmRecord] = useState(null);

  function setSelectedSpk(row) {
    setSelectedSpkState(row);
    try {
      if (row) sessionStorage.setItem("mos_selected_spk_v1", JSON.stringify(row));
      else sessionStorage.removeItem("mos_selected_spk_v1");
    } catch {}
  }

  function setSelectedCustomer(cust) {
    setSelectedCustomerState(cust);
    try {
      if (cust) sessionStorage.setItem("mos_selected_customer_v1", JSON.stringify(cust));
      else sessionStorage.removeItem("mos_selected_customer_v1");
    } catch {}
  }

  useEffect(() => {
    try {
      sessionStorage.setItem("mos_crm_cache_v1", JSON.stringify(crmDataBySpk));
    } catch {}
  }, [crmDataBySpk]);
  const [opStatus, setOpStatus] = useState(() => {
    const creds = getSavedOpCredentials(userId);
    return {
      connected: false,
      locked: false,
      message: creds.username ? "Menghubungkan ke OP..." : "Akun OP belum diatur",
    };
  });

  async function refresh() {
    setBusy(true);
    try {
      const data = await getCustomers();
      setCustomers(data || []);
    } catch (err) {
      setNotice("Gagal memuat data pelanggan: " + err.message);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  // Auto-login ke OP begitu masuk ke sistem jika kredensial OP sudah tersimpan di Pengaturan
  useEffect(() => {
    let active = true;
    const creds = getSavedOpCredentials(userId);
    if (!creds.username || !creds.password) {
      setOpStatus({ connected: false, locked: false, message: "Akun OP belum diatur" });
      return () => {
        active = false;
      };
    }

    (async () => {
      try {
        const res = await loginToMos(creds.username, creds.password);
        if (!active) return;
        if (res.ok) {
          setOpStatus({ connected: true, locked: false, message: "OP Terhubung" });
        } else if (res.locked) {
          setOpStatus({ connected: false, locked: true, message: res.error });
        } else {
          setOpStatus({ connected: false, locked: false, message: res.error });
        }
      } catch {
        if (!active) return;
        setOpStatus({ connected: false, locked: false, message: "OP offline / butuh jaringan kantor" });
      }
    })();

    return () => {
      active = false;
    };
  }, [userId]);

  const filtered = useMemo(
    () =>
      customers.filter((c) =>
        `${c.full_name} ${c.nik || ""} ${c.phone || ""}`
          .toLowerCase()
          .includes(query.toLowerCase())
      ),
    [customers, query]
  );

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const setNested = (group, k, v) =>
    setForm((f) => ({ ...f, [group]: { ...f[group], [k]: v } }));

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    try {
      await saveCustomer(form, { userId: session?.user?.id });
      setNotice(
        form.id
          ? "Data pelanggan berhasil diperbarui."
          : "Data pelanggan berhasil disimpan."
      );
      setShowForm(false);
      setForm(empty);
      await refresh();
    } catch (err) {
      setNotice("Gagal menyimpan: " + err.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(c) {
    if (!confirm("Hapus data " + c.full_name + "?")) return;
    setCustomers((prev) => prev.filter((x) => x.id !== c.id));
    try {
      await deleteCustomer(c.id);
      setNotice("Data berhasil dihapus.");
      refresh();
    } catch (e) {
      setNotice(e.message);
      refresh();
    }
  }

  const canDelete = ["admin", "manager", "sales_manager"].includes(profile?.role);
  const roleLabel =
    passedRoleLabel ||
    {
      admin: "Administrator",
      sales_manager: "Supervisor / Management",
      sales_admin: "Sales Admin",
      sales: "Sales Consultant",
    }[profile?.role] ||
    "Pengguna";

  const visibleNav = nav.filter((n) => {
    const isMgr = ["admin", "manager", "sales_manager"].includes(profile?.role);
    if (n.id === "users" || n.id === "tracking-sales") {
      return isMgr;
    }
    if (isMgr && ["prospek", "mos-generator", "mos-history"].includes(n.id)) {
      return false;
    }
    return true;
  });

  return (
    <div className="shell">
      {mobileNav && (
        <div className="navbackdrop" onClick={() => setMobileNav(false)} />
      )}

      <aside className={`sidebar ${mobileNav ? "open" : ""}`}>
        <div className="brand">
          <div className="brandmark">MOS</div>
          <div>
            <b>CHERY SALES ADMIN</b>
            <small>PT Medan Oriental Stars | Amplas</small>
          </div>
          <button
            type="button"
            className="closeNav"
            onClick={() => setMobileNav(false)}
          >
            <X />
          </button>
        </div>

        <div className="navlabel">MENU UTAMA</div>
        {visibleNav.map((n) => (
          <button
            key={n.id}
            type="button"
            className={`navitem ${page === n.id ? "active" : ""}`}
            onClick={() => {
              navigateTo(n.id);
              setMobileNav(false);
            }}
          >
            <n.icon size={18} />
            {n.label}
          </button>
        ))}

        <div className="sidebarbottom">
          <div className="cloudstate">
            <span className={`dot ${opStatus.connected ? "green" : ""}`}></span>
            <div>
              <b>{opStatus.connected ? "OP Terhubung" : "Status OP"}</b>
              <small>{opStatus.locked ? "Terkunci (Hubungi SPV)" : opStatus.message}</small>
            </div>
          </div>

          <button type="button" className="logoutbtn" onClick={onLogout}>
            <LogOut size={15} />
            Keluar ({profile?.full_name || "User"})
          </button>

          <small className="version">CHERY SALES ADMIN · v1.1.0</small>
        </div>
      </aside>

      <main className="main">
        <button
          type="button"
          className="hamb"
          onClick={() => setMobileNav(true)}
          aria-label="Buka menu"
        >
          <Menu size={20} />
        </button>

        <div className={`content ${page === "tracking-sales" ? "content-flush" : ""}`}>
          {notice && (
            <div className="notice">
              {notice}
              <button type="button" onClick={() => setNotice("")}>
                ×
              </button>
            </div>
          )}

          {page === "dashboard" && profile?.role === "sales" && (
            <SalesDashboard
              profile={profile}
              userId={userId}
              opStatus={opStatus}
              spkData={spkData}
              onNavigate={navigateTo}
              onSelectSpkForDoc={(row) => {
                setSelectedSpk(row);
                const sum = extractSpkSummary(spkData.headers || [], row?.cells || []);
                const spkCode = normalizeAmSpkCode(sum?.spkNo || "");
                const matchedCust = spkCode
                  ? customers.find(
                      (c) =>
                        normalizeAmSpkCode(c.vehicle?.spk_no || c.doc_fields?.spk_no || "") ===
                        spkCode
                    ) || null
                  : null;
                setSelectedCustomer(matchedCust);
                setActiveCrmRecord(spkCode ? crmDataBySpk[spkCode] || null : null);
                navigateTo("mos-generator");
              }}
            />
          )}

          {page === "dashboard" && ["admin", "manager", "sales_manager"].includes(profile?.role) && (
            <TeamActivityPage
              profile={profile}
              userId={userId}
              spkData={spkData}
              onSpkLoaded={setSpkData}
            />
          )}

          {page === "dashboard" &&
            !["sales", "admin", "manager", "sales_manager"].includes(profile?.role) && (
            <>
              <div className="welcome">
                <div>
                  <div className="eyebrow">ADMINISTRASI PENJUALAN KENDARAAN</div>
                  <h2>Selamat datang, {profile?.full_name || "Tim MOS"}</h2>
                  <p>
                    Kelola data SPK OP, generator dokumen PDF, dan administrasi pelanggan dalam satu layar penuh.
                  </p>
                </div>
                <div className="btn-row" style={{ marginTop: 0 }}>
                  {["admin", "manager", "sales_manager"].includes(profile?.role) && (
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => navigateTo("team-activity")}
                    >
                      <Activity size={16} />
                      Monitoring Tim
                    </button>
                  )}
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => navigateTo("spk")}
                  >
                    <ClipboardList size={16} />
                    Buka Data SPK
                  </button>
                  <button
                    type="button"
                    className="primary"
                    onClick={() => navigateTo("mos-generator")}
                  >
                    <FilePlus2 size={16} />
                    Generator Dokumen
                  </button>
                </div>
              </div>

              <div className="stats">
                <Stat icon={ClipboardList} label="Data SPK Dimuat" value={spkData.rows.length} />
                <Stat icon={Users} label="Total Pelanggan" value={customers.length} />
                <Stat
                  icon={CarFront}
                  label="Data Kendaraan"
                  value={customers.filter((c) => c.vehicle?.model).length}
                />
                <Stat
                  icon={Wallet}
                  label="Data Pembayaran"
                  value={customers.filter((c) => c.payment?.payment_method).length}
                />
              </div>

              <div className="panel">
                <div className="panelhead">
                  <div>
                    <h3>Data Pelanggan Terbaru</h3>
                    <p>Daftar pelanggan yang terakhir dimasukkan</p>
                  </div>
                  <button
                    type="button"
                    className="textbtn"
                    onClick={() => navigateTo("customers")}
                  >
                    Lihat semua →
                  </button>
                </div>
                <CustomerTable
                  rows={customers.slice(0, 5)}
                  onSelect={(c) => {
                    setSelected(c.id);
                    navigateTo("mos-generator");
                  }}
                  onDelete={remove}
                  onEdit={(c) => {
                    setForm({
                      ...empty,
                      ...c,
                      vehicle: { ...empty.vehicle, ...c.vehicle },
                      payment: { ...empty.payment, ...c.payment },
                    });
                    setShowForm(true);
                  }}
                  canDelete={canDelete}
                />
              </div>

              <div className="tip">
                <ShieldCheck size={20} />
                <div>
                  <b>Alur Cepat Generate Dokumen dari SPK</b>
                  <p>
                    Pastikan akun OP sudah tersimpan di menu Pengaturan. Setelah itu buka Data SPK → pilih SPK → klik Buat Dokumen → lengkapi form → Simpan & Buat PDF.
                  </p>
                </div>
              </div>
            </>
          )}

          {page === "spk" && (
            <SpkPage
              profile={profile}
              session={session}
              spkData={spkData}
              opStatus={opStatus}
              onOpStatusChange={setOpStatus}
              onSpkLoaded={setSpkData}
              onSelectSpkForDoc={(row) => {
                setSelectedSpk(row);
                const sum = extractSpkSummary(spkData.headers || [], row?.cells || []);
                const spkCode = normalizeAmSpkCode(sum?.spkNo || "");
                const matchedCust = spkCode
                  ? customers.find(
                      (c) =>
                        normalizeAmSpkCode(c.vehicle?.spk_no || c.doc_fields?.spk_no || "") ===
                        spkCode
                    ) || null
                  : null;
                setSelectedCustomer(matchedCust);
                setActiveCrmRecord(spkCode ? crmDataBySpk[spkCode] || null : null);
                navigateTo("mos-generator");
              }}
              onGoToSettings={() => navigateTo("settings")}
            />
          )}

          {page === "prospek" && (
            <ProspekPage
              profile={profile}
              session={session}
              opStatus={opStatus}
              onOpStatusChange={setOpStatus}
              onGoToSettings={() => navigateTo("settings")}
            />
          )}

          {page === "monitoring" && <MonitoringPage profile={profile} />}

          {page === "tracking-sales" &&
            ["admin", "manager", "sales_manager"].includes(profile?.role) && (
              <TrackingSalesPage />
            )}

          {page === "mos-generator" && (
            <MosDocGeneratorPage
              profile={profile}
              session={session}
              spkData={spkData}
              onSpkLoaded={setSpkData}
              selectedSpk={selectedSpk}
              onSelectSpk={(row) => {
                setSelectedSpk(row);
                if (!row) {
                  setSelectedCustomer(null);
                  setActiveCrmRecord(null);
                  return;
                }
                const sum = extractSpkSummary(spkData.headers || [], row?.cells || []);
                const spkCode = normalizeAmSpkCode(sum?.spkNo || "");
                const matchedCust = spkCode
                  ? customers.find(
                      (c) =>
                        normalizeAmSpkCode(c.vehicle?.spk_no || c.doc_fields?.spk_no || "") ===
                        spkCode
                    ) || null
                  : null;
                setSelectedCustomer(matchedCust);
                setActiveCrmRecord(spkCode ? crmDataBySpk[spkCode] || null : null);
              }}
              selectedCustomer={selectedCustomer}
              onSelectCustomer={setSelectedCustomer}
              customers={customers}
              crmDataBySpk={crmDataBySpk}
              setCrmDataBySpk={setCrmDataBySpk}
              activeCrmRecord={activeCrmRecord}
              setActiveCrmRecord={setActiveCrmRecord}
              onGoToGenerated={() => navigateTo("mos-history")}
              onGoToSettings={() => navigateTo("settings")}
            />
          )}

          {page === "mos-history" && <GeneratedDocsPage profile={profile} />}

          {page === "team-activity" &&
            ["admin", "manager", "sales_manager"].includes(profile?.role) && (
              <TeamActivityPage
                profile={profile}
                userId={userId}
                spkData={spkData}
                onSpkLoaded={setSpkData}
              />
            )}

          {page === "customers" && (
            <CustomersPage
              customers={customers}
              busy={busy}
              profile={profile}
              session={session}
              spkData={spkData}
              onSpkLoaded={setSpkData}
              onSaveCustomer={async (payload) => {
                await saveCustomer(payload, { userId: session?.user?.id });
                setNotice(
                  payload.id
                    ? "Data pelanggan berhasil diperbarui di Supabase."
                    : "Data pelanggan berhasil disimpan ke Supabase."
                );
                await refresh();
              }}
              onDeleteCustomer={remove}
              onUseCustomerForDoc={(customer) => {
                setSelectedCustomer(customer);
                const spkCode = normalizeAmSpkCode(
                  customer?.vehicle?.spk_no || customer?.doc_fields?.spk_no || ""
                );
                const matchedRow = spkCode
                  ? (spkData.rows || []).find(
                      (r) =>
                        normalizeAmSpkCode(
                          extractSpkSummary(spkData.headers || [], r.cells || []).spkNo
                        ) === spkCode
                    ) || null
                  : null;
                setSelectedSpk(matchedRow);
                setActiveCrmRecord(spkCode ? crmDataBySpk[spkCode] || null : null);
                navigateTo("mos-generator");
              }}
            />
          )}

          {page === "vehicles" && (
            <div className="panel">
              <div className="panelhead">
                <div>
                  <h3>Data Kendaraan</h3>
                  <p>Data kendaraan yang terhubung dengan pelanggan</p>
                </div>
              </div>
              <CustomerTable
                rows={customers.filter((c) => c.vehicle?.model)}
                onSelect={(c) => {
                  setSelected(c.id);
                  setPage("documents");
                }}
                onDelete={remove}
                onEdit={(c) => {
                  setForm({
                    ...empty,
                    ...c,
                    vehicle: { ...empty.vehicle, ...c.vehicle },
                    payment: { ...empty.payment, ...c.payment },
                  });
                  setShowForm(true);
                }}
                canDelete={canDelete}
                vehicle
              />
            </div>
          )}

          {page === "payments" && (
            <div className="panel">
              <div className="panelhead">
                <div>
                  <h3>Data Pembayaran</h3>
                  <p>Ringkasan metode dan nilai pembayaran pelanggan</p>
                </div>
              </div>
              <CustomerTable
                rows={customers.filter((c) => c.payment?.payment_method)}
                onSelect={(c) => {
                  setSelected(c.id);
                  setPage("documents");
                }}
                onDelete={remove}
                onEdit={(c) => {
                  setForm({
                    ...empty,
                    ...c,
                    vehicle: { ...empty.vehicle, ...c.vehicle },
                    payment: { ...empty.payment, ...c.payment },
                  });
                  setShowForm(true);
                }}
                canDelete={canDelete}
                payment
              />
            </div>
          )}

          {page === "users" &&
            ["admin", "manager", "sales_manager"].includes(profile?.role) && (
              <UserManagement profile={profile} />
            )}

          {page === "settings" && (
            <SettingsPage
              profile={profile}
              session={session}
              manager={manager}
              onManagerChange={(val) => {
                setManager(val);
                localStorage.setItem("csa_manager", val);
              }}
              opStatus={opStatus}
              onOpStatusChange={setOpStatus}
            />
          )}
        </div>
      </main>

      {showForm && (
        <div className="modalback">
          <form className="modal" onSubmit={submit}>
            <div className="modalhead">
              <div>
                <h2>
                  {form.id ? "Edit Data Pelanggan" : "Input Data Pelanggan"}
                </h2>
                <p>Isi identitas pelanggan, kendaraan, dan pembayaran.</p>
              </div>
              <button
                type="button"
                className="iconbtn"
                onClick={() => setShowForm(false)}
              >
                <X />
              </button>
            </div>
            <div className="formscroll">
              <h4>01 · Identitas Pelanggan</h4>
              <div className="formgrid">
                <Field
                  label="Nama lengkap *"
                  value={form.full_name}
                  onChange={(v) => set("full_name", v)}
                  required
                />
                <Field
                  label="NIK"
                  value={form.nik}
                  onChange={(v) => set("nik", v)}
                />
                <Field
                  label="Tempat lahir"
                  value={form.birth_place}
                  onChange={(v) => set("birth_place", v)}
                />
                <Field
                  label="Tanggal lahir"
                  type="date"
                  value={form.birth_date}
                  onChange={(v) => set("birth_date", v)}
                />
                <Field
                  label="Pekerjaan"
                  value={form.occupation}
                  onChange={(v) => set("occupation", v)}
                />
                <Field
                  label="Nomor telepon"
                  value={form.phone}
                  onChange={(v) => set("phone", v)}
                />
                <Field
                  label="Email"
                  value={form.email}
                  onChange={(v) => set("email", v)}
                />
                <Field
                  label="Nama Sales Consultant"
                  value={form.sales_name}
                  onChange={(v) => set("sales_name", v)}
                />
                <div className="field full">
                  <label>Alamat</label>
                  <textarea
                    value={form.address}
                    onChange={(e) => set("address", e.target.value)}
                  />
                </div>
              </div>
              <h4>02 · Data Kendaraan</h4>
              <div className="formgrid">
                <Field
                  label="Model Chery"
                  value={form.vehicle.model}
                  onChange={(v) => setNested("vehicle", "model", v)}
                  placeholder="Contoh: TIGGO 8 CSH"
                />
                <Field
                  label="Tipe / Varian"
                  value={form.vehicle.variant}
                  onChange={(v) => setNested("vehicle", "variant", v)}
                />
                <Field
                  label="Warna"
                  value={form.vehicle.color}
                  onChange={(v) => setNested("vehicle", "color", v)}
                />
                <Field
                  label="Tahun"
                  value={form.vehicle.year}
                  onChange={(v) => setNested("vehicle", "year", v)}
                />
                <Field
                  label="Nomor rangka (VIN)"
                  value={form.vehicle.vin}
                  onChange={(v) => setNested("vehicle", "vin", v)}
                />
                <Field
                  label="Nomor mesin"
                  value={form.vehicle.engine_no}
                  onChange={(v) => setNested("vehicle", "engine_no", v)}
                />
                <Field
                  label="Nomor SPK"
                  value={form.vehicle.spk_no}
                  onChange={(v) => setNested("vehicle", "spk_no", v)}
                />
              </div>
              <h4>03 · Data Pembayaran</h4>
              <div className="formgrid">
                <Field
                  label="Harga kendaraan (Rp)"
                  value={form.payment.price}
                  onChange={(v) => setNested("payment", "price", v)}
                />
                <Field
                  label="Diskon (Rp)"
                  value={form.payment.discount}
                  onChange={(v) => setNested("payment", "discount", v)}
                />
                <Field
                  label="DP (Rp)"
                  value={form.payment.down_payment}
                  onChange={(v) => setNested("payment", "down_payment", v)}
                />
                <Field
                  label="Metode pembayaran"
                  value={form.payment.payment_method}
                  onChange={(v) => setNested("payment", "payment_method", v)}
                  placeholder="Cash / Kredit"
                />
                <Field
                  label="Nama leasing"
                  value={form.payment.leasing}
                  onChange={(v) => setNested("payment", "leasing", v)}
                />
                <Field
                  label="Nomor kwitansi"
                  value={form.payment.receipt_no}
                  onChange={(v) => setNested("payment", "receipt_no", v)}
                />
              </div>
            </div>
            <div className="modalfoot">
              <button
                type="button"
                className="secondary"
                onClick={() => setShowForm(false)}
              >
                Batal
              </button>
              <button className="primary" disabled={busy}>
                <Plus size={16} />
                {busy
                  ? "Menyimpan..."
                  : form.id
                  ? "Simpan Perubahan"
                  : "Simpan Data Pelanggan"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function Stat({ icon: Icon, label, value }) {
  return (
    <div className="stat">
      <div className="staticon">
        <Icon size={20} />
      </div>
      <div>
        <small>{label}</small>
        <strong>{value}</strong>
      </div>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  type = "text",
  required = false,
  placeholder = "",
}) {
  return (
    <div className="field">
      <label>{label}</label>
      <input
        type={type}
        value={value || ""}
        required={required}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

function CustomerTable({
  rows,
  onSelect,
  onDelete,
  onEdit,
  canDelete = false,
  vehicle = false,
  payment = false,
}) {
  return (
    <div className="tablewrap">
      <table>
        <thead>
          <tr>
            <th>Nama Pelanggan</th>
            <th>{vehicle ? "Kendaraan" : payment ? "Metode Bayar" : "NIK"}</th>
            <th>{vehicle ? "Nomor Rangka" : payment ? "DP" : "Telepon"}</th>
            <th>Sales</th>
            <th>Aksi</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((c) => (
            <tr key={c.id}>
              <td>
                <b>{c.full_name}</b>
                <small>{c.address || "Alamat belum diisi"}</small>
              </td>
              <td>
                {vehicle
                  ? c.vehicle?.model || "-"
                  : payment
                  ? c.payment?.payment_method || "-"
                  : c.nik || "-"}
              </td>
              <td>
                {vehicle
                  ? c.vehicle?.vin || "-"
                  : payment
                  ? c.payment?.down_payment
                    ? `Rp ${Number(c.payment.down_payment).toLocaleString("id-ID")}`
                    : "-"
                  : c.phone || "-"}
              </td>
              <td>{c.sales_name || "-"}</td>
              <td>
                <div className="actions">
                  <button
                    type="button"
                    title="Buat dokumen"
                    onClick={() => onSelect(c)}
                  >
                    <Files size={16} />
                  </button>
                  <button
                    type="button"
                    title="Edit data"
                    onClick={() => onEdit(c)}
                  >
                    <Settings size={16} />
                  </button>
                  {canDelete && (
                    <button
                      type="button"
                      title="Hapus"
                      onClick={() => onDelete(c)}
                    >
                      <Trash2 size={16} />
                    </button>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && (
        <div className="empty">
          Belum ada data. Klik Tambah Pelanggan untuk memulai.
        </div>
      )}
    </div>
  );
}
