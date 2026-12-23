"use client";

import { useEffect, useRef, useState } from "react";
import { init, dispose } from "klinecharts";

const PERIODS = {
  M1:{span:1,type:"minute"}, M5:{span:5,type:"minute"}, M15:{span:15,type:"minute"},
  M30:{span:30,type:"minute"}, H1:{span:1,type:"hour"}, H4:{span:4,type:"hour"},
  D1:{span:1,type:"day"}, W1:{span:1,type:"week"}, MN1:{span:1,type:"month"}
};

function analyseLevels(bars) {
  if (!bars || bars.length < 30) return null;
  const recent=bars.slice(-80), last=recent[recent.length-1];
  const high=Math.max(...recent.map(x=>x.high)), low=Math.min(...recent.map(x=>x.low));
  const bullish=last.close >= recent[0].close;
  const range=high-low;
  const fib=bullish
    ? [0.236,0.382,0.5,0.618,0.786].map(r=>({ratio:r,price:high-range*r}))
    : [0.236,0.382,0.5,0.618,0.786].map(r=>({ratio:r,price:low+range*r}));
  const atr=recent.slice(-14).reduce((sum,x)=>sum+(x.high-x.low),0)/14;
  const entry=last.close, stop=bullish?entry-atr*1.5:entry+atr*1.5, target=bullish?entry+atr*3:entry-atr*3;
  const risk=Math.abs(entry-stop), reward=Math.abs(target-entry);
  const prev=recent.slice(-2)[0], tr=Math.max(last.high-last.low,Math.abs(last.high-prev.close),Math.abs(last.low-prev.close));
  return {direction:bullish?"LONG BIAS":"SHORT BIAS",entry,stop,target,rr:risk?reward/risk:0,fib,high,low,atr,tr};
}

export default function MarketChart({api,token,symbol,timeframe}) {
  const host=useRef(null), chart=useRef(null), [bars,setBars]=useState([]), [status,setStatus]=useState("Connecting to independent market feed…");
  const levels=analyseLevels(bars);
  useEffect(()=>{
    let alive=true, timer=null, current=[];
    async function load(){
      try {
        const response=await fetch(api+"/v1/market/external-candles?symbol="+encodeURIComponent(symbol)+"&timeframe="+encodeURIComponent(timeframe),{headers:{Authorization:"Bearer "+token},cache:"no-store"});
        const body=await response.json();
        if(!response.ok) throw new Error(body.detail||body.message||"Market data is not configured");
        current=(body.candles||[]).map(x=>({timestamp:Number(x.timestamp),open:Number(x.open),high:Number(x.high),low:Number(x.low),close:Number(x.close),volume:Number(x.volume||0)}));
        if(alive){setBars(current);setStatus(current.length?"External market feed connected":"No market candles returned yet");}
      } catch(e) { if(alive) setStatus(e.message); }
    }
    load(); timer=setInterval(load,15000);
    return ()=>{alive=false;if(timer)clearInterval(timer);};
  },[api,token,symbol,timeframe]);
  useEffect(()=>{
    if(!host.current) return;
    const c=init(host.current,{styles:"dark",timezone:"Etc/UTC"});
    chart.current=c;
    c.setSymbol({ticker:symbol,pricePrecision:symbol.includes("JPY")?3:5,volumePrecision:0});
    c.setPeriod(PERIODS[timeframe]||PERIODS.M15);
    c.createIndicator({name:"EMA",calcParams:[9,20,50,200],paneId:"candle_pane"},true);
    c.createIndicator({name:"MA",calcParams:[20,50,100,200],paneId:"candle_pane"},true);
    c.createIndicator("VOL");
    c.setDataLoader({getBars:({callback})=>callback(bars)});
    const ro=new ResizeObserver(()=>c.resize()); ro.observe(host.current);
    return ()=>{ro.disconnect();dispose(host.current);chart.current=null;};
  },[symbol,timeframe]);
  useEffect(()=>{if(chart.current) chart.current.setDataLoader({getBars:({callback})=>callback(bars)});},[bars]);
  return <div style={{display:"grid",gap:12}}>
    <div style={{height:440,minHeight:360,width:"100%",background:"#0b1220",border:"1px solid #263244",borderRadius:12,overflow:"hidden"}} ref={host}/>
    <div style={{fontSize:12,color:"#94a3b8"}}>{status} · Independent feed, not MT5. Prices may differ from your broker.</div>
    {levels&&<div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(145px,1fr))",gap:8}}>
      <div style={{background:"#111827",padding:12,borderRadius:10}}><small style={{color:"#94a3b8"}}>AUTO DIRECTION</small><b style={{display:"block",color:levels.direction.startsWith("LONG")?"#34d399":"#fb7185"}}>{levels.direction}</b></div>
      <div style={{background:"#111827",padding:12,borderRadius:10}}><small style={{color:"#94a3b8"}}>SUGGESTED ENTRY</small><b style={{display:"block"}}>{levels.entry.toFixed(5)}</b></div>
      <div style={{background:"#111827",padding:12,borderRadius:10}}><small style={{color:"#94a3b8"}}>STOP LOSS</small><b style={{display:"block"}}>{levels.stop.toFixed(5)}</b></div>
      <div style={{background:"#111827",padding:12,borderRadius:10}}><small style={{color:"#94a3b8"}}>TAKE PROFIT</small><b style={{display:"block"}}>{levels.target.toFixed(5)}</b></div>
      <div style={{background:"#111827",padding:12,borderRadius:10}}><small style={{color:"#94a3b8"}}>RISK / REWARD</small><b style={{display:"block"}}>1 : {levels.rr.toFixed(2)}</b></div>
    </div>}
    {levels&&<div style={{background:"#111827",padding:12,borderRadius:10}}><b>Automatic Fibonacci retracement</b><div style={{display:"flex",gap:12,flexWrap:"wrap",marginTop:8}}>{levels.fib.map(x=><span key={x.ratio} style={{fontSize:12,color:"#cbd5e1"}}>{(x.ratio*100).toFixed(1)}%: {x.price.toFixed(5)}</span>)}</div><small style={{display:"block",color:"#94a3b8",marginTop:8}}>Swing range: {levels.low.toFixed(5)} – {levels.high.toFixed(5)}</small></div>}
    <div style={{fontSize:12,color:"#94a3b8"}}>Automatic levels are analytical estimates, not guaranteed entries or safe trades. Confirm spread, volatility and broker pricing before acting.</div>
  </div>;
}
