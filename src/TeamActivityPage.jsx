import React, { useEffect, useMemo, useState } from "react";
import { RefreshCw, Search, Users, FileCheck2, Activity } from "lucide-react";
import { getSalesActivityLogs } from "./lib/activityLog.js";
import { getGeneratedMosDocs } from "./lib/mosDocuments.js";
import { apiRequest, isApiCloudConfigured } from "./lib/apiClient.js";

const actionLabels = {
  generate_doc: "Generate Dokumen",
  edit_doc: "Edit Dokumen",
  delete_doc: "Hapus Dokumen",
};

export default function TeamActivityPage({ profile }) {
  const [logs, setLogs] = useState([]);
  const [docs, setDocs] = useState([]);
  const [teamUsers, setTeamUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedSpv, setSelectedSpv] = useState("all");
  const [selectedSales, setSelectedSales] = useState("all");
  const [search, setSearch] = useState("");

  const role = profile?.role || "sales";
  const isManagerOrAdmin = role === "admin" || role === "manager";
  const isSpv = role === "sales_manager";

  async function loadData() {
    setLoading(true);
    setError("");
    try {
      const [activityData, docsData] = await Promise.all([
        getSalesActivityLogs(),
        getGeneratedMosDocs(),
      ]);

      // Jika dokumen lama belum punya log di sales_activity_logs, tampilkan dari data dokumen tergenerate
      const mergedLogs = [...activityData];
      if (mergedLogs.length === 0 && docsData.length > 0) {
        for (const d of docsData) {
          mergedLogs.push({
            id: `doc-log-${d.id}`,
            user_id: d.created_by || null,
            user_name: d.sales_name || "Sales",
            spv_id: null,
            action: "generate_doc",
            template_name: d.template_name,
            applicant_name: d.applicant_name,
            spk_no: d.spk_no || null,
            created_at: d.updated_at || d.created_at,
          });
        }
      }

      setLogs(mergedLogs);
      setDocs(docsData);

      if (isApiCloudConfigured()) {
        const res = await apiRequest("/api/team-members");
        setTeamUsers(res?.items || []);
      } else {
        setTeamUsers([]);
      }
    } catch (err) {
      setError(err?.message || "Gagal memuat aktivitas tim.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  const spvList = useMemo(
    () => teamUsers.filter((u) => u.role === "sales_manager"),
    [teamUsers]
  );

  // Sales yang boleh dilihat sesuai role (Manager/Admin = semua; SPV = hanya kelompoknya)
  const visibleSalesUsers = useMemo(() => {
    const allSales = teamUsers.filter((u) => u.role === "sales" || u.role === "sales_manager");
    if (isManagerOrAdmin) {
      if (selectedSpv === "all") return allSales;
      return allSales.filter((u) => u.reports_to === selectedSpv || u.id === selectedSpv);
    }
    if (isSpv) {
      return allSales.filter((u) => u.reports_to === profile?.id || u.id === profile?.id);
    }
    return allSales.filter((u) => u.id === profile?.id);
  }, [teamUsers, isManagerOrAdmin, isSpv, selectedSpv, profile?.id]);

  const visibleUserIds = useMemo(
    () => new Set(visibleSalesUsers.map((u) => u.id)),
    [visibleSalesUsers]
  );

  const visibleLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((log) => {
      if (!isManagerOrAdmin && log.user_id && !visibleUserIds.has(log.user_id) && log.spv_id !== profile?.id) {
        return false;
      }
      if (isManagerOrAdmin && selectedSpv !== "all") {
        if (!visibleUserIds.has(log.user_id) && log.spv_id !== selectedSpv) return false;
      }
      if (selectedSales !== "all" && log.user_id !== selectedSales) return false;
      if (!q) return true;
      return [log.user_name, log.template_name, log.applicant_name, log.spk_no, actionLabels[log.action]]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [logs, isManagerOrAdmin, visibleUserIds, profile?.id, selectedSpv, selectedSales, search]);

  const visibleDocs = useMemo(() => {
    return docs.filter((doc) => {
      if (!isManagerOrAdmin && doc.created_by && !visibleUserIds.has(doc.created_by)) {
        return false;
      }
      if (isManagerOrAdmin && selectedSpv !== "all" && doc.created_by && !visibleUserIds.has(doc.created_by)) {
        return false;
      }
      if (selectedSales !== "all" && doc.created_by !== selectedSales) return false;
      return true;
    });
  }, [docs, isManagerOrAdmin, visibleUserIds, selectedSpv, selectedSales]);

  const salesSummary = useMemo(() => {
    const spvMap = new Map(spvList.map((s) => [s.id, s.full_name]));
    return visibleSalesUsers.map((u) => {
      const userDocs = visibleDocs.filter(
        (d) => d.created_by === u.id || String(d.sales_name || "").toLowerCase() === String(u.full_name || "").toLowerCase()
      );
      const userLogs = visibleLogs.filter(
        (l) => l.user_id === u.id || String(l.user_name || "").toLowerCase() === String(u.full_name || "").toLowerCase()
      );
      return {
        id: u.id,
        name: u.full_name,
        role: u.role === "sales_manager" ? "SPV" : "Sales",
        spvName: u.reports_to ? spvMap.get(u.reports_to) || "-" : "-",
        docCount: userDocs.length,
        activityCount: userLogs.length,
        lastActive: userLogs[0]?.created_at || userDocs[0]?.updated_at || userDocs[0]?.created_at || null,
      };
    });
  }, [visibleSalesUsers, spvList, visibleDocs, visibleLogs]);

  return (
    <div className="team-activity-page">
      <div className="stats">
        <div className="stat">
          <div className="staticon"><Users size={20} /></div>
          <div>
            <small>{isManagerOrAdmin ? "Total Tim Dipantau" : "Sales di Tim Saya"}</small>
            <strong>{visibleSalesUsers.length}</strong>
          </div>
        </div>
        <div className="stat">
          <div className="staticon"><FileCheck2 size={20} /></div>
          <div>
            <small>Dokumen Tergenerate</small>
            <strong>{visibleDocs.length}</strong>
          </div>
        </div>
        <div className="stat">
          <div className="staticon"><Activity size={20} /></div>
          <div>
            <small>Total Aktivitas</small>
            <strong>{visibleLogs.length}</strong>
          </div>
        </div>
        <div className="stat">
          <div className="staticon"><Users size={20} /></div>
          <div>
            <small>Cakupan Akses</small>
            <strong style={{ fontSize: 15 }}>{isManagerOrAdmin ? "Semua SPV & Sales" : "Kelompok SPV"}</strong>
          </div>
        </div>
      </div>

      <div className="panel">
        <div className="panelhead">
          <div>
            <h3>Ringkasan Aktivitas Sales</h3>
            <p>
              {isManagerOrAdmin
                ? "Manager dapat memantau seluruh SPV dan seluruh kelompok Sales."
                : "SPV hanya melihat kelompok Sales yang berada di bawah koordinasinya."}
            </p>
          </div>
          <button type="button" className="secondary" onClick={loadData} disabled={loading}>
            <RefreshCw size={15} />
            Refresh
          </button>
        </div>

        <div className="filter-grid" style={{ marginBottom: 14 }}>
          {isManagerOrAdmin && (
            <div className="field" style={{ margin: 0 }}>
              <label>Filter Kelompok SPV</label>
              <select
                value={selectedSpv}
                onChange={(e) => {
                  setSelectedSpv(e.target.value);
                  setSelectedSales("all");
                }}
              >
                <option value="all">Semua SPV</option>
                {spvList.map((spv) => (
                  <option key={spv.id} value={spv.id}>
                    {spv.full_name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="field" style={{ margin: 0 }}>
            <label>Filter Sales</label>
            <select value={selectedSales} onChange={(e) => setSelectedSales(e.target.value)}>
              <option value="all">Semua Sales</option>
              {visibleSalesUsers.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.full_name}
                </option>
              ))}
            </select>
          </div>

          <div className="field" style={{ margin: 0 }}>
            <label>Cari Aktivitas</label>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama sales, customer, template, No. SPK..."
            />
          </div>
        </div>

        {error && <div className="warning" style={{ marginTop: 0, marginBottom: 14 }}>{error}</div>}

        <div className="tablewrap desktop-only">
          <table className="fit-table">
            <thead>
              <tr>
                <th>Nama</th>
                <th>Peran</th>
                <th>SPV</th>
                <th>Dokumen</th>
                <th>Aktivitas</th>
                <th>Terakhir Aktif</th>
              </tr>
            </thead>
            <tbody>
              {salesSummary.map((row) => (
                <tr key={row.id}>
                  <td><b>{row.name}</b></td>
                  <td><span className="tag">{row.role}</span></td>
                  <td>{row.spvName}</td>
                  <td><b>{row.docCount}</b></td>
                  <td>{row.activityCount}</td>
                  <td>{row.lastActive ? new Date(row.lastActive).toLocaleString("id-ID") : "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mobile-only mobile-card-list">
          {salesSummary.map((row) => (
            <div className="mobile-card" key={row.id}>
              <div className="mobile-card-top">
                <div>
                  <b>{row.name}</b>
                  <small>SPV: {row.spvName}</small>
                </div>
                <span className="tag">{row.role}</span>
              </div>
              <div className="mobile-card-meta">
                <span><b>Dokumen:</b> {row.docCount} · <b>Aktivitas:</b> {row.activityCount}</span>
                <span><b>Terakhir Aktif:</b> {row.lastActive ? new Date(row.lastActive).toLocaleString("id-ID") : "-"}</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="panel">
        <div className="panelhead">
          <div>
            <h3>Log Aktivitas Terbaru ({visibleLogs.length})</h3>
            <p>Catatan pembuatan, edit, dan penghapusan dokumen oleh Sales.</p>
          </div>
        </div>

        {visibleLogs.length > 0 ? (
          <>
            <div className="tablewrap desktop-only">
              <table className="fit-table">
                <thead>
                  <tr>
                    <th>Waktu</th>
                    <th>Sales</th>
                    <th>Aksi</th>
                    <th>Template & Customer</th>
                    <th>No. SPK</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleLogs.slice(0, 50).map((log) => (
                    <tr key={log.id}>
                      <td>{log.created_at ? new Date(log.created_at).toLocaleString("id-ID") : "-"}</td>
                      <td><b>{log.user_name || "-"}</b></td>
                      <td><span className="tag good">{actionLabels[log.action] || log.action}</span></td>
                      <td className="wrap-cell">
                        <b>{log.template_name || "-"}</b>
                        <small>Pemohon: {log.applicant_name || "-"}</small>
                      </td>
                      <td>{log.spk_no || "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mobile-only mobile-card-list">
              {visibleLogs.slice(0, 50).map((log) => (
                <div className="mobile-card" key={log.id}>
                  <div className="mobile-card-top">
                    <div>
                      <b>{log.user_name || "-"}</b>
                      <small>{log.created_at ? new Date(log.created_at).toLocaleString("id-ID") : "-"}</small>
                    </div>
                    <span className="tag good">{actionLabels[log.action] || log.action}</span>
                  </div>
                  <div className="mobile-card-meta">
                    <span><b>Template:</b> {log.template_name || "-"}</span>
                    <span><b>Pemohon:</b> {log.applicant_name || "-"} · <b>SPK:</b> {log.spk_no || "-"}</span>
                  </div>
                </div>
              ))}
            </div>
          </>
        ) : (
          <div className="empty">
            {loading ? "Memuat log aktivitas..." : "Belum ada aktivitas tercatat."}
          </div>
        )}
      </div>
    </div>
  );
}
