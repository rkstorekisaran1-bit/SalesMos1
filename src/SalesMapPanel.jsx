import React, { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ChevronDown,
  History,
  MapPin,
  Navigation,
  Radio,
  Route,
  Users,
  X,
} from "lucide-react";

const SALES_COLORS = [
  "#2563eb",
  "#0ea5e9",
  "#059669",
  "#d97706",
  "#7c3aed",
  "#db2777",
  "#0d9488",
  "#ea580c",
];

function parseCoords(raw) {
  const m = String(raw || "").match(/(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  if (lat === 0 && lng === 0) return null;
  return { lat, lng };
}

function extractEntryCoords(data = {}) {
  if (!data || typeof data !== "object") return null;
  const direct = parseCoords(data.tagging_location);
  if (direct) return direct;
  for (const [k, v] of Object.entries(data)) {
    if (k === "geo_meta" || typeof v !== "string") continue;
    if (/^-?\d+\.\d+\s*,\s*-?\d+\.\d+$/.test(v.trim())) {
      const parsed = parseCoords(v);
      if (parsed) return parsed;
    }
  }
  return null;
}

function haversineKm(a, b) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

function getInitials(name, code) {
  if (code) return String(code).trim().toUpperCase().slice(0, 4);
  const parts = String(name || "SL").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 3).toUpperCase();
  return parts
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase();
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatAgeLabel(seconds) {
  if (seconds < 60) return `${seconds} dtk lalu`;
  const mins = Math.floor(seconds / 60);
  if (mins < 60) return `${mins} mnt lalu`;
  return `${Math.floor(mins / 60)} jam lalu`;
}

export default function SalesMapPanel({
  entries = [],
  templates = [],
  liveLocations = [],
  fullScreen = false,
}) {
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const layerGroupRef = useRef(null);
  const markersByIdRef = useRef({});
  const dropdownRef = useRef(null);
  const didFitOnceRef = useRef(false);

  const [selectedSalesKeys, setSelectedSalesKeys] = useState(null); // null = all selected
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [showRoutes, setShowRoutes] = useState(true);
  const [showLive, setShowLive] = useState(true);
  const [historyTab, setHistoryTab] = useState("all"); // all | live | flagged
  const [detailPoint, setDetailPoint] = useState(null);

  useEffect(() => {
    function handleOutside(e) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  const templateMap = useMemo(() => {
    const map = {};
    for (const t of templates) {
      map[t.slug] = t;
    }
    return map;
  }, [templates]);

  // Extract & analyze all GPS points for Fake GPS / anomalies
  const analyzedPoints = useMemo(() => {
    const rawPoints = [];
    for (const entry of entries) {
      const d = entry.data || {};
      const coords = extractEntryCoords(d);
      if (!coords) continue;

      const salesCode = String(entry.sales_code || "").trim().toUpperCase();
      const salesName = String(entry.sales_name || salesCode || "Sales").trim();
      const salesKey = salesCode || salesName.toUpperCase();
      const ts = new Date(entry.activity_date || entry.created_at).getTime();

      rawPoints.push({
        id: entry.id,
        rawEntry: entry,
        lat: coords.lat,
        lng: coords.lng,
        coordKey: `${coords.lat.toFixed(6)},${coords.lng.toFixed(6)}`,
        salesKey,
        salesCode,
        salesName,
        badge: getInitials(salesName, salesCode),
        eventSlug: entry.template_slug || "",
        eventTitle: templateMap[entry.template_slug]?.title || entry.template_slug || "Aktivitas",
        customerName: d.nama_konsumen || d.nama_akun || "-",
        locationLabel: d.lokasi_engagement || d.alamat || "-",
        vehicleType: d.tipe_kendaraan || "",
        photoUrl: d.foto_konsumen || d.foto_test_drive || d.dokumentasi || "",
        geoMeta: d.geo_meta || null,
        activityTime: Number.isFinite(ts) ? ts : 0,
        activityDateIso: entry.activity_date || entry.created_at,
        flags: [],
      });
    }

    const bySales = new Map();
    for (const pt of rawPoints) {
      if (!bySales.has(pt.salesKey)) bySales.set(pt.salesKey, []);
      bySales.get(pt.salesKey).push(pt);
    }

    const salesColorMap = {};
    Array.from(bySales.keys())
      .sort()
      .forEach((k, idx) => {
        salesColorMap[k] = SALES_COLORS[idx % SALES_COLORS.length];
      });

    for (const [, list] of bySales.entries()) {
      list.sort((a, b) => a.activityTime - b.activityTime);

      const coordCounts = {};
      for (const pt of list) {
        if (!pt.eventSlug.includes("walkin")) {
          coordCounts[pt.coordKey] = (coordCounts[pt.coordKey] || 0) + 1;
        }
      }

      for (let i = 0; i < list.length; i += 1) {
        const pt = list[i];
        pt.color = salesColorMap[pt.salesKey];

        if (pt.geoMeta?.source === "manual_input") {
          pt.flags.push("Koordinat diinput manual (bukan tombol GPS)");
        }
        if (typeof pt.geoMeta?.accuracy === "number") {
          if (pt.geoMeta.accuracy <= 1) {
            pt.flags.push(`Akurasi terlalu sempurna (±${pt.geoMeta.accuracy}m, curiga Fake GPS)`);
          } else if (pt.geoMeta.accuracy > 500) {
            pt.flags.push(`Akurasi GPS lemah (±${pt.geoMeta.accuracy}m)`);
          }
        }
        if (!pt.eventSlug.includes("walkin") && coordCounts[pt.coordKey] >= 2) {
          pt.flags.push(`Koordinat identik muncul ${coordCounts[pt.coordKey]}x`);
        }

        if (i > 0) {
          const prev = list[i - 1];
          const dtHours = Math.abs(pt.activityTime - prev.activityTime) / 3_600_000;
          const distKm = haversineKm(prev, pt);
          if (distKm > 5 && dtHours > 0 && dtHours < 2) {
            const speedKmh = distKm / dtHours;
            if (speedKmh > 120) {
              pt.flags.push(
                `Perpindahan ${distKm.toFixed(1)} km dalam ${Math.max(1, Math.round(dtHours * 60))} mnt (${Math.round(speedKmh)} km/jam — curiga Fake GPS)`
              );
            }
          }
        }
      }
    }

    return rawPoints.sort((a, b) => b.activityTime - a.activityTime);
  }, [entries, templateMap]);

  const normalizedLive = useMemo(() => {
    return liveLocations.map((loc) => {
      const salesCode = String(loc.sales_code || "").trim().toUpperCase();
      const salesName = String(loc.sales_name || salesCode || "Sales").trim();
      const salesKey = salesCode || salesName.toUpperCase();
      return {
        ...loc,
        salesKey,
        salesCode,
        salesName,
        badge: getInitials(salesName, salesCode),
      };
    });
  }, [liveLocations]);

  const salesSummary = useMemo(() => {
    const map = new Map();
    for (const pt of analyzedPoints) {
      if (!map.has(pt.salesKey)) {
        map.set(pt.salesKey, {
          salesKey: pt.salesKey,
          salesName: pt.salesName,
          badge: pt.badge,
          color: pt.color,
          count: 0,
          flagged: 0,
          isOnline: false,
        });
      }
      const item = map.get(pt.salesKey);
      item.count += 1;
      if (pt.flags.length > 0) item.flagged += 1;
    }
    for (const l of normalizedLive) {
      if (!map.has(l.salesKey)) {
        map.set(l.salesKey, {
          salesKey: l.salesKey,
          salesName: l.salesName,
          badge: l.badge,
          color: "#16a34a",
          count: 0,
          flagged: 0,
          isOnline: Boolean(l.is_online),
        });
      } else if (l.is_online) {
        map.get(l.salesKey).isOnline = true;
      }
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [analyzedPoints, normalizedLive]);

  const allSalesKeys = useMemo(() => salesSummary.map((s) => s.salesKey), [salesSummary]);
  const isAllSelected =
    selectedSalesKeys === null ||
    (allSalesKeys.length > 0 && selectedSalesKeys.length === allSalesKeys.length);

  function toggleAllSales() {
    if (isAllSelected) {
      setSelectedSalesKeys([]);
    } else {
      setSelectedSalesKeys(null);
    }
  }

  function toggleOneSales(key) {
    const current = selectedSalesKeys === null ? [...allSalesKeys] : [...selectedSalesKeys];
    const exists = current.includes(key);
    const next = exists ? current.filter((k) => k !== key) : [...current, key];
    if (next.length === allSalesKeys.length) {
      setSelectedSalesKeys(null);
    } else {
      setSelectedSalesKeys(next);
    }
  }

  const visiblePoints = useMemo(() => {
    const activeSet =
      selectedSalesKeys === null ? null : new Set(selectedSalesKeys);
    return analyzedPoints.filter((pt) => {
      if (activeSet && !activeSet.has(pt.salesKey)) return false;
      if (historyTab === "flagged" && pt.flags.length === 0) return false;
      return true;
    });
  }, [analyzedPoints, selectedSalesKeys, historyTab]);

  const visibleLive = useMemo(() => {
    const activeSet =
      selectedSalesKeys === null ? null : new Set(selectedSalesKeys);
    return normalizedLive.filter((l) => !activeSet || activeSet.has(l.salesKey));
  }, [normalizedLive, selectedSalesKeys]);

  const flaggedCount = useMemo(() => {
    const activeSet =
      selectedSalesKeys === null ? null : new Set(selectedSalesKeys);
    return analyzedPoints.filter(
      (p) => (!activeSet || activeSet.has(p.salesKey)) && p.flags.length > 0
    ).length;
  }, [analyzedPoints, selectedSalesKeys]);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;
    const map = L.map(mapContainerRef.current, {
      center: [3.5952, 98.6722],
      zoom: 12,
    });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 19,
    }).addTo(map);
    const group = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;
    layerGroupRef.current = group;

    setTimeout(() => map.invalidateSize(), 200);

    return () => {
      map.remove();
      mapInstanceRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  // Render bubbles, live markers & route polylines
  useEffect(() => {
    const map = mapInstanceRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    markersByIdRef.current = {};

    const bounds = [];

    if (showRoutes && visiblePoints.length > 0) {
      const bySales = new Map();
      for (const pt of visiblePoints) {
        if (!bySales.has(pt.salesKey)) bySales.set(pt.salesKey, []);
        bySales.get(pt.salesKey).push(pt);
      }
      for (const [, list] of bySales.entries()) {
        if (list.length < 2) continue;
        const sorted = [...list].sort((a, b) => a.activityTime - b.activityTime);
        L.polyline(
          sorted.map((p) => [p.lat, p.lng]),
          {
            color: sorted[0].color || "#2563eb",
            weight: 3,
            opacity: 0.75,
            dashArray: "6 6",
          }
        ).addTo(group);
      }
    }

    for (const pt of visiblePoints) {
      const isFlagged = pt.flags.length > 0;
      const icon = L.divIcon({
        className: "sales-map-bubble-wrap",
        html: `<div class="sales-map-bubble ${isFlagged ? "flagged" : ""}" style="background:${pt.color}">${escapeHtml(pt.badge)}${
          isFlagged ? `<span class="sales-map-warn-dot">!</span>` : ""
        }</div>`,
        iconSize: [38, 38],
        iconAnchor: [19, 19],
        popupAnchor: [0, -18],
      });

      const dateStr = pt.activityDateIso
        ? new Date(pt.activityDateIso).toLocaleString("id-ID")
        : "-";
      const accStr =
        typeof pt.geoMeta?.accuracy === "number" ? `±${pt.geoMeta.accuracy}m` : "Tidak tercatat";
      const gmapsUrl = `https://www.google.com/maps?q=${pt.lat},${pt.lng}`;

      const popupHtml = `
        <div style="min-width:220px;font-family:'DM Sans',Arial,sans-serif;font-size:12px;line-height:1.45">
          <div style="font-weight:700;font-size:13px;color:#0f172a;margin-bottom:4px">
            ${escapeHtml(pt.salesName)} ${pt.salesCode ? `(${escapeHtml(pt.salesCode)})` : ""}
          </div>
          <div style="color:#475569;margin-bottom:6px">${escapeHtml(pt.eventTitle)} · ${escapeHtml(dateStr)}</div>
          <div><b>Konsumen:</b> ${escapeHtml(pt.customerName)}</div>
          <div><b>Lokasi:</b> ${escapeHtml(pt.locationLabel)}</div>
          ${pt.vehicleType ? `<div><b>Unit:</b> ${escapeHtml(pt.vehicleType)}</div>` : ""}
          <div><b>Akurasi GPS:</b> ${escapeHtml(accStr)}</div>
          ${
            isFlagged
              ? `<div style="margin-top:6px;padding:6px 8px;border-radius:6px;background:#fef2f2;border:1px solid #fecaca;color:#991b1b">
                  <b>Peringatan GPS:</b><br/>${pt.flags.map(escapeHtml).join("<br/>")}
                 </div>`
              : `<div style="margin-top:6px;color:#166534;font-weight:600">✓ Lokasi GPS normal</div>`
          }
          <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap;align-items:center">
            <a href="${gmapsUrl}" target="_blank" rel="noreferrer" style="color:#2563eb;font-weight:600;text-decoration:none">Google Maps →</a>
            <button type="button" data-open-detail="${escapeHtml(pt.id)}" style="border:0;background:#eff6ff;color:#2563eb;font-weight:700;padding:4px 8px;border-radius:6px;cursor:pointer;font-size:11px">Detail Aktivitas</button>
          </div>
        </div>
      `;

      const marker = L.marker([pt.lat, pt.lng], { icon }).bindPopup(popupHtml);
      marker.on("popupopen", (ev) => {
        const el = ev.popup?.getElement()?.querySelector("[data-open-detail]");
        if (el) {
          el.addEventListener("click", (clickEv) => {
            clickEv.preventDefault();
            setDetailPoint(pt);
          });
        }
      });
      marker.addTo(group);
      markersByIdRef.current[pt.id] = marker;
      bounds.push([pt.lat, pt.lng]);
    }

    // Render Live Realtime Sales Markers
    if (showLive) {
      for (const live of visibleLive) {
        const icon = L.divIcon({
          className: "sales-map-bubble-wrap",
          html: `<div class="sales-map-live-bubble">${escapeHtml(live.badge)}<span class="sales-map-live-tag">LIVE</span></div>`,
          iconSize: [42, 42],
          iconAnchor: [21, 21],
          popupAnchor: [0, -20],
        });
        const gmapsUrl = `https://www.google.com/maps?q=${live.lat},${live.lng}`;
        const popupHtml = `
          <div style="min-width:200px;font-family:'DM Sans',Arial,sans-serif;font-size:12px;line-height:1.45">
            <div style="font-weight:700;font-size:13px;color:#166534;margin-bottom:4px">
              ● LIVE — ${escapeHtml(live.salesName)} ${live.salesCode ? `(${escapeHtml(live.salesCode)})` : ""}
            </div>
            <div><b>Update:</b> ${escapeHtml(formatAgeLabel(live.age_seconds || 0))}</div>
            <div><b>Akurasi:</b> ${live.accuracy != null ? `±${live.accuracy}m` : "-"}</div>
            <div style="margin-top:8px">
              <a href="${gmapsUrl}" target="_blank" rel="noreferrer" style="color:#2563eb;font-weight:600;text-decoration:none">Buka Google Maps →</a>
            </div>
          </div>
        `;
        const marker = L.marker([live.lat, live.lng], { icon, zIndexOffset: 1000 }).bindPopup(popupHtml);
        marker.addTo(group);
        markersByIdRef.current[`live-${live.user_id}`] = marker;
        bounds.push([live.lat, live.lng]);
      }
    }

    if (bounds.length > 0 && !didFitOnceRef.current) {
      map.fitBounds(bounds, { padding: [40, 40], maxZoom: 15 });
      didFitOnceRef.current = true;
    }
    setTimeout(() => map.invalidateSize(), 150);
  }, [visiblePoints, visibleLive, showRoutes, showLive]);

  function focusMarker(idKey, lat, lng) {
    const map = mapInstanceRef.current;
    const marker = markersByIdRef.current[idKey];
    if (map) {
      map.setView([lat, lng], 16, { animate: true });
      if (marker) marker.openPopup();
    }
  }

  const dropdownLabel = isAllSelected
    ? `Semua Sales (${salesSummary.length})`
    : selectedSalesKeys.length === 0
    ? "Tidak ada sales dipilih"
    : `${selectedSalesKeys.length} Sales Dipilih`;

  const detailFields = useMemo(() => {
    if (!detailPoint) return [];
    const entryData = detailPoint.rawEntry?.data || {};
    const tpl = templateMap[detailPoint.eventSlug];
    if (Array.isArray(tpl?.fields) && tpl.fields.length > 0) {
      return tpl.fields.map((f) => ({
        key: f.key,
        label: f.label,
        type: f.type,
        value: entryData[f.key],
      }));
    }
    return Object.entries(entryData)
      .filter(([k]) => k !== "geo_meta")
      .map(([k, v]) => ({
        key: k,
        label: k.replace(/_/g, " ").toUpperCase(),
        type:
          typeof v === "string" && /\.(webp|jpg|jpeg|png)(\?|$)/i.test(v)
            ? "image_webp"
            : "text",
        value: v,
      }));
  }, [detailPoint, templateMap]);

  return (
    <div className={fullScreen ? "sales-map-fs-body" : ""}>
      {/* Filter Bar */}
      <div
        className="sales-map-toolbar"
        style={
          fullScreen
            ? { padding: "10px 14px", background: "#fff", borderBottom: "1px solid #e7ebf0" }
            : undefined
        }
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <div className="sales-ms-wrap" ref={dropdownRef}>
            <button
              type="button"
              className="secondary sales-ms-btn"
              onClick={() => setDropdownOpen((v) => !v)}
            >
              <Users size={14} />
              <span>{dropdownLabel}</span>
              <ChevronDown size={14} />
            </button>

            {dropdownOpen && (
              <div className="sales-ms-menu">
                <label className="sales-ms-item all">
                  <input type="checkbox" checked={isAllSelected} onChange={toggleAllSales} />
                  <span>Pilih Semua Sales ({salesSummary.length})</span>
                </label>
                <div className="sales-ms-divider" />
                {salesSummary.length === 0 ? (
                  <div style={{ padding: "8px 10px", fontSize: 12, color: "#64748b" }}>
                    Belum ada sales dengan data GPS.
                  </div>
                ) : (
                  salesSummary.map((s) => {
                    const checked =
                      selectedSalesKeys === null || selectedSalesKeys.includes(s.salesKey);
                    return (
                      <label key={s.salesKey} className="sales-ms-item">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleOneSales(s.salesKey)}
                        />
                        <span
                          style={{
                            width: 10,
                            height: 10,
                            borderRadius: "50%",
                            background: s.color,
                            flexShrink: 0,
                          }}
                        />
                        <span
                          style={{
                            flex: 1,
                            minWidth: 0,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {s.salesName}
                        </span>
                        <small style={{ color: "#64748b", fontWeight: 600 }}>
                          {s.isOnline ? <span style={{ color: "#16a34a" }}>LIVE · </span> : ""}
                          {s.count}
                          {s.flagged > 0 ? (
                            <span style={{ color: "#dc2626" }}> · {s.flagged}!</span>
                          ) : null}
                        </small>
                      </label>
                    );
                  })
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            className={showRoutes ? "primary" : "secondary"}
            style={{ padding: "8px 11px", fontSize: 12 }}
            onClick={() => setShowRoutes((v) => !v)}
          >
            <Route size={14} /> Rute Perjalanan
          </button>

          <button
            type="button"
            className={showLive ? "primary" : "secondary"}
            style={{ padding: "8px 11px", fontSize: 12 }}
            onClick={() => setShowLive((v) => !v)}
          >
            <Radio size={14} /> Lokasi Live ({visibleLive.length})
          </button>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span className="mon-stat-pill">
            History: <strong>{visiblePoints.length}</strong>
          </span>
          {flaggedCount === 0 ? (
            <span className="sales-pill ok">
              <CheckCircle2 size={13} /> GPS Normal
            </span>
          ) : (
            <span className="sales-pill warn">
              <AlertTriangle size={13} /> {flaggedCount} Curiga Fake GPS
            </span>
          )}
        </div>
      </div>

      {/* Main Split: Full-Height Map + Geotagging History Sidebar */}
      <div className={fullScreen ? "sales-map-fs-split" : "sales-map-split"}>
        <div
          className="sales-map-box"
          style={fullScreen ? { border: 0, borderRadius: 0, height: "100%" } : undefined}
        >
          <div
            ref={mapContainerRef}
            style={{ width: "100%", height: fullScreen ? "100%" : 440, minHeight: 340 }}
          />
          {visiblePoints.length === 0 && visibleLive.length === 0 && (
            <div className="sales-map-empty-overlay">
              <MapPin size={20} color="#64748b" />
              <span>
                Belum ada titik GPS untuk sales yang dipilih. Pastikan sales menekan <b>Ambil GPS</b> saat input Aktivitas Sales atau membuka aplikasi untuk lokasi live.
              </span>
            </div>
          )}
        </div>

        {/* History Geotagging & Live Sales */}
        <aside className="sales-map-history">
          <div className="sales-map-history-head">
            <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
              <History size={16} color="#2563eb" />
              <strong>Tracking Sales</strong>
            </div>
            <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
              <button
                type="button"
                className={historyTab === "all" ? "primary" : "secondary"}
                style={{ padding: "4px 8px", fontSize: 11 }}
                onClick={() => setHistoryTab("all")}
              >
                History ({visiblePoints.length})
              </button>
              <button
                type="button"
                className={historyTab === "live" ? "primary" : "secondary"}
                style={{ padding: "4px 8px", fontSize: 11 }}
                onClick={() => setHistoryTab("live")}
              >
                Live ({visibleLive.length})
              </button>
              <button
                type="button"
                className={historyTab === "flagged" ? "primary" : "secondary"}
                style={{ padding: "4px 8px", fontSize: 11 }}
                onClick={() => setHistoryTab("flagged")}
              >
                Fake ({flaggedCount})
              </button>
            </div>
          </div>

          <div className="sales-map-history-list">
            {historyTab === "live" ? (
              visibleLive.length === 0 ? (
                <div style={{ padding: 18, textAlign: "center", fontSize: 12, color: "#64748b" }}>
                  Belum ada sales yang mengirim lokasi live saat ini. Lokasi live otomatis dikirim saat sales membuka aplikasi dan mengizinkan GPS.
                </div>
              ) : (
                visibleLive.map((live) => (
                  <div
                    key={`live-item-${live.user_id}`}
                    className="sales-map-hist-item"
                    style={{ borderColor: "#bbf7d0", background: "#f0fdf4" }}
                    onClick={() => focusMarker(`live-${live.user_id}`, live.lat, live.lng)}
                  >
                    <div className="sales-map-hist-top">
                      <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                        <span
                          className="sales-event-tag"
                          style={{ background: "#16a34a", color: "#fff", border: 0 }}
                        >
                          LIVE
                        </span>
                        <strong style={{ fontSize: 12.5, color: "#0f172a" }}>
                          {live.salesName}
                        </strong>
                      </div>
                      <Navigation size={13} color="#16a34a" />
                    </div>
                    <div style={{ fontSize: 11.5, color: "#166534", marginTop: 4, fontWeight: 600 }}>
                      {live.is_online ? "Sedang aktif" : "Terakhir terlihat"} ·{" "}
                      {formatAgeLabel(live.age_seconds || 0)}
                    </div>
                    <div style={{ fontSize: 11, color: "#475569", marginTop: 2 }}>
                      {live.lat.toFixed(5)}, {live.lng.toFixed(5)}
                      {live.accuracy != null ? ` · ±${live.accuracy}m` : ""}
                    </div>
                  </div>
                ))
              )
            ) : visiblePoints.length === 0 ? (
              <div style={{ padding: 18, textAlign: "center", fontSize: 12, color: "#64748b" }}>
                Tidak ada riwayat geotagging untuk filter ini.
              </div>
            ) : (
              visiblePoints.map((pt) => {
                const isFlagged = pt.flags.length > 0;
                return (
                  <div
                    key={`hist-${pt.id}`}
                    className={`sales-map-hist-item ${isFlagged ? "flagged" : ""}`}
                    onClick={() => {
                      focusMarker(pt.id, pt.lat, pt.lng);
                      setDetailPoint(pt);
                    }}
                  >
                    <div className="sales-map-hist-top">
                      <div style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}>
                        <span
                          className="sales-event-tag"
                          style={{ background: pt.color, color: "#fff", border: 0 }}
                        >
                          {pt.badge}
                        </span>
                        <strong style={{ fontSize: 12.5, color: "#0f172a" }}>
                          {pt.salesName}
                        </strong>
                      </div>
                      <Navigation size={13} color="#2563eb" style={{ flexShrink: 0 }} />
                    </div>
                    <div style={{ fontSize: 11.5, color: "#475569", marginTop: 4 }}>
                      <b>{pt.eventTitle}</b> · {pt.customerName}
                    </div>
                    <div
                      style={{
                        fontSize: 11,
                        color: "#64748b",
                        marginTop: 3,
                        display: "flex",
                        gap: 8,
                        flexWrap: "wrap",
                        alignItems: "center",
                      }}
                    >
                      <span>{new Date(pt.activityDateIso).toLocaleString("id-ID")}</span>
                      {pt.photoUrl && (
                        <span
                          style={{
                            color: "#0284c7",
                            fontWeight: 600,
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 3,
                          }}
                        >
                          <Camera size={11} /> Foto
                        </span>
                      )}
                    </div>
                    {isFlagged && (
                      <div style={{ marginTop: 5, fontSize: 11, color: "#b91c1c", fontWeight: 600 }}>
                        ⚠ {pt.flags[0]}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </aside>
      </div>

      {/* Modal Detail Aktivitas Sales */}
      {detailPoint && (
        <div className="modalback" style={{ zIndex: 2000 }} onClick={() => setDetailPoint(null)}>
          <div className="modal" style={{ maxWidth: 620 }} onClick={(e) => e.stopPropagation()}>
            <div className="modalhead">
              <div>
                <h2>Detail Aktivitas — {detailPoint.eventTitle}</h2>
                <p>
                  <b>{detailPoint.salesName}</b>
                  {detailPoint.salesCode ? ` (${detailPoint.salesCode})` : ""} ·{" "}
                  {new Date(detailPoint.activityDateIso).toLocaleString("id-ID")}
                </p>
              </div>
              <button type="button" onClick={() => setDetailPoint(null)}>
                <X size={18} />
              </button>
            </div>

            <div className="formscroll" style={{ paddingTop: 14 }}>
              {detailPoint.flags.length > 0 ? (
                <div
                  className="notice"
                  style={{
                    background: "#fef2f2",
                    borderColor: "#fecaca",
                    color: "#991b1b",
                    marginBottom: 14,
                  }}
                >
                  <div>
                    <b>Peringatan Audit GPS:</b>
                    <ul style={{ margin: "4px 0 0 18px", padding: 0 }}>
                      {detailPoint.flags.map((f, i) => (
                        <li key={i}>{f}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              ) : (
                <div className="notice" style={{ marginBottom: 14 }}>
                  <span>
                    <CheckCircle2 size={15} style={{ verticalAlign: "middle", marginRight: 6 }} />
                    Lokasi GPS normal
                    {typeof detailPoint.geoMeta?.accuracy === "number"
                      ? ` (Akurasi ±${detailPoint.geoMeta.accuracy}m)`
                      : ""}
                  </span>
                </div>
              )}

              <div className="formgrid">
                {detailFields.map((f) => {
                  const val = f.value;
                  const isPhoto = f.type === "image_webp" && val;
                  return (
                    <div
                      key={f.key}
                      className={`field ${isPhoto || f.type === "textarea" ? "full" : ""}`}
                    >
                      <label>{f.label}</label>
                      {!val ? (
                        <div style={{ fontSize: 13, color: "#94a3b8" }}>-</div>
                      ) : isPhoto ? (
                        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                          <a href={val} target="_blank" rel="noreferrer">
                            <img
                              src={val}
                              alt={f.label}
                              style={{
                                maxWidth: "100%",
                                maxHeight: 260,
                                borderRadius: 10,
                                border: "1px solid #e2e8f0",
                                objectFit: "cover",
                              }}
                            />
                          </a>
                        </div>
                      ) : f.type === "url" ? (
                        <a
                          href={val}
                          target="_blank"
                          rel="noreferrer"
                          style={{ fontSize: 13, color: "#2563eb", wordBreak: "break-all" }}
                        >
                          {String(val)}
                        </a>
                      ) : (
                        <div style={{ fontSize: 13, color: "#0f172a", fontWeight: 500 }}>
                          {String(val)}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="modalfoot">
              <a
                href={`https://www.google.com/maps?q=${detailPoint.lat},${detailPoint.lng}`}
                target="_blank"
                rel="noreferrer"
                className="secondary"
                style={{ textDecoration: "none" }}
              >
                <MapPin size={14} /> Buka Google Maps
              </a>
              <button
                type="button"
                className="primary"
                onClick={() => setDetailPoint(null)}
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
