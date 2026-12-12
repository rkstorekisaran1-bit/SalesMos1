import React, { useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  Camera,
  CheckCircle2,
  ClipboardList,
  FileCheck2,
  FilePlus2,
  MapPin,
  Plus,
  Settings,
  Target,
  AlertCircle,
  ArrowRight,
  Calendar,
} from "lucide-react";
import { apiRequest } from "./lib/apiClient.js";
import { getGeneratedMosDocs } from "./lib/mosDocuments.js";
import { extractSpkSummary } from "./lib/mosDocuments.js";
import { getSavedNeoCrmConfig } from "./lib/neoCrmApi.js";

function formatShortDate(iso) {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function isSameLocalDay(iso, ref = new Date()) {
  if (!iso) return false;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return false;
  return (
    d.getFullYear() === ref.getFullYear() &&
    d.getMonth() === ref.getMonth() &&
    d.getDate() === ref.getDate()
  );
}

function isSameLocalMonth(iso, ref = new Date()) {
  if (!iso) return false;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return false;
  return d.getFullYear() === ref.getFullYear() && d.getMonth() === ref.getMonth();
}

export default function SalesDashboard({
  profile,
  userId,
  opStatus,
  spkData,
  onNavigate,
  onSelectSpkForDoc,
}) {
  const [entries, setEntries] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [docsCount, setDocsCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const salesCode = String(profile?.dms_sales_code || profile?.initials || "")
    .trim()
    .toUpperCase();
  const neoCfg = useMemo(() => getSavedNeoCrmConfig(userId), [userId]);
  const hasNeo = Boolean(neoCfg?.cookie || neoCfg?.email);

  useEffect(() => {
    let cancelled = false;
    async function loadDashboardData() {
      setLoading(true);
      try {
        const [tplRes, entRes, docsRes] = await Promise.all([
          apiRequest("/api/monitoring/templates").catch(() => null),
          apiRequest(
            `/api/monitoring/entries${salesCode ? `?salesCode=${encodeURIComponent(salesCode)}` : ""}`
          ).catch(() => null),
          getGeneratedMosDocs().catch(() => []),
        ]);
        if (cancelled) return;
        if (Array.isArray(tplRes?.items)) setTemplates(tplRes.items);
        if (Array.isArray(entRes?.items)) setEntries(entRes.items);
        if (Array.isArray(docsRes)) setDocsCount(docsRes.length);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    loadDashboardData();
    return () => {
      cancelled = true;
    };
  }, [salesCode]);

  const templateTitleMap = useMemo(() => {
    const map = {};
    for (const t of templates) {
      map[t.slug] = t.title;
    }
    return map;
  }, [templates]);

  const now = new Date();
  const monthCount = useMemo(
    () => entries.filter((e) => isSameLocalMonth(e.activity_date || e.created_at, now)).length,
    [entries]
  );
  const todayCount = useMemo(
    () => entries.filter((e) => isSameLocalDay(e.activity_date || e.created_at, now)).length,
    [entries]
  );

  const recentEntries = useMemo(() => entries.slice(0, 5), [entries]);

  const recentSpks = useMemo(() => {
    const rows = Array.isArray(spkData?.rows) ? spkData.rows : [];
    const headers = Array.isArray(spkData?.headers) ? spkData.headers : [];
    return rows.slice(0, 4).map((row, idx) => ({
      row,
      idx,
      summary: extractSpkSummary(headers, row?.cells || []),
    }));
  }, [spkData]);

  return (
    <div className="sales-dash">
      {/* Header Workspace */}
      <section className="sales-hero">
        <div className="sales-hero-left">
          <div className="sales-hero-badges">
            <span className="sales-pill neutral">
              {salesCode ? `KODE SALES: ${salesCode}` : "SALES CONSULTANT"}
            </span>
            <span className={`sales-pill ${opStatus?.connected ? "ok" : "warn"}`}>
              <span className={`sales-dot ${opStatus?.connected ? "ok" : "warn"}`} />
              {opStatus?.connected ? "OP Terhubung" : "OP Belum Terhubung"}
            </span>
            <span className={`sales-pill ${hasNeo ? "ok" : "warn"}`}>
              <span className={`sales-dot ${hasNeo ? "ok" : "warn"}`} />
              {hasNeo ? `Neo CRM: ${neoCfg.email || "Aktif"}` : "Neo CRM Belum Login"}
            </span>
          </div>
          <h2>Halo, {profile?.full_name || "Tim Sales"}</h2>
          <p>
            Pantau aktivitas lapangan, sinkronkan prospek OP ke Neo CRM, dan buat dokumen SPK dari satu tempat.
          </p>
        </div>

        <div className="sales-hero-actions">
          <button
            type="button"
            className="primary"
            onClick={() => onNavigate("monitoring")}
          >
            <Plus size={16} />
            Catat Aktivitas
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => onNavigate("prospek")}
          >
            <Target size={16} />
            Data Prospek
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => onNavigate("mos-generator")}
          >
            <FilePlus2 size={16} />
            Buat Dokumen
          </button>
        </div>
      </section>

      {/* 4 KPI Cards */}
      <section className="sales-kpi-grid">
        <div className="sales-kpi-card">
          <div className="sales-kpi-top">
            <span className="sales-kpi-label">Aktivitas Bulan Ini</span>
            <div className="sales-kpi-icon">
              <Calendar size={17} />
            </div>
          </div>
          <div className="sales-kpi-value">{loading ? "..." : monthCount}</div>
          <div className="sales-kpi-sub">
            {loading ? "Memuat..." : `${todayCount} tercatat hari ini`}
          </div>
        </div>

        <div className="sales-kpi-card">
          <div className="sales-kpi-top">
            <span className="sales-kpi-label">Total Aktivitas</span>
            <div className="sales-kpi-icon">
              <BarChart3 size={17} />
            </div>
          </div>
          <div className="sales-kpi-value">{loading ? "..." : entries.length}</div>
          <div className="sales-kpi-sub">Tersimpan di Aktivitas Sales</div>
        </div>

        <div className="sales-kpi-card">
          <div className="sales-kpi-top">
            <span className="sales-kpi-label">Data SPK OP</span>
            <div className="sales-kpi-icon">
              <ClipboardList size={17} />
            </div>
          </div>
          <div className="sales-kpi-value">{spkData?.rows?.length || 0}</div>
          <div className="sales-kpi-sub">
            {spkData?.rows?.length ? "Siap dibuatkan dokumen" : "Muat di menu Data SPK"}
          </div>
        </div>

        <div className="sales-kpi-card">
          <div className="sales-kpi-top">
            <span className="sales-kpi-label">Dokumen Tergenerate</span>
            <div className="sales-kpi-icon">
              <FileCheck2 size={17} />
            </div>
          </div>
          <div className="sales-kpi-value">{loading ? "..." : docsCount}</div>
          <div className="sales-kpi-sub">Riwayat PDF / Word tersimpan</div>
        </div>
      </section>

      {/* Main 2-Column Grid */}
      <div className="sales-dash-grid">
        {/* Left: Aktivitas Terbaru */}
        <section className="panel sales-panel">
          <div className="panelhead">
            <div>
              <h3>Aktivitas Sales Terbaru</h3>
              <p>Catatan kunjungan, walk-in, dan follow-up terakhir Anda</p>
            </div>
            <button
              type="button"
              className="textbtn"
              onClick={() => onNavigate("monitoring")}
            >
              Lihat semua <ArrowRight size={14} />
            </button>
          </div>

          {loading ? (
            <div className="sales-empty">Memuat aktivitas sales...</div>
          ) : recentEntries.length === 0 ? (
            <div className="sales-empty">
              <p>Belum ada aktivitas tercatat.</p>
              <button
                type="button"
                className="secondary"
                onClick={() => onNavigate("monitoring")}
              >
                <Plus size={15} />
                Catat Aktivitas Pertama
              </button>
            </div>
          ) : (
            <div className="sales-list">
              {recentEntries.map((item) => {
                const d = item.data || {};
                const eventLabel = templateTitleMap[item.template_slug] || item.template_slug;
                const hasPhoto = Boolean(d.foto_konsumen || d.foto_test_drive || d.dokumentasi);
                const hasGps = Boolean(d.tagging_location);
                return (
                  <div key={item.id} className="sales-list-row">
                    <div className="sales-list-main">
                      <div className="sales-list-title-row">
                        <span className="sales-event-tag">{eventLabel}</span>
                        <strong>{d.nama_konsumen || d.nama_akun || "Tanpa Nama"}</strong>
                        {d.status_prospek && (
                          <span className="sales-status-chip">{d.status_prospek}</span>
                        )}
                      </div>
                      <div className="sales-list-meta">
                        <span>{formatShortDate(item.activity_date || item.created_at)}</span>
                        {d.tipe_kendaraan && <span>· {d.tipe_kendaraan}</span>}
                        {d.lokasi_engagement && <span>· {d.lokasi_engagement}</span>}
                      </div>
                    </div>
                    <div className="sales-list-indicators">
                      {hasPhoto && (
                        <span className="sales-icon-badge ok" title="Foto tersedia">
                          <Camera size={13} />
                        </span>
                      )}
                      {hasGps && (
                        <span className="sales-icon-badge ok" title="GPS tercatat">
                          <MapPin size={13} />
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Right: SPK Terbaru + Koneksi */}
        <div className="sales-side-col">
          <section className="panel sales-panel">
            <div className="panelhead">
              <div>
                <h3>SPK Terbaru</h3>
                <p>Pilih SPK untuk langsung generate dokumen</p>
              </div>
              <button
                type="button"
                className="textbtn"
                onClick={() => onNavigate("spk")}
              >
                Buka Data SPK <ArrowRight size={14} />
              </button>
            </div>

            {recentSpks.length === 0 ? (
              <div className="sales-empty">
                <p>Data SPK OP belum dimuat di sesi ini.</p>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => onNavigate("spk")}
                >
                  <ClipboardList size={15} />
                  Muat Data SPK
                </button>
              </div>
            ) : (
              <div className="sales-list">
                {recentSpks.map(({ row, idx, summary }) => (
                  <div key={row.id || idx} className="sales-list-row">
                    <div className="sales-list-main">
                      <div className="sales-list-title-row">
                        <span className="sales-event-tag">{summary?.spkNo || "SPK"}</span>
                        <strong>{summary?.customerName || "-"}</strong>
                      </div>
                      <div className="sales-list-meta">
                        <span>{summary?.model || "Unit belum diisi"}</span>
                        {summary?.color && <span>· {summary.color}</span>}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="secondary"
                      style={{ padding: "6px 10px", fontSize: 12, flexShrink: 0 }}
                      onClick={() => onSelectSpkForDoc(row)}
                    >
                      Buat Dokumen
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="panel sales-panel">
            <div className="panelhead" style={{ marginBottom: 12 }}>
              <div>
                <h3>Status Koneksi &amp; Alur Kerja</h3>
                <p>Pastikan akun OP &amp; Neo CRM aktif sebelum sinkronisasi</p>
              </div>
              <button
                type="button"
                className="textbtn"
                onClick={() => onNavigate("settings")}
              >
                <Settings size={14} /> Pengaturan
              </button>
            </div>

            <div className="sales-conn-list">
              <div className="sales-conn-item">
                {opStatus?.connected ? (
                  <CheckCircle2 size={16} color="#16a34a" />
                ) : (
                  <AlertCircle size={16} color="#d97706" />
                )}
                <div>
                  <strong>Akun OP MOS</strong>
                  <span>{opStatus?.connected ? "Siap tarik Prospek & SPK" : opStatus?.message || "Belum terhubung"}</span>
                </div>
              </div>

              <div className="sales-conn-item">
                {hasNeo ? (
                  <CheckCircle2 size={16} color="#16a34a" />
                ) : (
                  <AlertCircle size={16} color="#d97706" />
                )}
                <div>
                  <strong>Akun Neo CRM</strong>
                  <span>{hasNeo ? neoCfg.email || "Sesi aktif" : "Belum login di Pengaturan"}</span>
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
