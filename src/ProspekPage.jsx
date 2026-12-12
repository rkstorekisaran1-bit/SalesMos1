import React, { useEffect, useMemo, useState } from "react";
import {
  Search,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  ArrowUpDown,
  Settings,
  Send,
  CheckCircle2,
  X,
  MapPin,
  Camera,
  Plus,
} from "lucide-react";
import { apiRequest } from "./lib/apiClient.js";
import { compressImageToWebp } from "./lib/imageWebp.js";
import {
  fetchLeadDetailWithAutoLogin,
  fetchLeadsWithAutoLogin,
} from "./lib/leadsApi.js";
import { getSavedOpCredentials } from "./lib/opAuth.js";
import {
  checkNeoCrmLeads,
  createNeoCrmLead,
  fetchNeoCrmOptions,
  getLeadLevelForPurchaseTime,
  getSavedNeoCrmConfig,
  NEOCRM_DEALER_SOURCES,
  NEOCRM_PURCHASE_TIMES,
} from "./lib/neoCrmApi.js";

const PAGE_SIZE = 10;
const SYNCED_STORAGE_PREFIX = "mos_neocrm_synced_v2_";

function getStatusBadgeStyle(status = "") {
  const s = String(status || "").toLowerCase();
  if (s.includes("spk") || s.includes("do") || s.includes("deal")) {
    return { background: "#dcfce7", color: "#166534", border: "1px solid #bbf7d0" };
  }
  if (s.includes("hot")) {
    return { background: "#fee2e2", color: "#991b1b", border: "1px solid #fecaca" };
  }
  if (s.includes("prospect") || s.includes("prospek")) {
    return { background: "#dbeafe", color: "#1e40af", border: "1px solid #bfdbfe" };
  }
  return { background: "#f1f5f9", color: "#334155", border: "1px solid #e2e8f0" };
}

function normName(v = "") {
  return String(v || "").toLowerCase().replace(/\s+/g, " ").trim();
}

function parseOpDateToLocalInput(str = "") {
  const m = String(str || "").trim().match(/^(\d{2})-(\d{2})-(\d{4})(?:\s+(\d{2}):(\d{2}))?/);
  if (!m) {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
  }
  return `${m[3]}-${m[2]}-${m[1]}T${m[4] || "09"}:${m[5] || "00"}`;
}

function mapOpStatusToProspek(sts = "") {
  const s = String(sts || "").toLowerCase();
  if (s.includes("spk") || s.includes("deal")) return "SPK";
  if (s.includes("hot")) return "HOT";
  if (s.includes("prospect") || s.includes("prospek")) return "PROSPECT";
  return "LEADS";
}

export default function ProspekPage({
  profile,
  session,
  opStatus,
  onOpStatusChange,
  onGoToSettings,
}) {
  const userId = profile?.id || session?.user?.id || "default";
  const [rows, setRows] = useState([]);
  const [recordsTotal, setRecordsTotal] = useState(0);
  const [recordsFiltered, setRecordsFiltered] = useState(0);

  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [orderColumn, setOrderColumn] = useState(5);
  const [orderDir, setOrderDir] = useState("desc");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [drawCount, setDrawCount] = useState(1);

  // Neo CRM state
  const neoCfg = getSavedNeoCrmConfig(userId);
  const hasNeoAuth = Boolean(neoCfg.cookie || (neoCfg.email && neoCfg.password));
  const neoAccountKey = neoCfg.ownerId || neoCfg.email || userId;
  const syncedStorageKey = `${SYNCED_STORAGE_PREFIX}${neoAccountKey}`;
  const [neoExistingLeads, setNeoExistingLeads] = useState([]);
  const [checkingNeo, setCheckingNeo] = useState(false);
  const [neoSources, setNeoSources] = useState(NEOCRM_DEALER_SOURCES);
  const [neoVehicleSeries, setNeoVehicleSeries] = useState([]);
  const [syncedNames, setSyncedNames] = useState(() => {
    try {
      const raw = localStorage.getItem(syncedStorageKey);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  // Modal Input ke Neo CRM + Aktivitas Sales (Supabase)
  const [modalLead, setModalLead] = useState(null);
  const [modalMode, setModalMode] = useState("both"); // "both" | "activity_only"
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [submittingNeo, setSubmittingNeo] = useState(false);
  const [modalError, setModalError] = useState("");
  const [monitoringTemplates, setMonitoringTemplates] = useState([]);
  const [monitoringSpv, setMonitoringSpv] = useState("");
  const [uploadingPhoto, setUploadingPhoto] = useState("");
  const [neoForm, setNeoForm] = useState({
    name: "",
    phone: "",
    email: "",
    gender: "1",
    vehicleseries__c: "",
    purchase_time_frame__c: "1",
    leadSourceId: "4088257307400666",
    comment: "",
  });
  const [saveToMonitoring, setSaveToMonitoring] = useState(true);
  const [activityForm, setActivityForm] = useState({
    template_slug: "visit",
    activity_date: "",
    aktifitas: "REGULER VISIT",
    lokasi_engagement: "",
    alamat: "",
    tipe_kendaraan: "",
    status_prospek: "LEADS",
    tagging_location: "",
    foto_konsumen: "",
    foto_test_drive: "",
    op_summary: "",
  });

  const creds = getSavedOpCredentials(userId);
  const hasCreds = Boolean(creds.username && creds.password);

  useEffect(() => {
    const timer = setTimeout(() => {
      setPage(1);
      setSearchQuery(searchInput.trim());
    }, 350);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(syncedStorageKey);
      setSyncedNames(raw ? JSON.parse(raw) : []);
    } catch {
      setSyncedNames([]);
    }
  }, [syncedStorageKey]);

  useEffect(() => {
    try {
      localStorage.setItem(syncedStorageKey, JSON.stringify(syncedNames));
    } catch {}
  }, [syncedNames, syncedStorageKey]);

  async function syncNeoCrmStatusAndOptions() {
    if (!hasNeoAuth) return;
    setCheckingNeo(true);
    try {
      const latestCfg = getSavedNeoCrmConfig(userId);
      const [checkRes, optRes] = await Promise.all([
        checkNeoCrmLeads(latestCfg, "", userId),
        fetchNeoCrmOptions(latestCfg, userId).catch(() => null),
      ]);
      setNeoExistingLeads(checkRes?.items || []);
      if (Array.isArray(optRes?.vehicleSeries) && optRes.vehicleSeries.length > 0) {
        setNeoVehicleSeries(optRes.vehicleSeries);
      }
    } catch {
      // Abaikan diam-diam jika akun belum diset atau butuh verifikasi; user akan diberi tahu saat klik kirim
    } finally {
      setCheckingNeo(false);
    }
  }

  useEffect(() => {
    apiRequest("/api/monitoring/templates")
      .then((res) => {
        if (Array.isArray(res?.items)) setMonitoringTemplates(res.items);
        if (res?.spvName) setMonitoringSpv(res.spvName);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (hasNeoAuth) {
      syncNeoCrmStatusAndOptions();
    } else {
      setNeoExistingLeads([]);
    }
  }, [hasNeoAuth, neoAccountKey]);

  async function loadLeads(targetPage = page) {
    if (!hasCreds) {
      setError("Akun OP belum diatur. Silakan atur di menu Pengaturan terlebih dahulu.");
      return;
    }
    setLoading(true);
    setError("");
    const nextDraw = drawCount + 1;
    setDrawCount(nextDraw);

    try {
      const res = await fetchLeadsWithAutoLogin({
        userId,
        page: targetPage,
        pageSize: PAGE_SIZE,
        search: searchQuery,
        orderColumn,
        orderDir,
        draw: nextDraw,
      });
      setRows(res.rows || []);
      setRecordsTotal(res.recordsTotal || 0);
      setRecordsFiltered(res.recordsFiltered || 0);
      onOpStatusChange?.({ connected: true, locked: false, message: "OP Terhubung" });
    } catch (err) {
      if (err?.message === "NO_OP_CREDS") {
        setError("Akun OP belum diatur. Silakan isi username & password OP di Pengaturan.");
      } else {
        setError(err?.message || "Gagal memuat Data Prospek dari OP.");
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (hasCreds) {
      loadLeads(page);
    }
  }, [page, searchQuery, orderColumn, orderDir, hasCreds]);

  const neoMatchedSet = useMemo(() => {
    const set = new Set(syncedNames.map(normName));
    for (const item of neoExistingLeads) {
      if (item.name) set.add(normName(item.name));
    }
    return set;
  }, [neoExistingLeads, syncedNames]);

  async function openNeoCrmModal(item, mode = "both") {
    setModalLead(item);
    setModalMode(mode);
    setSaveToMonitoring(true);
    setModalError("");
    setLoadingDetail(true);

    // Auto-match vehicle series from OP keterangan
    const ketLower = String(item.keterangan || "").toLowerCase();
    const matchedSeries = neoVehicleSeries.find((v) =>
      ketLower.includes(String(v.name || "").toLowerCase())
    );
    const cleanedModel = String(item.keterangan || "")
      .replace(/^(lihat|nanya|tanya|minat)\s+/i, "")
      .trim();

    setNeoForm({
      name: item.nama || "",
      phone: "",
      email: "",
      gender: "1",
      vehicleseries__c: matchedSeries?.id || (neoVehicleSeries[0]?.id || ""),
      purchase_time_frame__c: "1",
      leadSourceId: "4088257307400666",
      comment: [item.keterangan, item.stsAwal && item.stsAkhir ? `${item.stsAwal} -> ${item.stsAkhir}` : ""]
        .filter(Boolean)
        .join(" | "),
    });

    setActivityForm({
      template_slug: "visit",
      activity_date: parseOpDateToLocalInput(item.tglProspek),
      aktifitas: "REGULER VISIT",
      lokasi_engagement: "",
      alamat: "",
      tipe_kendaraan: cleanedModel,
      status_prospek: mapOpStatusToProspek(item.stsAkhir || item.stsAwal),
      tagging_location: "",
      foto_konsumen: "",
      foto_test_drive: "",
      op_summary: item.keterangan || "",
    });

    try {
      if (item.id) {
        const detail = await fetchLeadDetailWithAutoLogin({ leadId: item.id, userId });
        if (detail) {
          const act = detail.latestActivity;
          const sumber = String(detail.sumberProspek || "").trim();
          const aktType = String(act?.aktivitas || "").toLowerCase();
          const isWalkin = sumber.toLowerCase().includes("walk") || aktType.includes("walk");
          const isExhibition = sumber.toLowerCase().includes("pameran");
          const summaryParts = [
            sumber ? `Sumber: ${sumber}` : "",
            act?.deskripsi || item.keterangan || "",
            act?.hasil ? `Hasil: ${act.hasil}` : "",
            act?.feedback ? `Feedback: ${act.feedback}` : "",
          ].filter(Boolean);

          setNeoForm((prev) => ({
            ...prev,
            name: prev.name || detail.name || "",
            phone: detail.phone || prev.phone,
            email: detail.email || prev.email,
            comment: summaryParts.join(" | ") || prev.comment,
          }));

          const preferredSlug = isWalkin ? "walkin" : "visit";
          const resolvedSlug =
            monitoringTemplates.length === 0 || monitoringTemplates.some((t) => t.slug === preferredSlug)
              ? preferredSlug
              : monitoringTemplates[0].slug;

          setActivityForm((prev) => ({
            ...prev,
            template_slug: resolvedSlug,
            activity_date: parseOpDateToLocalInput(act?.tanggal || item.tglProspek),
            aktifitas: isExhibition
              ? "EXHIBITION"
              : aktType.includes("canvassing")
              ? "CANVASSING"
              : "REGULER VISIT",
            lokasi_engagement: sumber || detail.address || "",
            alamat: detail.address || "",
            tipe_kendaraan:
              String(act?.deskripsi || item.keterangan || "")
                .replace(/^(lihat|nanya|tanya|minat)\s+/i, "")
                .trim() || detail.model || prev.tipe_kendaraan,
            op_summary: summaryParts.join(" | "),
          }));
        }
      }
    } catch {
      // Tetap izinkan user isi manual jika detail OP gagal diambil
    } finally {
      setLoadingDetail(false);
    }
  }

  async function handleActivityPhotoUpload(fieldKey, file) {
    if (!file) return;
    setUploadingPhoto(fieldKey);
    setModalError("");
    try {
      const compressed = await compressImageToWebp(file, { maxWidth: 1280, quality: 0.8 });
      const res = await apiRequest("/api/monitoring/upload", {
        method: "POST",
        body: {
          slug: activityForm.template_slug || "visit",
          base64: compressed.base64,
        },
      });
      setActivityForm((prev) => ({ ...prev, [fieldKey]: res.url }));
    } catch (err) {
      setModalError(err?.message || "Gagal upload foto WebP.");
    } finally {
      setUploadingPhoto("");
    }
  }

  function handleGetActivityGps() {
    if (!navigator.geolocation) {
      setModalError("Browser tidak mendukung GPS.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = `${pos.coords.latitude.toFixed(6)}, ${pos.coords.longitude.toFixed(6)}`;
        setActivityForm((prev) => ({
          ...prev,
          tagging_location: coords,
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
        setModalError("Gagal mengambil GPS: " + (err?.message || "Izin ditolak"));
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  }

  async function handleSubmitToNeoCrm(e) {
    e.preventDefault();
    setModalError("");
    const sendNeo = modalMode !== "activity_only";
    const sendActivity = modalMode === "activity_only" || saveToMonitoring;

    if (sendNeo && !hasNeoAuth) {
      setModalError("Akun Neo CRM (Email & Password) belum diatur di menu Pengaturan.");
      return;
    }
    if (sendNeo && (!neoForm.name.trim() || !neoForm.phone.trim())) {
      setModalError("Nama dan No. HP wajib diisi untuk Neo CRM.");
      return;
    }

    setSubmittingNeo(true);
    try {
      if (sendNeo) {
        const latestCfg = getSavedNeoCrmConfig(userId);
        const level = getLeadLevelForPurchaseTime(neoForm.purchase_time_frame__c);
        await createNeoCrmLead(
          latestCfg,
          {
            ...neoForm,
            leads_level__c: level,
            ownerId: latestCfg.ownerId || undefined,
            dimDepart: latestCfg.dimDepart || undefined,
          },
          userId
        );
        setSyncedNames((prev) => [...new Set([...prev, normName(neoForm.name)])]);
      }

      if (sendActivity) {
        const tpl = monitoringTemplates.find((t) => t.slug === activityForm.template_slug);
        const salesCode = String(profile?.dms_sales_code || profile?.initials || "")
          .trim()
          .toUpperCase();
        await apiRequest("/api/monitoring/entries", {
          method: "POST",
          body: {
            template_id: tpl?.id || null,
            template_slug: activityForm.template_slug || "visit",
            sales_code: salesCode || null,
            sales_name: profile?.full_name || null,
            spv_name: monitoringSpv || null,
            activity_date: activityForm.activity_date
              ? new Date(activityForm.activity_date).toISOString()
              : new Date().toISOString(),
            data: {
              aktifitas: activityForm.aktifitas,
              lokasi_engagement: activityForm.lokasi_engagement,
              nama_konsumen: neoForm.name,
              alamat: activityForm.alamat,
              tipe_kendaraan: activityForm.tipe_kendaraan,
              status_prospek: activityForm.status_prospek,
              tagging_location: activityForm.tagging_location,
              geo_meta: activityForm.geo_meta || null,
              foto_konsumen: activityForm.foto_konsumen,
              foto_test_drive: activityForm.foto_test_drive,
              catatan_op: activityForm.op_summary,
            },
          },
        });
      }

      if (sendNeo && sendActivity) {
        setNotice(`Prospek "${neoForm.name}" berhasil dikirim ke Neo CRM & disimpan ke Aktivitas Sales!`);
      } else if (sendNeo) {
        setNotice(`Prospek "${neoForm.name}" berhasil dikirim ke Neo CRM!`);
      } else {
        setNotice(`Aktivitas "${neoForm.name}" berhasil disimpan ke Aktivitas Sales (Supabase)!`);
      }
      setModalLead(null);
    } catch (err) {
      setModalError(err?.message || "Gagal menyimpan data.");
    } finally {
      setSubmittingNeo(false);
    }
  }

  const totalPages = Math.max(1, Math.ceil((recordsFiltered || 0) / PAGE_SIZE));
  const startEntry = recordsFiltered === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const endEntry = Math.min(page * PAGE_SIZE, recordsFiltered);

  function toggleSort(colIndex) {
    if (orderColumn === colIndex) {
      setOrderDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setOrderColumn(colIndex);
      setOrderDir("desc");
    }
    setPage(1);
  }

  const pageNumbers = [];
  const maxVisible = 5;
  let startP = Math.max(1, page - Math.floor(maxVisible / 2));
  let endP = Math.min(totalPages, startP + maxVisible - 1);
  if (endP - startP + 1 < maxVisible) {
    startP = Math.max(1, endP - maxVisible + 1);
  }
  for (let p = startP; p <= endP; p += 1) pageNumbers.push(p);

  return (
    <>
      <div className="panel">
        <div className="panelhead">
          <div>
            <h3>Data Prospek (OP → Neo CRM)</h3>
            <p>
              Total: <b>{recordsTotal.toLocaleString("id-ID")}</b> prospek
              {searchQuery ? ` (terfilter: ${recordsFiltered.toLocaleString("id-ID")})` : ""}
              {hasNeoAuth
                ? ` · Neo CRM aktif (${neoExistingLeads.length} lead terbaca)`
                : " · Neo CRM belum terhubung"}
            </p>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            {hasNeoAuth ? (
              <button
                type="button"
                className="secondary"
                disabled={checkingNeo}
                onClick={syncNeoCrmStatusAndOptions}
              >
                <CheckCircle2 size={15} /> {checkingNeo ? "Mengecek Neo CRM..." : "Cek Status Neo CRM"}
              </button>
            ) : (
              <button type="button" className="secondary" onClick={onGoToSettings}>
                <Settings size={15} /> Atur Akun Neo CRM
              </button>
            )}
            {!hasCreds && (
              <button type="button" className="secondary" onClick={onGoToSettings}>
                <Settings size={15} /> Atur Akun OP
              </button>
            )}
            <button
              type="button"
              className="primary"
              disabled={loading || !hasCreds}
              onClick={() => loadLeads(page)}
            >
              <RefreshCw size={15} /> {loading ? "Memuat..." : "Refresh"}
            </button>
          </div>
        </div>

        {error && (
          <div
            className="notice"
            style={{
              background: "#fee2e2",
              borderColor: "#fecaca",
              color: "#991b1b",
              marginBottom: 14,
            }}
          >
            <span>{error}</span>
            {!hasCreds && (
              <button type="button" className="secondary" onClick={onGoToSettings}>
                Buka Pengaturan
              </button>
            )}
          </div>
        )}

        {notice && (
          <div className="notice" style={{ marginBottom: 14 }}>
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice("")}>×</button>
          </div>
        )}

        <div className="toolbar">
          <div className="search">
            <Search size={16} color="var(--muted)" />
            <input
              placeholder="Cari nama prospek, keterangan, status, atau tanggal..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </div>
        </div>

        <div className="tablewrap desktop-only">
          <table>
            <thead>
              <tr>
                <th style={{ width: 52 }}>No</th>
                <th style={{ cursor: "pointer" }} onClick={() => toggleSort(1)}>
                  Nama <ArrowUpDown size={12} style={{ verticalAlign: "middle", opacity: orderColumn === 1 ? 1 : 0.35 }} />
                </th>
                <th style={{ cursor: "pointer" }} onClick={() => toggleSort(2)}>
                  Keterangan <ArrowUpDown size={12} style={{ verticalAlign: "middle", opacity: orderColumn === 2 ? 1 : 0.35 }} />
                </th>
                <th style={{ cursor: "pointer" }} onClick={() => toggleSort(3)}>
                  Sts. Awal <ArrowUpDown size={12} style={{ verticalAlign: "middle", opacity: orderColumn === 3 ? 1 : 0.35 }} />
                </th>
                <th style={{ cursor: "pointer" }} onClick={() => toggleSort(4)}>
                  Sts. Akhir <ArrowUpDown size={12} style={{ verticalAlign: "middle", opacity: orderColumn === 4 ? 1 : 0.35 }} />
                </th>
                <th style={{ cursor: "pointer" }} onClick={() => toggleSort(5)}>
                  Tgl. Prospek <ArrowUpDown size={12} style={{ verticalAlign: "middle", opacity: orderColumn === 5 ? 1 : 0.35 }} />
                </th>
                <th style={{ cursor: "pointer" }} onClick={() => toggleSort(6)}>
                  Last F/Up <ArrowUpDown size={12} style={{ verticalAlign: "middle", opacity: orderColumn === 6 ? 1 : 0.35 }} />
                </th>
                <th>Aksi &amp; Status Neo CRM</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((item, idx) => {
                const alreadyInNeo = neoMatchedSet.has(normName(item.nama));
                return (
                  <tr key={`${item.no}-${item.nama}-${idx}`}>
                    <td>{(page - 1) * PAGE_SIZE + idx + 1}</td>
                    <td>
                      <b>{item.nama || "-"}</b>
                      {item.id && (
                        <div style={{ fontSize: 11, color: "#94a3b8" }}>ID: {item.id}</div>
                      )}
                    </td>
                    <td>{item.keterangan || "-"}</td>
                    <td>
                      <span
                        style={{
                          display: "inline-block",
                          padding: "3px 8px",
                          borderRadius: 999,
                          fontSize: 11,
                          fontWeight: 600,
                          ...getStatusBadgeStyle(item.stsAwal),
                        }}
                      >
                        {item.stsAwal || "-"}
                      </span>
                    </td>
                    <td>
                      <span
                        style={{
                          display: "inline-block",
                          padding: "3px 8px",
                          borderRadius: 999,
                          fontSize: 11,
                          fontWeight: 600,
                          ...getStatusBadgeStyle(item.stsAkhir),
                        }}
                      >
                        {item.stsAkhir || "-"}
                      </span>
                    </td>
                    <td>{item.tglProspek || "-"}</td>
                    <td>{item.lastFollowUp || "-"}</td>
                    <td>
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                        {alreadyInNeo ? (
                          <>
                            <span
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 4,
                                padding: "4px 9px",
                                borderRadius: 999,
                                fontSize: 11,
                                fontWeight: 700,
                                background: "#dcfce7",
                                color: "#166534",
                                border: "1px solid #bbf7d0",
                              }}
                            >
                              <CheckCircle2 size={13} /> Sudah Masuk Neo CRM
                            </span>
                            <button
                              type="button"
                              className="secondary"
                              style={{ padding: "5px 9px", fontSize: 11 }}
                              onClick={() => openNeoCrmModal(item, "activity_only")}
                            >
                              <Plus size={12} /> Aktivitas Sales
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="primary"
                            style={{ padding: "5px 10px", fontSize: 11 }}
                            onClick={() => openNeoCrmModal(item, "both")}
                          >
                            <Send size={12} /> Input ke Neo CRM
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={8} style={{ textAlign: "center", padding: 32, color: "var(--muted)" }}>
                    {loading
                      ? "Memuat data prospek dari OP..."
                      : "Belum ada data prospek yang cocok."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile Card View */}
        <div className="mobile-only mob-card-list">
          {rows.map((item, idx) => {
            const alreadyInNeo = neoMatchedSet.has(normName(item.nama));
            return (
              <div key={`mob-${item.no}-${item.nama}-${idx}`} className="mob-card">
                <div className="mob-card-head">
                  <div>
                    <div className="mob-card-title">
                      #{(page - 1) * PAGE_SIZE + idx + 1} · {item.nama || "-"}
                    </div>
                    {item.id && <div className="mob-card-sub">ID: {item.id}</div>}
                  </div>
                  <div style={{ display: "flex", gap: 4, flexWrap: "wrap", justifyContent: "flex-end" }}>
                    <span
                      style={{
                        display: "inline-block",
                        padding: "3px 8px",
                        borderRadius: 999,
                        fontSize: 11,
                        fontWeight: 600,
                        ...getStatusBadgeStyle(item.stsAkhir || item.stsAwal),
                      }}
                    >
                      {item.stsAkhir || item.stsAwal || "-"}
                    </span>
                  </div>
                </div>

                <div className="mob-card-grid">
                  <div className="mob-card-item full">
                    <span className="mob-card-label">Keterangan</span>
                    <span className="mob-card-val">{item.keterangan || "-"}</span>
                  </div>
                  <div className="mob-card-item">
                    <span className="mob-card-label">Sts. Awal</span>
                    <span className="mob-card-val">{item.stsAwal || "-"}</span>
                  </div>
                  <div className="mob-card-item">
                    <span className="mob-card-label">Sts. Akhir</span>
                    <span className="mob-card-val">{item.stsAkhir || "-"}</span>
                  </div>
                  <div className="mob-card-item">
                    <span className="mob-card-label">Tgl. Prospek</span>
                    <span className="mob-card-val">{item.tglProspek || "-"}</span>
                  </div>
                  <div className="mob-card-item">
                    <span className="mob-card-label">Last F/Up</span>
                    <span className="mob-card-val">{item.lastFollowUp || "-"}</span>
                  </div>
                </div>

                <div className="mob-card-actions">
                  {alreadyInNeo ? (
                    <>
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                          padding: "5px 9px",
                          borderRadius: 999,
                          fontSize: 11,
                          fontWeight: 700,
                          background: "#dcfce7",
                          color: "#166534",
                          border: "1px solid #bbf7d0",
                        }}
                      >
                        <CheckCircle2 size={13} /> Sudah Masuk Neo CRM
                      </span>
                      <button
                        type="button"
                        className="secondary"
                        style={{ padding: "7px 10px", fontSize: 12 }}
                        onClick={() => openNeoCrmModal(item, "activity_only")}
                      >
                        <Plus size={13} /> Aktivitas Sales
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="primary"
                      style={{ padding: "8px 12px", fontSize: 12 }}
                      onClick={() => openNeoCrmModal(item, "both")}
                    >
                      <Send size={13} /> Input ke Neo CRM
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          {rows.length === 0 && (
            <div className="mob-card" style={{ textAlign: "center", padding: 24, color: "var(--muted)" }}>
              {loading
                ? "Memuat data prospek dari OP..."
                : "Belum ada data prospek yang cocok."}
            </div>
          )}
        </div>

        {/* Pagination 10 / Page */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 10,
            marginTop: 14,
            paddingTop: 12,
            borderTop: "1px solid #edf0f3",
            fontSize: 12,
            color: "#475569",
          }}
        >
          <div>
            Menampilkan <b>{startEntry}</b>–<b>{endEntry}</b> dari{" "}
            <b>{recordsFiltered.toLocaleString("id-ID")}</b> data (10 / halaman)
          </div>

          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <button
              type="button"
              className="secondary"
              style={{ padding: "6px 10px" }}
              disabled={loading || page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              <ChevronLeft size={14} /> Prev
            </button>

            {startP > 1 && (
              <>
                <button
                  type="button"
                  className="secondary"
                  style={{ padding: "6px 10px" }}
                  disabled={loading}
                  onClick={() => setPage(1)}
                >
                  1
                </button>
                {startP > 2 && <span style={{ padding: "0 4px" }}>...</span>}
              </>
            )}

            {pageNumbers.map((p) => (
              <button
                key={p}
                type="button"
                className={p === page ? "primary" : "secondary"}
                style={{ padding: "6px 11px" }}
                disabled={loading}
                onClick={() => setPage(p)}
              >
                {p}
              </button>
            ))}

            {endP < totalPages && (
              <>
                {endP < totalPages - 1 && <span style={{ padding: "0 4px" }}>...</span>}
                <button
                  type="button"
                  className="secondary"
                  style={{ padding: "6px 10px" }}
                  disabled={loading}
                  onClick={() => setPage(totalPages)}
                >
                  {totalPages}
                </button>
              </>
            )}

            <button
              type="button"
              className="secondary"
              style={{ padding: "6px 10px" }}
              disabled={loading || page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Next <ChevronRight size={14} />
            </button>
          </div>
        </div>
      </div>

      {/* Modal Input ke Neo CRM */}
      {modalLead && (
        <div className="modalback">
          <form className="modal" style={{ width: "min(680px, 100%)" }} onSubmit={handleSubmitToNeoCrm}>
            <div className="modalhead">
              <div>
                <h2>
                  {modalMode === "activity_only"
                    ? "Simpan ke Aktivitas Sales (Supabase)"
                    : "Input Prospek ke Neo CRM + Aktivitas Sales"}
                </h2>
                <p>
                  Sumber OP: <b>{modalLead.nama}</b> (ID: {modalLead.id || "-"})
                  {loadingDetail ? " · Mengambil detail & riwayat aktivitas OP..." : ""}
                </p>
              </div>
              <button type="button" className="iconbtn" onClick={() => setModalLead(null)}>
                <X size={18} />
              </button>
            </div>

            <div style={{ padding: "16px 22px", overflowY: "auto", flex: 1 }}>
              {!hasNeoAuth && (
                <div
                  className="notice"
                  style={{ background: "#fffbeb", borderColor: "#fde68a", color: "#92400e", marginBottom: 12 }}
                >
                  <span>Akun Neo CRM belum diatur. Silakan atur Email &amp; Password Neo CRM di Pengaturan.</span>
                  <button type="button" className="secondary" onClick={onGoToSettings}>
                    Pengaturan
                  </button>
                </div>
              )}

              {modalError && (
                <div
                  className="notice"
                  style={{ background: "#fee2e2", borderColor: "#fecaca", color: "#991b1b", marginBottom: 12 }}
                >
                  <span>{modalError}</span>
                </div>
              )}

              {modalMode !== "activity_only" && (
              <div className="formgrid">
                <div className="field">
                  <label>Nama Prospek *</label>
                  <input
                    required
                    value={neoForm.name}
                    onChange={(e) => setNeoForm((p) => ({ ...p, name: e.target.value }))}
                  />
                </div>

                <div className="field">
                  <label>No. HP / WhatsApp *</label>
                  <input
                    required
                    placeholder="08xxxxxxxxxx"
                    value={neoForm.phone}
                    onChange={(e) => setNeoForm((p) => ({ ...p, phone: e.target.value }))}
                  />
                </div>

                <div className="field">
                  <label>Email</label>
                  <input
                    type="email"
                    placeholder="email@domain.com"
                    value={neoForm.email}
                    onChange={(e) => setNeoForm((p) => ({ ...p, email: e.target.value }))}
                  />
                </div>

                <div className="field">
                  <label>Jenis Kelamin</label>
                  <select
                    value={neoForm.gender}
                    onChange={(e) => setNeoForm((p) => ({ ...p, gender: e.target.value }))}
                  >
                    <option value="1">Laki-Laki</option>
                    <option value="2">Perempuan</option>
                  </select>
                </div>

                <div className="field">
                  <label>
                    Waktu Pembelian (Auto Level {getLeadLevelForPurchaseTime(neoForm.purchase_time_frame__c)})
                  </label>
                  <select
                    value={neoForm.purchase_time_frame__c}
                    onChange={(e) =>
                      setNeoForm((p) => ({ ...p, purchase_time_frame__c: e.target.value }))
                    }
                  >
                    {NEOCRM_PURCHASE_TIMES.map((pt) => (
                      <option key={pt.value} value={String(pt.value)}>
                        {pt.label} (Level {pt.level})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label>Sumber Lead (Lead Source)</label>
                  <select
                    value={neoForm.leadSourceId}
                    onChange={(e) => setNeoForm((p) => ({ ...p, leadSourceId: e.target.value }))}
                  >
                    {neoSources.map((src) => (
                      <option key={src.id} value={src.id}>
                        {src.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field" style={{ gridColumn: "1 / -1" }}>
                  <label>Seri Kendaraan (vehicleseries__c)</label>
                  {neoVehicleSeries.length > 0 ? (
                    <select
                      value={neoForm.vehicleseries__c}
                      onChange={(e) =>
                        setNeoForm((p) => ({ ...p, vehicleseries__c: e.target.value }))
                      }
                    >
                      <option value="">-- Pilih Seri Kendaraan --</option>
                      {neoVehicleSeries.map((vs) => (
                        <option key={vs.id} value={vs.id}>
                          {vs.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      placeholder="ID Seri Kendaraan (opsional, otomatis muncul jika Neo CRM terhubung)"
                      value={neoForm.vehicleseries__c}
                      onChange={(e) =>
                        setNeoForm((p) => ({ ...p, vehicleseries__c: e.target.value }))
                      }
                    />
                  )}
                </div>

                <div className="field" style={{ gridColumn: "1 / -1" }}>
                  <label>Keterangan / Catatan</label>
                  <textarea
                    rows={2}
                    value={neoForm.comment}
                    onChange={(e) => setNeoForm((p) => ({ ...p, comment: e.target.value }))}
                  />
                </div>
              </div>
              )}

              {/* Bagian Aktivitas Sales (Supabase) */}
              <div
                style={{
                  marginTop: modalMode === "activity_only" ? 0 : 14,
                  padding: 12,
                  borderRadius: 10,
                  border: "1px solid #cbd5e1",
                  background: "#f8fafc",
                }}
              >
                {modalMode !== "activity_only" && (
                  <label style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 700, fontSize: 13, marginBottom: saveToMonitoring ? 10 : 0, cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={saveToMonitoring}
                      onChange={(e) => setSaveToMonitoring(e.target.checked)}
                    />
                    Sekalian catat ke Aktivitas Sales (Supabase)
                  </label>
                )}

                {(modalMode === "activity_only" || saveToMonitoring) && (
                  <div className="formgrid">
                    <div className="field">
                      <label>Jenis Event Aktivitas</label>
                      <select
                        value={activityForm.template_slug}
                        onChange={(e) =>
                          setActivityForm((p) => ({ ...p, template_slug: e.target.value }))
                        }
                      >
                        {monitoringTemplates.length > 0 ? (
                          monitoringTemplates.map((tpl) => (
                            <option key={tpl.slug} value={tpl.slug}>
                              {tpl.title}
                            </option>
                          ))
                        ) : (
                          <>
                            <option value="visit">Visit &amp; Canvassing</option>
                            <option value="walkin">Walk In</option>
                            <option value="walkin_cp">Walk In CP</option>
                          </>
                        )}
                      </select>
                    </div>

                    <div className="field">
                      <label>Tanggal &amp; Jam (dari OP)</label>
                      <input
                        type="datetime-local"
                        value={activityForm.activity_date}
                        onChange={(e) =>
                          setActivityForm((p) => ({ ...p, activity_date: e.target.value }))
                        }
                      />
                    </div>

                    <div className="field">
                      <label>Aktifitas</label>
                      <select
                        value={activityForm.aktifitas}
                        onChange={(e) =>
                          setActivityForm((p) => ({ ...p, aktifitas: e.target.value }))
                        }
                      >
                        <option value="REGULER VISIT">REGULER VISIT</option>
                        <option value="CANVASSING">CANVASSING</option>
                        <option value="EXHIBITION">EXHIBITION</option>
                        <option value="FOLLOW UP">FOLLOW UP</option>
                      </select>
                    </div>

                    <div className="field">
                      <label>Lokasi Engagement / Sumber</label>
                      <input
                        value={activityForm.lokasi_engagement}
                        onChange={(e) =>
                          setActivityForm((p) => ({ ...p, lokasi_engagement: e.target.value }))
                        }
                      />
                    </div>

                    <div className="field">
                      <label>Tipe Kendaraan</label>
                      <input
                        value={activityForm.tipe_kendaraan}
                        onChange={(e) =>
                          setActivityForm((p) => ({ ...p, tipe_kendaraan: e.target.value }))
                        }
                      />
                    </div>

                    <div className="field">
                      <label>Status Prospek</label>
                      <select
                        value={activityForm.status_prospek}
                        onChange={(e) =>
                          setActivityForm((p) => ({ ...p, status_prospek: e.target.value }))
                        }
                      >
                        <option value="LEADS">LEADS</option>
                        <option value="PROSPECT">PROSPECT</option>
                        <option value="HOT">HOT</option>
                        <option value="SPK">SPK</option>
                      </select>
                    </div>

                    <div className="field" style={{ gridColumn: "1 / -1" }}>
                      <label>Alamat Konsumen</label>
                      <input
                        value={activityForm.alamat}
                        onChange={(e) =>
                          setActivityForm((p) => ({ ...p, alamat: e.target.value }))
                        }
                      />
                    </div>

                    <div className="field" style={{ gridColumn: "1 / -1" }}>
                      <label>Tagging Location (GPS)</label>
                      <div style={{ display: "flex", gap: 8 }}>
                        <input
                          style={{ flex: 1 }}
                          placeholder="Klik Ambil GPS atau isi koordinat..."
                          value={activityForm.tagging_location}
                          onChange={(e) =>
                            setActivityForm((p) => ({ ...p, tagging_location: e.target.value }))
                          }
                        />
                        <button type="button" className="secondary" onClick={handleGetActivityGps}>
                          <MapPin size={14} /> Ambil GPS
                        </button>
                      </div>
                    </div>

                    <div className="field">
                      <label>Foto Konsumen (.webp)</label>
                      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                        <label className="secondary" style={{ cursor: "pointer", margin: 0 }}>
                          <Camera size={14} />{" "}
                          {uploadingPhoto === "foto_konsumen" ? "Mengompres..." : "Ambil / Pilih Foto"}
                          <input
                            type="file"
                            accept="image/*"
                            capture="environment"
                            style={{ display: "none" }}
                            disabled={Boolean(uploadingPhoto)}
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              e.target.value = "";
                              handleActivityPhotoUpload("foto_konsumen", file);
                            }}
                          />
                        </label>
                        {activityForm.foto_konsumen && (
                          <img
                            src={activityForm.foto_konsumen}
                            alt="Foto Konsumen"
                            style={{ height: 38, width: 38, objectFit: "cover", borderRadius: 6 }}
                          />
                        )}
                      </div>
                    </div>

                    <div className="field">
                      <label>Foto Test Drive (.webp)</label>
                      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                        <label className="secondary" style={{ cursor: "pointer", margin: 0 }}>
                          <Camera size={14} />{" "}
                          {uploadingPhoto === "foto_test_drive" ? "Mengompres..." : "Ambil / Pilih Foto"}
                          <input
                            type="file"
                            accept="image/*"
                            capture="environment"
                            style={{ display: "none" }}
                            disabled={Boolean(uploadingPhoto)}
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              e.target.value = "";
                              handleActivityPhotoUpload("foto_test_drive", file);
                            }}
                          />
                        </label>
                        {activityForm.foto_test_drive && (
                          <img
                            src={activityForm.foto_test_drive}
                            alt="Foto Test Drive"
                            style={{ height: 38, width: 38, objectFit: "cover", borderRadius: 6 }}
                          />
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="modalfoot">
              <button type="button" className="secondary" onClick={() => setModalLead(null)}>
                Batal
              </button>
              <button
                type="submit"
                className="primary"
                disabled={submittingNeo || Boolean(uploadingPhoto) || (modalMode !== "activity_only" && !hasNeoAuth)}
              >
                <Send size={14} />{" "}
                {submittingNeo
                  ? "Menyimpan..."
                  : modalMode === "activity_only"
                  ? "Simpan Aktivitas Sales"
                  : saveToMonitoring
                  ? "Kirim ke Neo CRM & Simpan Aktivitas"
                  : "Kirim ke Neo CRM"}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
