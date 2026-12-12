import React, { useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import {
  Plus,
  RefreshCw,
  Search,
  ExternalLink,
  MapPin,
  Trash2,
  Download,
  Camera,
  X,
  ChevronLeft,
  ChevronRight,
  FolderPlus,
  AlertTriangle,
  CheckCircle2,
} from "lucide-react";
import { apiRequest } from "./lib/apiClient.js";
import { compressImageToWebp } from "./lib/imageWebp.js";

const PAGE_SIZE = 10;

function formatDateTimeLocal(date = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

function formatDisplayDate(iso) {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString("id-ID", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function buildMapsUrl(coordStr = "") {
  const m = String(coordStr || "").match(/(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
  return m ? `https://www.google.com/maps?q=${m[1]},${m[2]}` : "";
}

export default function MonitoringPage({ profile, initialFocus = null }) {
  const role = String(profile?.role || "sales").toLowerCase();
  const isManagerOrAdmin = ["admin", "manager", "sales_manager"].includes(role);
  const defaultSalesCode = String(profile?.dms_sales_code || profile?.initials || "")
    .trim()
    .toUpperCase();
  const pendingSearchRef = React.useRef(null);

  const [migrated, setMigrated] = useState(true);
  const [templates, setTemplates] = useState([]);
  const [activeSlug, setActiveSlug] = useState("");
  const [userSalesCode, setUserSalesCode] = useState(defaultSalesCode);
  const [defaultSpvName, setDefaultSpvName] = useState("");

  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [salesFilter, setSalesFilter] = useState(() =>
    isManagerOrAdmin ? "" : defaultSalesCode
  );
  const [page, setPage] = useState(1);

  // Modal Input Aktivitas
  const [showInputModal, setShowInputModal] = useState(false);
  const [savingEntry, setSavingEntry] = useState(false);
  const [uploadingField, setUploadingField] = useState("");
  const [entryMeta, setEntryMeta] = useState({
    sales_code: "",
    sales_name: "",
    spv_name: "",
    activity_date: "",
  });
  const [entryData, setEntryData] = useState({});
  const [modalError, setModalError] = useState("");

  // Modal Tambah Event Baru (Admin/SPV)
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [newTplTitle, setNewTplTitle] = useState("");
  const [newTplDesc, setNewTplDesc] = useState("");
  const [newTplFields, setNewTplFields] = useState([
    { key: "nama_konsumen", label: "Nama Konsumen", type: "text", optionsText: "", required: true },
    { key: "foto", label: "Foto Dokumentasi", type: "image_webp", optionsText: "", required: false },
  ]);
  const [savingTpl, setSavingTpl] = useState(false);

  async function loadTemplates() {
    try {
      const res = await apiRequest("/api/monitoring/templates");
      setMigrated(res?.migrated !== false);
      const list = Array.isArray(res?.items) ? res.items : [];
      setTemplates(list);
      if (res?.userSalesCode) setUserSalesCode(res.userSalesCode);
      if (res?.spvName) setDefaultSpvName(res.spvName);
      if (list.length > 0 && !activeSlug) {
        setActiveSlug(list[0].slug);
      }
    } catch (err) {
      setError(err?.message || "Gagal memuat daftar event monitoring.");
    }
  }

  async function loadEntries(slug = activeSlug, codeOverride) {
    if (!slug) return;
    setLoading(true);
    setError("");
    try {
      const qs = new URLSearchParams({ slug });
      const code = codeOverride !== undefined ? codeOverride : isManagerOrAdmin ? salesFilter : userSalesCode;
      if (code) qs.set("salesCode", code);
      const res = await apiRequest(`/api/monitoring/entries?${qs.toString()}`);
      setMigrated(res?.migrated !== false);
      setEntries(Array.isArray(res?.items) ? res.items : []);
    } catch (err) {
      setError(err?.message || "Gagal memuat data aktivitas.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadTemplates();
  }, []);

  useEffect(() => {
    if (activeSlug) {
      setPage(1);
      if (pendingSearchRef.current !== null) {
        setSearch(pendingSearchRef.current);
        pendingSearchRef.current = null;
      } else {
        setSearch("");
      }
      loadEntries(activeSlug);
    }
  }, [activeSlug]);

  useEffect(() => {
    if (!initialFocus?.ts) return;
    const nextCode = isManagerOrAdmin ? (initialFocus.salesCode || "") : defaultSalesCode;
    const nextSearch = initialFocus.search || "";
    if (isManagerOrAdmin) setSalesFilter(nextCode);
    setPage(1);
    if (initialFocus.slug && initialFocus.slug !== activeSlug) {
      pendingSearchRef.current = nextSearch;
      setActiveSlug(initialFocus.slug);
    } else {
      setSearch(nextSearch);
      if (activeSlug) loadEntries(activeSlug, nextCode);
    }
  }, [initialFocus?.ts]);

  const activeTemplate = useMemo(
    () => templates.find((t) => t.slug === activeSlug) || null,
    [templates, activeSlug]
  );

  const activeFields = useMemo(
    () => (Array.isArray(activeTemplate?.fields) ? activeTemplate.fields : []),
    [activeTemplate]
  );

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter((row) => {
      const base = `${row.sales_code || ""} ${row.sales_name || ""} ${row.spv_name || ""}`;
      const dyn = Object.values(row.data || {}).join(" ");
      return `${base} ${dyn}`.toLowerCase().includes(q);
    });
  }, [entries, search]);

  const totalPages = Math.max(1, Math.ceil(filteredEntries.length / PAGE_SIZE));
  const pagedEntries = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return filteredEntries.slice(start, start + PAGE_SIZE);
  }, [filteredEntries, page]);

  function openInputModal() {
    setModalError("");
    setEntryMeta({
      sales_code: userSalesCode || "",
      sales_name: profile?.full_name || "",
      spv_name: defaultSpvName || "",
      activity_date: formatDateTimeLocal(new Date()),
    });
    const init = {};
    for (const f of activeFields) {
      init[f.key] = "";
    }
    setEntryData(init);
    setShowInputModal(true);
  }

  async function handleWebpUpload(fieldKey, file) {
    if (!file) return;
    setUploadingField(fieldKey);
    setModalError("");
    try {
      const compressed = await compressImageToWebp(file, { maxWidth: 1280, quality: 0.8 });
      const res = await apiRequest("/api/monitoring/upload", {
        method: "POST",
        body: {
          slug: activeSlug || "general",
          base64: compressed.base64,
        },
      });
      setEntryData((prev) => ({
        ...prev,
        [fieldKey]: res.url,
        [`${fieldKey}_kb`]: compressed.sizeKB,
      }));
    } catch (err) {
      setModalError(err?.message || "Gagal mengunggah gambar WebP.");
    } finally {
      setUploadingField("");
    }
  }

  function handleGetGps(fieldKey) {
    if (!navigator.geolocation) {
      setModalError("Browser tidak mendukung GPS.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = `${pos.coords.latitude.toFixed(6)}, ${pos.coords.longitude.toFixed(6)}`;
        setEntryData((prev) => ({
          ...prev,
          [fieldKey]: coords,
          geo_meta: {
            accuracy: typeof pos.coords.accuracy === "number" ? Math.round(pos.coords.accuracy) : null,
            altitude: typeof pos.coords.altitude === "number" ? Math.round(pos.coords.altitude) : null,
            speed: typeof pos.coords.speed === "number" ? Number(pos.coords.speed.toFixed(2)) : null,
            captured_at: new Date().toISOString(),
            source: "gps_browser",
          },
        }));
      },
      (err) => {
        setModalError("Gagal mengambil lokasi GPS: " + (err?.message || "Izin ditolak"));
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  }

  async function handleSaveEntry(e) {
    e.preventDefault();
    setModalError("");
    for (const f of activeFields) {
      if (f.required && !String(entryData[f.key] || "").trim()) {
        setModalError(`Kolom "${f.label}" wajib diisi.`);
        return;
      }
    }
    setSavingEntry(true);
    try {
      const cleanData = { ...entryData };
      for (const k of Object.keys(cleanData)) {
        if (k.endsWith("_kb")) delete cleanData[k];
      }
      await apiRequest("/api/monitoring/entries", {
        method: "POST",
        body: {
          template_id: activeTemplate?.id || null,
          template_slug: activeSlug,
          sales_code: entryMeta.sales_code,
          sales_name: entryMeta.sales_name,
          spv_name: entryMeta.spv_name,
          activity_date: entryMeta.activity_date
            ? new Date(entryMeta.activity_date).toISOString()
            : new Date().toISOString(),
          data: cleanData,
        },
      });
      setShowInputModal(false);
      setNotice(`Aktivitas ${activeTemplate?.title || ""} berhasil disimpan ke Supabase.`);
      loadEntries(activeSlug);
    } catch (err) {
      setModalError(err?.message || "Gagal menyimpan aktivitas.");
    } finally {
      setSavingEntry(false);
    }
  }

  async function handleDeleteEntry(row) {
    if (!confirm("Hapus aktivitas ini?")) return;
    try {
      await apiRequest(`/api/monitoring/entries/${encodeURIComponent(row.id)}`, {
        method: "DELETE",
      });
      setEntries((prev) => prev.filter((x) => x.id !== row.id));
    } catch (err) {
      setError(err?.message || "Gagal menghapus aktivitas.");
    }
  }

  async function handleCreateTemplate(e) {
    e.preventDefault();
    setModalError("");
    const fields = newTplFields
      .filter((f) => f.label.trim())
      .map((f) => ({
        key: String(f.key || f.label)
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "_")
          .replace(/^_+|_+$/g, ""),
        label: f.label.trim(),
        type: f.type,
        required: Boolean(f.required),
        ...(f.type === "select"
          ? {
              options: String(f.optionsText || "")
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean),
            }
          : {}),
      }));

    if (!newTplTitle.trim() || fields.length === 0) {
      setModalError("Nama event dan minimal 1 kolom wajib diisi.");
      return;
    }

    setSavingTpl(true);
    try {
      const res = await apiRequest("/api/monitoring/templates", {
        method: "POST",
        body: {
          title: newTplTitle.trim(),
          description: newTplDesc.trim(),
          fields,
          sort_order: templates.length + 1,
        },
      });
      setShowTemplateModal(false);
      setNewTplTitle("");
      setNewTplDesc("");
      await loadTemplates();
      if (res?.item?.slug) setActiveSlug(res.item.slug);
      setNotice(`Event baru "${res?.item?.title}" berhasil dibuat.`);
    } catch (err) {
      setModalError(err?.message || "Gagal membuat event baru.");
    } finally {
      setSavingTpl(false);
    }
  }

  function handleExportExcel() {
    if (filteredEntries.length === 0) return;
    const exportRows = filteredEntries.map((row) => {
      const out = {
        Tanggal: formatDisplayDate(row.activity_date),
        "Kode Sales": row.sales_code || "",
        "Nama Sales": row.sales_name || "",
        "Nama SPV": row.spv_name || "",
      };
      for (const f of activeFields) {
        out[f.label] = row.data?.[f.key] ?? "";
      }
      return out;
    });
    const ws = XLSX.utils.json_to_sheet(exportRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, activeTemplate?.title || "Aktivitas");
    XLSX.writeFile(wb, `Aktivitas_${activeSlug || "sales"}_${new Date().toISOString().slice(0, 10)}.xlsx`);
  }

  const todayEntriesCount = useMemo(() => {
    const now = new Date();
    return entries.filter((item) => {
      const d = new Date(item.activity_date || item.created_at);
      return (
        !Number.isNaN(d.getTime()) &&
        d.getFullYear() === now.getFullYear() &&
        d.getMonth() === now.getMonth() &&
        d.getDate() === now.getDate()
      );
    }).length;
  }, [entries]);

  return (
    <div className="panel">
      <div className="mon-header">
        <div>
          <div className="mon-title-row">
            <h3>Aktivitas Sales</h3>
            <span className="mon-code-pill">
              {isManagerOrAdmin
                ? "MODE SPV / ADMIN"
                : userSalesCode
                ? `KODE: ${userSalesCode}`
                : "SALES"}
            </span>
          </div>
          <p className="mon-subtitle">
            Catat kunjungan, walk-in, livestream, dan konten harian lengkap dengan foto &amp; lokasi GPS.
          </p>
        </div>

        <div className="mon-actions">
          {isManagerOrAdmin && migrated && (
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setModalError("");
                setShowTemplateModal(true);
              }}
            >
              <FolderPlus size={15} /> Tambah Event
            </button>
          )}
          <button
            type="button"
            className="secondary"
            disabled={filteredEntries.length === 0}
            onClick={handleExportExcel}
          >
            <Download size={15} /> Export Excel
          </button>
          <button
            type="button"
            className="primary"
            disabled={!migrated || !activeTemplate}
            onClick={openInputModal}
          >
            <Plus size={15} /> Input {activeTemplate?.title || "Aktivitas"}
          </button>
        </div>
      </div>

      {!migrated && (
        <div
          className="notice"
          style={{
            background: "#fffbeb",
            borderColor: "#fcd34d",
            color: "#92400e",
            marginBottom: 14,
            alignItems: "flex-start",
          }}
        >
          <span style={{ display: "flex", gap: 8 }}>
            <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>
              Tabel Supabase belum dibuat. Jalankan file{" "}
              <code>supabase/migration_monitoring_supabase.sql</code> di{" "}
              <b>Supabase → SQL Editor</b> lalu klik Refresh.
            </span>
          </span>
        </div>
      )}

      {error && (
        <div
          className="notice"
          style={{ background: "#fee2e2", borderColor: "#fecaca", color: "#991b1b", marginBottom: 14 }}
        >
          <span>{error}</span>
          <button type="button" onClick={() => setError("")}>×</button>
        </div>
      )}

      {notice && (
        <div className="notice" style={{ marginBottom: 14 }}>
          <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <CheckCircle2 size={16} /> {notice}
          </span>
          <button type="button" onClick={() => setNotice("")}>×</button>
        </div>
      )}

      {/* Segmented Event Tabs + Ringkasan Event Aktif */}
      <div className="mon-tabs-wrap">
        <div className="mon-tabs" role="tablist" aria-label="Jenis Event Aktivitas">
          {templates.map((tpl) => {
            const isActive = activeSlug === tpl.slug;
            return (
              <button
                key={tpl.slug}
                type="button"
                role="tab"
                aria-selected={isActive}
                className={`mon-tab ${isActive ? "active" : ""}`}
                onClick={() => setActiveSlug(tpl.slug)}
              >
                {isActive && <span className="mon-tab-dot" />}
                {tpl.title}
              </button>
            );
          })}
        </div>

        <div className="mon-summary-pills">
          <span className="mon-stat-pill">
            Total: <strong>{filteredEntries.length}</strong>
          </span>
          <span className="mon-stat-pill">
            Hari Ini: <strong>{todayEntriesCount}</strong>
          </span>
        </div>
      </div>

      {/* Search & Filter */}
      <div className="toolbar">
        <div className="search">
          <Search size={16} color="var(--muted)" />
          <input
            placeholder="Cari nama sales, konsumen, akun, tipe, atau lokasi..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          {isManagerOrAdmin && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                loadEntries(activeSlug, salesFilter.trim().toUpperCase());
              }}
              style={{ display: "flex", gap: 6 }}
            >
              <input
                className="shortinput"
                placeholder="Kode Sales (kosong = semua)"
                value={salesFilter}
                onChange={(e) => setSalesFilter(e.target.value.toUpperCase())}
              />
              <button type="submit" className="secondary">
                Filter
              </button>
            </form>
          )}
          <button
            type="button"
            className="secondary"
            disabled={loading}
            onClick={() => loadEntries(activeSlug)}
          >
            <RefreshCw size={15} /> {loading ? "Memuat..." : "Refresh"}
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="tablewrap desktop-only">
        <table>
          <thead>
            <tr>
              <th>Tanggal</th>
              <th>Kode &amp; Sales</th>
              {activeFields.map((f) => (
                <th key={f.key}>{f.label}</th>
              ))}
              <th>Aksi</th>
            </tr>
          </thead>
          <tbody>
            {pagedEntries.map((row) => {
              const canDel = isManagerOrAdmin || row.created_by === profile?.id;
              const isFocused = initialFocus?.entryId && row.id === initialFocus.entryId;
              return (
                <tr key={row.id} style={isFocused ? { background: "#eff6ff" } : undefined}>
                  <td style={{ whiteSpace: "nowrap" }}>{formatDisplayDate(row.activity_date)}</td>
                  <td>
                    <b>{row.sales_code || "-"}</b> · {row.sales_name || "-"}
                    {row.spv_name && (
                      <div style={{ fontSize: 11, color: "#64748b" }}>SPV: {row.spv_name}</div>
                    )}
                  </td>
                  {activeFields.map((f) => {
                    const val = row.data?.[f.key];
                    if (!val) return <td key={f.key}>-</td>;
                    if (f.type === "image_webp") {
                      return (
                        <td key={f.key}>
                          <a
                            href={val}
                            target="_blank"
                            rel="noreferrer"
                            className="secondary"
                            style={{ padding: "4px 8px", fontSize: 11, textDecoration: "none" }}
                          >
                            <ExternalLink size={12} /> Foto WebP
                          </a>
                        </td>
                      );
                    }
                    if (f.type === "url") {
                      return (
                        <td key={f.key}>
                          <a
                            href={val}
                            target="_blank"
                            rel="noreferrer"
                            className="secondary"
                            style={{ padding: "4px 8px", fontSize: 11, textDecoration: "none" }}
                          >
                            <ExternalLink size={12} /> Buka Link
                          </a>
                        </td>
                      );
                    }
                    if (f.type === "location") {
                      const mapsUrl = buildMapsUrl(val);
                      return (
                        <td key={f.key}>
                          {mapsUrl ? (
                            <a
                              href={mapsUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="secondary"
                              style={{ padding: "4px 8px", fontSize: 11, textDecoration: "none" }}
                            >
                              <MapPin size={12} /> Maps
                            </a>
                          ) : (
                            val
                          )}
                        </td>
                      );
                    }
                    return <td key={f.key}>{String(val)}</td>;
                  })}
                  <td>
                    {canDel ? (
                      <button
                        type="button"
                        className="iconbtn del"
                        onClick={() => handleDeleteEntry(row)}
                        title="Hapus"
                      >
                        <Trash2 size={15} />
                      </button>
                    ) : (
                      "-"
                    )}
                  </td>
                </tr>
              );
            })}
            {pagedEntries.length === 0 && (
              <tr>
                <td
                  colSpan={activeFields.length + 3}
                  style={{ textAlign: "center", padding: 32, color: "var(--muted)" }}
                >
                  {loading
                    ? "Memuat data aktivitas..."
                    : "Belum ada aktivitas tercatat pada event ini. Klik '+ Input' untuk mulai."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Mobile Card View */}
      <div className="mobile-only mob-card-list">
        {pagedEntries.map((row) => {
          const canDel = isManagerOrAdmin || row.created_by === profile?.id;
          return (
            <div key={`mob-${row.id}`} className="mob-card">
              <div className="mob-card-head">
                <div>
                  <div className="mob-card-title">
                    {row.sales_code || "-"} · {row.sales_name || "-"}
                  </div>
                  <div className="mob-card-sub">
                    {formatDisplayDate(row.activity_date)}
                    {row.spv_name ? ` · SPV: ${row.spv_name}` : ""}
                  </div>
                </div>
                {canDel && (
                  <button
                    type="button"
                    className="iconbtn del"
                    onClick={() => handleDeleteEntry(row)}
                    title="Hapus"
                  >
                    <Trash2 size={15} />
                  </button>
                )}
              </div>

              <div className="mob-card-grid">
                {activeFields.map((f) => {
                  const val = row.data?.[f.key];
                  const isWide = f.type === "textarea" || f.key === "alamat" || f.key === "catatan_op";
                  return (
                    <div
                      key={f.key}
                      className={`mob-card-item ${isWide ? "full" : ""}`}
                    >
                      <span className="mob-card-label">{f.label}</span>
                      <span className="mob-card-val">
                        {!val ? (
                          "-"
                        ) : f.type === "image_webp" ? (
                          <a
                            href={val}
                            target="_blank"
                            rel="noreferrer"
                            className="secondary"
                            style={{ padding: "4px 8px", fontSize: 11, textDecoration: "none" }}
                          >
                            <ExternalLink size={12} /> Foto WebP
                          </a>
                        ) : f.type === "url" ? (
                          <a
                            href={val}
                            target="_blank"
                            rel="noreferrer"
                            className="secondary"
                            style={{ padding: "4px 8px", fontSize: 11, textDecoration: "none" }}
                          >
                            <ExternalLink size={12} /> Buka Link
                          </a>
                        ) : f.type === "location" ? (
                          buildMapsUrl(val) ? (
                            <a
                              href={buildMapsUrl(val)}
                              target="_blank"
                              rel="noreferrer"
                              className="secondary"
                              style={{ padding: "4px 8px", fontSize: 11, textDecoration: "none" }}
                            >
                              <MapPin size={12} /> Maps
                            </a>
                          ) : (
                            String(val)
                          )
                        ) : (
                          String(val)
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
        {pagedEntries.length === 0 && (
          <div className="mob-card" style={{ textAlign: "center", padding: 24, color: "var(--muted)" }}>
            {loading
              ? "Memuat data aktivitas..."
              : "Belum ada aktivitas tercatat pada event ini. Klik '+ Input' untuk mulai."}
          </div>
        )}
      </div>

      {/* Pagination */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginTop: 12,
          paddingTop: 12,
          borderTop: "1px solid #edf0f3",
          fontSize: 12,
          color: "#475569",
        }}
      >
        <div>
          Total <b>{filteredEntries.length}</b> aktivitas
        </div>
        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <button
            type="button"
            className="secondary"
            style={{ padding: "6px 10px" }}
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            <ChevronLeft size={14} /> Prev
          </button>
          <span style={{ padding: "0 8px", fontWeight: 600 }}>
            {page} / {totalPages}
          </span>
          <button
            type="button"
            className="secondary"
            style={{ padding: "6px 10px" }}
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          >
            Next <ChevronRight size={14} />
          </button>
        </div>
      </div>

      {/* Modal Input Aktivitas */}
      {showInputModal && activeTemplate && (
        <div className="modalback">
          <form className="modal" style={{ width: "min(760px, 100%)" }} onSubmit={handleSaveEntry}>
            <div className="modalhead">
              <div>
                <h2>Input {activeTemplate.title}</h2>
                <p>{activeTemplate.description || "Isi laporan aktivitas untuk disimpan ke Supabase."}</p>
              </div>
              <button type="button" className="iconbtn" onClick={() => setShowInputModal(false)}>
                <X size={18} />
              </button>
            </div>

            <div style={{ padding: "16px 22px", overflowY: "auto", flex: 1 }}>
              {modalError && (
                <div
                  className="notice"
                  style={{ background: "#fee2e2", borderColor: "#fecaca", color: "#991b1b", marginBottom: 12 }}
                >
                  <span>{modalError}</span>
                </div>
              )}

              {/* Identitas Otomatis */}
              <div
                style={{
                  background: "#f8fafc",
                  border: "1px solid #e2e8f0",
                  borderRadius: 10,
                  padding: 12,
                  marginBottom: 14,
                }}
              >
                <div className="formgrid">
                  <div className="field">
                    <label>Kode Sales (Otomatis)</label>
                    <input
                      value={entryMeta.sales_code}
                      onChange={(e) =>
                        setEntryMeta((p) => ({ ...p, sales_code: e.target.value.toUpperCase() }))
                      }
                      placeholder="ALX"
                    />
                  </div>
                  <div className="field">
                    <label>Nama Sales (Otomatis)</label>
                    <input
                      value={entryMeta.sales_name}
                      onChange={(e) => setEntryMeta((p) => ({ ...p, sales_name: e.target.value }))}
                    />
                  </div>
                  <div className="field">
                    <label>Nama SPV</label>
                    <input
                      value={entryMeta.spv_name}
                      onChange={(e) => setEntryMeta((p) => ({ ...p, spv_name: e.target.value }))}
                      placeholder="Nama SPV"
                    />
                  </div>
                  <div className="field">
                    <label>Tanggal &amp; Jam</label>
                    <input
                      type="datetime-local"
                      value={entryMeta.activity_date}
                      onChange={(e) => setEntryMeta((p) => ({ ...p, activity_date: e.target.value }))}
                    />
                  </div>
                </div>
              </div>

              {/* Dynamic Event Fields */}
              <div className="formgrid">
                {activeFields.map((f) => {
                  const isWide = f.type === "image_webp" || f.type === "url" || f.type === "location";
                  return (
                    <div
                      className="field"
                      key={f.key}
                      style={isWide ? { gridColumn: "1 / -1" } : undefined}
                    >
                      <label>
                        {f.label}
                        {f.required ? " *" : ""}
                      </label>

                      {f.type === "select" ? (
                        <select
                          value={entryData[f.key] || ""}
                          onChange={(e) =>
                            setEntryData((p) => ({ ...p, [f.key]: e.target.value }))
                          }
                        >
                          <option value="">-- Pilih --</option>
                          {(f.options || []).map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      ) : f.type === "location" ? (
                        <div style={{ display: "flex", gap: 8 }}>
                          <input
                            style={{ flex: 1 }}
                            placeholder="Contoh: 3.538187, 98.703290"
                            value={entryData[f.key] || ""}
                            onChange={(e) =>
                              setEntryData((p) => ({ ...p, [f.key]: e.target.value }))
                            }
                          />
                          <button
                            type="button"
                            className="secondary"
                            onClick={() => handleGetGps(f.key)}
                          >
                            <MapPin size={14} /> Ambil GPS
                          </button>
                        </div>
                      ) : f.type === "image_webp" ? (
                        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                          <label
                            className="secondary"
                            style={{ cursor: "pointer", margin: 0, display: "inline-flex", alignItems: "center", gap: 6 }}
                          >
                            <Camera size={14} />
                            {uploadingField === f.key ? "Mengompres ke WebP..." : "Pilih / Ambil Foto"}
                            <input
                              type="file"
                              accept="image/*"
                              capture="environment"
                              style={{ display: "none" }}
                              disabled={uploadingField === f.key}
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                e.target.value = "";
                                handleWebpUpload(f.key, file);
                              }}
                            />
                          </label>
                          {entryData[f.key] && (
                            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                              <img
                                src={entryData[f.key]}
                                alt={f.label}
                                style={{ height: 46, width: 46, objectFit: "cover", borderRadius: 6, border: "1px solid #cbd5e1" }}
                              />
                              <span style={{ fontSize: 11, color: "#047857", fontWeight: 600 }}>
                                Tersimpan (.webp{entryData[`${f.key}_kb`] ? ` · ${entryData[`${f.key}_kb`]} KB` : ""})
                              </span>
                            </div>
                          )}
                        </div>
                      ) : (
                        <input
                          type={f.type === "number" ? "number" : f.type === "date" ? "date" : "text"}
                          placeholder={f.placeholder || ""}
                          value={entryData[f.key] || ""}
                          onChange={(e) =>
                            setEntryData((p) => ({ ...p, [f.key]: e.target.value }))
                          }
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="modalfoot">
              <button type="button" className="secondary" onClick={() => setShowInputModal(false)}>
                Batal
              </button>
              <button type="submit" className="primary" disabled={savingEntry || Boolean(uploadingField)}>
                {savingEntry ? "Menyimpan..." : "Simpan Aktivitas"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Tambah Event Baru (Admin / SPV) */}
      {showTemplateModal && (
        <div className="modalback">
          <form className="modal" style={{ width: "min(740px, 100%)" }} onSubmit={handleCreateTemplate}>
            <div className="modalhead">
              <div>
                <h2>Tambah Jenis Event Monitoring Baru</h2>
                <p>Buat form monitoring baru tanpa perlu ubah database atau kode.</p>
              </div>
              <button type="button" className="iconbtn" onClick={() => setShowTemplateModal(false)}>
                <X size={18} />
              </button>
            </div>

            <div style={{ padding: "16px 22px", overflowY: "auto", flex: 1 }}>
              {modalError && (
                <div
                  className="notice"
                  style={{ background: "#fee2e2", borderColor: "#fecaca", color: "#991b1b", marginBottom: 12 }}
                >
                  <span>{modalError}</span>
                </div>
              )}

              <div className="formgrid">
                <div className="field">
                  <label>Nama Event *</label>
                  <input
                    required
                    placeholder="Contoh: Pameran Mall"
                    value={newTplTitle}
                    onChange={(e) => setNewTplTitle(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Deskripsi Singkat</label>
                  <input
                    placeholder="Keterangan singkat event"
                    value={newTplDesc}
                    onChange={(e) => setNewTplDesc(e.target.value)}
                  />
                </div>
              </div>

              <div style={{ marginTop: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                  <b style={{ fontSize: 12 }}>Daftar Kolom Form</b>
                  <button
                    type="button"
                    className="secondary"
                    style={{ padding: "5px 10px", fontSize: 11 }}
                    onClick={() =>
                      setNewTplFields((p) => [
                        ...p,
                        { key: "", label: "", type: "text", optionsText: "", required: false },
                      ])
                    }
                  >
                    <Plus size={13} /> Tambah Kolom
                  </button>
                </div>

                <div style={{ display: "grid", gap: 8 }}>
                  {newTplFields.map((col, idx) => (
                    <div
                      key={idx}
                      style={{
                        display: "grid",
                        gridTemplateColumns: "1fr 140px 1fr auto",
                        gap: 8,
                        alignItems: "center",
                      }}
                    >
                      <input
                        className="shortinput"
                        placeholder="Label kolom (mis. Nama Lokasi)"
                        value={col.label}
                        onChange={(e) =>
                          setNewTplFields((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x))
                          )
                        }
                      />
                      <select
                        className="shortinput"
                        value={col.type}
                        onChange={(e) =>
                          setNewTplFields((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, type: e.target.value } : x))
                          )
                        }
                      >
                        <option value="text">Teks</option>
                        <option value="number">Angka</option>
                        <option value="date">Tanggal</option>
                        <option value="select">Pilihan Dropdown</option>
                        <option value="url">Link URL</option>
                        <option value="location">Lokasi GPS</option>
                        <option value="image_webp">Foto (.webp)</option>
                      </select>
                      {col.type === "select" ? (
                        <input
                          className="shortinput"
                          placeholder="Opsi pisah koma (A, B, C)"
                          value={col.optionsText}
                          onChange={(e) =>
                            setNewTplFields((prev) =>
                              prev.map((x, i) =>
                                i === idx ? { ...x, optionsText: e.target.value } : x
                              )
                            )
                          }
                        />
                      ) : (
                        <label style={{ fontSize: 11, display: "flex", alignItems: "center", gap: 5 }}>
                          <input
                            type="checkbox"
                            checked={Boolean(col.required)}
                            onChange={(e) =>
                              setNewTplFields((prev) =>
                                prev.map((x, i) =>
                                  i === idx ? { ...x, required: e.target.checked } : x
                                )
                              )
                            }
                          />
                          Wajib diisi
                        </label>
                      )}
                      <button
                        type="button"
                        className="iconbtn del"
                        onClick={() =>
                          setNewTplFields((prev) => prev.filter((_, i) => i !== idx))
                        }
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="modalfoot">
              <button type="button" className="secondary" onClick={() => setShowTemplateModal(false)}>
                Batal
              </button>
              <button type="submit" className="primary" disabled={savingTpl}>
                {savingTpl ? "Menyimpan Event..." : "Simpan Event Baru"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
