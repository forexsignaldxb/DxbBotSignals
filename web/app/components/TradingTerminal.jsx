"use client";

import { useEffect, useMemo, useState } from "react";
import MarketChart from "./MarketChart";
import MarketWatch from "./MarketWatch";
import ManualPositions from "./ManualPositions";
import ExnessSignalFeed from "./ExnessSignalFeed";
import ProfitLossCalculator from "./ProfitLossCalculator";

const TF = ["M1","M5","M15","M30","H1","H4","D1"];
const C = {panel:"#0c1420",panel2:"#101b2a",line:"#263548",muted:"#91a1b5",gold:"#e7bd62",green:"#43d49a",red:"#f17d87"};
const money = n => Number.isFinite(Number(n)) ? Number(n).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2}) : "—";

export default function TradingTerminal({api,token,instruments=[]}) {
  const [view,setView]=useState("terminal");
  const [symbol,setSymbol]=useState(instruments[0]?.symbol||"XAUUSD");
  const [timeframe,setTimeframe]=useState("M15");
  const [search,setSearch]=useState("");
  const [category,setCategory]=useState("All");
  const [quote,setQuote]=useState(null);
  const [quoteError,setQuoteError]=useState("");
  const [positions,setPositions]=useState([]);
  const [positionError,setPositionError]=useState("");
  const [lastRefresh,setLastRefresh]=useState(null);
  const selected=instruments.find(x=>x.symbol===symbol)||instruments[0]||null;
  const filtered=useMemo(()=>instruments.filter(x=>(category==="All"||x.category===category)&&((x.symbol||"").toLowerCase().includes(search.toLowerCase())||(x.display_name||"").toLowerCase().includes(search.toLowerCase()))),[instruments,category,search]);
  const categories=useMemo(()=>["All",...new Set(instruments.map(x=>x.category).filter(Boolean))],[instruments]);

  useEffect(()=>{
    if(instruments.length&&!instruments.some(x=>x.symbol===symbol))setSymbol(instruments[0].symbol);
  },[instruments,symbol]);

  useEffect(()=>{
    if(!symbol||!api||!token)return;
    let active=true;
    setQuote(null);setQuoteError("");
    const load=async()=>{
      try{
        const r=await fetch(api+"/v1/market/exness/quote?symbol="+encodeURIComponent(symbol),{headers:{Authorization:"Bearer "+token,Accept:"application/json"},cache:"no-store"});
        const d=await r.json().catch(()=>({}));
        if(!r.ok||!(Number(d.bid)>0)||!(Number(d.ask)>=Number(d.bid)))throw new Error(d.detail||"Waiting for a valid Exness quote.");
        if(active){setQuote(d);setQuoteError("");setLastRefresh(new Date());}
      }catch(e){if(active)setQuoteError(e.message||"Quote unavailable.");}
    };
    load();const timer=setInterval(load,2500);
    return()=>{active=false;clearInterval(timer);};
  },[api,token,symbol]);

  useEffect(()=>{
    if(!api||!token)return;
    let active=true;
    const load=async()=>{
      try{
        const r=await fetch(api+"/v1/positions",{headers:{Authorization:"Bearer "+token,Accept:"application/json"},cache:"no-store"});
        const d=await r.json().catch(()=>({}));
        if(!r.ok)throw new Error(d.detail||"Could not load position summary.");
        if(active){setPositions(Array.isArray(d.items)?d.items:[]);setPositionError("");}
      }catch(e){if(active)setPositionError(e.message||"Positions unavailable.");}
    };
    load();const timer=setInterval(load,10000);
    return()=>{active=false;clearInterval(timer);};
  },[api,token]);

  const openCount=positions.filter(x=>x.status==="OPEN").length;
  const closedCount=positions.filter(x=>x.status!=="OPEN").length;
  const openByCurrency=useMemo(()=>{
    const totals={};
    for(const p of positions.filter(x=>x.status==="OPEN")){
      const c=String(p.symbol||"").slice(-3)||"QUOTE";
      if(!totals[c])totals[c]={count:0,notional:0};
      totals[c].count++;
      totals[c].notional+=Number(p.volume||0)*Number(p.contract_size||0)*Number(p.entry_price||0);
    }
    return Object.entries(totals);
  },[positions]);

  const button=(id,label)=> <button type="button" key={id} onClick={()=>setView(id)} aria-current={view===id?"page":undefined} className={"terminal-nav-item"+(view===id?" active":"")}>{label}</button>;
  const stat=(label,value,sub)=> <div className="terminal-stat"><span>{label}</span><b>{value}</b><small>{sub}</small></div>;

  return <section className="dxb-pro-terminal">
    <style jsx>{`
      .dxb-pro-terminal{color:#e7edf5;display:grid;gap:13px;min-width:0}
      .terminal-top{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding:15px 17px;border:1px solid #2c3542;border-radius:13px;background:linear-gradient(120deg,#121923,#0a111a)}
      .terminal-brand{display:flex;align-items:center;gap:11px}.terminal-mark{width:37px;height:37px;display:grid;place-items:center;border-radius:10px;background:linear-gradient(140deg,#f2d27a,#a87925);color:#17130a;font-weight:1000}
      .terminal-kicker{font-size:9px;letter-spacing:1.8px;color:#d7b65e;font-weight:900}.terminal-title{font-size:19px;font-weight:850;margin-top:3px}
      .terminal-live{display:flex;align-items:center;gap:7px;border:1px solid #185c43;background:#0b251c;color:#78e7b2;padding:7px 10px;border-radius:20px;font-size:10px;font-weight:900;letter-spacing:.7px}
      .terminal-live i{width:7px;height:7px;border-radius:50%;background:#43d49a;box-shadow:0 0 10px #43d49a}
      .terminal-nav{display:flex;gap:6px;overflow-x:auto;padding:6px;border:1px solid #252e3b;border-radius:12px;background:#080e16;scrollbar-width:thin}
      .terminal-nav-item{flex:0 0 auto;border:1px solid transparent;border-radius:8px;padding:10px 13px;background:transparent;color:#9ba9bb;font-size:12px;font-weight:750}
      .terminal-nav-item.active{border-color:#6f5524;background:linear-gradient(135deg,#2a2417,#14221d);color:#f3d27c}
      .terminal-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:9px}
      .terminal-stat{padding:13px;border:1px solid #263548;border-radius:11px;background:linear-gradient(145deg,#101b29,#0a121d);min-width:0}
      .terminal-stat span,.terminal-stat small{display:block;color:#91a1b5;font-size:10px}.terminal-stat b{display:block;margin:7px 0 4px;font-size:20px;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}.terminal-stat small{font-size:9px}
      .terminal-grid{display:grid;grid-template-columns:205px minmax(0,1fr) 235px;gap:10px;align-items:start}
      .terminal-card{min-width:0;border:1px solid #263548;border-radius:12px;background:linear-gradient(180deg,#0e1723,#080f18);padding:12px}
      .terminal-card-title{font-size:10px;letter-spacing:1.2px;font-weight:900;color:#d8c48e;margin:2px 0 11px;display:flex;justify-content:space-between;align-items:center}
      .terminal-search,.terminal-select{width:100%;min-width:0;padding:10px;border-radius:8px;border:1px solid #304056;background:#080f19;color:#e5edf5;font-size:12px}
      .terminal-list{display:grid;gap:4px;max-height:620px;overflow:auto;margin-top:8px}
      .terminal-market{display:flex;justify-content:space-between;align-items:center;gap:7px;text-align:left;padding:9px 8px;border:1px solid transparent;border-radius:8px;background:transparent;color:#d5deea}
      .terminal-market.active{background:#17261f;border-color:#28674b}.terminal-market b{display:block;font-size:12px}.terminal-market small{display:block;color:#8190a3;font-size:9px;margin-top:3px}
      .terminal-chart-head{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px}
      .terminal-chart-head h2{font-size:22px;margin:4px 0}.terminal-chart-head p{font-size:10px;color:#91a1b5;margin:0}
      .terminal-tf{display:flex;gap:4px;flex-wrap:wrap}.terminal-tf button{padding:7px 9px;border:1px solid #344154;border-radius:7px;background:#0b1420;color:#9aaabe;font-size:10px;font-weight:800}.terminal-tf button.active{border-color:#9c782f;background:#2a2417;color:#f4d57e}
      .terminal-price-grid{display:grid;grid-template-columns:1fr 1fr;gap:7px;margin:10px 0}
      .terminal-price{padding:10px;border-radius:9px;background:#0a111b;border:1px solid #283648}.terminal-price span{display:block;color:#91a1b5;font-size:9px;letter-spacing:1px}.terminal-price b{display:block;font-size:17px;margin-top:4px;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
      .terminal-tool{display:block;width:100%;text-align:left;padding:10px;margin-top:6px;border:1px solid #2d3949;border-radius:8px;background:#111b28;color:#d9e1ec;font-size:11px;font-weight:750}
      .terminal-note{font-size:10px;color:#8392a5;line-height:1.6;margin:10px 0 0}
      .terminal-overview{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(240px,1fr);gap:11px}
      .terminal-table{width:100%;border-collapse:collapse;font-size:11px}.terminal-table th,.terminal-table td{text-align:left;padding:9px 7px;border-bottom:1px solid #202c3b}.terminal-table th{color:#8292a5;font-size:9px;letter-spacing:.7px}
      @media(max-width:1120px){.terminal-grid{grid-template-columns:185px minmax(0,1fr)}.terminal-inspector{grid-column:1/-1;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}}
      @media(max-width:760px){.terminal-stats{grid-template-columns:repeat(2,minmax(0,1fr))}.terminal-grid{grid-template-columns:minmax(0,1fr)}.terminal-inspector{grid-column:auto;display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}.terminal-list{max-height:230px;grid-template-columns:repeat(2,minmax(0,1fr))}.terminal-overview{grid-template-columns:minmax(0,1fr)}}
      @media(max-width:430px){.terminal-inspector{grid-template-columns:minmax(0,1fr)}.terminal-title{font-size:16px}.terminal-stat b{font-size:17px}.terminal-price b{font-size:14px}}
    `}</style>

    <header className="terminal-top">
      <div className="terminal-brand"><span className="terminal-mark">DX</span><div><div className="terminal-kicker">DXB PRIVATE WORKSTATION</div><div className="terminal-title">Trading Terminal</div></div></div>
      <span className="terminal-live"><i/> EXNESS MARKET FEED</span>
    </header>
    <nav className="terminal-nav" aria-label="Trading terminal sections">
      {button("terminal","Trading desk")}{button("overview","Overview")}{button("markets","Market watch")}{button("positions","Positions")}{button("signals","Signals")}{button("calculator","Trade calculator")}
    </nav>

    {view==="overview"&&<>
      <div className="terminal-stats">
        {stat("TRADABLE MARKETS",instruments.length,"Exness account catalogue")}
        {stat("OPEN POSITIONS",openCount,"Manual position records")}
        {stat("CLOSED RECORDS",closedCount,"Position history")}
        {stat("ACTIVE SYMBOL",symbol,"Selected instrument")}
      </div>
      <div className="terminal-overview">
        <section className="terminal-card"><div className="terminal-card-title">LIVE MARKET SNAPSHOT <span style={{color:C.green}}>EXNESS</span></div><h2 style={{fontSize:25,margin:"5px 0"}}>{symbol}</h2><p className="terminal-note" style={{marginTop:0}}>{selected?.display_name||selected?.category||"Selected Exness instrument"}</p><div className="terminal-price-grid"><div className="terminal-price"><span>BID</span><b style={{color:"#f18b91"}}>{quote?Number(quote.bid).toFixed(5):"—"}</b></div><div className="terminal-price"><span>ASK</span><b style={{color:"#62dca7"}}>{quote?Number(quote.ask).toFixed(5):"—"}</b></div></div><p className="terminal-note">{quoteError|| (lastRefresh?"Quote refreshed "+lastRefresh.toLocaleTimeString():"Waiting for Exness quote.")}</p><button className="terminal-tool" onClick={()=>setView("terminal")}>Open full trading desk →</button></section>
        <section className="terminal-card"><div className="terminal-card-title">POSITION EXPOSURE</div>{positionError&&<p className="terminal-note">{positionError}</p>}{openByCurrency.length?<table className="terminal-table"><thead><tr><th>QUOTE CCY</th><th>OPEN</th><th>NOTIONAL EST.</th></tr></thead><tbody>{openByCurrency.map(([ccy,v])=><tr key={ccy}><td>{ccy}</td><td>{v.count}</td><td>{money(v.notional)}</td></tr>)}</tbody></table>:<p className="terminal-note">No open manual positions. No virtual balance or simulated portfolio is used.</p>}<button className="terminal-tool" onClick={()=>setView("positions")}>Manage positions & history →</button></section>
      </div>
    </>}

    {view==="terminal"&&<div className="terminal-grid">
      <aside className="terminal-card"><div className="terminal-card-title">MARKET WATCH <span style={{color:C.green}}>LIVE</span></div><input className="terminal-search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search instruments"/><select className="terminal-select" value={category} onChange={e=>setCategory(e.target.value)} style={{marginTop:7}}>{categories.map(x=><option key={x}>{x}</option>)}</select><div className="terminal-list">{filtered.slice(0,80).map(x=><button type="button" key={x.symbol} className={"terminal-market"+(x.symbol===symbol?" active":"")} onClick={()=>setSymbol(x.symbol)}><span><b>{x.symbol}</b><small>{x.display_name||x.category}</small></span><small>EX</small></button>)}</div><p className="terminal-note">{filtered.length} tradable instruments · Exness</p></aside>
      <section className="terminal-card"><div className="terminal-chart-head"><div><div className="terminal-kicker">ACTIVE INSTRUMENT</div><h2>{symbol}</h2><p>{selected?.display_name||selected?.category||"Exness"} · Read-only market data</p></div><div className="terminal-tf">{TF.map(x=><button key={x} type="button" className={timeframe===x?"active":""} onClick={()=>setTimeframe(x)}>{x}</button>)}</div></div><div className="terminal-price-grid"><div className="terminal-price"><span>BID</span><b style={{color:"#f18b91"}}>{quote?Number(quote.bid).toFixed(5):"—"}</b></div><div className="terminal-price"><span>ASK</span><b style={{color:"#62dca7"}}>{quote?Number(quote.ask).toFixed(5):"—"}</b></div></div>{quoteError&&<p className="terminal-note">{quoteError}</p>}<MarketChart api={api} token={token} symbol={symbol} feedSymbol={symbol} timeframe={timeframe} onTimeframeChange={setTimeframe} instruments={instruments} onSymbolChange={setSymbol}/></section>
      <aside className="terminal-inspector" style={{display:"grid",gap:8}}><section className="terminal-card"><div className="terminal-card-title">MARKET DETAILS</div><div className="terminal-price"><span>INSTRUMENT</span><b>{symbol}</b></div><div className="terminal-price" style={{marginTop:7}}><span>CATEGORY</span><b style={{fontSize:13}}>{selected?.category||"—"}</b></div><div className="terminal-price" style={{marginTop:7}}><span>SPREAD</span><b>{quote?Number(quote.ask-quote.bid).toFixed(5):"—"}</b></div></section><section className="terminal-card"><div className="terminal-card-title">WORKSPACE SHORTCUTS</div><button className="terminal-tool" onClick={()=>setView("positions")}>Positions & trade history ↗</button><button className="terminal-tool" onClick={()=>setView("signals")}>Live signals ↗</button><button className="terminal-tool" onClick={()=>setView("markets")}>Full market watch ↗</button><button className="terminal-tool" onClick={()=>setView("calculator")}>Position calculator ↗</button></section><section className="terminal-card"><div className="terminal-card-title">EXECUTION STATUS</div><b style={{color:C.green,fontSize:12}}>BROKER ORDERS DISABLED</b><p className="terminal-note">This terminal displays Exness market data and records manually entered positions only. It does not place trades.</p></section></aside>
    </div>}

    {view==="markets"&&<MarketWatch api={api} token={token} onOpenChart={code=>{setSymbol(code);setView("terminal");}}/>}
    {view==="positions"&&<><div className="terminal-stats">{stat("OPEN POSITIONS",openCount,"Manual records")}{stat("CLOSED HISTORY",closedCount,"Recorded exits")}{stat("TRADABLE MARKETS",instruments.length,"Exness catalogue")}{stat("BROKER EXECUTION","OFF","No orders are sent")}</div><ManualPositions api={api} token={token}/></>}
    {view==="signals"&&<ExnessSignalFeed api={api} token={token}/>}
    {view==="calculator"&&<ProfitLossCalculator instruments={instruments}/>}
  </section>;
}
