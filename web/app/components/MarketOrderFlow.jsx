"use client";

import { useCallback, useEffect, useState } from "react";

const box={background:"#111827",border:"1px solid #263244",borderRadius:12,padding:14};
const muted={color:"#94a3b8",fontSize:12};

export default function MarketOrderFlow({api,token,symbol}) {
  const [data,setData]=useState(null),[status,setStatus]=useState("Loading exchange trades…"),[busy,setBusy]=useState(false);
  const load=useCallback(async()=>{
    if(!api||!token){setStatus("Market data API or member session is unavailable.");return;}
    setBusy(true);
    try{
      const response=await fetch(api+"/v1/market/order-flow?symbol="+encodeURIComponent(symbol),{headers:{Authorization:"Bearer "+token},cache:"no-store"});
      const body=await response.json();
      if(!response.ok) throw new Error(body.detail||"Could not load public execution data");
      setData(body);setStatus("Exchange feed connected");
    }catch(error){setData(null);setStatus(error.message);}
    finally{setBusy(false);}
  },[api,token,symbol]);
  useEffect(()=>{load();const timer=setInterval(load,15000);return()=>clearInterval(timer);},[load]);
  const fmt=(n)=>Number(n).toLocaleString(undefined,{maximumFractionDigits:8});
  return <section style={box}>
    <div style={{display:"flex",justifyContent:"space-between",gap:10,alignItems:"center",flexWrap:"wrap"}}>
      <div><b>{symbol} · Public executions</b><div style={muted}>{status}</div></div>
      <button onClick={load} disabled={busy} style={{background:"#263244",color:"#e5e7eb",border:"1px solid #475569",borderRadius:8,padding:"9px 12px"}}>{busy?"Refreshing…":"Refresh"}</button>
    </div>
    {data&&<>
      <div style={{...muted,marginTop:10}}>Source: {data.source} · {data.exchange_symbol} · {data.price_basis}</div>
      {data.is_proxy&&<div style={{...muted,marginTop:5,color:"#fbbf24"}}>Proxy market: Binance {data.exchange_symbol} is shown as a USDT-quoted reference, not the exact USD instrument.</div>}
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(130px,1fr))",gap:10,marginTop:14}}>
        <div style={{background:"#0b241d",padding:12,borderRadius:9}}><div style={{...muted,color:"#86efac"}}>BUY quantity</div><b style={{color:"#34d399",fontSize:21}}>{fmt(data.buy_quantity)}</b><div style={muted}>{fmt(data.buy_percent)}%</div></div>
        <div style={{background:"#2a151b",padding:12,borderRadius:9}}><div style={{...muted,color:"#fda4af"}}>SELL quantity</div><b style={{color:"#fb7185",fontSize:21}}>{fmt(data.sell_quantity)}</b><div style={muted}>{fmt(data.sell_percent)}%</div></div>
      </div>
      <div style={{display:"flex",height:8,borderRadius:20,overflow:"hidden",marginTop:12,background:"#263244"}}><div style={{width:data.buy_percent+"%",background:"#22c55e"}}/><div style={{width:data.sell_percent+"%",background:"#ef4444"}}/></div>
      <h3 style={{fontSize:16,margin:"18px 0 9px"}}>Latest exchange-reported trades</h3>
      <div style={{overflowX:"auto"}}><table style={{width:"100%",borderCollapse:"collapse",fontSize:13,minWidth:560}}><thead><tr style={{color:"#94a3b8",textAlign:"left"}}>{["Time (UTC)","Price","Side","Quantity","Source"].map(x=><th key={x} style={{padding:"9px 7px",borderBottom:"1px solid #334155"}}>{x}</th>)}</tr></thead><tbody>{data.trades.map(t=><tr key={t.trade_id}><td style={{padding:"9px 7px",borderBottom:"1px solid #263244",whiteSpace:"nowrap"}}>{new Date(t.timestamp).toLocaleTimeString("en-GB",{timeZone:"UTC"})}</td><td style={{padding:"9px 7px",borderBottom:"1px solid #263244",fontVariantNumeric:"tabular-nums"}}>{fmt(t.price)}</td><td style={{padding:"9px 7px",borderBottom:"1px solid #263244",fontWeight:700,color:t.side==="BUY"?"#34d399":"#fb7185"}}>{t.side}</td><td style={{padding:"9px 7px",borderBottom:"1px solid #263244"}}>{fmt(t.quantity)}</td><td style={{padding:"9px 7px",borderBottom:"1px solid #263244"}}>{t.source}</td></tr>)}</tbody></table></div>
      <div style={{...muted,marginTop:10}}>BUY means buyer-initiated aggregate trade; SELL means seller-initiated aggregate trade. This is one exchange's public trade feed, not total market-wide volume or an order book. Updates every 15 seconds.</div>
    </>}
    {!data&&<div style={{marginTop:14,color:"#fbbf24",fontSize:13}}>{status}<p style={muted}>No example or fabricated execution records are shown when a real feed is unavailable. Forex, metals and commodities need a suitable licensed provider connection.</p></div>}
  </section>;
}
