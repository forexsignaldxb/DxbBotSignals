"use client";
import {useCallback,useEffect,useState} from "react";

const symbols=["XAUUSD","BTCUSD","USOIL","EURUSD"];
const panel={background:"#0b1522",border:"1px solid #293747",borderRadius:12,padding:15,minWidth:0};
const button={background:"linear-gradient(135deg,#f2d17a,#bd8c32)",border:0,borderRadius:9,color:"#171006",fontWeight:900,padding:"11px 15px",cursor:"pointer"};

export default function ExnessInstrumentSync({api,token}){
 const [items,setItems]=useState([]),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[notice,setNotice]=useState(""),[error,setError]=useState("");
 const refresh=useCallback(async()=>{
  const r=await fetch(api+"/v1/admin/exness/instrument-specifications/status",{headers:{Authorization:"Bearer "+token,Accept:"application/json"},cache:"no-store"});
  const d=await r.json().catch(()=>({}));
  if(!r.ok)throw new Error(d.detail||"Could not load Exness specification status.");
  setItems(d.items||[]);
 },[api,token]);
 useEffect(()=>{let active=true;setLoading(true);refresh().catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[refresh]);
 const sync=async()=>{
  setBusy(true);setError("");setNotice("");
  try{
   const r=await fetch(api+"/v1/admin/exness/instrument-specifications/import-pending",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({symbols})});
   const d=await r.json().catch(()=>({}));
   if(!r.ok)throw new Error(d.detail||"Could not sync Exness instrument conditions.");
   const skipped=(d.skipped||[]).map(x=>x.symbol+": "+x.reason).join(" · ");
   setNotice("Exness check completed. "+d.candidates_received+" pending candidate(s) collected. "+(skipped?"Unavailable instruments: "+skipped+". ":"")+"Candidates remain disabled for position sizing until valuation and margin inputs are independently verified.");
   await refresh();
  }catch(e){setError(e.message||"Sync failed.");}
  finally{setBusy(false);}
 };
 return <section style={{display:"grid",gap:12,minWidth:0}}>
  <header style={panel}>
   <div style={{fontSize:10,letterSpacing:1.5,color:"#d7b86a",fontWeight:900}}>OWNER WORKSPACE · EXNESS</div>
   <h2 style={{fontSize:23,color:"#f8fafc",margin:"7px 0"}}>Instrument specification sync</h2>
   <p style={{fontSize:12,color:"#94a3b8",lineHeight:1.65,margin:0}}>Check the exact account-tradable Exness contract conditions for all four terminal instruments. This sync collects broker evidence only; it does not enable position sizing or place orders.</p>
   <button type="button" disabled={busy||loading} onClick={sync} style={{...button,marginTop:14,opacity:(busy||loading)?0.6:1}}>{busy?"CHECKING EXNESS…":"SYNC ALL 4 INSTRUMENTS"}</button>
   <button type="button" onClick={()=>{setError("");refresh().catch(e=>setError(e.message));}} style={{marginLeft:9,background:"#172334",border:"1px solid #34465a",borderRadius:9,color:"#dbe6f3",padding:"10px 13px",cursor:"pointer"}}>Refresh status</button>
  </header>
  {error&&<div role="alert" style={{...panel,color:"#fca5a5"}}>{error}</div>}
  {notice&&<div role="status" style={{...panel,color:"#fcd34d",fontSize:12,lineHeight:1.6}}>{notice}</div>}
  <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(190px,1fr))",gap:10}}>
   {symbols.map(code=>{const item=items.find(x=>x.symbol===code);const ready=item?.position_sizing_enabled===true;return <article key={code} style={{...panel,borderColor:ready?"#315b48":"#684c2b"}}>
    <div style={{fontSize:14,fontWeight:900,color:"#f1f5f9"}}>{code}</div>
    <div style={{fontSize:11,fontWeight:850,color:ready?"#86efac":"#fbbf24",marginTop:8}}>{loading?"LOADING…":ready?"VERIFIED · ENABLED":String(item?.status||"STATUS UNKNOWN").replaceAll("_"," ").toUpperCase()}</div>
    <div style={{fontSize:10,color:"#94a3b8",marginTop:9,lineHeight:1.6}}>Version: {item?.specification_version||"—"}<br/>Verified: {item?.verified_at||"—"}<br/>Expires: {item?.expires_at||"—"}</div>
   </article>;})}
  </div>
  <div style={{...panel,fontSize:11,color:"#94a3b8",lineHeight:1.7}}>Safety: imported conditions remain pending. Contract valuation, tick-value conversion and margin inputs must be independently verified before an instrument can be enabled for demo order sizing. Broker execution remains disabled.</div>
 </section>;
}
