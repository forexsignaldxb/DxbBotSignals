"use client";
import {useCallback,useEffect,useMemo,useState} from "react";
import DemoTradeWorkspace from "./DemoTradeWorkspace";

const panel={background:"linear-gradient(155deg,#101a28,#080f19)",border:"1px solid #293747",borderRadius:12,padding:13,minWidth:0};
const control={background:"#0a1421",border:"1px solid #34465a",borderRadius:8,color:"#e5edf7",padding:"10px 11px",width:"100%",boxSizing:"border-box"};

export default function DemoTradingTerminal({api,token,symbol,instruments,onSymbolChange}){
 const [accounts,setAccounts]=useState([]),[defaultId,setDefaultId]=useState(null),[selectedId,setSelectedId]=useState("");
 const [loading,setLoading]=useState(true),[error,setError]=useState(""),[refreshedAt,setRefreshedAt]=useState(null);
 const request=useCallback(async()=>{
  if(!api||!token)throw new Error("The authenticated demo-account API is unavailable.");
  const r=await fetch(api+"/v1/demo-accounts",{headers:{Accept:"application/json",Authorization:"Bearer "+token},cache:"no-store"});
  const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.detail||"Could not load demo accounts.");
  const rows=Array.isArray(d.items)?d.items:[];setAccounts(rows);setDefaultId(d.default_account_id||null);
  setSelectedId(current=>rows.some(x=>x.id===current&&x.status==="active")?current:(d.default_account_id||rows.find(x=>x.status==="active")?.id||""));
  setRefreshedAt(new Date());
 },[api,token]);
 useEffect(()=>{let active=true;setLoading(true);setError("");request().catch(e=>{if(active)setError(e.message||"Account loading failed.");}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[request]);
 const account=useMemo(()=>accounts.find(x=>x.id===selectedId&&x.status==="active")||null,[accounts,selectedId]);
 const activeAccounts=accounts.filter(x=>x.status==="active");
 const refresh=async()=>{setError("");try{await request();}catch(e){setError(e.message||"Refresh failed.");}};
 return <section style={{display:"grid",gap:12,minWidth:0}}>
  <section style={{...panel,display:"grid",gridTemplateColumns:"minmax(0,1fr) minmax(190px,.8fr)",gap:12,alignItems:"center"}}>
   <div><div style={{fontSize:10,letterSpacing:1.6,fontWeight:900,color:"#d7b86a"}}>DXB DEMO ACCOUNT</div><h2 style={{fontSize:22,margin:"5px 0",color:"#f8fafc"}}>Demo trading workspace</h2><div style={{fontSize:11,color:"#8fa1b5"}}>Virtual funds only · simulated orders · Exness broker execution disabled</div></div>
   <div><label style={{display:"block",fontSize:11,color:"#9fb0c2",marginBottom:5}}>ACTIVE DEMO ACCOUNT</label><select aria-label="Select demo account" style={control} value={selectedId} onChange={e=>setSelectedId(e.target.value)} disabled={loading||!activeAccounts.length}>{activeAccounts.map(x=><option key={x.id} value={x.id}>{x.account_code}{x.id===defaultId?" · DEFAULT":""}</option>)}</select><div style={{display:"flex",justifyContent:"space-between",gap:8,marginTop:6,fontSize:10,color:"#71849a"}}><span>{refreshedAt?"Synced "+refreshedAt.toLocaleTimeString():"Loading account…"}</span><button type="button" onClick={refresh} style={{border:0,background:"transparent",color:"#7dd3fc",cursor:"pointer"}}>Refresh account</button></div></div>
  </section>
  {error&&<div role="alert" style={{...panel,color:"#fecaca"}}>{error}</div>}
  {loading?<div style={panel}>Loading your demo account…</div>:!account?<div style={{...panel,color:"#fcd34d"}}>No active demo account found. Open Demo Accounts to create or activate an account, then return here.</div>:<>
   <section style={{...panel,display:"grid",gridTemplateColumns:"minmax(0,1fr) minmax(170px,.7fr)",gap:10,alignItems:"center"}}>
    <div><div style={{fontSize:10,color:"#8fa1b5",letterSpacing:1.3,fontWeight:850}}>TRADING INSTRUMENT</div><select aria-label="Trading instrument" style={{...control,marginTop:6}} value={symbol} onChange={e=>onSymbolChange?.(e.target.value)}>{(instruments||[]).map(x=><option key={x.symbol||x} value={x.symbol||x}>{x.symbol||x}</option>)}</select></div>
    <div style={{fontSize:11,color:"#94a3b8",lineHeight:1.5}}>Order availability is checked against the current verified Exness contract specification. If a specification is not enabled, order review stays blocked.</div>
   </section>
   <DemoTradeWorkspace api={api} token={token} account={account} symbol={symbol} onRefresh={refresh}/>
  </>}
  <style jsx>{`@media(max-width:600px){section>section{grid-template-columns:1fr!important}}`}</style>
 </section>;
}
