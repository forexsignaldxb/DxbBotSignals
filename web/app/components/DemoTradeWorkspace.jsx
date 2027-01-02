"use client";
import {useCallback,useEffect,useState} from "react";
const panel={background:"#0b1522",border:"1px solid #293747",borderRadius:12,padding:13,minWidth:0};
const field={background:"#0a1421",border:"1px solid #34465a",borderRadius:8,color:"#e5edf7",padding:10,width:"100%",boxSizing:"border-box"};
const fmt=v=>Number(v||0).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
const key=()=>globalThis.crypto?.randomUUID?.()||("dxb-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2));
const blocked=new Set(["US30_X10","US500_X100","USTEC_X100"]);
export default function DemoTradeWorkspace({api,token,account,symbol,onRefresh}){
 const [trades,setTrades]=useState([]),[summary,setSummary]=useState(null),[error,setError]=useState(""),[message,setMessage]=useState("");
 const [quotes,setQuotes]=useState({}),[quoteError,setQuoteError]=useState("Waiting for the first Exness tick…");
 const [specStatus,setSpecStatus]=useState([]),[specBusy,setSpecBusy]=useState(false),[specNotice,setSpecNotice]=useState("");
 const [side,setSide]=useState("BUY"),[volume,setVolume]=useState(""),[sl,setSl]=useState(""),[tp,setTp]=useState(""),[preview,setPreview]=useState(null),[body,setBody]=useState(null),[idempotency,setIdempotency]=useState(""),[busy,setBusy]=useState(false),[closing,setClosing]=useState("");
 const isBlocked=blocked.has(String(symbol||"").toUpperCase());
 const load=useCallback(async()=>{if(!api||!token||!account?.id)return;const r=await fetch(api+"/v1/demo-trades?account_id="+encodeURIComponent(account.id),{headers:{Authorization:"Bearer "+token},cache:"no-store"});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.detail||"Could not load demo trades.");setTrades(d.items||[]);setSummary(d.summary||null);},[api,token,account?.id]);
 useEffect(()=>{setPreview(null);setBody(null);setIdempotency("");load().catch(e=>setError(e.message));},[load,symbol]);
 useEffect(()=>{if(!api||!token)return;let active=true;fetch(api+"/v1/admin/exness/instrument-specifications/status",{headers:{Authorization:"Bearer "+token,Accept:"application/json"},cache:"no-store"}).then(async r=>{const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.detail||"Specification status unavailable.");return d;}).then(d=>{if(active)setSpecStatus(d.items||[]);}).catch(e=>{if(active)setSpecNotice(e.message);});return()=>{active=false;};},[api,token]);
 const syncSpecs=async()=>{setSpecBusy(true);setSpecNotice("");try{const r=await fetch(api+"/v1/admin/exness/instrument-specifications/import-pending",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({symbols:["XAUUSD","BTCUSD","USOIL","EURUSD"]})});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.detail||"Could not import Exness instrument conditions.");const skipped=(d.skipped||[]).map(x=>x.symbol+": "+x.reason).join(" · ");setSpecNotice("Exness conditions checked: "+d.candidates_received+" pending candidate(s) collected. Candidates are not enabled for sizing until their valuation and margin inputs are independently verified."+(skipped?" Skipped: "+skipped:""));const s=await fetch(api+"/v1/admin/exness/instrument-specifications/status",{headers:{Authorization:"Bearer "+token,Accept:"application/json"},cache:"no-store"});const status=await s.json().catch(()=>({}));if(s.ok)setSpecStatus(status.items||[]);}catch(e){setSpecNotice(e.message);}finally{setSpecBusy(false);}};
 const open=trades.filter(t=>t.status==="OPEN");
 const quoteSymbols=[...new Set([String(symbol||"").toUpperCase(),...open.map(t=>String(t.symbol||"").toUpperCase())].filter(Boolean))];
 const quoteKey=quoteSymbols.slice().sort().join("|");
 const quoteCodes=quoteKey?quoteKey.split("|"):[];
 useEffect(()=>{
  if(!api||!token||!quoteCodes.length)return;
  let active=true;
  const refreshQuotes=async()=>{
   const results=await Promise.all(quoteCodes.map(async code=>{
    try{
     const r=await fetch(api+"/v1/market/exness/quote?symbol="+encodeURIComponent(code),{headers:{Authorization:"Bearer "+token,Accept:"application/json"},cache:"no-store"});
     const d=await r.json().catch(()=>({}));
     const bid=Number(d.bid),ask=Number(d.ask),age=Number(d.age_seconds);
     if(!r.ok||d.stale||!(bid>0&&ask>=bid)||!Number.isFinite(age)||age<0||age>15)throw new Error(d.detail||"Waiting for a fresh market tick.");
     return [code,{...d,bid,ask,received_at:Date.now()}];
    }catch{return [code,null];}
   }));
   if(!active)return;
   setQuotes(current=>{const next={...current};for(const [code,value] of results){if(value)next[code]=value;else delete next[code];}return next;});
   setQuoteError(results.some(([code,value])=>code===String(symbol||"").toUpperCase()&&value)?"":"Waiting for a fresh Exness tick…");
  };
  refreshQuotes();
  const timer=setInterval(refreshQuotes,1500);
  return()=>{active=false;clearInterval(timer);};
 },[api,token,quoteKey,symbol]);
 const quote=quotes[String(symbol||"").toUpperCase()]||null;
 const floatingFor=t=>{
  const q=quotes[String(t.symbol||"").toUpperCase()];
  const entry=Number(t.execution_entry),lots=Number(t.volume),value=Number(t.price_value_per_lot);
  if(!q||!(entry>0&&lots>0&&value>0))return null;
  const exit=t.direction==="BUY"?q.bid:q.ask;
  return (t.direction==="BUY"?exit-entry:entry-exit)*lots*value;
 };
 const pnlValues=open.map(t=>floatingFor(t));
 const floatingComplete=pnlValues.every(v=>v!==null);
 const floatingPnl=pnlValues.reduce((sum,v)=>sum+(v??0),0);
 const localEquity=Number(summary?.balance??account.balance)+floatingPnl;
 const localUsed=open.reduce((sum,t)=>sum+Number(t.margin_required||0),0);
 const localFree=localEquity-localUsed;
 const review=async()=>{setBusy(true);setError("");setMessage("");try{
  if(isBlocked)throw new Error("This instrument is excluded from demo trading.");
  if(!sl||Number(sl)<=0)throw new Error("Enter a valid Stop Loss.");
  const p={account_id:account.id,symbol:String(symbol).toUpperCase(),direction:side,stop_loss:sl,take_profit:tp||null,volume:volume||null,source:"manual"};setBody(p);
  const r=await fetch(api+"/v1/demo-trades/preview",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(p)});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.detail||"Preview failed.");setPreview(d.preview);setIdempotency(key());
 }catch(e){setError(e.message);}finally{setBusy(false);}};
 const confirm=async()=>{if(!preview||!body)return;setBusy(true);setError("");try{const r=await fetch(api+"/v1/demo-trades",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json","Idempotency-Key":idempotency||key(),"X-Trade-Confirmation":"confirmed"},body:JSON.stringify({...body,expected_execution_price:preview.execution_price,expected_specification_version:preview.specification_version})});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.detail||"Order failed.");setMessage("Demo trade opened: "+d.item.symbol+" "+d.item.direction+" "+d.item.volume);setPreview(null);setBody(null);setIdempotency("");setVolume("");setSl("");setTp("");await onRefresh?.();await load();}catch(e){setError(e.message);}finally{setBusy(false);}};
 const close=async t=>{setClosing(t.id);setError("");try{const r=await fetch(api+"/v1/demo-trades/"+t.id+"/close",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json","Idempotency-Key":key()},body:JSON.stringify({account_id:account.id})});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.detail||"Close failed.");setMessage("Closed demo trade. Realized P/L: $"+fmt(d.realized_pnl));await onRefresh?.();await load();}catch(e){setError(e.message);}finally{setClosing("");}};
 const metric=(label,value,accent="#f1f5f9")=><div key={label} style={{...panel,padding:11}}><div style={{fontSize:9,color:"#8294a8",fontWeight:850,letterSpacing:1}}>{label}</div><div style={{fontSize:18,fontWeight:850,color:accent,marginTop:5,fontVariantNumeric:"tabular-nums"}}>{value}</div></div>;
 const balance=summary?.balance??account.balance,equity=localEquity,used=localUsed,free=localFree;
 return <section style={{display:"grid",gap:10,minWidth:0}}>
  <section style={panel}>
   <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:8,flexWrap:"wrap"}}><div><b style={{color:"#d7b86a",fontSize:11}}>ACCOUNT FUNDS & MARGIN</b><div style={{fontSize:10,color:"#94a3b8",marginTop:4}}>Account {account.account_code} · Leverage 1:{account.leverage||1000} · Virtual funds only</div></div><button type="button" onClick={()=>load().catch(e=>setError(e.message))} style={{...field,width:"auto",cursor:"pointer"}}>Refresh figures</button></div>
   <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(135px,1fr))",gap:8,marginTop:10}}>
    {metric("BALANCE","$"+fmt(balance))}
    {metric("EQUITY","$"+fmt(equity),floatingPnl>=0?"#86efac":"#fca5a5")}
    {metric("FLOATING P/L",(floatingPnl>=0?"+$":"-$")+fmt(Math.abs(floatingPnl)),floatingPnl>=0?"#86efac":"#fca5a5") }
    {metric("USED MARGIN","$"+fmt(used),"#fbbf24")}
    {metric("FREE MARGIN","$"+fmt(free),"#86efac")}
    {metric("LEVERAGE","1:"+String(account.leverage||1000))}
    {metric("OPEN POSITIONS",String(open.length))}
   </div>
   <div style={{fontSize:10,color:"#94a3b8",marginTop:8}}>Floating P/L, equity and free margin are calculated locally in this browser from incoming Exness Bid/Ask prices. {floatingComplete?"All open positions have a fresh quote.":"Waiting for fresh quotes for one or more open positions."} No server-side P/L calculations are performed.</div>
  </section>
  {error&&<div role="alert" style={{...panel,color:"#fecaca"}}>{error}</div>}{message&&<div role="status" style={{...panel,color:"#bbf7d0"}}>{message}</div>}
  <section style={panel} aria-live="polite"><div style={{display:"flex",justifyContent:"space-between",gap:8,alignItems:"center",flexWrap:"wrap"}}><b style={{fontSize:11,color:"#d7b86a"}}>LIVE EXNESS PRICES · {symbol}</b><span style={{fontSize:10,color:quote?"#86efac":"#fbbf24"}}>{quote?"LIVE · "+Number(quote.age_seconds||0).toFixed(1)+"s old":"PRICE UNAVAILABLE"}</span></div>{quote?<div style={{display:"grid",gridTemplateColumns:"repeat(2,minmax(0,1fr))",gap:8,marginTop:10}}><div style={{...panel,borderColor:"#713b47"}}><div style={{fontSize:10,color:"#fca5a5",fontWeight:850}}>BID · SELL</div><div style={{fontSize:24,fontWeight:900,color:"#fee2e2",fontVariantNumeric:"tabular-nums"}}>{quote.bid}</div></div><div style={{...panel,borderColor:"#315b48"}}><div style={{fontSize:10,color:"#86efac",fontWeight:850}}>ASK · BUY</div><div style={{fontSize:24,fontWeight:900,color:"#dcfce7",fontVariantNumeric:"tabular-nums"}}>{quote.ask}</div></div><div style={{gridColumn:"1/-1",fontSize:10,color:"#94a3b8"}}>Spread: {quote.spread} · Source: {quote.provider} · Updated: {quote.received_at?new Date(quote.received_at).toLocaleTimeString():"—"}</div></div>:<div role="status" style={{fontSize:11,color:"#fbbf24",marginTop:8}}>{quoteError} New orders remain unavailable until a fresh quote arrives.</div>}</section>
  <section style={panel}>
   <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:8,flexWrap:"wrap"}}><b style={{color:"#d7b86a",fontSize:11}}>EXNESS CONTRACT SPECIFICATIONS</b><button type="button" disabled={specBusy} onClick={syncSpecs} style={{...field,width:"auto",cursor:"pointer",opacity:specBusy ? 0.6 : 1}}>{specBusy?"CHECKING EXNESS…":"SYNC ALL 4 INSTRUMENTS"}</button></div>
   <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(125px,1fr))",gap:7,marginTop:9}}>
    {["XAUUSD","BTCUSD","USOIL","EURUSD"].map(code=>{const item=specStatus.find(x=>x.symbol===code);const ready=item?.position_sizing_enabled===true;return <div key={code} style={{...panel,padding:9,borderColor:ready?"#315b48":"#684c2b"}}><div style={{fontWeight:850,fontSize:11,color:"#e5edf7"}}>{code}</div><div style={{fontSize:10,marginTop:4,color:ready?"#86efac":"#fbbf24"}}>{ready?"VERIFIED · ENABLED":String(item?.status||"STATUS UNKNOWN").replaceAll("_"," ").toUpperCase()}</div></div>;})}
   </div>
   {specNotice&&<div role="status" style={{fontSize:10,color:"#fbbf24",marginTop:8}}>{specNotice}</div>}
   <div style={{fontSize:10,color:"#94a3b8",marginTop:8}}>Sync retrieves exact account-tradable Exness conditions as pending evidence. It does not invent tick-value conversions, margin values or enable position sizing. Only independently verified, unexpired specifications can unlock orders.</div>
  </section>
  <section style={panel}><b style={{color:"#d7b86a",fontSize:11}}>DEMO ORDER TICKET · {account.account_code}</b><p style={{fontSize:11,color:isBlocked?"#fca5a5":"#94a3b8"}}>Instrument {symbol} · simulated demo only</p>
   <div style={{display:"grid",gridTemplateColumns:"repeat(2,minmax(0,1fr))",gap:8}}>
    <button type="button" onClick={()=>{setSide("BUY");setPreview(null);}} style={{padding:11,background:side==="BUY"?"#14532d":"#172334",color:"#dcfce7",border:"1px solid #315b48"}}>BUY</button><button type="button" onClick={()=>{setSide("SELL");setPreview(null);}} style={{padding:11,background:side==="SELL"?"#7f1d1d":"#172334",color:"#fee2e2",border:"1px solid #713b47"}}>SELL</button>
    <label style={{fontSize:11,color:"#94a3b8"}}>VOLUME LOTS<input type="number" min="0" step="any" style={{...field,marginTop:4}} value={volume} onChange={e=>{setVolume(e.target.value);setPreview(null);}} placeholder="Blank = auto size"/></label>
    <label style={{fontSize:11,color:"#94a3b8"}}>STOP LOSS REQUIRED<input type="number" min="0" step="any" style={{...field,marginTop:4}} value={sl} onChange={e=>{setSl(e.target.value);setPreview(null);}} placeholder="Price"/></label>
    <label style={{fontSize:11,color:"#94a3b8"}}>TAKE PROFIT OPTIONAL<input type="number" min="0" step="any" style={{...field,marginTop:4}} value={tp} onChange={e=>{setTp(e.target.value);setPreview(null);}} placeholder="Price"/></label>
    <div style={{fontSize:10,color:"#94a3b8",alignSelf:"end"}}>Automatic volume uses the account equity, risk settings and verified instrument specification. Manual volume remains subject to broker steps and the 5% risk cap.</div>
   </div>
   <button type="button" disabled={busy||isBlocked||!quote} onClick={review} style={{width:"100%",padding:12,marginTop:10,background:"#0ea5e9",border:0,borderRadius:8,fontWeight:900,opacity:(busy||isBlocked||!quote)?0.55:1}}>{busy?"CHECKING…":"REVIEW DEMO ORDER"}</button>
   {isBlocked&&<p style={{fontSize:11,color:"#fca5a5"}}>This instrument is excluded from demo trading.</p>}
   {preview&&<div style={{marginTop:10,padding:12,border:"1px solid #3c647b",borderRadius:8}}>
    <b style={{color:"#7dd3fc"}}>ORDER REVIEW · NOT PLACED</b>
    <p style={{fontSize:11,color:"#cbd5e1"}}>{body?.symbol} {body?.direction} · Entry {preview.execution_price} · {preview.volume} lots · SL {preview.stop_loss} · TP {preview.take_profit||"—"}</p>
    <p style={{fontSize:11,color:"#cbd5e1"}}>Risk $ {fmt(preview.estimated_stop_loss)} / budget $ {fmt(preview.risk_budget)} · Margin $ {fmt(preview.margin_required)}</p>
    <button type="button" disabled={busy} onClick={confirm} style={{padding:12,background:"#166534",color:"#dcfce7",border:0,borderRadius:8,fontWeight:900}}>CONFIRM DEMO TRADE</button>
    <button type="button" disabled={busy} onClick={()=>{setPreview(null);setBody(null);setIdempotency("");}} style={{padding:12,marginLeft:8}}>CANCEL</button>
   </div>}
   <p style={{fontSize:10,color:"#94a3b8"}}>Fresh quote, verified specification, 5% trade risk, 10% daily loss and margin are rechecked by the server. Confirmation is always required. Real broker execution is disabled.</p>
  </section>
  <section style={panel}><b style={{fontSize:11,color:"#d7b86a"}}>OPEN DEMO POSITIONS ({open.length})</b>{open.length?open.map(t=><div key={t.id} style={{padding:10,borderBottom:"1px solid #26384d",display:"flex",justifyContent:"space-between",gap:8,flexWrap:"wrap"}}><div style={{fontSize:11,color:"#cbd5e1"}}>{t.symbol} {t.direction} · {t.volume} lots · Entry {t.execution_entry}<div>SL {t.stop_loss||"—"} · TP {t.take_profit||"—"} · Floating P/L {floatingFor(t)===null?"—":(floatingFor(t)>=0?"+$":"-$")+fmt(Math.abs(floatingFor(t)))} · live</div></div><button type="button" disabled={closing===t.id} onClick={()=>close(t)}>{closing===t.id?"CLOSING":"CLOSE DEMO"}</button></div>):<p style={{fontSize:11,color:"#94a3b8"}}>No open demo positions.</p>}</section>
  <section style={panel}><b style={{fontSize:11,color:"#d7b86a"}}>DEMO TRADE HISTORY</b>{trades.length?trades.map(t=><div key={t.id} style={{padding:8,borderBottom:"1px solid #26384d",fontSize:11,color:"#cbd5e1"}}>{t.symbol} {t.direction} · {t.volume} lots · {t.status} · P/L {t.realized_pnl==null?"—":"$"+fmt(t.realized_pnl)}</div>):<p style={{fontSize:11,color:"#94a3b8"}}>No demo trade history yet.</p>}</section>
 </section>;
}
