import React, { useMemo, useState } from "react";
import {
  Search,
  Plus,
  Pencil,
  Trash2,
  X,
  RefreshCw,
  FileText,
  CheckCircle2,
  GitCompare,
  UserPlus,
  Database,
} from "lucide-react";
import { extractSpkSummary, mapSpkToParams, buildParamsFromTags } from "./lib/mosDocuments.js";
import { fetchCrmSoValidation, normalizeAmSpkCode } from "./lib/crmSpkApi.js";
import { fetchSpkWithAutoLogin } from "./lib/spkApi.js";
import { getSavedOpCredentials } from "./lib/opAuth.js";

// Semua 73 tag unik dari seluruh 30 template dokumen, dikelompokkan rapi
export const CUSTOMER_FIELD_GROUPS = [
  {
    id: "identity",
    title: "01 · Identitas Pemesan / Pembeli",
    fields: [
      { key: "name", label: "Nama Lengkap Pemesan / Direktur", required: true },
      { key: "id_number", label: "No. KTP / NIK" },
      { key: "birth_place", label: "Tempat Lahir" },
      { key: "birth_date", label: "Tanggal Lahir", type: "date" },
      { key: "age", label: "Umur (contoh: 38 Tahun)" },
      { key: "gender", label: "Jenis Kelamin", options: ["", "Laki-Laki", "Perempuan"] },
      { key: "occupation", label: "Pekerjaan" },
      { key: "nationality", label: "Kewarganegaraan", defaultValue: "WNI" },
      { key: "phone", label: "No. HP / WhatsApp" },
      { key: "email", label: "Email" },
      { key: "address", label: "Alamat Lengkap (KTP / Domisili)", full: true },
      { key: "company", label: "Nama Perusahaan (jika a.n. PT/CV)" },
      { key: "position", label: "Jabatan di Perusahaan" },
      { key: "ktp_attachment", label: "Lampiran KTP (Keterangan)", defaultValue: "Terlampir" },
    ],
  },
  {
    id: "stnk",
    title: "02 · Data STNK, Faktur Pajak & Alamat Pengiriman",
    fields: [
      { key: "car_license_name", label: "Nama STNK" },
      { key: "tax_invoice_name", label: "Nama Faktur Pajak" },
      { key: "car_license_address", label: "Alamat STNK / Pengiriman Unit", full: true },
      { key: "street_address", label: "Alamat Jalan (Faktur)" },
      { key: "kelurahan", label: "Kelurahan / Desa" },
      { key: "kecamatan", label: "Kecamatan" },
      { key: "car_license_district", label: "Kota / Kabupaten (STNK)" },
      { key: "provinsi", label: "Provinsi" },
      { key: "plate_no", label: "No. Polisi (Plat)" },
      { key: "plate_choice", label: "No. Pilihan / Acc Nomor" },
      { key: "plate_other", label: "Plat Lainnya (Selain BK Hitam)" },
      { key: "city", label: "Kota Pembuatan Surat", defaultValue: "Medan" },
    ],
  },
  {
    id: "vehicle",
    title: "03 · Data Kendaraan, SPK & DO",
    fields: [
      { key: "spk_no", label: "No. SPK / SO (contoh: AM260349)" },
      { key: "do_date", label: "Tanggal DO", type: "date" },
      { key: "serial_no", label: "No. Seri Dokumen" },
      { key: "brand", label: "Merk Kendaraan", defaultValue: "CHERY" },
      { key: "type", label: "Model / Tipe Kendaraan" },
      { key: "color", label: "Warna Kendaraan" },
      { key: "manufacture_year", label: "Tahun Pembuatan" },
      { key: "cc", label: "Kapasitas Mesin (CC)" },
      { key: "chassis_number", label: "No. Rangka (VIN)" },
      { key: "engine_number", label: "No. Mesin" },
      { key: "sales_person", label: "Nama Sales" },
      { key: "sales_manager", label: "Nama Supervisor / Sales Manager" },
    ],
  },
  {
    id: "payment",
    title: "04 · Pembayaran, Leasing, Kwitansi & Transfer / Refund",
    fields: [
      { key: "payment_method", label: "Metode Pembayaran", options: ["", "Cash", "Kredit", "Transfer"] },
      { key: "leasing", label: "Nama Leasing" },
      { key: "otr_price", label: "Harga OTR (Rp)" },
      { key: "discount", label: "Diskon (Rp)" },
      { key: "net_price", label: "Harga Jual / Net (Rp)" },
      { key: "dp_amount", label: "DP / Uang Muka (Rp)" },
      { key: "remaining_amount", label: "Sisa Pelunasan Leasing (Rp)" },
      { key: "amount", label: "Nominal Transaksi / Transfer (Rp)" },
      { key: "expected_amount", label: "Nominal Seharusnya (Rp)" },
      { key: "refund_amount", label: "Nominal Lebih Bayar / Refund (Rp)" },
      { key: "amount_words", label: "Nominal Terbilang" },
      { key: "receipt_no", label: "No. Kwitansi" },
      { key: "receipt_date", label: "Tanggal Kwitansi", type: "date" },
      { key: "due_date", label: "Tanggal Jatuh Tempo Angsuran", type: "date" },
      { key: "transfer_date", label: "Tanggal Transfer", type: "date" },
      { key: "new_value", label: "Perubahan Menjadi (Kwitansi)" },
      { key: "reason", label: "Alasan / Keterangan", full: true },
      { key: "bank_name", label: "Bank Tujuan Pengembalian (Customer)" },
      { key: "account_name", label: "Nama Pemilik Rekening (Customer)" },
      { key: "account_no", label: "No. Rekening (Customer)" },
      { key: "dealer_bank_name", label: "Bank Tujuan Transfer Awal (MOS)" },
      { key: "dealer_account_no", label: "No. Rekening Tujuan Awal (MOS)" },
      { key: "order_id", label: "Order ID Blibli" },
      { key: "finpay_id", label: "No. Referensi / ID Finpay" },
      { key: "transaction_date", label: "Tanggal Transaksi Blibli/Finpay", type: "date" },
    ],
  },
  {
    id: "power",
    title: "05 · Penerima Kuasa, Pengirim Uang & Pihak Ke-3",
    fields: [
      { key: "documents_receiver_name", label: "Nama Penerima Kuasa / BPKB / Dokumen" },
      { key: "receiver_id_number", label: "No. KTP Penerima Kuasa" },
      { key: "documents_receiver_address", label: "Alamat Penerima Kuasa", full: true },
      { key: "receiver_company", label: "Perusahaan Penerima Kuasa" },
      { key: "receiver_position", label: "Jabatan Penerima Kuasa" },
      { key: "third_party_name", label: "Nama Pihak Ke-3 (Salah Keterangan)" },
      { key: "third_party_id_number", label: "No. KTP Pihak Ke-3" },
      { key: "third_party_address", label: "Alamat Pihak Ke-3", full: true },
      { key: "sender_name", label: "Nama Pengirim Uang (Beda Transfer)" },
      { key: "sender_id_number", label: "No. KTP Pengirim Uang" },
      { key: "sender_address", label: "Alamat Pengirim Uang", full: true },
    ],
  },
];

const ALL_FIELDS_FLAT = CUSTOMER_FIELD_GROUPS.flatMap((g) => g.fields);
const ALL_FIELD_TAGS = ALL_FIELDS_FLAT.map((f) => f.key);
const COMPARE_LABELS = Object.fromEntries(ALL_FIELDS_FLAT.map((f) => [f.key, f.label]));

const COMPARE_KEYS = [
  "name",
  "id_number",
  "address",
  "car_license_name",
  "car_license_address",
  "car_license_district",
  "kelurahan",
  "kecamatan",
  "provinsi",
  "phone",
  "email",
  "gender",
  "age",
  "birth_date",
  "occupation",
  "type",
  "color",
  "manufacture_year",
  "chassis_number",
  "engine_number",
  "otr_price",
  "dp_amount",
  "leasing",
  "sales_person",
  "sales_manager",
];

function createEmptyDocFields() {
  const out = {};
  for (const f of ALL_FIELDS_FLAT) {
    out[f.key] = f.defaultValue || "";
  }
  return out;
}

export function customerRowToDocFields(row) {
  if (!row) return {};
  const v = row.vehicle || {};
  const p = row.payment || {};
  const df = row.doc_fields && typeof row.doc_fields === "object" ? row.doc_fields : {};
  const merged = {
    ...createEmptyDocFields(),
    ...df,
    name: df.name || row.full_name || "",
    id_number: df.id_number || row.nik || "",
    birth_place: df.birth_place || row.birth_place || "",
    birth_date: df.birth_date || row.birth_date || "",
    occupation: df.occupation || row.occupation || "",
    address: df.address || row.address || "",
    phone: df.phone || row.phone || "",
    email: df.email || row.email || "",
    sales_name: df.sales_person || row.sales_name || "",
    sales_person: df.sales_person || row.sales_name || "",
    spk_no: df.spk_no || v.spk_no || "",
    brand: df.brand || v.model || "CHERY",
    type: df.type || v.variant || "",
    color: df.color || v.color || "",
    manufacture_year: df.manufacture_year || v.year || "",
    chassis_number: df.chassis_number || v.vin || "",
    engine_number: df.engine_number || v.engine_no || "",
    otr_price: df.otr_price || (p.price != null ? String(p.price) : ""),
    discount: df.discount || (p.discount != null ? String(p.discount) : ""),
    dp_amount: df.dp_amount || (p.down_payment != null ? String(p.down_payment) : ""),
    payment_method: df.payment_method || p.payment_method || "",
    leasing: df.leasing || p.leasing || "",
    receipt_no: df.receipt_no || p.receipt_no || "",
  };
  return merged;
}

function docFieldsToCustomerPayload(id, docFields) {
  const numOrNull = (val) => {
    const cleaned = String(val || "").replace(/[^\d.-]/g, "");
    if (!cleaned) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  };
  return {
    ...(id ? { id } : {}),
    full_name: String(docFields.name || "").trim(),
    nik: docFields.id_number || "",
    birth_place: docFields.birth_place || "",
    birth_date: docFields.birth_date || null,
    occupation: docFields.occupation || "",
    address: docFields.address || "",
    phone: docFields.phone || "",
    email: docFields.email || "",
    sales_name: docFields.sales_person || "",
    doc_fields: docFields,
    vehicle: {
      model: docFields.brand || "CHERY",
      variant: docFields.type || "",
      color: docFields.color || "",
      year: docFields.manufacture_year || "",
      vin: docFields.chassis_number || "",
      engine_no: docFields.engine_number || "",
      spk_no: docFields.spk_no || "",
    },
    payment: {
      price: numOrNull(docFields.otr_price),
      discount: numOrNull(docFields.discount),
      down_payment: numOrNull(docFields.dp_amount),
      payment_method: docFields.payment_method || "",
      leasing: docFields.leasing || "",
      receipt_no: docFields.receipt_no || "",
    },
  };
}

export default function CustomersPage({
  customers = [],
  busy = false,
  profile,
  session,
  spkData,
  onSpkLoaded,
  onSaveCustomer,
  onDeleteCustomer,
  onUseCustomerForDoc,
}) {
  const userId = session?.user?.id || profile?.id || "anon";
  const [query, setQuery] = useState("");
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [inputMode, setInputMode] = useState("spk"); // "spk" | "manual"
  const [docFields, setDocFields] = useState(createEmptyDocFields);
  const [activeGroup, setActiveGroup] = useState("identity");
  const [saving, setSaving] = useState(false);
  const [localError, setLocalError] = useState("");
  const [localNotice, setLocalNotice] = useState("");

  // SPK + CRM Cross-check state
  const [spkQuery, setSpkQuery] = useState("");
  const [manualSpkCode, setManualSpkCode] = useState("");
  const [loadingSpk, setLoadingSpk] = useState(false);
  const [loadingCross, setLoadingCross] = useState(false);
  const [opFields, setOpFields] = useState({});
  const [crmFields, setCrmFields] = useState({});
  const [sourceChoice, setSourceChoice] = useState({}); // { [key]: "op" | "crm" }

  const spkHeaders = spkData?.headers || [];
  const spkRows = spkData?.rows || [];

  const filteredCustomers = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter((c) => {
      const df = c.doc_fields || {};
      return (
        String(c.full_name || "").toLowerCase().includes(q) ||
        String(c.nik || "").toLowerCase().includes(q) ||
        String(c.phone || "").toLowerCase().includes(q) ||
        String(c.vehicle?.spk_no || df.spk_no || "").toLowerCase().includes(q) ||
        String(c.vehicle?.variant || df.type || "").toLowerCase().includes(q)
      );
    });
  }, [customers, query]);

  const filteredSpkRows = useMemo(() => {
    const amRows = spkRows.filter((row) => {
      const code = normalizeAmSpkCode(extractSpkSummary(spkHeaders, row.cells).spkNo);
      return code.startsWith("AM");
    });
    const q = spkQuery.trim().toLowerCase();
    if (!q) return amRows.slice(0, 40);
    return amRows
      .filter((row) => row.cells?.some((c) => String(c || "").toLowerCase().includes(q)))
      .slice(0, 40);
  }, [spkRows, spkHeaders, spkQuery]);

  function openNewModal(mode = "spk") {
    setEditingId(null);
    setInputMode(mode);
    setDocFields(createEmptyDocFields());
    setOpFields({});
    setCrmFields({});
    setSourceChoice({});
    setManualSpkCode("");
    setActiveGroup("identity");
    setLocalError("");
    setLocalNotice("");
    setShowModal(true);
  }

  function openEditModal(customer) {
    setEditingId(customer.id);
    setInputMode("manual");
    setDocFields(customerRowToDocFields(customer));
    setOpFields({});
    setCrmFields({});
    setSourceChoice({});
    setManualSpkCode(customer.vehicle?.spk_no || customer.doc_fields?.spk_no || "");
    setActiveGroup("identity");
    setLocalError("");
    setLocalNotice("");
    setShowModal(true);
  }

  async function handleLoadSpkFromOp() {
    const creds = getSavedOpCredentials(userId);
    if (!creds.username || !creds.password) {
      setLocalError("Akun OP belum diatur di Pengaturan.");
      return;
    }
    setLoadingSpk(true);
    setLocalError("");
    try {
      const res = await fetchSpkWithAutoLogin({
        userId,
        presetChoice: "all",
        useDateRange: false,
      });
      onSpkLoaded?.({ headers: res.headers || [], rows: res.rows || [] });
      setLocalNotice(`Berhasil memuat ${res.rows?.length || 0} baris SPK dari OP.`);
    } catch (err) {
      setLocalError(err?.message || "Gagal memuat data SPK dari OP.");
    } finally {
      setLoadingSpk(false);
    }
  }

  async function runCrossCheck(spkRow, spkCodeOverride = "") {
    setLoadingCross(true);
    setLocalError("");
    setLocalNotice("");

    const summary = spkRow ? extractSpkSummary(spkHeaders, spkRow.cells) : null;
    const spkCode = normalizeAmSpkCode(spkCodeOverride || summary?.spkNo || "");
    const paramDefs = buildParamsFromTags(ALL_FIELD_TAGS);

    const mappedOp = spkRow
      ? mapSpkToParams(spkHeaders, spkRow.cells, paramDefs, profile?.full_name || "")
      : {};
    if (spkCode && !mappedOp.spk_no) mappedOp.spk_no = spkCode;

    let mappedCrm = {};
    let crmError = "";
    if (spkCode && spkCode.startsWith("AM")) {
      try {
        const crmRes = await fetchCrmSoValidation(spkCode);
        mappedCrm = crmRes?.mappedFields || {};
      } catch (err) {
        crmError = err?.message || "Data CRM tidak ditemukan.";
      }
    }

    setOpFields(mappedOp);
    setCrmFields(mappedCrm);

    // Default choice: CRM if available, else OP; build merged fields
    const nextChoice = {};
    const nextDoc = { ...docFields };
    for (const key of ALL_FIELD_TAGS) {
      const crmVal = String(mappedCrm[key] || "").trim();
      const opVal = String(mappedOp[key] || "").trim();
      if (crmVal) {
        nextChoice[key] = "crm";
        nextDoc[key] = crmVal;
      } else if (opVal) {
        nextChoice[key] = "op";
        nextDoc[key] = opVal;
      }
    }
    if (spkCode) nextDoc.spk_no = spkCode;

    setSourceChoice(nextChoice);
    setDocFields(nextDoc);
    setLoadingCross(false);

    if (crmError) {
      setLocalNotice(`Data OP dimuat untuk ${spkCode || "SPK"}. Catatan CRM: ${crmError}`);
    } else {
      setLocalNotice(
        `Cross-check OP & CRM selesai untuk SPK ${spkCode}. Silakan pilih sumber data pada preview di bawah jika ada perbedaan.`
      );
    }
  }

  function pickSourceForField(key, source) {
    const val = source === "crm" ? crmFields[key] : opFields[key];
    if (!val) return;
    setSourceChoice((prev) => ({ ...prev, [key]: source }));
    setDocFields((prev) => ({ ...prev, [key]: val }));
  }

  function applyAllPriority(priority) {
    const nextChoice = { ...sourceChoice };
    const nextDoc = { ...docFields };
    for (const key of ALL_FIELD_TAGS) {
      const first = priority === "crm" ? crmFields[key] : opFields[key];
      const second = priority === "crm" ? opFields[key] : crmFields[key];
      if (first) {
        nextChoice[key] = priority;
        nextDoc[key] = first;
      } else if (second) {
        nextChoice[key] = priority === "crm" ? "op" : "crm";
        nextDoc[key] = second;
      }
    }
    setSourceChoice(nextChoice);
    setDocFields(nextDoc);
  }

  const comparisonRows = useMemo(() => {
    return COMPARE_KEYS.filter((k) => opFields[k] || crmFields[k]).map((k) => {
      const opVal = String(opFields[k] || "").trim();
      const crmVal = String(crmFields[k] || "").trim();
      const differs = Boolean(opVal && crmVal && opVal.toLowerCase() !== crmVal.toLowerCase());
      return {
        key: k,
        label: COMPARE_LABELS[k] || k,
        opVal,
        crmVal,
        differs,
        selected: sourceChoice[k] || (crmVal ? "crm" : "op"),
      };
    });
  }, [opFields, crmFields, sourceChoice]);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!String(docFields.name || "").trim()) {
      setLocalError("Nama Lengkap Pemesan wajib diisi.");
      setActiveGroup("identity");
      return;
    }
    setSaving(true);
    setLocalError("");
    try {
      const payload = docFieldsToCustomerPayload(editingId, docFields);
      await onSaveCustomer(payload);
      setShowModal(false);
    } catch (err) {
      setLocalError(err?.message || "Gagal menyimpan data pelanggan ke Supabase.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <div className="panel">
        <div className="panelhead">
          <div>
            <h3>Database Pelanggan Lengkap (Supabase)</h3>
            <p>
              Gabungan seluruh 73 field template dokumen · Cross-check OP & CRM atau Input Manual
            </p>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" className="primary" onClick={() => openNewModal("spk")}>
              <GitCompare size={16} /> Ambil dari Data SPK (OP + CRM)
            </button>
            <button type="button" className="secondary" onClick={() => openNewModal("manual")}>
              <UserPlus size={16} /> Input Manual
            </button>
          </div>
        </div>

        <div className="toolbar">
          <div className="search">
            <Search size={16} color="var(--muted)" />
            <input
              placeholder="Cari nama, NIK, No. SPK, HP, atau tipe kendaraan..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        </div>

        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>Pelanggan</th>
                <th>No. SPK & Kendaraan</th>
                <th>Pembayaran</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {filteredCustomers.map((c) => {
                const df = c.doc_fields || {};
                const spkNo = c.vehicle?.spk_no || df.spk_no || "-";
                const variant = c.vehicle?.variant || df.type || "-";
                return (
                  <tr key={c.id}>
                    <td>
                      <b>{c.full_name}</b>
                      <br />
                      <span style={{ fontSize: 12, color: "var(--muted)" }}>
                        NIK: {c.nik || "-"} · STNK: {df.car_license_name || c.full_name}
                      </span>
                    </td>
                    <td>
                      <b>{spkNo}</b>
                      <br />
                      <span style={{ fontSize: 12, color: "var(--muted)" }}>
                        {variant} · {c.vehicle?.color || df.color || "-"}
                      </span>
                    </td>
                    <td>
                      {c.payment?.payment_method || df.payment_method || "-"}
                      <br />
                      <span style={{ fontSize: 12, color: "var(--muted)" }}>
                        {c.payment?.leasing || df.leasing || ""}
                      </span>
                    </td>
                    <td>
                      <div className="actions">
                        <button
                          type="button"
                          className="primary"
                          style={{ padding: "6px 10px", fontSize: 11 }}
                          onClick={() => onUseCustomerForDoc?.(c)}
                          title="Gunakan data pelanggan ini di Generate Dokumen"
                        >
                          <FileText size={14} /> Pakai Generate
                        </button>
                        <button className="iconbtn" onClick={() => openEditModal(c)} title="Edit">
                          <Pencil size={15} />
                        </button>
                        <button
                          className="iconbtn del"
                          onClick={() => onDeleteCustomer?.(c)}
                          title="Hapus"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filteredCustomers.length === 0 && (
                <tr>
                  <td colSpan={4} style={{ textAlign: "center", padding: 32, color: "var(--muted)" }}>
                    {busy
                      ? "Memuat data pelanggan dari Supabase..."
                      : "Belum ada data pelanggan. Pilih 'Ambil dari Data SPK' atau 'Input Manual'."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showModal && (
        <div className="modalback">
          <form className="modal" style={{ width: "min(960px, 100%)" }} onSubmit={handleSubmit}>
            <div className="modalhead">
              <div>
                <h2>
                  {editingId
                    ? "Edit Data Pelanggan (Lengkap)"
                    : "Tambah Data Pelanggan (Simpan ke Supabase)"}
                </h2>
                <p>
                  Pilih sumber dari Data SPK (cross-check OP & CRM) atau isi manual seluruh kolom dokumen.
                </p>
              </div>
              <button type="button" className="iconbtn" onClick={() => setShowModal(false)}>
                <X size={18} />
              </button>
            </div>

            <div style={{ padding: "16px 22px", overflowY: "auto", flex: 1 }}>
              {/* Mode Switcher */}
              <div style={{ display: "flex", gap: 8, marginBottom: 14, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className={inputMode === "spk" ? "primary" : "secondary"}
                  onClick={() => setInputMode("spk")}
                >
                  <Database size={15} /> 1. Ambil dari Data SPK (OP + CRM)
                </button>
                <button
                  type="button"
                  className={inputMode === "manual" ? "primary" : "secondary"}
                  onClick={() => setInputMode("manual")}
                >
                  <Plus size={15} /> 2. Input Manual Semua Data
                </button>
              </div>

              {localError && (
                <div className="notice" style={{ background: "#fee2e2", borderColor: "#fecaca", color: "#991b1b", marginBottom: 12 }}>
                  {localError}
                </div>
              )}
              {localNotice && (
                <div className="notice" style={{ marginBottom: 12 }}>
                  {localNotice}
                </div>
              )}

              {/* SPK + CRM Cross-check Panel */}
              {inputMode === "spk" && (
                <div
                  style={{
                    border: "1px solid #e1e6ed",
                    borderRadius: 10,
                    padding: 14,
                    marginBottom: 16,
                    background: "#f8fafc",
                  }}
                >
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 10 }}>
                    <input
                      className="shortinput"
                      style={{ flex: "1 1 220px", background: "#fff" }}
                      placeholder="Masukkan Kode SPK AM... (contoh: AM260349) atau cari di daftar"
                      value={manualSpkCode}
                      onChange={(e) => {
                        setManualSpkCode(e.target.value);
                        setSpkQuery(e.target.value);
                      }}
                    />
                    <button
                      type="button"
                      className="primary"
                      disabled={loadingCross || !manualSpkCode.trim()}
                      onClick={() => {
                        const code = normalizeAmSpkCode(manualSpkCode);
                        const matchRow = spkRows.find(
                          (r) => normalizeAmSpkCode(extractSpkSummary(spkHeaders, r.cells).spkNo) === code
                        );
                        runCrossCheck(matchRow || null, code);
                      }}
                    >
                      <GitCompare size={15} /> {loadingCross ? "Mencari OP & CRM..." : "Cari & Cross-Check OP + CRM"}
                    </button>
                    <button
                      type="button"
                      className="secondary"
                      disabled={loadingSpk}
                      onClick={handleLoadSpkFromOp}
                    >
                      <RefreshCw size={15} /> {loadingSpk ? "Memuat..." : `Muat Daftar SPK OP (${spkRows.length})`}
                    </button>
                  </div>

                  {filteredSpkRows.length > 0 && (
                    <div style={{ maxHeight: 150, overflowY: "auto", border: "1px solid #e1e6ed", borderRadius: 8, background: "#fff", marginBottom: 12 }}>
                      {filteredSpkRows.map((row, idx) => {
                        const sum = extractSpkSummary(spkHeaders, row.cells);
                        return (
                          <div
                            key={`${sum.spkNo}-${idx}`}
                            onClick={() => {
                              setManualSpkCode(sum.spkNo);
                              runCrossCheck(row, sum.spkNo);
                            }}
                            style={{
                              padding: "8px 12px",
                              borderBottom: "1px solid #f1f5f9",
                              cursor: "pointer",
                              display: "flex",
                              justifyContent: "space-between",
                              fontSize: 12,
                            }}
                          >
                            <span>
                              <b>{sum.spkNo}</b> · {sum.customerName || "-"}
                            </span>
                            <span style={{ color: "#64748b" }}>
                              {sum.vehicleType || "-"} ({sum.color || "-"})
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Cross-check OP vs CRM Preview */}
                  {comparisonRows.length > 0 && (
                    <div>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 8 }}>
                        <b style={{ fontSize: 12, color: "#172334" }}>
                          Preview Perbandingan Data OP vs CRM (Klik untuk pilih sumber)
                        </b>
                        <div style={{ display: "flex", gap: 6 }}>
                          <button type="button" className="secondary" style={{ padding: "6px 10px", fontSize: 11 }} onClick={() => applyAllPriority("crm")}>
                            Pakai Semua Prioritas CRM
                          </button>
                          <button type="button" className="secondary" style={{ padding: "6px 10px", fontSize: 11 }} onClick={() => applyAllPriority("op")}>
                            Pakai Semua Prioritas OP
                          </button>
                        </div>
                      </div>

                      <div style={{ maxHeight: 220, overflowY: "auto", display: "grid", gap: 6 }}>
                        {comparisonRows.map((item) => (
                          <div
                            key={item.key}
                            style={{
                              display: "grid",
                              gridTemplateColumns: "150px 1fr 1fr",
                              gap: 8,
                              padding: 8,
                              borderRadius: 8,
                              background: item.differs ? "#fffbeb" : "#fff",
                              border: `1px solid ${item.differs ? "#f59e0b" : "#e2e8f0"}`,
                              fontSize: 12,
                              alignItems: "center",
                            }}
                          >
                            <div>
                              <b>{item.label}</b>
                              {item.differs && (
                                <div style={{ color: "#b45309", fontSize: 11 }}>Berbeda antara OP & CRM</div>
                              )}
                            </div>

                            <button
                              type="button"
                              disabled={!item.opVal}
                              onClick={() => pickSourceForField(item.key, "op")}
                              style={{
                                textAlign: "left",
                                padding: "6px 8px",
                                borderRadius: 6,
                                border: item.selected === "op" ? "2px solid #2563eb" : "1px solid #cbd5e1",
                                background: item.selected === "op" ? "#eff6ff" : "#fff",
                                cursor: item.opVal ? "pointer" : "not-allowed",
                                opacity: item.opVal ? 1 : 0.45,
                              }}
                            >
                              <div style={{ fontWeight: 700, fontSize: 11, color: "#1d4ed8", display: "flex", justifyContent: "space-between" }}>
                                <span>OP</span>
                                {item.selected === "op" && <CheckCircle2 size={13} />}
                              </div>
                              <div>{item.opVal || "(kosong di OP)"}</div>
                            </button>

                            <button
                              type="button"
                              disabled={!item.crmVal}
                              onClick={() => pickSourceForField(item.key, "crm")}
                              style={{
                                textAlign: "left",
                                padding: "6px 8px",
                                borderRadius: 6,
                                border: item.selected === "crm" ? "2px solid #059669" : "1px solid #cbd5e1",
                                background: item.selected === "crm" ? "#ecfdf5" : "#fff",
                                cursor: item.crmVal ? "pointer" : "not-allowed",
                                opacity: item.crmVal ? 1 : 0.45,
                              }}
                            >
                              <div style={{ fontWeight: 700, fontSize: 11, color: "#047857", display: "flex", justifyContent: "space-between" }}>
                                <span>CRM</span>
                                {item.selected === "crm" && <CheckCircle2 size={13} />}
                              </div>
                              <div>{item.crmVal || "(kosong di CRM)"}</div>
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Group Tabs for the 73 unified fields */}
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 14, paddingBottom: 10, borderBottom: "1px solid #edf0f3" }}>
                {CUSTOMER_FIELD_GROUPS.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    className={activeGroup === g.id ? "primary" : "secondary"}
                    style={{ fontSize: 11, padding: "7px 11px" }}
                    onClick={() => setActiveGroup(g.id)}
                  >
                    {g.title}
                  </button>
                ))}
              </div>

              {CUSTOMER_FIELD_GROUPS.filter((g) => g.id === activeGroup).map((g) => (
                <div className="formgrid" key={g.id}>
                  {g.fields.map((f) => (
                    <div
                      className="field"
                      style={f.full ? { gridColumn: "1 / -1" } : undefined}
                      key={f.key}
                    >
                      <label>
                        {f.label}
                        {f.required ? " *" : ""}
                      </label>
                      {f.options ? (
                        <select
                          value={docFields[f.key] || ""}
                          onChange={(e) => setDocFields((prev) => ({ ...prev, [f.key]: e.target.value }))}
                        >
                          {f.options.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt || "-- Pilih --"}
                            </option>
                          ))}
                        </select>
                      ) : f.full ? (
                        <textarea
                          rows={2}
                          value={docFields[f.key] || ""}
                          onChange={(e) => setDocFields((prev) => ({ ...prev, [f.key]: e.target.value }))}
                        />
                      ) : (
                        <input
                          type={f.type || "text"}
                          value={docFields[f.key] || ""}
                          onChange={(e) => setDocFields((prev) => ({ ...prev, [f.key]: e.target.value }))}
                        />
                      )}
                    </div>
                  ))}
                </div>
              ))}
            </div>

            <div className="modalfoot">
              <button type="button" className="secondary" onClick={() => setShowModal(false)}>
                Batal
              </button>
              <button type="submit" className="primary" disabled={saving}>
                {saving ? "Menyimpan ke Supabase..." : editingId ? "Perbarui Data Pelanggan" : "Simpan ke Supabase"}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
