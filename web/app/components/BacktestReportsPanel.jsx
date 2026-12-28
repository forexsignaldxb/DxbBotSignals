"use client";

import { useCallback, useEffect, useState } from "react";

const card={background:"#0a1422",border:"1px solid #2b4057",borderRadius:12,padding:13,minWidth:0};
const muted={color:"#94a3b8",fontSize:12};
const button={background:"linear-gradient(135deg,#38bdf8,#0ea5e9)",color:"#04111d",border:0,borderRadius:10,padding:"11px 14px",fontWeight:800,cursor:"pointer"};
const localInput=(date)=>{const pad=n=>String(n).padStart(2,"0");return date.getFullYear()+"-"+pad(date.getMonth()+1)+"-"+pad(date.getDate())+"T"+pad(date.getHours())+":"+pad(date.getMinutes());};
const asDate=(value)=>{const d=new Date(value);return Number.isNaN(d.getTime())?"—":d.toLocaleString();};
const metric=(value)=>value===null||value===undefined?"—":value;

export default function BacktestReportsPanel({api,token}){
  const now=new Date();
  const initialEndDate=new Date(now.getTime()-15*60*1000);
  const initialEnd=localInput(initialEndDate);
  const initialStart=localInput(new Date(initialEndDate.getTime()-24*60*60*1000));
  const [symbol,setSymbol]=useState("EURUSD");
  const [timeframe,setTimeframe]=useState("M15");
  const [testType,setTestType]=useState("BACKTEST");
  const [start,setStart]=useState(initialStart);
  const [end,setEnd]=useState(initialEnd);
  const [spread,setSpread]=useState("0.00010");
  const [reports,setReports]=useState([]);
  const [latest,setLatest]=useState(null);
  const [loading,setLoading]=useState(false);
  const [running,setRunning]=useState(false);
  const [error,setError]=useState("");

  const load=useCallback(async()=>{
    if(!api||!token)return;
    setLoading(true);
    try{
      const response=await fetch(api+"/v1/admin/backtest/reports?limit=30",{headers:{Authorization:"Bearer "+token,Accept:"application/json"},cache:"no-store"});
      const body=await response.json().catch(()=>({detail:"Unreadable reports response"}));
      if(!response.ok)throw new Error(body.detail||"Could not load saved backtest reports.");
      const items=Array.isArray(body.items)?body.items:[];
      setReports(items);
      if(!latest&&items.length)setLatest(items[0].report||null);
      setError("");
    }catch(e){setError(e.message||String(e));}
    finally{setLoading(false);}
  },[api,token]);
  useEffect(()=>{load();},[load]);

  const run=async(event)=>{
    event.preventDefault();
    if(!api||!token)return;
    const startDate=new Date(start),endDate=new Date(end),spreadValue=Number(spread);
    if(!Number.isFinite(startDate.getTime())||!Number.isFinite(endDate.getTime())||endDate<=startDate){setError("Choose a valid start and end time.");return;}
    if(endDate-startDate>3*24*60*60*1000){setError("Each test is limited to three days.");return;}
    if(!Number.isFinite(spreadValue)||spreadValue<0){setError("Enter a non-negative spread in the instrument's price units.");return;}
    setRunning(true);setError("");
    try{
      const response=await fetch(api+"/v1/admin/backtest/exness/run",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({symbol:symbol.trim().toUpperCase(),timeframe,test_type:testType,start:startDate.toISOString(),end:endDate.toISOString(),spread:spreadValue})});
      const body=await response.json().catch(()=>({detail:"Unreadable backtest response"}));
      if(!response.ok)throw new Error(body.detail||"Backtest execution failed.");
      setLatest(body.report||body.item?.report||null);
      await load();
    }catch(e){setError(e.message||String(e));}
    finally{setRunning(false);}
  };

  const tradeRows=latest?.trades||[];
  return <section style={{display:"grid",gap:13}}>
    <div style={{borderTop:"1px solid #26384d",paddingTop:16}}>
      <div style={{color:"#7dd3fc",fontSize:11,fontWeight:900,letterSpacing:2}}>HISTORICAL REPLAY · EXNESS</div>
      <h3 style={{fontSize:18,margin:"6px 0"}}>Run backtest / independent retest</h3>
      <p style={{...muted,lineHeight:1.6}}>Replays the live baseline-v0.2 rules on completed Exness Bid candles: EMA 9 / SMA 9 alignment, ATR 14 Wilder RMA, 1.5× ATR stop and 3× ATR target. Entries are on the next candle open. Maximum three-day window; at least 52 warm-up candles required. Times are entered in your device's local timezone and sent to the API as UTC.</p>
    </div>
    <form onSubmit={run} style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(145px,1fr))",gap:10,alignItems:"end"}}>
      <label style={muted}>Instrument<input value={symbol} onChange={e=>setSymbol(e.target.value)} maxLength={40} required style={{display:"block",width:"100%",boxSizing:"border-box",marginTop:5,padding:10,borderRadius:9,border:"1px solid #34465d",background:"#08111f",color:"#e5e7eb"}}/></label>
      <label style={muted}>Timeframe<select value={timeframe} onChange={e=>setTimeframe(e.target.value)} style={{display:"block",width:"100%",marginTop:5,padding:10,borderRadius:9,border:"1px solid #34465d",background:"#08111f",color:"#e5e7eb"}}>{["M5","M15","H1","H4"].map(x=><option key={x}>{x}</option>)}</select></label>
      <label style={muted}>Test stage<select value={testType} onChange={e=>setTestType(e.target.value)} style={{display:"block",width:"100%",marginTop:5,padding:10,borderRadius:9,border:"1px solid #34465d",background:"#08111f",color:"#e5e7eb"}}><option value="BACKTEST">Initial backtest</option><option value="RETEST">Independent retest</option></select></label>
      <label style={muted}>Spread (price units)<input type="number" min="0" step="any" value={spread} onChange={e=>setSpread(e.target.value)} required style={{display:"block",width:"100%",boxSizing:"border-box",marginTop:5,padding:10,borderRadius:9,border:"1px solid #34465d",background:"#08111f",color:"#e5e7eb"}}/></label>
      <label style={muted}>Start (device local)<input type="datetime-local" value={start} onChange={e=>setStart(e.target.value)} required style={{display:"block",width:"100%",boxSizing:"border-box",marginTop:5,padding:10,borderRadius:9,border:"1px solid #34465d",background:"#08111f",color:"#e5e7eb"}}/></label>
      <label style={muted}>End (device local)<input type="datetime-local" value={end} onChange={e=>setEnd(e.target.value)} required style={{display:"block",width:"100%",boxSizing:"border-box",marginTop:5,padding:10,borderRadius:9,border:"1px solid #34465d",background:"#08111f",color:"#e5e7eb"}}/></label>
      <button disabled={running||loading} style={{...button,gridColumn:"1 / -1",opacity:running?0.65:1}}>{running?"Running historical replay…":testType==="RETEST"?"Run independent retest":"Run historical backtest"}</button>
    </form>
    {error&&<div role="alert" style={{padding:12,border:"1px solid #9f1239",borderRadius:10,color:"#fda4af",background:"#2a101b",fontSize:12}}>{error}</div>}
    {latest&&<>
      <div style={{display:"flex",justifyContent:"space-between",gap:10,flexWrap:"wrap",alignItems:"center"}}>
        <div><b>{latest.symbol} · {latest.timeframe} · {latest.test_type||"SAVED REPORT"}</b><div style={muted}>{latest.period_start} to {latest.period_end_exclusive}</div></div>
        <span style={{border:"1px solid #854d0e",borderRadius:20,padding:"6px 9px",fontSize:11,color:"#fcd34d"}}>PENDING OWNER REVIEW</span>
      </div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(125px,1fr))",gap:9}}>
        {[
          ["Closed trades",metric(latest.closed_trades)],
          ["Win rate",latest.win_rate_percent===null?"—":latest.win_rate_percent+"%"],
          ["Net R",metric(latest.net_r_multiple_including_open_mark_to_market)],
          ["Net closed R",metric(latest.net_closed_r_multiple)],
          ["Profit factor",metric(latest.profit_factor)],
          ["Max drawdown R",metric(latest.max_drawdown_r)],
          ["Wins / losses",metric(latest.wins)+" / "+metric(latest.losses)],
          ["Open at end",metric(latest.open_at_data_end)]
        ].map(([label,value])=><div key={label} style={card}><div style={muted}>{label.toUpperCase()}</div><b style={{display:"block",fontSize:19,marginTop:7,fontVariantNumeric:"tabular-nums"}}>{value}</b></div>)}
      </div>
      <div style={{...card,...muted,lineHeight:1.6}}>Ruleset: {latest.ruleset}. Spread is a constant user-supplied assumption, not historical variable spread. This is a historical simulation, not a guarantee of future results.</div>
      <div style={{overflowX:"auto",...card}}>
        <b style={{fontSize:13}}>Trade ledger ({tradeRows.length})</b>
        {tradeRows.length?<table style={{width:"100%",borderCollapse:"collapse",fontSize:12,minWidth:620,marginTop:9}}>
          <thead><tr style={{textAlign:"left",color:"#94a3b8"}}>{["Direction","Entry","Exit","Outcome","P/L (R)","Bars"].map(x=><th key={x} style={{padding:"8px 6px",borderBottom:"1px solid #334155"}}>{x}</th>)}</tr></thead>
          <tbody>{tradeRows.slice(0,100).map((t,i)=><tr key={i}><td style={{padding:7,borderBottom:"1px solid #223247"}}>{t.direction}</td><td style={{padding:7,borderBottom:"1px solid #223247"}}>{Number(t.entry).toPrecision(7)}</td><td style={{padding:7,borderBottom:"1px solid #223247"}}>{Number(t.exit).toPrecision(7)}</td><td style={{padding:7,borderBottom:"1px solid #223247"}}>{t.outcome}</td><td style={{padding:7,borderBottom:"1px solid #223247"}}>{Number(t.r_multiple).toFixed(2)}</td><td style={{padding:7,borderBottom:"1px solid #223247"}}>{t.bars_held}</td></tr>)}</tbody>
        </table>:<p style={muted}>No qualifying trades were generated in this period. The report is still saved with zero-trade statistics.</p>}
      </div>
      {Array.isArray(latest.warnings)&&<ul style={{...muted,lineHeight:1.6,marginTop:0}}>{latest.warnings.map((warning,i)=><li key={i}>{warning}</li>)}</ul>}
    </>}
    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,flexWrap:"wrap"}}>
      <b style={{fontSize:14}}>Saved backtest reports</b>
      <button type="button" disabled={loading} onClick={load} style={{...button,background:"#263244",color:"#e5e7eb"}}>{loading?"Refreshing…":"Refresh reports"}</button>
    </div>
    {reports.length?reports.map(item=><button type="button" key={item.id} onClick={()=>setLatest(item.report)} style={{...card,textAlign:"left",color:"#e5e7eb",cursor:"pointer",display:"grid",gap:5}}>
      <span><b>{item.test_type}</b> · {item.symbol} · {item.timeframe}</span>
      <span style={muted}>{asDate(item.created_at)} · {item.report?.closed_trades??0} closed trades · Net {item.report?.net_r_multiple_including_open_mark_to_market??"—"} R</span>
    </button>):<p style={muted}>{loading?"Loading saved reports…":"No backtest reports have been saved yet."}</p>}
    <p style={{...muted,lineHeight:1.6}}>Saving a report does not mark the backtest or retest as passed. Acceptance thresholds have not yet been defined, and owner approval remains separate. No scanner, live signal publishing or broker execution is started by this panel.</p>
  </section>;
}
