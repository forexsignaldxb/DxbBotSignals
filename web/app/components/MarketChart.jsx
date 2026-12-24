"use client";

import { useEffect, useRef, useState } from "react";


let customIndicatorsReady = false;
function registerCustomIndicators(registerIndicator) {
  if (customIndicatorsReady) return;
  registerIndicator({
    name: "DXB_SUPERTREND", shortName: "Supertrend", series: "price", calcParams: [10, 3],
    figures: [{ key: "up", title: "ST Up: ", type: "line" }, { key: "down", title: "ST Down: ", type: "line" }],
    calc: (list, indicator) => {
      const period=Number(indicator.calcParams?.[0]||10), mult=Number(indicator.calcParams?.[1]||3), out={};
      let atr=0, upper=0, lower=0, trend=1;
      list.forEach((k,i)=>{
        const prev=list[i-1], tr=prev?Math.max(k.high-k.low,Math.abs(k.high-prev.close),Math.abs(k.low-prev.close)):k.high-k.low;
        atr=i<period?((atr*i+tr)/(i+1)):((atr*(period-1)+tr)/period);
        const mid=(k.high+k.low)/2, basicUpper=mid+mult*atr, basicLower=mid-mult*atr;
        upper=i===0?basicUpper:(basicUpper<upper||prev.close>upper?basicUpper:upper);
        lower=i===0?basicLower:(basicLower>lower||prev.close<lower?basicLower:lower);
        if(k.close>upper) trend=1; else if(k.close<lower) trend=-1;
        out[k.timestamp]={up:trend===1?lower:null,down:trend===-1?upper:null};
      });
      return out;
    }
  });
  registerIndicator({
    name: "DXB_AUTO_FIB", shortName: "Auto Fib", series: "price", calcParams: [100],
    figures: [0.236,0.382,0.5,0.618,0.786].map((v,i)=>({key:"f"+i,title:(v*100).toFixed(1)+"%: ",type:"line"})),
    calc: (list, indicator) => {
      const n=Math.min(list.length,Number(indicator.calcParams?.[0]||100));
      const slice=list.slice(-n); if(!slice.length) return {};
      const high=Math.max(...slice.map(x=>x.high)), low=Math.min(...slice.map(x=>x.low));
      const bullish=slice[slice.length-1].close>=slice[0].close, range=high-low;
      const ratios=[0.236,0.382,0.5,0.618,0.786];
      const vals=ratios.map(r=>bullish?high-range*r:low+range*r);
      const out={}; list.forEach(k=>{out[k.timestamp]={f0:vals[0],f1:vals[1],f2:vals[2],f3:vals[3],f4:vals[4]};});
      return out;
    }
  });
  customIndicatorsReady=true;
}

let fvgOverlayReady = false;
function registerFvgOverlay(registerOverlay) {
  if (fvgOverlayReady) return;
  registerOverlay({
    name: "DXB_FVG_ZONE",
    totalStep: 3,
    createPointFigures: ({ coordinates, overlay }) => {
      if (!coordinates || coordinates.length < 2) return [];
      const a=coordinates[0], b=coordinates[1];
      const left=Math.min(a.x,b.x), right=Math.max(a.x,b.x);
      const top=Math.min(a.y,b.y), bottom=Math.max(a.y,b.y);
      const color=overlay.extendData?.direction==="BULLISH"
        ? "rgba(34,197,94,0.16)" : "rgba(248,113,113,0.16)";
      const border=overlay.extendData?.direction==="BULLISH" ? "#22c55e" : "#f87171";
      return [{
        type:"polygon",
        attrs:{coordinates:[{x:left,y:top},{x:right,y:top},{x:right,y:bottom},{x:left,y:bottom}]},
        styles:{style:"fill",fill:{color},border:{color,size:1,style:"dashed"}}
      }];
    }
  });
  fvgOverlayReady=true;
}

function findFairValueGaps(data, timeframe) {
  if (!Array.isArray(data) || data.length < 3) return [];
  const duration=({M1:60000,M5:300000,M15:900000,M30:1800000,H1:3600000,H4:14400000,D1:86400000,W1:604800000,MN1:2592000000})[timeframe] || 900000;
  const zones=[];
  const start=Math.max(2,data.length-80);
  for(let i=start;i<data.length;i++){
    const older=data[i-2], current=data[i];
    if(current.low>older.high){
      zones.push({direction:"BULLISH",from:older.timestamp,to:data[data.length-1].timestamp+duration*8,low:older.high,high:current.low});
    } else if(current.high<older.low){
      zones.push({direction:"BEARISH",from:older.timestamp,to:data[data.length-1].timestamp+duration*8,low:current.high,high:older.low});
    }
  }
  return zones.slice(-18);
}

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


function detectLiquidityZones(bars) {
  if (!Array.isArray(bars) || bars.length < 20) return [];
  const current=bars[bars.length-1].close;
  const recent=bars.slice(-100);
  const zones=[];
  const tolerance=Math.max((Math.max(...recent.map(x=>x.high))-Math.min(...recent.map(x=>x.low)))*0.0008, current*0.00003);
  const add=(name,price,type,detail)=>{
    if(!Number.isFinite(price)||price<=0)return;
    const swept=type==="BSL" ? recent.slice(0,-1).some(x=>x.high>=price) && current<price
      : recent.slice(0,-1).some(x=>x.low<=price) && current>price;
    zones.push({name,price,type,detail,swept,distance:price-current});
  };
  const prior=bars.slice(0,-1);
  const daily=prior.slice(-24), weekly=prior.slice(-120);
  if(daily.length) {
    add("Previous day high",Math.max(...daily.map(x=>x.high)),"BSL","Prior 24 bars");
    add("Previous day low",Math.min(...daily.map(x=>x.low)),"SSL","Prior 24 bars");
  }
  if(weekly.length) {
    add("Previous week high",Math.max(...weekly.map(x=>x.high)),"BSL","Prior 120 bars");
    add("Previous week low",Math.min(...weekly.map(x=>x.low)),"SSL","Prior 120 bars");
  }
  const highs=[],lows=[];
  for(let i=Math.max(2,recent.length-80);i<recent.length-2;i++){
    const k=recent[i];
    if(k.high>recent[i-1].high&&k.high>recent[i-2].high&&k.high>=recent[i+1].high&&k.high>=recent[i+2].high)highs.push(k.high);
    if(k.low<recent[i-1].low&&k.low<recent[i-2].low&&k.low<=recent[i+1].low&&k.low<=recent[i+2].low)lows.push(k.low);
  }
  const clusters=(values)=>{
    const sorted=[...values].sort((a,b)=>a-b),groups=[];
    sorted.forEach(v=>{let g=groups.find(x=>Math.abs(x.mean-v)<=tolerance);if(!g)groups.push(g={values:[],mean:v});g.values.push(v);g.mean=g.values.reduce((a,b)=>a+b,0)/g.values.length;});
    return groups.filter(g=>g.values.length>=2).sort((a,b)=>Math.abs(a.mean-current)-Math.abs(b.mean-current)).slice(0,3);
  };
  clusters(highs).forEach(g=>add("Equal highs",g.mean,"BSL",g.values.length+" swing highs clustered"));
  clusters(lows).forEach(g=>add("Equal lows",g.mean,"SSL",g.values.length+" swing lows clustered"));
  return zones.sort((a,b)=>Math.abs(a.distance)-Math.abs(b.distance)).slice(0,10);
}

function LiquidityZones({bars,symbol}) {
  const [view,setView]=useState("active");
  const zones=detectLiquidityZones(bars);
  const last=bars[bars.length-1];
  const claimed=zones.filter(z=>z.swept);
  const active=zones.filter(z=>!z.swept);
  const visible=view==="claimed"?claimed:active;
  const precision=symbol.includes("JPY")?3:(symbol.includes("BTC")||symbol.includes("ETH")?2:5);
  const fmt=n=>Number(n).toLocaleString(undefined,{minimumFractionDigits:precision,maximumFractionDigits:precision});
  return <div style={{background:"#111827",padding:14,borderRadius:10,border:"1px solid #263244"}}>
    <div style={{display:"flex",justifyContent:"space-between",gap:8,alignItems:"center",flexWrap:"wrap"}}>
      <b style={{fontSize:16}}>Liquidity zones · {symbol}</b>
      <span style={{fontSize:11,color:"#94a3b8"}}>{last?"Current price "+fmt(last.close):"Waiting for candles"}</span>
    </div>
    {!zones.length?<p style={{fontSize:12,color:"#94a3b8"}}>Not enough candle history to detect liquidity zones.</p>:<>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(130px,1fr))",gap:8,marginTop:12}}>
        {["BSL","SSL"].map(type=>{const count=active.filter(z=>z.type===type).length;return <div key={type} style={{background:type==="BSL"?"#0b241d":"#2a151b",padding:10,borderRadius:8}}><small style={{color:type==="BSL"?"#86efac":"#fda4af"}}>{type==="BSL"?"BUY-SIDE LIQUIDITY":"SELL-SIDE LIQUIDITY"}</small><b style={{display:"block",fontSize:20,color:type==="BSL"?"#34d399":"#fb7185"}}>{count} levels</b></div>;})}
      </div>
      <div style={{display:"flex",gap:8,marginTop:12,flexWrap:"wrap"}}>
        <button type="button" onClick={()=>setView("active")} style={{background:view==="active"?"#1d4ed8":"#1e293b",color:"#f8fafc",border:"1px solid #475569",borderRadius:8,padding:"8px 12px",fontSize:12,fontWeight:600,cursor:"pointer"}}>Active levels ({active.length})</button>
        <button type="button" onClick={()=>setView("claimed")} style={{background:view==="claimed"?"#92400e":"#1e293b",color:"#f8fafc",border:"1px solid #475569",borderRadius:8,padding:"8px 12px",fontSize:12,fontWeight:600,cursor:"pointer"}}>Level claimed ({claimed.length})</button>
      </div>
      <div style={{overflowX:"auto",marginTop:8}}>
        <table style={{width:"100%",minWidth:540,borderCollapse:"collapse",fontSize:12}}>
          <thead><tr style={{textAlign:"left",color:"#94a3b8"}}>{["Liquidity zone","Side","Price level","Distance","Status"].map(x=><th key={x} style={{padding:"9px 7px",borderBottom:"1px solid #334155"}}>{x}</th>)}</tr></thead>
          <tbody>{visible.map((z,i)=><tr key={z.name+i}>
            <td style={{padding:"10px 7px",borderBottom:"1px solid #263244"}}>{z.name}<div style={{color:"#64748b",fontSize:10}}>{z.detail}</div></td>
            <td style={{padding:"10px 7px",color:z.type==="BSL"?"#34d399":"#fb7185",fontWeight:700,borderBottom:"1px solid #263244"}}>{z.type}</td>
            <td style={{padding:"10px 7px",fontVariantNumeric:"tabular-nums",borderBottom:"1px solid #263244"}}>{fmt(z.price)}</td>
            <td style={{padding:"10px 7px",fontVariantNumeric:"tabular-nums",borderBottom:"1px solid #263244"}}>{z.distance>=0?"+":""}{fmt(z.distance)}</td>
            <td style={{padding:"10px 7px",borderBottom:"1px solid #263244",color:z.swept?"#fbbf24":"#94a3b8"}}>{z.swept?"Level claimed":Math.abs(z.distance)<Math.abs(last.close)*0.0005?"Nearby":"Untouched"}</td>
          </tr>)}</tbody>
        </table>
        {!visible.length&&<p style={{fontSize:12,color:"#94a3b8",padding:8}}>{view==="claimed"?"No claimed levels detected.":"No active liquidity levels detected."}</p>}
      </div>
      <p style={{fontSize:11,color:"#94a3b8",marginBottom:0}}>Active totals exclude claimed levels. Claimed levels are shown separately. Liquidity areas are estimated from candle data, not actual broker stop orders or consolidated order-book data.</p>
    </>}
  </div>;
}

export default function MarketChart({api,token,symbol,timeframe,previewOnly=false}) {
  const host=useRef(null), chart=useRef(null), pivotOverlayIds=useRef([]), fvgOverlayIds=useRef([]), positionOverlayIds=useRef([]), [bars,setBars]=useState([]), [marketAnalysis,setMarketAnalysis]=useState(null), [livePrice,setLivePrice]=useState(null), [priceUpdatedAt,setPriceUpdatedAt]=useState(null), [priceStatus,setPriceStatus]=useState("Waiting for live quote…"), [pivot,setPivot]=useState(null), [status,setStatus]=useState("Connecting to live market data…"), [expanded,setExpanded]=useState(false), [manualPositions,setManualPositions]=useState([]), [manualPositionsReady,setManualPositionsReady]=useState(false), [positionSide,setPositionSide]=useState("LONG"), [positionEntry,setPositionEntry]=useState(""), [positionLots,setPositionLots]=useState("0.10"), [accountType,setAccountType]=useState("Standard"), [brokerQuote,setBrokerQuote]=useState(null), [chartReady,setChartReady]=useState(false);
  const levels=analyseLevels(bars);
  const currentPrice=Number.isFinite(livePrice)?livePrice:(bars.length?bars[bars.length-1].close:null);
  const pricePrecision=symbol.includes("JPY")?3:(symbol.includes("BTC")||symbol.includes("ETH")?2:5);
  useEffect(()=>{
    try {
      const saved=window.localStorage.getItem("dxb-manual-positions-v1");
      if(saved){const parsed=JSON.parse(saved);if(Array.isArray(parsed))setManualPositions(parsed);}
    } catch(e) { console.warn("Could not restore virtual positions",e); }
    setManualPositionsReady(true);
  },[]);
  useEffect(()=>{
    if(!manualPositionsReady)return;
    try { window.localStorage.setItem("dxb-manual-positions-v1",JSON.stringify(manualPositions)); }
    catch(e) { console.warn("Could not save virtual positions",e); }
  },[manualPositions,manualPositionsReady]);
  const addManualPosition=()=>{
    const entry=Number(positionEntry),lots=Number(positionLots);
    if(!Number.isFinite(entry)||entry<=0||!Number.isFinite(lots)||lots<=0)return;
    setManualPositions(items=>[...items,{id:Date.now()+"-"+Math.random(),symbol,accountType,side:positionSide,entry,lots}]);
    setPositionEntry("");
  };
  useEffect(()=>{
    if(previewOnly)return;
    let alive=true, timer=null;
    async function loadQuote(){
      try {
        const response=await fetch(api+"/v1/market/external-price?symbol="+encodeURIComponent(symbol),{headers:{Authorization:"Bearer "+token},cache:"no-store"});
        const body=await response.json();
        if(!response.ok) throw new Error(body.detail||"Live quote unavailable");
        const price=Number(body.price);
        if(!Number.isFinite(price)||price<=0) throw new Error("Invalid live quote");
        if(alive){setLivePrice(price);setPriceUpdatedAt(body.updated_at||new Date().toISOString());setPriceStatus("Live quote · "+(body.provider||"market feed"));}
      } catch(e) { if(alive) setPriceStatus("Live quote unavailable · showing latest candle close"); }
    }
    loadQuote(); timer=setInterval(loadQuote,5000);
    return ()=>{alive=false;if(timer)clearInterval(timer);};
  },[api,token,symbol,previewOnly]);
  useEffect(()=>{
    if(previewOnly)return;
    let alive=true,timer=null;
    async function loadXmQuote(){
      try {
        const response=await fetch(api+"/v1/market/specs?symbol="+encodeURIComponent(symbol)+"&broker=xm",{headers:{Authorization:"Bearer "+token},cache:"no-store"});
        const body=await response.json();
        if(!response.ok) throw new Error(body.detail||"XM MT5 quote unavailable");
        const bid=Number(body.bid),ask=Number(body.ask),contractSize=Number(body.contract_size);
        if(!(bid>0&&ask>0&&ask>=bid)) throw new Error("XM Bid/Ask quote is not valid");
        if(alive)setBrokerQuote({...body,bid,ask,contract_size:contractSize,received_at:Date.now()});
      } catch(e) { if(alive)setBrokerQuote(null); }
    }
    loadXmQuote();timer=setInterval(loadXmQuote,3000);
    return()=>{alive=false;if(timer)clearInterval(timer);};
  },[api,token,symbol]);
  useEffect(()=>{
    let alive=true, timer=null;
    async function load(){
      const headers=token?{Authorization:"Bearer "+token}:{};
      const query="?symbol="+encodeURIComponent(symbol)+"&timeframe="+encodeURIComponent(timeframe);
      try {
        let response=await fetch(api+(previewOnly?"/v1/public/market/candles":"/v1/market/candles")+query,{headers,cache:"no-store"});
        let body=await response.json();
        if(!response.ok) throw new Error(body.detail||body.message||"Primary market feed unavailable");
        let source=body.source||"central feed";
        if(!(body.candles||[]).length && !previewOnly){
          const fallback=await fetch(api+"/v1/market/external-candles"+query,{headers,cache:"no-store"});
          const fallbackBody=await fallback.json();
          if(!fallback.ok) throw new Error(fallbackBody.detail||fallbackBody.message||"Independent market data is not available");
          body=fallbackBody; source=body.provider||"independent feed";
        }
        const current=(body.candles||[]).map(x=>({timestamp:Number(x.timestamp??x.time),open:Number(x.open),high:Number(x.high),low:Number(x.low),close:Number(x.close),volume:Number(x.volume??x.tick_volume??0)})).filter(x=>[x.timestamp,x.open,x.high,x.low,x.close].every(Number.isFinite));
        if(alive){
          setPivot(previewOnly?null:(body.pivot_points||null));
          setMarketAnalysis(previewOnly?null:(body.analysis||null));
          setBars(current);
          setStatus(current.length?(previewOnly?"Basic market chart · "+source:"Live chart data · "+source):"No market candles returned yet");
        }
      } catch(e) { if(alive) setStatus("Market data unavailable · "+e.message); }
    }
    load(); timer=setInterval(load,30000);
    return ()=>{alive=false;if(timer)clearInterval(timer);};
  },[api,token,symbol,timeframe,previewOnly]);
  useEffect(()=>{
    let alive=true, ro=null, library=null, instance=null;
    async function startChart(){
      try {
        library=await import("lightweight-charts");
        
        if(!alive || !host.current) return;
        instance=library.createChart(host.current,{
          width:host.current.clientWidth,
          height:host.current.clientHeight,
          layout:{background:{type:"solid",color:"#0b1220"},textColor:"#cbd5e1",fontFamily:"Inter, system-ui, sans-serif"},
          grid:{vertLines:{color:"#172235"},horzLines:{color:"#172235"}},
          crosshair:{mode:library.CrosshairMode?.Normal ?? 0},
          rightPriceScale:{borderColor:"#334155",scaleMargins:{top:0.08,bottom:0.22}},
          timeScale:{borderColor:"#334155",timeVisible:true,secondsVisible:false},
          localization:{locale:"en-US"}
        });
        const candles=instance.addSeries(library.CandlestickSeries,{
          upColor:"#22c55e",downColor:"#ef4444",borderUpColor:"#22c55e",borderDownColor:"#ef4444",
          wickUpColor:"#22c55e",wickDownColor:"#ef4444",priceLineVisible:true
        });
        const volume=instance.addSeries(library.HistogramSeries,{
          priceFormat:{type:"volume"},priceScaleId:"volume",lastValueVisible:false,priceLineVisible:false
        });
        volume.priceScale().applyOptions({scaleMargins:{top:0.82,bottom:0},visible:false});
        chart.current={instance,candles,volume,LineSeries:library.LineSeries,lines:[],priceLines:[]};
        setChartReady(true);
        ro=new ResizeObserver(()=>{if(host.current)instance.applyOptions({width:host.current.clientWidth,height:host.current.clientHeight});});
        ro.observe(host.current);
        if(bars.length) instance.timeScale().fitContent();
      } catch(error) {
        if(alive) setStatus("Chart initialization failed: "+error.message);
      }
    }
    startChart();
    return ()=>{
      alive=false;
      if(ro)ro.disconnect();
      if(instance)instance.remove();
      chart.current=null;
      setChartReady(false);
    };
  },[symbol,timeframe,previewOnly]);
  useEffect(()=>{
    const state=chart.current;
    if(!state)return;
    const {instance,candles,volume,LineSeries}=state;
    const toTime=value=>Math.floor(Number(value)>1e12?Number(value)/1000:Number(value));
    const data=bars.map(k=>({time:toTime(k.timestamp),open:k.open,high:k.high,low:k.low,close:k.close}))
      .filter(k=>[k.time,k.open,k.high,k.low,k.close].every(Number.isFinite))
      .sort((a,b)=>a.time-b.time);
    candles.setData(data);
    volume.setData(bars.map(k=>({time:toTime(k.timestamp),value:Math.max(0,Number(k.volume)||0),color:k.close>=k.open?"rgba(34,197,94,0.42)":"rgba(239,68,68,0.42)"})).filter(k=>Number.isFinite(k.time)).sort((a,b)=>a.time-b.time));
    state.lines.forEach(line=>{try{instance.removeSeries(line);}catch(e){}});
    state.lines=[];
    state.priceLines.forEach(line=>{try{candles.removePriceLine(line);}catch(e){}});
    state.priceLines=[];
    const addLine=(points,color,width=1,style=0)=>{
      if(!points.length)return;
      const line=instance.addSeries(LineSeries,{color,lineWidth:width,lineStyle:style,priceLineVisible:false,lastValueVisible:false,crosshairMarkerVisible:false});
      line.setData(points);
      state.lines.push(line);
    };
    const addPrice=(price,title,color,style=2,width=1)=>{
      if(!Number.isFinite(Number(price)))return;
      state.priceLines.push(candles.createPriceLine({price:Number(price),title,lineColor:color,lineStyle:style,lineWidth:width,axisLabelVisible:true}));
    };
    if(data.length){
      const ema=(period)=>{
        let value=null;
        return data.map((k,i)=>{value=value===null?k.close:(k.close*(2/(period+1))+value*(1-2/(period+1)));return {time:k.time,value};});
      };
      addLine(ema(9),"#38bdf8",1); addLine(ema(20),"#f59e0b",1); addLine(ema(50),"#a78bfa",1); addLine(ema(200),"#e879f9",1);
      const sma=period=>data.map((k,i)=>({time:k.time,value:i+1<period?null:data.slice(i-period+1,i+1).reduce((sum,x)=>sum+x.close,0)/period})).filter(x=>x.value!==null);
      addLine(sma(20),"#fbbf24",1,2); addLine(sma(50),"#60a5fa",1,2); addLine(sma(100),"#fb923c",1,2); addLine(sma(200),"#f472b6",1,2);
      let atr=0,upper=0,lower=0,trend=1;
      const supertrend=data.map((k,i)=>{
        const prev=data[i-1],tr=prev?Math.max(k.high-k.low,Math.abs(k.high-prev.close),Math.abs(k.low-prev.close)):k.high-k.low;
        atr=i<10?((atr*i+tr)/(i+1)):((atr*9+tr)/10);
        const mid=(k.high+k.low)/2,basicUpper=mid+3*atr,basicLower=mid-3*atr;
        upper=i===0?basicUpper:(basicUpper<upper||prev.close>upper?basicUpper:upper);
        lower=i===0?basicLower:(basicLower>lower||prev.close<lower?basicLower:lower);
        if(k.close>upper)trend=1;else if(k.close<lower)trend=-1;
        return {time:k.time,value:trend===1?lower:upper};
      });
      addLine(supertrend,"#34d399",2);
      const recent=bars.slice(-100);
      if(recent.length){
        const high=Math.max(...recent.map(x=>x.high)),low=Math.min(...recent.map(x=>x.low)),bull=recent[recent.length-1].close>=recent[0].close,range=high-low;
        [0.236,0.382,0.5,0.618,0.786].forEach(r=>addPrice(bull?high-range*r:low+range*r,"Auto Fib "+(r*100).toFixed(1)+"%","#a78bfa",3,1));
      }
      if(pivot)Object.entries(pivot).forEach(([key,value])=>addPrice(value,"PPS "+key.toUpperCase(),key==="pp"?"#facc15":key.startsWith("r")?"#fb7185":"#34d399",2,key==="pp"?2:1));
      findFairValueGaps(bars,timeframe).forEach((zone,i)=>{
        const color=zone.direction==="BULLISH"?"#22c55e":"#ef4444";
        addPrice(zone.high,"FVG "+zone.direction+" "+(i+1),color,3,1);
        addPrice(zone.low,"FVG boundary",color,3,1);
      });
      if(!previewOnly){
        detectLiquidityZones(bars).forEach(zone=>addPrice(zone.price,zone.name+" · "+zone.type,zone.type==="BSL"?"#14b8a6":"#f472b6",3,1));
        manualPositions.filter(p=>p.symbol===symbol).forEach(p=>addPrice(p.entry,"MANUAL "+p.side+" ENTRY",p.side==="LONG"?"#38bdf8":"#f59e0b",2,2));
      }
      instance.timeScale().fitContent();
    }
  },[bars,pivot,timeframe,manualPositions,symbol,previewOnly,chartReady]);
  if(previewOnly)return <div style={{display:"grid",gap:8}}>
    <div style={{height:390,minHeight:320,width:"100%",background:"#0b1220",border:"1px solid #263244",borderRadius:12,overflow:"hidden"}} ref={host}/>
    <div style={{fontSize:11,color:"#94a3b8"}}>{status} · Basic candlestick view. Advanced tools are available with an active subscription.</div>
  </div>;
  return <div style={expanded?{position:"fixed",inset:0,zIndex:9999,display:"grid",gridTemplateRows:"auto auto 1fr",gap:12,padding:12,background:"#070d18",overflowY:"auto"}:{display:"grid",gap:12}}>
    <div style={{display:"flex",justifyContent:"flex-end",alignItems:"center",gap:8}}>
      <button type="button" onClick={()=>setExpanded(value=>!value)} aria-label={expanded?"Exit expanded chart view":"Expand chart"} style={{background:"#1e293b",color:"#f8fafc",border:"1px solid #475569",borderRadius:8,padding:"9px 14px",fontSize:13,fontWeight:600,cursor:"pointer"}}>{expanded?"✕ Close expanded view":"⛶ Expand chart"}</button>
    </div>
    <div style={{display:"grid",gridTemplateColumns:"repeat(3,minmax(0,1fr))",gap:8,background:"#111827",padding:10,border:"1px solid #263244",borderRadius:10}}>
      <div style={{background:"#0b1220",padding:9,borderRadius:8}}><small style={{display:"block",color:"#94a3b8",fontSize:10}}>XM BID · SELL PRICE</small><b style={{fontSize:16,color:"#fb7185"}}>{brokerQuote?brokerQuote.bid.toFixed(pricePrecision):"—"}</b></div>
      <div style={{background:"#0b1220",padding:9,borderRadius:8}}><small style={{display:"block",color:"#94a3b8",fontSize:10}}>XM ASK · BUY PRICE</small><b style={{fontSize:16,color:"#34d399"}}>{brokerQuote?brokerQuote.ask.toFixed(pricePrecision):"—"}</b></div>
      <div style={{background:"#0b1220",padding:9,borderRadius:8}}><small style={{display:"block",color:"#94a3b8",fontSize:10}}>SPREAD · ASK − BID</small><b style={{fontSize:16,color:"#facc15"}}>{brokerQuote?(brokerQuote.ask-brokerQuote.bid).toFixed(pricePrecision):"—"}</b></div>
      <div style={{gridColumn:"1 / -1",fontSize:10,color:"#94a3b8"}}>{brokerQuote?"Live XM MT5 quote · "+(brokerQuote.broker||"XM")+" · updates every 3 seconds":"Waiting for XM MT5 bridge quote. Bid/Ask spread will appear when the bridge is connected."}</div>
    </div>
    {marketAnalysis&&<div style={{background:"#111827",border:"1px solid #263244",borderRadius:12,padding:14,display:"grid",gap:8}}>
      <div style={{display:"flex",justifyContent:"space-between",gap:8,flexWrap:"wrap",alignItems:"center"}}>
        <b style={{fontSize:14}}>DXB independent market analysis</b>
        <span style={{fontSize:12,fontWeight:800,color:marketAnalysis.signal==="BUY_CANDIDATE"?"#34d399":marketAnalysis.signal==="SELL_CANDIDATE"?"#fb7185":"#fbbf24"}}>{(marketAnalysis.signal||"HOLD").replaceAll("_"," ")}</span>
      </div>
      <div style={{fontSize:12,color:"#cbd5e1"}}>Trend: {marketAnalysis.trend||"—"} · Supertrend: {marketAnalysis.supertrend?.direction||"—"} · Ruleset: {marketAnalysis.ruleset||"baseline"}</div>
      {marketAnalysis.signal_plan&&<div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(130px,1fr))",gap:8}}>
        {[["Entry reference",marketAnalysis.signal_plan.entry_reference],["Stop reference",marketAnalysis.signal_plan.stop_loss_reference],["Target reference",marketAnalysis.signal_plan.take_profit_reference],["Risk / reward","1 : "+Number(marketAnalysis.signal_plan.risk_reward||0).toFixed(2)]].map(([label,value])=><div key={label} style={{background:"#0b1220",padding:9,borderRadius:8}}><small style={{display:"block",color:"#94a3b8"}}>{label}</small><b>{typeof value==="number"?value.toFixed(symbol.includes("JPY")?3:(symbol.includes("BTC")?2:5)):value}</b></div>)}
      </div>}
      <small style={{color:"#fbbf24"}}>{marketAnalysis.price_basis||"Market data basis"} · {marketAnalysis.signal_plan?.note||marketAnalysis.warning||"Analytical candidate only; not a validated trading strategy."}</small>
    </div>}
    <div style={{height:expanded?"min(62vh,720px)":440,minHeight:expanded?380:360,width:"100%",background:"#0b1220",border:"1px solid #263244",borderRadius:12,overflow:"hidden"}} ref={host}/>
    <div style={{fontSize:12,color:"#94a3b8"}}>{status} · Central broker MT5 feed. Market data is shared across eligible DXB members.</div>
    <LiquidityZones bars={bars} symbol={symbol}/>
    <div style={{background:"#111827",padding:14,borderRadius:10,border:"1px solid #263244"}}>

      <div style={{borderTop:"1px solid #334155",marginTop:14,paddingTop:12}}>
        <b style={{fontSize:14}}>Add a virtual position</b>
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(130px,1fr))",gap:8,marginTop:10}}>
          <label style={{fontSize:11,color:"#cbd5e1"}}>Account type<select value={accountType} onChange={e=>setAccountType(e.target.value)} style={{display:"block",width:"100%",marginTop:5,padding:10,borderRadius:7,background:"#0b1220",color:"#fff",border:"1px solid #475569"}}><option value="Standard">Standard</option><option value="Micro">Micro</option></select></label>
          <label style={{fontSize:11,color:"#cbd5e1"}}>Direction<select value={positionSide} onChange={e=>setPositionSide(e.target.value)} style={{display:"block",width:"100%",marginTop:5,padding:10,borderRadius:7,background:"#0b1220",color:"#fff",border:"1px solid #475569"}}><option value="LONG">BUY / LONG</option><option value="SHORT">SELL / SHORT</option></select></label>
          <label style={{fontSize:11,color:"#cbd5e1"}}>Entry price<input type="number" step="any" value={positionEntry} onChange={e=>setPositionEntry(e.target.value)} placeholder="Enter entry price" style={{display:"block",width:"100%",marginTop:5,padding:10,borderRadius:7,background:"#0b1220",color:"#fff",border:"1px solid #475569"}}/></label>
          <label style={{fontSize:11,color:"#cbd5e1"}}>Lot size<input type="number" min="0" step="any" value={positionLots} onChange={e=>setPositionLots(e.target.value)} placeholder="e.g. 3.00" style={{display:"block",width:"100%",marginTop:5,padding:10,borderRadius:7,background:"#0b1220",color:"#fff",border:"1px solid #475569"}}/></label>
        </div>
        <button type="button" onClick={addManualPosition} disabled={!positionEntry||Number(positionEntry)<=0||Number(positionLots)<=0} style={{marginTop:10,background:"#1d4ed8",color:"#fff",border:0,borderRadius:8,padding:"10px 14px",fontWeight:700}}>Add virtual position</button>
        {manualPositions.filter(p=>p.symbol===symbol).length>0&&<div style={{overflowX:"auto",marginTop:10}}><p style={{fontSize:11,color:"#94a3b8"}}>XM MT5 Bid/Ask valuation · {brokerQuote?("Bid "+brokerQuote.bid.toFixed(pricePrecision)+" / Ask "+brokerQuote.ask.toFixed(pricePrecision)):"Waiting for live XM bridge quote"}. BUY positions are valued at Bid (the executable sell price); SELL positions are valued at Ask (the executable buy price). The opening price is the actual entry you entered.</p><table style={{width:"100%",minWidth:720,borderCollapse:"collapse",fontSize:12}}><thead><tr style={{textAlign:"left",color:"#94a3b8"}}>{["Type","Direction","Entry","Exit quote","Lots","Estimated P/L","Action"].map(x=><th key={x} style={{padding:8,borderBottom:"1px solid #334155"}}>{x}</th>)}</tr></thead><tbody>{manualPositions.filter(p=>p.symbol===symbol).map(p=>{const bid=Number(brokerQuote?.bid||0),ask=Number(brokerQuote?.ask||0);const exitPrice=p.side==="LONG"?bid:ask;const contract=Number(brokerQuote?.contract_size)>0?Number(brokerQuote.contract_size):(symbol==="GOLD"||symbol==="XAUUSD"?(p.accountType==="Micro"?1:100):symbol==="SILVER"||symbol==="XAGUSD"?(p.accountType==="Micro"?50:5000):symbol.includes("BTC")||symbol.includes("ETH")||symbol.includes("XRP")||symbol.includes("LTC")||symbol.includes("SOL")||symbol.includes("DOGE")||symbol.includes("ADA")||symbol.includes("BCH")?1:(p.accountType==="Micro"?1000:100000));const valid=exitPrice>0&&Number.isFinite(exitPrice);const pnl=valid?(p.side==="LONG"?exitPrice-p.entry:p.entry-exitPrice)*p.lots*contract:null;return <tr key={p.id}><td style={{padding:8}}>Virtual · {p.accountType}</td><td style={{padding:8,color:p.side==="LONG"?"#38bdf8":"#f59e0b"}}>{p.side}</td><td style={{padding:8}}>{p.entry.toFixed(pricePrecision)}</td><td style={{padding:8}}>{valid?exitPrice.toFixed(pricePrecision):"Waiting for XM MT5 quote"}</td><td style={{padding:8}}>{p.lots.toFixed(2)}</td><td style={{padding:8,fontWeight:700,color:pnl===null?"#fbbf24":pnl>=0?"#34d399":"#fb7185"}}>{pnl===null?"—":(pnl>=0?"+":"")+pnl.toFixed(2)}</td><td style={{padding:8}}><button type="button" onClick={()=>setManualPositions(items=>items.filter(x=>x.id!==p.id))} style={{background:"#7f1d1d",color:"#fff",border:0,borderRadius:6,padding:"6px 9px"}}>Close position</button></td></tr>})}</tbody></table></div>}
      </div>
      <small style={{display:"block",fontSize:11,color:"#94a3b8",marginTop:10}}>Actual MT5 positions and account figures are read-only. Virtual positions are browser-only and do not place MT5 orders. Virtual P/L uses the XM MT5 Bid/Ask quote and broker-reported contract size when available. It remains an estimate and does not place or close MT5 orders.</small>
    </div>
    {levels&&<div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(145px,1fr))",gap:8}}>
      <div style={{background:"#111827",padding:12,borderRadius:10}}><small style={{color:"#94a3b8"}}>AUTO DIRECTION</small><b style={{display:"block",color:levels.direction.startsWith("LONG")?"#34d399":"#fb7185"}}>{levels.direction}</b></div>
      <div style={{background:"#111827",padding:12,borderRadius:10}}><small style={{color:"#94a3b8"}}>SUGGESTED ENTRY</small><b style={{display:"block"}}>{levels.entry.toFixed(5)}</b></div>
      <div style={{background:"#111827",padding:12,borderRadius:10}}><small style={{color:"#94a3b8"}}>STOP LOSS</small><b style={{display:"block"}}>{levels.stop.toFixed(5)}</b></div>
      <div style={{background:"#111827",padding:12,borderRadius:10}}><small style={{color:"#94a3b8"}}>TAKE PROFIT</small><b style={{display:"block"}}>{levels.target.toFixed(5)}</b></div>
      <div style={{background:"#111827",padding:12,borderRadius:10}}><small style={{color:"#94a3b8"}}>RISK / REWARD</small><b style={{display:"block"}}>1 : {levels.rr.toFixed(2)}</b></div>
    </div>}
    <div style={{background:"#111827",padding:12,borderRadius:10}}>
      <b>Fair Value Gaps (FVG)</b>
      <div style={{display:"flex",gap:14,flexWrap:"wrap",marginTop:8,fontSize:12,color:"#cbd5e1"}}>
        <span style={{color:"#4ade80"}}>■ Bullish gap</span><span style={{color:"#f87171"}}>■ Bearish gap</span>
        <span>{findFairValueGaps(bars,timeframe).length} detected zones</span>
      </div>
      <small style={{display:"block",color:"#94a3b8",marginTop:6}}>Three-candle imbalance zones are highlighted on the chart; older zones are limited to keep the chart readable.</small>
    </div>
    {pivot&&<div style={{background:"#111827",padding:12,borderRadius:10}}><b>Pivot Points Standard (PPS) · Previous completed daily candle</b><div style={{display:"flex",gap:12,flexWrap:"wrap",marginTop:8}}>{Object.entries(pivot).map(([k,v])=><span key={k} style={{fontSize:12,color:"#cbd5e1"}}>{k.toUpperCase()}: {Number(v).toFixed(5)}</span>)}</div></div>}
    {levels&&<div style={{background:"#111827",padding:12,borderRadius:10}}><b>Automatic Fibonacci retracement</b><div style={{display:"flex",gap:12,flexWrap:"wrap",marginTop:8}}>{levels.fib.map(x=><span key={x.ratio} style={{fontSize:12,color:"#cbd5e1"}}>{(x.ratio*100).toFixed(1)}%: {x.price.toFixed(5)}</span>)}</div><small style={{display:"block",color:"#94a3b8",marginTop:8}}>Swing range: {levels.low.toFixed(5)} – {levels.high.toFixed(5)}</small></div>}
    <div style={{fontSize:12,color:"#94a3b8"}}>Automatic levels are analytical estimates, not guaranteed entries or safe trades. Confirm spread, volatility and broker pricing before acting.</div>
  </div>;
}
