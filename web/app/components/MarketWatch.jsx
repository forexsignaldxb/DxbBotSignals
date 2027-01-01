"use client";

import { useEffect, useMemo, useState } from "react";

const CATEGORIES = ["All", "Forex", "Crypto", "Metals", "Commodities"];
const FIAT = new Set(["USD","EUR","GBP","JPY","CHF","CAD","AUD","NZD","CNY","CNH","HKD","SGD","AED","SAR","QAR","INR","MXN","ZAR","TRY","NOK","SEK","DKK","PLN","CZK","HUF","RUB","ILS","THB","KRW","TWD","BRL","CLP","COP","PEN","IDR","MYR","PHP","VND"]);
const CRYPTO = ["BTC","XBT","ETH","XRP","SOL","ADA","DOGE","LTC","BCH","DOT","AVAX","LINK","XLM","TRX","BNB","TON","SHIB","ETC","NEAR","ATOM","UNI","APT","FIL","ICP","SUI"];
const INDEX_PREFIXES = ["US30","US500","USTEC","NAS100","SPX500","UK100","DE30","DE40","GER40","FRA40","FR40","JP225","HK50","AUS200","EU50","STOXX50","CH20","ES35","IT40","SA40","DXY"];
const card = {background:"linear-gradient(145deg,rgba(17,27,43,.98),rgba(10,17,29,.98))",border:"1px solid #26384d",borderRadius:16,padding:16};
const muted = {color:"#94a3b8",fontSize:12};
function categoryFor(value) {
  const rawSymbol = String(value || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const symbol = rawSymbol.length > 6 ? rawSymbol.replace(/[MCRZ]$/, "") : rawSymbol;
  if (/^(XAU|XAG)(USD|EUR|GBP|AUD|CHF|JPY|CAD|NZD)/.test(symbol) || /^(GOLD|SILVER)/.test(symbol)) return "Metals";
  if (CRYPTO.some(base => ["USDT","USD","EUR","GBP","BTC","ETH"].some(quote => symbol.startsWith(base + quote)))) return "Crypto";
  if (/^(USOIL|UKOIL|XNG|NATGAS|BRENT|WTI|NGAS|GAS)/.test(symbol)) return "Commodities";
  if (INDEX_PREFIXES.some(prefix => symbol.startsWith(prefix))) return "Other";
  for (const base of FIAT) {
    for (const quote of FIAT) {
      if (base !== quote && symbol.startsWith(base + quote)) return "Forex";
    }
  }
  return "Other";
}
function precision(symbol) {
  const raw = String(symbol || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const clean = raw.length > 6 ? raw.replace(/[MCRZ]$/, "") : raw;
  if (clean.includes("JPY")) return 3;
  if (/XAU|XAG|BTC|ETH/.test(clean) || /^(US30|US500|USTEC|NAS100|SPX500|UK100|DE30|DE40|GER40|FRA40|FR40|JP225|HK50|AUS200|EU50|STOXX50|CH20|ES35|IT40|SA40|DXY|USOIL|UKOIL|XNG|NATGAS|BRENT|WTI|NGAS|GAS)/.test(clean)) return 2;
  return 5;
}
export default function MarketWatch({api,token,onOpenChart}) {
  const [snapshot,setSnapshot] = useState(null);
  const [catalogue,setCatalogue] = useState(null);
  const [loading,setLoading] = useState(false);
  const [catalogueLoading,setCatalogueLoading] = useState(false);
  const [error,setError] = useState("");
  const [catalogueError,setCatalogueError] = useState("");
  const [category,setCategory] = useState("All");
  const [search,setSearch] = useState("");
  useEffect(() => {
    if (!api || !token) return;
    let active = true;
    async function loadStatus() {
      setLoading(true);
      try {
        const response = await fetch(api + "/v1/market/exness/status", {headers:{Authorization:"Bearer " + token,Accept:"application/json"},cache:"no-store"});
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.detail || "Could not load the Exness market feed.");
        if (active) { setSnapshot(body); setError(""); }
      } catch (e) { if (active) setError(e.message || "Market feed unavailable."); }
      finally { if (active) setLoading(false); }
    }
    loadStatus();
    // Exness quotes arrive on the backend WebSocket; refresh the browser snapshot once per second.
    const timer = setInterval(loadStatus, 1000);
    return () => { active = false; clearInterval(timer); };
  },[api,token]);
  useEffect(() => {
    if (!api || !token) return;
    let active = true;
    async function loadCatalogue() {
      setCatalogueLoading(true);
      try {
        const response = await fetch(api + "/v1/market/exness/instruments", {headers:{Authorization:"Bearer " + token,Accept:"application/json"},cache:"no-store"});
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.detail || "Could not load your Exness account instrument list.");
        if (active) { setCatalogue(body); setCatalogueError(""); }
      } catch (e) { if (active) setCatalogueError(e.message || "Account instrument catalogue unavailable."); }
      finally { if (active) setCatalogueLoading(false); }
    }
    loadCatalogue();
    const timer = setInterval(loadCatalogue, 5 * 60 * 1000);
    return () => { active = false; clearInterval(timer); };
  },[api,token]);
  const quoteMap = useMemo(() => {
    const map = new Map();
    for (const item of snapshot?.quotes || []) map.set(String(item.symbol || "").toUpperCase(), item);
    return map;
  },[snapshot]);
  const rows = useMemo(() => (catalogue?.instruments || []).filter(item => item.tradable === true && item.market_data_supported === true && ["Forex","Crypto","Metals","Commodities"].includes(categoryFor(item.symbol))).map(item => {
    const symbol = String(item.symbol || "");
    const quote = quoteMap.get(symbol.toUpperCase()) || null;
    return {...item,category:categoryFor(symbol),quote};
  }),[catalogue,quoteMap]);
  const filtered = rows.filter(item => (category === "All" || item.category === category) &&
    (item.symbol.toLowerCase().includes(search.trim().toLowerCase()) || item.category.toLowerCase().includes(search.trim().toLowerCase())));
  const priority = {
    Forex: ["EURUSD", "USDJPY"],
    Crypto: ["BTCUSD", "ETHUSD", "SOLUSD"],
    Metals: ["XAUUSD", "GOLD", "XAGUSD", "SILVER"],
    Commodities: ["USOIL", "UKOIL", "BRENT", "WTI", "XNG", "NATGAS"]
  };
  const grouped = CATEGORIES.slice(1).map(name => {
    const items = filtered.filter(item => item.category === name);
    items.sort((a, b) => {
      const rank = priority[name] || [];
      const clean = value => String(value || "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/[MCRZ]$/, "");
      const ai = rank.indexOf(clean(a.symbol));
      const bi = rank.indexOf(clean(b.symbol));
      return (ai < 0 ? 999 : ai) - (bi < 0 ? 999 : bi) || a.symbol.localeCompare(b.symbol);
    });
    return {name, items};
  }).filter(group => group.items.length);
  const tradableCount = rows.length;
  const hasCatalogue = Boolean(catalogue);
  return <section style={{display:"grid",gap:14}}>
    <div style={card}>
      <div style={{display:"flex",justifyContent:"space-between",gap:12,alignItems:"center",flexWrap:"wrap"}}>
        <div><div style={{color:"#7dd3fc",fontSize:11,fontWeight:900,letterSpacing:2}}>EXNESS · ACCOUNT CATALOGUE</div><h2 style={{fontSize:24,margin:"7px 0"}}>Market Watch</h2><p style={{...muted,lineHeight:1.6,margin:0}}>Only Exness-tradable instruments supported by the read-only market-data API are shown. Browse Forex, Crypto, Metals and Commodities; major instruments are prioritized at the top of each category. Original broker symbols and suffixes are preserved; restricted stock symbols are excluded.</p></div>
        <div style={{border:"1px solid "+(snapshot?.connected?"#24543b":"#854d0e"),borderRadius:12,padding:"10px 14px",minWidth:110}}><div style={muted}>Price feed</div><b style={{color:snapshot?.connected?"#86efac":"#fbbf24"}}>{snapshot?.connected?(snapshot.websocket||"CONNECTED").toUpperCase()+" · "+(snapshot.fresh_quotes??0)+"/"+(snapshot.desired_subscription_count??snapshot.subscribed_count??0)+" LIVE":"WAITING"}</b></div>
      </div>
      <div style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:14}}>
        <span style={{...muted,border:"1px solid #334155",borderRadius:20,padding:"6px 10px"}}>{hasCatalogue?tradableCount: "—"} supported live-feed instruments</span>
        <span style={{...muted,border:"1px solid #334155",borderRadius:20,padding:"6px 10px"}}>{hasCatalogue?tradableCount:"—"} shown</span>
        <span style={{...muted,border:"1px solid #334155",borderRadius:20,padding:"6px 10px"}}>Live Exness ticks · 1-second display sync</span>
        <span style={{...muted,border:"1px solid #334155",borderRadius:20,padding:"6px 10px"}}>Catalogue refresh · 5 minutes</span>
      </div>
    </div>
    {error && <div style={{...card,borderColor:"#854d0e",color:"#fbbf24"}}>{error}</div>}
    {snapshot?.websocket_error && <div style={{...card,borderColor:"#854d0e",color:"#fbbf24"}}>Exness tick stream: {snapshot.websocket_error}</div>}
    {catalogueError && <div style={{...card,borderColor:"#854d0e",color:"#fbbf24"}}>Account catalogue: {catalogueError}</div>}
    {snapshot && !snapshot.connected && <div style={{...card,borderColor:"#854d0e",color:"#fbbf24"}}>Exness price feed is not connected: {snapshot.message || snapshot.status || "Waiting for account access."} The account instrument list may still be available.</div>}
    <div style={card}>
      <div style={{display:"grid",gridTemplateColumns:"minmax(0,1fr) auto",gap:10,marginBottom:12}}>
        <input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search any account instrument" aria-label="Search account instruments" style={{width:"100%",minWidth:0,background:"#08111f",border:"1px solid #34465d",borderRadius:10,padding:12,color:"#e5e7eb"}}/>
        <button type="button" onClick={()=>{setCategory("All");setSearch("");}} style={{border:"1px solid #34465d",background:"#172538",color:"#dbeafe",borderRadius:10,padding:"0 12px"}}>Clear</button>
      </div>
      <div style={{display:"flex",gap:7,flexWrap:"wrap",marginBottom:14}}>{CATEGORIES.map(name=><button key={name} type="button" onClick={()=>setCategory(name)} aria-pressed={category===name} style={{border:"1px solid "+(category===name?"#0ea5e9":"#34465d"),background:category===name?"rgba(14,165,233,.18)":"#0b1727",color:category===name?"#bae6fd":"#aab8c9",borderRadius:20,padding:"8px 12px",fontSize:12,fontWeight:750}}>{name}</button>)}</div>
      {catalogueLoading && !hasCatalogue ? <p style={muted}>Loading your Exness account instruments…</p> : filtered.length ? <div style={{display:"grid",gap:8}}>
        {grouped.map(group=><div key={group.name}><h3 style={{fontSize:13,color:"#7dd3fc",margin:"12px 0 8px"}}>{group.name} · {group.items.length}</h3><div style={{display:"grid",gap:7}}>
          {group.items.map(item=>{const quote=item.quote;const bid=Number(quote?.bid),ask=Number(quote?.ask);const fresh=Boolean(quote?.fresh_within_15_seconds);return <div key={item.symbol} style={{display:"grid",gridTemplateColumns:"minmax(90px,1fr) repeat(2,minmax(75px,1fr)) auto",gap:8,alignItems:"center",padding:11,border:"1px solid #26384d",borderRadius:11,background:"#0b1524"}}>
            <div><b style={{fontSize:14}}>{item.symbol}</b><div style={{...muted,fontSize:10}}>Tradable</div></div>
            <div><div style={{...muted,fontSize:10}}>BID</div><b style={{color:bid>0?"#fb7185":"#64748b",fontVariantNumeric:"tabular-nums"}}>{bid>0?bid.toFixed(precision(item.symbol)):"—"}</b></div>
            <div><div style={{...muted,fontSize:10}}>ASK</div><b style={{color:ask>=bid&&ask>0?"#34d399":"#64748b",fontVariantNumeric:"tabular-nums"}}>{ask>=bid&&ask>0?ask.toFixed(precision(item.symbol)):"—"}</b></div>
            <div style={{textAlign:"right"}}><span style={{fontSize:10,color:fresh?"#86efac":"#fbbf24"}}>{fresh?"LIVE":quote?"STALE":"NO QUOTE"}</span><button type="button" onClick={()=>onOpenChart?.(item.symbol)} style={{display:"block",marginTop:5,border:"1px solid #25627e",borderRadius:8,padding:"6px 9px",background:"#10263a",color:"#bae6fd",fontSize:11,fontWeight:750}}>Chart</button></div>
          </div>;})}
        </div></div>)}
      </div> : <p style={muted}>{hasCatalogue?"No account instruments match this filter.":catalogueLoading?"Loading account instruments…":"No verified Exness account catalogue is available yet. Check the Trading API connection and read-only permissions."}</p>}
    </div>
    <div style={{...card,borderColor:"#34465d"}}>
      <b style={{fontSize:13}}>Category ordering and prices</b>
      <p style={{...muted,lineHeight:1.6,marginBottom:0}}>The list comes from your Exness account instrument endpoint and is filtered to instruments supported by the Trading API market-data scope (forex, metals, commodities and supported crypto). The API restricts stocks. All eligible instruments are subscribed together to the Exness tick stream; Bid/Ask appears only after a real tick arrives. The backend receives Exness ticks over its persistent WebSocket stream; the page syncs the latest tick snapshot once per second. A row is marked LIVE only while its last tick is no more than 15 seconds old, so an inactive or closed market is not presented as actively ticking.</p>
    </div>
  </section>;
}
