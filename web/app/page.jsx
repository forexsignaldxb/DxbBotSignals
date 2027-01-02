"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@supabase/supabase-js";
import MarketChart from "./components/MarketChart";
import ProfitLossCalculator from "./components/ProfitLossCalculator";
import ExnessSignalFeed from "./components/ExnessSignalFeed";
import MarketWatch from "./components/MarketWatch";
import ManualPositions from "./components/ManualPositions";
import DemoAccounts from "./components/DemoAccounts";
import DemoTradingTerminal from "./components/DemoTradingTerminal";
import ExnessInstrumentSync from "./components/ExnessInstrumentSync";
import EconomicNews from "./components/EconomicNews";
import GeminiMarketPredictions from "./components/GeminiMarketPredictions";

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
const timeframes = ["M1","M3","M5","M10","M15","M30","H1","H2","H4","D1","W1","MN1"];

const instrumentCategories = ["All","Forex","Commodities","Metals","Precious Metals","Crypto","Indices","Energies"];
const majorForexPairs = new Set(["EURUSD","GBPUSD","USDJPY","USDCHF","AUDUSD","USDCAD","NZDUSD"]);
const supportedInstrumentCategories = new Set(["Forex","Commodities","Metals","Precious Metals","Crypto","Indices","Energies"]);

function instrumentCategoryFor(value) {
  const rawSymbol=String(value||"").toUpperCase().replace(/[^A-Z0-9]/g,"");
  const symbol=rawSymbol.length>6?rawSymbol.replace(/[MCRZ]$/,""):rawSymbol;
  if(/^(XAU|GOLD|XAG|SILVER)/.test(symbol)) return "Precious Metals";
  if(/^(BTC|ETH|XRP|SOL|ADA|DOGE|LTC|BCH|DOT|AVAX|LINK|BNB|ETC|NEAR|ATOM|UNI|APT|FIL|ICP|SUI|TON|SHIB|TRX|XLM)/.test(symbol)) return "Crypto";
  if(/^(US30|US500|USTEC|NAS100|SPX500|UK100|DE30|DE40|GER40|FRA40|FR40|JP225|HK50|AUS200|EU50|STOXX50|CH20|ES35|IT40|SA40|DXY)/.test(symbol)) return "Indices";
  if(/^(USOIL|UKOIL|XNG|NATGAS|BRENT|WTI|NGAS|GAS)/.test(symbol)) return "Energies";
  return "Forex";
}

function canonicalInstrumentSymbol(value) {
  const raw=String(value||"").trim().toUpperCase().split(/[.#\s]/)[0].replace(/[\\/_-]/g,"");
  const aliases={GOLD:"XAUUSD",XAUUSD:"XAUUSD",SILVER:"XAGUSD",XAGUSD:"XAGUSD",};
  return aliases[raw]||raw;
}

function Chart({items=[]}) {
  const data=items.slice(-80);
  if(!data.length) return <div style={{...panel,color:"#94a3b8"}}>No Exness candles received yet. Live market data will appear when available.</div>;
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
      <text x="28" y="236" fill="#8ba7bf" fontSize="11" letterSpacing="2">{variant==="bridge"?"FUTURE INTEGRATION CONCEPT  /  NOT CONNECTED":variant==="indicators"?"TECHNICAL ANALYSIS TOOLKIT":"MARKET STRUCTURE  /  PRICE ACTION"}</text>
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

export default function Home() {
  const [session,setSession]=useState(null),[profile,setProfile]=useState(null),[accountLoading,setAccountLoading]=useState(true);
  const [mode,setMode]=useState("login"),[email,setEmail]=useState(""),[password,setPassword]=useState(""),[fullName,setFullName]=useState("");
  const [plans,setPlans]=useState([]),[banks,setBanks]=useState([]),[payments,setPayments]=useState([]),[subscription,setSubscription]=useState(null);
  const [selectedPlan,setSelectedPlan]=useState(""),[amount,setAmount]=useState(""),[reference,setReference]=useState(""),[transferDate,setTransferDate]=useState(new Date().toISOString().slice(0,10));
  const [symbol,setSymbol]=useState(""),[timeframe,setTimeframe]=useState("M15"),[candles,setCandles]=useState([]);
  const [chartPanels,setChartPanels]=useState(()=>Array.from({length:4},(_,i)=>({id:`chart-${i+1}`,symbol:"",timeframe:"M15"})));
  const [chartDefaultsApplied,setChartDefaultsApplied]=useState(false);
  const [instrumentCategory,setInstrumentCategory]=useState("All"),[instrumentSearch,setInstrumentSearch]=useState("");
  const [exnessInstruments,setExnessInstruments]=useState([]),[exnessTradableInstruments,setExnessTradableInstruments]=useState([]),[exnessCatalogueLoading,setExnessCatalogueLoading]=useState(false),[exnessCatalogueError,setExnessCatalogueError]=useState(""),[exnessCatalogueRetry,setExnessCatalogueRetry]=useState(0);
  const [pending,setPending]=useState([]),[bankForm,setBankForm]=useState({bank_name:"BOTIM PAY",account_name:"ARSHDEEP SINGH",iban:"",account_number:"971565107701",swift_code:"",instructions:"Send the subscription amount using BOTIM Pay, then submit the transaction reference and transfer date."}),[priceEdits,setPriceEdits]=useState({});
  const [tab,setTab]=useState("home"),[mobileNavOpen,setMobileNavOpen]=useState(false),[message,setMessage]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false),[remaining,setRemaining]=useState(0);
  const [exnessStatus,setExnessStatus]=useState(null),[exnessLoading,setExnessLoading]=useState(false),[exnessQuote,setExnessQuote]=useState(null),[exnessQuoteLoading,setExnessQuoteLoading]=useState(false);
  const [specImportLoading,setSpecImportLoading]=useState(false),[specImportReport,setSpecImportReport]=useState(null);
  const [validationState,setValidationState]=useState(null),[validationLoading,setValidationLoading]=useState(false),[validationSaving,setValidationSaving]=useState(false);
  const [timeframeHealth,setTimeframeHealth]=useState(null),[timeframeHealthLoading,setTimeframeHealthLoading]=useState(false),[timeframeHealthCopyStatus,setTimeframeHealthCopyStatus]=useState("");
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
  const importPendingExnessSpecs=async()=>{
    if(profile?.role!=="admin"||!session?.access_token){bad(new Error("Owner admin sign-in is required to import Exness specifications."));return;}
    if(!API){bad(new Error("The API URL is not configured for this website."));return;}
    const symbols=[...new Set(exnessTradableInstruments.map(item=>String(item.symbol||"").trim().toUpperCase()).filter(Boolean))];
    if(!symbols.length){bad(new Error("The current tradable Exness instrument catalogue is not loaded. Check the Exness connection and try again."));return;}
    if(!window.confirm("Import broker conditions for "+symbols.length+" exact tradable Exness instruments? This stores pending evidence only. It will not enable position sizing or place trades."))return;
    setSpecImportLoading(true);setSpecImportReport(null);
    const report={requested:symbols.length,new_pending_records:0,candidates_received:0,skipped:[],failed_batches:[]};
    try{
      for(let i=0;i<symbols.length;i+=10){
        const batch=symbols.slice(i,i+10);
        const response=await fetch(API+"/v1/admin/exness/instrument-specifications/import-pending",{method:"POST",headers:{Authorization:"Bearer "+session.access_token,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({symbols:batch}),cache:"no-store"});
        const body=await response.json().catch(()=>({detail:"Unreadable import response"}));
        if(!response.ok){report.failed_batches.push({symbols:batch,reason:body.detail||("HTTP "+response.status)});continue;}
        report.new_pending_records+=Number(body.new_pending_records)||0;
        report.candidates_received+=Number(body.candidates_received)||0;
        if(Array.isArray(body.skipped))report.skipped.push(...body.skipped);
      }
      setSpecImportReport(report);
      if(report.failed_batches.length)bad(new Error("Import finished with "+report.failed_batches.length+" failed batch(es). Review the report below; no specifications were activated."));
      else say("Exness broker conditions imported as pending evidence. Position sizing remains disabled.");
    }catch(e){setSpecImportReport(report);bad(e);}
    finally{setSpecImportLoading(false);}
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
  const buildTimeframeHealthReport=()=>{
    if(!timeframeHealth)return null;
    return {
      report_type:"DXB BOT SIGNALS · Exness timeframe health scan",
      exported_at:new Date().toISOString(),
      scan:timeframeHealth
    };
  };
  const copyTimeframeHealthReport=async()=>{
    const report=buildTimeframeHealthReport();
    if(!report){setTimeframeHealthCopyStatus("No scan report is available yet.");return;}
    const text=JSON.stringify(report,null,2);
    try{
      if(navigator.clipboard?.writeText){
        await navigator.clipboard.writeText(text);
      }else{
        const area=document.createElement("textarea");
        area.value=text;
        area.setAttribute("readonly","");
        area.style.position="fixed";
        area.style.opacity="0";
        document.body.appendChild(area);
        area.select();
        const copied=document.execCommand("copy");
        area.remove();
        if(!copied)throw new Error("Clipboard access was blocked by this browser.");
      }
      setTimeframeHealthCopyStatus("Complete report copied. Paste it into your ChatGPT message.");
    }catch(error){
      setTimeframeHealthCopyStatus("Could not copy automatically. Please expand the results and try again, or use your browser's clipboard permissions.");
    }
  };
  const downloadTimeframeHealthReport=()=>{
    const report=buildTimeframeHealthReport();
    if(!report){setTimeframeHealthCopyStatus("No scan report is available yet.");return;}
    try{
      const blob=new Blob([JSON.stringify(report,null,2)],{type:"application/json;charset=utf-8"});
      const objectUrl=URL.createObjectURL(blob);
      const link=document.createElement("a");
      const stamp=new Date().toISOString().replace(/[:.]/g,"-");
      link.href=objectUrl;
      link.download="dxb-exness-timeframe-health-"+stamp+".json";
      link.style.display="none";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(()=>URL.revokeObjectURL(objectUrl),1000);
      setTimeframeHealthCopyStatus("JSON report download started.");
    }catch(error){
      setTimeframeHealthCopyStatus("Could not create the JSON download in this browser.");
    }
  };
  const startTimeframeHealthScan=async()=>{
    if(profile?.role!=="admin"||!session?.access_token){bad(new Error("Owner admin sign-in is required to scan Exness timeframes."));return;}
    if(!API){bad(new Error("The API URL is not configured for this website."));return;}
    setTimeframeHealthLoading(true);
    try{
      const response=await fetch(API+"/v1/admin/market/exness/timeframe-health/scan",{method:"POST",headers:{Authorization:"Bearer "+session.access_token,Accept:"application/json"},cache:"no-store"});
      const body=await response.json().catch(()=>({detail:"Unreadable timeframe scan response"}));
      if(!response.ok)throw new Error(body.detail||"Could not start the Exness timeframe scan.");
      setTimeframeHealth(body);say("Complete Exness timeframe health scan started.");
    }catch(e){bad(e);}
    finally{setTimeframeHealthLoading(false);}
  };
  useEffect(()=>{
    if(timeframeHealth?.status!=="running"||!API||!session?.access_token)return;
    let active=true;
    const poll=async()=>{
      try{
        const response=await fetch(API+"/v1/admin/market/exness/timeframe-health",{headers:{Authorization:"Bearer "+session.access_token,Accept:"application/json"},cache:"no-store"});
        const body=await response.json().catch(()=>({detail:"Unreadable timeframe scan status"}));
        if(!response.ok)throw new Error(body.detail||"Could not read timeframe scan status.");
        if(active)setTimeframeHealth(body);
        if(active&&body.status==="running")setTimeout(poll,2500);
      }catch(e){if(active)bad(e);}
    };
    const timer=setTimeout(poll,1500);
    return ()=>{active=false;clearTimeout(timer);};
  },[timeframeHealth?.status,API,session?.access_token]);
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
    if(!db||!s?.user){setAccountLoading(false);return false;}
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
      return true;
    }catch(e){setProfile(null);bad(e);return false;}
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
        setTab("charts");
      }
    };
    checkExpiry();
    const timer=setInterval(checkExpiry,1000);
    return()=>clearInterval(timer);
  },[subscription,profile?.role]);
  useEffect(()=>{
    if(!API||profile?.role!=="admin"||!session?.access_token){setExnessInstruments([]);setExnessTradableInstruments([]);setExnessCatalogueError("");setExnessCatalogueLoading(false);return;}
    let active=true;
    const controller=new AbortController();
    const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
    const loadCatalogue=async()=>{
      setExnessCatalogueLoading(true);setExnessCatalogueError("");
      let lastError="Exness account instrument catalogue unavailable.";
      try{
        for(let attempt=0;attempt<4;attempt++){
          try{
            const response=await fetch(API+"/v1/market/exness/instruments",{headers:{Authorization:"Bearer "+session.access_token,Accept:"application/json"},cache:"no-store",signal:controller.signal});
            const body=await response.json().catch(()=>({}));
            if(!response.ok){lastError=body.detail||body.message||("Exness catalogue request failed (HTTP "+response.status+").");if([429,502,503,504].includes(response.status)&&attempt<3){const retryAfter=Number(response.headers.get("Retry-After"));await wait(Number.isFinite(retryAfter)&&retryAfter>0?Math.min(retryAfter*1000,10000):1000*Math.pow(2,attempt));continue;}throw new Error(lastError);}
            if(!Array.isArray(body.instruments))throw new Error("Exness returned an invalid instrument catalogue. Please retry.");
            const tradable=body.instruments.filter(item=>item&&item.tradable===true&&typeof item.symbol==="string"&&item.symbol.trim());
            const supported=tradable.filter(item=>item.market_data_supported===true).map(item=>({...item,category:instrumentCategoryFor(item.symbol),display_name:item.display_name||item.symbol,provider:"Exness"}));
            if(active){setExnessTradableInstruments(tradable);setExnessInstruments(supported);setExnessCatalogueError("");}
            return;
          }catch(error){
            if(error?.name==="AbortError")return;
            lastError=error?.message||String(error);
            if(attempt<3&&/429|rate limit|too many requests/i.test(lastError)){await wait(1000*Math.pow(2,attempt));continue;}
            throw error;
          }
        }
        throw new Error(lastError);
      }catch(error){if(active){setExnessTradableInstruments([]);setExnessInstruments([]);setExnessCatalogueError(error?.message||String(error));console.warn("Could not load Exness account instrument catalogue",error);}}
      finally{if(active)setExnessCatalogueLoading(false);}
    };
    loadCatalogue();
    return()=>{active=false;controller.abort();};
  },[profile?.role,session?.access_token,exnessCatalogueRetry]);
  const chosen=plans.find(p=>p.id===selectedPlan);
  const instrumentCatalog=exnessInstruments.map(item=>({...item,brokerSymbol:item.symbol,liveFeedAvailable:true}));
  useEffect(()=>{
    if(chartDefaultsApplied||!instrumentCatalog.length)return;
    const preferred=["XAUUSD","BTCUSD","USOIL","EURUSD"];
    const defaults=preferred.map((base,index)=>{
      const match=instrumentCatalog.find(item=>String(item.symbol||"").toUpperCase()===base)
        ||instrumentCatalog.find(item=>String(item.symbol||"").toUpperCase().startsWith(base));
      return {id:`chart-${index+1}`,symbol:match?.symbol||"",timeframe:"M15"};
    });
    setChartPanels(defaults);
    setChartDefaultsApplied(true);
  },[exnessInstruments,chartDefaultsApplied]);

  const selectedInstrument=instrumentCatalog.find(item=>item.symbol===symbol);
  const visibleInstruments=instrumentCatalog.filter(item=>(instrumentCategory==="All"||item.category===instrumentCategory)&&((item.symbol||"").toLowerCase().includes(instrumentSearch.trim().toLowerCase())||(item.display_name||"").toLowerCase().includes(instrumentSearch.trim().toLowerCase())));
  const visibleInstrumentGroups=instrumentCategories.filter(c=>c!=="All").map(category=>({category,items:visibleInstruments.filter(item=>item.category===category)})).filter(group=>group.items.length);
  const chartSymbolIsVisible=instrumentCatalog.some(item=>item.symbol===symbol);
  
  const activeName=subscription?.plans?.name||"No active subscription";
  const remainingLabel=[Math.floor(remaining/3600),Math.floor((remaining%3600)/60),remaining%60].map(v=>String(v).padStart(2,"0")).join(":");
  const trialAlreadyUsed=payments.some(p=>p.plans?.code==="trial24h"&&["pending","approved"].includes(p.status));
  const field=(label,value,onChange,type="text",placeholder="")=><label style={{display:"block",fontSize:13,color:"#cbd5e1",marginTop:11}}>{label}<input style={input} type={type} value={value} onChange={e=>onChange(e.target.value)} placeholder={placeholder}/></label>;
  async function auth(e){
    e.preventDefault();setBusy(true);
    try{
      if(!db)throw new Error("Supabase sign-in is not configured.");
      const {data,error}=await db.auth.signInWithPassword({email:email.trim().toLowerCase(),password});
      if(error)throw error;
      if(!data.user)throw new Error("No authenticated account was returned.");
      setSession(data.session);
      const authorized=await load(data.session);
      if(!authorized)throw new Error("This account is not authorized for the private owner workspace.");
      setTab("home");
      say("Private owner workspace sign-in completed.");
    }catch(e){bad(e);}finally{setBusy(false);}
  }
  async function logout(){
    await db.auth.signOut({scope:"local"});
    setSession(null);setProfile(null);setTab("home");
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
  const nav=[["home","Home"],["charts","Trading Chart"],["market-watch","Market Watch"],["live-signals","Signals"],["ai-predictions","AI Predictions"],["demo-trading","Demo Trading"],["exness-sync","Exness Sync"],["positions","Positions"],["demo-accounts","Demo Accounts"],["forex-news","Market News"],["settings","Settings"]].filter(([id])=>(id!=="positions"||profile?.role==="admin")&&(id!=="ai-predictions"||profile?.role==="admin")&&(id!=="exness-sync"||profile?.role==="admin"));
  const title={fontSize:20,margin:"0 0 14px"};
  return <main className="dxb-ui" style={{maxWidth:1920,minHeight:"100vh",margin:"0 auto",padding:"12px clamp(8px,1.3vw,20px) 48px",color:"#f1f5f9",background:"radial-gradient(ellipse at 12% 0%,rgba(212,163,64,.10),transparent 34%),radial-gradient(ellipse at 95% 15%,rgba(16,185,129,.07),transparent 28%),#050a12"}}>
    <header className="dxb-topbar" style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:14,flexWrap:"wrap",marginBottom:24,padding:"15px 18px",border:"1px solid #26384d",borderRadius:18,background:"rgba(8,15,27,.88)",backdropFilter:"blur(14px)",boxShadow:"0 12px 30px rgba(0,0,0,.2)"}}>
      <div><div style={{display:"flex",alignItems:"center",gap:9}}><span style={{display:"inline-grid",placeItems:"center",width:42,height:42,borderRadius:12,background:"linear-gradient(145deg,#f6d36b,#a66a16)",color:"#171006",fontWeight:1000,fontSize:17,boxShadow:"0 0 22px rgba(212,163,64,.18)"}}>DX</span><div style={{color:"#f0c45a",fontSize:12,letterSpacing:2.5,fontWeight:950}}>DXB BOT SIGNALS</div></div><h1 style={{fontSize:"clamp(22px,3vw,30px)",margin:"8px 0 4px",letterSpacing:"-.7px"}}>DXB Trading Terminal</h1><div style={muted}>EXNESS MARKET DATA · ADVANCED CHARTING · LIVE ANALYSIS · SIMULATED EXECUTION</div></div>
      {session?<div style={{display:"flex",gap:10,alignItems:"center",flexWrap:"wrap"}}><span style={muted}>{session.user.email}</span><button style={{...button,background:"#263244",color:"#e5e7eb"}} onClick={logout}>Sign out</button></div>:<span style={{border:"1px solid #334155",borderRadius:20,padding:"8px 12px",color:"#fbbf24",fontSize:12}}>PRIVATE ACCESS</span>}
    </header>
    {message&&<div className="dxb-flash dxb-flash-success" role="status" style={{...panel,borderColor:"#166534",color:"#86efac",marginBottom:14}}>{message}</div>}
    {error&&<div className="dxb-flash dxb-flash-error" role="alert" style={{...panel,borderColor:"#9f1239",color:"#fda4af",marginBottom:14}}>{error}</div>}
    {!session?<section className="dxb-home">
      <style jsx>{`
        .dxb-home{max-width:1440px;margin:clamp(20px,5vh,58px) auto 0;display:grid;gap:26px}
        .dxb-home-hero{position:relative;overflow:hidden;display:grid;grid-template-columns:minmax(0,1.12fr) minmax(300px,.88fr);gap:clamp(22px,4vw,54px);align-items:center;padding:clamp(22px,4vw,54px);border:1px solid #27384b;border-radius:24px;background:radial-gradient(ellipse at 82% 10%,rgba(34,197,94,.14),transparent 34%),radial-gradient(ellipse at 5% 100%,rgba(212,163,64,.13),transparent 42%),linear-gradient(135deg,#101b2b,#07101c 70%);box-shadow:0 24px 70px rgba(0,0,0,.28)}
        .dxb-home-kicker{display:inline-flex;align-items:center;gap:8px;border:1px solid rgba(212,163,64,.35);border-radius:99px;padding:7px 11px;color:#f1d18a;background:rgba(212,163,64,.08);font-size:10px;font-weight:900;letter-spacing:1.5px}
        .dxb-home-kicker i{width:7px;height:7px;border-radius:50%;background:#6ee7b7;box-shadow:0 0 12px #34d399}
        .dxb-home-hero h2{font-size:clamp(34px,5vw,64px);line-height:1.02;letter-spacing:-2.5px;color:#f8fafc;margin:20px 0 16px;max-width:720px}
        .dxb-home-hero h2 span{color:#e7bf62}
        .dxb-home-copy{max-width:620px;color:#a9b8ca;font-size:clamp(14px,1.4vw,17px);line-height:1.8;margin:0}
        .dxb-home-actions{display:flex;gap:10px;flex-wrap:wrap;margin-top:25px}
        .dxb-home-actions a{display:inline-flex;align-items:center;justify-content:center;min-height:46px;padding:0 17px;border-radius:10px;text-decoration:none;font-size:13px;font-weight:850}
        .dxb-home-primary{background:linear-gradient(135deg,#f2d17a,#bd8c32);color:#171006;box-shadow:0 8px 24px rgba(212,163,64,.18)}
        .dxb-home-secondary{border:1px solid #3a4b60;color:#dbe6f3;background:#101c2c}
        .dxb-home-visual{min-width:0;border:1px solid #344254;border-radius:17px;padding:14px;background:linear-gradient(145deg,rgba(15,27,43,.96),rgba(5,12,21,.98));box-shadow:0 18px 48px rgba(0,0,0,.32);transform:perspective(900px) rotateY(-4deg);animation:dxb-visual-arrive .85s cubic-bezier(.2,.75,.25,1) both,dxb-visual-float 7s ease-in-out 1s infinite}
        .dxb-home-visual-head{display:flex;justify-content:space-between;gap:8px;align-items:center;padding:3px 2px 13px;color:#e5edf7;font-size:11px;font-weight:850}
        .dxb-home-visual-head span:last-child{color:#6ee7b7;font-size:9px;letter-spacing:1px;animation:dxb-status-glow 2.4s ease-in-out infinite}
        .dxb-home-chart{height:170px;position:relative;overflow:hidden;border:1px solid #26374b;border-radius:10px;background:repeating-linear-gradient(0deg,transparent 0 33px,rgba(148,163,184,.10) 34px),repeating-linear-gradient(90deg,transparent 0 47px,rgba(148,163,184,.08) 48px),#081321}
        .dxb-home-chart:after{content:"";position:absolute;inset:-20% auto -20% -35%;width:22%;background:linear-gradient(90deg,transparent,rgba(110,231,183,.10),transparent);transform:skewX(-18deg);pointer-events:none;animation:dxb-chart-scan 6s ease-in-out 1.2s infinite}
        .dxb-home-chart svg{width:100%;height:100%;display:block}
        .dxb-home-chart svg path:nth-of-type(2){stroke-dasharray:900;stroke-dashoffset:900;animation:dxb-line-draw 2.1s cubic-bezier(.2,.7,.2,1) .45s forwards}
        .dxb-home-chart svg path:nth-of-type(1){opacity:0;animation:dxb-area-reveal 1.2s ease-out .8s forwards}
        .dxb-home-metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:10px}
        .dxb-home-metric{padding:10px;border:1px solid #26374b;border-radius:9px;background:#0b1726;min-width:0;animation:dxb-metric-rise .55s ease-out both}
        .dxb-home-metric:nth-child(2){animation-delay:.16s}.dxb-home-metric:nth-child(3){animation-delay:.3s}
        .dxb-home-metric small{display:block;color:#8295aa;font-size:9px;letter-spacing:.7px}
        .dxb-home-metric b{display:block;color:#e5edf7;font-size:14px;margin-top:5px}
        .dxb-home-grid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:12px}
        .dxb-home-card{padding:17px;border:1px solid #263548;border-radius:15px;background:linear-gradient(145deg,#101b2a,#0a121e);min-width:0;animation:dxb-card-arrive .65s cubic-bezier(.2,.75,.25,1) both}
        .dxb-home-card:nth-child(2){animation-delay:.08s}.dxb-home-card:nth-child(3){animation-delay:.16s}.dxb-home-card:nth-child(4){animation-delay:.24s}.dxb-home-card:nth-child(5){animation-delay:.32s}
        .dxb-home-card:hover .dxb-home-icon{transform:translateY(-3px) rotate(-5deg);box-shadow:0 7px 18px rgba(212,163,64,.14)}
        .dxb-home-icon{transition:transform .25s ease,box-shadow .25s ease}
        @keyframes dxb-visual-arrive{from{opacity:0;transform:perspective(900px) rotateY(-4deg) translate3d(0,24px,0)}to{opacity:1;transform:perspective(900px) rotateY(-4deg) translate3d(0,0,0)}}
        @keyframes dxb-visual-float{0%,100%{translate:0 0}50%{translate:0 -6px}}
        @keyframes dxb-line-draw{to{stroke-dashoffset:0}}
        @keyframes dxb-area-reveal{to{opacity:1}}
        @keyframes dxb-chart-scan{0%,15%{left:-35%;opacity:0}30%{opacity:1}65%{left:120%;opacity:.8}80%,100%{left:120%;opacity:0}}
        @keyframes dxb-status-glow{0%,100%{text-shadow:0 0 0 rgba(110,231,183,0)}50%{text-shadow:0 0 10px rgba(110,231,183,.75)}}
        @keyframes dxb-metric-rise{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:translateY(0)}}
        @keyframes dxb-card-arrive{from{opacity:0;transform:translateY(18px)}to{opacity:1;transform:translateY(0)}}
        .dxb-home-icon{display:grid;place-items:center;width:35px;height:35px;border-radius:10px;background:rgba(212,163,64,.12);color:#e8c66f;font-size:17px;margin-bottom:13px}
        .dxb-home-card h3{margin:0 0 7px;color:#edf3fa;font-size:13px}
        .dxb-home-card p{margin:0;color:#91a3b8;font-size:11px;line-height:1.65}
        .dxb-home-story{position:relative;overflow:hidden;border:1px solid #263548;border-radius:19px;background:linear-gradient(145deg,#0e1928,#08111d);padding:clamp(20px,3.2vw,34px);animation:dxb-story-in .7s ease both}
        .dxb-home-story:before{content:"";position:absolute;inset:0 auto 0 -45%;width:35%;background:linear-gradient(90deg,transparent,rgba(212,163,64,.055),transparent);transform:skewX(-18deg);animation:dxb-story-sweep 9s ease-in-out infinite;pointer-events:none}
        .dxb-home-story-head{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;margin-bottom:20px;position:relative}
        .dxb-home-eyebrow{color:#d7b45d;font-size:10px;font-weight:900;letter-spacing:1.8px;text-transform:uppercase}
        .dxb-home-story h3{margin:7px 0 8px;color:#f4f7fb;font-size:clamp(22px,3vw,32px);letter-spacing:-.8px;line-height:1.15}
        .dxb-home-story p{color:#9aacc0;font-size:13px;line-height:1.75;margin:0;max-width:760px}
        .dxb-home-benefits{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:11px;position:relative}
        .dxb-home-benefit{padding:16px;border:1px solid #26384d;border-radius:13px;background:rgba(7,16,28,.72);animation:dxb-card-arrive .65s ease both}
        .dxb-home-benefit:nth-child(2){animation-delay:.1s}.dxb-home-benefit:nth-child(3){animation-delay:.2s}.dxb-home-benefit:nth-child(4){animation-delay:.3s}.dxb-home-benefit:nth-child(5){animation-delay:.4s}.dxb-home-benefit:nth-child(6){animation-delay:.5s}
        .dxb-home-benefit b{display:block;color:#e8d49e;font-size:13px;margin-bottom:6px}
        .dxb-home-benefit span{display:block;color:#91a3b8;font-size:11px;line-height:1.65}
        .dxb-home-steps{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;position:relative}
        .dxb-home-step{padding:15px;border:1px solid #26384d;border-radius:12px;background:#0a1421;animation:dxb-card-arrive .6s ease both}
        .dxb-home-step:nth-child(2){animation-delay:.1s}.dxb-home-step:nth-child(3){animation-delay:.2s}.dxb-home-step:nth-child(4){animation-delay:.3s}
        .dxb-home-step strong{display:grid;place-items:center;width:28px;height:28px;border-radius:9px;background:rgba(212,163,64,.13);color:#e8c66f;font-size:12px;margin-bottom:12px}
        .dxb-home-step b{display:block;color:#e5edf7;font-size:12px;margin-bottom:6px}
        .dxb-home-step span{display:block;color:#91a3b8;font-size:11px;line-height:1.6}
        .dxb-home-mt5{display:grid;grid-template-columns:minmax(0,1fr) minmax(280px,.9fr);gap:22px;align-items:center;position:relative}
        .dxb-home-planned{display:inline-flex;align-items:center;gap:7px;border:1px solid #80652c;border-radius:30px;padding:6px 10px;color:#f1d58b;background:rgba(212,163,64,.09);font-size:9px;font-weight:900;letter-spacing:1px}
        .dxb-home-planned:before{content:"";width:6px;height:6px;border-radius:50%;background:#e8c66f;box-shadow:0 0 10px rgba(232,198,111,.7)}
        .dxb-home-mt5 ul{display:grid;gap:9px;padding:0;margin:16px 0 0;list-style:none}
        .dxb-home-mt5 li{color:#a9b8c9;font-size:12px;line-height:1.55;padding-left:18px;position:relative}
        .dxb-home-mt5 li:before{content:"→";position:absolute;left:0;color:#e8c66f}
        .dxb-home-note{margin-top:14px;padding:11px 13px;border-left:2px solid #c49a43;background:rgba(212,163,64,.07);color:#c2cddd;font-size:11px;line-height:1.65}
        .dxb-home-story .dxb-home-visual{transform:none;animation:none;box-shadow:none}
        @keyframes dxb-story-in{from{opacity:0;transform:translateY(16px)}to{opacity:1;transform:translateY(0)}}
        @keyframes dxb-story-sweep{0%,25%{left:-45%;opacity:0}45%{opacity:1}75%,100%{left:130%;opacity:0}}
        .dxb-home-bottom{display:grid;grid-template-columns:1fr auto;align-items:center;gap:18px;padding:20px 22px;border:1px solid #263548;border-radius:15px;background:#0a1421}
        .dxb-home-bottom b{color:#e8d49e;font-size:13px}
        .dxb-home-bottom p{margin:5px 0 0;color:#91a3b8;font-size:11px;line-height:1.6}
        .dxb-home-login{max-width:520px;width:100%;margin:0 auto;padding:clamp(22px,4vw,34px);scroll-margin-top:20px}
        @media(max-width:1050px){.dxb-home-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}
        @media(max-width:760px){.dxb-home{margin-top:14px;gap:16px}.dxb-home-hero{grid-template-columns:minmax(0,1fr);padding:22px;border-radius:17px}.dxb-home-hero h2{font-size:clamp(34px,10vw,48px);letter-spacing:-1.5px}.dxb-home-visual{transform:none}.dxb-home-chart{height:145px}.dxb-home-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.dxb-home-card{padding:13px}.dxb-home-bottom{grid-template-columns:1fr}.dxb-home-login{padding:22px}.dxb-home-benefits{grid-template-columns:repeat(2,minmax(0,1fr))}.dxb-home-steps{grid-template-columns:repeat(2,minmax(0,1fr))}.dxb-home-mt5{grid-template-columns:minmax(0,1fr)}} 
        @media(max-width:420px){.dxb-home-benefits,.dxb-home-steps{grid-template-columns:minmax(0,1fr)}.dxb-home-story-head{display:block}}
        @media(max-width:390px){.dxb-home-grid{grid-template-columns:1fr}.dxb-home-metrics{gap:5px}.dxb-home-metric{padding:8px}.dxb-home-metric b{font-size:12px}}
        @media(prefers-reduced-motion:no-preference){.dxb-home-card{transition:transform .18s ease,border-color .18s ease}.dxb-home-card:hover{transform:translateY(-3px);border-color:#8a6a32}}
        @media(prefers-reduced-motion:reduce){.dxb-home-visual,.dxb-home-card,.dxb-home-metric,.dxb-home-visual-head span:last-child,.dxb-home-chart:after,.dxb-home-chart svg path,.dxb-home-story,.dxb-home-story:before,.dxb-home-benefit,.dxb-home-step{animation:none!important;transition:none!important;stroke-dasharray:none!important;stroke-dashoffset:0!important;opacity:1!important;transform:none!important}.dxb-home-visual{transform:none}.dxb-home-chart:after{display:none}}
      `}</style>
      <div className="dxb-home-hero">
        <div>
          <div className="dxb-home-kicker"><i/> PRIVATE OWNER TERMINAL</div>
          <h2>See the market.<br/><span>Read the movement.</span></h2>
          <p className="dxb-home-copy">A focused trading workspace for market charts, Exness market data, signal analysis and manual position tracking — with your tools and settings kept private.</p>
          <div className="dxb-home-actions"><a className="dxb-home-primary" href="#owner-access">Owner sign in <span aria-hidden="true" style={{marginLeft:8}}>→</span></a><a className="dxb-home-secondary" href="#workspace-features">Explore workspace</a></div>
        </div>
        <div className="dxb-home-visual" aria-label="Illustrative market chart preview">
          <div className="dxb-home-visual-head"><span>DXB · MARKET OVERVIEW</span><span>READ-ONLY FEED</span></div>
          <div className="dxb-home-chart"><svg viewBox="0 0 520 190" preserveAspectRatio="none" role="img" aria-label="Decorative rising and falling market price line"><defs><linearGradient id="dxbArea" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#34d399" stopOpacity=".25"/><stop offset="100%" stopColor="#34d399" stopOpacity="0"/></linearGradient></defs><path d="M0 145 L35 132 60 140 90 105 120 119 150 92 180 110 210 75 245 88 275 55 310 73 340 42 370 59 405 35 440 48 475 20 520 28 L520 190 L0 190Z" fill="url(#dxbArea)"/><path d="M0 145 L35 132 60 140 90 105 120 119 150 92 180 110 210 75 245 88 275 55 310 73 340 42 370 59 405 35 440 48 475 20 520 28" fill="none" stroke="#52d6a1" strokeWidth="2.5" vectorEffect="non-scaling-stroke"/><path d="M0 160 H520" stroke="#e5b85a" strokeDasharray="5 6" opacity=".6"/></svg></div>
          <div className="dxb-home-metrics"><div className="dxb-home-metric"><small>MARKET DATA</small><b>Exness</b></div><div className="dxb-home-metric"><small>ACCESS</small><b>Private</b></div><div className="dxb-home-metric"><small>EXECUTION</small><b>Disabled</b></div></div>
        </div>
      </div>
      <div id="workspace-features" className="dxb-home-grid">
        <article className="dxb-home-card"><div className="dxb-home-icon">⌁</div><h3>Live market charts</h3><p>Responsive chart workspace with selectable instruments and multiple timeframes.</p></article>
        <article className="dxb-home-card"><div className="dxb-home-icon">◫</div><h3>Market watch</h3><p>Follow available instruments and inspect broker-provided Bid and Ask prices.</p></article>
        <article className="dxb-home-card"><div className="dxb-home-icon">◎</div><h3>Signal analysis</h3><p>Review analytical signals and validation status inside the owner workspace.</p></article>
        <article className="dxb-home-card"><div className="dxb-home-icon">↗</div><h3>Position tracking</h3><p>Track manually entered demo positions and their running profit or loss.</p></article>
        <article className="dxb-home-card"><div className="dxb-home-icon">▤</div><h3>Market intelligence</h3><p>Keep market context, news and workspace tools together in one terminal.</p></article>
      </div>
      <section className="dxb-home-story">
        <div className="dxb-home-story-head"><div><div className="dxb-home-eyebrow">The product we are building</div><h3>More than a signals page: a private market-analysis terminal.</h3><p>DXB BOT SIGNALS is being developed as a single-owner workspace that brings broker-sourced market data, multi-window charting, signal review and manual demo tracking together. The website is the primary product; the Android experience is secondary.</p></div></div>
        <div className="dxb-home-benefits">
          <div className="dxb-home-benefit"><b>Four-market chart desk</b><span>Open a four-window chart layout for XAUUSD, BTCUSD, crude oil and EURUSD, with independent timeframe controls and the ability to close or add chart windows. Symbols load only when confirmed by the Exness catalogue.</span></div>
          <div className="dxb-home-benefit"><b>Technical chart analysis</b><span>Chart work includes moving-average and ATR-based analysis, support and resistance, fair-value-gap and liquidity context, and subtle Sydney, Tokyo, London and New York session zones.</span></div>
          <div className="dxb-home-benefit"><b>Exness market-data layer</b><span>Read-only broker connectivity supplies the available instruments, candles and Bid/Ask quotes. Market availability and broker symbol names are respected; unavailable or closed markets are not replaced with invented prices.</span></div>
          <div className="dxb-home-benefit"><b>Signal lifecycle review</b><span>Review analytical signals, validation status and outcomes. Completed target or stop outcomes belong in history rather than remaining mixed with active signals. Publication remains subject to the owner's approval workflow.</span></div>
          <div className="dxb-home-benefit"><b>Manual demo-position journal</b><span>Enter demo positions yourself and follow their running P/L and optional stop/target details. This is a tracker, not a funded or virtual-balance trading account.</span></div>
          <div className="dxb-home-benefit"><b>Market tools and diagnostics</b><span>Use Market Watch, instrument search, market news, a P/L calculator, Exness connection checks and timeframe-health reports, including JSON export for scan results.</span></div>
        </div>
      </section>
      <section className="dxb-home-story">
        <div className="dxb-home-story-head"><div><div className="dxb-home-eyebrow">How the product is organised</div><h3>One workflow, from the market feed to your review.</h3><p>Each area has a defined role, with private controls kept separate from everyday chart and market viewing.</p></div></div>
        <div className="dxb-home-steps">
          <div className="dxb-home-step"><strong>01</strong><b>Market data</b><span>Read the Exness catalogue, supported candles and available Bid/Ask quotes.</span></div>
          <div className="dxb-home-step"><strong>02</strong><b>Chart desk</b><span>Compare the four selected markets and inspect price action across timeframes.</span></div>
          <div className="dxb-home-step"><strong>03</strong><b>Signal review</b><span>Study analytical setups, validation and owner-approved publication status.</span></div>
          <div className="dxb-home-step"><strong>04</strong><b>Demo journal</b><span>Track manually entered positions, then review closed outcomes and reports.</span></div>
        </div>
      </section>
      <section className="dxb-home-story">
        <div className="dxb-home-story-head"><div><div className="dxb-home-eyebrow">Built for a clearer market view</div><h3>One private workspace. A more organised trading routine.</h3><p>DXB BOT SIGNALS brings market observation, chart review, signal analysis and manual position tracking into one focused owner terminal.</p></div></div>
        <div className="dxb-home-benefits">
          <div className="dxb-home-benefit"><b>See more in one place</b><span>Keep available instruments, charts and market context together instead of switching between disconnected screens.</span></div>
          <div className="dxb-home-benefit"><b>Make analysis easier to review</b><span>Use chart timeframes and analytical signal views to study price behaviour and market conditions.</span></div>
          <div className="dxb-home-benefit"><b>Track positions deliberately</b><span>Record demo positions manually and follow their running P/L without a virtual account balance.</span></div>
          <div className="dxb-home-benefit"><b>Review outcomes</b><span>Keep completed signal outcomes separate from active items so history is easier to understand.</span></div>
          <div className="dxb-home-benefit"><b>Use it across screens</b><span>Responsive layouts support desktop, tablet and mobile chart review.</span></div>
          <div className="dxb-home-benefit"><b>Keep control with the owner</b><span>Private sign-in protects strategy settings and administration; the current feed is read-only.</span></div>
        </div>
      </section>
      <section className="dxb-home-story">
        <div className="dxb-home-story-head"><div><div className="dxb-home-eyebrow">How the workspace works</div><h3>From market data to reviewable decisions.</h3><p>A simple explanation of the current workflow — without suggesting that the platform places broker orders.</p></div></div>
        <div className="dxb-home-steps">
          <div className="dxb-home-step"><strong>01</strong><b>Observe</b><span>Read available Exness market data and inspect supported instruments.</span></div>
          <div className="dxb-home-step"><strong>02</strong><b>Analyse</b><span>Review charts, timeframes and signal-analysis information in the owner workspace.</span></div>
          <div className="dxb-home-step"><strong>03</strong><b>Track</b><span>Follow manually entered demo positions and monitor running profit or loss.</span></div>
          <div className="dxb-home-step"><strong>04</strong><b>Learn</b><span>Review closed outcomes and market context to improve your own process.</span></div>
        </div>
      </section>
      <section className="dxb-home-story">
        <div className="dxb-home-mt5">
          <div>
            <span className="dxb-home-planned">FUTURE PLANNED INTEGRATION</span>
            <div className="dxb-home-eyebrow" style={{marginTop:16}}>MetaTrader 5 · Roadmap</div>
            <h3>Familiar MT5 tools, with a potential DXB connection.</h3>
            <p>MetaTrader 5 integration is a future direction, not a currently active connection. If developed, it could bring a familiar trading environment alongside DXB market analysis.</p>
            <ul>
              <li>Potential account and platform connectivity, subject to a secure supported integration.</li>
              <li>Compare DXB analysis with charts and tools available in the MT5 terminal.</li>
              <li>Explore optional position-monitoring workflows and clearer trade context.</li>
              <li>Keep any future broker execution separately controlled and disabled unless explicitly approved.</li>
            </ul>
            <div className="dxb-home-note">Status: planned only. No MT5 bridge is currently connected, and no MT5 account data or orders are being accessed by this website.</div>
          </div>
          <div><Visual variant="bridge"/></div>
        </div>
      </section>
      <div className="dxb-home-bottom"><div><b>Private by design. Analysis first.</b><p>Single-owner access · Exness market data is read-only · No automatic broker orders · Strategy controls remain owner-only.</p></div><span style={{color:"#e7bf62",fontSize:11,fontWeight:900,letterSpacing:1}}>DXB BOT SIGNALS</span></div>
      <section id="owner-access" className="dxb-home-login" style={{...panel}}>
        <h2 style={{...title,fontSize:25}}>Owner sign in</h2>
        <p style={{...muted,lineHeight:1.7}}>This is a private, single-owner workspace. Public registration, memberships, subscriptions and customer payments are not available.</p>
        <form onSubmit={auth}>
          {field("Owner email",email,setEmail,"email","Your authorized email address")}
          {field("Password",password,setPassword,"password","Your private password")}
          <button disabled={busy||!email.trim()||!password} style={{...button,width:"100%",marginTop:18,opacity:busy?0.65:1}}>{busy?"Signing in…":"Sign in to private workspace"}</button>
        </form>
        <div style={{...muted,marginTop:16,borderTop:"1px solid #26384d",paddingTop:13}}>Only an account with the owner administrator role can enter.</div>
      </section>
    </section>:!profile?<section style={panel}>{accountLoading?"Loading your account…":(error||"Account details could not be loaded. Please sign out and sign in again.")}<div style={{marginTop:12,display:"flex",gap:8,flexWrap:"wrap"}}><button style={{...button,opacity:accountLoading?0.65:1}} disabled={accountLoading} onClick={()=>{if(session)load(session);else bad(new Error("Your sign-in session is missing. Please sign out and sign in again."));}}>{accountLoading?"Retrying…":"Retry account loading"}</button><button style={{...button,background:"#263244",color:"#e5e7eb"}} onClick={logout}>Sign out</button></div></section>:<>
      <div className="workspace-navigation">
        <nav className="desktop-workspace-nav" aria-label="Workspace navigation" role="tablist">{nav.map(([id,label])=><button role="tab" aria-selected={tab===id} key={id} onClick={()=>setTab(id)} style={{whiteSpace:"nowrap",flex:"0 0 auto",border:"1px solid "+(tab===id?"#2563eb":"#dbe3ec"),background:tab===id?"#eaf3ff":"#ffffff",color:tab===id?"#1d4ed8":"#334155",borderRadius:10,padding:"10px 13px",fontSize:12,fontWeight:tab===id?850:700,cursor:"pointer",boxShadow:tab===id?"inset 0 0 0 1px rgba(37,99,235,.08)":"none"}}>{label}</button>)}</nav>
      </div>
      <style jsx>{`
        .workspace-navigation{margin-bottom:12px}
        .dxb-ui{--dxb-border:#263548;--dxb-panel:#0b1421;--dxb-muted:#9aaabd}
        .dxb-ui button{min-height:40px;border-radius:10px!important;font-family:inherit;letter-spacing:.01em;transition:background .16s ease,border-color .16s ease,box-shadow .16s ease,transform .16s ease}
        .dxb-ui button:hover:not(:disabled){filter:brightness(1.08);border-color:#b58a35!important}
        .dxb-ui button:active:not(:disabled){transform:translateY(1px)}
        .dxb-ui button:focus-visible,.dxb-ui input:focus-visible,.dxb-ui select:focus-visible,.dxb-ui textarea:focus-visible{outline:2px solid #e8c76e!important;outline-offset:2px}
        .dxb-ui button:disabled{cursor:not-allowed!important;filter:saturate(.55)}
        .dxb-ui input,.dxb-ui select,.dxb-ui textarea{min-height:42px;border-radius:10px!important;border-color:#304257!important;background:#081321!important;color:#e5edf7!important}
        .dxb-ui details{border:1px solid #263548;border-radius:10px;padding:9px 11px;background:rgba(8,17,29,.72)}
        .dxb-ui summary{cursor:pointer;color:#c8d7e8;font-weight:700}
        .dxb-ui table th{color:#a9bdd0;font-weight:750}
        .dxb-ui table td,.dxb-ui table th{line-height:1.45}
        @media(max-width:700px){
          .dxb-ui{padding-left:8px!important;padding-right:8px!important}
          .dxb-ui header{align-items:flex-start!important;padding:12px!important;gap:10px!important;margin-bottom:12px!important}
          .dxb-ui header>div:first-child{min-width:0}
          .dxb-ui header h1{font-size:22px!important}
          .dxb-ui header>div:last-child{max-width:100%}
          .dxb-ui button{min-height:42px}
        }
        /* Unified top navigation: no side drawer or mobile dropdown. */
        .workspace-navigation{width:100%;min-width:0;margin:0 0 14px!important}
        .mobile-menu-toggle,.mobile-workspace-menu{display:none!important}
        .desktop-workspace-nav{
          display:flex!important;flex-direction:row!important;flex-wrap:nowrap!important;
          align-items:center;gap:7px!important;width:100%;max-width:100%;box-sizing:border-box;
          overflow-x:auto!important;overflow-y:hidden!important;padding:8px!important;
          background:#fff!important;border:1px solid #dbe3ec!important;border-radius:13px!important;
          scrollbar-width:thin;overscroll-behavior-x:contain;
        }
        .desktop-workspace-nav button{flex:0 0 auto!important;min-height:42px!important}
        @media(max-width:700px){
          .desktop-workspace-nav{display:flex!important;flex-wrap:nowrap!important;gap:6px!important;padding:7px!important}
          .desktop-workspace-nav button{font-size:11px!important;padding:9px 11px!important;min-height:40px!important}
        }
        @media(prefers-reduced-motion:reduce){.dxb-ui button{transition:none!important}}

        header{border-color:#2d2a20!important;background:linear-gradient(180deg,rgba(13,17,24,.98),rgba(7,11,18,.98))!important;border-radius:12px!important}
        .desktop-workspace-nav{border-color:#292b31;background:#090f18;border-radius:12px;padding:7px;gap:6px}
        .desktop-workspace-nav button[aria-selected="true"]{border-color:#b58a35!important;background:linear-gradient(135deg,rgba(199,151,53,.22),rgba(27,107,76,.16))!important;color:#f6d477!important;box-shadow:inset 0 0 0 1px rgba(230,190,92,.12),0 0 16px rgba(212,163,64,.08)!important}
        .terminal-workspace{grid-template-columns:220px minmax(0,1fr) 258px;gap:10px}
        .terminal-watchlist,.terminal-inspector,.terminal-chart-area{border-color:#242b35;border-radius:11px;background:linear-gradient(180deg,#0b121c,#070d15);box-shadow:0 14px 34px rgba(0,0,0,.28)}
        .terminal-section-heading{color:#e8d49e;letter-spacing:1.35px}
        .terminal-live-dot{color:#69e6a6;border-color:#176344;background:rgba(10,65,43,.25)}
        .terminal-market-item:hover,.terminal-market-item.selected{background:rgba(24,91,65,.22);border-color:#24734f;color:#f1f5f9}
        .terminal-market-tag{color:#e8c76e;background:#2b2413}
        .terminal-chart-heading h2{color:#f8fafc}
        .terminal-live-pill{background:#0b2a1e;border-color:#176344;color:#75e8a9}
        .terminal-inspector-card{border-color:#252d37;background:linear-gradient(145deg,#0d1621,#09111b)}
        .terminal-action{border-color:#34313a;background:#121923;color:#e8d49e}
        .terminal-action:hover{border-color:#a47b2c;background:#1a1d20}
        @media(max-width:1180px){.terminal-workspace{grid-template-columns:190px minmax(0,1fr)}}
        @media(max-width:760px){.terminal-workspace{grid-template-columns:minmax(0,1fr)}}

        .terminal-workspace{display:grid;grid-template-columns:205px minmax(0,1fr) 238px;gap:12px;align-items:start;min-width:0}
        .terminal-watchlist,.terminal-inspector{min-width:0;border:1px solid #26384d;border-radius:14px;background:linear-gradient(180deg,#0d1828,#091321);padding:12px;box-shadow:0 12px 30px rgba(0,0,0,.18)}
        .terminal-section-heading{display:flex;align-items:center;justify-content:space-between;color:#dbeafe;font-size:11px;font-weight:900;letter-spacing:1.2px;margin:2px 1px 12px}
        .terminal-live-dot{font-size:9px;color:#6ee7b7;border:1px solid #16634f;border-radius:20px;padding:4px 7px}
        .terminal-search{display:flex;align-items:center;gap:7px;background:#07101c;border:1px solid #26384d;border-radius:8px;padding:0 9px;color:#64748b}
        .terminal-search input{width:100%;min-width:0;background:transparent;border:0;outline:0;color:#e2e8f0;padding:10px 0;font-size:12px}
        .terminal-category{width:100%;margin:8px 0;background:#101e30;border:1px solid #26384d;color:#cbd5e1;border-radius:8px;padding:9px;font-size:12px}
        .terminal-watchlist-items{display:grid;gap:4px;max-height:660px;overflow:auto}
        .terminal-market-item{display:flex;align-items:center;justify-content:space-between;gap:8px;text-align:left;padding:9px 8px;border:1px solid transparent;border-radius:8px;background:transparent;color:#cbd5e1;cursor:pointer;min-width:0}
        .terminal-market-item:hover,.terminal-market-item.selected{background:#12283b;border-color:#176184;color:#e0f2fe}
        .terminal-market-item span:first-child{display:grid;gap:3px;min-width:0}
        .terminal-market-item b{font-size:12px;letter-spacing:.2px}
        .terminal-market-item small{font-size:10px;color:#71849a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        .terminal-market-tag{font-size:9px;font-weight:900;color:#6ee7b7;background:#0d2a27;border-radius:4px;padding:3px 4px}
        .terminal-watchlist-foot{border-top:1px solid #203247;margin-top:9px;padding-top:9px;font-size:10px;color:#64748b}
        .terminal-chart-area{min-width:0;border:1px solid #26384d;border-radius:14px;background:linear-gradient(180deg,#0c1726,#08111e);padding:12px;box-shadow:0 12px 30px rgba(0,0,0,.2)}
        .terminal-chart-heading{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:3px 2px 12px}
        .terminal-eyebrow{font-size:9px;font-weight:900;letter-spacing:1.5px;color:#6f879f}
        .terminal-chart-heading h2{font-size:22px;line-height:1.1;margin:5px 0;color:#f8fafc;letter-spacing:.3px}
        .terminal-chart-heading span{font-size:11px;color:#91a4b9}
        .terminal-status-stack{display:flex;gap:6px;flex-wrap:wrap}
        .terminal-live-pill,.terminal-readonly-pill{display:inline-flex;align-items:center;gap:6px;border-radius:20px;padding:6px 8px;font-size:9px;font-weight:900;letter-spacing:.5px}
        .terminal-live-pill{background:#0b2a26;border:1px solid #155e4d;color:#6ee7b7}
        .terminal-live-pill i{width:6px;height:6px;border-radius:50%;background:#34d399;box-shadow:0 0 8px #34d399}
        .terminal-readonly-pill{background:#182334;border:1px solid #334155;color:#a8b7c9}
        .terminal-inspector{display:grid;gap:9px}
        .terminal-inspector-card{border:1px solid #24364b;border-radius:10px;background:#0a1422;padding:12px}
        .terminal-inspector-card h3{font-size:14px;margin:7px 0;color:#e5edf7}
        .terminal-inspector-card p{font-size:11px;line-height:1.6;color:#91a4b9;margin:7px 0 0}
        .terminal-metric{display:flex;justify-content:space-between;gap:8px;padding:9px 0;border-bottom:1px solid #1d2d40;font-size:11px;color:#91a4b9}
        .terminal-metric:last-child{border-bottom:0;padding-bottom:0}
        .terminal-metric b{color:#e2e8f0}
        .terminal-metric .terminal-positive{color:#6ee7b7}
        .terminal-action{width:100%;display:flex;justify-content:space-between;align-items:center;margin-top:7px;padding:10px;border:1px solid #26384d;border-radius:8px;background:#101f31;color:#dbeafe;font-size:11px;font-weight:750;text-align:left;cursor:pointer}
        .terminal-action:hover{border-color:#0e7490;background:#102b40}
        .terminal-note{border-color:#1b5361;background:#0b202b}
        @media(max-width:1180px){.terminal-workspace{grid-template-columns:180px minmax(0,1fr)}.terminal-inspector{grid-column:1/-1;grid-template-columns:repeat(2,minmax(0,1fr))}.terminal-inspector-card{min-width:0}}
        @media(max-width:760px){.terminal-workspace{grid-template-columns:minmax(0,1fr);gap:9px}.terminal-watchlist{padding:10px}.terminal-watchlist-items{display:flex;overflow-x:auto;max-height:none;padding-bottom:4px}.terminal-market-item{flex:0 0 125px;border-color:#1e3044;background:#0a1422}.terminal-watchlist-foot{display:none}.terminal-inspector{grid-column:auto;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}.terminal-inspector-card{padding:10px}.terminal-chart-area{padding:8px}.terminal-chart-heading h2{font-size:19px}}
        @media(max-width:420px){.terminal-inspector{grid-template-columns:minmax(0,1fr)}.terminal-status-stack{width:100%}.terminal-live-pill,.terminal-readonly-pill{font-size:8px}}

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

        /* Premium terminal skin: keep these overrides after the component defaults. */
        header{border-color:#2d2a20!important;background:linear-gradient(180deg,rgba(13,17,24,.98),rgba(7,11,18,.98))!important;border-radius:12px!important}
        .desktop-workspace-nav{border-color:#292b31!important;background:#090f18!important;border-radius:12px!important;padding:7px!important;gap:6px!important}
        .desktop-workspace-nav button[aria-selected="true"]{border-color:#b58a35!important;background:linear-gradient(135deg,rgba(199,151,53,.22),rgba(27,107,76,.16))!important;color:#f6d477!important;box-shadow:inset 0 0 0 1px rgba(230,190,92,.12),0 0 16px rgba(212,163,64,.08)!important}
        .terminal-workspace{grid-template-columns:220px minmax(0,1fr) 258px;gap:10px}
        .terminal-watchlist,.terminal-inspector,.terminal-chart-area{border-color:#242b35!important;border-radius:11px!important;background:linear-gradient(180deg,#0b121c,#070d15)!important;box-shadow:0 14px 34px rgba(0,0,0,.28)!important}
        .terminal-section-heading{color:#e8d49e!important;letter-spacing:1.35px}
        .terminal-live-dot{color:#69e6a6!important;border-color:#176344!important;background:rgba(10,65,43,.25)!important}
        .terminal-market-item:hover,.terminal-market-item.selected{background:rgba(24,91,65,.22)!important;border-color:#24734f!important;color:#f1f5f9!important}
        .terminal-market-tag{color:#e8c76e!important;background:#2b2413!important}
        .terminal-chart-heading h2{color:#f8fafc}
        .terminal-live-pill{background:#0b2a1e!important;border-color:#176344!important;color:#75e8a9!important}
        .terminal-inspector-card{border-color:#252d37!important;background:linear-gradient(145deg,#0d1621,#09111b)!important}
        .terminal-action{border-color:#34313a!important;background:#121923!important;color:#e8d49e!important}
        .terminal-action:hover{border-color:#a47b2c!important;background:#1a1d20!important}
        @media(max-width:1180px){.terminal-workspace{grid-template-columns:190px minmax(0,1fr)}}
        @media(max-width:760px){.terminal-workspace{grid-template-columns:minmax(0,1fr)}}

        /* DXB terminal design-system pass: consistent hierarchy, touch targets and responsive page rhythm. */
        :root{color-scheme:dark}
        main{max-width:1600px!important;margin-inline:auto!important;padding:clamp(12px,2vw,26px)!important}
        main section{min-width:0}
        main h1,main h2,main h3{letter-spacing:-.025em}
        main button,main select,main input,main textarea{font:inherit}
        main button{min-height:42px;transition:background .16s ease,border-color .16s ease,box-shadow .16s ease,transform .16s ease}
        main button:not(:disabled):active{transform:translateY(1px)}
        main button:focus-visible,main input:focus-visible,main select:focus-visible,main textarea:focus-visible{outline:2px solid #d7ad52!important;outline-offset:3px}
        main button:disabled{cursor:not-allowed!important;filter:saturate(.55)}
        main input,main select,main textarea{min-height:43px}
        main section[style*="border-radius: 18px"],main section[style*="borderRadius:18"]{box-shadow:0 10px 28px rgba(0,0,0,.2)}
        .desktop-workspace-nav{display:flex;align-items:center;flex-wrap:wrap}
        .desktop-workspace-nav button{min-height:44px;padding:10px 15px!important;border-radius:9px!important;font-weight:750!important;letter-spacing:.01em}
        .mobile-workspace-menu button{min-height:48px!important}
        .terminal-workspace{align-items:start!important}
        .terminal-watchlist,.terminal-inspector{min-width:0}
        .terminal-chart-area{min-width:0;overflow:hidden}
        .terminal-section-heading{font-size:11px!important;font-weight:850!important}
        .terminal-market-item{min-height:46px!important}
        .terminal-action{min-height:40px!important;border-radius:9px!important}
        main table{font-variant-numeric:tabular-nums}
        main details{border:1px solid #26384d;border-radius:10px;padding:10px 12px;background:rgba(8,17,31,.55)}
        main summary{cursor:pointer;font-weight:700}

        /* Mobile navigation correction: match the light terminal shell, not the legacy dark menu. */
        @media(max-width:700px){
          .mobile-workspace-menu{
            background:#ffffff!important;
            border:1px solid #dbe3ec!important;
            border-radius:16px!important;
            box-shadow:0 14px 34px rgba(15,23,42,.10)!important;
          }
          .mobile-workspace-menu button{
            background:#f8fafc!important;
            border:1px solid #e2e8f0!important;
            color:#172033!important;
            border-radius:11px!important;
            font-weight:750!important;
          }
          .mobile-workspace-menu button[aria-current="page"]{
            background:#eaf3ff!important;
            border:1px solid #2563eb!important;
            color:#1d4ed8!important;
            box-shadow:inset 0 0 0 1px rgba(37,99,235,.08)!important;
          }
          .mobile-menu-toggle{
            background:#ffffff!important;
            color:#172033!important;
            border:1px solid #d7e0ea!important;
            box-shadow:0 4px 14px rgba(15,23,42,.06)!important;
          }
          .mobile-menu-toggle span{color:#64748b!important}
        }
        /* Desktop + mobile: keep every workspace section in the top navigation. */
        .workspace-navigation{display:block!important;width:100%;min-width:0;margin:0 0 14px!important}
        .mobile-menu-toggle,.mobile-workspace-menu{display:none!important}
        .desktop-workspace-nav{
          display:flex!important;flex-direction:row!important;flex-wrap:wrap!important;
          align-items:center;gap:8px!important;width:100%;max-width:100%;box-sizing:border-box;
          overflow:visible!important;padding:9px!important;
          background:#0b1421!important;border:1px solid #263548!important;border-radius:13px!important;
          box-shadow:0 8px 24px rgba(15,23,42,.12)!important;
        }
        .desktop-workspace-nav button{
          display:inline-flex!important;align-items:center;justify-content:center;flex:0 0 auto!important;
          min-height:42px!important;padding:10px 15px!important;border-radius:9px!important;
          white-space:nowrap!important;font-size:12px!important;font-weight:750!important;
          border:1px solid #334155!important;background:#172334!important;color:#dbe6f3!important;
        }
        .desktop-workspace-nav button[aria-selected="true"]{
          border-color:#3b82f6!important;background:#17345a!important;color:#bfdbfe!important;
          box-shadow:inset 0 0 0 1px rgba(96,165,250,.12)!important;
        }
        @media(min-width:701px){
          .desktop-workspace-nav{flex-wrap:wrap!important;overflow:visible!important}
        }
        @media(max-width:700px){
          .desktop-workspace-nav{flex-wrap:nowrap!important;overflow-x:auto!important;overflow-y:hidden!important;scrollbar-width:thin}
          .desktop-workspace-nav button{flex:0 0 auto!important;padding:9px 12px!important;font-size:11px!important}
        }
        main [role="status"]{line-height:1.5}
        @media(max-width:900px){
          main{padding:12px!important}
          .desktop-workspace-nav{gap:5px!important}
          .desktop-workspace-nav button{flex:1 1 auto;justify-content:center}
          .terminal-workspace{grid-template-columns:minmax(0,1fr)!important}
          .terminal-watchlist{order:0}
          .terminal-chart-area{order:1}
          .terminal-inspector{order:2}
        }
        @media(max-width:600px){
          main{padding:9px!important}
          main section{scroll-margin-top:12px}
          main button{min-height:44px}
          /* Keep desktop navigation hidden on phones; use the dedicated mobile menu toggle. */
          .mobile-workspace-menu{grid-template-columns:repeat(2,minmax(0,1fr))!important}
          .terminal-watchlist,.terminal-inspector,.terminal-chart-area{border-radius:10px!important}
          main table{min-width:520px}
          main pre{max-width:100%;overflow:auto}
        }
        @media(prefers-reduced-motion:reduce){
          main button{transition:none!important}
          *,*::before,*::after{scroll-behavior:auto!important;animation-duration:.01ms!important;animation-iteration-count:1!important}
        }

      `}</style>
      <div className="dxb-page-content">
      {tab==="home"&&<section className="dxb-home-auth" style={{maxWidth:1440,margin:"0 auto",display:"grid",gap:18}}>
        <section className="dxb-home-auth-hero" style={{position:"relative",overflow:"hidden",...panel,padding:"clamp(20px,3vw,34px)",background:"linear-gradient(135deg,#111d2d,#091321)"}}>
          <div style={{color:"#d7b45d",fontSize:10,fontWeight:900,letterSpacing:2}}>PRIVATE OWNER WORKSPACE</div>
          <h2 style={{...title,fontSize:"clamp(25px,3vw,34px)",marginTop:10}}>Welcome to DXB BOT SIGNALS</h2>
          <p style={{...muted,lineHeight:1.75,maxWidth:760}}>You are signed in. Choose the workspace area you want to open. Your charts, market tools, signals and administration remain private to the owner account.</p>
        </section>
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(220px,1fr))",gap:12}}>
          {[[ "charts","Trading Chart","Open the chart workspace and select an available Exness instrument." ],[ "market-watch","Market Watch","Review the available market watchlist and prices." ],[ "live-signals","Signals","Review analytical signals and their current status." ],[ "demo-trading","Demo Trading","Open the manual demo-position tracker." ],[ "positions","Positions","Review manually recorded demo positions." ],[ "forex-news","Market News","Review market news and instrument context." ],[ "ai-predictions","AI Predictions","Explore Gemini scenario estimates for Gold, Bitcoin, Crude Oil and EURUSD." ],[ "demo-accounts","Demo Accounts","Open the available demo-account workspace tools." ],[ "settings","Settings","Open owner-only preferences and connection diagnostics." ]].filter(([id])=>(id!=="positions"||profile?.role==="admin")&&(id!=="ai-predictions"||profile?.role==="admin")).map(([id,label,description])=><button className="dxb-home-auth-card" key={id} type="button" onClick={()=>{setTab(id);setMobileNavOpen(false);}} style={{"--dxb-delay":`${80+[[ "charts","Trading Chart","Open the chart workspace and select an available Exness instrument." ],[ "market-watch","Market Watch","Review the available market watchlist and prices." ],[ "live-signals","Signals","Review analytical signals and their current status." ],[ "demo-trading","Demo Trading","Open the manual demo-position tracker." ],[ "positions","Positions","Review manually recorded demo positions." ],[ "forex-news","Market News","Review market news and instrument context." ],[ "demo-accounts","Demo Accounts","Open the available demo-account workspace tools." ],[ "settings","Settings","Open owner-only preferences and connection diagnostics." ]].findIndex(x=>x[0]===id)*70}ms`,textAlign:"left",padding:18,minHeight:120,border:"1px solid #2b4057",borderRadius:13,background:"#0b1727",color:"#e5edf7",cursor:"pointer",display:"grid",alignContent:"start",gap:8}}><span style={{fontSize:15,fontWeight:850}}>{label} <span style={{color:"#d7b45d"}}>→</span></span><span style={{fontSize:12,color:"#94a3b8",lineHeight:1.6,fontWeight:500}}>{description}</span></button>)}
        </div>
        <div style={{...muted,fontSize:11}}>Exness market data is read-only · MT5 integration is future planned only · Automatic broker execution is disabled.</div>
      </section>}
      {tab!=="market-watch"&&tab!=="home"&&<div className="dxb-page-heading"><div><div className="dxb-kicker">PRIVATE TRADING WORKSPACE</div><h2>{nav.find(([id])=>id===tab)?.[1]||"Workspace"}</h2><p>Market context for {symbol} · {timeframe} chart interval</p></div><div className="dxb-page-context"><span>{symbol}</span><span>{timeframe}</span><span>DEMO ONLY</span></div></div>}
      {tab==="market-watch"&&<MarketWatch api={API} token={session.access_token} onOpenChart={code=>{setSymbol(code);setTab("charts");setMobileNavOpen(false);}}/>}
      {tab==="demo-accounts"&&<DemoAccounts api={API} token={session.access_token}/>}
      {tab==="settings"&&<section style={{display:"grid",gap:14}}><section style={panel}><div style={{color:"#7dd3fc",fontSize:11,fontWeight:900,letterSpacing:2}}>WORKSPACE PREFERENCES</div><h2 style={title}>Settings</h2><p style={{...muted,lineHeight:1.65}}>Owner-only workspace controls and connection diagnostics. Market data remains read-only; no broker orders are placed from this website.</p><div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(190px,1fr))",gap:9}}>{[["dashboard","Workspace overview"],["prices","Bid / Ask watchlist"],["exness","Exness connection"],["calculator","P/L calculator"],["pairs","Instrument directory"]].map(([id,label])=><button key={id} type="button" onClick={()=>{setTab(id);setMobileNavOpen(false);}} style={{textAlign:"left",padding:14,border:"1px solid #2b4057",borderRadius:11,background:"#0b1727",color:"#dbeafe",fontWeight:750,cursor:"pointer"}}>{label}<span style={{display:"block",fontSize:11,color:"#94a3b8",fontWeight:500,marginTop:5}}>Open settings section →</span></button>)}</div></section></section>}
      {tab==="dashboard"&&<section style={{display:"grid",gap:14}}>
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(190px,1fr))",gap:12}}>
          <div style={panel}><div style={muted}>WORKSPACE</div><b>Private · Owner only</b><div style={muted}>{profile.email}</div></div>
          <div style={panel}><div style={muted}>LIVE SIGNAL ENGINE</div><b style={{color:"#7dd3fc"}}>CHECK LIVE SIGNALS</b><div style={muted}>Scanner status is shown in the Live Signals tab</div></div>
          <div style={panel}><div style={muted}>BROKER EXECUTION</div><b style={{color:"#86efac"}}>DISABLED</b><div style={muted}>Analysis only · No orders placed</div></div>
        </div>
        <section style={panel}><h2 style={title}>Your trading workspace</h2><p style={{...muted,lineHeight:1.7}}>Monitor market charts, forex and crypto pairs, gold and silver, Bid/Ask prices, Exness connectivity and strategy validation reports. Backtests remain private research and never become live signals automatically.</p>
        <div style={{display:"flex",gap:9,flexWrap:"wrap"}}><button style={button} onClick={()=>setTab("charts")}>Open live charts</button></div></section>
      </section>}
      {tab==="pairs"&&<section style={{display:"grid",gap:14}}>
        <section style={panel}><h2 style={title}>Find a trading pair</h2><p style={muted}>Browse every supported forex pair, cryptocurrency pair, gold and silver instrument. Select a symbol to open its chart.</p><div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))",gap:10}}><label style={muted}>Category<select style={input} value={instrumentCategory} onChange={e=>setInstrumentCategory(e.target.value)}>{instrumentCategories.map(x=><option key={x}>{x}</option>)}</select></label><label style={muted}>Search pairs<input style={input} value={instrumentSearch} onChange={e=>setInstrumentSearch(e.target.value)} placeholder="e.g. EURUSD, BTCUSD, XAUUSD"/></label></div></section>
        {visibleInstrumentGroups.length?visibleInstrumentGroups.map(group=><section key={group.category} style={panel}><h3 style={{fontSize:16,margin:"0 0 12px",color:"#7dd3fc"}}>{group.category} <span style={muted}>({group.items.length})</span></h3><div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(125px,1fr))",gap:8}}>{group.items.map(item=><button type="button" key={item.symbol} onClick={()=>{setSymbol(item.symbol);setTab("charts");setMobileNavOpen(false);}} style={{minHeight:48,padding:"10px 9px",border:"1px solid #2b4058",borderRadius:10,background:symbol===item.symbol?"#12334b":"#0a1524",color:symbol===item.symbol?"#7dd3fc":"#dbeafe",fontWeight:800,fontSize:13}}>{item.symbol}</button>)}</div></section>):<section style={panel}><p style={muted}>No supported pairs match your search.</p></section>}
      </section>}
      {tab==="prices"&&<MarketWatch api={API} token={session.access_token}/>}
      {tab==="positions"&&profile?.role==="admin"&&allowed&&<ManualPositions api={API} token={session.access_token}/> }
      {tab==="charts"&&<section aria-label="Four chart workspace" style={{width:"100%",minWidth:0,display:"grid",gap:12}}>
        <div style={{...panel,display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,flexWrap:"wrap",padding:"12px 15px"}}>
          <div><h2 style={{margin:0,fontSize:18,color:"#f8fafc"}}>Multi-chart workspace</h2><p style={{...muted,margin:"4px 0 0"}}>{chartPanels.length} chart{chartPanels.length===1?"":"s"} open · panels resize automatically as you close or add charts.</p></div>
          <button type="button" onClick={()=>setChartPanels(items=>[...items,{id:"chart-"+Date.now(),symbol:"",timeframe:"M15"}])} style={{...button,minHeight:40,padding:"9px 14px"}}>＋ Add chart</button>
        </div>
        <div className="dxb-multi-chart-grid" style={{gridTemplateColumns:chartPanels.length===1?"minmax(0,1fr)": "repeat(2,minmax(0,1fr))",alignItems:"stretch"}}>
          {chartPanels.map((chart,index)=><section key={chart.id} className="dxb-multi-chart-panel" style={{gridColumn:chartPanels.length===3&&index===2?"1 / -1":undefined,minWidth:0,width:"100%",minHeight:chartPanels.length===1?"min(72vh,900px)":undefined,display:"flex",flexDirection:"column"}} aria-label={`Chart window ${index+1}`}>
            <header className="dxb-multi-chart-header">
              <div className="dxb-multi-chart-title"><span className="dxb-multi-chart-index">{index+1}</span><strong>{chart.symbol==="USOIL"?"CRUDE OIL · USOIL":chart.symbol||(["XAUUSD","BTCUSD","USOIL","EURUSD"][index]||"Choose instrument")}</strong></div>
              <button type="button" aria-label={`Close chart ${index+1}`} title="Close chart" onClick={()=>setChartPanels(items=>items.filter(item=>item.id!==chart.id))} className="dxb-multi-chart-close">×</button>
            </header>
            {!chart.symbol?<div className="dxb-multi-chart-empty">
              <p>{["XAUUSD","BTCUSD","USOIL","EURUSD"][index]} is not currently available in the connected Exness market-data catalogue. Choose another listed instrument or reload the catalogue.</p>
              {exnessCatalogueLoading&&<span>Loading tradable instruments…</span>}
              {exnessCatalogueError&&<span role="alert">{exnessCatalogueError}</span>}
              <select aria-label={`Select instrument for chart ${index+1}`} value="" disabled={!instrumentCatalog.length} onChange={event=>{const value=event.target.value;if(value){setChartPanels(items=>items.map(item=>item.id===chart.id?{...item,symbol:value}:item));setSymbol(value);}}}>
                <option value="">{instrumentCatalog.length?"Choose instrument…":"No tradable instruments available"}</option>
                {instrumentCatalog.map(item=><option key={item.symbol} value={item.symbol}>{item.symbol}{item.display_name&&item.display_name!==item.symbol?" · "+item.display_name:""}</option>)}
              </select>
            </div>:<MarketChart api={API} token={session.access_token} symbol={chart.symbol} feedSymbol={chart.symbol} timeframe={chart.timeframe} onTimeframeChange={value=>setChartPanels(items=>items.map(item=>item.id===chart.id?{...item,timeframe:value}:item))} instruments={instrumentCatalog} onSymbolChange={value=>{setChartPanels(items=>items.map(item=>item.id===chart.id?{...item,symbol:value}:item));setSymbol(value);}} previewOnly={false}/>}
          </section>)}
        </div>
        {!chartPanels.length&&<div style={{...panel,textAlign:"center",padding:30}}><p style={muted}>All chart windows are closed.</p><button type="button" onClick={()=>setChartPanels([{id:"chart-"+Date.now(),symbol:"",timeframe:"M15"}])} style={button}>＋ Open a chart</button></div>}
      </section>}
      {tab==="demo-trading"&&<DemoTradingTerminal api={API} token={session.access_token} symbol={symbol} instruments={instrumentCatalog} onSymbolChange={setSymbol}/>}
       {tab==="exness-sync"&&profile?.role==="admin"&&<ExnessInstrumentSync api={API} token={session.access_token}/>}
      {tab==="forex-news"&&<EconomicNews api={API} token={session.access_token} symbol={symbol} instruments={instrumentCatalog} onSymbolChange={setSymbol}/>}
      {tab==="ai-predictions"&&profile?.role==="admin"&&<GeminiMarketPredictions api={API} token={session.access_token}/>}
      {allowed&&tab==="calculator"&&<ProfitLossCalculator instruments={instrumentCatalog}/>} 
      {tab==="live-signals"&&profile?.role==="admin"&&<ExnessSignalFeed api={API} token={session.access_token}/>}
      {tab==="exness"&&profile?.role==="admin"&&<section style={{...panel,display:"grid",gap:14}}><div><div style={{color:"#7dd3fc",fontSize:11,fontWeight:900,letterSpacing:2}}>OWNER-ONLY DIAGNOSTICS</div><h2 style={title}>Exness read-only market connection</h2><p style={{...muted,lineHeight:1.65}}>Check whether the configured Exness API key can access the Trading API. This check only verifies account access; it cannot place, modify or close trades. Your API key and private signing key are never displayed.</p></div><div style={{display:"flex",gap:10,alignItems:"center",flexWrap:"wrap"}}><button type="button" disabled={exnessLoading} onClick={checkExness} style={{...button,opacity:exnessLoading?0.65:1}}>{exnessLoading?"Checking Exness…":"Check connection"}</button><button type="button" disabled={exnessQuoteLoading} onClick={testExnessQuote} style={{...button,background:"#0f766e",color:"#ecfdf5",opacity:exnessQuoteLoading?0.65:1}}>{exnessQuoteLoading?"Requesting EURUSD…":"Test Exness live quote"}</button><span style={muted}>Requests EURUSD and waits briefly for the first live tick.</span></div>{exnessQuote&&<div style={{padding:14,borderRadius:12,border:"1px solid #166534",background:"rgba(6,78,59,.18)"}}><div style={{fontWeight:850,color:"#6ee7b7",marginBottom:8}}>LIVE EXNESS QUOTE · {exnessQuote.symbol||"EURUSD"}</div><div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(130px,1fr))",gap:10}}><div><div style={muted}>BID</div><div style={{fontSize:20,fontWeight:850,color:"#fb7185",fontVariantNumeric:"tabular-nums"}}>{Number(exnessQuote.bid).toFixed(5)}</div></div><div><div style={muted}>ASK</div><div style={{fontSize:20,fontWeight:850,color:"#34d399",fontVariantNumeric:"tabular-nums"}}>{Number(exnessQuote.ask).toFixed(5)}</div></div><div><div style={muted}>SPREAD</div><div style={{fontSize:16,fontWeight:800,fontVariantNumeric:"tabular-nums"}}>{Number(exnessQuote.spread??(exnessQuote.ask-exnessQuote.bid)).toFixed(5)}</div></div></div><div style={{...muted,marginTop:8}}>Source: Exness · Updated: {exnessQuote.updated_at||"just now"}</div></div>}{exnessStatus&&<div style={{padding:14,borderRadius:12,border:"1px solid "+(exnessStatus.connected?"#166534":"#854d0e"),background:exnessStatus.connected?"rgba(6,78,59,.18)":"rgba(120,53,15,.14)"}}><div style={{fontWeight:850,color:exnessStatus.connected?"#6ee7b7":"#fbbf24",marginBottom:8}}>{exnessStatus.connected?"CONNECTED":"NOT CONNECTED"}</div><div style={{...muted,color:"#cbd5e1"}}>Status: {exnessStatus.status||"unknown"}</div>{exnessStatus.http_status&&<div style={muted}>HTTP status: {exnessStatus.http_status}</div>}{exnessStatus.message&&<p style={{margin:"8px 0 0",color:"#fcd34d",fontSize:13,lineHeight:1.6}}>{exnessStatus.message}</p>}{Array.isArray(exnessStatus.missing)&&exnessStatus.missing.length>0&&<p style={{margin:"8px 0 0",color:"#fcd34d",fontSize:13}}>Missing Render settings: {exnessStatus.missing.join(", ")}</p>}{exnessStatus.websocket&&<div style={muted}>Live tick stream: {exnessStatus.websocket}</div>}{Number.isFinite(exnessStatus.cached_quotes)&&<div style={muted}>Cached live quotes: {exnessStatus.cached_quotes}</div>}{exnessStatus.note&&<p style={{margin:"8px 0 0",color:"#94a3b8",fontSize:12,lineHeight:1.6}}>{exnessStatus.note}</p>}</div>}<section style={{borderTop:"1px solid #26384d",paddingTop:14,display:"grid",gap:10}}>
        <div><h3 style={{fontSize:16,margin:"0 0 5px",color:"#7dd3fc"}}>Exness instrument specifications</h3><p style={{...muted,lineHeight:1.6,margin:0}}>Fetches current broker conditions for every exact tradable symbol in the loaded Exness catalogue. Records remain pending until contract-currency valuation and margin inputs are independently verified.</p></div>
        <div style={{display:"flex",gap:10,alignItems:"center",flexWrap:"wrap"}}><button type="button" disabled={specImportLoading||exnessCatalogueLoading||!!exnessCatalogueError||!exnessTradableInstruments.length} onClick={importPendingExnessSpecs} style={{...button,opacity:specImportLoading||!exnessInstruments.length?0.65:1}}>{specImportLoading?"Importing pending specifications…":"Import pending Exness specifications"}</button><span style={muted}>{exnessTradableInstruments.length} exact tradable symbols loaded · batches of 10</span></div>
        <div role="status" aria-live="polite" style={{padding:"10px 12px",border:"1px solid "+(exnessCatalogueError?"#854d0e":"#26384d"),borderRadius:10,background:exnessCatalogueError?"rgba(120,53,15,.12)":"#091321",display:"flex",gap:9,alignItems:"center",justifyContent:"space-between",flexWrap:"wrap"}}><span style={{...muted,color:exnessCatalogueError?"#fbbf24":"#cbd5e1"}}>{exnessCatalogueLoading?"Loading exact tradable symbols from Exness…":exnessCatalogueError?"Catalogue unavailable: "+exnessCatalogueError:exnessTradableInstruments.length+" exact tradable symbols loaded · "+exnessInstruments.length+" currently market-data supported"}</span><button type="button" disabled={exnessCatalogueLoading} onClick={()=>setExnessCatalogueRetry(v=>v+1)} style={{...button,background:"#263244",color:"#e5e7eb",padding:"9px 12px",boxShadow:"none",opacity:exnessCatalogueLoading?0.6:1}}>{exnessCatalogueLoading?"Loading…":"Reload catalogue"}</button></div>
        {specImportReport&&<div style={{padding:13,border:"1px solid #334155",borderRadius:10,background:"#091321",display:"grid",gap:6,fontSize:12,color:"#cbd5e1"}}><b style={{color:"#fbbf24"}}>IMPORT REPORT · PENDING ONLY</b><div>Requested: {specImportReport.requested} · Valid candidates: {specImportReport.candidates_received} · New records: {specImportReport.new_pending_records}</div><div>Skipped: {specImportReport.skipped.length} · Failed batches: {specImportReport.failed_batches.length}</div>{specImportReport.skipped.length>0&&<details><summary>Skipped symbols</summary><pre style={{whiteSpace:"pre-wrap",fontSize:11}}>{JSON.stringify(specImportReport.skipped,null,2)}</pre></details>}{specImportReport.failed_batches.length>0&&<details><summary>Failed batches</summary><pre style={{whiteSpace:"pre-wrap",fontSize:11}}>{JSON.stringify(specImportReport.failed_batches,null,2)}</pre></details>}<div style={{color:"#fbbf24"}}>Verification status: pending · Position sizing: disabled · Broker order execution: not used</div></div>}
      </section>
      <section style={{borderTop:"1px solid #26384d",paddingTop:14,display:"grid",gap:10}}>
        <div><h3 style={{fontSize:16,margin:"0 0 5px",color:"#7dd3fc"}}>Complete timeframe health scan</h3><p style={{...muted,lineHeight:1.6,margin:0}}>Checks all 15 candle intervals for each of the seven configured markets (105 symbol/timeframe checks). It reads candles only; it does not publish signals or change strategy settings.</p></div>
        <button type="button" disabled={timeframeHealthLoading||timeframeHealth?.status==="running"} onClick={startTimeframeHealthScan} style={{...button,opacity:timeframeHealthLoading||timeframeHealth?.status==="running"?0.65:1}}>{timeframeHealthLoading?"Starting scan…":timeframeHealth?.status==="running"?"Scanning Exness timeframes…":"Start complete timeframe scan"}</button>
        {timeframeHealth&&<div style={{display:"flex",gap:9,flexWrap:"wrap"}}>
          <button type="button" onClick={copyTimeframeHealthReport} style={{...button,background:"#0f766e",color:"#ecfdf5"}}>Copy complete scan report</button>
          <button type="button" onClick={downloadTimeframeHealthReport} style={{...button,background:"#1d4ed8",color:"#eff6ff"}}>Download report (JSON)</button>
        </div>}
        {timeframeHealthCopyStatus&&<div role="status" aria-live="polite" style={{...muted,color:timeframeHealthCopyStatus.startsWith("Complete")?"#86efac":"#fbbf24"}}>{timeframeHealthCopyStatus}</div>}
        {timeframeHealth&&<div style={{display:"grid",gap:10}}>
          <div style={{...muted,color:"#cbd5e1"}}>Status: <b>{timeframeHealth.status}</b>{Number.isFinite(timeframeHealth.completed_pairs)&&<span> · {timeframeHealth.completed_pairs}/{timeframeHealth.total_pairs} checks complete</span>}</div>
          {timeframeHealth.summary?.status_counts&&<div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(105px,1fr))",gap:7}}>{Object.entries(timeframeHealth.summary.status_counts).map(([status,count])=><div key={status} style={{padding:9,border:"1px solid #2b4057",borderRadius:9,background:"#0a1524"}}><div style={{fontSize:18,fontWeight:850,fontVariantNumeric:"tabular-nums"}}>{count}</div><div style={{...muted,fontSize:11}}>{status.replaceAll("_"," ")}</div></div>)}</div>}
          {timeframeHealth.summary?.by_timeframe&&<div style={{overflowX:"auto"}}><table style={{width:"100%",borderCollapse:"collapse",fontSize:12}}><thead><tr><th style={{textAlign:"left",padding:8,borderBottom:"1px solid #334155"}}>Interval</th><th style={{textAlign:"left",padding:8,borderBottom:"1px solid #334155"}}>Healthy</th><th style={{textAlign:"left",padding:8,borderBottom:"1px solid #334155"}}>Issues</th><th style={{textAlign:"left",padding:8,borderBottom:"1px solid #334155"}}>Closed</th></tr></thead><tbody>{Object.entries(timeframeHealth.summary.by_timeframe).map(([tf,states])=><tr key={tf}><td style={{padding:8,borderBottom:"1px solid #1e293b",fontWeight:800}}>{tf}</td><td style={{padding:8,borderBottom:"1px solid #1e293b",color:"#6ee7b7"}}>{states.healthy||0}</td><td style={{padding:8,borderBottom:"1px solid #1e293b",color:"#fbbf24"}}>{Object.entries(states).filter(([s])=>!["healthy","market_closed"].includes(s)).reduce((n,[,v])=>n+v,0)}</td><td style={{padding:8,borderBottom:"1px solid #1e293b"}}>{states.market_closed||0}</td></tr>)}</tbody></table></div>}
          {timeframeHealth.results?.length>0&&<details><summary style={{cursor:"pointer",color:"#93c5fd",fontSize:13}}>View symbol-by-symbol results ({timeframeHealth.results.length})</summary><div style={{maxHeight:340,overflow:"auto",marginTop:8,border:"1px solid #26384d",borderRadius:9}}><table style={{width:"100%",borderCollapse:"collapse",fontSize:11}}><thead><tr><th style={{textAlign:"left",padding:7}}>Market</th><th style={{textAlign:"left",padding:7}}>Interval</th><th style={{textAlign:"left",padding:7}}>Status</th><th style={{textAlign:"right",padding:7}}>Closed / valid</th><th style={{textAlign:"right",padding:7}}>Rejected</th></tr></thead><tbody>{timeframeHealth.results.map((row,i)=><tr key={row.symbol+"-"+row.timeframe+"-"+i}><td style={{padding:7,borderTop:"1px solid #1e293b"}}>{row.symbol}</td><td style={{padding:7,borderTop:"1px solid #1e293b"}}>{row.timeframe}</td><td style={{padding:7,borderTop:"1px solid #1e293b",color:row.status==="healthy"?"#6ee7b7":row.status==="market_closed"?"#94a3b8":"#fbbf24"}}>{row.status}</td><td style={{padding:7,borderTop:"1px solid #1e293b",textAlign:"right"}}>{row.closed_candles} / {row.valid_candles}</td><td style={{padding:7,borderTop:"1px solid #1e293b",textAlign:"right"}}>{row.rejected_candles}</td></tr>)}</tbody></table></div></details>}
          {timeframeHealth.completed_at&&<div style={muted}>Completed: {new Date(timeframeHealth.completed_at).toLocaleString()} · Duration: {timeframeHealth.duration_seconds}s</div>}
        </div>}
      </section>
      <div style={{borderTop:"1px solid #26384d",paddingTop:12,...muted}}>Exness is the only configured live market-data provider. Market data is read-only and no broker orders are placed.</div></section>}
          <p style={{...muted,marginTop:24}}>Private owner workspace · Tick volume is broker-provided activity, not exchange-wide traded volume · Live signal publication is analytical only · Automatic broker trade execution remains disabled.</p>
      </div>
    </>}
  </main>;
}