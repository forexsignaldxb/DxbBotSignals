"use client";

import { useCallback, useEffect, useState } from "react";

const panel = { background: "linear-gradient(145deg,rgba(17,27,43,.98),rgba(10,17,29,.98))", border: "1px solid #26384d", borderRadius: 16, padding: 16 };
const muted = { color: "#94a3b8", fontSize: 12 };
const money = value => Number.isFinite(Number(value)) ? Number(value).toFixed(6).replace(/0+$/, "").replace(/\\.$/, "") : "—";

export default function ExnessSignalFeed({ api, token }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    if (!api || !token) { setError("The API connection is not configured."); setLoading(false); return; }
    try {
      const response = await fetch(api + "/v1/signals/exness?limit=50", {
        headers: { Authorization: "Bearer " + token, Accept: "application/json" },
        cache: "no-store"
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.detail || "Could not load live signals.");
      setItems(Array.isArray(body.items) ? body.items : []);
      setError("");
    } catch (e) {
      setError(e?.message || "Live signals are temporarily unavailable.");
    } finally {
      setLoading(false);
    }
  }, [api, token]);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 15000);
    return () => clearInterval(timer);
  }, [refresh]);

  return <section style={{ display: "grid", gap: 14 }}>
    <div style={panel}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <div><h2 style={{ margin: "0 0 5px", fontSize: 20 }}>Live trading signals</h2><p style={{ ...muted, margin: 0 }}>Exness market data · SMA 20/50 · Supertrend 20/2</p></div>
        <button type="button" onClick={refresh} style={{ background: "#0ea5e9", color: "#04111d", border: 0, borderRadius: 10, padding: "10px 14px", fontWeight: 800 }}>Refresh</button>
      </div>
      {error && <p style={{ color: "#fda4af", fontSize: 13, marginBottom: 0 }}>{error}</p>}
    </div>
    {loading ? <div style={panel}>Loading signals…</div> : items.length ? items.map(item => <article key={item.id} style={{ ...panel, display: "grid", gap: 13 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <div><strong style={{ fontSize: 18 }}>{item.symbol}</strong><span style={{ ...muted, marginLeft: 9 }}>{item.timeframe}</span></div>
        <strong style={{ color: item.direction === "BUY" ? "#34d399" : "#fb7185", fontSize: 16 }}>{item.direction}</strong>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(120px,1fr))", gap: 9 }}>
        <div><div style={muted}>ENTRY</div><b>{money(item.entry_price)}</b></div>
        <div><div style={muted}>STOP LOSS</div><b style={{ color: "#fb7185" }}>{money(item.stop_loss)}</b></div>
        <div><div style={muted}>TAKE PROFIT</div><b style={{ color: "#34d399" }}>{money(item.take_profit)}</b></div>
        <div><div style={muted}>STATUS</div><b>{String(item.status || "ACTIVE").replaceAll("_", " ")}</b></div>
      </div>
      <div style={{ ...muted, borderTop: "1px solid #26384d", paddingTop: 10, display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
        <span>{item.market_data_source || "Exness"} · {item.ruleset || "DXB strategy"}</span>
        <span>{item.created_at ? new Date(item.created_at).toLocaleString() : "—"}</span>
      </div>
    </article>) : <div style={panel}>No signals captured yet. The feed refreshes automatically as new signals are recorded.</div>}
  </section>;
}
