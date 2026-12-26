"use client";

import { useMemo, useState } from "react";

const ui = {
  panel: { background: "linear-gradient(145deg,#101d2d,#091321)", border: "1px solid #263b52", borderRadius: 18, padding: "clamp(16px,3vw,24px)", boxShadow: "0 14px 36px rgba(0,0,0,.18)" },
  label: { display: "block", color: "#a9bbce", fontSize: 12, fontWeight: 750, letterSpacing: ".3px" },
  input: { width: "100%", boxSizing: "border-box", background: "#07111f", border: "1px solid #30465d", borderRadius: 11, padding: "13px 12px", color: "#e5edf7", marginTop: 7, outline: "none", minHeight: 46, fontSize: 14 },
  muted: { color: "#8fa4ba", fontSize: 12, lineHeight: 1.6 },
  metric: { background: "#081321", border: "1px solid #263b50", borderRadius: 13, padding: 13, minWidth: 0 }
};

function defaults(symbol, category) {
  if (category?.startsWith("Forex")) return { contract: 100000, step: symbol.endsWith("JPY") ? 0.01 : 0.0001, currency: symbol.slice(-3) };
  if (category === "Metals" || category === "Precious Metals") return { contract: symbol === "SILVER" || symbol === "XAGUSD" ? 5000 : 100, step: symbol === "SILVER" || symbol === "XAGUSD" ? 0.001 : 0.01, currency: symbol === "XAUEUR" ? "EUR" : "USD" };
  if (category === "Crypto") return { contract: 1, step: 0.01, currency: symbol.slice(-3) };
  return { contract: 1, step: 0.01, currency: "USD" };
}

export default function ProfitLossCalculator({ instruments = [] }) {
  const [symbol, setSymbol] = useState("EURUSD");
  const [direction, setDirection] = useState("LONG");
  const [entry, setEntry] = useState("");
  const [exit, setExit] = useState("");
  const [lots, setLots] = useState("0.10");
  const selected = instruments.find(x => x.symbol === symbol) || instruments[0] || { symbol: "EURUSD", category: "Forex majors" };
  const base = defaults(selected.symbol, selected.category);
  const [contract, setContract] = useState(String(base.contract));
  const [customStep, setCustomStep] = useState(String(base.step));
  const valid = Number(entry) > 0 && Number(exit) > 0 && Number(lots) > 0 && Number(contract) > 0 && Number(customStep) > 0;
  const result = useMemo(() => {
    if (!valid) return null;
    const delta = (Number(exit) - Number(entry)) * (direction === "LONG" ? 1 : -1);
    const amount = delta * Number(lots) * Number(contract);
    return { amount, ticks: delta / Number(customStep), delta };
  }, [entry, exit, lots, contract, customStep, direction, valid]);
  const money = n => new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
  const field = (label, value, onChange, hint) => <label style={ui.label}>{label}{hint && <span style={{ color: "#6f879f", fontWeight: 500 }}> · {hint}</span>}<input style={ui.input} type="number" inputMode="decimal" step="any" value={value} onChange={e => onChange(e.target.value)} placeholder="0.00" /></label>;
  const reset = () => { setEntry(""); setExit(""); setLots("0.10"); setDirection("LONG"); };
  return <section style={{ display: "grid", gap: 15 }}>
    <header style={{ ...ui.panel, background: "radial-gradient(ellipse at 90% 0%,rgba(14,165,233,.18),transparent 44%),linear-gradient(145deg,#101f32,#091321)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
        <div><div style={{ color: "#7dd3fc", fontSize: 10, fontWeight: 900, letterSpacing: 2 }}>TRADE PLANNER</div><h2 style={{ margin: "8px 0 5px", fontSize: "clamp(22px,4vw,29px)", letterSpacing: "-.5px" }}>Profit &amp; Loss Calculator</h2><p style={{ ...ui.muted, margin: 0, maxWidth: 560 }}>Plan a position and estimate its gross outcome before entering a trade.</p></div>
        <span style={{ border: "1px solid #31516a", borderRadius: 30, padding: "8px 11px", color: "#9bdcfb", fontSize: 10, fontWeight: 850, letterSpacing: 1 }}>DXB CALCULATOR</span>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 8, marginTop: 19 }}>
        {[["01","Instrument"],["02","Trade setup"],["03","Estimate"]].map(x => <div key={x[0]} style={{ background: "rgba(5,15,28,.65)", border: "1px solid #263b50", borderRadius: 10, padding: "10px 9px" }}><div style={{ color: "#38bdf8", fontSize: 10, fontWeight: 900 }}>{x[0]}</div><div style={{ color: "#d5e2ef", fontSize: 12, fontWeight: 750, marginTop: 4 }}>{x[1]}</div></div>)}
      </div>
    </header>
    <section style={ui.panel}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, marginBottom: 15 }}><div><div style={{ color: "#7dd3fc", fontSize: 10, fontWeight: 900, letterSpacing: 1.5 }}>01 · MARKET</div><h3 style={{ fontSize: 17, margin: "5px 0 0" }}>Choose instrument &amp; direction</h3></div><span style={{ color: "#8fa4ba", fontSize: 11 }}>Required</span></div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,220px),1fr))", gap: 12 }}>
        <label style={ui.label}>Instrument<select style={ui.input} value={symbol} onChange={e => { const next = instruments.find(x => x.symbol === e.target.value); setSymbol(e.target.value); const d = defaults(e.target.value, next?.category); setContract(String(d.contract)); setCustomStep(String(d.step)); }}>{instruments.map(x => <option key={x.symbol} value={x.symbol}>{x.symbol} · {x.category}</option>)}</select></label>
        <div><div style={ui.label}>Position side</div><div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 7 }}>{[["LONG","BUY / LONG","#34d399"],["SHORT","SELL / SHORT","#fb7185"]].map(([v,label,color]) => <button key={v} type="button" onClick={() => setDirection(v)} aria-pressed={direction === v} style={{ minHeight: 46, borderRadius: 11, border: "1px solid " + (direction === v ? color : "#30465d"), background: direction === v ? (v === "LONG" ? "rgba(16,185,129,.13)" : "rgba(244,63,94,.12)") : "#07111f", color: direction === v ? color : "#9aadc1", fontSize: 12, fontWeight: 900, cursor: "pointer" }}>{label}</button>)}</div></div>
      </div>
    </section>
    <section style={ui.panel}>
      <div style={{ color: "#7dd3fc", fontSize: 10, fontWeight: 900, letterSpacing: 1.5 }}>02 · TRADE DETAILS</div><h3 style={{ fontSize: 17, margin: "5px 0 15px" }}>Set entry, exit &amp; volume</h3>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,190px),1fr))", gap: 13 }}>
        {field("Entry price", entry, setEntry, "Opening price")}
        {field("Exit price", exit, setExit, "Closing price")}
        {field("Lot size", lots, setLots, "Position volume")}
      </div>
      <details style={{ marginTop: 16, borderTop: "1px solid #263b50", paddingTop: 13 }}>
        <summary style={{ cursor: "pointer", color: "#9ecce5", fontSize: 12, fontWeight: 800 }}>Advanced contract settings</summary>
        <p style={{ ...ui.muted, margin: "8px 0 12px" }}>Adjust these values to match the exact contract specification from your broker.</p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,190px),1fr))", gap: 12 }}>
          {field("Contract size", contract, setContract, "Units per 1.00 lot")}
          {field("Pip / point size", customStep, setCustomStep, "Price increment")}
        </div>
      </details>
    </section>
    <section style={{ ...ui.panel, borderColor: result ? (result.amount >= 0 ? "#17634f" : "#713b4a") : "#263b52", background: result ? (result.amount >= 0 ? "radial-gradient(ellipse at 90% 0%,rgba(16,185,129,.12),transparent 48%),#0b1925" : "radial-gradient(ellipse at 90% 0%,rgba(244,63,94,.12),transparent 48%),#1a121b") : "#0d1928" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}><div><div style={{ color: "#7dd3fc", fontSize: 10, fontWeight: 900, letterSpacing: 1.5 }}>03 · ESTIMATED RESULT</div><h3 style={{ fontSize: 17, margin: "5px 0 0" }}>Trade outcome</h3></div><button type="button" onClick={reset} style={{ background: "transparent", border: "1px solid #3a5067", color: "#a9bbce", borderRadius: 9, padding: "8px 11px", fontSize: 11, fontWeight: 800, cursor: "pointer" }}>Reset trade</button></div>
      {result ? <>
        <div style={{ marginTop: 17, padding: "17px 15px", background: "rgba(3,10,19,.55)", border: "1px solid #2b4054", borderRadius: 14 }}>
          <div style={{ color: "#9aadc1", fontSize: 10, fontWeight: 900, letterSpacing: 1.4 }}>ESTIMATED GROSS {result.amount >= 0 ? "PROFIT" : "LOSS"}</div>
          <div style={{ fontSize: "clamp(30px,6vw,43px)", lineHeight: 1.2, fontWeight: 900, letterSpacing: "-1px", color: result.amount >= 0 ? "#34d399" : "#fb7185", marginTop: 7, overflowWrap: "anywhere" }}>{result.amount >= 0 ? "+" : "−"}{money(Math.abs(result.amount))} <span style={{ fontSize: 15, letterSpacing: 0 }}>{base.currency}</span></div>
          <div style={{ color: result.amount >= 0 ? "#6ee7b7" : "#fda4af", fontSize: 11, fontWeight: 800, marginTop: 7 }}>{result.amount >= 0 ? "Favourable price movement" : "Adverse price movement"} · {direction === "LONG" ? "BUY" : "SELL"}</div>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(120px,1fr))", gap: 9, marginTop: 10 }}>
          <div style={ui.metric}><div style={ui.muted}>Price movement</div><b style={{ display: "block", marginTop: 5, fontSize: 15, overflowWrap: "anywhere" }}>{result.delta >= 0 ? "+" : ""}{result.delta.toFixed(6)}</b></div>
          <div style={ui.metric}><div style={ui.muted}>Pips / points</div><b style={{ display: "block", marginTop: 5, fontSize: 15 }}>{result.ticks >= 0 ? "+" : ""}{result.ticks.toFixed(1)}</b></div>
          <div style={ui.metric}><div style={ui.muted}>Position size</div><b style={{ display: "block", marginTop: 5, fontSize: 15, overflowWrap: "anywhere" }}>{money(Number(lots) * Number(contract))} <span style={{ fontSize: 10, color: "#8fa4ba" }}>units</span></b></div>
        </div>
      </> : <div style={{ marginTop: 15, padding: 18, border: "1px dashed #3b536b", borderRadius: 13, background: "#081321", color: "#91a6bb", fontSize: 13, lineHeight: 1.6 }}>Enter a valid entry price, exit price and lot size to see your estimated result here.</div>}
      <div style={{ marginTop: 14, paddingTop: 12, borderTop: "1px solid #2a3c50", ...ui.muted }}>Estimate only. The result uses contract size × lots × price movement (reversed for Short). It excludes spread, commission, swaps, slippage and account-currency conversion. Instrument defaults are illustrative; verify the contract specification with your broker.</div>
    </section>
  </section>;
}
