import React, { useEffect, useMemo, useState } from "react";
import {
  Lock,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  Search,
  Filter,
  Settings,
  Eye,
  X,
  FilePlus2,
  Image as ImageIcon,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  Truck,
} from "lucide-react";
import { getSavedOpCredentials } from "./lib/opAuth.js";
import { extractSpkSummary } from "./lib/mosDocuments.js";
import {
  MOS_FILTER_PRESETS,
  fetchSpkWithAutoLogin,
  getDefaultSpkDateRange,
} from "./lib/spkApi.js";
import { fetchDoWithAutoLogin } from "./lib/doApi.js";

const PAGE_SIZE = 10;

export default function SpkPage({
  profile,
  session,
  spkData,
  opStatus,
  onOpStatusChange,
  onSpkLoaded,
  onSelectSpkForDoc,
  onGoToSettings,
} = {}) {
  const userId = profile?.id || session?.user?.id || "default";
  const defaults = useMemo(() => getDefaultSpkDateRange(), []);

  const [useDateRange, setUseDateRange] = useState(false);
  const [startDate, setStartDate] = useState(defaults.startIso);
  const [endDate, setEndDate] = useState(defaults.endIso);
  const [progressFilter, setProgressFilter] = useState("0");
  const [selectedPreset, setSelectedPreset] = useState("1"); // Default: Belum DO
  const [searchQuery, setSearchQuery] = useState("");
  const [page, setPage] = useState(0);
  const [doList, setDoList] = useState([]);

  const [fetchingSpk, setFetchingSpk] = useState(false);
  const [lockMessage, setLockMessage] = useState("");
  const [error, setError] = useState("");
  const [statusMessage, setStatusMessage] = useState("");

  const [headers, setHeaders] = useState(() => spkData?.headers || []);
  const [rows, setRows] = useState(() => spkData?.rows || []);
  const [filterSummary, setFilterSummary] = useState([]);
  const [detailRow, setDetailRow] = useState(null);
  const [mediaSpk, setMediaSpk] = useState(null);
  const [mediaErrors, setMediaErrors] = useState({});

  const savedCreds = getSavedOpCredentials(userId);
  const hasOpCreds = Boolean(savedCreds.username && savedCreds.password);

  async function loadAllSpkData(presetChoice = selectedPreset) {
    setError("");
    setLockMessage("");
    setStatusMessage("");
    setFetchingSpk(true);

    try {
      const apiPreset = presetChoice === "sudah_do" ? "4" : presetChoice;
      const [res, doRes] = await Promise.all([
        fetchSpkWithAutoLogin({
          userId,
          presetChoice: apiPreset,
          useDateRange,
          startDate,
          endDate,
          progressFilter,
        }),
        fetchDoWithAutoLogin({ userId, length: 500 }).catch(() => null),
      ]);

      if (Array.isArray(doRes?.items)) {
        setDoList(doRes.items);
      }

      setHeaders(res.headers);
      setRows(res.rows);
      setFilterSummary(res.summary);
      onSpkLoaded?.({ headers: res.headers, rows: res.rows });
      onOpStatusChange?.({ connected: true, locked: false, message: "Terhubung ke OP" });
      setStatusMessage(
        presetChoice === "sudah_do"
          ? `Berhasil memuat ${res.rows.length} SPK & menyaring yang Sudah DO.`
          : `Berhasil mengambil ${res.rows.length} data SPK.`
      );
    } catch (err) {
      const msg = err?.message || "";
      if (msg === "NO_OP_CREDS") {
        setError("Akun OP belum diatur. Silahkan isi Username & Password OP di menu Pengaturan.");
      } else if (msg.startsWith("LOCK::")) {
        const cleanLock = msg.replace("LOCK::", "");
        onOpStatusChange?.({ connected: false, locked: true, message: cleanLock });
        setLockMessage(cleanLock);
      } else {
        setError("Gagal mengambil data SPK: " + msg);
      }
    } finally {
      setFetchingSpk(false);
    }
  }

  useEffect(() => {
    if (hasOpCreds && (!spkData?.rows || spkData.rows.length === 0)) {
      loadAllSpkData("1");
    }
  }, [userId]);

  const doBySoMap = useMemo(() => {
    const map = {};
    for (const d of doList) {
      const key = String(d.noSo || "").trim().toUpperCase();
      if (key && !map[key]) map[key] = d;
    }
    return map;
  }, [doList]);

  const filteredRows = useMemo(() => {
    let base = rows;
    if (selectedPreset === "sudah_do") {
      base = rows.filter((item) => {
        const s = extractSpkSummary(headers, item.cells);
        const key = String(s.spkNo || "").trim().toUpperCase();
        return Boolean(key && doBySoMap[key]);
      });
    }
    const q = searchQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (item) =>
        item.sources.some((s) => s.toLowerCase().includes(q)) ||
        item.cells.some((c) => c.toLowerCase().includes(q))
    );
  }, [rows, headers, selectedPreset, doBySoMap, searchQuery]);

  useEffect(() => {
    if (!hasOpCreds) return;
    fetchDoWithAutoLogin({ userId, length: 500 })
      .then((res) => {
        if (Array.isArray(res?.items)) setDoList(res.items);
      })
      .catch(() => {});
  }, [hasOpCreds, userId, rows.length]);

  useEffect(() => {
    setPage(0);
  }, [searchQuery, rows.length]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pagedRows = useMemo(
    () => filteredRows.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE),
    [filteredRows, safePage]
  );

  if (!hasOpCreds) {
    return (
      <div className="panel">
        <div className="panelhead">
          <div>
            <h3>Akun OP Belum Diatur</h3>
            <p>
              Masukkan Username & Password Online Prospecting (OP) kamu di menu <b>Pengaturan</b> agar Data SPK otomatis terhubung saat kamu login.
            </p>
          </div>
          {onGoToSettings && (
            <button type="button" className="primary" onClick={onGoToSettings}>
              <Settings size={16} />
              Buka Pengaturan Akun OP
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="spk-page">
      <div className="panel">
        <div className="panelhead">
          <div>
            <h3>Filter Data SPK (Online Prospecting)</h3>
            <p>
              Terhubung otomatis memakai akun OP <b>{savedCreds.username}</b>.
            </p>
          </div>
          <span className={`tag ${opStatus?.connected ? "good" : ""}`}>
            {opStatus?.connected ? "OP Terhubung" : opStatus?.locked ? "OP Terkunci" : "Siap Sinkron"}
          </span>
        </div>

        {lockMessage && (
          <div className="alert-box lock">
            <Lock size={20} style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <strong>Tidak Bisa Login OP — Aktivitas Tidak Mencukupi / Terkunci. Silahkan Hubungi SPV Anda!</strong>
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

        {statusMessage && (
          <div className="notice" style={{ alignItems: "center" }}>
            <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <CheckCircle2 size={16} />
              {statusMessage}
            </span>
            <button type="button" onClick={() => setStatusMessage("")}>
              ×
            </button>
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            loadAllSpkData(selectedPreset);
          }}
        >
          <div className="filter-grid">
            <div className="field" style={{ margin: 0 }}>
              <label>Status SPK</label>
              <select
                value={selectedPreset}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedPreset(val);
                  if (val === "sudah_do") {
                    loadAllSpkData("sudah_do");
                  }
                }}
              >
                {MOS_FILTER_PRESETS.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.label}
                  </option>
                ))}
                <option value="sudah_do">Sudah DO</option>
                <option value="all">Semua Gabungan (Belum DO + Pending + Batal + Semua)</option>
              </select>
            </div>

            <div className="field" style={{ margin: 0 }}>
              <label style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <input
                  type="checkbox"
                  checked={useDateRange}
                  onChange={(e) => setUseDateRange(e.target.checked)}
                  style={{ width: "auto", margin: 0 }}
                />
                Tanggal Awal SPK
              </label>
              <input
                type="date"
                value={startDate}
                disabled={!useDateRange}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </div>

            <div className="field" style={{ margin: 0 }}>
              <label>Tanggal Akhir SPK</label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </div>

            <div className="field" style={{ margin: 0 }}>
              <label>Filter Progress</label>
              <select
                value={progressFilter}
                onChange={(e) => setProgressFilter(e.target.value)}
              >
                <option value="0">Semua Progress (0)</option>
              </select>
            </div>
          </div>

          <div className="btn-row">
            <button type="submit" className="primary" disabled={fetchingSpk}>
              {fetchingSpk ? <RefreshCw size={16} /> : <Filter size={16} />}
              {fetchingSpk ? "Mengambil Data SPK..." : "Ambil / Refresh Data SPK"}
            </button>

            {filterSummary.map((item) => (
              <span key={item.label} className="tag">
                {item.label}: {item.count} baris
              </span>
            ))}
          </div>
        </form>
      </div>

      <div className="panel">
        <div className="panelhead">
          <div>
            <h3>Daftar Data SPK ({filteredRows.length})</h3>
            <p>Tampilan ringkas muat 1 layar tanpa scroll samping. Klik Detail untuk melihat semua kolom.</p>
          </div>
        </div>

        <div className="toolbar">
          <div className="search">
            <Search size={16} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari No. SO / SPK, nama pemesan, tipe, warna..."
            />
          </div>
        </div>

        {filteredRows.length > 0 ? (
          <>
            <div className="tablewrap desktop-only">
              <table className="fit-table">
                <thead>
                  <tr>
                    <th style={{ width: 52 }}>No</th>
                    <th>Status OP &amp; DO</th>
                    <th>No. SO / Tgl</th>
                    <th>Nama Pemesan</th>
                    <th>Kendaraan</th>
                    <th>Sales / Ket.</th>
                    <th style={{ width: 170 }}>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedRows.map((item, rIdx) => {
                    const s = extractSpkSummary(headers, item.cells);
                    const tglSo = s.spkDate || item.cells[1] || "-";
                    const ketValid = item.cells[12] || item.cells[11] || "-";
                    const doMatch = doBySoMap[String(s.spkNo || "").trim().toUpperCase()] || null;
                    return (
                      <tr key={safePage * PAGE_SIZE + rIdx}>
                        <td>{safePage * PAGE_SIZE + rIdx + 1}</td>
                        <td>
                          {doMatch ? (
                            <span
                              className="sales-pill ok"
                              title={`No DO: ${doMatch.noDo} (${doMatch.tglDo})`}
                            >
                              <Truck size={11} /> Sudah DO ({doMatch.noDo})
                            </span>
                          ) : (
                            <span className="tag">{item.sources.join(" + ")}</span>
                          )}
                        </td>
                        <td>
                          <b>{s.spkNo || "-"}</b>
                          <small>{tglSo}</small>
                          {doMatch?.tglDo && (
                            <small style={{ color: "#166534", display: "block" }}>
                              DO: {doMatch.tglDo}
                            </small>
                          )}
                        </td>
                        <td className="wrap-cell">
                          <b>{s.customerName || "-"}</b>
                        </td>
                        <td className="wrap-cell">
                          <div>{s.vehicleType || "-"}</div>
                          <small>{[s.color, s.year].filter(Boolean).join(" · ") || "-"}</small>
                        </td>
                        <td className="wrap-cell">
                          {s.salesName && (
                            <div style={{ fontWeight: 700, fontSize: 12, color: "#2563eb" }}>
                              Sales: {s.salesName}
                            </div>
                          )}
                          <small style={{ maxWidth: "none", whiteSpace: "normal" }}>{ketValid}</small>
                        </td>
                        <td>
                          <div className="actions">
                            <button
                              type="button"
                              title="Lihat foto KTP SO & KTP STNK"
                              onClick={() => {
                                setMediaErrors({});
                                setMediaSpk({
                                  spkNo: s.spkNo,
                                  customerName: s.customerName,
                                });
                              }}
                            >
                              <ImageIcon size={15} />
                            </button>
                            <button
                              type="button"
                              title="Lihat semua kolom SPK"
                              onClick={() => setDetailRow(item)}
                            >
                              <Eye size={15} />
                            </button>
                            <button
                              type="button"
                              className="primary"
                              style={{ padding: "7px 10px", fontSize: 11 }}
                              onClick={() => onSelectSpkForDoc?.(item)}
                            >
                              <FilePlus2 size={14} />
                              Buat Dokumen
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="mobile-only mobile-card-list">
              {pagedRows.map((item, rIdx) => {
                const s = extractSpkSummary(headers, item.cells);
                const tglSo = s.spkDate || item.cells[1] || "-";
                const ketValid = item.cells[12] || item.cells[11] || "-";
                const doMatch = doBySoMap[String(s.spkNo || "").trim().toUpperCase()] || null;
                return (
                  <div className="mobile-card" key={safePage * PAGE_SIZE + rIdx}>
                    <div className="mobile-card-top">
                      <div>
                        <b>{s.customerName || "Tanpa Nama"}</b>
                        <small>No. SO: {s.spkNo || "-"} · {tglSo}</small>
                      </div>
                      <div>
                        {doMatch ? (
                          <span className="sales-pill ok">
                            <Truck size={11} /> Sudah DO ({doMatch.noDo})
                          </span>
                        ) : (
                          <span className="tag">{item.sources.join(" + ")}</span>
                        )}
                      </div>
                    </div>
                    <div className="mobile-card-meta">
                      <span><b>Unit:</b> {[s.vehicleType, s.color, s.year].filter(Boolean).join(" · ") || "-"}</span>
                      {s.salesName && <span><b>Sales:</b> {s.salesName}</span>}
                      <span><b>Ket:</b> {ketValid}</span>
                    </div>
                    <div className="mobile-card-actions">
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => {
                          setMediaErrors({});
                          setMediaSpk({
                            spkNo: s.spkNo,
                            customerName: s.customerName,
                          });
                        }}
                      >
                        <ImageIcon size={14} />
                        Foto KTP
                      </button>
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => setDetailRow(item)}
                      >
                        <Eye size={14} />
                        Detail
                      </button>
                      <button
                        type="button"
                        className="primary"
                        onClick={() => onSelectSpkForDoc?.(item)}
                      >
                        <FilePlus2 size={14} />
                        Buat Dokumen
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="pagination-bar">
              <div>
                Menampilkan <b>{safePage * PAGE_SIZE + 1}</b>–
                <b>{Math.min((safePage + 1) * PAGE_SIZE, filteredRows.length)}</b> dari{" "}
                <b>{filteredRows.length}</b> SPK (10 / halaman)
              </div>
              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <button
                  type="button"
                  className="secondary"
                  disabled={safePage === 0}
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                  style={{ padding: "6px 10px" }}
                >
                  <ChevronLeft size={14} /> Prev
                </button>
                <span style={{ fontSize: 12, fontWeight: 600 }}>
                  Hal {safePage + 1} / {totalPages}
                </span>
                <button
                  type="button"
                  className="secondary"
                  disabled={safePage + 1 >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                  style={{ padding: "6px 10px" }}
                >
                  Next <ChevronRight size={14} />
                </button>
              </div>
            </div>
          </>
        ) : (
          <div className="empty">
            {fetchingSpk
              ? "Sedang mengambil data SPK dari OP..."
              : "Belum ada data SPK yang ditampilkan untuk filter ini."}
          </div>
        )}
      </div>

      {mediaSpk && (
        <div className="modalback">
          <div className="modal" style={{ maxWidth: 880, width: "95%" }}>
            <div className="modalhead">
              <div>
                <h2>Galeri KTP SPK {mediaSpk.spkNo || ""}</h2>
                <p>
                  Pelanggan: <b>{mediaSpk.customerName || "-"}</b> · Sumber langsung dari MOS
                </p>
              </div>
              <button
                type="button"
                className="iconbtn"
                onClick={() => setMediaSpk(null)}
              >
                <X />
              </button>
            </div>
            <div className="formscroll">
              {!mediaSpk.spkNo ? (
                <div className="empty">Nomor SPK / SO tidak tersedia pada baris ini.</div>
              ) : (
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
                    gap: 16,
                    paddingTop: 10,
                  }}
                >
                  {[
                    { key: "ktp-so", label: "KTP Pemesan (ktp-so)" },
                    { key: "ktp-stnk", label: "KTP STNK (ktp-stnk)" },
                  ].map((item) => {
                    const url = `/mos-proxy/administrator/get-media.php?module=spk&id=${encodeURIComponent(
                      mediaSpk.spkNo
                    )}&ctg=${item.key}`;
                    const hasErr = Boolean(mediaErrors[item.key]);
                    return (
                      <div
                        key={item.key}
                        style={{
                          border: "1px solid #e2e8f0",
                          borderRadius: 10,
                          padding: 12,
                          background: "#f8fafc",
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            marginBottom: 10,
                            gap: 8,
                          }}
                        >
                          <b style={{ fontSize: 12 }}>{item.label}</b>
                          <a
                            href={url}
                            target="_blank"
                            rel="noreferrer"
                            className="textbtn"
                            style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
                          >
                            Buka <ExternalLink size={12} />
                          </a>
                        </div>
                        {hasErr ? (
                          <div className="empty" style={{ padding: 24 }}>
                            Gambar belum tersedia di MOS.
                          </div>
                        ) : (
                          <img
                            src={url}
                            alt={item.label}
                            onError={() =>
                              setMediaErrors((prev) => ({ ...prev, [item.key]: true }))
                            }
                            style={{
                              width: "100%",
                              maxHeight: 340,
                              objectFit: "contain",
                              borderRadius: 8,
                              background: "#fff",
                              border: "1px solid #e2e8f0",
                            }}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            <div className="modalfoot">
              <button
                type="button"
                className="secondary"
                onClick={() => setMediaSpk(null)}
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {detailRow && (
        <div className="modalback">
          <div className="modal" style={{ maxWidth: 680, width: "95%" }}>
            <div className="modalhead">
              <div>
                <h2>Detail Lengkap Data SPK</h2>
                <p>Seluruh kolom data SPK dari Online Prospecting.</p>
              </div>
              <button
                type="button"
                className="iconbtn"
                onClick={() => setDetailRow(null)}
              >
                <X />
              </button>
            </div>
            <div className="formscroll">
              <div className="tablewrap">
                <table className="fit-table">
                  <tbody>
                    {headers.map((col, idx) => (
                      <tr key={idx}>
                        <td style={{ fontWeight: 600, width: "40%" }}>{col || `Kolom ${idx + 1}`}</td>
                        <td className="wrap-cell">{detailRow.cells[idx] || "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="modalfoot">
              <button
                type="button"
                className="secondary"
                onClick={() => setDetailRow(null)}
              >
                Tutup
              </button>
              <button
                type="button"
                className="primary"
                onClick={() => {
                  const target = detailRow;
                  setDetailRow(null);
                  onSelectSpkForDoc?.(target);
                }}
              >
                <FilePlus2 size={15} />
                Buat Dokumen dari SPK Ini
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
