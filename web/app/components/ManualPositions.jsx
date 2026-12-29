"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

const card = { background: "linear-gradient(145deg,#111d2d,#0a1422)", border: "1px solid #2b4057", borderRadius: 16, padding: 16, minWidth: 0 };
const input = { width: "100%", boxSizing: "border-box", marginTop: 6, padding: 11, borderRadius: 9, border: "1px solid #34465d", background: "#081321", color: "#e5edf7" };
const primary = { padding: "11px 15px", border: 0, borderRadius: 9, background: "#38bdf8", color: "#04111d", fontWeight: 850, cursor: "pointer" };
const secondary = { ...primary, background: "#1c2c40", color: "#dbeafe", border: "1px solid #40536b" };
const muted = { color: "#94a3b8", fontSize: 12, lineHeight: 1.5 };

function defaultContractSize(symbol) {
  const code = String(symbol || "").toUpperCase();
  if (code.startsWith("XAU")) return 100;
  if (code.startsWith("XAG")) return 5000;
  if (/^(BTC|ETH|XRP|SOL|ADA|DOGE|LTC|BCH|DOT|AVAX|LINK|BNB)/.test(code)) return 1;
  if (/^[A-Z]{6}$/.test(code)) return 100000;
  return 1;
}
function quoteCurrency(symbol) {
  const code = String(symbol || "").toUpperCase().replace(/[^A-Z]/g, "");
  return code.length >= 6 ? code.slice(-3) : "QUOTE";
}
function profit(position, price) {
  if (!Number.isFinite(Number(price)) || Number(price) <= 0) return null;
  const sign = position.direction === "BUY" ? 1 : -1;
  const exit = position.status === "CLOSED" ? Number(position.close_price) : Number(price);
  return (exit - Number(position.entry_price)) * sign * Number(position.volume) * Number(position.contract_size);
}
function fmt(value, digits = 2) {
  return Number(value).toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export default function ManualPositions({ api, token }) {
  const [items, setItems] = useState([]);
  const [quotes, setQuotes] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [filter, setFilter] = useState("OPEN");
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({ symbol: "XAUUSD", direction: "BUY", position_type: "DEMO", entry_price: "", volume: "0.01", contract_size: "100", stop_loss: "", take_profit: "", notes: "" });

  const load = useCallback(async () => {
    if (!api || !token) return;
    try {
      const response = await fetch(api + "/v1/positions", { headers: { Authorization: "Bearer " + token, Accept: "application/json" }, cache: "no-store" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.detail || "Could not load manual positions.");
      setItems(Array.isArray(body.items) ? body.items : []);
      setError("");
    } catch (e) { setError(e.message || "Could not load positions."); }
    finally { setLoading(false); }
  }, [api, token]);

  useEffect(() => {
    load();
    const timer = setInterval(load, 10000);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    const symbols = [...new Set(items.filter(x => x.status === "OPEN").map(x => x.symbol))];
    if (!api || !token || !symbols.length) return;
    let active = true;
    const refresh = async () => {
      const results = await Promise.all(symbols.map(async symbol => {
        try {
          const response = await fetch(api + "/v1/market/exness/quote?symbol=" + encodeURIComponent(symbol), { headers: { Authorization: "Bearer " + token, Accept: "application/json" }, cache: "no-store" });
          const body = await response.json();
          if (!response.ok || !(Number(body.bid) > 0) || !(Number(body.ask) > 0)) throw new Error(body.detail || "Quote unavailable");
          return [symbol, body];
        } catch (e) { return [symbol, { error: e.message }]; }
      }));
      if (active) setQuotes(previous => ({ ...previous, ...Object.fromEntries(results) }));
    };
    refresh();
    const timer = setInterval(refresh, 2500);
    return () => { active = false; clearInterval(timer); };
  }, [api, token, items]);

  const totals = useMemo(() => {
    const open = {}, closed = {};
    let count = 0;
    for (const item of items) {
      const currency = quoteCurrency(item.symbol);
      if (item.status === "OPEN") {
        const q = quotes[item.symbol];
        const exit = q && (item.direction === "BUY" ? Number(q.bid) : Number(q.ask));
        const value = exit > 0 ? profit(item, exit) : null;
        if (value !== null) { open[currency] = (open[currency] || 0) + value; count += 1; }
      } else if (item.close_price) closed[currency] = (closed[currency] || 0) + (profit(item, item.close_price) || 0);
    }
    return { open, closed, count };
  }, [items, quotes]);

  function startNew() {
    setEditing(null);
    setForm({ symbol: "XAUUSD", direction: "BUY", position_type: "DEMO", entry_price: "", volume: "0.01", contract_size: "100", stop_loss: "", take_profit: "", notes: "" });
    setError(""); setMessage("");
  }
  function edit(item) {
    setEditing(item.id);
    setForm({ symbol: item.symbol, direction: item.direction, position_type: item.position_type || "MANUAL", entry_price: String(item.entry_price), volume: String(item.volume), contract_size: String(item.contract_size), stop_loss: item.stop_loss ? String(item.stop_loss) : "", take_profit: item.take_profit ? String(item.take_profit) : "", notes: item.notes || "" });
  }
  async function save(e) {
    e.preventDefault(); setSaving(true); setError(""); setMessage("");
    try {
      const payload = { symbol: form.symbol.trim().toUpperCase(), direction: form.direction, position_type: form.position_type, entry_price: Number(form.entry_price), volume: Number(form.volume), contract_size: Number(form.contract_size), stop_loss: form.stop_loss ? Number(form.stop_loss) : null, take_profit: form.take_profit ? Number(form.take_profit) : null, notes: form.notes };
      if (!payload.symbol || ![payload.entry_price, payload.volume, payload.contract_size].every(x => Number.isFinite(x) && x > 0)) throw new Error("Enter a valid symbol, entry price, volume and contract size.");
      if (payload.position_type === "DEMO" && payload.stop_loss == null && payload.take_profit == null) throw new Error("Add a stop loss or take profit to enable automatic demo closure.");
      if (payload.direction === "BUY" && ((payload.stop_loss != null && payload.stop_loss >= payload.entry_price) || (payload.take_profit != null && payload.take_profit <= payload.entry_price))) throw new Error("For BUY, stop loss must be below entry and take profit above entry.");
      if (payload.direction === "SELL" && ((payload.stop_loss != null && payload.stop_loss <= payload.entry_price) || (payload.take_profit != null && payload.take_profit >= payload.entry_price))) throw new Error("For SELL, stop loss must be above entry and take profit below entry.");
      const response = await fetch(api + (editing ? "/v1/positions/" + editing : "/v1/positions"), { method: editing ? "PATCH" : "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(payload) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.detail || "Could not save the position.");
      setEditing(null); startNew(); await load(); setMessage(editing ? "Position updated." : "Position saved.");
    } catch (e) { setError(e.message || "Could not save position."); }
    finally { setSaving(false); }
  }
  async function close(item) {
    const q = quotes[item.symbol];
    const price = q && (item.direction === "BUY" ? Number(q.bid) : Number(q.ask));
    if (!(price > 0)) { setError("A fresh Exness Bid/Ask quote is required before recording the close."); return; }
    if (!window.confirm("Record " + item.symbol + " as closed at " + fmt(price, 5) + "?")) return;
    setSaving(true); setError("");
    try {
      const response = await fetch(api + "/v1/positions/" + item.id + "/close", { method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify({ close_price: price }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.detail || "Could not close the position.");
      await load(); setMessage("Position closed and saved to history.");
    } catch (e) { setError(e.message || "Could not close position."); }
    finally { setSaving(false); }
  }
  async function remove(item) {
    if (!window.confirm("Delete this manually entered position record?")) return;
    setSaving(true); setError("");
    try {
      const response = await fetch(api + "/v1/positions/" + item.id, { method: "DELETE", headers: { Authorization: "Bearer " + token } });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.detail || "Could not delete the position.");
      await load(); setMessage("Position record deleted.");
    } catch (e) { setError(e.message || "Could not delete position."); }
    finally { setSaving(false); }
  }

  const shown = items.filter(x => x.status === filter);
  return <section style={{ display: "grid", gap: 14 }}>
    <div style={card}>
      <div style={{ color: "#7dd3fc", fontSize: 11, fontWeight: 900, letterSpacing: 2 }}>MANUAL POSITION JOURNAL</div>
      <h2 style={{ fontSize: 23, margin: "7px 0" }}>Positions & live P/L</h2>
      <p style={muted}>Demo positions are practice records monitored against live Exness quotes. They automatically close in this journal when Bid/Ask reaches SL or TP, then appear in History. This does not place, modify or close broker orders. Manual journal entries never auto-close.</p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 10, marginTop: 14 }}>
        <div><div style={muted}>OPEN P/L · GROSS</div>{Object.entries(totals.open).length ? Object.entries(totals.open).map(([currency, value]) => <b key={currency} style={{ display: "block", color: value >= 0 ? "#34d399" : "#fb7185", fontSize: 20 }}>{value >= 0 ? "+" : ""}{fmt(value)} {currency}</b>) : <b style={{ fontSize: 20 }}>—</b>}<div style={muted}>{totals.count} positions with fresh quotes</div></div>
        <div><div style={muted}>CLOSED P/L · GROSS</div>{Object.entries(totals.closed).length ? Object.entries(totals.closed).map(([currency, value]) => <b key={currency} style={{ display: "block", color: value >= 0 ? "#34d399" : "#fb7185", fontSize: 20 }}>{value >= 0 ? "+" : ""}{fmt(value)} {currency}</b>) : <b style={{ fontSize: 20 }}>—</b>}<div style={muted}>Historical results grouped by quote currency</div></div>
      </div>
    </div>
    {message && <div style={{ ...card, color: "#86efac" }}>{message}</div>}
    {error && <div style={{ ...card, color: "#fda4af", borderColor: "#9f1239" }}>{error}</div>}
    <form onSubmit={save} style={{ ...card, display: "grid", gap: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}><b>{editing ? "Edit open position" : "Add a manual position"}</b>{editing && <button type="button" style={secondary} onClick={startNew}>Cancel edit</button>}</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(145px,1fr))", gap: 10 }}>
        <label style={muted}>Instrument<input required value={form.symbol} onChange={e => setForm({ ...form, symbol: e.target.value, contract_size: String(defaultContractSize(e.target.value)) })} placeholder="XAUUSD" style={input}/></label>
        <label style={muted}>Direction<select value={form.direction} onChange={e => setForm({ ...form, direction: e.target.value })} style={input}><option>BUY</option><option>SELL</option></select></label>
        <label style={muted}>Position mode<select value={form.position_type} onChange={e => setForm({ ...form, position_type: e.target.value })} style={input}><option value="DEMO">Demo · auto close at SL/TP</option><option value="MANUAL">Manual journal · no auto close</option></select></label>
        <label style={muted}>Entry price<input required type="number" step="any" min="0" value={form.entry_price} onChange={e => setForm({ ...form, entry_price: e.target.value })} style={input}/></label>
        <label style={muted}>Volume (lots)<input required type="number" step="any" min="0.00000001" value={form.volume} onChange={e => setForm({ ...form, volume: e.target.value })} style={input}/></label>
        <label style={muted}>Contract size per lot<input required type="number" step="any" min="0.00000001" value={form.contract_size} onChange={e => setForm({ ...form, contract_size: e.target.value })} style={input}/></label>
        <label style={muted}>Stop loss (optional)<input type="number" step="any" min="0" value={form.stop_loss} onChange={e => setForm({ ...form, stop_loss: e.target.value })} style={input}/></label>
        <label style={muted}>Take profit (optional)<input type="number" step="any" min="0" value={form.take_profit} onChange={e => setForm({ ...form, take_profit: e.target.value })} style={input}/></label>
      </div>
      <label style={muted}>Notes<input value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} style={input}/></label>
      <button disabled={saving} style={{ ...primary, opacity: saving ? .6 : 1 }}>{saving ? "Saving…" : editing ? "Save position changes" : "Save open position"}</button>
      <p style={{ ...muted, margin: 0 }}>{form.position_type === "DEMO" ? "Demo auto-close uses Exness Bid for BUY exits and Ask for SELL exits. Monitoring runs on the API service while it is online; if the service or Exness feed is unavailable, automatic closure can be delayed. A gap may close beyond your SL/TP." : "Manual journal entries remain open until you record a close yourself."} Contract-size defaults are editable estimates. Verify each instrument's Exness contract specification before relying on P/L. Gross P/L excludes commission, swaps, financing and currency conversion.</p>
    </form>
    <div style={{ ...card, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
      <button type="button" style={filter === "OPEN" ? primary : secondary} onClick={() => setFilter("OPEN")}>Open ({items.filter(x => x.status === "OPEN").length})</button>
      <button type="button" style={filter === "CLOSED" ? primary : secondary} onClick={() => setFilter("CLOSED")}>History ({items.filter(x => x.status === "CLOSED").length})</button>
      <button type="button" style={secondary} onClick={load}>Refresh</button>
      <span style={{ ...muted, marginLeft: "auto" }}>{loading ? "Loading positions…" : "Auto refresh: 2.5s quotes · 10s position sync"}</span>
    </div>
    {shown.length ? shown.map(item => {
      const q = quotes[item.symbol];
      const livePrice = item.status === "OPEN" && q ? (item.direction === "BUY" ? Number(q.bid) : Number(q.ask)) : Number(item.close_price);
      const pnl = livePrice > 0 ? profit(item, livePrice) : null;
      const currency = quoteCurrency(item.symbol);
      return <article key={item.id} style={card}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
          <div><b style={{ fontSize: 18 }}>{item.symbol}</b><div style={muted}>{item.direction} · {item.volume} lots · contract {item.contract_size} · {item.status}</div></div>
          <b style={{ color: pnl === null ? "#fbbf24" : pnl >= 0 ? "#34d399" : "#fb7185", fontSize: 20 }}>{pnl === null ? "Waiting for quote" : (pnl >= 0 ? "+" : "") + fmt(pnl) + " " + currency}</b>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(110px,1fr))", gap: 10, marginTop: 13 }}>
          <div><div style={muted}>ENTRY</div><b>{fmt(item.entry_price, 5)}</b></div>
          <div><div style={muted}>{item.status === "OPEN" ? "LIVE EXIT" : "CLOSE PRICE"}</div><b>{livePrice > 0 ? fmt(livePrice, 5) : "—"}</b></div>
          <div><div style={muted}>STOP LOSS</div><b>{item.stop_loss ? fmt(item.stop_loss, 5) : "—"}</b></div>
          <div><div style={muted}>TAKE PROFIT</div><b>{item.take_profit ? fmt(item.take_profit, 5) : "—"}</b></div>
          <div><div style={muted}>MODE / EXIT</div><b>{item.position_type === "DEMO" ? "DEMO" : "MANUAL"}{item.close_reason ? " · " + item.close_reason.replaceAll("_", " ") : ""}</b></div>
          {item.status === "OPEN" && <div><div style={muted}>BID / ASK</div><b>{q && !q.error ? fmt(q.bid, 5) + " / " + fmt(q.ask, 5) : q?.error || "Waiting…"}</b></div>}
        </div>
        {item.notes && <p style={muted}>{item.notes}</p>}
        <div style={{ display: "flex", gap: 8, marginTop: 13, flexWrap: "wrap" }}>
          {item.status === "OPEN" && <><button type="button" style={secondary} onClick={() => edit(item)}>Edit</button><button type="button" style={primary} disabled={saving || !(livePrice > 0)} onClick={() => close(item)}>Close position now</button></>}
          <button type="button" style={{ ...secondary, color: "#fda4af" }} disabled={saving} onClick={() => remove(item)}>Delete record</button>
        </div>
        <div style={{ ...muted, marginTop: 8 }}>{item.status === "OPEN" ? q?.updated_at ? "Exness quote: " + new Date(q.updated_at).toLocaleTimeString() + (item.position_type === "DEMO" ? " · automatic SL/TP monitor active" : "") : q?.error || "Waiting for a quote" : "Closed " + (item.closed_at ? new Date(item.closed_at).toLocaleString() : "")}</div>
      </article>;
    }) : <div style={card}><b>{loading ? "Loading your position journal…" : filter === "OPEN" ? "No open positions yet" : "No closed positions yet"}</b><p style={muted}>Add a demo practice position or a manual journal entry. Demo SL/TP exits are recorded automatically; the journal does not place broker orders.</p></div>}
  </section>;
}
