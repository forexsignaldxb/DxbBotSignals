"use client";

import { useEffect, useMemo, useState } from "react";

const CRYPTO_BASES = ["BTC","XBT","ETH","XRP","SOL","ADA","DOGE","LTC","BCH","DOT","AVAX","LINK","XLM","TRX","BNB","TON","SHIB","ETC","NEAR","ATOM","UNI","APT","FIL","ICP","SUI"];
const FIAT = new Set(["USD","EUR","GBP","JPY","CHF","CAD","AUD","NZD","CNY","HKD","SGD","AED","SAR","INR","MXN","ZAR","TRY","NOK","SEK","DKK","PLN","CZK","HUF"]);
const categories = ["All","Forex","Commodities","Metals","Crypto","Stocks"];
const card = {background:"linear-gradient(145deg,rgba(17,27,43,.98),rgba(10,17,29,.98))",border:"1px solid #26384d",borderRadius:16,padding:16};
const muted = {color:"#94a3b8",fontSize:12};
function categoryFor(symbol) {
  if (symbol === "XAUUSD" || symbol === "XAGUSD") return "Metals";
  if (CRYPTO_BASES.some(base => ["USD","USDT","EUR","GBP","BTC","ETH"].some(quote => symbol === base + quote))) return "Crypto";
  if (symbol.length === 6 && FIAT.has(symbol.slice(0,3)) && FIAT.has(symbol.slice(3))) return "Forex";
  return "Unclassified";
}
function precision(symbol) {
  if (symbol.includes("JPY")) return 3;
  if (symbol === "XAUUSD" || symbol === "XAGUSD" || /BTC|ETH/.test(symbol)) return 2;
  return 5;
}
export default function MarketWatch({api,token,onOpenChart}) {
  const [snapshot,setSnapshot] = useState(null);
  const [loading,setLoading] = useState(false);
  const [error,setError] = useState("");
  const [category,setCategory] = useState("All");
  const [search,setSearch] = useState("");
  useEffect(() => {
    if (!api || !token) return;
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const response = await fetch(api + "/v1/market/exness/status", {headers:{Authorization:"Bearer " + token,Accept:"application/json"},cache:"no-store"});
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.detail || "Could not load the Exness market feed.");
        if (active) { setSnapshot(body); setError(""); }
      } catch (e) { if (active) setError(e.message || "Market feed unavailable."); }
      finally { if (active) setLoading(false); }
    }
    load();
    const timer = setInterval(load, 15000);
    return () => { active = false; clearInterval(timer); };
  },[api,token]);
  const rows = useMemo(() => (snapshot?.quotes || []).map(item => ({...item,category:categoryFor(item.symbol)})),[snapshot]);
  const filtered = rows.filter(item => (category === "All" || item.category === category) && item.symbol.toLowerCase().includes(search.trim().toLowerCase()));
  const grouped = categories.slice(1).map(name => ({name,items:filtered.filter(item => item.category === name)})).filter(group => group.items.length);
  const supportedCount = rows.length;
  return <section style={{display:"grid",gap:14}}>
    <div style={card}>
      <div style={{display:"flex",justifyContent:"space-between",gap:12,alignItems:"center",flexWrap:"wrap"}}>
        <div><div style={{color:"#7dd3fc",fontSize:11,fontWeight:900,letterSpacing:2}}>EXNESS · READ-ONLY FEED</div><h2 style={{fontSize:24,margin:"7px 0"}}>Market Watch</h2><p style={{...muted,lineHeight:1.6,margin:0}}>Live instruments currently subscribed by the Exness market feed. This is not yet a complete account instrument catalogue.</p></div>
        <div style={{border:"1px solid #24543b",borderRadius:12,padding:"10px 14px",minWidth:110}}><div style={muted}>Feed status</div><b style={{color:snapshot?.connected?"#86efac":"#fbbf24"}}>{snapshot?.connected?(snapshot.websocket||"CONNECTED").toUpperCase():"WAITING"}</b></div>
      </div>
      <div style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:14}}>
        <span style={{...muted,border:"1px solid #334155",borderRadius:20,padding:"6px 10px"}}>{supportedCount} subscribed symbols</span>
        <span style={{...muted,border:"1px solid #334155",borderRadius:20,padding:"6px 10px"}}>Refresh · 15 seconds</span>
        <span style={{...muted,border:"1px solid #334155",borderRadius:20,padding:"6px 10px"}}>Owner only · No orders</span>
      </div>
    </div>
    {error && <div style={{...card,borderColor:"#854d0e",color:"#fbbf24"}}>{error}</div>}
    {snapshot && !snapshot.connected && <div style={{...card,borderColor:"#854d0e",color:"#fbbf24"}}>Exness is not connected: {snapshot.message || snapshot.status || "Waiting for account access."} Open Settings → Exness connection for diagnostics.</div>}
    <div style={card}>
      <div style={{display:"grid",gridTemplateColumns:"minmax(0,1fr) auto",gap:10,marginBottom:12}}>
        <input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search subscribed symbols" aria-label="Search subscribed symbols" style={{width:"100%",minWidth:0,background:"#08111f",border:"1px solid #34465d",borderRadius:10,padding:12,color:"#e5e7eb"}}/>
        <button type="button" onClick={()=>setCategory("All")} style={{border:"1px solid #34465d",background:"#172538",color:"#dbeafe",borderRadius:10,padding:"0 12px"}}>Clear</button>
      </div>
      <div style={{display:"flex",gap:7,flexWrap:"wrap",marginBottom:14}}>{categories.map(name=><button key={name} type="button" onClick={()=>setCategory(name)} aria-pressed={category===name} style={{border:"1px solid "+(category===name?"#0ea5e9":"#34465d"),background:category===name?"rgba(14,165,233,.18)":"#0b1727",color:category===name?"#bae6fd":"#aab8c9",borderRadius:20,padding:"8px 12px",fontSize:12,fontWeight:750}}>{name}</button>)}</div>
      {loading && !snapshot ? <p style={muted}>Loading Exness subscriptions…</p> : filtered.length ? <div style={{display:"grid",gap:8}}>
        {grouped.map(group=><div key={group.name}><h3 style={{fontSize:13,color:"#7dd3fc",margin:"12px 0 8px"}}>{group.name} · {group.items.length}</h3><div style={{display:"grid",gap:7}}>
          {group.items.map(item=>{const fresh=item.fresh_within_120_seconds;const bid=Number(item.bid),ask=Number(item.ask);return <div key={item.symbol} style={{display:"grid",gridTemplateColumns:"minmax(90px,1fr) repeat(2,minmax(90px,1fr)) auto",gap:8,alignItems:"center",padding:11,border:"1px solid #26384d",borderRadius:11,background:"#0b1524"}}>
            <div><b style={{fontSize:14}}>{item.symbol}</b><div style={{...muted,fontSize:10}}>{item.subscribed?"Subscribed":"Cached quote"}</div></div>
            <div><div style={{...muted,fontSize:10}}>BID</div><b style={{color:"#fb7185",fontVariantNumeric:"tabular-nums"}}>{bid>0?bid.toFixed(precision(item.symbol)):"—"}</b></div>
            <div><div style={{...muted,fontSize:10}}>ASK</div><b style={{color:"#34d399",fontVariantNumeric:"tabular-nums"}}>{ask>=bid&&ask>0?ask.toFixed(precision(item.symbol)):"—"}</b></div>
            <div style={{textAlign:"right"}}><span style={{fontSize:10,color:fresh?"#86efac":"#fbbf24"}}>{fresh?"LIVE":"STALE"}</span><button type="button" onClick={()=>onOpenChart?.(item.symbol)} style={{display:"block",marginTop:5,border:"1px solid #25627e",borderRadius:8,padding:"6px 9px",background:"#10263a",color:"#bae6fd",fontSize:11,fontWeight:750}}>Chart</button></div>
          </div>;})}
        </div></div>)}
      </div> : <p style={muted}>{snapshot?.connected?"No subscribed Exness instruments match this filter.":"No live Exness subscriptions are currently available."}</p>}
    </div>
    <div style={{...card,borderColor:"#34465d"}}>
      <b style={{fontSize:13}}>Instrument coverage</b>
      <p style={{...muted,lineHeight:1.6,marginBottom:0}}>Forex, metals and crypto are displayed only when present in the current Exness subscription snapshot. Commodities and stocks will appear here only after a verified Exness account catalogue or separately configured data source is available. No symbols or prices are invented.</p>
    </div>
  </section>;
}
