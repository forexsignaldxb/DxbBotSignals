"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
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
  const [chartCount,setChartCount]=useState(4);
  const [activeChartIndex,setActiveChartIndex]=useState(0);
  const [chartSlots,setChartSlots]=useState(()=>[["XAUUSD","M15"],["EURUSD","M15"],["GBPUSD","H1"],["BTCUSD","H4"]].map(([symbol,timeframe])=>({symbol,timeframe})));
  const [search,setSearch]=useState("");
  const [category,setCategory]=useState("All");
  const [quote,setQuote]=useState(null);
  const [quoteError,setQuoteError]=useState("");
  const [positions,setPositions]=useState([]);
  const [positionError,setPositionError]=useState("");
  const [lastRefresh,setLastRefresh]=useState(null);
  const selected=instruments.find(x=>x.symbol===symbol)||instruments[0]||null;
  const quotePrecision=symbol.includes("JPY")?3:(symbol.includes("BTC")||symbol.includes("ETH")||selected?.category==="Indices"||selected?.category==="Energies"?2:5);
  const filtered=useMemo(()=>instruments.filter(x=>(category==="All"||x.category===category)&&((x.symbol||"").toLowerCase().includes(search.toLowerCase())||(x.display_name||"").toLowerCase().includes(search.toLowerCase()))),[instruments,category,search]);
  const categories=useMemo(()=>["All",...new Set(instruments.map(x=>x.category).filter(Boolean))],[instruments]);
  const handleQuoteChange=useCallback((index,data,error)=>{
    if(index!==activeChartIndex)return;
    if(data){setQuote(data);setQuoteError("");setLastRefresh(new Date());}
    else if(error)setQuoteError(error);
  },[activeChartIndex]);
  const selectSymbol=useCallback((next,index=activeChartIndex)=>{
    setChartSlots(current=>current.map((slot,i)=>i===index?{...slot,symbol:next}:slot));
    if(index===activeChartIndex){setSymbol(next);setQuote(null);setQuoteError("Waiting for a fresh Exness quote…");setLastRefresh(null);}
  },[activeChartIndex]);
  const selectChart=index=>{
    setActiveChartIndex(index);
    const slot=chartSlots[index];
    if(slot){setSymbol(slot.symbol);setTimeframe(slot.timeframe);setQuote(null);setQuoteError("Waiting for a fresh Exness quote…");setLastRefresh(null);}
  };
  const updateChartTimeframe=(index,next)=>{
    setChartSlots(current=>current.map((slot,i)=>i===index?{...slot,timeframe:next}:slot));
    if(index===activeChartIndex)setTimeframe(next);
  };

  useEffect(()=>{
    if(!instruments.length)return;
    setChartSlots(current=>current.map((slot,index)=>instruments.some(item=>item.symbol===slot.symbol)?slot:{...slot,symbol:instruments[index]?.symbol||instruments[0].symbol}));
    if(!instruments.some(item=>item.symbol===symbol))setSymbol(instruments[0].symbol);
  },[instruments,symbol]);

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
      .dxb-pro-terminal{--dx-bg:#080c12;--dx-panel:#101720;--dx-panel2:#141e29;--dx-line:#263443;--dx-muted:#8d9baa;--dx-gold:#d8b66b;--dx-green:#45d6a0;color:#edf2f7;display:grid;gap:16px;min-width:0}
      .terminal-top{position:relative;isolation:isolate;display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap;padding:19px 22px;border:1px solid #35404a;border-radius:17px;background:radial-gradient(ellipse at 12% 0%,rgba(216,182,107,.13),transparent 42%),linear-gradient(125deg,#18212b 0%,#0d141d 62%,#101b24 100%);box-shadow:0 16px 38px rgba(0,0,0,.22),inset 0 1px rgba(255,255,255,.035);overflow:hidden}
      .terminal-top:after{content:"";position:absolute;z-index:-1;right:-48px;top:-110px;width:280px;height:280px;border:1px solid rgba(216,182,107,.12);border-radius:50%;box-shadow:0 0 0 28px rgba(216,182,107,.025),0 0 0 58px rgba(216,182,107,.018)}
      .terminal-brand{display:flex;align-items:center;gap:13px}.terminal-mark{width:46px;height:46px;display:grid;place-items:center;border-radius:13px;background:linear-gradient(145deg,#f0d48c,#b88a3d);color:#17130a;font-size:16px;letter-spacing:-1px;font-weight:1000;box-shadow:0 7px 20px rgba(216,182,107,.18)}
      .terminal-kicker{font-size:9px;letter-spacing:2.1px;color:#d8b66b;font-weight:900}.terminal-title{font-size:21px;font-weight:850;letter-spacing:-.45px;margin-top:4px;color:#f7f4ec}
      .terminal-live{display:flex;align-items:center;gap:8px;border:1px solid rgba(69,214,160,.28);background:rgba(12,67,48,.26);color:#7ce6b7;padding:9px 13px;border-radius:30px;font-size:10px;font-weight:900;letter-spacing:1px;box-shadow:inset 0 1px rgba(255,255,255,.035)}
      .terminal-live i{width:7px;height:7px;border-radius:50%;background:#45d6a0;box-shadow:0 0 0 4px rgba(69,214,160,.1),0 0 12px #45d6a0}
      .terminal-nav{display:flex;gap:6px;overflow-x:auto;padding:6px;border:1px solid #283541;border-radius:13px;background:linear-gradient(180deg,#111922,#0c1219);scrollbar-width:thin;box-shadow:0 8px 22px rgba(0,0,0,.14)}
      .terminal-nav-item{flex:0 0 auto;border:1px solid transparent;border-radius:9px;padding:11px 15px;background:transparent;color:#9caaba;font-size:12px;font-weight:750;letter-spacing:.1px;transition:background .18s,border-color .18s,color .18s,transform .18s}
      .terminal-nav-item:hover{background:#1a2631;color:#f1e4c4}.terminal-nav-item.active{border-color:rgba(216,182,107,.42);background:linear-gradient(135deg,rgba(216,182,107,.2),rgba(69,214,160,.07));color:#f3d58e;box-shadow:inset 0 1px rgba(255,255,255,.06),0 4px 14px rgba(0,0,0,.16)}
      .terminal-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:11px}
      .terminal-stat{position:relative;padding:16px 16px 14px;border:1px solid #2a3947;border-radius:13px;background:linear-gradient(145deg,#151f2a,#0e151e);min-width:0;overflow:hidden;box-shadow:0 8px 22px rgba(0,0,0,.13)}
      .terminal-stat:after{content:"";position:absolute;right:-22px;top:-30px;width:90px;height:90px;border-radius:50%;background:rgba(216,182,107,.055);filter:blur(2px)}
      .terminal-stat span,.terminal-stat small{display:block;color:#91a0af;font-size:10px;letter-spacing:.65px}.terminal-stat b{display:block;margin:9px 0 5px;font-size:23px;letter-spacing:-.5px;color:#f1f4f6;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}.terminal-stat small{font-size:9px;letter-spacing:0}
      .terminal-grid{display:grid;grid-template-columns:218px minmax(0,1fr) 245px;gap:12px;align-items:start}
      .terminal-card{min-width:0;border:1px solid #293846;border-radius:14px;background:linear-gradient(180deg,rgba(20,30,41,.98),rgba(12,19,28,.99));padding:14px;box-shadow:0 10px 28px rgba(0,0,0,.16),inset 0 1px rgba(255,255,255,.025)}
      .terminal-card-title{font-size:10px;letter-spacing:1.25px;font-weight:900;color:#dfc68f;margin:2px 0 13px;display:flex;justify-content:space-between;align-items:center;gap:8px}
      .terminal-search,.terminal-select{width:100%;min-width:0;padding:11px 12px;border-radius:9px;border:1px solid #344554;background:#0a1119;color:#e8edf2;font-size:12px;outline:none;transition:border-color .18s,box-shadow .18s}
      .terminal-search:focus,.terminal-select:focus{border-color:#b99756;box-shadow:0 0 0 3px rgba(216,182,107,.1)}
      .terminal-list{display:grid;gap:5px;max-height:620px;overflow:auto;margin-top:9px;padding-right:2px;scrollbar-width:thin;scrollbar-color:#455362 transparent}
      .terminal-market{display:flex;justify-content:space-between;align-items:center;gap:7px;text-align:left;padding:10px 9px;border:1px solid transparent;border-radius:9px;background:rgba(255,255,255,.012);color:#d5deea;transition:background .16s,border-color .16s}
      .terminal-market:hover{background:#1a2732;border-color:#334553}.terminal-market.active{background:linear-gradient(100deg,rgba(216,182,107,.13),rgba(69,214,160,.055));border-color:rgba(216,182,107,.42);box-shadow:inset 2px 0 #d8b66b}.terminal-market b{display:block;font-size:12px;color:#f0f3f6;letter-spacing:.15px}.terminal-market small{display:block;color:#8998a8;font-size:9px;margin-top:3px}
      .terminal-chart-head{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px;padding-bottom:12px;border-bottom:1px solid #263441}
      .terminal-chart-head h2{font-size:25px;letter-spacing:-.6px;color:#f4f6f8;margin:5px 0}.terminal-chart-head p{font-size:10px;color:#91a0af;margin:0}
      .terminal-tf{display:flex;gap:4px;flex-wrap:wrap}.terminal-tf button{padding:8px 10px;border:1px solid #344452;border-radius:8px;background:#0b131c;color:#9eacba;font-size:10px;font-weight:850;transition:all .16s}.terminal-tf button:hover{border-color:#8d7448;color:#e7d3a7}.terminal-tf button.active{border-color:#b99756;background:rgba(216,182,107,.15);color:#f1d38c}
      .terminal-price-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:11px 0}
      .terminal-price{padding:12px;border-radius:10px;background:linear-gradient(145deg,#0c151e,#101a24);border:1px solid #2c3b49;min-width:0}.terminal-price span{display:block;color:#91a0af;font-size:9px;letter-spacing:1.15px;font-weight:800}.terminal-price b{display:block;font-size:19px;margin-top:5px;font-weight:850;letter-spacing:-.25px;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
      .terminal-tool{display:block;width:100%;text-align:left;padding:11px 12px;margin-top:7px;border:1px solid #30404e;border-radius:9px;background:linear-gradient(110deg,#17232e,#111a24);color:#dce4ec;font-size:11px;font-weight:750;transition:all .16s}.terminal-tool:hover{border-color:#987c4a;background:#202b34;color:#f1d99e;transform:translateY(-1px)}
      .terminal-note{font-size:10px;color:#8999a9;line-height:1.65;margin:10px 0 0}
      .terminal-overview{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(240px,1fr);gap:12px}
      .terminal-table{width:100%;border-collapse:collapse;font-size:11px}.terminal-table th,.terminal-table td{text-align:left;padding:10px 8px;border-bottom:1px solid #263441}.terminal-table th{color:#8999a9;font-size:9px;letter-spacing:.8px}.terminal-table td{color:#e0e7ed}
      .dxb-pro-terminal button:focus-visible{outline:2px solid #d8b66b;outline-offset:2px}
      @media(max-width:1120px){.terminal-grid{grid-template-columns:minmax(0,1fr)}.terminal-list{max-height:220px;grid-template-columns:repeat(auto-fit,minmax(118px,1fr))}.terminal-inspector{grid-column:auto;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:9px}}
      @media(max-width:760px){.dxb-pro-terminal{gap:12px}.terminal-stats{grid-template-columns:repeat(2,minmax(0,1fr))}.terminal-grid{grid-template-columns:minmax(0,1fr)}.terminal-inspector{grid-column:auto;display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}.terminal-list{max-height:220px;grid-template-columns:repeat(2,minmax(0,1fr))}.terminal-overview{grid-template-columns:minmax(0,1fr)}.terminal-chart-head h2{font-size:22px}}
      @media(max-width:430px){.terminal-inspector{grid-template-columns:minmax(0,1fr)}.terminal-title{font-size:17px}.terminal-mark{width:41px;height:41px}.terminal-stat{padding:12px}.terminal-stat b{font-size:18px}.terminal-price b{font-size:15px}.terminal-nav-item{padding:10px 12px}}
      @media(prefers-reduced-motion:reduce){.terminal-nav-item,.terminal-market,.terminal-tool,.terminal-tf button{transition:none}}
    `}</style>

    <nav className="terminal-nav" aria-label="Additional terminal tools">
      {button("overview","Overview")}{button("calculator","Trade calculator")}
    </nav>

    {view==="overview"&&<>
      <div className="terminal-stats">
        {stat("TRADABLE MARKETS",instruments.length,"Exness account catalogue")}
        {stat("OPEN POSITIONS",openCount,"Manual position records")}
        {stat("CLOSED RECORDS",closedCount,"Position history")}
        {stat("ACTIVE SYMBOL",symbol,"Selected instrument")}
      </div>
      <div className="terminal-overview">
        <section className="terminal-card"><div className="terminal-card-title">LIVE MARKET SNAPSHOT <span style={{color:C.green}}>EXNESS</span></div><h2 style={{fontSize:25,margin:"5px 0"}}>{symbol}</h2><p className="terminal-note" style={{marginTop:0}}>{selected?.display_name||selected?.category||"Selected Exness instrument"}</p><div className="terminal-price-grid"><div className="terminal-price"><span>BID</span><b style={{color:"#f18b91"}}>{quote?Number(quote.bid).toFixed(quotePrecision):"—"}</b></div><div className="terminal-price"><span>ASK</span><b style={{color:"#62dca7"}}>{quote?Number(quote.ask).toFixed(quotePrecision):"—"}</b></div></div><p className="terminal-note">{quoteError|| (lastRefresh?"Quote refreshed "+lastRefresh.toLocaleTimeString():"Waiting for Exness quote.")}</p><button className="terminal-tool" onClick={()=>setView("terminal")}>Open full trading desk →</button></section>
        <section className="terminal-card"><div className="terminal-card-title">POSITION EXPOSURE</div>{positionError&&<p className="terminal-note">{positionError}</p>}{openByCurrency.length?<table className="terminal-table"><thead><tr><th>QUOTE CCY</th><th>OPEN</th><th>NOTIONAL EST.</th></tr></thead><tbody>{openByCurrency.map(([ccy,v])=><tr key={ccy}><td>{ccy}</td><td>{v.count}</td><td>{money(v.notional)}</td></tr>)}</tbody></table>:<p className="terminal-note">No open manual positions. No virtual balance or simulated portfolio is used.</p>}<button className="terminal-tool" onClick={()=>setView("positions")}>Manage positions & history →</button></section>
      </div>
    </>}

    {view==="terminal"&&<div className="terminal-grid">
      <aside className="terminal-card"><div className="terminal-card-title">MARKET WATCH <span style={{color:C.green}}>LIVE</span></div><input className="terminal-search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search instruments"/><select className="terminal-select" value={category} onChange={e=>setCategory(e.target.value)} style={{marginTop:7}}>{categories.map(x=><option key={x}>{x}</option>)}</select><div className="terminal-list">{filtered.slice(0,80).map(x=><button type="button" key={x.symbol} className={"terminal-market"+(x.symbol===symbol?" active":"")} onClick={()=>selectSymbol(x.symbol)}><span><b>{x.symbol}</b><small>{x.display_name&&x.display_name!==x.symbol?x.display_name:x.category||"Exness instrument"}</small></span><small>EX</small></button>)}</div><p className="terminal-note">{filtered.length} tradable instruments · Exness</p></aside>
      <section className="terminal-card"><div className="multi-chart-toolbar"><div><div className="terminal-kicker">MULTI-CHART WORKSPACE</div><b style={{fontSize:13,color:"#e9edf2"}}>Monitor up to four markets simultaneously</b><p className="terminal-note" style={{marginTop:3}}>Each chart has independent symbol, timeframe, indicators and drawing controls.</p></div><div className="multi-chart-count" aria-label="Number of visible charts">{[1,2,3,4].map(count=><button type="button" key={count} className={chartCount===count?"active":""} aria-pressed={chartCount===count} onClick={()=>setChartCount(count)}>{count} {count===1?"CHART":"CHARTS"}</button>)}</div></div><div className="multi-chart-grid" style={{gridTemplateColumns:chartCount===1?"minmax(0,1fr)":"repeat(2,minmax(0,1fr))"}}>{chartSlots.slice(0,chartCount).map((slot,index)=>{const item=instruments.find(x=>x.symbol===slot.symbol);return <section key={index} className={"multi-chart-panel"+(activeChartIndex===index?" active":"")} onFocusCapture={()=>{if(activeChartIndex!==index)selectChart(index);}}><div className="multi-chart-panel-head"><div><div className="multi-chart-title">CHART {index+1} · {slot.symbol}</div><div className="multi-chart-active">{activeChartIndex===index?"ACTIVE · QUOTE SUMMARY":"INDEPENDENT CHART"}</div></div><button type="button" className={activeChartIndex===index?"active":""} onClick={()=>selectChart(index)}>{activeChartIndex===index?"SELECTED":"SELECT CHART"}</button></div><MarketChart api={api} token={token} symbol={slot.symbol} feedSymbol={slot.symbol} timeframe={slot.timeframe} onTimeframeChange={next=>updateChartTimeframe(index,next)} instruments={instruments} onSymbolChange={next=>selectSymbol(next,index)} onQuoteChange={(data,error)=>handleQuoteChange(index,data,error)} compact/></section>;})}</div></section>
      <aside className="terminal-inspector" style={{display:"grid",gap:8}}><section className="terminal-card"><div className="terminal-card-title">MARKET DETAILS</div><div className="terminal-price"><span>INSTRUMENT</span><b>{symbol}</b></div><div className="terminal-price" style={{marginTop:7}}><span>CATEGORY</span><b style={{fontSize:13}}>{selected?.category||"—"}</b></div><div className="terminal-price" style={{marginTop:7}}><span>SPREAD</span><b>{quote?Number(quote.ask-quote.bid).toFixed(quotePrecision):"—"}</b></div></section><section className="terminal-card"><div className="terminal-card-title">WORKSPACE SHORTCUTS</div><button className="terminal-tool" onClick={()=>setView("positions")}>Positions & trade history ↗</button><button className="terminal-tool" onClick={()=>setView("signals")}>Live signals ↗</button><button className="terminal-tool" onClick={()=>setView("markets")}>Full market watch ↗</button><button className="terminal-tool" onClick={()=>setView("calculator")}>Position calculator ↗</button></section><section className="terminal-card"><div className="terminal-card-title">EXECUTION STATUS</div><b style={{color:C.green,fontSize:12}}>BROKER ORDERS DISABLED</b><p className="terminal-note">This terminal displays Exness market data and records manually entered positions only. It does not place trades.</p></section></aside>
    </div>}

    {view==="markets"&&<MarketWatch api={api} token={token} onOpenChart={code=>{selectSymbol(code);setView("terminal");}}/>}
    {view==="positions"&&<><div className="terminal-stats">{stat("OPEN POSITIONS",openCount,"Manual records")}{stat("CLOSED HISTORY",closedCount,"Recorded exits")}{stat("TRADABLE MARKETS",instruments.length,"Exness catalogue")}{stat("BROKER EXECUTION","OFF","No orders are sent")}</div><ManualPositions api={api} token={token}/></>}
    {view==="signals"&&<ExnessSignalFeed api={api} token={token}/>}
    {view==="calculator"&&<ProfitLossCalculator instruments={instruments}/>}
  </section>;
}
