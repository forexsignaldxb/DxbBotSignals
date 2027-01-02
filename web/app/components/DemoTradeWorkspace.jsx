"use client";
import {useCallback,useEffect,useState} from "react";
const panel={background:"#0b1522",border:"1px solid #293747",borderRadius:12,padding:13,minWidth:0};
const field={background:"#0a1421",border:"1px solid #34465a",borderRadius:8,color:"#e5edf7",padding:10,width:"100%",boxSizing:"border-box"};
const fmt=v=>Number(v||0).toFixed(2);
const blocked=new Set(["US30_X10","US500_X100","USTEC_X100"]);
export default function DemoTradeWorkspace({api,token,account,symbol,onRefresh}){
 const [trades,setTrades]=useState([]),[summary,setSummary]=useState(null),[error,setError]=useState(""),[message,setMessage]=useState("");
 const [side,setSide]=useState("BUY"),[volume,setVolume]=useState(""),[sl,setSl]=useState(""),[tp,setTp]=useState(""),[preview,setPreview]=useState(null),[body,setBody]=useState(null),[busy,setBusy]=useState(false),[closing,setClosing]=useState("");
 const isBlocked=blocked.has(String(symbol||"").toUpperCase());
 const load=useCallback(async()=>{if(!api||!token||!account?.id)return;const r=await fetch(api+"/v1/demo-trades?account_id="+encodeURIComponent(account.id),{headers:{Authorization:"Bearer "+token},cache:"no-store"});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.detail||"Could not load demo trades.");setTrades(d.items||[]);setSummary(d.summary||null);},[api,token,account?.id]);
 useEffect(()=>{setPreview(null);load().catch(e=>setError(e.message));},[load]);
 const open=trades.filter(t=>t.status==="OPEN");
 const review=async()=>{setBusy(true);setError("");setMessage("");try{
  if(isBlocked)throw new Error("This instrument is excluded from demo trading.");
  if(!sl||Number(sl)<=0)throw new Error("Enter a valid Stop Loss.");
  const p={account_id:account.id,symbol:String(symbol).toUpperCase(),direction:side,stop_loss:sl,take_profit:tp||null,volume:volume||null,source:"manual"};setBody(p);
  const r=await fetch(api+"/v1/demo-trades/preview",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(p)});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.detail||"Preview failed.");setPreview(d.preview);setIdempotency(crypto.randomUUID());
 }catch(e){setError(e.message);}finally{setBusy(false);}};
 const confirm=async()=>{setBusy(true);try{const r=await fetch(api+"/v1/demo-trades",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json","Idempotency-Key":idempotency||crypto.randomUUID(),"X-Trade-Confirmation":"confirmed"},body:JSON.stringify({...body,expected_execution_price:preview.execution_price,expected_specification_version:preview.specification_version})});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.detail||"Order failed.");setMessage("Demo trade opened: "+d.item.symbol+" "+d.item.direction+" "+d.item.volume);setPreview(null);setBody(null);setIdempotency("");setVolume("");setSl("");setTp("");await onRefresh?.();await load();}catch(e){setError(e.message);}finally{setBusy(false);}};
 const close=async t=>{setClosing(t.id);try{const r=await fetch(api+"/v1/demo-trades/"+t.id+"/close",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json","Idempotency-Key":crypto.randomUUID()},body:JSON.stringify({account_id:account.id})});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.detail||"Close failed.");setMessage("Closed demo trade. Realized P/L: $"+fmt(d.realized_pnl));await onRefresh?.();await load();}catch(e){setError(e.message);}finally{setClosing("");}};
 return <section style={{display:"grid",gap:10}}>
  {error&&<div role="alert" style={{...panel,color:"#fecaca"}}>{error}</div>}{message&&<div role="status" style={{...panel,color:"#bbf7d0"}}>{message}</div>}
  <section style={panel}><b style={{color:"#d7b86a",fontSize:11}}>DEMO ORDER TICKET · {account.account_code}</b><p style={{fontSize:11,color:isBlocked?"#fca5a5":"#94a3b8"}}>{isBlocked?"Instrument excluded: broker conditions unavailable.":"Instrument "+symbol+" · demo only"}</p>
   <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}>
    <button onClick={()=>{setSide("BUY");setPreview(null);}} style={{padding:11,background:side==="BUY"?"#14532d":"#172334",color:"#dcfce7"}}>BUY</button><button onClick={()=>{setSide("SELL");setPreview(null);}} style={{padding:11,background:side==="SELL"?"#7f1d1d":"#172334",color:"#fee2e2"}}>SELL</button>
    <label style={{fontSize:11,color:"#94a3b8"}}>VOLUME LOTS<input style={{...field,marginTop:4}} value={volume} onChange={e=>{setVolume(e.target.value);setPreview(null);}} placeholder="Blank = auto size"/></label>
    <label style={{fontSize:11,color:"#94a3b8"}}>STOP LOSS REQUIRED<input style={{...field,marginTop:4}} value={sl} onChange={e=>{setSl(e.target.value);setPreview(null);}} placeholder="Price"/></label>
    <label style={{fontSize:11,color:"#94a3b8"}}>TAKE PROFIT OPTIONAL<input style={{...field,marginTop:4}} value={tp} onChange={e=>{setTp(e.target.value);setPreview(null);}} placeholder="Price"/></label>
    <div style={{fontSize:10,color:"#94a3b8",alignSelf:"end"}}>Manual volume remains subject to broker steps and the 5% risk cap.</div>
   </div>
   <button disabled={busy||isBlocked} onClick={review} style={{width:"100%",padding:12,marginTop:10,background:"#0ea5e9",border:0,borderRadius:8,fontWeight:900}}>{busy?"CHECKING…":"REVIEW DEMO ORDER"}</button>
   {preview&&<div style={{marginTop:10,padding:12,border:"1px solid #3c647b",borderRadius:8}}>
    <b style={{color:"#7dd3fc"}}>REVIEW · NOT PLACED</b>
    <p style={{fontSize:11,color:"#cbd5e1"}}>Entry {preview.execution_price} · {preview.volume} lots · SL {preview.stop_loss} · TP {preview.take_profit||"—"}</p>
    <p style={{fontSize:11,color:"#cbd5e1"}}>Risk $ {fmt(preview.estimated_stop_loss)} / budget $ {fmt(preview.risk_budget)} · Margin $ {fmt(preview.margin_required)}</p>
    <button disabled={busy} onClick={confirm} style={{padding:12,background:"#166534",color:"#dcfce7",border:0,borderRadius:8,fontWeight:900}}>CONFIRM DEMO TRADE</button>
    <button disabled={busy} onClick={()=>{setPreview(null);setBody(null);setIdempotency("");}} style={{padding:12,marginLeft:8}}>CANCEL</button>
   </div>}
   <p style={{fontSize:10,color:"#94a3b8"}}>Fresh quote, verified specification, 5% trade risk, 10% daily loss and margin are rechecked by the server. Confirmation is always required.</p>
  </section>
  <section style={panel}><b style={{fontSize:11,color:"#d7b86a"}}>OPEN DEMO POSITIONS ({open.length})</b>{open.length?open.map(t=><div key={t.id} style={{padding:10,borderBottom:"1px solid #26384d",display:"flex",justifyContent:"space-between",gap:8}}><div style={{fontSize:11,color:"#cbd5e1"}}>{t.symbol} {t.direction} · {t.volume} lots · Entry {t.execution_entry}<div>SL {t.stop_loss||"—"} · TP {t.take_profit||"—"} · Unrealized P/L monitor pending</div></div><button disabled={closing===t.id} onClick={()=>close(t)}>{closing===t.id?"CLOSING":"CLOSE"}</button></div>):<p style={{fontSize:11,color:"#94a3b8"}}>No open demo positions.</p>}</section>
  <section style={panel}><b style={{fontSize:11,color:"#d7b86a"}}>DEMO TRADE HISTORY</b>{trades.map(t=><div key={t.id} style={{padding:8,borderBottom:"1px solid #26384d",fontSize:11,color:"#cbd5e1"}}>{t.symbol} {t.direction} · {t.volume} lots · {t.status} · P/L {t.realized_pnl==null?"—":"$"+fmt(t.realized_pnl)}</div>)}</section>
  <div style={{fontSize:10,color:"#94a3b8"}}>Balance $ {fmt(summary?.balance??account.balance)} · Equity (unrealized P/L monitor pending) $ {fmt(summary?.equity??account.balance)} · Free margin {summary?"$ "+fmt(summary.free_margin):"—"} · Simulated only.</div>
 </section>;
}
