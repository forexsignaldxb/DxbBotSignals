"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@supabase/supabase-js";
import MarketChart from "./components/MarketChart";
import ProfitLossCalculator from "./components/ProfitLossCalculator";
import CentralBridgeConnection from "./components/CentralBridgeConnection";
import BridgeConnection from "./components/BridgeConnection";
import BacktestReportsPanel from "./components/BacktestReportsPanel";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
const db = url && key ? createClient(url, key, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    flowType: "pkce"
  }
}) : null;
const API = (process.env.NEXT_PUBLIC_API_URL || "").replace(/\/$/, "");
const panel = {background:"linear-gradient(145deg,rgba(17,27,43,.98),rgba(10,17,29,.98))",border:"1px solid #26384d",borderRadius:18,padding:20,boxShadow:"0 12px 32px rgba(0,0,0,.18)"};
const input = {width:"100%",boxSizing:"border-box",background:"#08111f",border:"1px solid #34465d",borderRadius:11,padding:13,color:"#e5e7eb",marginTop:7,outline:"none"};
const button = {background:"linear-gradient(135deg,#38bdf8,#0ea5e9)",color:"#04111d",border:0,borderRadius:11,padding:"12px 17px",fontWeight:850,cursor:"pointer",boxShadow:"0 6px 18px rgba(14,165,233,.16)"};
const muted = {color:"#94a3b8",fontSize:13};
const timeframes = ["M1","M5","M15","M30","H1","H4","D1","W1","MN1"];

const instrumentCategories = ["All","Forex","Precious Metals","Crypto"];
const majorForexPairs = new Set(["EURUSD","GBPUSD","USDJPY","USDCHF","AUDUSD","USDCAD","NZDUSD"]);
const supportedInstrumentCategories = new Set(["Forex","Precious Metals","Crypto"]);

function canonicalInstrumentSymbol(value) {
  const raw=String(value||"").trim().toUpperCase().split(/[.#\s]/)[0].replace(/[\\/_-]/g,"");
  const aliases={GOLD:"XAUUSD",XAUUSD:"XAUUSD",SILVER:"XAGUSD",XAGUSD:"XAGUSD",};
  return aliases[raw]||raw;
}

function Chart({items=[]}) {
  const data=items.slice(-80);
  if(!data.length) return <div style={{...panel,color:"#94a3b8"}}>No candles received yet. SiftingIO market data will appear when available.</div>;
  const W=900,H=300,p=18,lo=Math.min(...data.map(x=>+x.low)),hi=Math.max(...data.map(x=>+x.high)),span=hi-lo||1;
  const y=v=>H-p-((+v-lo)/span)*(H-2*p),slot=(W-2*p)/data.length,bw=Math.max(2,slot*.55);
  return <div style={{...panel,overflowX:"auto"}}><svg viewBox={"0 0 "+W+" "+H} style={{width:"100%",minWidth:480,height:"auto"}}>
    {[0,1,2,3,4].map(i=><line key={i} x1={p} x2={W-p} y1={p+i*(H-2*p)/4} y2={p+i*(H-2*p)/4} stroke="#263244" strokeDasharray="3 5"/>)}
    {data.map((c,i)=>{const x=p+i*slot+slot/2,up=+c.close>=+c.open,col=up?"#34d399":"#fb7185",top=y(Math.max(+c.open,+c.close)),bottom=y(Math.min(+c.open,+c.close));return <g key={i}><line x1={x} x2={x} y1={y(c.high)} y2={y(c.low)} stroke={col}/><rect x={x-bw/2} y={top} width={bw} height={Math.max(2,bottom-top)} fill={col}/></g>;})}
  </svg><div style={muted}>Latest {data.length} candles · broker tick volume</div></div>;
}

function Visual({variant="hero"}) {
  const candles=[38,54,45,70,62,88,76,104,94,122,110,137,126,151,142,166];
  return <div role="img" aria-label={variant==="bridge"?"Animated visual connection from MetaTrader 5 terminal to DXB API":variant==="indicators"?"Illustration of technical chart indicators": "Illustration of a forex trading chart"} style={{width:"100%",borderRadius:13,overflow:"hidden",border:"1px solid #263b52",background:"linear-gradient(135deg,#0b1728,#102b40 60%,#101827)",marginBottom:14}}>
    <svg viewBox="0 0 760 250" style={{display:"block",width:"100%",height:"auto"}} xmlns="http://www.w3.org/2000/svg">
      <defs><linearGradient id={"glow-"+variant} x1="0" x2="1" y1="0" y2="1"><stop stopColor="#38bdf8" stopOpacity=".28"/><stop offset="1" stopColor="#34d399" stopOpacity=".04"/></linearGradient></defs>
      <rect width="760" height="250" fill={"url(#glow-"+variant+")"}/>
      {Array.from({length:7},(_,i)=><line key={"h"+i} x1="28" x2="732" y1={34+i*29} y2={34+i*29} stroke="#426078" opacity=".35" strokeDasharray="4 7"/>)}
      {Array.from({length:12},(_,i)=><line key={"v"+i} y1="20" y2="222" x1={55+i*58} x2={55+i*58} stroke="#426078" opacity=".18"/>)}
      {variant==="bridge"?<g>
        <rect x="48" y="67" width="190" height="112" rx="12" fill="#0a1220" stroke="#38bdf8" strokeWidth="2"/><text x="143" y="103" fill="#7dd3fc" fontSize="17" textAnchor="middle" fontWeight="700">MT5 TERMINAL</text><path d="M91 127h104M91 142h78" stroke="#5c7891" strokeWidth="5" strokeLinecap="round"/>
        <path d="M250 122H494" fill="none" stroke="#24465d" strokeWidth="5" strokeLinecap="round"/>
        <path d="M250 122H494" fill="none" stroke="#38bdf8" strokeWidth="2.5" strokeDasharray="5 11" strokeLinecap="round" opacity=".9"/>
        <path d="M479 111l15 11-15 11" fill="none" stroke="#38bdf8" strokeWidth="3"/>
        <circle r="5" fill="#7dd3fc"><animateMotion dur="2.4s" repeatCount="indefinite" path="M250 122H488"/></circle>
        <circle r="3.5" fill="#34d399"><animateMotion dur="2.4s" begin=".8s" repeatCount="indefinite" path="M250 122H488"/></circle>
        <circle r="2.5" fill="#bae6fd"><animateMotion dur="2.4s" begin="1.6s" repeatCount="indefinite" path="M250 122H488"/></circle>
        <rect x="512" y="67" width="198" height="112" rx="12" fill="#0a1220" stroke="#34d399" strokeWidth="2"/><text x="611" y="103" fill="#6ee7b7" fontSize="17" textAnchor="middle" fontWeight="700">DXB API</text><circle cx="611" cy="139" r="8" fill="#34d399" opacity=".16"><animate attributeName="r" values="7;13;7" dur="1.8s" repeatCount="indefinite"/><animate attributeName="opacity" values=".35;.04;.35" dur="1.8s" repeatCount="indefinite"/></circle><circle cx="611" cy="139" r="4" fill="#34d399"/>
      </g>:<g>
        {candles.map((v,i)=>{const x=58+i*40,up=i%3!==1,top=210-v;return <g key={i}><line x1={x} x2={x} y1={top-17} y2={top+28} stroke={up?"#34d399":"#fb7185"} strokeWidth="2"/><rect x={x-7} y={top} width="14" height={up?22:16} rx="2" fill={up?"#34d399":"#fb7185"}/></g>})}
        <path d="M48 182 C120 170 145 192 210 150 S300 166 360 125 S455 139 520 91 S620 104 708 52" fill="none" stroke="#38bdf8" strokeWidth="3"/>
        {variant==="indicators"&&<g><path d="M48 205 C145 185 220 202 300 178 S455 185 540 151 S650 155 710 132" fill="none" stroke="#fbbf24" strokeWidth="2.5" strokeDasharray="7 5"/><rect x="440" y="45" width="145" height="35" rx="8" fill="#123b36" stroke="#34d399"/><text x="512" y="67" fill="#a7f3d0" fontSize="14" textAnchor="middle">Trend + FVG zones</text></g>}
      </g>}
      <text x="28" y="236" fill="#8ba7bf" fontSize="11" letterSpacing="2">{variant==="bridge"?"MT5 TERMINAL  →  DXB API  /  LIVE CONNECTION PATH":variant==="indicators"?"TECHNICAL ANALYSIS TOOLKIT":"MARKET STRUCTURE  /  PRICE ACTION"}</text>
    </svg>
  </div>;
}


function MiniClip({kind,title,caption}) {
  const base={width:"100%",height:"112px",display:"block",borderRadius:10,background:"linear-gradient(135deg,#081321,#102b3d)",border:"1px solid #263b52"};
  const candles=[0,1,2,3,4,5,6,7];
  return <div style={{...base,overflow:"hidden"}} aria-label={title+" animation"} role="img">
    <svg viewBox="0 0 320 112" style={{width:"100%",height:"100%"}} xmlns="http://www.w3.org/2000/svg">
      {[25,52,79].map(y=><line key={y} x1="12" x2="308" y1={y} y2={y} stroke="#294256" strokeDasharray="3 5"/>)}
      {kind==="candles"&&<g>{candles.map((n)=><g key={n}><line x1={28+n*36} x2={28+n*36} y1={26+(n%3)*5} y2={85-(n%2)*8} stroke={n%3===1?"#fb7185":"#34d399"} strokeWidth="2"/><rect x={23+n*36} y={39+(n%3)*5} width="10" height="23" rx="2" fill={n%3===1?"#fb7185":"#34d399"}><animate attributeName="height" values="15;27;19;15" dur={(1.2+n*.11)+"s"} repeatCount="indefinite"/></rect></g>)}</g>}
      {kind==="trades"&&<g><rect x="28" y="18" width="264" height="76" rx="9" fill="#0b1727" stroke="#31516a"/><text x="44" y="40" fill="#9fb4c8" fontSize="10">GOLD · BUY POSITION</text><text x="44" y="70" fill="#34d399" fontSize="22" fontWeight="700">+70.00 USD</text><circle cx="270" cy="39" r="7" fill="#34d399"><animate attributeName="opacity" values="1;.35;1" dur="1.4s" repeatCount="indefinite"/></circle><path d="M232 75l10-10 8 5 17-22" fill="none" stroke="#34d399" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><animate attributeName="stroke-dasharray" values="0 60;60 0" dur="2s" repeatCount="indefinite"/></path></g>}
      {kind==="pnl"&&<g><text x="20" y="29" fill="#9fb4c8" fontSize="11">RUNNING PROFIT / LOSS</text><text x="20" y="70" fill="#34d399" fontSize="29" fontWeight="800">+<tspan>70.00</tspan><animate attributeName="opacity" values="1;.55;1" dur="1.5s" repeatCount="indefinite"/></text><path d="M180 78 C205 68 211 83 231 59 S267 64 300 28" fill="none" stroke="#34d399" strokeWidth="3"><animate attributeName="stroke-dasharray" values="0 150;150 0" dur="2.5s" repeatCount="indefinite"/></path></g>}
      {kind==="analysis"&&<g><path d="M20 82L60 68 94 74 132 45 169 56 204 34 244 43 296 19" fill="none" stroke="#38bdf8" strokeWidth="2.5"/><rect x="116" y="31" width="88" height="42" rx="5" fill="#34d399" opacity=".12" stroke="#34d399"><animate attributeName="opacity" values=".08;.28;.08" dur="2s" repeatCount="indefinite"/></rect><path d="M20 91H300" stroke="#fbbf24" strokeDasharray="5 5"/><text x="22" y="17" fill="#9fb4c8" fontSize="10">MARKET STRUCTURE</text></g>}
      {kind==="trader"&&<g><circle cx="160" cy="43" r="19" fill="#f1c7a5"/><path d="M141 40q2-25 21-20 17 1 18 20q-10-9-20-9-9 0-19 9" fill="#263244"/><path d="M125 104q3-39 35-39t35 39" fill="#256b78"/><path d="M124 75l-20-19M196 75l20-19" stroke="#f1c7a5" strokeWidth="8" strokeLinecap="round"><animate attributeName="d" values="M124 75l-20-19M196 75l20-19;M124 75l-29-29M196 75l29-29;M124 75l-20-19M196 75l20-19" dur="1.1s" repeatCount="indefinite"/></path><path d="M153 48q7 7 14 0" fill="none" stroke="#7c3f35" strokeWidth="2" strokeLinecap="round"/><text x="18" y="18" fill="#34d399" fontSize="11" fontWeight="700">TRADE CLOSED IN PROFIT</text><circle cx="258" cy="35" r="3" fill="#fbbf24"><animate attributeName="cy" values="35;20;35" dur="1.2s" repeatCount="indefinite"/></circle><circle cx="285" cy="55" r="3" fill="#38bdf8"><animate attributeName="cy" values="55;35;55" dur="1.4s" repeatCount="indefinite"/></circle></g>}
    </svg>
  </div>;
}

function BidAskPrices({api,token,instruments=[]}) {
  const defaultSelection=["EURUSD","GBPUSD","USDJPY","XAUUSD","BTCUSD"];
  const [selected,setSelected]=useState(defaultSelection);
  const [quotes,setQuotes]=useState({});
  const [errors,setErrors]=useState({});
  const [loading,setLoading]=useState(false);
  const [lastRefresh,setLastRefresh]=useState(null);
  const [search,setSearch]=useState("");
  const [category,setCategory]=useState("All");
  const [refreshCycle,setRefreshCycle]=useState(0);
  const [manageInstruments,setManageInstruments]=useState(false);
  const selectedKey=selected.join(",");
  const refreshQuotes=async(symbols)=>{
    if(!api||!token||!symbols.length)return;
    setLoading(true);
    const nextErrors={};
    await Promise.all(symbols.map(async code=>{
      try{
        const response=await fetch(api+"/v1/market/siftingio/quote?symbol="+encodeURIComponent(code),{headers:{Authorization:"Bearer "+token},cache:"no-store"});
        const body=await response.json();
        if(!response.ok)throw new Error(body.detail||"Quote unavailable");
        if(!(Number(body.bid)>0&&Number(body.ask)>=Number(body.bid)))throw new Error("Invalid Bid / Ask quote");
        setQuotes(previous=>({...previous,[code]:body}));
      }catch(error){nextErrors[code]=error.message||"Quote unavailable";}
    }));
    setErrors(previous=>({...previous,...nextErrors}));
    setLastRefresh(new Date());
    setLoading(false);
  };
  useEffect(()=>{
    if(!api||!token||!selectedKey)return;
    const symbols=selectedKey.split(",");
    refreshQuotes(symbols);
    const timer=setInterval(()=>refreshQuotes(symbols),30*60*1000);
    return()=>clearInterval(timer);
  },[api,token,selectedKey,refreshCycle]);
  const toggle=(code)=>{
    setSelected(current=>{
      if(current.includes(code))return current.filter(x=>x!==code);
      if(current.length>=5)return current;
      return [...current,code];
    });
  };
  const filtered=instruments.filter(item=>(category==="All"||item.category===category)&&
    ((item.symbol||"").toLowerCase().includes(search.trim().toLowerCase())||(item.display_name||"").toLowerCase().includes(search.trim().toLowerCase())));
  const precision=code=>code==="XAUUSD"||code==="XAGUSD"?2:code.includes("JPY")?3:(/BTC|ETH/.test(code)?2:5);
  const card={background:"linear-gradient(145deg,#111d2d,#0a1422)",border:"1px solid #2b4057",borderRadius:16,padding:16,minWidth:0};
  const price=(code,key)=>quotes[code]?Number(quotes[code][key]).toFixed(precision(code)):"—";
  return <section style={{display:"grid",gap:14}}>
    <div style={card}>
      <div style={{color:"#7dd3fc",fontSize:11,fontWeight:850,letterSpacing:2}}>LIVE MARKET QUOTES</div>
      <h2 style={{fontSize:23,margin:"7px 0"}}>Bid / Ask Watchlist</h2>
      <p style={{color:"#9aaabd",lineHeight:1.55,margin:"0 0 12px"}}>All {instruments.length} supported instruments are listed below. Choose up to five pairs to refresh automatically.</p>
      <div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center"}}>
        <span style={{border:"1px solid #24543b",color:"#86efac",borderRadius:20,padding:"7px 10px",fontSize:12}}>{selected.length}/5 selected</span>
        <span style={{color:"#9aaabd",fontSize:12}}>Auto-refresh: every 30 minutes</span>
        <span style={{color:"#9aaabd",fontSize:12}}>{loading?"Updating quotes…":lastRefresh?"Last checked: "+lastRefresh.toLocaleTimeString():"Waiting for first quote"}</span>
      </div>
      <p style={{fontSize:11,color:"#94a3b8",lineHeight:1.5,margin:"12px 0 0"}}>To protect the SiftingIO free monthly request allowance, selected quotes refresh every 30 minutes. The backend shares a 30-minute quote cache. Prices are aggregated reference quotes, not executable broker prices.</p>
    </div>
    <div style={card}>
      {selected.length>=5&&!manageInstruments&&<div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,flexWrap:"wrap"}}>
        <div><b style={{color:"#e5edf7"}}>Your 5 monitored instruments</b><div style={{fontSize:11,color:"#8294a9",marginTop:4}}>The full instrument directory is hidden. Open management to replace a pair.</div></div>
        <button type="button" onClick={()=>setManageInstruments(true)} style={{padding:"11px 15px",borderRadius:10,border:"1px solid #0ea5e9",background:"rgba(14,165,233,.14)",color:"#bae6fd",fontWeight:800,cursor:"pointer"}}>Manage / Replace pairs</button>
      </div>}
      {(selected.length<5||manageInstruments)&&<>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,flexWrap:"wrap",marginBottom:10}}>
        <b style={{color:"#e5edf7"}}>{selected.length>=5?"Replace monitored instruments":"Choose instruments"}</b>
        {selected.length>=5&&<button type="button" onClick={()=>setManageInstruments(false)} style={{padding:"8px 12px",borderRadius:9,border:"1px solid #40536b",background:"#172538",color:"#cbd5e1",fontWeight:700,cursor:"pointer"}}>Hide instrument list</button>}
      </div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(160px,1fr))",gap:10,marginBottom:12}}>
        <label style={{fontSize:12,color:"#aab8c9"}}>Search instruments<input value={search} onChange={e=>setSearch(e.target.value)} placeholder="e.g. EURUSD" style={{display:"block",width:"100%",marginTop:5,padding:10,borderRadius:9,border:"1px solid #33465c",background:"#081321",color:"#e5edf7"}}/></label>
        <label style={{fontSize:12,color:"#aab8c9"}}>Category<select value={category} onChange={e=>setCategory(e.target.value)} style={{display:"block",width:"100%",marginTop:5,padding:10,borderRadius:9,border:"1px solid #33465c",background:"#081321",color:"#e5edf7"}}>{["All","Forex","Crypto","Precious Metals"].map(x=><option key={x}>{x}</option>)}</select></label>
      </div>
      <div style={{overflowX:"auto"}}>
        <table style={{width:"100%",borderCollapse:"collapse",minWidth:540,fontSize:13}}>
          <thead><tr style={{color:"#8fa3b9",textAlign:"left",borderBottom:"1px solid #33465c"}}>{["Select","Instrument","Bid","Ask","Spread","Quote status"].map(x=><th key={x} style={{padding:"10px 8px",fontWeight:750}}>{x}</th>)}</tr></thead>
          <tbody>{filtered.map(item=>{
            const code=item.symbol,chosen=selected.includes(code),quote=quotes[code],spread=quote?Number(quote.ask)-Number(quote.bid):null;
            return <tr key={code} style={{borderBottom:"1px solid #223247",background:chosen?"rgba(14,165,233,.07)":"transparent"}}>
              <td style={{padding:"11px 8px"}}><input aria-label={"Select "+code+" for automatic quotes"} type="checkbox" checked={chosen} disabled={!chosen&&selected.length>=5} onChange={()=>toggle(code)}/></td>
              <td style={{padding:"11px 8px"}}><b style={{color:"#e5edf7"}}>{code}</b><div style={{color:"#8294a9",fontSize:11}}>{item.display_name!==code?item.display_name+" · ":""}{item.category}</div></td>
              <td style={{padding:"11px 8px",fontVariantNumeric:"tabular-nums",color:quote?"#fb7185":"#64748b"}}>{chosen?price(code,"bid"):"—"}</td>
              <td style={{padding:"11px 8px",fontVariantNumeric:"tabular-nums",color:quote?"#34d399":"#64748b"}}>{chosen?price(code,"ask"):"—"}</td>
              <td style={{padding:"11px 8px",fontVariantNumeric:"tabular-nums"}}>{chosen&&spread!==null?spread.toFixed(precision(code)):"—"}</td>
              <td style={{padding:"11px 8px",fontSize:11,color:!chosen?"#8294a9":quote?"#86efac":"#fbbf24"}}>{!chosen?"Not selected":quote?"Quote received":errors[code]||"Waiting for quote"}</td>
            </tr>;
          })}</tbody>
        </table>
      </div>
      <p style={{fontSize:11,color:"#8294a9",marginBottom:0}}>Select up to five. To replace a pair, uncheck one selected instrument and choose another, then hide this list.</p>
      </>}
    </div>
    {selected.length>0&&<div style={card}><b style={{fontSize:14}}>Selected quote details</b><div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))",gap:10,marginTop:12}}>{selected.map(code=><div key={code} style={{padding:12,border:"1px solid #2b4057",borderRadius:11}}><b>{code}</b><div style={{color:"#fb7185",fontSize:12,marginTop:8}}>BID {price(code,"bid")}</div><div style={{color:"#34d399",fontSize:12,marginTop:4}}>ASK {price(code,"ask")}</div><div style={{color:"#facc15",fontSize:12,marginTop:4}}>SPREAD {quotes[code]?(Number(quotes[code].ask)-Number(quotes[code].bid)).toFixed(precision(code)):"—"}</div><div style={{color:"#8294a9",fontSize:10,marginTop:7}}>{quotes[code]?.updated_at?new Date(quotes[code].updated_at).toLocaleString():errors[code]||"Waiting for quote"}</div></div>)}</div></div>}
  </section>;
}

export default function Home() {
  const [session,setSession]=useState(null),[profile,setProfile]=useState(null),[accountLoading,setAccountLoading]=useState(true);
  const [mode,setMode]=useState("login"),[email,setEmail]=useState(""),[password,setPassword]=useState(""),[fullName,setFullName]=useState("");
  const [plans,setPlans]=useState([]),[banks,setBanks]=useState([]),[payments,setPayments]=useState([]),[subscription,setSubscription]=useState(null);
  const [selectedPlan,setSelectedPlan]=useState(""),[amount,setAmount]=useState(""),[reference,setReference]=useState(""),[transferDate,setTransferDate]=useState(new Date().toISOString().slice(0,10));
  const [signals,setSignals]=useState([]),[symbol,setSymbol]=useState("XAUUSD"),[timeframe,setTimeframe]=useState("M15"),[candles,setCandles]=useState([]);
  const [instrumentCategory,setInstrumentCategory]=useState("All"),[instrumentSearch,setInstrumentSearch]=useState("");
  const [brokerInstruments,setBrokerInstruments]=useState([]),[catalogueInstruments,setCatalogueInstruments]=useState([]);
  const [siftingIOInstruments,setSiftingIOInstruments]=useState([]);
  const [pending,setPending]=useState([]),[bankForm,setBankForm]=useState({bank_name:"BOTIM PAY",account_name:"ARSHDEEP SINGH",iban:"",account_number:"971565107701",swift_code:"",instructions:"Send the subscription amount using BOTIM Pay, then submit the transaction reference and transfer date."}),[priceEdits,setPriceEdits]=useState({});
  const [tab,setTab]=useState("dashboard"),[mobileNavOpen,setMobileNavOpen]=useState(false),[message,setMessage]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false),[remaining,setRemaining]=useState(0);
  const [exnessStatus,setExnessStatus]=useState(null),[exnessLoading,setExnessLoading]=useState(false),[exnessQuote,setExnessQuote]=useState(null),[exnessQuoteLoading,setExnessQuoteLoading]=useState(false);
  const [validationState,setValidationState]=useState(null),[validationLoading,setValidationLoading]=useState(false),[validationSaving,setValidationSaving]=useState(false);
  const say=m=>{setMessage(m);setError("");}, bad=e=>{setError(e?.message||String(e));setMessage("");};
  const checkExness=async()=>{
    if(profile?.role!=="admin"||!session?.access_token){bad(new Error("Owner admin sign-in is required to check Exness."));return;}
    if(!API){bad(new Error("The API URL is not configured for this website."));return;}
    setExnessLoading(true);setExnessStatus(null);
    try{
      const response=await fetch(API+"/v1/market/exness/status",{method:"GET",headers:{Authorization:"Bearer "+session.access_token,Accept:"application/json"}});
      const data=await response.json().catch(()=>({message:"The API returned an unreadable response."}));
      if(!response.ok)throw new Error(data.detail||data.message||("Exness status request failed (HTTP "+response.status+")."));
      setExnessStatus(data);say("Exness connection check completed.");
    }catch(e){setExnessStatus({connected:false,status:"request_error",message:e?.message||String(e)});bad(e);}
    finally{setExnessLoading(false);}
  };
  const testExnessQuote=async()=>{
    if(profile?.role!=="admin"||!session?.access_token){bad(new Error("Owner admin sign-in is required to test Exness quotes."));return;}
    if(!API){bad(new Error("The API URL is not configured for this website."));return;}
    setExnessQuoteLoading(true);setExnessQuote(null);
    try{
      let lastError="The Exness quote did not arrive in time.";
      for(let attempt=0;attempt<12;attempt++){
        const response=await fetch(API+"/v1/market/exness/quote?symbol=EURUSD",{method:"GET",headers:{Authorization:"Bearer "+session.access_token,Accept:"application/json"},cache:"no-store"});
        const data=await response.json().catch(()=>({detail:"The API returned an unreadable response."}));
        if(response.ok&&Number(data.bid)>0&&Number(data.ask)>=Number(data.bid)){
          setExnessQuote(data);say("Live Exness EURUSD quote received.");return;
        }
        lastError=data.detail||data.message||("Exness quote request failed (HTTP "+response.status+").");
        if(response.status!==503)throw new Error(lastError);
        if(attempt<11)await new Promise(resolve=>setTimeout(resolve,1200));
      }
      throw new Error(lastError+" Check the WebSocket status and try again.");
    }catch(e){bad(e);}
    finally{setExnessQuoteLoading(false);}
  };
  const loadValidation=useCallback(async()=>{
    if(profile?.role!=="admin"||!session?.access_token||!API)return;
    setValidationLoading(true);
    try{
      const response=await fetch(API+"/v1/admin/strategy-validation",{headers:{Authorization:"Bearer "+session.access_token,Accept:"application/json"},cache:"no-store"});
      const body=await response.json().catch(()=>({detail:"Unreadable validation response"}));
      if(!response.ok)throw new Error(body.detail||"Could not load strategy validation controls.");
      setValidationState(body.settings||null);
    }catch(e){bad(e);}
    finally{setValidationLoading(false);}
  },[profile?.role,session?.access_token]);
  const saveBacktestEnabled=async(nextValue)=>{
    if(profile?.role!=="admin"||!session?.access_token||!API)return;
    setValidationSaving(true);
    try{
      const response=await fetch(API+"/v1/admin/strategy-validation",{method:"PATCH",headers:{Authorization:"Bearer "+session.access_token,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({backtest_enabled:nextValue})});
      const body=await response.json().catch(()=>({detail:"Unreadable validation response"}));
      if(!response.ok)throw new Error(body.detail||"Could not save backtest control.");
      setValidationState(body.settings||null);
      say(body.evidence_reset?"Backtest control saved. Previous test evidence and owner approval were reset.":"Backtest control saved.");
    }catch(e){bad(e);}
    finally{setValidationSaving(false);}
  };
  const load=useCallback(async(s)=>{
    if(!db||!s?.user){setAccountLoading(false);return;}
    setAccountLoading(true);
    try{
      const {data,error}=await db.from("profiles").select("*").eq("id",s.user.id).maybeSingle();
      if(error)throw error;
      if(!data||data.role!=="admin"){
        await db.auth.signOut({scope:"local"});
        setSession(null);
        throw new Error("This is a private, single-owner workspace. This account is not authorized.");
      }
      setProfile(data);
      setError("");
    }catch(e){setProfile(null);bad(e);}
    finally{setAccountLoading(false);}
  },[]);
  useEffect(()=>{
    if(!db){setError("Supabase is not configured. Add the two public Supabase settings to the Render website service.");setAccountLoading(false);return;}
    let active=true;
    // Restore the saved browser session before rendering the signed-out state.
    // Supabase stores the refresh token in localStorage and refreshes access tokens automatically.
    const {data:{subscription:sub}}=db.auth.onAuthStateChange((event,s)=>{
      if(!active)return;
      if(event==="INITIAL_SESSION"||event==="SIGNED_IN"||event==="TOKEN_REFRESHED"||event==="USER_UPDATED"||event==="SIGNED_OUT"){
        setSession(s);
        if(!s){setProfile(null);setSubscription(null);setAccountLoading(false);}
      }
    });
    db.auth.getSession().then(({data,error})=>{
      if(error) throw error;
      if(active) setSession(data.session);
    }).catch(e=>{if(active){bad(e);setAccountLoading(false);}});
    return ()=>{active=false;sub.unsubscribe();};
  },[]);
  useEffect(()=>{
    if(session) load(session);
    else setAccountLoading(false);
  },[session,load]);
  useEffect(()=>{
    if(profile?.role==="admin"&&session?.access_token)loadValidation();
    else setValidationState(null);
  },[profile?.role,session?.access_token,loadValidation]);
  const allowed=profile?.role==="admin";
  useEffect(()=>{
    if(!subscription||profile?.role==="admin"){setRemaining(0);return;}
    const checkExpiry=()=>{
      const seconds=Math.max(0,Math.ceil((new Date(subscription.expires_at).getTime()-Date.now())/1000));
      setRemaining(seconds);
      if(seconds===0){
        setSubscription(null);
        setSignals([]);
        setTab("charts");
      }
    };
    checkExpiry();
    const timer=setInterval(checkExpiry,1000);
    return()=>clearInterval(timer);
  },[subscription,profile?.role]);
  useEffect(()=>{
    if(!API)return;
    let active=true;
    fetch(API+"/v1/market/siftingio/instruments",{cache:"no-store"})
      .then(response=>{if(!response.ok)throw new Error("SiftingIO instrument directory unavailable");return response.json();})
      .then(body=>{if(active&&Array.isArray(body.items))setSiftingIOInstruments(body.items);})
      .catch(error=>console.warn("Could not load SiftingIO instrument directory",error));
    return()=>{active=false;};
  },[]);
  const loadBrokerInstruments=useCallback(async()=>{
    if(!session?.access_token||!API)return;
    try{
      const headers={Authorization:"Bearer "+session.access_token};
      const [catalogueResponse,liveResponse]=await Promise.all([
        fetch(API+"/v1/market/catalogue?limit=1000&offset=0",{headers,cache:"no-store"}),
        fetch(API+"/v1/market/symbols",{headers,cache:"no-store"})
      ]);
      if(catalogueResponse.ok){
        const first=await catalogueResponse.json();
        let all=Array.isArray(first.items)?first.items:[];
        let offset=all.length;
        while(first.limit===1000&&all.length===offset){
          const nextResponse=await fetch(API+"/v1/market/catalogue?limit=1000&offset="+offset,{headers,cache:"no-store"});
          if(!nextResponse.ok)break;
          const next=await nextResponse.json();
          const nextRows=Array.isArray(next.items)?next.items:[];
          all=all.concat(nextRows);
          offset+=nextRows.length;
          if(nextRows.length<1000)break;
        }
        setCatalogueInstruments(all);
      }
      if(liveResponse.ok){
        const body=await liveResponse.json();
        const items=Array.isArray(body.items)?body.items:[];
        setBrokerInstruments(items.map(x=>({
          symbol:x.symbol,category:x.category||"Other",
          tickVolume24h:Number(x.tick_volume_24h||0),
          liquidityPreferred:!!x.liquidity_preferred,
          liveFeedAvailable:true
        })));
      }
    }catch(e){console.warn("Could not load permanent instrument catalogue or MT5 feed status",e);}
  },[session?.access_token]);
  useEffect(()=>{
    if(!allowed||!session?.access_token)return;
    loadBrokerInstruments();
    const timer=setInterval(loadBrokerInstruments,30000);
    return()=>clearInterval(timer);
  },[allowed,session?.access_token,loadBrokerInstruments]);
  const refresh=useCallback(async()=>{
    if(!session?.access_token||!allowed||!API)return;
    try{
      const headers={Authorization:"Bearer "+session.access_token};
      const a=await fetch(API+"/v1/signals",{headers,cache:"no-store"});
      if(a.ok){const j=await a.json();setSignals(j.items||[]);}
    }catch(e){console.warn(e);}
  },[session,allowed,symbol,timeframe]);
  useEffect(()=>{refresh();if(!allowed)return;const t=setInterval(refresh,15000);return()=>clearInterval(t);},[refresh,allowed]);
  const chosen=plans.find(p=>p.id===selectedPlan);
  // Only verified master-catalogue matches from the currently connected MT5 broker are shown.
  // Unmatched and ambiguous broker symbols are declined by the API.
  const instrumentCatalog=siftingIOInstruments.length
    ? siftingIOInstruments.map(item=>({...item,brokerSymbol:item.symbol,liveFeedAvailable:false}))
    : catalogueInstruments.map(item=>({
        ...item, symbol:item.symbol, brokerSymbol:item.broker_symbol||item.symbol,
        liveFeedAvailable:!!item.live_feed_available,
        category:item.category==="Metals"?"Precious Metals":item.category
      })).filter(item=>item.liveFeedAvailable).filter(item=>supportedInstrumentCategories.has(item.category));
  const selectedInstrument=instrumentCatalog.find(item=>item.symbol===symbol);
  const visibleInstruments=instrumentCatalog.filter(item=>(instrumentCategory==="All"||item.category===instrumentCategory)&&((item.symbol||"").toLowerCase().includes(instrumentSearch.trim().toLowerCase())||(item.display_name||"").toLowerCase().includes(instrumentSearch.trim().toLowerCase())));
  const visibleInstrumentGroups=instrumentCategories.filter(c=>c!=="All").map(category=>({category,items:visibleInstruments.filter(item=>item.category===category)})).filter(group=>group.items.length);
  const chartSymbolIsVisible=instrumentCatalog.some(item=>item.symbol===symbol);
  
  useEffect(()=>{
    if(instrumentCatalog.length&&!chartSymbolIsVisible){
      setSymbol(instrumentCatalog[0].symbol);
      setInstrumentCategory("All");
    }
  },[instrumentCatalog.length,chartSymbolIsVisible]);
  const activeName=subscription?.plans?.name||"No active subscription";
  const remainingLabel=[Math.floor(remaining/3600),Math.floor((remaining%3600)/60),remaining%60].map(v=>String(v).padStart(2,"0")).join(":");
  const trialAlreadyUsed=payments.some(p=>p.plans?.code==="trial24h"&&["pending","approved"].includes(p.status));
  const field=(label,value,onChange,type="text",placeholder="")=><label style={{display:"block",fontSize:13,color:"#cbd5e1",marginTop:11}}>{label}<input style={input} type={type} value={value} onChange={e=>onChange(e.target.value)} placeholder={placeholder}/></label>;
  async function importXmCatalogue(){
    if(!session?.access_token||!API)return;
    setBusy(true);
    try{
      const response=await fetch(API+"/v1/admin/market/catalogue/import-xm",{method:"POST",headers:{Authorization:"Bearer "+session.access_token}});
      const body=await response.json();
      if(!response.ok)throw new Error(body.detail||"XM catalogue import failed");
      const summary=Object.entries(body.category_counts||{}).map(([name,count])=>name+": "+count).join(", ");
      say("Imported "+body.rows_upserted+" XM instruments. "+summary);
      await loadBrokerInstruments();
    }catch(e){bad(e);}
    finally{setBusy(false);}
  }
  async function auth(e){
    e.preventDefault();setBusy(true);
    try{
      if(!db)throw new Error("Supabase sign-in is not configured.");
      const {data,error}=await db.auth.signInWithPassword({email:email.trim().toLowerCase(),password});
      if(error)throw error;
      if(!data.user)throw new Error("No authenticated account was returned.");
      setSession(data.session);
      await load(data.session);
      say("Private owner workspace sign-in completed.");
    }catch(e){bad(e);}finally{setBusy(false);}
  }
  async function logout(){
    // Signing out does not revoke the personal bridge token. Its original
    // server-side 10-minute expiry continues while the user is signed out.
    await db.auth.signOut({scope:"local"});
    setSession(null);setProfile(null);setTab("dashboard");
  }
  async function sendPayment(e){
    e.preventDefault();setBusy(true);
    try{
      if(!chosen||Number(amount)<=0||Number(amount)!==Number(chosen.price))throw new Error("Enter the exact price of the selected plan.");
      const {error}=await db.rpc("submit_payment_request",{p_plan_id:chosen.id,p_amount:Number(amount),p_transaction_reference:reference.trim(),p_transfer_date:transferDate});
      if(error)throw error;
      say("BOTIM payment submitted. Your 24-hour trial or subscription starts only after admin approval.");setReference("");await load(session);
    }catch(e){bad(e);}finally{setBusy(false);}
  }
  async function approve(id){
    setBusy(true);try{const {error}=await db.rpc("admin_approve_payment",{p_payment_id:id});if(error)throw error;say("Payment approved. Access is now active; a 24-hour trial expires automatically from its approval time.");await load(session);}catch(e){bad(e);}finally{setBusy(false);}
  }
  async function reject(id){
    setBusy(true);try{const {error}=await db.from("payments").update({status:"rejected",reviewed_by:session.user.id,reviewed_at:new Date().toISOString()}).eq("id",id);if(error)throw error;say("Payment rejected.");await load(session);}catch(e){bad(e);}finally{setBusy(false);}
  }
  async function savePrice(p){
    setBusy(true);try{const price=Number(priceEdits[p.id]??p.price);if(price<=0)throw new Error("Set a price above zero.");const {error}=await db.from("plans").update({price,is_active:true}).eq("id",p.id);if(error)throw error;say("Plan price saved.");await load(session);}catch(e){bad(e);}finally{setBusy(false);}
  }
  async function saveBank(e){
    e.preventDefault();setBusy(true);try{const {error}=await db.from("bank_details").insert({...bankForm,is_active:true});if(error)throw error;setBankForm({bank_name:"BOTIM PAY",account_name:"ARSHDEEP SINGH",iban:"",account_number:"971565107701",swift_code:"",instructions:"Send the subscription amount using BOTIM Pay. Enter your transaction reference and submit the transaction reference and transfer date."});say("Bank details saved.");await load(session);}catch(e){bad(e);}finally{setBusy(false);}
  }
  async function removeBank(id){
    if(!window.confirm("Remove this payment method from the subscription page?"))return;
    setBusy(true);
    try{
      const {error}=await db.from("bank_details").update({is_active:false}).eq("id",id).eq("is_active",true);
      if(error)throw error;
      say("Payment method removed from the subscription page. Existing payment records are unchanged.");
      await load(session);
    }catch(e){bad(e);}finally{setBusy(false);}
  }
  const nav=[["dashboard","Dashboard"],["charts","Live charts"],["calculator","P/L calculator"],["signals","Signals"],["pairs","Find Pairs"],["prices","Bid / Ask Prices"],["bridge","My MT5 Bridge"],["central","Central MT5 Feed"],["exness","Exness connection"],["admin","Strategy & Backtesting"]];
  const title={fontSize:20,margin:"0 0 14px"};  const title={fontSize:20,margin:"0 0 14px"};
  return <main style={{maxWidth:1440,minHeight:"100vh",margin:"0 auto",padding:"22px clamp(12px,2.4vw,32px) 64px",color:"#f1f5f9",background:"radial-gradient(ellipse at 12% 0%,rgba(14,165,233,.09),transparent 34%),radial-gradient(ellipse at 95% 15%,rgba(16,185,129,.06),transparent 28%)"}}>
    <header style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:14,flexWrap:"wrap",marginBottom:24,padding:"15px 18px",border:"1px solid #26384d",borderRadius:18,background:"rgba(8,15,27,.88)",backdropFilter:"blur(14px)",boxShadow:"0 12px 30px rgba(0,0,0,.2)"}}>
      <div><div style={{display:"flex",alignItems:"center",gap:9}}><span style={{display:"inline-grid",placeItems:"center",width:34,height:34,borderRadius:11,background:"linear-gradient(135deg,#38bdf8,#0f766e)",color:"#04111d",fontWeight:950}}>DX</span><div style={{color:"#7dd3fc",fontSize:11,letterSpacing:2.5,fontWeight:900}}>DXB BOT SIGNALS</div></div><h1 style={{fontSize:"clamp(22px,3vw,30px)",margin:"8px 0 4px",letterSpacing:"-.7px"}}>Personal trading workspace</h1><div style={muted}>Private owner access · Market charts · MT5 bridge · Strategy research</div></div>
      {session?<div style={{display:"flex",gap:10,alignItems:"center",flexWrap:"wrap"}}><span style={muted}>{session.user.email}</span><button style={{...button,background:"#263244",color:"#e5e7eb"}} onClick={logout}>Sign out</button></div>:<span style={{border:"1px solid #334155",borderRadius:20,padding:"8px 12px",color:"#fbbf24",fontSize:12}}>MEMBERSHIP ACCESS</span>}
    </header>
    {message&&<div style={{...panel,borderColor:"#166534",color:"#86efac",marginBottom:14}}>{message}</div>}
    {error&&<div style={{...panel,borderColor:"#9f1239",color:"#fda4af",marginBottom:14}}>{error}</div>}
    {!session?<section style={{...panel,maxWidth:520,margin:"9vh auto 0",padding:"clamp(22px,5vw,38px)"}}>
      <h2 style={{...title,fontSize:25}}>Owner sign in</h2>
      <p style={{...muted,lineHeight:1.7}}>This is a private, single-owner workspace. Public registration, memberships, subscriptions and customer payments are not available.</p>
      <form onSubmit={auth}>
        {field("Owner email",email,setEmail,"email","Your authorized email address")}
        {field("Password",password,setPassword,"password","Your private password")}
        <button disabled={busy||!email.trim()||!password} style={{...button,width:"100%",marginTop:18,opacity:busy?0.65:1}}>{busy?"Signing in…":"Sign in to private workspace"}</button>
      </form>
      <div style={{...muted,marginTop:16,borderTop:"1px solid #26384d",paddingTop:13}}>Only an account with the owner administrator role can enter.</div>
    </section>:!profile?<section style={panel}>{accountLoading?"Loading your account…":(error||"Account details could not be loaded. Please sign out and sign in again.")}<div style={{marginTop:12,display:"flex",gap:8,flexWrap:"wrap"}}><button style={{...button,opacity:accountLoading?0.65:1}} disabled={accountLoading} onClick={()=>{if(session)load(session);else bad(new Error("Your sign-in session is missing. Please sign out and sign in again."));}}>{accountLoading?"Retrying…":"Retry account loading"}</button><button style={{...button,background:"#263244",color:"#e5e7eb"}} onClick={logout}>Sign out</button></div></section>:<>
      <div className="workspace-navigation">
        <button type="button" className="mobile-menu-toggle" aria-expanded={mobileNavOpen} aria-controls="mobile-workspace-menu" onClick={()=>setMobileNavOpen(v=>!v)}>{mobileNavOpen?"✕ Close menu":"☰ Menu"} <span>{nav.find(([id])=>id===tab)?.[1]||"Workspace"}</span></button>
        <nav className="desktop-workspace-nav" aria-label="Workspace navigation" role="tablist">{nav.map(([id,label])=><button role="tab" aria-selected={tab===id} key={id} onClick={()=>{setTab(id);setMobileNavOpen(false);}} style={{whiteSpace:"nowrap",flex:"0 0 auto",border:"1px solid "+(tab===id?"#0ea5e9":"#26384d"),background:tab===id?"linear-gradient(135deg,rgba(14,165,233,.22),rgba(15,118,110,.16))":"#0d1726",color:tab===id?"#bae6fd":"#a8b7c9",borderRadius:11,padding:"11px 15px",fontSize:13,fontWeight:tab===id?850:650,cursor:"pointer",boxShadow:tab===id?"inset 0 0 0 1px rgba(56,189,248,.12)":"none"}}>{label}</button>)}</nav>
        {mobileNavOpen&&<nav id="mobile-workspace-menu" className="mobile-workspace-menu" aria-label="Mobile workspace navigation">{nav.map(([id,label])=><button type="button" key={id} aria-current={tab===id?"page":undefined} onClick={()=>{setTab(id);setMobileNavOpen(false);}}>{label}{tab===id?" ✓":""}</button>)}</nav>}
      </div>
      <style jsx>{`
        .workspace-navigation{margin-bottom:18px}
        .desktop-workspace-nav{display:flex;gap:9px;overflow-x:auto;padding:10px;border:1px solid #26384d;border-radius:16px;background:rgba(8,15,27,.9);box-shadow:0 10px 28px rgba(0,0,0,.16);scrollbar-width:thin}
        .mobile-menu-toggle,.mobile-workspace-menu{display:none}
        @media(max-width:700px){
          .desktop-workspace-nav{display:none}
          .mobile-menu-toggle{display:flex;width:100%;min-height:50px;align-items:center;justify-content:space-between;gap:12px;padding:12px 15px;border:1px solid #25627e;border-radius:13px;background:#0d1b2c;color:#bae6fd;font-size:15px;font-weight:850;text-align:left}
          .mobile-menu-toggle span{font-size:12px;color:#94a3b8;font-weight:600}
          .mobile-workspace-menu{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:9px;padding:10px;border:1px solid #26384d;border-radius:14px;background:#081321;max-height:60vh;overflow-y:auto}
          .mobile-workspace-menu button{min-height:48px;padding:11px 10px;border:1px solid #26384d;border-radius:10px;background:#101e30;color:#dbeafe;text-align:left;font-size:13px;font-weight:700}
          .mobile-workspace-menu button[aria-current="page"]{border-color:#0ea5e9;background:#12304a;color:#bae6fd}
        }
      `}</style>
      {tab==="dashboard"&&<section style={{display:"grid",gap:14}}>
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(190px,1fr))",gap:12}}>
          <div style={panel}><div style={muted}>WORKSPACE</div><b>Private · Owner only</b><div style={muted}>{profile.email}</div></div>
          <div style={panel}><div style={muted}>LIVE SIGNAL ENGINE</div><b style={{color:"#fbbf24"}}>DISABLED</b><div style={muted}>No automatic signal publication</div></div>
          <div style={panel}><div style={muted}>BROKER EXECUTION</div><b style={{color:"#86efac"}}>DISABLED</b><div style={muted}>Analysis only · No orders placed</div></div>
        </div>
        <section style={panel}><h2 style={title}>Your trading workspace</h2><p style={{...muted,lineHeight:1.7}}>Monitor market charts, forex and crypto pairs, gold and silver, Bid/Ask prices, your personal MT5 bridge, Exness connectivity and strategy validation reports. Backtests remain private research and never become live signals automatically.</p>
        <div style={{display:"flex",gap:9,flexWrap:"wrap"}}><button style={button} onClick={()=>setTab("charts")}>Open live charts</button><button style={{...button,background:"#263244",color:"#e5e7eb"}} onClick={()=>setTab("admin")}>Strategy &amp; backtesting</button></div></section>
      </section>}
      {tab==="pairs"&&      {tab==="pairs"&&<section style={{display:"grid",gap:14}}>
        <section style={panel}><h2 style={title}>Find a trading pair</h2><p style={muted}>Browse every supported forex pair, cryptocurrency pair, gold and silver instrument. Select a symbol to open its chart.</p><div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))",gap:10}}><label style={muted}>Category<select style={input} value={instrumentCategory} onChange={e=>setInstrumentCategory(e.target.value)}>{instrumentCategories.map(x=><option key={x}>{x}</option>)}</select></label><label style={muted}>Search pairs<input style={input} value={instrumentSearch} onChange={e=>setInstrumentSearch(e.target.value)} placeholder="e.g. EURUSD, BTCUSD, XAUUSD"/></label></div></section>
        {visibleInstrumentGroups.length?visibleInstrumentGroups.map(group=><section key={group.category} style={panel}><h3 style={{fontSize:16,margin:"0 0 12px",color:"#7dd3fc"}}>{group.category} <span style={muted}>({group.items.length})</span></h3><div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(125px,1fr))",gap:8}}>{group.items.map(item=><button type="button" key={item.symbol} onClick={()=>{setSymbol(item.symbol);setTab("charts");setMobileNavOpen(false);}} style={{minHeight:48,padding:"10px 9px",border:"1px solid #2b4058",borderRadius:10,background:symbol===item.symbol?"#12334b":"#0a1524",color:symbol===item.symbol?"#7dd3fc":"#dbeafe",fontWeight:800,fontSize:13}}>{item.symbol}</button>)}</div></section>):<section style={panel}><p style={muted}>No supported pairs match your search.</p></section>}
      </section>}
      {tab==="prices"&&<BidAskPrices api={API} token={session.access_token} instruments={siftingIOInstruments}/>}
      {tab==="bridge"&&<BridgeConnection db={db} session={session} api={API} onMessage={say} onError={m=>bad(new Error(m))}/>}
      {tab==="central"&&profile?.role==="admin"&&<CentralBridgeConnection db={db} session={session} api={API} onMessage={say} onError={m=>bad(new Error(m))}/>}
      {tab==="charts"&&<section style={{display:"grid",gap:14}}><div style={panel}><div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(165px,1fr))",gap:12,alignItems:"end"}}><label style={muted}>Instrument category<select style={input} value={instrumentCategory} onChange={e=>setInstrumentCategory(e.target.value)}>{instrumentCategories.map(x=><option key={x}>{x}</option>)}</select></label><label style={muted}>Search instruments<input style={input} value={instrumentSearch} onChange={e=>setInstrumentSearch(e.target.value)} placeholder="Search symbol e.g. EURUSD"/></label><label style={muted}>Instrument<select style={input} value={symbol} onChange={e=>setSymbol(e.target.value)}>{visibleInstrumentGroups.map(group=><optgroup key={group.category} label={group.category}>{group.items.map(x=><option key={x.symbol} value={x.symbol}>{x.symbol}{x.display_name&&x.display_name!==x.symbol?" · "+x.display_name:""}{" · EXNESS LIVE"}{x.category==="Forex"?(x.liquidityPreferred?" · HIGH ACTIVITY":" · LOW ACTIVITY"):""}</option>)}</optgroup>)}</select></label><label style={muted}>Timeframe<select style={input} value={timeframe} onChange={e=>setTimeframe(e.target.value)}>{timeframes.map(x=><option key={x}>{x}</option>)}</select></label><button style={{...button,alignSelf:"end"}} onClick={refresh}>Refresh chart</button></div><div style={{...muted,marginTop:10}}>All charts use Exness live market data for supported instruments. The MT5 bridge is not required for chart market data.</div></div><div style={panel}><div style={muted}>{symbol} · {timeframe} · INDEPENDENT LIVE CHART</div><MarketChart api={API} token={session.access_token} symbol={symbol} feedSymbol={symbol} timeframe={timeframe} onTimeframeChange={setTimeframe} instruments={instrumentCatalog} onSymbolChange={setSymbol} previewOnly={!allowed}/></div></section>}
      {allowed&&tab==="calculator"&&<ProfitLossCalculator instruments={instrumentCatalog}/>} 
      {allowed&&tab==="signals"&&<section style={panel}><h2 style={title}>Latest trading analysis</h2>{signals.length?signals.map(x=><div key={x.symbol+x.timeframe} style={{borderTop:"1px solid #263244",padding:"14px 0",display:"flex",gap:16,justifyContent:"space-between",flexWrap:"wrap"}}><b>{x.symbol} · {x.timeframe}</b><span>{x.analysis?.trend}</span><strong style={{color:x.analysis?.signal==="BUY_CANDIDATE"?"#34d399":x.analysis?.signal==="SELL_CANDIDATE"?"#fb7185":"#fbbf24"}}>{x.analysis?.signal}</strong><span>{x.last_price}</span></div>):<p style={muted}>No MT5 data received yet. The Windows bridge must be running and connected to your MT5 terminal.</p>}</section>}
      {tab==="exness"&&profile?.role==="admin"&&<section style={{...panel,display:"grid",gap:14}}><div><div style={{color:"#7dd3fc",fontSize:11,fontWeight:900,letterSpacing:2}}>OWNER-ONLY DIAGNOSTICS</div><h2 style={title}>Exness read-only market connection</h2><p style={{...muted,lineHeight:1.65}}>Check whether the configured Exness API key can access the Trading API. This check only verifies account access; it cannot place, modify or close trades. Your API key and private signing key are never displayed.</p></div><div style={{display:"flex",gap:10,alignItems:"center",flexWrap:"wrap"}}><button type="button" disabled={exnessLoading} onClick={checkExness} style={{...button,opacity:exnessLoading?0.65:1}}>{exnessLoading?"Checking Exness…":"Check connection"}</button><button type="button" disabled={exnessQuoteLoading} onClick={testExnessQuote} style={{...button,background:"#0f766e",color:"#ecfdf5",opacity:exnessQuoteLoading?0.65:1}}>{exnessQuoteLoading?"Requesting EURUSD…":"Test Exness live quote"}</button><span style={muted}>Requests EURUSD and waits briefly for the first live tick.</span></div>{exnessQuote&&<div style={{padding:14,borderRadius:12,border:"1px solid #166534",background:"rgba(6,78,59,.18)"}}><div style={{fontWeight:850,color:"#6ee7b7",marginBottom:8}}>LIVE EXNESS QUOTE · {exnessQuote.symbol||"EURUSD"}</div><div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(130px,1fr))",gap:10}}><div><div style={muted}>BID</div><div style={{fontSize:20,fontWeight:850,color:"#fb7185",fontVariantNumeric:"tabular-nums"}}>{Number(exnessQuote.bid).toFixed(5)}</div></div><div><div style={muted}>ASK</div><div style={{fontSize:20,fontWeight:850,color:"#34d399",fontVariantNumeric:"tabular-nums"}}>{Number(exnessQuote.ask).toFixed(5)}</div></div><div><div style={muted}>SPREAD</div><div style={{fontSize:16,fontWeight:800,fontVariantNumeric:"tabular-nums"}}>{Number(exnessQuote.spread??(exnessQuote.ask-exnessQuote.bid)).toFixed(5)}</div></div></div><div style={{...muted,marginTop:8}}>Source: Exness · Updated: {exnessQuote.updated_at||"just now"}</div></div>}{exnessStatus&&<div style={{padding:14,borderRadius:12,border:"1px solid "+(exnessStatus.connected?"#166534":"#854d0e"),background:exnessStatus.connected?"rgba(6,78,59,.18)":"rgba(120,53,15,.14)"}}><div style={{fontWeight:850,color:exnessStatus.connected?"#6ee7b7":"#fbbf24",marginBottom:8}}>{exnessStatus.connected?"CONNECTED":"NOT CONNECTED"}</div><div style={{...muted,color:"#cbd5e1"}}>Status: {exnessStatus.status||"unknown"}</div>{exnessStatus.http_status&&<div style={muted}>HTTP status: {exnessStatus.http_status}</div>}{exnessStatus.message&&<p style={{margin:"8px 0 0",color:"#fcd34d",fontSize:13,lineHeight:1.6}}>{exnessStatus.message}</p>}{Array.isArray(exnessStatus.missing)&&exnessStatus.missing.length>0&&<p style={{margin:"8px 0 0",color:"#fcd34d",fontSize:13}}>Missing Render settings: {exnessStatus.missing.join(", ")}</p>}{exnessStatus.websocket&&<div style={muted}>Live tick stream: {exnessStatus.websocket}</div>}{Number.isFinite(exnessStatus.cached_quotes)&&<div style={muted}>Cached live quotes: {exnessStatus.cached_quotes}</div>}{exnessStatus.note&&<p style={{margin:"8px 0 0",color:"#94a3b8",fontSize:12,lineHeight:1.6}}>{exnessStatus.note}</p>}</div>}<div style={{borderTop:"1px solid #26384d",paddingTop:12,...muted}}>Existing SiftingIO charts and the personal MT5 bridge remain unchanged. Exness is not shown to members by this diagnostic panel.</div></section>}
      {tab==="admin"&&profile.role==="admin"&&<div style={{display:"grid",gap:14}}>
        <section style={{...panel,display:"grid",gap:13}}>
          <div><div style={{color:"#7dd3fc",fontSize:11,fontWeight:900,letterSpacing:2}}>OWNER-ONLY STRATEGY VALIDATION</div><h2 style={title}>Backtest &amp; retest controls</h2><p style={{...muted,lineHeight:1.65,marginBottom:0}}>These controls govern the research approval workflow only. They do not start the scanner, publish signals or place trades. Strategy: <b>baseline-v0.1</b> · Supertrend ATR 20 / factor 2.0.</p></div>
          {validationLoading?<p style={muted}>Loading saved validation settings…</p>:validationState?<>
            <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(180px,1fr))",gap:10}}>
              <div style={{padding:13,border:"1px solid #2b4057",borderRadius:11,background:"#0a1422"}}><div style={muted}>BACKTEST SWITCH</div><b style={{display:"block",marginTop:6,color:validationState.backtest_enabled?"#86efac":"#fbbf24"}}>{validationState.backtest_enabled?"ON":"OFF"}</b><button type="button" disabled={validationSaving} onClick={()=>saveBacktestEnabled(!validationState.backtest_enabled)} style={{...button,marginTop:10,opacity:validationSaving?0.6:1}}>{validationSaving?"Saving…":validationState.backtest_enabled?"Turn backtest OFF":"Turn backtest ON"}</button></div>
              <div style={{padding:13,border:"1px solid #2b4057",borderRadius:11,background:"#0a1422"}}><div style={muted}>INDEPENDENT RETEST</div><b style={{display:"block",marginTop:6,color:"#86efac"}}>MANDATORY · ON</b><div style={{...muted,marginTop:8}}>Must use a different historical period. This requirement cannot be disabled here.</div></div>
              <div style={{padding:13,border:"1px solid #2b4057",borderRadius:11,background:"#0a1422"}}><div style={muted}>OWNER APPROVAL</div><b style={{display:"block",marginTop:6,color:validationState.owner_approved?"#86efac":"#fbbf24"}}>{validationState.owner_approved?"APPROVED FOR REVIEW":"REQUIRED"}</b><div style={{...muted,marginTop:8}}>Approval remains locked until both test stages pass.</div></div>
            </div>
            <div style={{padding:13,border:"1px solid #34465d",borderRadius:11,background:"#081321"}}>
              <div style={muted}>CURRENT VALIDATION STAGE</div><b style={{display:"block",marginTop:6,fontSize:16,color:"#7dd3fc"}}>{validationState.stage?.replaceAll("_"," ")||"UNKNOWN"}</b>
              <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(160px,1fr))",gap:9,marginTop:12}}>
                <div style={muted}>Backtest: <b style={{color:validationState.backtest_passed?"#86efac":"#fbbf24"}}>{validationState.backtest_passed?"Passed":"Not completed"}</b>{validationState.backtest_period&&<div>{validationState.backtest_period}</div>}</div>
                <div style={muted}>Retest: <b style={{color:validationState.retest_passed?"#86efac":"#fbbf24"}}>{validationState.retest_passed?"Passed":"Not completed"}</b>{validationState.retest_period&&<div>{validationState.retest_period}</div>}</div>
              </div>
              <p style={{...muted,marginBottom:0,marginTop:12}}>No test evidence has been accepted yet. The next development step is connecting actual historical replay reports to these saved controls. A green approval state will mean eligible for signal review only, never automatic trading.</p>
            </div>
            <button type="button" onClick={loadValidation} disabled={validationLoading||validationSaving} style={{...button,justifySelf:"start",background:"#263244",color:"#e5e7eb"}}>Refresh saved controls</button>
          </>:<p style={muted}>Validation settings are unavailable. Check the API and Supabase migration.</p>}
        </section>
        <section style={panel}><BacktestReportsPanel api={API} token={session.access_token}/></section>
        <section style={panel}><h2 style={title}>Pending bank transfers</h2>{pending.length?pending.map(p=><div key={p.id} style={{borderTop:"1px solid #263244",padding:"14px 0",display:"flex",gap:12,justifyContent:"space-between",flexWrap:"wrap"}}><div><b>{p.payer?.full_name||p.payer?.email||p.user_id}</b><div style={muted}>{p.plans?.name} · {Number(p.amount).toFixed(2)} AED · {p.transfer_date}</div><div style={muted}>Reference: {p.transaction_reference}</div></div><div style={{display:"flex",gap:8,alignItems:"center"}}><button disabled={busy} onClick={()=>approve(p.id)} style={button}>Approve</button><button disabled={busy} onClick={()=>reject(p.id)} style={{...button,background:"#7f1d1d",color:"#fee2e2"}}>Reject</button></div></div>):<p style={muted}>No pending payments.</p>}</section><section style={panel}><h2 style={title}>Plan pricing (AED)</h2>{plans.map(p=><div key={p.id} style={{display:"flex",gap:10,alignItems:"center",marginBottom:10,flexWrap:"wrap"}}><b style={{minWidth:95}}>{p.name}</b><span style={muted}>{p.duration_days} days</span><input type="number" min="0.01" step="0.01" value={priceEdits[p.id]??p.price} onChange={e=>setPriceEdits(v=>({...v,[p.id]:e.target.value}))} style={{...input,width:130,margin:0}}/><button style={button} onClick={()=>savePrice(p)}>Save price</button></div>)}</section><section style={panel}><h2 style={title}>Payment methods</h2><p style={muted}>Active methods are shown to members on the Subscription page. Removing a method hides it from new payments without deleting historical payment records.</p>{banks.length?banks.map(b=><div key={b.id} style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap",padding:"12px 0",borderTop:"1px solid #263244"}}><div><b>{b.bank_name}</b><div style={muted}>{b.account_name}{b.account_number?" · "+b.account_number:""}{b.iban?" · "+b.iban:""}</div>{b.instructions&&<div style={muted}>{b.instructions}</div>}</div><button type="button" disabled={busy} onClick={()=>removeBank(b.id)} style={{...button,background:"#7f1d1d",color:"#fee2e2",boxShadow:"none"}}>Remove method</button></div>):<p style={muted}>No active payment methods.</p>}<h3 style={{fontSize:16,margin:"18px 0 6px"}}>Add payment method</h3><form onSubmit={saveBank} style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(210px,1fr))",gap:10}}>{field("Payment method",bankForm.bank_name,v=>setBankForm(s=>({...s,bank_name:v})))}{field("Recipient name",bankForm.account_name,v=>setBankForm(s=>({...s,account_name:v})))}{field("Account / wallet number",bankForm.account_number,v=>setBankForm(s=>({...s,account_number:v})))}{field("IBAN (optional)",bankForm.iban,v=>setBankForm(s=>({...s,iban:v})))}{field("SWIFT code (optional)",bankForm.swift_code,v=>setBankForm(s=>({...s,swift_code:v})))}{field("Payment instructions",bankForm.instructions,v=>setBankForm(s=>({...s,instructions:v})))}<button style={{...button,alignSelf:"end"}} disabled={busy}>Add payment method</button></form></section></div>}
    </>}
    <p style={{...muted,marginTop:24}}>Tick volume is broker-provided activity, not centralized traded volume. Signals are analytical candidates, not guaranteed profit. Automatic trade execution is disabled.</p>
  </main>;
}