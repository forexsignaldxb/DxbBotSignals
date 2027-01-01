"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import MarketChart from "./MarketChart";

const panel={background:"linear-gradient(155deg,#101a28,#080f19)",border:"1px solid #293747",borderRadius:12,padding:13,minWidth:0};
const control={background:"#0a1421",border:"1px solid #34465a",borderRadius:8,color:"#e5edf7",padding:"10px 11px",width:"100%",boxSizing:"border-box"};
const money=value=>Number(value||0).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
const key=value=>String(value??"—");

export default function DemoTradingTerminal({api,token,symbol,timeframe,onTimeframeChange,instruments,onSymbolChange}){
 const [accounts,setAccounts]=useState([]);
 const [defaultId,setDefaultId]=useState(null);
 const [selectedId,setSelectedId]=useState("");
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState("");
 const [refreshedAt,setRefreshedAt]=useState(null);
 const [orderSide,setOrderSide]=useState("BUY");
 const [showChartTools,setShowChartTools]=useState(false);
 const request=useCallback(async()=>{
  if(!api||!token)throw new Error("The authenticated demo-account API is unavailable.");
  const response=await fetch(api+"/v1/demo-accounts",{headers:{Accept:"application/json",Authorization:"Bearer "+token},cache:"no-store"});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data.detail||"Could not load demo accounts.");
  const rows=Array.isArray(data.items)?data.items:[];
  setAccounts(rows);setDefaultId(data.default_account_id||null);
  setSelectedId(current=>rows.some(row=>row.id===current&&row.status==="active")?current:(data.default_account_id||rows.find(row=>row.status==="active")?.id||""));
  setRefreshedAt(new Date());
 },[api,token]);
 useEffect(()=>{let active=true;setLoading(true);request().catch(e=>{if(active)setError(e.message||"Account loading failed.");}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[request]);
 const account=useMemo(()=>accounts.find(row=>row.id===selectedId&&row.status==="active")||null,[accounts,selectedId]);
 const activeAccounts=accounts.filter(row=>row.status==="active");
 const fmt=money;
 return <section style={{display:"grid",gap:10,minWidth:0}}>
  <section style={{...panel,display:"grid",gridTemplateColumns:"minmax(0,1.5fr) minmax(210px,1fr)",gap:12,alignItems:"center"}}>
   <div><div style={{fontSize:10,letterSpacing:1.6,fontWeight:900,color:"#d7b86a"}}>DXB DEMO TRADING TERMINAL</div><h2 style={{fontSize:21,margin:"5px 0",color:"#f8fafc"}}>Chart & account workspace</h2><div style={{fontSize:11,color:"#8fa1b5"}}>Exness market data · simulated account context · broker execution disabled</div></div>
   <div><label style={{display:"block",fontSize:11,color:"#9fb0c2",marginBottom:5}}>ACTIVE DEMO ACCOUNT</label><select aria-label="Select demo account" style={control} value={selectedId} onChange={event=>setSelectedId(event.target.value)} disabled={loading||!activeAccounts.length}>{activeAccounts.map(row=><option key={row.id} value={row.id}>{row.account_code}{row.id===defaultId?" · DEFAULT":""}</option>)}</select><div style={{display:"flex",justifyContent:"space-between",gap:8,marginTop:6,fontSize:10,color:"#71849a"}}><span>{refreshedAt?"Synced "+refreshedAt.toLocaleTimeString():"Loading account…"}</span><button type="button" onClick={()=>{setError("");setLoading(true);request().catch(e=>setError(e.message||"Refresh failed.")).finally(()=>setLoading(false));}} style={{border:0,background:"transparent",color:"#7dd3fc",cursor:"pointer"}}>Refresh account</button></div></div>
  </section>
  {error&&<div role="alert" style={{...panel,borderColor:"#783b43",color:"#fecaca"}}>{error}</div>}
  {loading?<div style={panel}>Loading your demo account…</div>:!account?<div style={{...panel,color:"#fcd34d"}}>No active demo account found. Create an account in Demo Accounts, then return here.</div>:<>
   <div style={{display:"grid",gridTemplateColumns:"repeat(4,minmax(0,1fr))",gap:8}}>
    {[[ "BALANCE","$"+fmt(account.balance) ],[ "EQUITY","$"+fmt(account.balance) ],[ "FREE MARGIN","—" ],[ "FLOATING P/L","$0.00" ]].map(([label,value])=><div key={label} style={{...panel,padding:11}}><div style={{fontSize:9,color:"#8294a8",fontWeight:850,letterSpacing:1}}>{label}</div><div style={{fontSize:"clamp(15px,2vw,22px)",fontWeight:850,color:label==="FLOATING P/L"?"#9fb0c2":"#f1f5f9",marginTop:5,fontVariantNumeric:"tabular-nums"}}>{value}</div></div>)}
   </div>
   <div style={{...panel,padding:8}}>
    <MarketChart api={api} token={token} symbol={symbol} feedSymbol={symbol} timeframe={timeframe} onTimeframeChange={onTimeframeChange} instruments={instruments||[]} onSymbolChange={onSymbolChange} previewOnly={false}/>
   </div>
   <button type="button" aria-expanded={showChartTools} aria-controls="chart-below-tools" onClick={()=>setShowChartTools(value=>!value)} style={{width:"100%",display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,padding:"13px 15px",border:"1px solid #3a5067",borderRadius:10,background:"linear-gradient(110deg,#142438,#0b1522)",color:"#e5edf7",fontWeight:850,cursor:"pointer",textAlign:"left"}}>
    <span style={{display:"flex",flexDirection:"column",gap:3}}><span style={{fontSize:12,letterSpacing:.8}}>{showChartTools?"HIDE CHART SETTINGS":"SHOW CHART SETTINGS"}</span><span style={{fontSize:10,fontWeight:500,color:"#91a4b9"}}>Order ticket · Open positions · Trade history · Account details</span></span>
    <span aria-hidden="true" style={{fontSize:18,color:"#d7b86a",lineHeight:1}}>{showChartTools?"−":"+"}</span>
   </button>
   {showChartTools&&<section id="chart-below-tools" style={{display:"grid",gridTemplateColumns:"minmax(0,1fr)",gap:10,minWidth:0}}>
    <section style={panel}>
     <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:8,flexWrap:"wrap"}}><div style={{fontSize:11,fontWeight:900,letterSpacing:1,color:"#d7b86a"}}>ORDER TICKET</div><div style={{fontSize:10,color:"#8fa1b5"}}>ACCOUNT · {key(account.account_code)}</div></div>
     <div style={{display:"grid",gridTemplateColumns:"repeat(2,minmax(0,1fr))",gap:8,marginTop:10}}>
      <button type="button" aria-pressed={orderSide==="BUY"} onClick={()=>setOrderSide("BUY")} style={{padding:"12px 8px",border:"1px solid "+(orderSide==="BUY"?"#22c55e":"#365064"),borderRadius:9,background:orderSide==="BUY"?"linear-gradient(135deg,#14532d,#166534)":"#0a1421",color:orderSide==="BUY"?"#dcfce7":"#9fb0c2",fontWeight:900,cursor:"pointer",letterSpacing:.6}}>▲ LONG / BUY</button>
      <button type="button" aria-pressed={orderSide==="SELL"} onClick={()=>setOrderSide("SELL")} style={{padding:"12px 8px",border:"1px solid "+(orderSide==="SELL"?"#ef4444":"#365064"),borderRadius:9,background:orderSide==="SELL"?"linear-gradient(135deg,#7f1d1d,#991b1b)":"#0a1421",color:orderSide==="SELL"?"#fee2e2":"#9fb0c2",fontWeight:900,cursor:"pointer",letterSpacing:.6}}>▼ SHORT / SELL</button>
     </div>
     <div style={{display:"grid",gridTemplateColumns:"repeat(2,minmax(0,1fr))",gap:8,marginTop:10}}>
      <label style={{fontSize:11,color:"#94a3b8"}}>ORDER TYPE<select disabled style={{...control,marginTop:5}}><option>Market</option></select></label>
      <label style={{fontSize:11,color:"#94a3b8"}}>VOLUME (LOTS)<input disabled style={{...control,marginTop:5}} value="0.01" readOnly/></label>
      <label style={{fontSize:11,color:"#94a3b8"}}>STOP LOSS<input disabled style={{...control,marginTop:5}} placeholder="Awaiting verified order service"/></label>
      <label style={{fontSize:11,color:"#94a3b8"}}>TAKE PROFIT<input disabled style={{...control,marginTop:5}} placeholder="Awaiting verified order service"/></label>
     </div>
     <button type="button" disabled aria-disabled="true" style={{width:"100%",padding:11,marginTop:10,border:0,borderRadius:8,background:"#334155",color:"#cbd5e1",fontWeight:900,cursor:"not-allowed"}}>REVIEW {orderSide==="BUY"?"LONG / BUY":"SHORT / SELL"} ORDER · NOT AVAILABLE</button>
     <p role="status" style={{fontSize:11,lineHeight:1.55,color:"#fbbf24",margin:"10px 0 0"}}>Direction selection is available, but order submission remains locked until the server-side demo execution service, verified Exness contract specifications, margin checks, position ledger and P/L monitoring are implemented. Selecting a side does not place a trade.</p>
    </section>
    <section style={panel}>
     <div style={{fontSize:11,fontWeight:900,letterSpacing:1,color:"#d7b86a"}}>OPEN POSITIONS</div>
     <div style={{padding:"20px 4px",color:"#94a3b8",fontSize:12}}>Position records are not yet connected to this account view.</div>
    </section>
    <section style={panel}>
     <div style={{fontSize:11,fontWeight:900,letterSpacing:1,color:"#d7b86a"}}>TRADE HISTORY</div>
     <p style={{fontSize:11,color:"#71849a",lineHeight:1.5,marginBottom:0}}>Historical demo trades will appear here after the server-side trade ledger and history endpoints are integrated.</p>
    </section>
    <div style={{fontSize:10,color:"#71849a",padding:"2px 3px"}}>Account {key(account.account_code)} · Leverage 1:{key(account.leverage||1000)} · Simulated funds only. Equity is shown equal to balance until position-level floating P/L is available.</div>
   </section>}
  </>}
  <style jsx>{`
   @media(max-width:700px){section>section[style*="grid-template-columns: minmax(0px, 1.5fr)"]{grid-template-columns:minmax(0,1fr)!important}}
   @media(max-width:600px){section>div[style*="grid-template-columns: repeat(4"]{grid-template-columns:repeat(2,minmax(0,1fr))!important}}
  `}</style>
 </section>;
}
