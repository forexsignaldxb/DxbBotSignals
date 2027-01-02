"use client";
import {useCallback,useEffect,useMemo,useState} from "react";
import MarketChart from "./MarketChart";
import DemoTradeWorkspace from "./DemoTradeWorkspace";

const panel={background:"linear-gradient(155deg,#101a28,#080f19)",border:"1px solid #293747",borderRadius:12,padding:13,minWidth:0};
const control={background:"#0a1421",border:"1px solid #34465a",borderRadius:8,color:"#e5edf7",padding:"10px 11px",width:"100%",boxSizing:"border-box"};
const money=v=>Number(v||0).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});

export default function DemoTradingTerminal({api,token,symbol,timeframe,onTimeframeChange,instruments,onSymbolChange}){
 const [accounts,setAccounts]=useState([]),[defaultId,setDefaultId]=useState(null),[selectedId,setSelectedId]=useState("");
 const [loading,setLoading]=useState(true),[error,setError]=useState(""),[refreshedAt,setRefreshedAt]=useState(null),[showTools,setShowTools]=useState(false);
 const request=useCallback(async()=>{
  if(!api||!token)throw new Error("The authenticated demo-account API is unavailable.");
  const r=await fetch(api+"/v1/demo-accounts",{headers:{Accept:"application/json",Authorization:"Bearer "+token},cache:"no-store"});
  const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.detail||"Could not load demo accounts.");
  const rows=Array.isArray(d.items)?d.items:[];setAccounts(rows);setDefaultId(d.default_account_id||null);
  setSelectedId(current=>rows.some(x=>x.id===current&&x.status==="active")?current:(d.default_account_id||rows.find(x=>x.status==="active")?.id||""));
  setRefreshedAt(new Date());
 },[api,token]);
 useEffect(()=>{let active=true;setLoading(true);request().catch(e=>{if(active)setError(e.message||"Account loading failed.");}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[request]);
 const account=useMemo(()=>accounts.find(x=>x.id===selectedId&&x.status==="active")||null,[accounts,selectedId]);
 const activeAccounts=accounts.filter(x=>x.status==="active");
 const refresh=async()=>{setError("");try{await request();}catch(e){setError(e.message||"Refresh failed.");}};
 return <section style={{display:"grid",gap:10,minWidth:0}}>
  <section style={{...panel,display:"grid",gridTemplateColumns:"minmax(0,1.5fr) minmax(210px,1fr)",gap:12,alignItems:"center"}}>
   <div><div style={{fontSize:10,letterSpacing:1.6,fontWeight:900,color:"#d7b86a"}}>DXB DEMO TRADING TERMINAL</div><h2 style={{fontSize:21,margin:"5px 0",color:"#f8fafc"}}>Chart & account workspace</h2><div style={{fontSize:11,color:"#8fa1b5"}}>Exness market data · simulated trading · broker execution disabled</div></div>
   <div><label style={{display:"block",fontSize:11,color:"#9fb0c2",marginBottom:5}}>ACTIVE DEMO ACCOUNT</label><select aria-label="Select demo account" style={control} value={selectedId} onChange={e=>setSelectedId(e.target.value)} disabled={loading||!activeAccounts.length}>{activeAccounts.map(x=><option key={x.id} value={x.id}>{x.account_code}{x.id===defaultId?" · DEFAULT":""}</option>)}</select><div style={{display:"flex",justifyContent:"space-between",gap:8,marginTop:6,fontSize:10,color:"#71849a"}}><span>{refreshedAt?"Synced "+refreshedAt.toLocaleTimeString():"Loading account…"}</span><button type="button" onClick={refresh} style={{border:0,background:"transparent",color:"#7dd3fc",cursor:"pointer"}}>Refresh account</button></div></div>
  </section>
  {error&&<div role="alert" style={{...panel,color:"#fecaca"}}>{error}</div>}
  {loading?<div style={panel}>Loading your demo account…</div>:!account?<div style={{...panel,color:"#fcd34d"}}>No active demo account found. Create an account in Demo Accounts, then return here.</div>:<>
   <div style={{display:"grid",gridTemplateColumns:"repeat(3,minmax(0,1fr))",gap:8}}>
    {[["BALANCE","$"+money(account.balance)],["LEVERAGE","1:"+String(account.leverage||1000)],["ACCOUNT",account.account_code]].map(([label,value])=><div key={label} style={{...panel,padding:11}}><div style={{fontSize:9,color:"#8294a8",fontWeight:850,letterSpacing:1}}>{label}</div><div style={{fontSize:18,fontWeight:850,color:"#f1f5f9",marginTop:5}}>{value}</div></div>)}
   </div>
   <div style={{...panel,padding:8}}><MarketChart api={api} token={token} symbol={symbol} feedSymbol={symbol} timeframe={timeframe} onTimeframeChange={onTimeframeChange} instruments={instruments||[]} onSymbolChange={onSymbolChange} previewOnly={false}/></div>
   <button type="button" aria-expanded={showTools} onClick={()=>setShowTools(v=>!v)} style={{width:"100%",padding:13,border:"1px solid #3a5067",borderRadius:10,background:"#142438",color:"#e5edf7",fontWeight:850,textAlign:"left"}}>{showTools?"HIDE TRADING TOOLS":"SHOW TRADING TOOLS"} · Order ticket · Positions · History</button>
   {showTools&&<DemoTradeWorkspace api={api} token={token} account={account} symbol={symbol} onRefresh={refresh}/>}
  </>}
  <style jsx>{`@media(max-width:600px){section>div[style*="grid-template-columns: repeat(3"]{grid-template-columns:repeat(2,minmax(0,1fr))!important}}`}</style>
 </section>;
}
