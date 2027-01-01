"use client";

import { useCallback, useEffect, useState } from "react";

const panel = { background: "linear-gradient(145deg,rgba(17,27,43,.98),rgba(10,17,29,.98))", border: "1px solid #26384d", borderRadius: 16, padding: 16 };
const muted = { color: "#94a3b8", fontSize: 12 };
const money = value => Number.isFinite(Number(value)) ? Number(value).toFixed(6).replace(/0+$/, "").replace(/\\.$/, "") : "—";

export default function ExnessSignalFeed({ api, token }) {
  const [activeItems, setActiveItems] = useState([]);
  const [historyItems, setHistoryItems] = useState([]);
  const [view, setView] = useState("active");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [scanner, setScanner] = useState(null);

  const refresh = useCallback(async () => {
    if (!api || !token) { setError("The API connection is not configured."); setLoading(false); return; }
    try {
      const headers = { Authorization: "Bearer " + token, Accept: "application/json" };
      const request = async status => {
        const response = await fetch(api + "/v1/signals/exness?status=" + status + "&limit=100", {
          headers, cache: "no-store"
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.detail || "Could not load signals.");
        return Array.isArray(body.items) ? body.items : [];
      };
      const [active, ...closedGroups] = await Promise.all([
        request("ACTIVE"),
        ...["TP_HIT", "SL_HIT", "CLOSED", "CANCELLED", "EXPIRED"].map(request)
      ]);
      setActiveItems(active);
      setHistoryItems(closedGroups.flat().sort((a, b) =>
        new Date(b.closed_at || b.updated_at || b.created_at) - new Date(a.closed_at || a.updated_at || a.created_at)
      ));
      const statusResponse = await fetch(api + "/v1/signals/exness-scanner-status", {
        headers: { Authorization: "Bearer " + token, Accept: "application/json" },
        cache: "no-store"
      });
      const statusBody = await statusResponse.json().catch(() => ({}));
      if (statusResponse.ok) setScanner(statusBody);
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
        <div><h2 style={{ margin: "0 0 5px", fontSize: 20 }}>Live trading signals</h2><p style={{ ...muted, margin: 0 }}>Exness market data · EMA 9 + SMA 9 alignment · ATR 14 (Wilder RMA)</p></div>
        <button type="button" onClick={refresh} style={{ background: "#0ea5e9", color: "#04111d", border: 0, borderRadius: 10, padding: "10px 14px", fontWeight: 800 }}>Refresh</button>
      </div>
      {error && <p style={{ color: "#fda4af", fontSize: 13, marginBottom: 0 }}>{error}</p>}
      {scanner && <div style={{ marginTop: 14, borderTop: "1px solid #26384d", paddingTop: 12 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
          <strong style={{ fontSize: 13 }}>Market & scanner status</strong>
          <span style={muted}>Last scan: {scanner.last_scan_at ? new Date(scanner.last_scan_at).toLocaleString() : "Not recorded yet"}</span>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(145px,1fr))", gap: 8 }}>
          {(scanner.items || []).map(row => {
            const closed = row.status === "MARKET_CLOSED";
            const created = row.status === "SIGNAL_CREATED";
            const waiting = row.status === "WAITING_FOR_LIVE_QUOTE" || row.status === "WAITING_FOR_CANDLES";
            const color = closed ? "#94a3b8" : created ? "#34d399" : waiting ? "#fbbf24" : "#7dd3fc";
            return <div key={row.symbol} style={{ padding: 10, border: "1px solid #26384d", borderRadius: 10, background: "#0a1422" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 6, alignItems: "center" }}>
                <b style={{ fontSize: 13 }}>{row.symbol}</b>
                <span style={{ color, fontSize: 10, fontWeight: 850, textAlign: "right" }}>{row.status.replaceAll("_", " ")}</span>
              </div>
              <div style={{ ...muted, marginTop: 5 }}>{row.session === "OPEN_24_7" ? "24/7 market · accessible" : row.status === "MARKET_CLOSED" ? "Closed · quotes and candles paused" : row.accessible ? "Market open · accessible" : "Waiting for live quote"}</div>
            </div>;
          })}
        </div>
        <p style={{ ...muted, margin: "10px 0 0" }}>Weekend closure is estimated from the normal weekly session. Weekday holidays or missing broker ticks remain a quote/feed waiting status.</p>
      </div>}
    </div>
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      <button type="button" onClick={() => setView("active")} aria-pressed={view === "active"} style={{ background: view === "active" ? "#0ea5e9" : "#172538", color: view === "active" ? "#04111d" : "#cbd5e1", border: "1px solid #334155", borderRadius: 10, padding: "10px 14px", fontWeight: 800 }}>Active / Live ({activeItems.length})</button>
      <button type="button" onClick={() => setView("history")} aria-pressed={view === "history"} style={{ background: view === "history" ? "#0ea5e9" : "#172538", color: view === "history" ? "#04111d" : "#cbd5e1", border: "1px solid #334155", borderRadius: 10, padding: "10px 14px", fontWeight: 800 }}>History ({historyItems.length})</button>
    </div>
    {loading ? <div style={panel}>Loading signals…</div> : (view === "active" ? activeItems : historyItems).length ? (view === "active" ? activeItems : historyItems).map(item => <article key={item.id} style={{ ...panel, display: "grid", gap: 13 }}>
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
    </article>) : <div style={panel}>{view === "active" ? "No active signals. New eligible signals will appear here." : "No closed signals in history yet."}</div>}
  </section>;
}
