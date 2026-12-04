import React, { useEffect, useMemo, useState } from "react";
import {
  Search,
  Printer,
  Eye,
  Trash2,
  RefreshCw,
  X,
  Pencil,
  Save,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Folder,
  FolderOpen,
  ChevronDown,
  ChevronUp,
  FileText,
} from "lucide-react";
import {
  deleteGeneratedMosDoc,
  downloadMosDocxFromOriginalTemplate,
  downloadOverlayDocxForDoc,
  downloadOverlayPdfForDoc,
  getGeneratedMosDocs,
  openMosPdfPrintWindow,
  saveGeneratedMosDoc,
} from "./lib/mosDocuments.js";
import { logSalesActivity } from "./lib/activityLog.js";

const PAGE_SIZE = 10;

export default function GeneratedDocsPage({ profile }) {
  const [docs, setDocs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [expandedFolders, setExpandedFolders] = useState({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [detailDoc, setDetailDoc] = useState(null);
  const [editDoc, setEditDoc] = useState(null);
  const [editValues, setEditValues] = useState({});
  const [savingEdit, setSavingEdit] = useState(false);
  const [overlayDoc, setOverlayDoc] = useState(null);
  const [overlayFields, setOverlayFields] = useState([]);
  const [overlayOffsetX, setOverlayOffsetX] = useState(0);
  const [overlayOffsetY, setOverlayOffsetY] = useState(0);
  const [downloadingOverlay, setDownloadingOverlay] = useState(false);

  function openOverlayModal(doc, originalDoc = null) {
    const fields = Array.isArray(doc?.form_fields) ? doc.form_fields : [];
    const values = doc?.form_values || {};
    const origValues = originalDoc?.form_values || {};

    let defaultPicked = [];
    if (originalDoc) {
      defaultPicked = fields
        .filter((f) => {
          const nextV = String(values[f.id] || "").trim();
          const prevV = String(origValues[f.id] || "").trim();
          return nextV !== "" && nextV !== prevV;
        })
        .map((f) => f.id);
    }

    if (defaultPicked.length === 0) {
      defaultPicked = fields
        .filter((f) => /address/i.test(f.id) && String(values[f.id] || "").trim())
        .map((f) => f.id);
    }

    setOverlayDoc(doc);
    setOverlayFields(defaultPicked);
    setOverlayOffsetX(0);
    setOverlayOffsetY(0);
  }

  async function loadDocs() {
    setLoading(true);
    setError("");
    try {
      const data = await getGeneratedMosDocs();
      setDocs(data);
    } catch (err) {
      setError(err?.message || "Gagal memuat daftar dokumen tergenerate.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDocs();
  }, []);

  const filteredDocs = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return docs;
    return docs.filter((doc) =>
      [
        doc.template_name,
        doc.applicant_name,
        doc.spk_no,
        doc.vehicle_info,
        doc.sales_name,
      ]
        .filter(Boolean)
        .some((val) => String(val).toLowerCase().includes(q))
    );
  }, [docs, search]);

  // Kelompokkan dokumen per customer menjadi folder
  const customerFolders = useMemo(() => {
    const map = new Map();

    for (const doc of filteredDocs) {
      const customerName = (doc.applicant_name || "Tanpa Nama").trim();
      const key = customerName.toLowerCase();

      if (!map.has(key)) {
        map.set(key, {
          key,
          customerName,
          spkNumbers: new Set(),
          vehicleInfos: new Set(),
          salesNames: new Set(),
          latestAt: doc.updated_at || doc.created_at || "",
          items: [],
        });
      }

      const folder = map.get(key);
      folder.items.push(doc);
      if (doc.spk_no) folder.spkNumbers.add(doc.spk_no);
      if (doc.vehicle_info) folder.vehicleInfos.add(doc.vehicle_info);
      if (doc.sales_name) folder.salesNames.add(doc.sales_name);

      const docTime = doc.updated_at || doc.created_at || "";
      if (docTime > folder.latestAt) {
        folder.latestAt = docTime;
      }
    }

    return Array.from(map.values()).map((f) => ({
      ...f,
      spkList: Array.from(f.spkNumbers),
      vehicleList: Array.from(f.vehicleInfos),
      salesList: Array.from(f.salesNames),
    }));
  }, [filteredDocs]);

  useEffect(() => {
    setPage(0);
  }, [search]);

  const totalPages = Math.max(1, Math.ceil(customerFolders.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pagedFolders = useMemo(() => {
    const start = safePage * PAGE_SIZE;
    return customerFolders.slice(start, start + PAGE_SIZE);
  }, [customerFolders, safePage]);

  function toggleFolder(key) {
    setExpandedFolders((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  }

  async function handleDelete(doc) {
    if (!confirm(`Hapus dokumen "${doc.template_name}" untuk ${doc.applicant_name}?`)) return;
    setError("");
    setNotice("");
    setDocs((prev) => prev.filter((d) => String(d.id) !== String(doc.id)));
    if (detailDoc?.id === doc.id) setDetailDoc(null);
    try {
      await deleteGeneratedMosDoc(doc.id);
      await logSalesActivity({
        userId: profile?.id,
        userName: profile?.full_name,
        spvId: profile?.reports_to || null,
        action: "delete_doc",
        templateName: doc.template_name,
        applicantName: doc.applicant_name,
        spkNo: doc.spk_no || null,
      });
      setNotice(`Dokumen "${doc.template_name}" (${doc.applicant_name}) berhasil dihapus.`);
      loadDocs();
    } catch (err) {
      setError(err?.message || "Gagal menghapus dokumen.");
      loadDocs();
    }
  }

  function openEditModal(doc) {
    setError("");
    setNotice("");
    setEditDoc(doc);
    setEditValues({ ...(doc.form_values || {}) });
  }

  async function handleSaveEdit(e, andPrint = false) {
    e.preventDefault();
    if (!editDoc) return;
    setSavingEdit(true);
    setError("");
    setNotice("");
    try {
      const applicantName =
        editValues.name ||
        editValues.car_license_name ||
        editDoc.applicant_name ||
        "Tanpa Nama";

      const vehicleInfo =
        [editValues.type, editValues.color, editValues.chassis_number]
          .filter(Boolean)
          .join(" · ") || editDoc.vehicle_info;

      const updated = await saveGeneratedMosDoc({
        ...editDoc,
        applicant_name: applicantName,
        vehicle_info: vehicleInfo || null,
        sales_name: editValues.sales_person || editDoc.sales_name || null,
        form_values: editValues,
      });

      setEditDoc(null);
      setDocs((prev) => prev.map((d) => (String(d.id) === String(updated.id) ? updated : d)));
      await logSalesActivity({
        userId: profile?.id,
        userName: profile?.full_name,
        spvId: profile?.reports_to || null,
        action: "edit_doc",
        templateName: updated.template_name,
        applicantName: updated.applicant_name,
        spkNo: updated.spk_no || null,
      });
      setNotice(
        `Perubahan dokumen "${updated.template_name}" (${updated.applicant_name}) berhasil disimpan.`
      );
      loadDocs();

      if (andPrint) {
        await openMosPdfPrintWindow(updated);
      }
    } catch (err) {
      setError(err?.message || "Gagal menyimpan perubahan dokumen.");
    } finally {
      setSavingEdit(false);
    }
  }

  return (
    <div className="generated-docs-page">
      <div className="panel">
        <div className="panelhead">
          <div>
            <h3>Dokumen Tergenerate (Folder Customer)</h3>
            <p>
              Dokumen dikelompokkan per customer agar langsung terlihat berkas apa saja yang sudah dibuat. Klik folder untuk melihat, edit, cetak PDF, atau hapus.
            </p>
          </div>
          <button type="button" className="secondary" onClick={loadDocs} disabled={loading}>
            <RefreshCw size={15} />
            Refresh
          </button>
        </div>

        <div className="toolbar">
          <div className="search">
            <Search size={16} />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama customer, nama template, No. SPK, atau nama sales..."
            />
          </div>
        </div>

        {error && (
          <div className="warning" style={{ marginTop: 0, marginBottom: 14 }}>
            {error}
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

        {pagedFolders.length > 0 ? (
          <>
            <div className="folder-list">
              {pagedFolders.map((folder) => {
                const isOpen = Boolean(expandedFolders[folder.key]);
                return (
                  <div className="customer-folder" key={folder.key}>
                    <button
                      type="button"
                      className="folder-header"
                      onClick={() => toggleFolder(folder.key)}
                    >
                      <div className="folder-title-wrap">
                        <div className="folder-icon">
                          {isOpen ? <FolderOpen size={20} /> : <Folder size={20} />}
                        </div>
                        <div className="folder-info">
                          <div className="folder-name-row">
                            <b>{folder.customerName}</b>
                            <span className="tag good">{folder.items.length} Dokumen</span>
                            {folder.spkList.map((spk) => (
                              <span className="tag" key={spk}>SPK: {spk}</span>
                            ))}
                          </div>
                        </div>
                      </div>
                      <div className="folder-chevron">
                        {isOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                      </div>
                    </button>

                    {isOpen && (
                      <div className="folder-body">
                        <div className="tablewrap desktop-only">
                          <table className="fit-table">
                            <thead>
                              <tr>
                                <th style={{ width: 44 }}>No</th>
                                <th>Nama Template Dokumen</th>
                                <th>No. SPK & Kendaraan</th>
                                <th>Sales</th>
                                <th>Tanggal</th>
                                <th style={{ width: 150 }}>Aksi</th>
                              </tr>
                            </thead>
                            <tbody>
                              {folder.items.map((doc, idx) => (
                                <tr key={doc.id}>
                                  <td>{idx + 1}</td>
                                  <td className="wrap-cell">
                                    <b>{doc.template_name}</b>
                                    <small>Template ID: {doc.mos_template_id}</small>
                                  </td>
                                  <td className="wrap-cell">
                                    <div>{doc.spk_no || "-"}</div>
                                    <small>{doc.vehicle_info || "-"}</small>
                                  </td>
                                  <td>{doc.sales_name || "-"}</td>
                                  <td>
                                    {doc.updated_at || doc.created_at
                                      ? new Date(doc.updated_at || doc.created_at).toLocaleString("id-ID")
                                      : "-"}
                                  </td>
                                  <td>
                                    <div className="actions">
                                      <button
                                        type="button"
                                        title="Lihat detail isian"
                                        onClick={() => setDetailDoc(doc)}
                                      >
                                        <Eye size={16} />
                                      </button>
                                      <button
                                        type="button"
                                        title="Edit isian dokumen"
                                        onClick={() => openEditModal(doc)}
                                      >
                                        <Pencil size={16} />
                                      </button>
                                      <button
                                        type="button"
                                        title="Cetak / Download PDF"
                                        onClick={async () => {
                                          try {
                                            await openMosPdfPrintWindow(doc);
                                          } catch (err) {
                                            setError(err.message);
                                          }
                                        }}
                                      >
                                        <Printer size={16} />
                                      </button>
                                      <button
                                        type="button"
                                        title="Hapus"
                                        onClick={() => handleDelete(doc)}
                                      >
                                        <Trash2 size={16} />
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>

                        <div className="mobile-only mobile-card-list">
                          {folder.items.map((doc, idx) => (
                            <div className="mobile-card" key={doc.id}>
                              <div className="mobile-card-top">
                                <div>
                                  <b>{doc.template_name}</b>
                                  <small>#{idx + 1} · {doc.spk_no || "No SPK -"}</small>
                                </div>
                              </div>
                              <div className="mobile-card-meta">
                                <span><b>Unit:</b> {doc.vehicle_info || "-"}</span>
                                <span><b>Sales:</b> {doc.sales_name || "-"}</span>
                                <span>
                                  <b>Tanggal:</b>{" "}
                                  {doc.updated_at || doc.created_at
                                    ? new Date(doc.updated_at || doc.created_at).toLocaleString("id-ID")
                                    : "-"}
                                </span>
                              </div>
                              <div className="mobile-card-actions">
                                <button
                                  type="button"
                                  className="secondary"
                                  onClick={() => setDetailDoc(doc)}
                                >
                                  <Eye size={14} /> Detail
                                </button>
                                <button
                                  type="button"
                                  className="secondary"
                                  onClick={() => openEditModal(doc)}
                                >
                                  <Pencil size={14} /> Edit
                                </button>
                                <button
                                  type="button"
                                  className="primary"
                                  onClick={async () => {
                                    try {
                                      await openMosPdfPrintWindow(doc);
                                    } catch (err) {
                                      setError(err.message);
                                    }
                                  }}
                                >
                                  <Printer size={14} /> PDF
                                </button>
                                <button
                                  type="button"
                                  className="secondary"
                                  onClick={() => handleDelete(doc)}
                                >
                                  <Trash2 size={14} /> Hapus
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="pagination-bar">
              <span>
                Halaman {safePage + 1} dari {totalPages} ({customerFolders.length} folder customer · {filteredDocs.length} dokumen)
              </span>
              <div className="btn-row" style={{ marginTop: 0 }}>
                <button
                  type="button"
                  className="secondary"
                  disabled={safePage === 0}
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                >
                  <ChevronLeft size={15} /> Prev
                </button>
                <button
                  type="button"
                  className="secondary"
                  disabled={safePage + 1 >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                >
                  Next <ChevronRight size={15} />
                </button>
              </div>
            </div>
          </>
        ) : (
          <div className="empty">
            {loading
              ? "Memuat daftar dokumen tergenerate..."
              : "Belum ada dokumen yang tergenerate."}
          </div>
        )}
      </div>

      {detailDoc && (
        <div className="modalback">
          <div className="modal" style={{ maxWidth: 680, width: "95%" }}>
            <div className="modalhead">
              <div>
                <h2>{detailDoc.template_name}</h2>
                <p>
                  Pemohon: <b>{detailDoc.applicant_name}</b>
                  {detailDoc.spk_no ? ` · No. SPK: ${detailDoc.spk_no}` : ""}
                </p>
              </div>
              <button
                type="button"
                className="iconbtn"
                onClick={() => setDetailDoc(null)}
              >
                <X />
              </button>
            </div>
            <div className="formscroll">
              <div className="tablewrap">
                <table className="fit-table">
                  <tbody>
                    {(Array.isArray(detailDoc.form_fields) && detailDoc.form_fields.length > 0
                      ? detailDoc.form_fields.map((f) => [
                          f.label || f.id,
                          detailDoc.form_values?.[f.id] || "-",
                        ])
                      : Object.entries(detailDoc.form_values || {})
                    ).map(([label, val], idx) => (
                      <tr key={idx}>
                        <td style={{ fontWeight: 600, width: "42%" }}>{label}</td>
                        <td className="wrap-cell">{val || "-"}</td>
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
                onClick={() => setDetailDoc(null)}
              >
                Tutup
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  const target = detailDoc;
                  setDetailDoc(null);
                  openEditModal(target);
                }}
              >
                <Pencil size={16} />
                Edit Data
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  const target = detailDoc;
                  setDetailDoc(null);
                  openOverlayModal(target);
                }}
              >
                <Printer size={16} />
                Print Susulan (Kertas TTD)
              </button>
              <button
                type="button"
                className="secondary"
                onClick={async () => {
                  try {
                    await downloadMosDocxFromOriginalTemplate(detailDoc);
                  } catch (err) {
                    setError(err.message);
                  }
                }}
              >
                <FileText size={16} />
                Download Word (.docx)
              </button>
              <button
                type="button"
                className="primary"
                onClick={async () => {
                  try {
                    await openMosPdfPrintWindow(detailDoc);
                  } catch (err) {
                    setError(err.message);
                  }
                }}
              >
                <Printer size={16} />
                Download PDF
              </button>
            </div>
          </div>
        </div>
      )}

      {editDoc && (
        <div className="modalback">
          <form
            className="modal"
            style={{ maxWidth: 720, width: "95%" }}
            onSubmit={(e) => handleSaveEdit(e, false)}
          >
            <div className="modalhead">
              <div>
                <h2>Edit: {editDoc.template_name}</h2>
                <p>
                  {editDoc.spk_no ? `No. SPK: ${editDoc.spk_no} · ` : ""}
                  Ubah data lalu simpan atau langsung buat PDF ulang.
                </p>
              </div>
              <button
                type="button"
                className="iconbtn"
                onClick={() => setEditDoc(null)}
              >
                <X />
              </button>
            </div>
            <div className="formscroll">
              <div className="formgrid">
                {(Array.isArray(editDoc.form_fields) && editDoc.form_fields.length > 0
                  ? editDoc.form_fields
                  : Object.keys(editValues).map((key) => ({ id: key, label: key }))
                ).map((field) => (
                  <div className="field" key={field.id}>
                    <label>{field.label || field.id}</label>
                    <input
                      type={field.type === "date" ? "date" : "text"}
                      value={editValues[field.id] ?? ""}
                      onChange={(e) =>
                        setEditValues((prev) => ({
                          ...prev,
                          [field.id]: e.target.value,
                        }))
                      }
                    />
                  </div>
                ))}
              </div>
            </div>
            <div className="modalfoot">
              <button
                type="button"
                className="secondary"
                onClick={() => setEditDoc(null)}
              >
                Batal
              </button>
              <button
                type="submit"
                className="secondary"
                disabled={savingEdit}
              >
                <Save size={16} />
                {savingEdit ? "Menyimpan..." : "Simpan Perubahan"}
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  const target = detailDoc;
                  setDetailDoc(null);
                  openOverlayModal(target);
                }}
              >
                <Printer size={16} />
                Print Susulan (Kertas TTD)
              </button>
              <button
                type="button"
                className="secondary"
                disabled={savingEdit}
                onClick={() => {
                  const origDoc = editDoc;
                  const mergedDoc = { ...editDoc, form_values: editValues };
                  setEditDoc(null);
                  openOverlayModal(mergedDoc, origDoc);
                }}
              >
                <Printer size={16} />
                Print Hanya Yang Diubah
              </button>
              <button
                type="button"
                className="primary"
                disabled={savingEdit}
                onClick={(e) => handleSaveEdit(e, true)}
              >
                <Printer size={16} />
                Simpan & Buat PDF
              </button>
            </div>
          </form>
        </div>
      )}

      {overlayDoc && (
        <div className="modalback">
          <div className="modal" style={{ maxWidth: 620, width: "95%" }}>
            <div className="modalhead">
              <div>
                <h2>Print Susulan (Kertas Sudah TTD)</h2>
                <p>
                  Centang hanya kolom yang belum tercetak di kertas sebelumnya (mis. Alamat). Kolom lain dibuat transparan agar tidak menimpa cetakan &amp; tanda tangan.
                </p>
              </div>
              <button
                type="button"
                className="iconbtn"
                onClick={() => setOverlayDoc(null)}
              >
                <X />
              </button>
            </div>
            <div className="formscroll">
              <div style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="secondary"
                  style={{ padding: "5px 10px", fontSize: 11 }}
                  onClick={() =>
                    setOverlayFields(
                      (overlayDoc.form_fields || [])
                        .filter((f) => f.id !== "ktp_attachment" && String(overlayDoc.form_values?.[f.id] || "").trim())
                        .map((f) => f.id)
                    )
                  }
                >
                  Pilih Semua Terisi
                </button>
                <button
                  type="button"
                  className="secondary"
                  style={{ padding: "5px 10px", fontSize: 11 }}
                  onClick={() => setOverlayFields([])}
                >
                  Kosongkan
                </button>
              </div>

              <div style={{ display: "grid", gap: 8, marginBottom: 16 }}>
                {(overlayDoc.form_fields || [])
                  .filter((f) => f.id !== "ktp_attachment")
                  .map((field) => {
                    const val = String(overlayDoc.form_values?.[field.id] || "").trim();
                    const checked = overlayFields.includes(field.id);
                    return (
                      <label
                        key={field.id}
                        style={{
                          display: "flex",
                          alignItems: "flex-start",
                          gap: 10,
                          padding: "8px 10px",
                          border: "1px solid #e2e8f0",
                          borderRadius: 8,
                          background: checked ? "#f8fafc" : "#fff",
                          cursor: val ? "pointer" : "not-allowed",
                          opacity: val ? 1 : 0.55,
                        }}
                      >
                        <input
                          type="checkbox"
                          disabled={!val}
                          checked={checked}
                          onChange={() =>
                            setOverlayFields((prev) =>
                              prev.includes(field.id)
                                ? prev.filter((id) => id !== field.id)
                                : [...prev, field.id]
                            )
                          }
                          style={{ marginTop: 3 }}
                        />
                        <div style={{ fontSize: 12 }}>
                          <b>{field.label || field.id}</b>
                          <div style={{ color: "#64748b", marginTop: 2 }}>
                            {val || "(Kosong)"}
                          </div>
                        </div>
                      </label>
                    );
                  })}
              </div>

              <div className="formgrid">
                <div className="field">
                  <label>Geser Kiri / Kanan (mm)</label>
                  <input
                    type="number"
                    step="0.5"
                    min="-20"
                    max="20"
                    value={overlayOffsetX}
                    onChange={(e) => setOverlayOffsetX(Number(e.target.value) || 0)}
                  />
                </div>
                <div className="field">
                  <label>Geser Atas / Bawah (mm)</label>
                  <input
                    type="number"
                    step="0.5"
                    min="-20"
                    max="20"
                    value={overlayOffsetY}
                    onChange={(e) => setOverlayOffsetY(Number(e.target.value) || 0)}
                  />
                </div>
              </div>
            </div>
            <div className="modalfoot">
              <button
                type="button"
                className="secondary"
                onClick={() => setOverlayDoc(null)}
              >
                Tutup
              </button>
              <button
                type="button"
                className="secondary"
                disabled={downloadingOverlay || overlayFields.length === 0}
                onClick={async () => {
                  setDownloadingOverlay(true);
                  setError("");
                  try {
                    await downloadOverlayDocxForDoc(overlayDoc, {
                      onlyFields: overlayFields,
                    });
                    setNotice("Word (.docx) Susulan berhasil diunduh.");
                    setOverlayDoc(null);
                  } catch (err) {
                    setError(err?.message || "Gagal membuat Word susulan.");
                  } finally {
                    setDownloadingOverlay(false);
                  }
                }}
              >
                <FileText size={16} />
                {downloadingOverlay
                  ? "Memproses..."
                  : `Download Word Susulan (${overlayFields.length})`}
              </button>
              <button
                type="button"
                className="primary"
                disabled={downloadingOverlay || overlayFields.length === 0}
                onClick={async () => {
                  setDownloadingOverlay(true);
                  setError("");
                  try {
                    await downloadOverlayPdfForDoc(overlayDoc, {
                      onlyFields: overlayFields,
                      offsetXmm: overlayOffsetX,
                      offsetYmm: overlayOffsetY,
                    });
                    setNotice("PDF Susulan berhasil diunduh. Masukkan kertas yang sudah TTD ke printer lalu cetak PDF ini.");
                    setOverlayDoc(null);
                  } catch (err) {
                    setError(err?.message || "Gagal membuat PDF susulan.");
                  } finally {
                    setDownloadingOverlay(false);
                  }
                }}
              >
                <Printer size={16} />
                {downloadingOverlay
                  ? "Membuat PDF Susulan..."
                  : `Download PDF Susulan (${overlayFields.length})`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
