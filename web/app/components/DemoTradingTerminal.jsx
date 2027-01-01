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
    {[["BALANCE","$"+fmt(account.balance)],["EQUITY","$"+fmt(account.balance)],["FREE MARGIN","—"],["FLOATING P/L","$0.00"]].map(([label,value])=><div key={label} style={{...panel,padding:11}}><div style={{fontSize:9,color:"#8294a8",fontWeight:850,letterSpacing:1}}>{label}</div><div style={{fontSize:"clamp(15px,2vw,22px)",fontWeight:850,color:label==="FLOATING P/L"?"#9fb0c2":"#f1f5f9",marginTop:5,fontVariantNumeric:"tabular-nums"}}>{value}</div></div>)}
   </div>
   <div style={{...panel,padding:8}}>
    <MarketChart api={api} token={token} symbol={symbol} feedSymbol={symbol} timeframe={timeframe} onTimeframeChange={onTimeframeChange} instruments={instruments||[]} onSymbolChange={onSymbolChange} previewOnly={false}/>
   </div>
   <div style={{display:"grid",gridTemplateColumns:"minmax(0,1.1fr) minmax(0,1fr)",gap:10}}>
    <section style={panel}><div style={{fontSize:11,fontWeight:900,letterSpacing:1,color:"#d7b86a"}}>ORDER TICKET</div><div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginTop:10}}><label style={{fontSize:11,color:"#94a3b8"}}>ORDER TYPE<select disabled style={{...control,marginTop:5}}><option>Market</option></select></label><label style={{fontSize:11,color:"#94a3b8"}}>VOLUME (LOTS)<input disabled style={{...control,marginTop:5}} value="0.01" readOnly/></label><label style={{fontSize:11,color:"#94a3b8"}}>STOP LOSS<input disabled style={{...control,marginTop:5}} placeholder="Not available"/></label><label style={{fontSize:11,color:"#94a3b8"}}>TAKE PROFIT<input disabled style={{...control,marginTop:5}} placeholder="Not available"/></label></div><div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginTop:10}}><button type="button" disabled style={{padding:11,border:0,borderRadius:8,background:"#14532d",color:"#bbf7d0",fontWeight:900,opacity:.55}}>BUY</button><button type="button" disabled style={{padding:11,border:0,borderRadius:8,background:"#7f1d1d",color:"#fecaca",fontWeight:900,opacity:.55}}>SELL</button></div><p style={{fontSize:11,lineHeight:1.55,color:"#fbbf24",margin:"10px 0 0"}}>Order submission is intentionally locked. The current backend has account lifecycle APIs but not a verified demo order, pricing, margin, position and P/L execution service. No simulated order will be accepted until those server-side controls are implemented and tested.</p></section>
    <section style={panel}><div style={{fontSize:11,fontWeight:900,letterSpacing:1,color:"#d7b86a"}}>OPEN POSITIONS</div><div style={{padding:"20px 4px",color:"#94a3b8",fontSize:12}}>Position records are not yet connected to this account view.</div><div style={{borderTop:"1px solid #26384d",paddingTop:10,fontSize:11,color:"#94a3b8"}}>TRADE HISTORY</div><p style={{fontSize:11,color:"#71849a",lineHeight:1.5}}>Historical demo trades will appear here after the server-side trade ledger and history endpoints are integrated.</p></section>
   </div>
   <div style={{fontSize:10,color:"#71849a",padding:"2px 3px"}}>Account {key(account.account_code)} · Leverage 1:{key(account.leverage||1000)} · Simulated funds only. Equity is shown equal to balance until position-level floating P/L is available.</div>
  </>}
  <style jsx>{`
   @media(max-width:700px){section>div[style*="grid-template-columns: minmax(0px, 1.5fr)"]{grid-template-columns:minmax(0,1fr)!important}}
   @media(max-width:600px){section>div[style*="grid-template-columns: repeat(4"]{grid-template-columns:repeat(2,minmax(0,1fr))!important}}
   @media(max-width:560px){section>div[style*="grid-template-columns: minmax(0, 1.1fr)"]{grid-template-columns:minmax(0,1fr)!important}}
  `}</style>
 </section>;
}
