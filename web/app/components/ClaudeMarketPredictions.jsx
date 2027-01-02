"use client";
import { useState } from "react";

const assets=[["XAUUSD","Gold"],["BTCUSD","Bitcoin"],["USOIL","Crude Oil"],["EURUSD","EUR/USD"]];
const frames=["M5","M15","M30","H1","H4","D1"];
const scenarios=[
 ["bullish_continuation","Bullish continuation"],["bearish_continuation","Bearish continuation"],
 ["sideways_range","Sideways / range"],["bullish_breakout","Bullish breakout"],
 ["bearish_breakout","Bearish breakout"],["fakeout","Breakout fakeout"],
 ["reversal","Trend reversal"],["no_trade","No-trade / uncertain"]
];
const panel={background:"linear-gradient(145deg,#101b2b,#0a1422)",border:"1px solid #26384d",borderRadius:15,padding:16};
const muted={color:"#94a3b8",fontSize:12,lineHeight:1.65};
export default function ClaudeMarketPredictions({api,token}){
 const [symbol,setSymbol]=useState("XAUUSD"),[timeframe,setTimeframe]=useState("M15");
 const [result,setResult]=useState(null),[loading,setLoading]=useState(false),[error,setError]=useState("");
 async function generate(){
  if(!api||!token){setError("Owner sign-in or API connection is missing.");return;}
  setLoading(true);setError("");
  try{
   const response=await fetch(api+"/v1/ai/claude/market-predictions",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({symbol,timeframe}),cache:"no-store"});
   const data=await response.json().catch(()=>({}));
   if(!response.ok)throw new Error(data.detail||data.message||("Prediction request failed (HTTP "+response.status+")."));
   setResult(data);
  }catch(e){setError(e?.message||String(e));}finally{setLoading(false);}
 }
 const odds=result?.scenario_likelihoods||{},details=result?.scenario_details||[],ev=result?.market_evidence||{};
 const biasColor=result?.market_bias==="BULLISH"?"#34d399":result?.market_bias==="BEARISH"?"#fb7185":"#fbbf24";
 return <section style={{display:"grid",gap:14,minWidth:0}}>
  <section style={{...panel,display:"grid",gap:13}}>
   <div><div style={{color:"#c4a65a",fontSize:10,fontWeight:900,letterSpacing:2}}>CLAUDE · MARKET SCENARIO ENGINE</div><h2 style={{color:"#f8fafc",fontSize:22,margin:"7px 0"}}>AI Market Predictions</h2><p style={muted}>Compare plausible market paths using closed Exness candles. This module is separate from DXB signals and does not execute trades.</p></div>
   <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(145px,1fr))",gap:10}}>
    <label style={muted}>Instrument<select value={symbol} onChange={e=>{setSymbol(e.target.value);setResult(null);}} style={{display:"block",width:"100%",marginTop:6,padding:12,borderRadius:10,border:"1px solid #3b4d63",background:"#08111f",color:"#e5edf7"}}>{assets.map(([v,n])=><option key={v} value={v}>{n} · {v}</option>)}</select></label>
    <label style={muted}>Timeframe<select value={timeframe} onChange={e=>{setTimeframe(e.target.value);setResult(null);}} style={{display:"block",width:"100%",marginTop:6,padding:12,borderRadius:10,border:"1px solid #3b4d63",background:"#08111f",color:"#e5edf7"}}>{frames.map(v=><option key={v}>{v}</option>)}</select></label>
    <div style={{display:"flex",alignItems:"end"}}><button disabled={loading} onClick={generate} style={{width:"100%",border:0,borderRadius:10,padding:13,background:loading?"#334155":"linear-gradient(135deg,#e6c46a,#b58a36)",color:"#171006",fontWeight:900,cursor:loading?"wait":"pointer"}}>{loading?"Analysing Exness data…":result?"↻ Refresh analysis":"Generate scenarios"}</button></div>
   </div><div style={{...muted,fontSize:11}}>Configured instruments only · M5 to D1 · read-only Exness data</div>
  </section>
  {error&&<div role="alert" style={{...panel,borderColor:"#9f1239",color:"#fda4af"}}>{error}</div>}
  {loading&&<section style={panel}><b style={{color:"#e2e8f0"}}>Reviewing market structure and scenarios…</b><p style={muted}>Claude is analysing the latest fully closed candles. This may take several seconds.</p></section>}
  {!result&&!loading&&!error&&<section style={{...panel,textAlign:"center",padding:28}}><div style={{fontSize:30}}>◈</div><b style={{color:"#e2e8f0"}}>No analysis generated yet</b><p style={muted}>Choose an instrument and timeframe, then generate a fresh scenario analysis.</p></section>}
  {result&&<>
   <section style={{...panel,display:"grid",gap:10}}>
    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,flexWrap:"wrap"}}><div><div style={muted}>{result.symbol} · {result.timeframe} · {result.time_horizon}</div><div style={{fontSize:18,fontWeight:900,color:"#f8fafc",marginTop:4}}>Market bias: <span style={{color:biasColor}}>{result.market_bias}</span></div></div><div style={{border:"1px solid #3b4d63",borderRadius:10,padding:"8px 12px"}}><div style={muted}>MODEL CONFIDENCE</div><b style={{color:"#e2e8f0"}}>{result.confidence}</b></div></div>
    <p style={{color:"#dbe5f1",fontSize:13,lineHeight:1.75,margin:0}}>{result.summary}</p><div style={muted}>Model: {result.model} · Generated: {new Date(result.generated_at).toLocaleString()}</div>
   </section>
   <section style={{...panel,display:"grid",gap:12}}><div><h3 style={{color:"#f8fafc",fontSize:16,margin:0}}>Scenario likelihood map</h3><p style={muted}>Eight competing paths. Percentages are subjective AI estimates, not calibrated probabilities.</p></div>
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(215px,1fr))",gap:10}}>
     {scenarios.map(([key,label])=>{const value=Number(odds[key]||0);return <div key={key} style={{border:"1px solid #2d4056",borderRadius:11,padding:11,background:"#0a1524"}}><div style={{display:"flex",justifyContent:"space-between",gap:8}}><span style={{color:"#dce7f4",fontSize:12,fontWeight:750}}>{label}</span><b style={{color:value>=25?"#e7c76f":"#cbd5e1",fontVariantNumeric:"tabular-nums"}}>{value.toFixed(1)}%</b></div><div style={{height:6,borderRadius:9,background:"#1e293b",overflow:"hidden",marginTop:9}}><div style={{height:"100%",width:Math.max(0,Math.min(100,value))+"%",background:value>=25?"#d7b45d":"#64748b"}}/></div></div>;})}
    </div><div style={muted}>Weights total {Object.values(odds).reduce((a,b)=>a+Number(b||0),0).toFixed(1)}%.</div>
   </section>
   <section style={{...panel,display:"grid",gap:12}}><h3 style={{color:"#f8fafc",fontSize:16,margin:0}}>Scenario triggers and invalidation</h3><div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(230px,1fr))",gap:10}}>
    {scenarios.map(([key,label])=>{const item=details.find(x=>x.scenario===key);return <article key={key} style={{border:"1px solid #2d4056",borderRadius:11,padding:12,background:"#0a1524"}}><b style={{color:"#e2e8f0",fontSize:13}}>{label} · {Number(odds[key]||0).toFixed(1)}%</b>{item?<><div style={{...muted,marginTop:8}}><b style={{color:"#7dd3fc"}}>Trigger:</b> {item.trigger}</div><div style={{...muted,marginTop:7}}><b style={{color:"#fda4af"}}>Invalidation:</b> {item.invalidation}</div><div style={{...muted,marginTop:7}}>{item.reasoning}</div></>:<p style={muted}>No distinct trigger supplied for this scenario.</p>}</article>;})}
   </div></section>
   <section style={{...panel,display:"grid",gap:10}}><h3 style={{color:"#f8fafc",fontSize:16,margin:0}}>Market evidence · Exness</h3><div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(125px,1fr))",gap:9}}>
    {[["Last close",ev.last_close],["EMA 9",ev.ema_9],["EMA 21",ev.ema_21],["EMA 50",ev.ema_50],["RSI 14",ev.rsi_14],["ATR 14",ev.atr_14],["20-bar high",ev.recent_20_candle_high],["20-bar low",ev.recent_20_candle_low]].map(([label,value])=><div key={label} style={{background:"#0a1524",border:"1px solid #24364b",borderRadius:10,padding:10}}><div style={muted}>{label}</div><b style={{color:"#e2e8f0",fontSize:13,fontVariantNumeric:"tabular-nums"}}>{value==null?"—":Number(value).toLocaleString(undefined,{maximumFractionDigits:6})}</b></div>)}
   </div><div style={muted}>Trend: {ev.trend_alignment} · Fully closed candles: {ev.closed_candles} · Latest: {ev.latest_closed_candle_utc}</div></section>
   <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(230px,1fr))",gap:12}}>
    <section style={panel}><h3 style={{color:"#f8fafc",fontSize:14,margin:"0 0 8px"}}>Key risks</h3>{result.key_risks?.length?<ul style={{...muted,paddingLeft:18,margin:0}}>{result.key_risks.map((x,i)=><li key={i}>{x}</li>)}</ul>:<p style={muted}>No additional risk notes.</p>}</section>
    <section style={panel}><h3 style={{color:"#f8fafc",fontSize:14,margin:"0 0 8px"}}>When to stay out</h3>{result.no_trade_conditions?.length?<ul style={{...muted,paddingLeft:18,margin:0}}>{result.no_trade_conditions.map((x,i)=><li key={i}>{x}</li>)}</ul>:<p style={muted}>Avoid acting when evidence is mixed or insufficient.</p>}</section>
   </div>
   <section style={{...panel,borderColor:"#66542b"}}><b style={{color:"#e7c76f",fontSize:12}}>IMPORTANT · ANALYSIS ONLY</b><p style={{...muted,marginBottom:0}}>{result.probability_note} {result.safety_note} AI analysis can be wrong and market conditions can change quickly. No DXB signal is published and no broker order is placed.</p></section>
  </>}
 </section>;
}
