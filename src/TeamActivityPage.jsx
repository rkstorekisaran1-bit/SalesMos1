import React, { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertCircle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  RefreshCw,
  Search,
  Target,
  Truck,
  Users,
} from "lucide-react";
import { getSalesActivityLogs } from "./lib/activityLog.js";
import { getGeneratedMosDocs, extractSpkSummary } from "./lib/mosDocuments.js";
import { apiRequest, isApiCloudConfigured } from "./lib/apiClient.js";
import { fetchLeadsWithAutoLogin, fetchLeadDetailWithAutoLogin } from "./lib/leadsApi.js";
import { fetchSpkWithAutoLogin } from "./lib/spkApi.js";
import { fetchDoWithAutoLogin } from "./lib/doApi.js";
import { checkNeoCrmLeads, getSavedNeoCrmConfig } from "./lib/neoCrmApi.js";
import { getSavedOpCredentials } from "./lib/opAuth.js";

const PAGE_SIZE = 10;

const actionLabels = {
  generate_doc: "Generate Dokumen",
  edit_doc: "Edit Dokumen",
  delete_doc: "Hapus Dokumen",
};

function normText(v) {
  return String(v || "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function parseOpDdMmYyyy(str) {
  const m = String(str || "").match(/(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (!m) return null;
  const d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  return Number.isNaN(d.getTime()) ? null : d;
}

function toMonthKey(dateObj) {
  if (!dateObj || Number.isNaN(dateObj.getTime())) return "";
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

function getMonthRangeIso(startMonthStr, endMonthStr) {
  const [y1, m1] = String(startMonthStr || "").split("-").map(Number);
  const [y2, m2] = String(endMonthStr || startMonthStr || "").split("-").map(Number);
  const now = new Date();
  const sYear = y1 || now.getFullYear();
  const sMon = m1 || now.getMonth() + 1;
  const eYear = y2 || sYear;
  const eMon = m2 || sMon;
  const start = new Date(sYear, sMon - 1, 1);
  const end = new Date(eYear, eMon, 0);
  const fmt = (d) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
      d.getDate()
    ).padStart(2, "0")}`;
  return { startDate: fmt(start), endDate: fmt(end) };
}

function isMonthInRange(mk, startM, endM) {
  if (!mk) return false;
  const minM = startM <= endM ? startM : endM;
  const maxM = startM <= endM ? endM : startM;
  return mk >= minM && mk <= maxM;
}

const LEAD_SOURCE_LABELS = {
  "4088257307400666": "Dealer Walk-in",
  "4088257307400679": "Dealer Line",
  "4088260031027735": "Dealer Facebook",
  "4175078388387776": "Dealer Tiktok Livestream",
  "4088260504721938": "Dealer Tiktok Short Video",
  "4088260504721940": "Dealer Instagram",
  "4088260851128849": "Dealer Call in",
  "4175077266935776": "Dealer canvasing",
  "4179699020468188": "Dealer Reference",
  "4088260851128850": "Dealer Other",
  "4088260031027732": "Dealer Event",
};

const PURCHASE_TIME_LABELS = {
  "1": "Dalam 1 bulan",
  "2": "Dalam 3 bulan",
  "3": "Lebih dari 3 bulan",
  "4": "Tidak Ada Rencana",
  "6": "Segera",
};

function formatLeadSource(v) {
  const s = String(v || "").trim();
  return LEAD_SOURCE_LABELS[s] || s || "-";
}

function formatPurchaseTime(v) {
  const s = String(v || "").trim();
  return PURCHASE_TIME_LABELS[s] || s || "-";
}

export default function TeamActivityPage({
  profile,
  userId = "default",
  spkData = { headers: [], rows: [] },
  onSpkLoaded,
}) {
  const [startMonth, setStartMonth] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  });
  const [endMonth, setEndMonth] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  });
  const rangeLabel = startMonth === endMonth ? startMonth : `${startMonth} s/d ${endMonth}`;
  const [activeTab, setActiveTab] = useState("scorecard"); // scorecard | crosscheck | do | neocrm | logs
  const [selectedSpv, setSelectedSpv] = useState("all");
  const [selectedSales, setSelectedSales] = useState("all");
  const [paymentFilter, setPaymentFilter] = useState("ALL"); // ALL | C | K
  const [chartMode, setChartMode] = useState("both"); // both | spk | do
  const [search, setSearch] = useState("");
  const [tablePage, setTablePage] = useState(0);

  // Supabase data
  const [monitoringEntries, setMonitoringEntries] = useState([]);
  const [logs, setLogs] = useState([]);
  const [docs, setDocs] = useState([]);
  const [teamUsers, setTeamUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // OP & Neo CRM data
  const [opLeads, setOpLeads] = useState([]);
  const [leadSalesMap, setLeadSalesMap] = useState({});
  const [neoLeads, setNeoLeads] = useState([]);
  const [opDoRows, setOpDoRows] = useState([]);
  const [localSpkData, setLocalSpkData] = useState(spkData);
  const [syncingOp, setSyncingOp] = useState(false);
  const [syncingOwners, setSyncingOwners] = useState(false);
  const [opSyncNote, setOpSyncNote] = useState("");

  const role = profile?.role || "sales";
  const isManagerOrAdmin = role === "admin" || role === "manager";
  const isSpv = role === "sales_manager";

  useEffect(() => {
    if (Array.isArray(spkData?.rows) && spkData.rows.length > 0) {
      setLocalSpkData(spkData);
    }
  }, [spkData]);

  async function loadBaseData() {
    setLoading(true);
    setError("");
    try {
      const [activityData, docsData, entRes, teamRes] = await Promise.all([
        getSalesActivityLogs().catch(() => []),
        getGeneratedMosDocs().catch(() => []),
        apiRequest("/api/monitoring/entries").catch(() => null),
        isApiCloudConfigured() ? apiRequest("/api/team-members").catch(() => null) : null,
      ]);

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
      setMonitoringEntries(Array.isArray(entRes?.items) ? entRes.items : []);
      setTeamUsers(Array.isArray(teamRes?.items) ? teamRes.items : []);
    } catch (err) {
      setError(err?.message || "Gagal memuat data monitoring tim.");
    } finally {
      setLoading(false);
    }
  }

  async function fetchMultiPageOpLeads() {
    const collected = [];
    for (let p = 1; p <= 3; p += 1) {
      const res = await fetchLeadsWithAutoLogin({ userId, page: p, pageSize: 100 });
      const items = Array.isArray(res?.items) ? res.items : [];
      collected.push(...items);
      if (items.length < 100) break;
    }
    return collected;
  }

  async function syncOpAndNeo(targetStart = startMonth, targetEnd = endMonth) {
    const creds = getSavedOpCredentials(userId);
    const neoCfg = getSavedNeoCrmConfig(userId);
    if (!creds.username || !creds.password) {
      setOpSyncNote("Akun OP Manager belum diatur di menu Pengaturan.");
      return;
    }

    setSyncingOp(true);
    setError("");
    setOpSyncNote("");
    try {
      const { startDate, endDate } = getMonthRangeIso(targetStart, targetEnd);
      const [leadsItems, spkRes, doRes, neoRes] = await Promise.all([
        fetchMultiPageOpLeads().catch((e) => ({ error: e })),
        fetchSpkWithAutoLogin({
          userId,
          presetChoice: "all",
          useDateRange: true,
          startDate,
          endDate,
        }).catch((e) => ({ error: e })),
        fetchDoWithAutoLogin({ userId, length: 500 }).catch((e) => ({ error: e })),
        neoCfg?.cookie || neoCfg?.email
          ? checkNeoCrmLeads(neoCfg, "", userId, { viewAll: true, pageSize: 100 }).catch(() => null)
          : Promise.resolve(null),
      ]);

      const notes = [];
      if (Array.isArray(leadsItems)) {
        setOpLeads(leadsItems);
        notes.push(`${leadsItems.length} prospek OP`);
      } else if (leadsItems?.error) {
        notes.push(`Prospek OP: ${leadsItems.error.message}`);
      }

      if (Array.isArray(spkRes?.rows)) {
        setLocalSpkData(spkRes);
        if (typeof onSpkLoaded === "function") onSpkLoaded(spkRes);
        notes.push(`${spkRes.rows.length} SPK OP`);
      } else if (spkRes?.error) {
        notes.push(`SPK OP: ${spkRes.error.message}`);
      }

      if (Array.isArray(doRes?.items)) {
        setOpDoRows(doRes.items);
        notes.push(`${doRes.items.length} DO OP`);
      } else if (doRes?.error) {
        notes.push(`DO OP: ${doRes.error.message}`);
      }

      if (Array.isArray(neoRes?.items)) {
        setNeoLeads(neoRes.items);
        notes.push(`${neoRes.items.length} lead Neo CRM`);
      }

      setOpSyncNote(
        notes.length > 0 ? `Sinkronisasi selesai: ${notes.join(" · ")}` : "Tidak ada data baru."
      );
    } catch (err) {
      setError(err?.message || "Gagal sinkronisasi OP & Neo CRM.");
    } finally {
      setSyncingOp(false);
    }
  }

  async function resolveLeadOwnersFromOp() {
    const targetLeads = monthlyOpLeads.filter((l) => l.id && !leadSalesMap[l.id]).slice(0, 40);
    if (targetLeads.length === 0) return;
    setSyncingOwners(true);
    try {
      const updates = {};
      for (const lead of targetLeads) {
        try {
          const detail = await fetchLeadDetailWithAutoLogin({ leadId: lead.id, userId });
          if (detail?.sales) updates[lead.id] = detail.sales;
        } catch {}
      }
      if (Object.keys(updates).length > 0) {
        setLeadSalesMap((prev) => ({ ...prev, ...updates }));
      }
    } finally {
      setSyncingOwners(false);
    }
  }

  useEffect(() => {
    loadBaseData();
    const creds = getSavedOpCredentials(userId);
    if (creds.username && creds.password) {
      syncOpAndNeo(startMonth, endMonth);
    }
  }, []);

  const spvList = useMemo(
    () => teamUsers.filter((u) => u.role === "sales_manager"),
    [teamUsers]
  );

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

  // Filter data by selected month range
  const monthlyEntries = useMemo(
    () =>
      monitoringEntries.filter((e) => {
        const d = new Date(e.activity_date || e.created_at);
        return isMonthInRange(toMonthKey(d), startMonth, endMonth);
      }),
    [monitoringEntries, startMonth, endMonth]
  );

  const monthlyOpLeads = useMemo(
    () =>
      opLeads.filter((l) => {
        const d = parseOpDdMmYyyy(l.tglProspek);
        return d ? isMonthInRange(toMonthKey(d), startMonth, endMonth) : false;
      }),
    [opLeads, startMonth, endMonth]
  );

  const monthlySpks = useMemo(() => {
    const headers = localSpkData?.headers || [];
    const rows = localSpkData?.rows || [];
    return rows
      .map((r, idx) => ({
        id: r.id || idx,
        summary: extractSpkSummary(headers, r.cells || []),
      }))
      .filter(({ summary }) => {
        if (paymentFilter !== "ALL") {
          const pm = normText(summary?.paymentMethod || "");
          if (paymentFilter === "C" && pm.includes("kredit")) return false;
          if (paymentFilter === "K" && pm.includes("cash")) return false;
        }
        if (!summary?.spkDate) return true;
        const d = parseOpDdMmYyyy(summary.spkDate) || new Date(summary.spkDate);
        const mk = toMonthKey(d);
        return !mk || isMonthInRange(mk, startMonth, endMonth);
      });
  }, [localSpkData, startMonth, endMonth, paymentFilter]);

  const monthlyDos = useMemo(
    () =>
      opDoRows.filter((item) => {
        if (paymentFilter !== "ALL" && item.ck !== paymentFilter) return false;
        const d = parseOpDdMmYyyy(item.tglDo);
        return d ? isMonthInRange(toMonthKey(d), startMonth, endMonth) : false;
      }),
    [opDoRows, startMonth, endMonth, paymentFilter]
  );

  const monthlyDocs = useMemo(
    () =>
      docs.filter((d) => {
        const dt = new Date(d.created_at || d.updated_at);
        return isMonthInRange(toMonthKey(dt), startMonth, endMonth);
      }),
    [docs, startMonth, endMonth]
  );

  const monthlyNeoLeads = useMemo(
    () =>
      neoLeads.filter((n) => {
        if (!n?.createdAt) return true;
        const d = new Date(n.createdAt);
        const mk = toMonthKey(d);
        return !mk || isMonthInRange(mk, startMonth, endMonth);
      }),
    [neoLeads, startMonth, endMonth]
  );

  const neoLeadsByName = useMemo(() => {
    const map = new Map();
    for (const n of neoLeads) {
      if (n?.name) {
        const k = normText(n.name);
        if (!map.has(k)) map.set(k, []);
        map.get(k).push(n);
      }
    }
    return map;
  }, [neoLeads]);

  // Cross-check each OP Lead against Neo CRM, Monitoring Entries, SPK, and DO
  const crossCheckedLeads = useMemo(() => {
    const entryByConsumer = new Map();
    for (const e of monthlyEntries) {
      const cname = normText(e.data?.nama_konsumen || "");
      if (cname && !entryByConsumer.has(cname)) {
        entryByConsumer.set(cname, e);
      }
    }
    const spkByConsumer = new Map();
    for (const s of monthlySpks) {
      const cname = normText(s.summary?.customerName || "");
      if (cname && !spkByConsumer.has(cname)) spkByConsumer.set(cname, s.summary);
    }
    const doByConsumer = new Map();
    for (const d of monthlyDos) {
      const cname = normText(d.namaCustomer || "");
      if (cname && !doByConsumer.has(cname)) doByConsumer.set(cname, d);
    }

    return monthlyOpLeads.map((lead) => {
      const key = normText(lead.nama);
      const matchedEntry = entryByConsumer.get(key) || null;
      const neoMatches = neoLeadsByName.get(key) || [];
      const neoLead = neoMatches[0] || null;
      const neoOwners = Array.from(
        new Set(neoMatches.map((m) => m.ownerName || m.createdByName).filter(Boolean))
      );
      const inNeoCrm = neoMatches.length > 0;
      const spkMatch = spkByConsumer.get(key) || null;
      const doMatch = doByConsumer.get(key) || null;
      const salesOwner =
        leadSalesMap[lead.id] ||
        neoOwners.join(", ") ||
        matchedEntry?.sales_name ||
        matchedEntry?.sales_code ||
        "Belum terdeteksi";
      const hasPhoto = Boolean(
        matchedEntry?.data?.foto_konsumen ||
          matchedEntry?.data?.foto_test_drive ||
          matchedEntry?.data?.dokumentasi
      );
      const hasGps = Boolean(matchedEntry?.data?.tagging_location);

      return {
        ...lead,
        salesOwner,
        inNeoCrm,
        neoLead,
        neoMatches,
        neoOwners,
        matchedEntry,
        hasPhoto,
        hasGps,
        hasSpk: Boolean(spkMatch),
        spkNo: spkMatch?.spkNo || doMatch?.noSo || "",
        hasDo: Boolean(doMatch),
        noDo: doMatch?.noDo || "",
        tglDo: doMatch?.tglDo || "",
      };
    });
  }, [monthlyOpLeads, monthlyEntries, monthlySpks, monthlyDos, neoLeadsByName, leadSalesMap]);

  // Build per-sales productivity scorecard
  const salesScorecard = useMemo(() => {
    const map = new Map();
    const ensure = (nameKey, labelName, code = "") => {
      const k = normText(nameKey || labelName || "lainnya");
      if (!map.has(k)) {
        map.set(k, {
          key: k,
          name: labelName || nameKey || "Lainnya",
          code: code || "",
          activities: 0,
          withPhotoGps: 0,
          prospects: 0,
          neoCrm: 0,
          spks: 0,
          dos: 0,
          docs: 0,
        });
      }
      const row = map.get(k);
      if (!row.code && code) row.code = code;
      return row;
    };

    const findSalesRow = (nameOrCode) => {
      const q = normText(nameOrCode);
      if (!q) return null;
      return Array.from(map.values()).find(
        (r) =>
          normText(r.name) === q ||
          (r.code && normText(r.code) === q)
      );
    };

    for (const u of visibleSalesUsers) {
      ensure(u.full_name, u.full_name, u.dms_sales_code || u.initials || "");
    }

    for (const e of monthlyEntries) {
      const code = String(e.sales_code || "").toUpperCase();
      const sName = e.sales_name || code || "Sales";
      const target =
        (code ? findSalesRow(code) : null) ||
        findSalesRow(sName) ||
        ensure(sName, sName, code);
      target.activities += 1;
      const d = e.data || {};
      if (d.foto_konsumen || d.foto_test_drive || d.dokumentasi || d.tagging_location) {
        target.withPhotoGps += 1;
      }
    }

    const countedNeoKeys = new Set();
    for (const l of crossCheckedLeads) {
      if (l.inNeoCrm && Array.isArray(l.neoMatches)) {
        for (const m of l.neoMatches) {
          if (m?.id) countedNeoKeys.add(m.id);
          const owner = m?.ownerName || m?.createdByName || "";
          if (owner) {
            const target = findSalesRow(owner) || ensure(owner, owner);
            target.prospects += 1;
            target.neoCrm += 1;
          }
        }
        continue;
      }
      if (l.salesOwner === "Belum terdeteksi") continue;
      const target = findSalesRow(l.salesOwner) || ensure(l.salesOwner, l.salesOwner);
      target.prospects += 1;
    }

    for (const n of monthlyNeoLeads) {
      if (n.id && countedNeoKeys.has(n.id)) continue;
      const owner = n.ownerName || n.createdByName || "";
      if (!owner) continue;
      const target = findSalesRow(owner) || ensure(owner, owner);
      target.neoCrm += 1;
      target.prospects += 1;
    }

    for (const s of monthlySpks) {
      const sName = s.summary?.salesName || "";
      if (!sName) continue;
      const isCode = /^[A-Z0-9]{2,6}$/i.test(sName.trim());
      const target =
        findSalesRow(sName) || ensure(sName, sName, isCode ? sName.trim().toUpperCase() : "");
      target.spks += 1;
    }

    for (const d of monthlyDos) {
      const sCode = d.tenagaPenjual || "";
      if (!sCode) continue;
      const target = findSalesRow(sCode) || ensure(sCode, sCode, sCode);
      target.dos += 1;
    }

    for (const d of monthlyDocs) {
      const sName = d.sales_name || "";
      if (!sName) continue;
      const target = findSalesRow(sName) || ensure(sName, sName);
      target.docs += 1;
    }

    let list = Array.from(map.values());
    if (selectedSales !== "all") {
      const u = visibleSalesUsers.find((x) => x.id === selectedSales);
      if (u) {
        list = list.filter(
          (r) =>
            normText(r.name) === normText(u.full_name) ||
            (u.dms_sales_code && r.code.toUpperCase() === u.dms_sales_code.toUpperCase())
        );
      }
    }
    if (search.trim()) {
      const q = normText(search);
      list = list.filter(
        (r) => normText(r.name).includes(q) || normText(r.code).includes(q)
      );
    }

    return list.sort(
      (a, b) =>
        b.dos - a.dos ||
        b.spks - a.spks ||
        b.prospects - a.prospects ||
        b.activities - a.activities
    );
  }, [
    visibleSalesUsers,
    monthlyEntries,
    crossCheckedLeads,
    monthlyNeoLeads,
    monthlySpks,
    monthlyDos,
    monthlyDocs,
    selectedSales,
    search,
  ]);

  // Top Prospect Leaderboard (Chart 1)
  const topProspectSales = useMemo(() => {
    const arr = [...salesScorecard]
      .filter((s) => s.prospects > 0 || s.activities > 0)
      .sort((a, b) => b.prospects - a.prospects || b.neoCrm - a.neoCrm || b.activities - a.activities)
      .slice(0, 7);
    const maxVal = Math.max(1, ...arr.map((a) => a.prospects));
    return { arr, maxVal };
  }, [salesScorecard]);

  // Top SPK & DO Leaderboard (Chart 2)
  const topSpkDoSales = useMemo(() => {
    const arr = [...salesScorecard]
      .filter((s) => (chartMode === "do" ? s.dos > 0 : chartMode === "spk" ? s.spks > 0 : s.spks > 0 || s.dos > 0))
      .sort((a, b) =>
        chartMode === "do"
          ? b.dos - a.dos || b.spks - a.spks
          : b.spks - a.spks || b.dos - a.dos
      )
      .slice(0, 7);
    const maxVal = Math.max(
      1,
      ...arr.map((a) => (chartMode === "do" ? a.dos : chartMode === "spk" ? a.spks : Math.max(a.spks, a.dos)))
    );
    return { arr, maxVal };
  }, [salesScorecard, chartMode]);

  const filteredDos = useMemo(() => {
    let list = monthlyDos;
    if (selectedSales !== "all") {
      const u = visibleSalesUsers.find((x) => x.id === selectedSales);
      if (u) {
        const code = normText(u.dms_sales_code || u.initials || "");
        const fname = normText(u.full_name || "");
        list = list.filter(
          (d) =>
            (code && normText(d.tenagaPenjual) === code) ||
            (fname && normText(d.tenagaPenjual) === fname)
        );
      }
    }
    if (search.trim()) {
      const q = normText(search);
      list = list.filter(
        (d) =>
          normText(d.namaCustomer).includes(q) ||
          normText(d.noDo).includes(q) ||
          normText(d.noSo).includes(q) ||
          normText(d.tenagaPenjual).includes(q) ||
          normText(d.tipe).includes(q)
      );
    }
    return list;
  }, [monthlyDos, selectedSales, visibleSalesUsers, search]);

  const filteredCrossCheck = useMemo(() => {
    let list = crossCheckedLeads;
    if (selectedSales !== "all") {
      const u = visibleSalesUsers.find((x) => x.id === selectedSales);
      if (u) {
        list = list.filter(
          (l) =>
            normText(l.salesOwner) === normText(u.full_name) ||
            (u.dms_sales_code && normText(l.salesOwner) === normText(u.dms_sales_code))
        );
      }
    }
    if (search.trim()) {
      const q = normText(search);
      list = list.filter(
        (l) =>
          normText(l.nama).includes(q) ||
          normText(l.salesOwner).includes(q) ||
          normText(l.keterangan).includes(q)
      );
    }
    return list;
  }, [crossCheckedLeads, selectedSales, visibleSalesUsers, search]);

  const filteredLogs = useMemo(() => {
    const allowedIds = new Set(visibleSalesUsers.map((u) => u.id));
    const q = search.trim().toLowerCase();
    return logs.filter((item) => {
      if (selectedSales !== "all" && item.user_id !== selectedSales) return false;
      if (selectedSales === "all" && !isManagerOrAdmin && item.user_id && !allowedIds.has(item.user_id)) {
        return false;
      }
      if (!q) return true;
      return [item.user_name, item.template_name, item.applicant_name, item.spk_no]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [logs, visibleSalesUsers, selectedSales, isManagerOrAdmin, search]);

  const filteredNeoLeads = useMemo(() => {
    let list = monthlyNeoLeads;
    if (selectedSales !== "all") {
      const u = visibleSalesUsers.find((x) => x.id === selectedSales);
      if (u) {
        const fname = normText(u.full_name);
        list = list.filter(
          (n) => normText(n.ownerName) === fname || normText(n.createdByName) === fname
        );
      }
    }
    if (search.trim()) {
      const q = normText(search);
      list = list.filter(
        (n) =>
          normText(n.name).includes(q) ||
          normText(n.ownerName).includes(q) ||
          normText(n.createdByName).includes(q) ||
          normText(n.vehicleSeries).includes(q) ||
          normText(n.phone).includes(q)
      );
    }
    return list;
  }, [monthlyNeoLeads, selectedSales, visibleSalesUsers, search]);

  useEffect(() => {
    setTablePage(0);
  }, [activeTab, search, selectedSpv, selectedSales, startMonth, endMonth]);

  const activeListLength =
    activeTab === "scorecard"
      ? salesScorecard.length
      : activeTab === "do"
      ? filteredDos.length
      : activeTab === "crosscheck"
      ? filteredCrossCheck.length
      : activeTab === "neocrm"
      ? filteredNeoLeads.length
      : filteredLogs.length;

  const totalTablePages = Math.max(1, Math.ceil(activeListLength / PAGE_SIZE));
  const safeTablePage = Math.min(tablePage, totalTablePages - 1);
  const pageStart = safeTablePage * PAGE_SIZE;
  const pageEnd = pageStart + PAGE_SIZE;

  const pagedScorecard = useMemo(
    () => salesScorecard.slice(pageStart, pageEnd),
    [salesScorecard, pageStart, pageEnd]
  );
  const pagedDos = useMemo(
    () => filteredDos.slice(pageStart, pageEnd),
    [filteredDos, pageStart, pageEnd]
  );
  const pagedCrossCheck = useMemo(
    () => filteredCrossCheck.slice(pageStart, pageEnd),
    [filteredCrossCheck, pageStart, pageEnd]
  );
  const pagedNeoLeads = useMemo(
    () => filteredNeoLeads.slice(pageStart, pageEnd),
    [filteredNeoLeads, pageStart, pageEnd]
  );
  const pagedLogs = useMemo(
    () => filteredLogs.slice(pageStart, pageEnd),
    [filteredLogs, pageStart, pageEnd]
  );

  const totalNeoMatched = useMemo(
    () => crossCheckedLeads.filter((l) => l.inNeoCrm).length,
    [crossCheckedLeads]
  );
  const totalWithPhotoGps = useMemo(
    () =>
      monthlyEntries.filter((e) => {
        const d = e.data || {};
        return Boolean(d.foto_konsumen || d.foto_test_drive || d.dokumentasi || d.tagging_location);
      }).length,
    [monthlyEntries]
  );

  // Funnel Journey Counts
  const funnelMax = Math.max(
    1,
    monthlyEntries.length,
    Math.max(monthlyOpLeads.length, monthlyNeoLeads.length),
    monthlySpks.length,
    monthlyDos.length
  );

  return (
    <div className="panel">
      <div className="mon-header">
        <div>
          <div className="mon-title-row">
            <h3>Dashboard Manager — Monitoring Tim, SPK &amp; DO</h3>
            <span className="mon-code-pill">PERIODE: {rangeLabel}</span>
          </div>
          <p className="mon-subtitle">
            Tracking perjalanan sales dari Aktivitas Lapangan → Prospek OP &amp; Neo CRM → SPK → DO (Delivery Order).
          </p>
        </div>

        <div className="mon-actions">
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <input
              type="month"
              value={startMonth}
              onChange={(e) => {
                const nextS = e.target.value;
                setStartMonth(nextS);
                if (nextS > endMonth) setEndMonth(nextS);
              }}
              title="Dari Bulan"
              style={{
                padding: "7px 9px",
                borderRadius: 8,
                border: "1px solid #cbd5e1",
                font: "600 12px 'DM Sans',sans-serif",
                background: "#fff",
              }}
            />
            <span style={{ fontSize: 12, color: "#64748b", fontWeight: 600 }}>s/d</span>
            <input
              type="month"
              value={endMonth}
              onChange={(e) => {
                const nextE = e.target.value;
                setEndMonth(nextE);
                if (nextE < startMonth) setStartMonth(nextE);
              }}
              title="Sampai Bulan"
              style={{
                padding: "7px 9px",
                borderRadius: 8,
                border: "1px solid #cbd5e1",
                font: "600 12px 'DM Sans',sans-serif",
                background: "#fff",
              }}
            />
            <button
              type="button"
              className="secondary"
              style={{ padding: "7px 10px", fontSize: 11 }}
              onClick={() => {
                const yr = startMonth.slice(0, 4) || String(new Date().getFullYear());
                const s = `${yr}-01`;
                const e = `${yr}-12`;
                setStartMonth(s);
                setEndMonth(e);
                syncOpAndNeo(s, e);
              }}
            >
              Jan – Des
            </button>
            <button
              type="button"
              className="secondary"
              style={{ padding: "7px 10px", fontSize: 11 }}
              onClick={() => {
                const now = new Date();
                const cur = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
                setStartMonth(cur);
                setEndMonth(cur);
                syncOpAndNeo(cur, cur);
              }}
            >
              Bulan Ini
            </button>
          </div>
          <button
            type="button"
            className="secondary"
            disabled={syncingOp || loading}
            onClick={() => {
              loadBaseData();
              syncOpAndNeo(startMonth, endMonth);
            }}
          >
            <RefreshCw size={15} /> {syncingOp ? "Menyinkronkan OP..." : "Refresh OP & Tim"}
          </button>
          {monthlyOpLeads.length > 0 && (
            <button
              type="button"
              className="primary"
              disabled={syncingOwners}
              onClick={resolveLeadOwnersFromOp}
            >
              <Users size={15} />
              {syncingOwners ? "Mengambil Nama Sales..." : "Deteksi Sales Prospek OP"}
            </button>
          )}
        </div>
      </div>

      {opSyncNote && (
        <div className="notice" style={{ marginBottom: 14 }}>
          <span>{opSyncNote}</span>
          <button type="button" onClick={() => setOpSyncNote("")}>×</button>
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

      {/* 4 KPI Summary */}
      <div className="sales-kpi-grid" style={{ marginBottom: 18 }}>
        <div className="sales-kpi-card">
          <div className="sales-kpi-top">
            <span className="sales-kpi-label">Aktivitas Sales</span>
            <div className="sales-kpi-icon">
              <Activity size={17} />
            </div>
          </div>
          <div className="sales-kpi-value">{monthlyEntries.length}</div>
          <div className="sales-kpi-sub">{totalWithPhotoGps} dilengkapi foto / GPS</div>
        </div>

        <div className="sales-kpi-card">
          <div className="sales-kpi-top">
            <span className="sales-kpi-label">Prospek (OP &amp; Neo CRM)</span>
            <div className="sales-kpi-icon">
              <Target size={17} />
            </div>
          </div>
          <div className="sales-kpi-value">
            {monthlyOpLeads.length} <span style={{ fontSize: 14, color: "#2563eb" }}>/ {monthlyNeoLeads.length} CRM</span>
          </div>
          <div className="sales-kpi-sub">{totalNeoMatched} OP cocok di Neo CRM</div>
        </div>

        <div className="sales-kpi-card">
          <div className="sales-kpi-top">
            <span className="sales-kpi-label">SPK OP ({rangeLabel})</span>
            <div className="sales-kpi-icon">
              <ClipboardList size={17} />
            </div>
          </div>
          <div className="sales-kpi-value">{monthlySpks.length}</div>
          <div className="sales-kpi-sub">Filter: {paymentFilter === "ALL" ? "Cash & Kredit" : paymentFilter === "C" ? "Cash" : "Kredit"}</div>
        </div>

        <div className="sales-kpi-card">
          <div className="sales-kpi-top">
            <span className="sales-kpi-label">DO (Delivery Order)</span>
            <div className="sales-kpi-icon">
              <Truck size={17} />
            </div>
          </div>
          <div className="sales-kpi-value">{monthlyDos.length}</div>
          <div className="sales-kpi-sub">
            SPK → DO:{" "}
            {monthlySpks.length > 0
              ? `${Math.round((monthlyDos.length / monthlySpks.length) * 100)}%`
              : "0%"}
          </div>
        </div>
      </div>

      {/* Funnel Perjalanan Tim */}
      <div className="mgr-funnel-card" style={{ marginBottom: 18 }}>
        <div className="mgr-chart-head" style={{ marginBottom: 12 }}>
          <div>
            <h4>Perjalanan Penjualan Tim ({rangeLabel})</h4>
            <p>Alur dari Aktivitas Lapangan → Prospek → SPK OP → DO OP</p>
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <select
              className="shortinput"
              value={paymentFilter}
              onChange={(e) => setPaymentFilter(e.target.value)}
            >
              <option value="ALL">Semua Bayar (C/K)</option>
              <option value="C">Cash (C)</option>
              <option value="K">Kredit (K)</option>
            </select>
          </div>
        </div>

        <div className="mgr-funnel-steps">
          {[
            { label: "1. Aktivitas Lapangan", val: monthlyEntries.length, color: "#0ea5e9" },
            { label: "2. Prospek Neo CRM", val: monthlyNeoLeads.length, color: "#3b82f6" },
            { label: "3. SPK OP", val: monthlySpks.length, color: "#2563eb" },
            { label: "4. DO (Delivery Order)", val: monthlyDos.length, color: "#1d4ed8" },
          ].map((step, i, arr) => {
            const pct = Math.round((step.val / funnelMax) * 100);
            return (
              <React.Fragment key={step.label}>
                <div className="mgr-funnel-step">
                  <div className="mgr-funnel-num" style={{ color: step.color }}>
                    {step.val}
                  </div>
                  <div className="mgr-funnel-lbl">{step.label}</div>
                  <div className="mgr-bar-track" style={{ marginTop: 6 }}>
                    <div
                      style={{
                        height: "100%",
                        width: `${Math.max(step.val > 0 ? 10 : 0, pct)}%`,
                        background: step.color,
                        borderRadius: 999,
                      }}
                    />
                  </div>
                </div>
                {i < arr.length - 1 && (
                  <div className="mgr-funnel-arrow">
                    <ArrowRight size={16} color="#94a3b8" />
                  </div>
                )}
              </React.Fragment>
            );
          })}
        </div>
      </div>

      {/* 2 Grafik Leaderboard (Filterable) */}
      <div className="mgr-charts-grid">
        <div className="mgr-chart-card">
          <div className="mgr-chart-head">
            <div>
              <h4>Top Sales — Prospek Terbanyak ({rangeLabel})</h4>
              <p>Biru = Masuk Neo CRM (Owner/Created By) · Abu = OP</p>
            </div>
            <BarChart3 size={18} color="#2563eb" />
          </div>
          {topProspectSales.arr.length === 0 ? (
            <div className="sales-empty" style={{ padding: 18 }}>
              Pastikan akun Neo CRM Manager login di Pengaturan atau klik <b>Deteksi Sales Prospek OP</b>.
            </div>
          ) : (
            <div className="mgr-bars">
              {topProspectSales.arr.map((s) => {
                const totalPct = Math.round((s.prospects / topProspectSales.maxVal) * 100);
                const neoPct = s.prospects > 0 ? Math.round((s.neoCrm / s.prospects) * 100) : 0;
                return (
                  <div key={s.key} className="mgr-bar-row">
                    <div className="mgr-bar-label">
                      <strong>{s.name}</strong>
                      <span>
                        {s.prospects} prospek ({s.neoCrm} Neo CRM)
                      </span>
                    </div>
                    <div className="mgr-bar-track">
                      <div
                        className="mgr-bar-fill-base"
                        style={{ width: `${Math.max(s.prospects > 0 ? 8 : 0, totalPct)}%` }}
                      >
                        <div className="mgr-bar-fill-neo" style={{ width: `${neoPct}%` }} />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="mgr-chart-card">
          <div className="mgr-chart-head">
            <div>
              <h4>Top Sales — SPK &amp; DO ({rangeLabel})</h4>
              <p>Cobalt = SPK OP · Sky Cyan = DO OP</p>
            </div>
            <div style={{ display: "flex", gap: 4 }}>
              {[
                { id: "both", label: "SPK & DO" },
                { id: "spk", label: "SPK" },
                { id: "do", label: "DO" },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className={chartMode === m.id ? "primary" : "secondary"}
                  style={{ padding: "4px 8px", fontSize: 11 }}
                  onClick={() => setChartMode(m.id)}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
          {topSpkDoSales.arr.length === 0 ? (
            <div className="sales-empty" style={{ padding: 18 }}>
              Belum ada data SPK / DO OP pada periode {rangeLabel}. Klik <b>Refresh OP &amp; Tim</b>.
            </div>
          ) : (
            <div className="mgr-bars">
              {topSpkDoSales.arr.map((s) => {
                const spkPct = Math.round((s.spks / topSpkDoSales.maxVal) * 100);
                const doPct = Math.round((s.dos / topSpkDoSales.maxVal) * 100);
                return (
                  <div key={s.key} className="mgr-bar-row">
                    <div className="mgr-bar-label">
                      <strong>
                        {s.name} {s.code ? `(${s.code})` : ""}
                      </strong>
                      <span>
                        {chartMode !== "do" ? `${s.spks} SPK` : ""}
                        {chartMode === "both" ? " · " : ""}
                        {chartMode !== "spk" ? `${s.dos} DO` : ""}
                      </span>
                    </div>
                    {chartMode !== "do" && (
                      <div className="mgr-bar-track">
                        <div
                          className="mgr-bar-fill-neo"
                          style={{ width: `${Math.max(s.spks > 0 ? 8 : 0, spkPct)}%` }}
                        />
                      </div>
                    )}
                    {chartMode !== "spk" && (
                      <div className="mgr-bar-track">
                        <div
                          className="mgr-bar-fill-spk"
                          style={{ width: `${Math.max(s.dos > 0 ? 8 : 0, doPct)}%` }}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="mon-tabs-wrap" style={{ marginTop: 18 }}>
        <div className="mon-tabs">
          <button
            type="button"
            className={`mon-tab ${activeTab === "scorecard" ? "active" : ""}`}
            onClick={() => setActiveTab("scorecard")}
          >
            {activeTab === "scorecard" && <span className="mon-tab-dot" />}
            Scorecard Sales ({salesScorecard.length})
          </button>
          <button
            type="button"
            className={`mon-tab ${activeTab === "do" ? "active" : ""}`}
            onClick={() => setActiveTab("do")}
          >
            {activeTab === "do" && <span className="mon-tab-dot" />}
            Data DO OP ({filteredDos.length})
          </button>
          <button
            type="button"
            className={`mon-tab ${activeTab === "crosscheck" ? "active" : ""}`}
            onClick={() => setActiveTab("crosscheck")}
          >
            {activeTab === "crosscheck" && <span className="mon-tab-dot" />}
            Cross-Check Perjalanan ({filteredCrossCheck.length})
          </button>
          <button
            type="button"
            className={`mon-tab ${activeTab === "neocrm" ? "active" : ""}`}
            onClick={() => setActiveTab("neocrm")}
          >
            {activeTab === "neocrm" && <span className="mon-tab-dot" />}
            Lead Neo CRM Valid ({filteredNeoLeads.length})
          </button>
          <button
            type="button"
            className={`mon-tab ${activeTab === "logs" ? "active" : ""}`}
            onClick={() => setActiveTab("logs")}
          >
            {activeTab === "logs" && <span className="mon-tab-dot" />}
            Log Dokumen ({filteredLogs.length})
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="toolbar" style={{ marginBottom: 14 }}>
        <div className="search">
          <Search size={16} color="var(--muted)" />
          <input
            placeholder="Cari sales, kode, customer, No DO, atau No SPK..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {isManagerOrAdmin && spvList.length > 0 && (
            <select
              className="shortinput"
              value={selectedSpv}
              onChange={(e) => {
                setSelectedSpv(e.target.value);
                setSelectedSales("all");
              }}
            >
              <option value="all">Semua SPV</option>
              {spvList.map((s) => (
                <option key={s.id} value={s.id}>
                  SPV: {s.full_name}
                </option>
              ))}
            </select>
          )}
          <select
            className="shortinput"
            value={selectedSales}
            onChange={(e) => setSelectedSales(e.target.value)}
          >
            <option value="all">Semua Sales</option>
            {visibleSalesUsers.map((u) => (
              <option key={u.id} value={u.id}>
                {u.full_name} {u.dms_sales_code ? `(${u.dms_sales_code})` : ""}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Tab 1: Scorecard */}
      {activeTab === "scorecard" && (
        <>
          <div className="tablewrap desktop-only">
            <table>
              <thead>
                <tr>
                  <th>Sales</th>
                  <th>Kode</th>
                  <th>Aktivitas</th>
                  <th>Foto / GPS</th>
                  <th>Prospek</th>
                  <th>Neo CRM</th>
                  <th>SPK OP</th>
                  <th>DO OP</th>
                </tr>
              </thead>
              <tbody>
                {pagedScorecard.map((r) => (
                  <tr key={r.key}>
                    <td><b>{r.name}</b></td>
                    <td>{r.code || "-"}</td>
                    <td>{r.activities}</td>
                    <td>{r.withPhotoGps}</td>
                    <td>{r.prospects}</td>
                    <td><span className="mon-stat-pill">{r.neoCrm}</span></td>
                    <td><b>{r.spks}</b></td>
                    <td><span className="sales-pill ok">{r.dos}</span></td>
                  </tr>
                ))}
                {salesScorecard.length === 0 && (
                  <tr>
                    <td colSpan={8} style={{ textAlign: "center", padding: 24, color: "var(--muted)" }}>
                      Belum ada data sales untuk periode {rangeLabel}.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="mobile-only mob-card-list">
            {pagedScorecard.map((r) => (
              <div key={`mob-sc-${r.key}`} className="mob-card">
                <div className="mob-card-head">
                  <div>
                    <div className="mob-card-title">{r.name}</div>
                    <div className="mob-card-sub">Kode: {r.code || "-"}</div>
                  </div>
                  <span className="sales-pill ok">DO: {r.dos} · SPK: {r.spks}</span>
                </div>
                <div className="mob-card-grid">
                  <div className="mob-card-item">
                    <span className="mob-card-label">Aktivitas</span>
                    <span className="mob-card-val">{r.activities} ({r.withPhotoGps} foto/GPS)</span>
                  </div>
                  <div className="mob-card-item">
                    <span className="mob-card-label">Prospek / Neo CRM</span>
                    <span className="mob-card-val">{r.prospects} ({r.neoCrm} Neo CRM)</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {/* Tab 2: Data DO OP */}
      {activeTab === "do" && (
        <>
          <div className="tablewrap desktop-only">
            <table>
              <thead>
                <tr>
                  <th>Tgl DO</th>
                  <th>No DO</th>
                  <th>No SO</th>
                  <th>Customer</th>
                  <th>Tipe &amp; Warna</th>
                  <th>Sales</th>
                  <th>Atasan</th>
                  <th>C/K &amp; Leasing</th>
                  <th>Sumber</th>
                </tr>
              </thead>
              <tbody>
                {pagedDos.map((d, idx) => (
                  <tr key={`${d.noDo}-${idx}`}>
                    <td>{d.tglDo || "-"}</td>
                    <td><b>{d.noDo || "-"}</b></td>
                    <td>{d.noSo || "-"}</td>
                    <td>{d.namaCustomer || "-"}</td>
                    <td>
                      {d.tipe || "-"}
                      {d.warna ? <div style={{ fontSize: 11, color: "#64748b" }}>{d.warna}</div> : null}
                    </td>
                    <td><b>{d.tenagaPenjual || "-"}</b></td>
                    <td>{d.atasan || "-"}</td>
                    <td>{d.ck || "-"}{d.leasing ? ` · ${d.leasing}` : ""}</td>
                    <td>{d.sumberProspek || "-"}</td>
                  </tr>
                ))}
                {filteredDos.length === 0 && (
                  <tr>
                    <td colSpan={9} style={{ textAlign: "center", padding: 24, color: "var(--muted)" }}>
                      Belum ada data DO OP pada periode {rangeLabel}. Klik <b>Refresh OP &amp; Tim</b>.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="mobile-only mob-card-list">
            {pagedDos.map((d, idx) => (
              <div key={`mob-do-${d.noDo}-${idx}`} className="mob-card">
                <div className="mob-card-head">
                  <div>
                    <div className="mob-card-title">{d.namaCustomer || "-"}</div>
                    <div className="mob-card-sub">DO: {d.noDo} · SO: {d.noSo} · {d.tglDo}</div>
                  </div>
                  <span className="mon-stat-pill">{d.tenagaPenjual || "-"}</span>
                </div>
                <div className="mob-card-grid">
                  <div className="mob-card-item full">
                    <span className="mob-card-label">Unit &amp; Warna</span>
                    <span className="mob-card-val">{d.tipe} {d.warna ? `(${d.warna})` : ""}</span>
                  </div>
                  <div className="mob-card-item">
                    <span className="mob-card-label">Bayar / Leasing</span>
                    <span className="mob-card-val">{d.ck || "-"} {d.leasing || ""}</span>
                  </div>
                  <div className="mob-card-item">
                    <span className="mob-card-label">Sumber / Atasan</span>
                    <span className="mob-card-val">{d.sumberProspek || "-"} · {d.atasan || "-"}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {/* Tab 3: Cross-Check */}
      {activeTab === "crosscheck" && (
        <>
          <div className="tablewrap desktop-only">
            <table>
              <thead>
                <tr>
                  <th>Prospek</th>
                  <th>Sales</th>
                  <th>Tgl. Prospek</th>
                  <th>Neo CRM</th>
                  <th>Aktivitas Sales</th>
                  <th>SPK OP</th>
                  <th>DO OP</th>
                </tr>
              </thead>
              <tbody>
                {pagedCrossCheck.map((l, idx) => (
                  <tr key={l.id || idx}>
                    <td>
                      <b>{l.nama}</b>
                      <div style={{ fontSize: 11, color: "#64748b" }}>{l.keterangan || "-"}</div>
                    </td>
                    <td>{l.salesOwner}</td>
                    <td>{l.tglProspek || "-"}</td>
                    <td>
                      {l.inNeoCrm ? (
                        <span className="sales-pill ok">
                          <CheckCircle2 size={12} /> Masuk ({l.neoLead?.ownerName || l.neoLead?.createdByName || "CRM"})
                        </span>
                      ) : (
                        <span className="sales-pill warn">
                          <AlertCircle size={12} /> Belum
                        </span>
                      )}
                    </td>
                    <td>
                      {l.matchedEntry ? (
                        <span className="sales-pill ok">
                          Ada {l.hasPhoto ? "· Foto" : ""} {l.hasGps ? "· GPS" : ""}
                        </span>
                      ) : (
                        <span className="sales-pill neutral">Belum</span>
                      )}
                    </td>
                    <td>{l.hasSpk ? <span className="sales-pill ok">{l.spkNo || "SPK"}</span> : "-"}</td>
                    <td>{l.hasDo ? <span className="sales-pill ok">{l.noDo || "DO"}</span> : "-"}</td>
                  </tr>
                ))}
                {filteredCrossCheck.length === 0 && (
                  <tr>
                    <td colSpan={7} style={{ textAlign: "center", padding: 24, color: "var(--muted)" }}>
                      Belum ada prospek OP pada periode {rangeLabel}. Klik <b>Refresh OP &amp; Tim</b>.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="mobile-only mob-card-list">
            {pagedCrossCheck.map((l, idx) => (
              <div key={`mob-cc-${l.id || idx}`} className="mob-card">
                <div className="mob-card-head">
                  <div>
                    <div className="mob-card-title">{l.nama}</div>
                    <div className="mob-card-sub">{l.salesOwner} · {l.tglProspek || "-"}</div>
                  </div>
                  <span className="sales-pill neutral">{l.stsAkhir || l.stsAwal || "-"}</span>
                </div>
                <div className="mob-card-grid">
                  <div className="mob-card-item">
                    <span className="mob-card-label">Neo CRM</span>
                    <span className="mob-card-val">{l.inNeoCrm ? "Masuk" : "Belum"}</span>
                  </div>
                  <div className="mob-card-item">
                    <span className="mob-card-label">SPK / DO</span>
                    <span className="mob-card-val">
                      {l.hasDo ? `DO ${l.noDo}` : l.hasSpk ? `SPK ${l.spkNo}` : "Belum SPK/DO"}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {/* Tab 4: Lead Neo CRM Valid */}
      {activeTab === "neocrm" && (
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>Nama Lead</th>
                <th>Lead Owner (Sales)</th>
                <th>Created By</th>
                <th>No. HP</th>
                <th>Unit / Series</th>
                <th>Sumber Lead</th>
                <th>Waktu Beli</th>
              </tr>
            </thead>
            <tbody>
              {pagedNeoLeads.map((n, idx) => (
                  <tr key={n.id || idx}>
                    <td><b>{n.name || "-"}</b></td>
                    <td>{n.ownerName || "-"}</td>
                    <td>{n.createdByName || "-"}</td>
                    <td>{n.phone || "-"}</td>
                    <td>{n.vehicleSeries || "-"}</td>
                    <td>{formatLeadSource(n.leadSource)}</td>
                    <td>{formatPurchaseTime(n.purchaseTime)}</td>
                  </tr>
                ))}
              {filteredNeoLeads.length === 0 && (
                <tr>
                  <td colSpan={7} style={{ textAlign: "center", padding: 24, color: "var(--muted)" }}>
                    Belum ada data Neo CRM. Pastikan akun Neo CRM Manager sudah login di menu Pengaturan lalu klik Refresh.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Tab 5: Logs */}
      {activeTab === "logs" && (
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>Waktu</th>
                <th>Sales</th>
                <th>Aksi</th>
                <th>Jenis Dokumen</th>
                <th>Pemohon / SPK</th>
              </tr>
            </thead>
            <tbody>
              {pagedLogs.map((item) => (
                <tr key={item.id}>
                  <td>{new Date(item.created_at).toLocaleString("id-ID")}</td>
                  <td><b>{item.user_name || "Sales"}</b></td>
                  <td>{actionLabels[item.action] || item.action}</td>
                  <td>{item.template_name || "-"}</td>
                  <td>
                    {item.applicant_name || "-"}
                    {item.spk_no ? ` (${item.spk_no})` : ""}
                  </td>
                </tr>
              ))}
              {filteredLogs.length === 0 && (
                <tr>
                  <td colSpan={5} style={{ textAlign: "center", padding: 24, color: "var(--muted)" }}>
                    Belum ada log aktivitas dokumen.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Pagination 10 / Halaman */}
      {activeListLength > 0 && (
        <div className="pagination-bar">
          <div>
            Menampilkan <b>{pageStart + 1}</b>–<b>{Math.min(pageEnd, activeListLength)}</b> dari{" "}
            <b>{activeListLength}</b> data (10 / halaman)
          </div>
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <button
              type="button"
              className="secondary"
              disabled={safeTablePage === 0}
              onClick={() => setTablePage((p) => Math.max(0, p - 1))}
              style={{ padding: "6px 10px" }}
            >
              <ChevronLeft size={14} /> Prev
            </button>
            <span style={{ fontSize: 12, fontWeight: 600 }}>
              Hal {safeTablePage + 1} / {totalTablePages}
            </span>
            <button
              type="button"
              className="secondary"
              disabled={safeTablePage + 1 >= totalTablePages}
              onClick={() => setTablePage((p) => Math.min(totalTablePages - 1, p + 1))}
              style={{ padding: "6px 10px" }}
            >
              Next <ChevronRight size={14} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
