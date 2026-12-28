"use client";

import { useState } from "react";

const panel = { background: "linear-gradient(145deg,rgba(17,27,43,.98),rgba(10,17,29,.98))", border: "1px solid #26384d", borderRadius: 16, padding: 16 };
const muted = { color: "#94a3b8", fontSize: 12 };
const field = { display: "block", width: "100%", marginTop: 6, padding: 11, borderRadius: 9, border: "1px solid #33465c", background: "#081321", color: "#e5edf7" };
const number = value => Number.isFinite(Number(value)) ? Number(value).toFixed(6).replace(/0+$/, "").replace(/\\.$/, "") : "—";

export default function ScalpTradePanel({ api, token }) {
  const [symbols, setSymbols] = useState("XAUUSD, EURUSD, GBPUSD, BTCUSD, ETHUSD");
  const [targetMode, setTargetMode] = useState("price_move");
  const [targetAmount, setTargetAmount] = useState("5");
  const [lots, setLots] = useState("");
  const [contractSize, setContractSize] = useState("");
  const [results, setResults] = useState([]);
  const [warning, setWarning] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function preview() {
    if (!api || !token) { setError("Owner API connection is not configured."); return; }
    const selected = [...new Set(symbols.split(",").map(x => x.trim().toUpperCase()).filter(Boolean))];
    if (!selected.length || selected.length > 12) { setError("Enter between 1 and 12 comma-separated instruments."); return; }
    if (targetMode === "cash_profit" && (!(Number(lots) > 0) || !(Number(contractSize) > 0))) {
      setError("Enter a valid lot size and verified Exness contract size for monetary-profit mode."); return;
    }
    setBusy(true); setError(""); setWarning(""); setResults([]);
    try {
      const response = await fetch(api + "/v1/admin/scalp/preview", {
        method: "POST",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          symbols: selected, target_mode: targetMode, target_amount: Number(targetAmount),
          lots: targetMode === "cash_profit" ? Number(lots) : null,
          contract_size: targetMode === "cash_profit" ? Number(contractSize) : null
        }),
        cache: "no-store"
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.detail || "Precision Reversal preview request failed.");
      setResults(Array.isArray(body.results) ? body.results : []);
      setWarning(body.warning || "Preview only. No signals are published.");
    } catch (e) {
      setError(e?.message || "Precision Reversal preview is temporarily unavailable.");
    } finally { setBusy(false); }
  }

  return <section style={{ display: "grid", gap: 14 }}>
    <div style={panel}>
      <div style={{ color: "#7dd3fc", fontSize: 11, fontWeight: 900, letterSpacing: 2 }}>EXPERIMENTAL · OWNER ONLY</div>
      <h2 style={{ margin: "7px 0", fontSize: 22 }}>DXB Precision Reversal</h2>
      <p style={{ ...muted, lineHeight: 1.65 }}>Selective M5 setup: confirmed liquidity sweep and reclaim, strong rejection wick, a subsequent M5 structure break, RSI momentum and non-opposing H1 context. It may return no trade for long periods. The 90% win-rate target is unverified and not guaranteed.</p>
      <label style={muted}>Instruments (comma-separated)
        <input style={field} value={symbols} onChange={e => setSymbols(e.target.value)} placeholder="XAUUSD, EURUSD, BTCUSD" />
      </label>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(145px,1fr))", gap: 10, marginTop: 12 }}>
        <label style={muted}>Target calculation
          <select style={field} value={targetMode} onChange={e => setTargetMode(e.target.value)}>
            <option value="price_move">A · Price movement</option>
            <option value="cash_profit">B · Monetary profit</option>
          </select>
        </label>
        <label style={muted}>Target amount
          <select style={field} value={targetAmount} onChange={e => setTargetAmount(e.target.value)}>
            <option value="5">$5</option><option value="10">$10</option>
          </select>
        </label>
      </div>
      {targetMode === "cash_profit" && <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(145px,1fr))", gap: 10, marginTop: 10 }}>
        <label style={muted}>Position size (lots)<input style={field} type="number" min="0.0001" step="any" value={lots} onChange={e => setLots(e.target.value)} placeholder="Enter lots" /></label>
        <label style={muted}>Contract size (units per lot)<input style={field} type="number" min="0.0001" step="any" value={contractSize} onChange={e => setContractSize(e.target.value)} placeholder="Verified Exness value" /></label>
        <p style={{ ...muted, gridColumn: "1 / -1", lineHeight: 1.5, margin: 0 }}>Enter the exact Exness contract size. This simplified calculation excludes currency conversion, spread, commission and swap, so it is not a guaranteed cash P/L.</p>
      </div>}
      <button type="button" disabled={busy} onClick={preview} style={{ marginTop: 14, width: "100%", border: 0, borderRadius: 10, padding: 13, background: "#0ea5e9", color: "#04111d", fontWeight: 900, cursor: busy ? "wait" : "pointer", opacity: busy ? .65 : 1 }}>{busy ? "Checking completed Exness candles…" : "Check precision setups"}</button>
      {error && <p style={{ color: "#fda4af", fontSize: 13 }}>{error}</p>}
    </div>
    {warning && <div style={{ ...panel, borderColor: "#854d0e", color: "#fcd34d", fontSize: 12, lineHeight: 1.6 }}>{warning}</div>}
    {results.map(item => <article key={item.symbol} style={{ ...panel, display: "grid", gap: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center" }}>
        <strong style={{ fontSize: 17 }}>{item.symbol}</strong>
        <strong style={{ color: item.candidate ? (item.direction === "BUY" ? "#34d399" : "#fb7185") : "#fbbf24" }}>{item.candidate ? item.direction + " CANDIDATE" : "NO TRADE"}</strong>
      </div>
      {item.candidate ? <>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(115px,1fr))", gap: 10 }}>
          <div><div style={muted}>ENTRY REFERENCE</div><b>{number(item.entry_reference)}</b></div>
          <div><div style={muted}>STOP LOSS</div><b style={{ color: "#fb7185" }}>{number(item.stop_loss)}</b></div>
          <div><div style={muted}>TAKE PROFIT</div><b style={{ color: "#34d399" }}>{number(item.take_profit)}</b></div>
          <div><div style={muted}>RISK / REWARD</div><b>{item.risk_reward}:1</b></div>
        </div>
        <div style={muted}>Sweep + rejection + M5 structure shift · RSI {item.rsi14} · H1 {item.h1_context} · {item.market_data_source}</div>
      </> : <div style={{ ...muted, lineHeight: 1.5 }}>{String(item.reason || "No confirmed setup").replaceAll("_", " ")}{item.detail ? ": " + item.detail : ""}</div>}
    </article>)}
  </section>;
}
