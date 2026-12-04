import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Search,
  FileText,
  Printer,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  X,
  Image as ImageIcon,
  ExternalLink,
  Upload,
  ScanLine,
  Trash2,
} from "lucide-react";
import {
  buildParamsFromTags,
  deleteLocalTemplate,
  downloadMosDocxFromOriginalTemplate,
  extractSpkSummary,
  fetchLocalTemplates,
  fetchMosTemplates,
  initMosDocGenerator,
  mapSpkToParams,
  openMosPdfPrintWindow,
  saveGeneratedMosDoc,
  uploadLocalTemplate,
} from "./lib/mosDocuments.js";
import { getSavedDefaultCity, getSavedOpCredentials, loginToMos } from "./lib/opAuth.js";
import { customerRowToDocFields } from "./CustomersPage.jsx";
import { fetchSpkWithAutoLogin } from "./lib/spkApi.js";
import { runOcrScan } from "./lib/ocrParser.js";
import { logSalesActivity } from "./lib/activityLog.js";
import {
  assertAmSpkCode,
  fetchCrmSoValidation,
  normalizeAmSpkCode,
} from "./lib/crmSpkApi.js";

export default function MosDocGeneratorPage({
  profile,
  session,
  spkData,
  onSpkLoaded,
  selectedSpk,
  onSelectSpk,
  selectedCustomer = null,
  onSelectCustomer,
  customers = [],
  crmDataBySpk: externalCrmDataBySpk,
  setCrmDataBySpk: externalSetCrmDataBySpk,
  activeCrmRecord: externalActiveCrmRecord,
  setActiveCrmRecord: externalSetActiveCrmRecord,
  onGoToGenerated,
  onGoToSettings,
}) {
  const userId = profile?.id || session?.user?.id || "default";
  const canDeleteTemplate = !["sales", "sales_manager"].includes(profile?.role);

  const [templateSource, setTemplateSource] = useState("local"); // "local" | "op"
  const [templates, setTemplates] = useState([]);
  const [localTemplates, setLocalTemplates] = useState([]);
  const [uploadingTemplate, setUploadingTemplate] = useState(false);
  const [totalRecords, setTotalRecords] = useState(0);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(3);
  const [loadingList, setLoadingList] = useState(false);

  const [activeGenerator, setActiveGenerator] = useState(null);
  const [batchForms, setBatchForms] = useState([]);
  const [activeFormIndex, setActiveFormIndex] = useState(0);
  const [selectedTemplateFiles, setSelectedTemplateFiles] = useState([]);
  const [loadingForm, setLoadingForm] = useState(false);
  const [formValues, setFormValues] = useState({});
  const [saving, setSaving] = useState(false);
  const saveLockRef = useRef(false);

  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [showSpkPicker, setShowSpkPicker] = useState(false);
  const [spkSearch, setSpkSearch] = useState("");
  const [loadingSpkList, setLoadingSpkList] = useState(false);
  const [loadingCrm, setLoadingCrm] = useState(false);
  const [localCrmDataBySpk, setLocalCrmDataBySpk] = useState({});
  const [localActiveCrmRecord, setLocalActiveCrmRecord] = useState(null);
  const crmDataBySpk = externalCrmDataBySpk ?? localCrmDataBySpk;
  const setCrmDataBySpk = externalSetCrmDataBySpk ?? setLocalCrmDataBySpk;
  const activeCrmRecord = externalActiveCrmRecord ?? localActiveCrmRecord;
  const setActiveCrmRecord = externalSetActiveCrmRecord ?? setLocalActiveCrmRecord;

  const [sharedEdits, setSharedEdits] = useState(() => {
    try {
      const raw = sessionStorage.getItem("mos_shared_edits_v1");
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });
  useEffect(() => {
    try {
      sessionStorage.setItem("mos_shared_edits_v1", JSON.stringify(sharedEdits));
    } catch {}
  }, [sharedEdits]);

  const [sidePreview, setSidePreview] = useState(null); // { label, url }
  const [sidePreviewError, setSidePreviewError] = useState(false);
  const [ocrBusy, setOcrBusy] = useState("");
  const [ocrWarnings, setOcrWarnings] = useState([]);
  const [ocrPreview, setOcrPreview] = useState(null);
  const [showMediaModal, setShowMediaModal] = useState(false);
  const [mediaErrors, setMediaErrors] = useState({});
  const localPhotoRef = useRef(null);
  const templateUploadRef = useRef(null);
  const formPanelRef = useRef(null);

  const spkHeaders = spkData?.headers || [];
  const spkRows = spkData?.rows || [];

  const selectedSpkSummary = useMemo(() => {
    if (!selectedSpk?.cells?.length) return null;
    return extractSpkSummary(spkHeaders, selectedSpk.cells);
  }, [selectedSpk, spkHeaders]);

  const filteredSpkRows = useMemo(() => {
    const amRows = spkRows.filter((row) => {
      const code = normalizeAmSpkCode(extractSpkSummary(spkHeaders, row.cells).spkNo);
      return code.startsWith("AM");
    });
    const q = spkSearch.trim().toLowerCase();
    if (!q) return amRows;
    return amRows.filter(
      (row) =>
        row.sources?.some((s) => s.toLowerCase().includes(q)) ||
        row.cells?.some((c) => String(c || "").toLowerCase().includes(q))
    );
  }, [spkRows, spkHeaders, spkSearch]);

  async function loadSpkDirectly() {
    setLoadingSpkList(true);
    setError("");
    try {
      const res = await fetchSpkWithAutoLogin({ userId, presetChoice: "1" });
      onSpkLoaded?.({ headers: res.headers, rows: res.rows });
    } catch (err) {
      const msg = err?.message || "";
      if (msg === "NO_OP_CREDS") {
        setError("Akun OP belum diatur. Isi Username & Password OP di menu Pengaturan.");
      } else if (msg.startsWith("LOCK::")) {
        setError(msg.replace("LOCK::", ""));
      } else {
        setError("Gagal memuat data SPK: " + msg);
      }
    } finally {
      setLoadingSpkList(false);
    }
  }

  async function loadTemplates(targetPage = page, targetSearch = search, targetSize = pageSize) {
    setLoadingList(true);
    setError("");
    try {
      const res = await fetchMosTemplates({
        start: targetPage * targetSize,
        length: targetSize,
        search: targetSearch,
        draw: targetPage + 1,
      });
      setTemplates(res.items);
      setTotalRecords(res.recordsFiltered);
    } catch (err) {
      if (err?.message === "SESSION_EXPIRED") {
        const creds = getSavedOpCredentials(userId);
        if (creds.username && creds.password) {
          try {
            const loginRes = await loginToMos(creds.username, creds.password);
            if (loginRes.ok) {
              const retry = await fetchMosTemplates({
                start: targetPage * targetSize,
                length: targetSize,
                search: targetSearch,
                draw: targetPage + 1,
              });
              setTemplates(retry.items);
              setTotalRecords(retry.recordsFiltered);
              return;
            }
            setError(loginRes.error || "Gagal login OP otomatis.");
            return;
          } catch (retryErr) {
            setError(retryErr?.message || "Gagal terhubung ke OP.");
            return;
          }
        }
        setError("Akun OP belum diatur. Silahkan isi Username & Password OP di menu Pengaturan.");
      } else {
        setError(err?.message || "Gagal memuat daftar template MOS.");
      }
    } finally {
      setLoadingList(false);
    }
  }

  async function loadLocalTemplatesList() {
    setLoadingList(true);
    setError("");
    try {
      const items = await fetchLocalTemplates();
      setLocalTemplates(items);
    } catch (err) {
      setError(err?.message || "Gagal memuat template lokal.");
    } finally {
      setLoadingList(false);
    }
  }

  useEffect(() => {
    loadLocalTemplatesList();
    const creds = getSavedOpCredentials(userId);
    if (creds.username && creds.password && spkRows.length === 0) {
      loadSpkDirectly();
    }
  }, []);

  async function handleUploadCustomTemplate(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setUploadingTemplate(true);
    setError("");
    setNotice("");
    try {
      const res = await uploadLocalTemplate(file);
      const newItem = {
        no: "1",
        fileName: res.fileName,
        name: res.fileName.replace(/\.docx$/i, ""),
        tags: res.tags || [],
        size: file.size,
        updatedAt: new Date().toISOString(),
      };
      setLocalTemplates((prev) => {
        const filtered = prev.filter((t) => t.fileName !== res.fileName);
        return [newItem, ...filtered].map((item, idx) => ({ ...item, no: String(idx + 1) }));
      });
      if (activeGenerator?.local_file_name === res.fileName) {
        const nextParams = buildParamsFromTags(res.tags || []);
        setActiveGenerator({
          id: 0,
          local_file_name: res.fileName,
          template: newItem.name,
          params: nextParams,
        });
        applySpkToCurrentForm(selectedSpk, nextParams);
      }
      setTemplateSource("local");
      setPage(0);
      setNotice(
        `Template "${res.fileName}" berhasil disimpan ke folder templates (${res.tags?.length || 0} placeholder terdeteksi).`
      );
      loadLocalTemplatesList();
    } catch (err) {
      setError(err?.message || "Gagal mengunggah template DOCX.");
    } finally {
      setUploadingTemplate(false);
    }
  }

  async function handleDeleteCustomTemplate(fileName) {
    if (!confirm(`Hapus template "${fileName}" dari folder templates?`)) return;
    setError("");
    setLocalTemplates((prev) =>
      prev
        .filter((t) => t.fileName !== fileName)
        .map((item, idx) => ({ ...item, no: String(idx + 1) }))
    );
    if (activeGenerator?.local_file_name === fileName) {
      setActiveGenerator(null);
      setFormValues({});
      setSidePreview(null);
      setOcrWarnings([]);
    }
    try {
      await deleteLocalTemplate(fileName);
      setNotice(`Template "${fileName}" berhasil dihapus.`);
      loadLocalTemplatesList();
    } catch (err) {
      setError(err?.message || "Gagal menghapus template.");
      loadLocalTemplatesList();
    }
  }

  const SHARED_SYNC_FIELDS = new Set([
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
    "type",
    "color",
    "manufacture_year",
    "chassis_number",
    "engine_number",
    "spk_no",
    "do_no",
    "do_date",
    "city",
    "today",
    "sales_person",
    "leasing",
    "documents_receiver_name",
    "documents_receiver_address",
  ]);

  function resolveMatchingCustomer(spkRow = selectedSpk, crmOverride = null) {
    if (selectedCustomer) return selectedCustomer;
    if (!Array.isArray(customers) || customers.length === 0) return null;
    const spkSummary = spkRow ? extractSpkSummary(spkHeaders, spkRow.cells) : null;
    const spkCode = normalizeAmSpkCode(spkSummary?.spkNo || activeCrmRecord?.soNumber || "");
    if (spkCode) {
      const bySpk = customers.find(
        (c) => normalizeAmSpkCode(c.vehicle?.spk_no || c.doc_fields?.spk_no || "") === spkCode
      );
      if (bySpk) return bySpk;
    }
    const nik = String(crmOverride?.id_number || activeCrmRecord?.mappedFields?.id_number || "").trim();
    if (nik) {
      const byNik = customers.find((c) => String(c.nik || c.doc_fields?.id_number || "").trim() === nik);
      if (byNik) return byNik;
    }
    const custName = String(
      crmOverride?.name || activeCrmRecord?.mappedFields?.name || spkSummary?.customerName || ""
    )
      .trim()
      .toUpperCase();
    if (custName) {
      const byName = customers.find((c) => String(c.full_name || "").trim().toUpperCase() === custName);
      if (byName) return byName;
    }
    return null;
  }

  const resolvedCustomer = useMemo(
    () => resolveMatchingCustomer(selectedSpk),
    [selectedCustomer, customers, selectedSpk, spkHeaders, activeCrmRecord]
  );

  function buildMappedValues(params, spkRow = selectedSpk, crmOverride = null) {
    const mapped = mapSpkToParams(
      spkHeaders,
      spkRow?.cells || [],
      params,
      profile?.full_name || ""
    );
    const matchedCust = resolveMatchingCustomer(spkRow, crmOverride);
    const spkSummary = spkRow ? extractSpkSummary(spkHeaders, spkRow.cells) : null;
    const spkCode = normalizeAmSpkCode(
      spkSummary?.spkNo ||
        activeCrmRecord?.soNumber ||
        matchedCust?.vehicle?.spk_no ||
        matchedCust?.doc_fields?.spk_no ||
        ""
    );
    const crmFields = crmOverride || (spkCode ? crmDataBySpk[spkCode]?.mappedFields : null);
    if (crmFields) {
      for (const p of params || []) {
        if (crmFields[p.id]) {
          mapped[p.id] = crmFields[p.id];
        }
      }
    }
    if (matchedCust) {
      const custFields = customerRowToDocFields(matchedCust);
      for (const p of params || []) {
        if (custFields[p.id]) {
          mapped[p.id] = custFields[p.id];
        }
      }
    }
    for (const p of params || []) {
      if (sharedEdits[p.id] !== undefined && sharedEdits[p.id] !== "") {
        mapped[p.id] = sharedEdits[p.id];
      }
    }
    if ("city" in mapped && !mapped.city) {
      mapped.city = getSavedDefaultCity(userId);
    }
    return mapped;
  }

  async function loadCrmAndApply(rawCode, spkRow = selectedSpk) {
    setError("");
    setNotice("");
    let validCode = "";
    try {
      validCode = assertAmSpkCode(rawCode);
    } catch (err) {
      setError(err.message);
      return null;
    }

    setLoadingCrm(true);
    try {
      const crmRes = await fetchCrmSoValidation(validCode);
      setCrmDataBySpk((prev) => ({ ...prev, [validCode]: crmRes }));
      setActiveCrmRecord(crmRes);
      applySpkToCurrentForm(spkRow, activeGenerator?.params, crmRes.mappedFields);
      setNotice(`Data CRM untuk SPK ${validCode} berhasil dimuat & diterapkan ke form.`);
      return crmRes;
    } catch (err) {
      setError(err?.message || `Gagal mengambil data CRM untuk ${validCode}.`);
      return null;
    } finally {
      setLoadingCrm(false);
    }
  }

  function handleSelectLocalTemplate(item) {
    setError("");
    setNotice("");
    setSidePreview(null);
    setOcrWarnings([]);
    const params = buildParamsFromTags(item.tags);
    const values = buildMappedValues(params);
    const entry = {
      id: 0,
      local_file_name: item.fileName,
      template: item.name,
      params,
      values,
    };
    setBatchForms([entry]);
    setActiveFormIndex(0);
    setActiveGenerator(entry);
    setFormValues(values);
    setTimeout(() => {
      formPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 100);
  }

  function toggleTemplateSelection(fileName) {
    setSelectedTemplateFiles((prev) =>
      prev.includes(fileName)
        ? prev.filter((f) => f !== fileName)
        : [...prev, fileName]
    );
  }

  function handleOpenSelectedBatch() {
    const chosen = localTemplates.filter((t) =>
      selectedTemplateFiles.includes(t.fileName)
    );
    if (chosen.length === 0) return;
    setError("");
    setNotice("");
    setSidePreview(null);
    setOcrWarnings([]);
    const entries = chosen.map((item) => {
      const params = buildParamsFromTags(item.tags);
      return {
        id: 0,
        local_file_name: item.fileName,
        template: item.name,
        params,
        values: buildMappedValues(params),
      };
    });
    setBatchForms(entries);
    setActiveFormIndex(0);
    setActiveGenerator(entries[0]);
    setFormValues(entries[0].values);
    setTimeout(() => {
      formPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 100);
  }

  function switchBatchForm(nextIdx) {
    if (nextIdx < 0 || nextIdx >= batchForms.length) return;
    const syncedForms = batchForms.map((item, idx) =>
      idx === activeFormIndex ? { ...item, values: formValues } : item
    );
    setBatchForms(syncedForms);
    setActiveFormIndex(nextIdx);
    setActiveGenerator(syncedForms[nextIdx]);
    setFormValues(syncedForms[nextIdx].values || {});
  }

  function updateFormField(fieldId, nextVal) {
    setFormValues((prev) => ({
      ...prev,
      [fieldId]: nextVal,
    }));
    setSharedEdits((prev) => ({
      ...prev,
      [fieldId]: nextVal,
    }));
    setBatchForms((prev) =>
      prev.map((item, idx) => {
        const hasField = item.params.some((p) => p.id === fieldId);
        if (idx === activeFormIndex) {
          return { ...item, values: { ...item.values, [fieldId]: nextVal } };
        }
        if (SHARED_SYNC_FIELDS.has(fieldId) && hasField) {
          return { ...item, values: { ...item.values, [fieldId]: nextVal } };
        }
        return item;
      })
    );
  }

  function applySpkToCurrentForm(spkRow, params = activeGenerator?.params, crmOverride = null) {
    if (!params?.length) return;
    const mapped = buildMappedValues(params, spkRow, crmOverride);
    setFormValues(mapped);
    if (batchForms.length > 0) {
      setBatchForms((prev) =>
        prev.map((item) => ({
          ...item,
          values: buildMappedValues(item.params, spkRow, crmOverride),
        }))
      );
    }
  }

  async function handleSelectTemplate(item) {
    setError("");
    setNotice("");
    setSidePreview(null);
    setOcrWarnings([]);
    setLoadingForm(true);
    try {
      const initData = await initMosDocGenerator(item.id);
      setActiveGenerator(initData);
      applySpkToCurrentForm(selectedSpk, initData.params);
      setTimeout(() => {
        formPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 100);
    } catch (err) {
      if (err?.message === "SESSION_EXPIRED") {
        setError("Session OP habis. Klik Refresh untuk menyambung ulang.");
      } else {
        setError(err?.message || "Gagal memuat form template.");
      }
    } finally {
      setLoadingForm(false);
    }
  }

  async function runAutoOcr(fileOrBlob, mode, targetRole = "so", previewUrl = "") {
    if (!fileOrBlob || !activeGenerator) return;
    setError("");
    setNotice("");
    setOcrWarnings([]);
    setOcrBusy("Membaca dokumen... 0%");
    try {
      const { data, warnings, detectedType } = await runOcrScan(fileOrBlob, mode, (pct) => {
        setOcrBusy(`Membaca dokumen... ${pct}%`);
      });

      const docLabel = detectedType === "npwp" ? "NPWP" : "KTP";
      window.alert(`Dokumen terdeteksi sebagai ${docLabel}.`);

      const paramMap = new Map();
      const targetForms = batchForms.length > 0 ? batchForms : [activeGenerator];
      for (const f of targetForms) {
        for (const p of f?.params || []) {
          if (!paramMap.has(p.id)) paramMap.set(p.id, p.label || p.id);
        }
      }
      const candidateFields = [];

      const pushCandidate = (id, ocrVal) => {
        if (!paramMap.has(id)) return;
        if (candidateFields.some((c) => c.id === id)) return;
        candidateFields.push({
          id,
          label: paramMap.get(id),
          currentVal: formValues[id] || "",
          ocrVal: ocrVal || "",
          apply: Boolean(ocrVal),
        });
      };

      if (detectedType === "npwp") {
        if (targetRole === "stnk") {
          pushCandidate("car_license_name", data.company || data.name);
          pushCandidate("car_license_address", data.address);
          pushCandidate("id_number", data.id_number || data.npwp);
          pushCandidate("company", data.company);
        } else {
          pushCandidate("id_number", data.id_number || data.npwp);
          pushCandidate("name", data.name || data.company);
          pushCandidate("company", data.company);
          pushCandidate("address", data.address);
          if (!formValues.car_license_address) {
            pushCandidate("car_license_address", data.address);
          }
        }
      } else {
        if (targetRole === "stnk") {
          pushCandidate("car_license_name", data.name);
          pushCandidate("car_license_address", data.address);
          pushCandidate("car_license_district", data.car_license_district);
          pushCandidate("kelurahan", data.kelurahan);
          pushCandidate("kecamatan", data.kecamatan);
          pushCandidate("id_number", data.id_number);
        } else {
          pushCandidate("id_number", data.id_number);
          pushCandidate("name", data.name);
          pushCandidate("address", data.address);
          if (!formValues.car_license_name) {
            pushCandidate("car_license_name", data.name);
          }
          if (!formValues.car_license_address) {
            pushCandidate("car_license_address", data.address);
          }
          pushCandidate("birth_place", data.birth_place);
          pushCandidate("birth_date", data.birth_date);
          pushCandidate("occupation", data.occupation);
          pushCandidate("car_license_district", data.car_license_district);
          pushCandidate("kelurahan", data.kelurahan);
          pushCandidate("kecamatan", data.kecamatan);
        }
      }

      setOcrWarnings(warnings);
      setOcrPreview({
        mode: detectedType,
        targetRole,
        imageUrl: previewUrl,
        warnings,
        items: candidateFields,
      });
    } catch (err) {
      setError("Gagal membaca dokumen: " + (err?.message || "OCR error"));
    } finally {
      setOcrBusy("");
    }
  }

  function applyOcrPreviewToForm() {
    if (!ocrPreview) return;
    const updates = {};
    for (const item of ocrPreview.items) {
      if (item.apply && item.ocrVal.trim()) {
        updates[item.id] = item.ocrVal.trim();
      }
    }
    setFormValues((prev) => ({ ...prev, ...updates }));
    if (batchForms.length > 0) {
      setBatchForms((prev) =>
        prev.map((form) => {
          const nextVals = { ...form.values };
          for (const [k, v] of Object.entries(updates)) {
            if (form.params.some((p) => p.id === k)) {
              nextVals[k] = v;
            }
          }
          return { ...form, values: nextVals };
        })
      );
    }
    setNotice("Hasil koreksi OCR diterapkan ke seluruh form terkait. Pastikan semua kolom sudah sesuai sebelum simpan.");
    setOcrPreview(null);
  }

  async function showAndScanMosPhoto(mode, ctg, label) {
    const spkNo = selectedSpkSummary?.spkNo;
    if (!spkNo) {
      localPhotoRef.current?.click();
      return;
    }
    const url = `/mos-proxy/administrator/get-media.php?module=spk&id=${encodeURIComponent(
      spkNo
    )}&ctg=${ctg}`;
    setSidePreviewError(false);
    setSidePreview({ label, url });

    setOcrBusy(`Mengambil foto ${mode.toUpperCase()} dari MOS...`);
    try {
      const res = await fetch(url, { credentials: "include" });
      if (!res.ok) throw new Error(`Foto (${ctg}) belum tersedia di MOS.`);
      const ct = res.headers.get("content-type") || "";
      if (!ct.startsWith("image/")) throw new Error(`Lampiran (${ctg}) bukan gambar di MOS.`);
      const blob = await res.blob();
      if (!blob.size) throw new Error(`File gambar (${ctg}) kosong di MOS.`);
      await runAutoOcr(blob, mode, ctg === "ktp-stnk" ? "stnk" : "so", url);
    } catch (err) {
      setOcrBusy("");
      setError(err?.message || `Gagal mengambil foto ${mode.toUpperCase()} dari MOS.`);
    }
  }

  function handleLocalPhotoPreview(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const url = URL.createObjectURL(file);
    setSidePreviewError(false);
    setSidePreview({ label: file.name, url });
    runAutoOcr(file, "ktp", "so", url);
  }

  const REQUIRED_FIELD_IDS = new Set([
    "name",
    "id_number",
    "address",
    "car_license_name",
    "spk_no",
    "city",
    "today",
  ]);

  function validateFormFor(gen, vals) {
    if (!gen) return [];
    const issues = [];
    const fieldMap = new Map((gen.params || []).map((p) => [p.id, p]));

    for (const reqId of REQUIRED_FIELD_IDS) {
      if (!fieldMap.has(reqId)) continue;
      const fieldMeta = fieldMap.get(reqId);
      const label = fieldMeta?.label || reqId;
      const rawVal = String(vals?.[reqId] ?? "").trim();

      if (reqId === "id_number") {
        const nik = rawVal.replace(/\D/g, "");
        if (!nik) {
          issues.push(`${label} wajib diisi (16 digit angka).`);
        } else if (nik.length !== 16) {
          issues.push(`${label} harus tepat 16 digit angka (saat ini ${nik.length} digit).`);
        }
        continue;
      }

      if (!rawVal) {
        issues.push(`${label} wajib diisi.`);
      }
    }

    return issues;
  }

  async function handleSaveAndPdf(event, outputMode = "pdf") {
    if (event?.preventDefault) event.preventDefault();
    if (!activeGenerator || saveLockRef.current || saving) return;

    setError("");
    setNotice("");

    const formsToProcess = (
      batchForms.length > 0
        ? batchForms.map((item, idx) =>
            idx === activeFormIndex ? { ...item, values: formValues } : item
          )
        : [{ ...activeGenerator, values: formValues }]
    );

    for (let i = 0; i < formsToProcess.length; i += 1) {
      const f = formsToProcess[i];
      const issues = validateFormFor(f, f.values);
      if (issues.length > 0) {
        if (batchForms.length > 1 && i !== activeFormIndex) {
          switchBatchForm(i);
        }
        setError(
          `Validasi "${f.template}" (Form ${i + 1}) gagal:\n• ` +
            issues.join(" • ")
        );
        return;
      }
    }

    const firstValues = formsToProcess[0]?.values || formValues;
    const applicantName =
      firstValues.name ||
      firstValues.car_license_name ||
      selectedSpkSummary?.customerName ||
      "Tanpa Nama";

    const docNames = formsToProcess.map((f, i) => `${i + 1}. ${f.template}`).join("\n");
    const confirmed = window.confirm(
      `Sudah pastikan semua data benar ya?\n\nDokumen (${formsToProcess.length}):\n${docNames}\n\nPemohon: ${applicantName}${
        firstValues.id_number ? `\nNo. KTP: ${firstValues.id_number}` : ""
      }`
    );
    if (!confirmed) return;

    saveLockRef.current = true;
    setSaving(true);

    try {
      const savedDocs = [];
      for (const f of formsToProcess) {
        const vals = f.values || {};
        const docApplicant =
          vals.name ||
          vals.car_license_name ||
          applicantName;
        const vehicleInfo = [
          vals.type || selectedSpkSummary?.vehicleType,
          vals.color || selectedSpkSummary?.color,
          vals.chassis_number || selectedSpkSummary?.vin,
        ]
          .filter(Boolean)
          .join(" · ");

        const docPayload = {
          mos_template_id: f.id || 0,
          local_file_name: f.local_file_name || null,
          template_name: f.template,
          applicant_name: docApplicant,
          spk_no: selectedSpkSummary?.spkNo || null,
          vehicle_info: vehicleInfo || null,
          sales_name: vals.sales_person || profile?.full_name || null,
          form_values: vals,
          form_fields: f.params,
        };

        const saved = await saveGeneratedMosDoc(docPayload, {
          userId: session?.user?.id,
        });

        await logSalesActivity({
          userId: profile?.id || session?.user?.id,
          userName: profile?.full_name || vals.sales_person,
          spvId: profile?.reports_to || null,
          action: "generate_doc",
          templateName: f.template,
          applicantName: docApplicant,
          spkNo: selectedSpkSummary?.spkNo || null,
        });

        savedDocs.push(saved);
      }

      setNotice(
        `${savedDocs.length} dokumen untuk ${applicantName} berhasil disimpan.`
      );
      for (const saved of savedDocs) {
        if (outputMode === "docx") {
          await downloadMosDocxFromOriginalTemplate(saved);
        } else {
          await openMosPdfPrintWindow(saved);
        }
      }
    } catch (err) {
      setError(err?.message || "Gagal menyimpan atau membuat PDF.");
    } finally {
      saveLockRef.current = false;
      setSaving(false);
    }
  }

  const filteredLocalTemplates = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return localTemplates;
    return localTemplates.filter((item) =>
      item.name.toLowerCase().includes(q) || item.fileName.toLowerCase().includes(q)
    );
  }, [localTemplates, search]);

  const activeTotalRecords =
    templateSource === "local" ? filteredLocalTemplates.length : totalRecords;
  const totalPages = Math.max(1, Math.ceil(activeTotalRecords / pageSize));
  const displayedTemplates = useMemo(() => {
    if (templateSource === "op") return templates;
    const safeP = Math.min(page, totalPages - 1);
    return filteredLocalTemplates.slice(safeP * pageSize, safeP * pageSize + pageSize);
  }, [templateSource, templates, filteredLocalTemplates, page, pageSize, totalPages]);

  return (
    <div className="mos-generator">
      <div className="panel">
        <div className="panelhead">
          <div>
            <h3>Data SPK Terpilih</h3>
            <p>Pilih data SPK berawalan <b>AM</b> untuk mengisi data form otomatis dari CRM.</p>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <button
              type="button"
              className="primary"
              disabled={loadingCrm}
              onClick={() => {
                setShowSpkPicker(true);
                if (spkRows.length === 0) loadSpkDirectly();
              }}
            >
              <Search size={15} />
              {loadingCrm
                ? "Mengambil Data CRM..."
                : selectedSpk
                ? "Ganti / Cari SPK"
                : "Cari & Pilih Data SPK"}
            </button>
          </div>
        </div>

        {(selectedSpkSummary || activeCrmRecord || resolvedCustomer) ? (
          <div className="selectedCustomer" style={{ margin: 0 }}>
            <div className="avatar large">
              {(
                resolvedCustomer?.full_name ||
                activeCrmRecord?.mappedFields?.name ||
                selectedSpkSummary?.customerName ||
                "SPK"
              )
                .slice(0, 2)
                .toUpperCase()}
            </div>
            <div style={{ flex: 1, minWidth: 180 }}>
              <b>
                {resolvedCustomer?.full_name ||
                  activeCrmRecord?.mappedFields?.name ||
                  selectedSpkSummary?.customerName ||
                  "Pelanggan SPK"}
              </b>
              <small>
                No. SPK:{" "}
                {activeCrmRecord?.soNumber ||
                  selectedSpkSummary?.spkNo ||
                  resolvedCustomer?.vehicle?.spk_no ||
                  resolvedCustomer?.doc_fields?.spk_no ||
                  "-"}{" "}
                · Tipe:{" "}
                {selectedSpkSummary?.vehicleType ||
                  resolvedCustomer?.vehicle?.variant ||
                  resolvedCustomer?.doc_fields?.type ||
                  "-"}{" "}
                · Warna:{" "}
                {activeCrmRecord?.mappedFields?.color ||
                  selectedSpkSummary?.color ||
                  resolvedCustomer?.vehicle?.color ||
                  resolvedCustomer?.doc_fields?.color ||
                  "-"}
                {activeCrmRecord ? " · Sumber: CRM" : ""}
                {resolvedCustomer ? " · Database Pelanggan" : ""}
              </small>
            </div>
            <button
              type="button"
              className="secondary"
              onClick={() => {
                onSelectSpk(null);
                onSelectCustomer?.(null);
                setActiveCrmRecord(null);
                setSharedEdits({});
              }}
            >
              Lepas Pilihan
            </button>
            {(activeCrmRecord?.soNumber || selectedSpkSummary?.spkNo) && (
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setMediaErrors({});
                  setShowMediaModal(true);
                }}
              >
                <ImageIcon size={15} />
                Lihat KTP SPK
              </button>
            )}
          </div>
        ) : (
          <div className="muted">
            {loadingSpkList
              ? "Sedang memuat daftar SPK..."
              : `Belum ada SPK dipilih (${spkRows.length} data SPK siap dipilih). Klik "Cari & Pilih Data SPK" di atas.`}
          </div>
        )}
      </div>

      {error && (
        <div className="alert-box error">
          <AlertTriangle size={18} style={{ flexShrink: 0 }} />
          <span style={{ flex: 1 }}>{error}</span>
          {onGoToSettings && error.includes("Pengaturan") && (
            <button type="button" className="secondary" onClick={onGoToSettings}>
              Ke Pengaturan
            </button>
          )}
        </div>
      )}

      {notice && (
        <div className="notice" style={{ alignItems: "center" }}>
          <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <CheckCircle2 size={16} />
            {notice}
          </span>
          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <button type="button" onClick={() => setNotice("")}>
              ×
            </button>
          </div>
        </div>
      )}

      <div className="doclayout">
        <div className="panel">
          <div className="panelhead">
            <div>
              <h3>Daftar Template Dokumen</h3>
              <p>Pilih dari Template OP atau upload Template Sendiri (.docx).</p>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <input
                ref={templateUploadRef}
                type="file"
                accept=".docx"
                style={{ display: "none" }}
                onChange={handleUploadCustomTemplate}
              />
              <button
                type="button"
                className="primary"
                disabled={uploadingTemplate}
                onClick={() => templateUploadRef.current?.click()}
              >
                <Upload size={15} />
                {uploadingTemplate ? "Mengunggah..." : "Upload .docx"}
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => loadLocalTemplatesList()}
                disabled={loadingList}
              >
                <RefreshCw size={15} />
                Refresh
              </button>
            </div>
          </div>

          <form
            className="toolbar"
            onSubmit={(e) => {
              e.preventDefault();
              setPage(0);
              if (templateSource === "op") {
                loadTemplates(0, search, pageSize);
              }
            }}
          >
            <div className="search">
              <Search size={16} />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  if (templateSource === "local") setPage(0);
                }}
                placeholder="Cari nama template dokumen..."
              />
            </div>
            <select
              value={pageSize}
              onChange={(e) => {
                const nextSize = Number(e.target.value);
                setPageSize(nextSize);
                setPage(0);
                if (templateSource === "op") {
                  loadTemplates(0, search, nextSize);
                }
              }}
              style={{
                border: "1px solid #e1e6ed",
                borderRadius: 8,
                padding: "8px 10px",
                fontSize: 12,
              }}
            >
              <option value={3}>3 / hal</option>
              <option value={10}>10 / hal</option>
              <option value={25}>25 / hal</option>
              <option value={50}>50 / hal</option>
            </select>
            <button type="submit" className="primary" disabled={loadingList}>
              Cari
            </button>
          </form>

          {selectedTemplateFiles.length > 0 && (
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 10,
                flexWrap: "wrap",
                padding: "10px 12px",
                marginBottom: 12,
                background: "#f8f5ee",
                border: "1px solid #e7dcc4",
                borderRadius: 9,
              }}
            >
              <span style={{ fontSize: 12, fontWeight: 700, color: "#6d5224" }}>
                {selectedTemplateFiles.length} template dipilih untuk dibuat sekaligus
              </span>
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  type="button"
                  className="secondary"
                  style={{ padding: "7px 10px", fontSize: 11 }}
                  onClick={() => setSelectedTemplateFiles([])}
                >
                  Reset Pilihan
                </button>
                <button
                  type="button"
                  className="primary"
                  style={{ padding: "7px 12px", fontSize: 11 }}
                  onClick={handleOpenSelectedBatch}
                >
                  <FileText size={14} />
                  Isi & Buat Terpilih ({selectedTemplateFiles.length})
                </button>
              </div>
            </div>
          )}

          <div className="tablewrap desktop-only">
            <table className="fit-table">
              <thead>
                <tr>
                  <th style={{ width: 36 }}></th>
                  <th style={{ width: 44 }}>No</th>
                  <th>Nama Template</th>
                  <th style={{ width: templateSource === "local" ? 130 : 90 }}>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {displayedTemplates.map((item) => {
                  const checked = selectedTemplateFiles.includes(item.fileName);
                  return (
                  <tr key={item.fileName || `${item.id}-${item.no}`}>
                    <td>
                      {templateSource === "local" && (
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleTemplateSelection(item.fileName)}
                          aria-label={`Pilih ${item.name}`}
                        />
                      )}
                    </td>
                    <td>{item.no}</td>
                    <td className="wrap-cell">
                      <b>{item.name}</b>
                      <small>
                        {templateSource === "local"
                          ? `${item.tags?.length || 0} placeholder · ${item.fileName}`
                          : `ID: ${item.id}`}
                      </small>
                    </td>
                    <td>
                      <div className="actions">
                        <button
                          type="button"
                          className="primary"
                          style={{ padding: "7px 10px", fontSize: 11 }}
                          onClick={() =>
                            templateSource === "local"
                              ? handleSelectLocalTemplate(item)
                              : handleSelectTemplate(item)
                          }
                          disabled={loadingForm}
                        >
                          <FileText size={14} />
                          Pilih
                        </button>
                        {templateSource === "local" && canDeleteTemplate && (
                          <button
                            type="button"
                            title="Hapus template"
                            onClick={() => handleDeleteCustomTemplate(item.fileName)}
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="mobile-only mobile-card-list">
            {displayedTemplates.map((item) => {
              const checked = selectedTemplateFiles.includes(item.fileName);
              return (
              <div className="mobile-card" key={item.fileName || `${item.id}-${item.no}`}>
                <div className="mobile-card-top">
                  <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
                    {templateSource === "local" && (
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleTemplateSelection(item.fileName)}
                        style={{ marginTop: 3 }}
                      />
                    )}
                    <div>
                      <b>{item.name}</b>
                      <small>
                        No. {item.no} ·{" "}
                        {templateSource === "local"
                          ? `${item.tags?.length || 0} placeholder`
                          : `Template ID: ${item.id}`}
                      </small>
                    </div>
                  </div>
                </div>
                <div className="mobile-card-actions">
                  <button
                    type="button"
                    className="primary"
                    onClick={() =>
                      templateSource === "local"
                        ? handleSelectLocalTemplate(item)
                        : handleSelectTemplate(item)
                    }
                    disabled={loadingForm}
                  >
                    <FileText size={14} />
                    Pilih Template
                  </button>
                  {templateSource === "local" && canDeleteTemplate && (
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => handleDeleteCustomTemplate(item.fileName)}
                    >
                      <Trash2 size={14} />
                      Hapus
                    </button>
                  )}
                </div>
              </div>
              );
            })}
          </div>

          {!displayedTemplates.length && (
            <div className="empty">
              {loadingList
                ? "Memuat daftar template..."
                : templateSource === "local"
                ? "Belum ada template di folder templates. Klik Upload .docx untuk menambahkan."
                : "Belum ada template OP yang tampil. Klik Refresh atau cek akun OP di Pengaturan."}
            </div>
          )}

          <div className="pagination-bar">
            <span>
              Halaman {page + 1} dari {totalPages} (Total {activeTotalRecords} template)
            </span>
            <div className="btn-row" style={{ marginTop: 0 }}>
              <button
                type="button"
                className="secondary"
                disabled={page === 0 || loadingList}
                onClick={() => {
                  const prev = Math.max(0, page - 1);
                  setPage(prev);
                  if (templateSource === "op") loadTemplates(prev, search, pageSize);
                }}
              >
                <ChevronLeft size={15} /> Prev
              </button>
              <button
                type="button"
                className="secondary"
                disabled={page + 1 >= totalPages || loadingList}
                onClick={() => {
                  const next = page + 1;
                  setPage(next);
                  if (templateSource === "op") loadTemplates(next, search, pageSize);
                }}
              >
                Next <ChevronRight size={15} />
              </button>
            </div>
          </div>
        </div>

        <div className="panel" ref={formPanelRef}>
          <div className="panelhead">
            <div>
              <h3>{activeGenerator ? activeGenerator.template : "Form Generator Dokumen"}</h3>
              <p>
                {activeGenerator
                  ? `Template ID #${activeGenerator.id} · Lengkapi data lalu simpan & buat PDF.`
                  : "Pilih salah satu template untuk memunculkan form."}
              </p>
            </div>
          </div>

          {loadingForm && <div className="empty">Memuat form template...</div>}

          {!loadingForm && activeGenerator && (
            <form onSubmit={handleSaveAndPdf}>
              {batchForms.length > 1 && (
                <div
                  style={{
                    background: "#f8fafc",
                    border: "1px solid #cbd5e1",
                    borderRadius: 10,
                    padding: 12,
                    marginBottom: 14,
                  }}
                >
                  <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8, color: "#1e293b" }}>
                    Cek Form Dokumen ({activeFormIndex + 1} / {batchForms.length}) — klik tab untuk memeriksa form lain
                  </div>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {batchForms.map((item, idx) => {
                      const vals = idx === activeFormIndex ? formValues : item.values;
                      const issues = validateFormFor(item, vals);
                      const isActive = idx === activeFormIndex;
                      return (
                        <button
                          key={item.local_file_name || idx}
                          type="button"
                          className={isActive ? "primary" : "secondary"}
                          style={{ padding: "7px 11px", fontSize: 11 }}
                          onClick={() => switchBatchForm(idx)}
                        >
                          <span>{idx + 1}. {item.template}</span>
                          <span
                            style={{
                              marginLeft: 6,
                              padding: "1px 6px",
                              borderRadius: 999,
                              fontSize: 10,
                              background: issues.length === 0 ? "#dcfce7" : "#fef3c7",
                              color: issues.length === 0 ? "#166534" : "#92400e",
                            }}
                          >
                            {issues.length === 0 ? "Siap" : `${issues.length} wajib`}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div
                style={{
                  background: "#f8fafc",
                  border: "1px solid #e2e8f0",
                  borderRadius: 10,
                  padding: 12,
                  marginBottom: 14,
                }}
              >
                <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8, color: "#1e293b" }}>
                  Fill Otomatis & Foto KTP / NPWP (Side-by-Side)
                </div>
                <div className="btn-row" style={{ marginTop: 0 }}>
                  <input
                    ref={localPhotoRef}
                    type="file"
                    accept="image/*"
                    style={{ display: "none" }}
                    onChange={handleLocalPhotoPreview}
                  />
                  <button
                    type="button"
                    className="secondary"
                    disabled={Boolean(ocrBusy)}
                    onClick={() => showAndScanMosPhoto("ktp", "ktp-so", "KTP Pemesan (MOS)")}
                  >
                    <ScanLine size={15} />
                    Fill KTP Pemesan
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    disabled={Boolean(ocrBusy)}
                    onClick={() => showAndScanMosPhoto("ktp", "ktp-stnk", "KTP STNK (MOS)")}
                  >
                    <ScanLine size={15} />
                    Fill KTP STNK
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    disabled={Boolean(ocrBusy)}
                    onClick={() => localPhotoRef.current?.click()}
                  >
                    <Upload size={15} />
                    Foto Lokal
                  </button>
                  {sidePreview && (
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => setSidePreview(null)}
                    >
                      <X size={15} />
                      Tutup Foto
                    </button>
                  )}
                  {ocrBusy && <span className="tag">{ocrBusy}</span>}
                </div>
                {ocrWarnings.length > 0 && (
                  <div className="warning" style={{ marginTop: 10, padding: 10 }}>
                    <b>Catatan OCR:</b>
                    <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
                      {ocrWarnings.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {sidePreview && (
                  <div
                    style={{
                      marginTop: 12,
                      padding: 10,
                      background: "#fff",
                      border: "1px solid #cbd5e1",
                      borderRadius: 8,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        marginBottom: 8,
                      }}
                    >
                      <b style={{ fontSize: 12 }}>{sidePreview.label}</b>
                      <a
                        href={sidePreview.url}
                        target="_blank"
                        rel="noreferrer"
                        className="textbtn"
                        style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
                      >
                        Buka Ukuran Penuh <ExternalLink size={12} />
                      </a>
                    </div>
                    {sidePreviewError ? (
                      <div className="empty" style={{ padding: 16 }}>
                        Foto belum tersedia di MOS untuk SPK ini.
                      </div>
                    ) : (
                      <img
                        src={sidePreview.url}
                        alt={sidePreview.label}
                        onError={() => setSidePreviewError(true)}
                        style={{
                          width: "100%",
                          maxHeight: 280,
                          objectFit: "contain",
                          borderRadius: 6,
                        }}
                      />
                    )}
                  </div>
                )}
              </div>

              <div style={{ maxHeight: 520, overflowY: "auto", paddingRight: 4 }}>
                {activeGenerator.params.map((field) => {
                  const isNikField = field.id === "id_number";
                  const isImageField = field.type === "image" || field.id === "ktp_attachment";
                  const isRequired = REQUIRED_FIELD_IDS.has(field.id);
                  const currentValue = String(formValues[field.id] ?? "");

                  if (isImageField) {
                    return (
                      <div className="field" key={field.id}>
                        <label>{field.label || field.id}</label>
                        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (!file) return;
                              const reader = new FileReader();
                              reader.onload = () => {
                                if (typeof reader.result === "string") {
                                  updateFormField(field.id, reader.result);
                                }
                              };
                              reader.readAsDataURL(file);
                            }}
                          />
                          {currentValue && (
                            <button
                              type="button"
                              className="secondary"
                              style={{ padding: "5px 10px", fontSize: 11 }}
                              onClick={() => updateFormField(field.id, "")}
                            >
                              Hapus Foto
                            </button>
                          )}
                        </div>
                        {currentValue && (
                          <img
                            src={currentValue}
                            alt="Lampiran KTP"
                            style={{
                              marginTop: 8,
                              maxWidth: 260,
                              maxHeight: 160,
                              objectFit: "contain",
                              borderRadius: 6,
                              border: "1px solid #cbd5e1",
                            }}
                          />
                        )}
                      </div>
                    );
                  }

                  return (
                    <div className="field" key={field.id}>
                      <label>
                        {field.label || field.id}
                        {isRequired && (
                          <span style={{ color: "#c51f32", marginLeft: 4 }}>*</span>
                        )}
                        {isNikField && (
                          <span
                            style={{
                              marginLeft: 8,
                              fontSize: 11,
                              color:
                                currentValue.replace(/\D/g, "").length === 16
                                  ? "#15803d"
                                  : "#b45309",
                            }}
                          >
                            ({currentValue.replace(/\D/g, "").length}/16 digit)
                          </span>
                        )}
                      </label>
                      <input
                        type={field.type === "date" ? "date" : "text"}
                        inputMode={isNikField ? "numeric" : undefined}
                        maxLength={isNikField ? 16 : undefined}
                        minLength={isNikField ? 16 : undefined}
                        pattern={isNikField ? "\\d{16}" : undefined}
                        required={isRequired}
                        value={currentValue}
                        onChange={(e) => {
                          const nextVal = isNikField
                            ? e.target.value.replace(/\D/g, "").slice(0, 16)
                            : e.target.value;
                          updateFormField(field.id, nextVal);
                        }}
                        placeholder={
                          isNikField
                            ? "Masukkan 16 digit angka NIK KTP"
                            : `Masukkan ${field.label || field.id}`
                        }
                      />
                    </div>
                  );
                })}
              </div>

              <div className="btn-row">
                <button type="submit" className="primary" disabled={saving}>
                  <Printer size={16} />
                  {saving
                    ? "Menyimpan..."
                    : batchForms.length > 1
                    ? `Simpan & Buat Semua PDF (${batchForms.length})`
                    : "Simpan & Buat PDF"}
                </button>
                <button
                  type="button"
                  className="secondary"
                  disabled={saving}
                  onClick={() => handleSaveAndPdf(null, "docx")}
                >
                  <FileText size={16} />
                  {saving
                    ? "Menyimpan..."
                    : batchForms.length > 1
                    ? `Simpan & Download Semua Word (${batchForms.length})`
                    : "Simpan & Download Word (.docx)"}
                </button>
              </div>
            </form>
          )}

          {!loadingForm && !activeGenerator && (
            <div className="empty">
              Klik tombol <b>Pilih</b> pada salah satu template untuk mengisi data dan membuat PDF.
            </div>
          )}
        </div>
      </div>

      {ocrPreview && (
        <div className="modalback">
          <div className="modal" style={{ maxWidth: 760, width: "95%" }}>
            <div className="modalhead">
              <div>
                <h2>Preview & Koreksi Hasil Scan ({ocrPreview.mode.toUpperCase()})</h2>
                <p>Periksa dan koreksi kolom yang terbaca sebelum diterapkan ke form.</p>
              </div>
              <button
                type="button"
                className="iconbtn"
                onClick={() => setOcrPreview(null)}
              >
                <X />
              </button>
            </div>
            <div className="formscroll">
              {ocrPreview.imageUrl && (
                <div style={{ margin: "10px 0 14px", textAlign: "center" }}>
                  <img
                    src={ocrPreview.imageUrl}
                    alt="Preview Dokumen"
                    style={{
                      maxWidth: "100%",
                      maxHeight: 220,
                      objectFit: "contain",
                      borderRadius: 8,
                      border: "1px solid #cbd5e1",
                    }}
                  />
                </div>
              )}

              {ocrPreview.warnings.length > 0 && (
                <div className="warning" style={{ marginTop: 0, marginBottom: 12 }}>
                  <b>Catatan Validasi:</b>
                  <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
                    {ocrPreview.warnings.map((w, idx) => (
                      <li key={idx}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="tablewrap">
                <table className="fit-table">
                  <thead>
                    <tr>
                      <th style={{ width: 42 }}>Pilih</th>
                      <th>Kolom Form</th>
                      <th>Data Saat Ini (SPK)</th>
                      <th>Hasil Scan (Bisa Dikoreksi)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ocrPreview.items.map((item, idx) => (
                      <tr key={item.id}>
                        <td>
                          <input
                            type="checkbox"
                            checked={item.apply}
                            onChange={(e) =>
                              setOcrPreview((prev) => ({
                                ...prev,
                                items: prev.items.map((it, i) =>
                                  i === idx ? { ...it, apply: e.target.checked } : it
                                ),
                              }))
                            }
                          />
                        </td>
                        <td><b>{item.label}</b></td>
                        <td className="wrap-cell">{item.currentVal || "-"}</td>
                        <td>
                          <input
                            type="text"
                            value={item.ocrVal}
                            onChange={(e) =>
                              setOcrPreview((prev) => ({
                                ...prev,
                                items: prev.items.map((it, i) =>
                                  i === idx
                                    ? { ...it, ocrVal: e.target.value, apply: true }
                                    : it
                                ),
                              }))
                            }
                            style={{
                              width: "100%",
                              padding: "7px 9px",
                              borderRadius: 6,
                              border: item.ocrVal ? "1px solid #cbd5e1" : "1px solid #f59e0b",
                              background: item.ocrVal ? "#fff" : "#fffbeb",
                              fontSize: 12,
                            }}
                          />
                        </td>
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
                onClick={() => setOcrPreview(null)}
              >
                Batal
              </button>
              <button
                type="button"
                className="primary"
                onClick={applyOcrPreviewToForm}
              >
                Terapkan ke Form
              </button>
            </div>
          </div>
        </div>
      )}

      {showMediaModal && selectedSpkSummary?.spkNo && (
        <div className="modalback">
          <div className="modal" style={{ maxWidth: 880, width: "95%" }}>
            <div className="modalhead">
              <div>
                <h2>Galeri KTP SPK {selectedSpkSummary.spkNo}</h2>
                <p>Pelanggan: <b>{selectedSpkSummary.customerName || "-"}</b></p>
              </div>
              <button
                type="button"
                className="iconbtn"
                onClick={() => setShowMediaModal(false)}
              >
                <X />
              </button>
            </div>
            <div className="formscroll">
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
                    selectedSpkSummary.spkNo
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
            </div>
            <div className="modalfoot">
              <button
                type="button"
                className="secondary"
                onClick={() => setShowMediaModal(false)}
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {showSpkPicker && (
        <div className="modalback">
          <div className="modal" style={{ maxWidth: 880, width: "95%" }}>
            <div className="modalhead">
              <div>
                <h2>Pilih Data SPK</h2>
                <p>Cari dan pilih baris SPK untuk mengisi otomatis form dokumen.</p>
              </div>
              <button
                type="button"
                className="iconbtn"
                onClick={() => setShowSpkPicker(false)}
              >
                <X />
              </button>
            </div>

            <div className="formscroll">
              <div className="toolbar">
                <div className="search">
                  <Search size={16} />
                  <input
                    type="text"
                    value={spkSearch}
                    onChange={(e) => setSpkSearch(e.target.value)}
                    placeholder="Cari No. SPK, nama pemesan, tipe, warna..."
                  />
                </div>
                <button
                  type="button"
                  className="secondary"
                  onClick={loadSpkDirectly}
                  disabled={loadingSpkList}
                >
                  <RefreshCw size={15} />
                  {loadingSpkList ? "Memuat..." : "Muat Ulang SPK"}
                </button>
              </div>

              {loadingSpkList ? (
                <div className="empty">Sedang mengambil data SPK dari OP...</div>
              ) : spkRows.length === 0 ? (
                <div className="empty">
                  Belum ada data SPK. Klik <b>Muat Ulang SPK</b> di atas (pastikan akun OP sudah diisi di Pengaturan).
                </div>
              ) : (
                <>
                  <div className="tablewrap desktop-only">
                    <table className="fit-table">
                      <thead>
                        <tr>
                          <th>Status</th>
                          <th>No. SPK / SO</th>
                          <th>Nama Pemesan</th>
                          <th>Tipe / Warna</th>
                          <th style={{ width: 100 }}>Aksi</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredSpkRows.slice(0, 50).map((row, idx) => {
                          const s = extractSpkSummary(spkHeaders, row.cells);
                          return (
                            <tr key={idx}>
                              <td>
                                <span className="tag">{row.sources?.join(" + ") || "SPK"}</span>
                              </td>
                              <td>{s.spkNo || "-"}</td>
                              <td className="wrap-cell">
                                <b>{s.customerName || "-"}</b>
                              </td>
                              <td className="wrap-cell">
                                {[s.vehicleType, s.color].filter(Boolean).join(" · ") || "-"}
                              </td>
                              <td>
                                <button
                                  type="button"
                                  className="primary"
                                  onClick={() => {
                                    onSelectSpk(row);
                                    applySpkToCurrentForm(row);
                                    setShowSpkPicker(false);
                                    if (s.spkNo) {
                                      loadCrmAndApply(s.spkNo, row);
                                    }
                                  }}
                                >
                                  Pilih SPK
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  <div className="mobile-only mobile-card-list">
                    {filteredSpkRows.slice(0, 50).map((row, idx) => {
                      const s = extractSpkSummary(spkHeaders, row.cells);
                      return (
                        <div className="mobile-card" key={idx}>
                          <div className="mobile-card-top">
                            <div>
                              <b>{s.customerName || "-"}</b>
                              <small>No. SPK: {s.spkNo || "-"}</small>
                            </div>
                            <span className="tag">{row.sources?.join(" + ") || "SPK"}</span>
                          </div>
                          <div className="mobile-card-meta">
                            <span>{[s.vehicleType, s.color].filter(Boolean).join(" · ") || "-"}</span>
                          </div>
                          <div className="mobile-card-actions">
                            <button
                              type="button"
                              className="primary"
                              onClick={() => {
                                onSelectSpk(row);
                                applySpkToCurrentForm(row);
                                setShowSpkPicker(false);
                                if (s.spkNo) {
                                  loadCrmAndApply(s.spkNo, row);
                                }
                              }}
                            >
                              Pilih SPK
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
