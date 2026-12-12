import React, { useEffect, useState } from "react";
import { apiRequest } from "./lib/apiClient.js";
import SalesMapPanel from "./SalesMapPanel.jsx";

export default function TrackingSalesPage() {
  const [entries, setEntries] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [liveLocations, setLiveLocations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    async function loadInitial() {
      setLoading(true);
      setError("");
      try {
        const [entRes, tplRes, liveRes] = await Promise.all([
          apiRequest("/api/monitoring/entries"),
          apiRequest("/api/monitoring/templates").catch(() => null),
          apiRequest("/api/tracking/live").catch(() => null),
        ]);
        if (!cancelled) {
          setEntries(Array.isArray(entRes?.items) ? entRes.items : []);
          setTemplates(Array.isArray(tplRes?.items) ? tplRes.items : []);
          setLiveLocations(Array.isArray(liveRes?.items) ? liveRes.items : []);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err?.message || "Gagal memuat data lokasi sales.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    loadInitial();

    const liveTimer = setInterval(() => {
      apiRequest("/api/tracking/live")
        .then((res) => {
          if (!cancelled && Array.isArray(res?.items)) {
            setLiveLocations(res.items);
          }
        })
        .catch(() => {});
    }, 15000);

    return () => {
      cancelled = true;
      clearInterval(liveTimer);
    };
  }, []);

  return (
    <div className="tracking-fullscreen">
      <div className="tracking-fs-topbar">
        <div>
          <h3 style={{ margin: 0, fontSize: 16, color: "#0f172a" }}>
            Peta Tracking Sales &amp; Audit GPS
          </h3>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span className="sales-pill ok">
            <span className="sales-dot ok" /> Live: {liveLocations.filter((l) => l.is_online).length} Online
          </span>
          {loading && (
            <span style={{ fontSize: 12, color: "#64748b", fontWeight: 600 }}>
              Memuat history...
            </span>
          )}
        </div>
      </div>

      {error && (
        <div
          className="notice"
          style={{
            background: "#fee2e2",
            borderColor: "#fecaca",
            color: "#991b1b",
            margin: "8px 14px 0",
          }}
        >
          <span>{error}</span>
          <button type="button" onClick={() => setError("")}>×</button>
        </div>
      )}

      <SalesMapPanel
        entries={entries}
        templates={templates}
        liveLocations={liveLocations}
        fullScreen
      />
    </div>
  );
}
