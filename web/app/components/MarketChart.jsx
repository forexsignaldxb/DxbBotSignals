"use client";

import { useEffect, useMemo, useRef, useState } from "react";


const NOOP_QUOTE_CHANGE=()=>{};

const PERIODS = {
  M1:{span:1,type:"minute"}, M3:{span:3,type:"minute"}, M5:{span:5,type:"minute"},
  M10:{span:10,type:"minute"}, M15:{span:15,type:"minute"}, M30:{span:30,type:"minute"},
  H1:{span:1,type:"hour"}, H2:{span:2,type:"hour"}, H4:{span:4,type:"hour"},
  D1:{span:1,type:"day"}, W1:{span:1,type:"week"}, MN1:{span:1,type:"month"}
};

const CRYPTO_BASES = new Set(["BTC","XBT","ETH","XRP","SOL","ADA","DOGE","LTC","BCH","DOT","AVAX","LINK","XLM","TRX","BNB","TON","SHIB","ETC","NEAR","ATOM","UNI","APT","FIL","ICP","SUI"]);
function isCryptoChartSymbol(value) {
  const normalized=String(value||"").toUpperCase().replace(/[^A-Z0-9]/g,"");
  return ["USDT","USD","EUR","GBP","BTC","ETH"].some(quote=>normalized.endsWith(quote)&&CRYPTO_BASES.has(normalized.slice(0,-quote.length)));
}
function validChartCandle(candle,crypto) {
  if(![candle.timestamp,candle.open,candle.high,candle.low,candle.close].every(Number.isFinite))return false;
  if(candle.timestamp<=0||candle.open<=0||candle.high<=0||candle.low<=0||candle.close<=0)return false;
  if(candle.high<Math.max(candle.open,candle.close,candle.low)||candle.low>Math.min(candle.open,candle.close,candle.high))return false;
  return !crypto||(candle.high-candle.low)/candle.close<=0.25;
}

function analyseLevels(bars) {
  if (!bars || bars.length < 30) return null;
  const recent=bars.slice(-80), last=recent[recent.length-1];
  const high=Math.max(...recent.map(x=>x.high)), low=Math.min(...recent.map(x=>x.low));
  const bullish=last.close >= recent[0].close;
  const range=high-low;
  const fib=bullish
    ? [0.236,0.382,0.5,0.618,1].map(r=>({ratio:r,price:high-range*r}))
    : [0.236,0.382,0.5,0.618,1].map(r=>({ratio:r,price:low+range*r}));
  const trueRanges=bars.map((bar,i)=>i===0?bar.high-bar.low:Math.max(bar.high-bar.low,Math.abs(bar.high-bars[i-1].close),Math.abs(bar.low-bars[i-1].close)));
  const atrPeriod=14;
  let atr=trueRanges.slice(0,atrPeriod).reduce((sum,value)=>sum+value,0)/atrPeriod;
  for(let i=atrPeriod;i<trueRanges.length;i++)atr=((atr*(atrPeriod-1))+trueRanges[i])/atrPeriod;
  const entry=last.close, stop=bullish?entry-atr*1.5:entry+atr*1.5, target=bullish?entry+atr*3:entry-atr*3;
  const risk=Math.abs(entry-stop), reward=Math.abs(target-entry);
  const prev=recent.slice(-2)[0], tr=Math.max(last.high-last.low,Math.abs(last.high-prev.close),Math.abs(last.low-prev.close));
  return {direction:bullish?"LONG BIAS":"SHORT BIAS",entry,stop,target,rr:risk?reward/risk:0,fib,high,low,atr,tr};
}



function detectSupportResistance(bars) {
  if (!Array.isArray(bars) || bars.length < 12) return {support:null,resistance:null};
  const recent=bars.slice(-160), current=recent[recent.length-1].close;
  if (!Number.isFinite(current)) return {support:null,resistance:null};
  const ranges=recent.slice(1).map((bar,i)=>Math.max(
    bar.high-bar.low,
    Math.abs(bar.high-recent[i].close),
    Math.abs(bar.low-recent[i].close)
  ));
  const atr=ranges.length?ranges.slice(-14).reduce((a,b)=>a+b,0)/Math.min(14,ranges.length):0;
  const tolerance=Math.max(atr*0.25,current*0.00015);
  const highs=[],lows=[];
  for(let i=2;i<recent.length-2;i++){
    const bar=recent[i],neighbors=recent.slice(i-2,i).concat(recent.slice(i+1,i+3));
    if(neighbors.every(x=>bar.high>=x.high))highs.push(bar.high);
    if(neighbors.every(x=>bar.low<=x.low))lows.push(bar.low);
  }
  const cluster=(values,side)=>{
    const groups=[];
    values.forEach(price=>{
      let group=groups.find(g=>Math.abs(g.mean-price)<=tolerance);
      if(!group)groups.push(group={prices:[],mean:price});
      group.prices.push(price);
      group.mean=group.prices.reduce((sum,x)=>sum+x,0)/group.prices.length;
    });
    return groups
      .filter(g=>g.prices.length>=1 && (side==="support"?g.mean<current:g.mean>current))
      .map(g=>({...g,distance:Math.abs(current-g.mean)}))
      .sort((a,b)=>b.prices.length-a.prices.length || a.distance-b.distance);
  };
  const supports=cluster(lows,"support"),resistances=cluster(highs,"resistance");
  return {
    support:supports[0]?.mean??null,
    resistance:resistances[0]?.mean??null
  };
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
  const zones=detectLiquidityZones(bars).filter(z=>!z.swept);
  const last=bars[bars.length-1];
  const precision=symbol.includes("JPY")?3:(symbol.includes("BTC")||symbol.includes("ETH")?2:5);
  const fmt=n=>Number(n).toLocaleString(undefined,{minimumFractionDigits:precision,maximumFractionDigits:precision});
  return <div style={{background:"#111827",padding:14,borderRadius:10,border:"1px solid #263244"}}>
    <div style={{display:"flex",justifyContent:"space-between",gap:8,alignItems:"center",flexWrap:"wrap"}}>
      <b style={{fontSize:16}}>Pending liquidity zones · {symbol}</b>
      <span style={{fontSize:11,color:"#94a3b8"}}>{last?"Current price "+fmt(last.close):"Waiting for candles"}</span>
    </div>
    {!last||bars.length<20?<p style={{fontSize:12,color:"#94a3b8"}}>Not enough candle history to detect pending liquidity levels.</p>:<>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(130px,1fr))",gap:8,marginTop:12}}>
        {["BSL","SSL"].map(type=>{const count=zones.filter(z=>z.type===type).length;return <div key={type} style={{background:type==="BSL"?"#0b241d":"#2a151b",padding:10,borderRadius:8}}><small style={{color:type==="BSL"?"#86efac":"#fda4af"}}>{type==="BSL"?"BUY-SIDE PENDING":"SELL-SIDE PENDING"}</small><b style={{display:"block",fontSize:20,color:type==="BSL"?"#34d399":"#fb7185"}}>{count} levels</b></div>;})}
      </div>
      <div style={{overflowX:"auto",marginTop:8}}>
        <table style={{width:"100%",minWidth:460,borderCollapse:"collapse",fontSize:12}}>
          <thead><tr style={{textAlign:"left",color:"#94a3b8"}}>{["Liquidity zone","Side","Pending price","Distance"].map(x=><th key={x} style={{padding:"9px 7px",borderBottom:"1px solid #334155"}}>{x}</th>)}</tr></thead>
          <tbody>{zones.map((z,i)=><tr key={z.name+i}>
            <td style={{padding:"10px 7px",borderBottom:"1px solid #263244"}}>{z.name}<div style={{color:"#64748b",fontSize:10}}>{z.detail}</div></td>
            <td style={{padding:"10px 7px",color:z.type==="BSL"?"#34d399":"#fb7185",fontWeight:700,borderBottom:"1px solid #263244"}}>{z.type}</td>
            <td style={{padding:"10px 7px",fontVariantNumeric:"tabular-nums",borderBottom:"1px solid #263244"}}>{fmt(z.price)}</td>
            <td style={{padding:"10px 7px",fontVariantNumeric:"tabular-nums",borderBottom:"1px solid #263244"}}>{z.distance>=0?"+":""}{fmt(z.distance)}</td>
          </tr>)}</tbody>
        </table>
        {!zones.length&&<p style={{fontSize:12,color:"#94a3b8",padding:8}}>No pending liquidity levels detected.</p>}
      </div>
      <p style={{fontSize:11,color:"#94a3b8",marginBottom:0}}>Only untouched candidate liquidity areas are shown. Levels are inferred from candle highs/lows and the latest close; they are estimates, not actual broker stop orders or consolidated order-book data.</p>
    </>}
  </div>;
}


function DxbChartBrand() {
  return <div aria-label="DXB Signal Bot" style={{position:"absolute",left:12,bottom:12,zIndex:4,display:"flex",alignItems:"center",gap:8,padding:"7px 10px",borderRadius:9,border:"1px solid rgba(56,189,248,.32)",background:"rgba(7,17,31,.88)",boxShadow:"0 4px 16px rgba(0,0,0,.28)",pointerEvents:"none",backdropFilter:"blur(6px)"}}>
    <svg width="28" height="28" viewBox="0 0 32 32" role="img" aria-hidden="true">
      <defs><linearGradient id="dxb-mark-gradient" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stopColor="#38bdf8"/><stop offset="100%" stopColor="#2563eb"/></linearGradient></defs>
      <path d="M16 1.8 29.2 9.4v13.2L16 30.2 2.8 22.6V9.4Z" fill="url(#dxb-mark-gradient)" opacity=".2" stroke="#38bdf8" strokeWidth="1.2"/>
      <path d="M7.5 21.8V16h3.1v5.8Zm6-0V11h3.1v10.8Zm6 0v-7.4h3.1v7.4Z" fill="#7dd3fc"/>
      <path d="m7.3 13.8 5.7-3.2 4.2 2.1 7.5-5" fill="none" stroke="#fbbf24" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
      <path d="M21.5 7.7h3.2v3.2" fill="none" stroke="#fbbf24" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
    <span style={{display:"grid",gap:1}}>
      <strong style={{fontSize:10,letterSpacing:1.05,lineHeight:1.1,color:"#f8fafc"}}>DXB SIGNAL BOT</strong>
      <small style={{fontSize:8,letterSpacing:1.25,fontWeight:800,color:"#7dd3fc"}}>MARKET INTELLIGENCE</small>
    </span>
  </div>;
}

function buildRsiSeries(data,period=14) {
  if(data.length<=period)return [];
  const changes=data.slice(1).map((bar,i)=>bar.close-data[i].close);
  let gains=0,losses=0;
  for(let i=0;i<period;i++){gains+=Math.max(0,changes[i]);losses+=Math.max(0,-changes[i]);}
  let avgGain=gains/period,avgLoss=losses/period;
  const points=[{time:data[period].time,value:avgLoss===0?(avgGain===0?50:100):100-(100/(1+avgGain/avgLoss))}];
  for(let i=period;i<changes.length;i++){
    avgGain=(avgGain*(period-1)+Math.max(0,changes[i]))/period;
    avgLoss=(avgLoss*(period-1)+Math.max(0,-changes[i]))/period;
    points.push({time:data[i+1].time,value:avgLoss===0?(avgGain===0?50:100):100-(100/(1+avgGain/avgLoss))});
  }
  return points;
}

function buildMacdSeries(data,fast=12,slow=26,signalPeriod=9) {
  if(data.length<slow+signalPeriod)return {macd:[],signal:[],histogram:[]};
  const ema=(period)=>{const alpha=2/(period+1);let value=null;return data.map(bar=>{value=value===null?bar.close:bar.close*alpha+value*(1-alpha);return value;});};
  const fastEma=ema(fast),slowEma=ema(slow),raw=fastEma.map((value,i)=>value-slowEma[i]);
  const macd=raw.slice(slow-1).map((value,index)=>({time:data[index+slow-1].time,value}));
  const alpha=2/(signalPeriod+1),signal=[],histogram=[];
  if(macd.length<signalPeriod)return {macd,signal,histogram};
  let signalValue=macd.slice(0,signalPeriod).reduce((sum,point)=>sum+point.value,0)/signalPeriod;
  for(let i=signalPeriod-1;i<macd.length;i++){
    if(i>signalPeriod-1)signalValue=macd[i].value*alpha+signalValue*(1-alpha);
    signal.push({time:macd[i].time,value:signalValue});
    const difference=macd[i].value-signalValue;
    histogram.push({time:macd[i].time,value:difference,color:difference>=0?"rgba(34,197,94,.62)":"rgba(239,68,68,.62)"});
  }
  return {macd,signal,histogram};
}

export default function MarketChart({api,token,symbol,feedSymbol,timeframe,onTimeframeChange,instruments=[],onSymbolChange=()=>{},onQuoteChange=NOOP_QUOTE_CHANGE,previewOnly=false,compact=false}) {
  const marketSymbol=feedSymbol||symbol;
  const [instrumentPickerOpen,setInstrumentPickerOpen]=useState(false);
  const [instrumentPickerSearch,setInstrumentPickerSearch]=useState("");
  const [instrumentPickerCategory,setInstrumentPickerCategory]=useState("All");
  const instrumentPickerCategories=["All","Forex","Precious Metals","Metals","Crypto","Energies","Commodities","Indices"];
  const instrumentPickerItems=useMemo(()=>{
    const normalize=value=>String(value||"").trim();
    const query=instrumentPickerSearch.trim().toLowerCase();
    const filtered=instruments.filter(item=>{
      const category=normalize(item.category)||"Forex";
      const categoryMatch=instrumentPickerCategory==="All"||category===instrumentPickerCategory||(instrumentPickerCategory==="Metals"&&category==="Precious Metals");
      const textMatch=!query||[item.symbol,item.display_name,category].some(value=>normalize(value).toLowerCase().includes(query));
      return categoryMatch&&textMatch;
    });
    const order=["Forex","Precious Metals","Metals","Crypto","Energies","Commodities","Indices"];
    return order.map(category=>({category,items:filtered.filter(item=>(normalize(item.category)||"Forex")===category)})).filter(group=>group.items.length);
  },[instruments,instrumentPickerSearch,instrumentPickerCategory]);
  const [isMobile,setIsMobile]=useState(false);
  const [sessionNow,setSessionNow]=useState(()=>Date.now());
  useEffect(()=>{const timer=setInterval(()=>setSessionNow(Date.now()),30000);return()=>clearInterval(timer);},[]);
  // Bull/bear wallpaper cycle is paused; keep the chart background clear.
  const wallpaperVisible=false;
  const marketSessions=[
    {name:"Sydney",zone:"Australia/Sydney",hours:"08:00–17:00",color:"#38bdf8"},
    {name:"Tokyo",zone:"Asia/Tokyo",hours:"09:00–18:00",color:"#f59e0b"},
    {name:"London",zone:"Europe/London",hours:"08:00–17:00",color:"#a78bfa"},
    {name:"New York",zone:"America/New_York",hours:"08:00–17:00",color:"#34d399"}
  ].map(session=>{
    const parts=new Intl.DateTimeFormat("en-GB",{timeZone:session.zone,weekday:"short",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(sessionNow));
    const get=type=>parts.find(part=>part.type===type)?.value||"";
    const weekday=get("weekday"),hour=Number(get("hour")),minute=Number(get("minute"));
    const active=["Mon","Tue","Wed","Thu","Fri"].includes(weekday)&&hour>=Number(session.hours.slice(0,2))&&hour<Number(session.hours.slice(6,8));
    return {...session,localTime:hour.toString().padStart(2,"0")+":"+minute.toString().padStart(2,"0"),active};
  });

  const activeMarketSessions=marketSessions.filter(session=>session.active);

  const [mobileToolsOpen,setMobileToolsOpen]=useState(false);
  useEffect(()=>{const query=window.matchMedia("(max-width: 640px)");const update=()=>setIsMobile(query.matches);update();query.addEventListener?.("change",update);return()=>query.removeEventListener?.("change",update);},[]);
  const [chartType,setChartType]=useState("candles"),[scaleMode,setScaleMode]=useState("normal");
  const [appearanceOpen,setAppearanceOpen]=useState(false);
  const [appearance,setAppearance]=useState({theme:"auto",background:"",text:"",grid:"",border:"",up:"#22c55e",down:"#ef4444",showGrid:true,crosshair:"normal"});
  const [appearanceReady,setAppearanceReady]=useState(false);
  useEffect(()=>{
    try {
      const saved=JSON.parse(window.localStorage.getItem("dxb-chart-appearance-v1")||"null");
      if(saved&&typeof saved==="object") {
        const valid={};
        for(const [key,value] of Object.entries(saved)) {
          if(!(key in appearance)) continue;
          if(key==="showGrid"&&typeof value==="boolean") valid[key]=value;
          else if(key==="theme"&&["auto","light","dark"].includes(value)) valid[key]=value;
          else if(key==="crosshair"&&["normal","magnet","hidden"].includes(value)) valid[key]=value;
          else if(["background","text","grid","border","up","down"].includes(key)&&typeof value==="string"&&/^#[0-9a-f]{6}$/i.test(value)) valid[key]=value;
        }
        setAppearance(current=>({...current,...valid}));
      }
    } catch {}
    setAppearanceReady(true);
  },[]);
  useEffect(()=>{if(appearanceReady){try{window.localStorage.setItem("dxb-chart-appearance-v1",JSON.stringify(appearance));}catch{}}},[appearance,appearanceReady]);
  // Keep the main price chart on a clean white canvas regardless of chart type or saved theme.
  // User-customizable candle and indicator colours remain unchanged.
  const chartPalette={background:"#ffffff",text:"#334155",grid:"#e5e7eb",border:"#cbd5e1"};
  const host=useRef(null), chart=useRef(null), touchPriceScaleRef=useRef(null), lastScaleTapRef=useRef(0), liveCandleRef=useRef(null), liveQuotePriceLines=useRef([]), pivotOverlayIds=useRef([]), positionOverlayIds=useRef([]), autoFollowRef=useRef(true), interactionTimerRef=useRef(null), [autoFollow,setAutoFollow]=useState(true), [liveCandle,setLiveCandle]=useState(null), [bars,setBars]=useState([]), [barsTimeframe,setBarsTimeframe]=useState(null), [dailyBars,setDailyBars]=useState([]), [marketAnalysis,setMarketAnalysis]=useState(null), [livePrice,setLivePrice]=useState(null), [priceUpdatedAt,setPriceUpdatedAt]=useState(null), [priceStatus,setPriceStatus]=useState("Waiting for Exness live quote…"), [pivot,setPivot]=useState(null), [status,setStatus]=useState("Connecting to live market data…"), [expanded,setExpanded]=useState(false), [brokerQuote,setBrokerQuote]=useState(null), [chartReady,setChartReady]=useState(false), [overlays,setOverlays]=useState({ema9:false,ma9:false,bollinger:false,vwap:false,fib:false,fvg:false,sr:true,pivots:false,daily:false,weekly:false,monthly:false,liquidity:true,tradeLevels:false,volume:false}), [overlaysReady,setOverlaysReady]=useState(false);


  const [selectedCandle,setSelectedCandle]=useState(null);
  const barsRef=useRef([]);
  const renderedBarsTimeRef=useRef(null);
  barsRef.current=bars;
  const [indicatorPanels,setIndicatorPanels]=useState({rsi:false,macd:false});
  const [indicatorSettings,setIndicatorSettings]=useState({rsiPeriod:14,rsiUpper:70,rsiMiddle:50,rsiLower:30,rsiColor:"#a78bfa",macdFast:12,macdSlow:26,macdSignal:9,macdColor:"#38bdf8",signalColor:"#f59e0b",emaColor:"#ff6b6b",maColor:"#4cc9f0",bollingerColor:"#a78bfa",vwapColor:"#fbbf24",pivotPPColor:"#f8f9fa",pivotRColor:"#ff9f1c",pivotSColor:"#00b4d8",dailyOpenColor:"#c77dff",dailyHighColor:"#00f5d4",dailyLowColor:"#ff4d6d",dailyCloseColor:"#fca311",supportColor:"#ef4444",resistanceColor:"#22c55e",fvgBullColor:"#34d399",fvgBearColor:"#fb7185"});
  const [indicatorSettingsReady,setIndicatorSettingsReady]=useState(false);
  useEffect(()=>{try{const saved=JSON.parse(window.localStorage.getItem("dxb-indicator-settings-v1")||"null");if(saved&&typeof saved==="object"){setIndicatorSettings(current=>({...current,...Object.fromEntries(Object.entries(saved).filter(([key,value])=>key in current && (typeof current[key]==="string"?/^#[0-9a-f]{6}$/i.test(value):Number.isFinite(Number(value)))))}));}}catch{}setIndicatorSettingsReady(true);},[]);
  useEffect(()=>{if(indicatorSettingsReady){try{window.localStorage.setItem("dxb-indicator-settings-v1",JSON.stringify(indicatorSettings));}catch{}}},[indicatorSettings,indicatorSettingsReady]);
  const rsiHost=useRef(null),macdHost=useRef(null),indicatorCharts=useRef({rsi:null,macd:null}),[indicatorChartsReady,setIndicatorChartsReady]=useState(0);
  useEffect(()=>{
    let alive=true;
    const created=[];
    async function mountPanels(){
      if(!indicatorPanels.rsi&&!indicatorPanels.macd){indicatorCharts.current={rsi:null,macd:null};setIndicatorChartsReady(v=>v+1);return;}
      const library=await import("lightweight-charts");
      if(!alive)return;
      const common={layout:{background:{type:"solid",color:"#080f1b"},textColor:"#94a3b8",fontFamily:"Inter, system-ui, sans-serif",attributionLogo:false},grid:{vertLines:{color:"#162337"},horzLines:{color:"#162337"}},rightPriceScale:{borderColor:"#26384d"},timeScale:{borderColor:"#26384d",timeVisible:true,secondsVisible:false},crosshair:{mode:library.CrosshairMode?.Normal??0},handleScroll:{mouseWheel:true,pressedMouseMove:true,horzTouchDrag:true,vertTouchDrag:false},handleScale:{mouseWheel:true,pinch:true,axisPressedMouseMove:true}};
      const mounted={rsi:null,macd:null};
      if(indicatorPanels.rsi&&rsiHost.current){
        const instance=library.createChart(rsiHost.current,{...common,width:rsiHost.current.clientWidth,height:142,rightPriceScale:{borderColor:"#26384d",scaleMargins:{top:.12,bottom:.12}}});
        const line=instance.addSeries(library.LineSeries,{color:indicatorSettings.rsiColor,lineWidth:2,priceLineVisible:false,lastValueVisible:true,crosshairMarkerVisible:false});
        line.createPriceLine({price:indicatorSettings.rsiUpper,color:"rgba(239,68,68,.65)",lineStyle:2,lineWidth:1,axisLabelVisible:false,title:String(indicatorSettings.rsiUpper)});
        line.createPriceLine({price:indicatorSettings.rsiLower,color:"rgba(34,197,94,.65)",lineStyle:2,lineWidth:1,axisLabelVisible:false,title:String(indicatorSettings.rsiLower)});
        line.createPriceLine({price:indicatorSettings.rsiMiddle,color:"rgba(148,163,184,.35)",lineStyle:3,lineWidth:1,axisLabelVisible:false,title:String(indicatorSettings.rsiMiddle)});
        mounted.rsi={instance,line};created.push(instance);
      }
      if(indicatorPanels.macd&&macdHost.current){
        const instance=library.createChart(macdHost.current,{...common,width:macdHost.current.clientWidth,height:152,rightPriceScale:{borderColor:"#26384d",scaleMargins:{top:.12,bottom:.12}}});
        const histogram=instance.addSeries(library.HistogramSeries,{priceLineVisible:false,lastValueVisible:false});
        const macd=instance.addSeries(library.LineSeries,{color:indicatorSettings.macdColor,lineWidth:2,priceLineVisible:false,lastValueVisible:true});
        const signal=instance.addSeries(library.LineSeries,{color:indicatorSettings.signalColor,lineWidth:1,priceLineVisible:false,lastValueVisible:true});
        mounted.macd={instance,histogram,macd,signal};created.push(instance);
      }
      if(!alive){created.forEach(instance=>instance.remove());return;}
      indicatorCharts.current=mounted;setIndicatorChartsReady(v=>v+1);
    }
    mountPanels().catch(error=>{if(alive)console.warn("Momentum panels unavailable",error);});
    return ()=>{alive=false;created.forEach(instance=>{try{instance.remove();}catch(e){}});indicatorCharts.current={rsi:null,macd:null};};
  },[indicatorPanels.rsi,indicatorPanels.macd,symbol,timeframe,indicatorSettings.rsiPeriod,indicatorSettings.rsiUpper,indicatorSettings.rsiMiddle,indicatorSettings.rsiLower,indicatorSettings.rsiColor,indicatorSettings.macdFast,indicatorSettings.macdSlow,indicatorSettings.macdSignal,indicatorSettings.macdColor,indicatorSettings.signalColor]);

  useEffect(()=>{
    const toTime=value=>Math.floor(Number(value)>1e12?Number(value)/1000:Number(value));
    const data=bars.map(k=>({time:toTime(k.timestamp),close:Number(k.close)})).filter(k=>Number.isFinite(k.time)&&Number.isFinite(k.close)).sort((a,b)=>a.time-b.time);
    const rsi=indicatorCharts.current.rsi;
    if(rsi){const points=buildRsiSeries(data,indicatorSettings.rsiPeriod);rsi.line.setData(points);if(points.length)rsi.instance.timeScale().fitContent();}
    const macd=indicatorCharts.current.macd;
    if(macd){const values=buildMacdSeries(data,indicatorSettings.macdFast,indicatorSettings.macdSlow,indicatorSettings.macdSignal);macd.macd.setData(values.macd);macd.signal.setData(values.signal);macd.histogram.setData(values.histogram);if(values.macd.length)macd.instance.timeScale().fitContent();}
  },[bars,indicatorChartsReady,indicatorSettings.rsiPeriod,indicatorSettings.macdFast,indicatorSettings.macdSlow,indicatorSettings.macdSignal]);

  useEffect(()=>{
    const resize=()=>{const rsi=indicatorCharts.current.rsi,macd=indicatorCharts.current.macd;if(rsi&&rsiHost.current)rsi.instance.applyOptions({width:rsiHost.current.clientWidth});if(macd&&macdHost.current)macd.instance.applyOptions({width:macdHost.current.clientWidth});};
    window.addEventListener("resize",resize);return()=>window.removeEventListener("resize",resize);
  },[indicatorChartsReady]);



  // Android touch support for the right-hand price axis. Dragging vertically changes
  // the visible price range (and therefore candle height) without moving candle time.
  const handlePriceScaleTouchStart=(event)=>{
    if(event.pointerType!=="touch"&&event.pointerType!=="pen")return;
    const state=chart.current;
    if(!state?.candles)return;
    event.preventDefault();
    const now=Date.now();
    if(now-lastScaleTapRef.current<320){
      state.candles.priceScale().setAutoScale(true);
      touchPriceScaleRef.current=null;
      lastScaleTapRef.current=0;
      return;
    }
    lastScaleTapRef.current=now;
    const scale=state.candles.priceScale();
    let range=scale.getVisibleRange?.();
    if(!range||!Number.isFinite(range.from)||!Number.isFinite(range.to)||range.to<=range.from){
      const source=barsRef.current.slice(-100);
      if(!source.length)return;
      const values=source.flatMap(bar=>[Number(bar.low),Number(bar.high)]).filter(Number.isFinite);
      const low=Math.min(...values),high=Math.max(...values);
      if(!Number.isFinite(low)||!Number.isFinite(high)||high<=low)return;
      const pad=(high-low)*0.08||Math.abs(high)*0.0005||0.00001;
      range={from:low-pad,to:high+pad};
    }
    // A manual price-axis drag must not be pulled back by the live-follow loop.
    autoFollowRef.current=false;
    setAutoFollow(false);
    if(interactionTimerRef.current)clearTimeout(interactionTimerRef.current);
    scale.setAutoScale(false);
    touchPriceScaleRef.current={pointerId:event.pointerId,startY:event.clientY,range:{from:range.from,to:range.to},scale};
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const handlePriceScaleTouchMove=(event)=>{
    const drag=touchPriceScaleRef.current;
    if(!drag||drag.pointerId!==event.pointerId)return;
    event.preventDefault();
    const height=Math.max(180,host.current?.clientHeight||420);
    const shift=(event.clientY-drag.startY)/height*(drag.range.to-drag.range.from);
    drag.scale.setVisibleRange({from:drag.range.from+shift,to:drag.range.to+shift});
  };
  const handlePriceScaleTouchEnd=(event)=>{
    if(touchPriceScaleRef.current?.pointerId!==event.pointerId)return;
    touchPriceScaleRef.current=null;
  };

  const [drawingTool,setDrawingTool]=useState("cursor"),[drawings,setDrawings]=useState([]),[drawingDraft,setDrawingDraft]=useState(null),[measurement,setMeasurement]=useState(null),[selectedDrawingId,setSelectedDrawingId]=useState(null);
  const [freehandColor,setFreehandColor]=useState("#fbbf24");
  const freehandPointerRef=useRef(null);
  const [drawingsReady,setDrawingsReady]=useState(false),[savedLayouts,setSavedLayouts]=useState([]),[layoutName,setLayoutName]=useState(""),[selectedLayoutId,setSelectedLayoutId]=useState("");
  const drawingsHydratedKey=useRef("");
  const drawingToolRef=useRef("cursor"),drawingDraftRef=useRef(null);
  drawingToolRef.current=drawingTool;drawingDraftRef.current=drawingDraft;
  const drawingStorageKey="dxb-chart-drawings-v2:"+encodeURIComponent(symbol)+":"+encodeURIComponent(timeframe);
  useEffect(()=>{
    setDrawingsReady(false);
    try{const raw=window.localStorage.getItem(drawingStorageKey);const parsed=raw?JSON.parse(raw):[];setDrawings(Array.isArray(parsed)?parsed.filter(item=>item&&typeof item==="object"&&["horizontal","trend","fibonacci","channel","freehand"].includes(item.type)&&((item.type==="freehand"&&Array.isArray(item.points)&&item.points.length>=2&&item.points.every(point=>Number.isFinite(Number(point.time))&&Number.isFinite(Number(point.price))))||(item.type==="horizontal"&&Number.isFinite(Number(item.price)))||(["trend","fibonacci"].includes(item.type)&&item.from&&item.to&&Number.isFinite(Number(item.from.price))&&Number.isFinite(Number(item.to.price)))||(item.type==="channel"&&item.from&&item.to&&Number.isFinite(Number(item.from.price))&&Number.isFinite(Number(item.to.price))&&Number.isFinite(Number(item.offset))))).slice(0,500):[]);}catch(error){console.warn("Could not restore chart drawings",error);setDrawings([]);}
    drawingsHydratedKey.current=drawingStorageKey;
    setDrawingDraft(null);setMeasurement(null);setDrawingsReady(true);
  },[drawingStorageKey]);
  useEffect(()=>{if(!drawingsReady||drawingsHydratedKey.current!==drawingStorageKey)return;try{window.localStorage.setItem(drawingStorageKey,JSON.stringify(drawings));}catch(error){console.warn("Could not save chart drawings",error);}},[drawings,drawingStorageKey,drawingsReady]);
  useEffect(()=>{try{const raw=window.localStorage.getItem("dxb-chart-layouts-v1");const parsed=raw?JSON.parse(raw):[];if(Array.isArray(parsed))setSavedLayouts(parsed.filter(x=>x&&typeof x.id==="string"&&typeof x.name==="string"&&x.settings&&typeof x.settings==="object").slice(0,20));}catch(error){console.warn("Could not restore saved chart layouts",error);}},[]);
  const persistLayouts=items=>{setSavedLayouts(items);try{window.localStorage.setItem("dxb-chart-layouts-v1",JSON.stringify(items));}catch(error){console.warn("Could not save chart layouts",error);}};
  const captureLayoutSettings=()=>({symbol,timeframe,chartType,scaleMode,overlays,indicatorPanels,drawings,appearance,indicatorSettings});
  const saveCurrentLayout=()=>{const name=layoutName.trim().slice(0,40);if(!name)return;const layout={id:String(Date.now()),name,updatedAt:new Date().toISOString(),settings:captureLayoutSettings()};const next=[layout,...savedLayouts.filter(item=>item.name.toLowerCase()!==name.toLowerCase())].slice(0,20);persistLayouts(next);setSelectedLayoutId(layout.id);setLayoutName("");};
  const updateCurrentLayout=()=>{const current=savedLayouts.find(item=>item.id===selectedLayoutId);if(!current)return;const updated={...current,updatedAt:new Date().toISOString(),settings:captureLayoutSettings()};persistLayouts(savedLayouts.map(item=>item.id===selectedLayoutId?updated:item));};
  const applySavedLayout=layout=>{if(!layout?.settings)return;const value=layout.settings;if(typeof value.symbol==="string")onSymbolChange(value.symbol);if(typeof value.timeframe==="string")onTimeframeChange?.(value.timeframe);if(["candles","bars","line","area"].includes(value.chartType))setChartType(value.chartType);if(["normal","log","percentage","indexed"].includes(value.scaleMode))setScaleMode(value.scaleMode);if(value.overlays&&typeof value.overlays==="object")setOverlays(current=>Object.fromEntries(Object.keys(current).map(key=>[key,typeof value.overlays[key]==="boolean"?value.overlays[key]:current[key]])));if(value.indicatorPanels&&typeof value.indicatorPanels==="object")setIndicatorPanels({rsi:!!value.indicatorPanels.rsi,macd:!!value.indicatorPanels.macd});if(Array.isArray(value.drawings))setDrawings(value.drawings.filter(item=>item&&["horizontal","trend","fibonacci","channel"].includes(item.type)).slice(0,500));if(value.appearance&&typeof value.appearance==="object"){const defaults={theme:"auto",background:"",text:"",grid:"",border:"",up:"#22c55e",down:"#ef4444",showGrid:true,crosshair:"normal"};const next={...defaults};for(const [key,item] of Object.entries(value.appearance)){if(!(key in defaults))continue;if(key==="showGrid"&&typeof item==="boolean")next[key]=item;else if(key==="theme"&&["auto","light","dark"].includes(item))next[key]=item;else if(key==="crosshair"&&["normal","magnet","hidden"].includes(item))next[key]=item;else if(["background","text","grid","border","up","down"].includes(key)&&typeof item==="string"&&(!item||/^#[0-9a-f]{6}$/i.test(item)))next[key]=item;}setAppearance(next);}if(value.indicatorSettings&&typeof value.indicatorSettings==="object"){const defaults={rsiPeriod:14,rsiUpper:70,rsiMiddle:50,rsiLower:30,rsiColor:"#a78bfa",macdFast:12,macdSlow:26,macdSignal:9,macdColor:"#38bdf8",signalColor:"#f59e0b"};const next={...defaults};for(const [key,item] of Object.entries(value.indicatorSettings)){if(!(key in defaults))continue;if(key.endsWith("Color")&&typeof item==="string"&&/^#[0-9a-f]{6}$/i.test(item))next[key]=item;else if(Number.isFinite(Number(item))){const n=Number(item);if(key==="rsiPeriod")next[key]=Math.max(2,Math.min(100,n));else if(key.startsWith("rsi"))next[key]=Math.max(1,Math.min(99,n));else if(key==="macdFast")next[key]=Math.max(2,Math.min(99,n));else if(key==="macdSlow")next[key]=Math.max(3,Math.min(200,n));else if(key==="macdSignal")next[key]=Math.max(2,Math.min(100,n));}}if(next.macdFast>=next.macdSlow)next.macdFast=Math.max(2,next.macdSlow-1);if(!(next.rsiLower<next.rsiMiddle&&next.rsiMiddle<next.rsiUpper)){next.rsiLower=30;next.rsiMiddle=50;next.rsiUpper=70;}setIndicatorSettings(next);}setDrawingDraft(null);setMeasurement(null);setSelectedLayoutId(layout.id);};
  // Keep chart indicator selections on this browser across refreshes and logout/login.
  // Hydrate before saving so the defaults never overwrite a user's saved choices.
  useEffect(()=>{
    try {
      const saved=window.localStorage.getItem("dxb-chart-overlays-v1");
      if(saved){
        const parsed=JSON.parse(saved);
        if(parsed&&typeof parsed==="object"&&!Array.isArray(parsed)){
          setOverlays(current=>Object.fromEntries(Object.keys(current).map(key=>[key,typeof parsed[key]==="boolean"?parsed[key]:current[key]])));
        }
      }
    } catch(e) { console.warn("Could not restore chart indicator selections",e); }
    setOverlaysReady(true);
  },[]);
  useEffect(()=>{
    if(!overlaysReady)return;
    try { window.localStorage.setItem("dxb-chart-overlays-v1",JSON.stringify(overlays)); }
    catch(e) { console.warn("Could not save chart indicator selections",e); }
  },[overlays,overlaysReady]);
  const levels=analyseLevels(bars);
  const supportResistance=useMemo(()=>barsTimeframe===timeframe?detectSupportResistance(bars):{support:null,resistance:null},[bars,barsTimeframe,timeframe]);
  const currentPrice=Number.isFinite(livePrice)?livePrice:(bars.length?bars[bars.length-1].close:null);
  useEffect(()=>{liveCandleRef.current=null;setLiveCandle(null);setSelectedCandle(null);},[symbol,timeframe]);
  const chartInstrument=instruments.find(item=>item.symbol===symbol);
  const pricePrecision=symbol.includes("JPY")?3:(symbol.includes("BTC")||symbol.includes("ETH")||chartInstrument?.category==="Indices"||chartInstrument?.category==="Energies"?2:5);
  const inspectedCandle=selectedCandle??(bars.length?{...bars[bars.length-1],previousClose:bars.length>1?bars[bars.length-2].close:null}:null);
  const candleChange=inspectedCandle&&Number.isFinite(Number(inspectedCandle.previousClose))?Number(inspectedCandle.close)-Number(inspectedCandle.previousClose):null;
  const candleChangePct=candleChange!==null&&Number(inspectedCandle.previousClose)!==0?candleChange/Number(inspectedCandle.previousClose)*100:null;
  const candleRange=inspectedCandle?Number(inspectedCandle.high)-Number(inspectedCandle.low):null;
  const candleBody=inspectedCandle?Math.abs(Number(inspectedCandle.close)-Number(inspectedCandle.open)):null;
  const upperWick=inspectedCandle?Number(inspectedCandle.high)-Math.max(Number(inspectedCandle.open),Number(inspectedCandle.close)):null;
  const lowerWick=inspectedCandle?Math.min(Number(inspectedCandle.open),Number(inspectedCandle.close))-Number(inspectedCandle.low):null;
  const candleDirection=inspectedCandle?(Number(inspectedCandle.close)>Number(inspectedCandle.open)?"BULLISH":Number(inspectedCandle.close)<Number(inspectedCandle.open)?"BEARISH":"DOJI"):"—";
  useEffect(()=>{
    let alive=true;
    async function loadDaily(){
      const headers=token?{Authorization:"Bearer "+token}:{};
      const query="?symbol="+encodeURIComponent(marketSymbol)+"&timeframe=D1";
      try {
        let response=await fetch(api+"/v1/market/exness/candles"+query.replace("timeframe="+encodeURIComponent(timeframe),"timeframe="+encodeURIComponent(timeframe==="MN1"?"MN":timeframe))+"&limit=500",{headers,cache:"no-store"});
        let body=await response.json();
        if(!response.ok) throw new Error(body.detail||"Daily candles unavailable");
        const primaryFresh=true;
        if(false){
          const fallback=await fetch(api+"/v1/market/external-candles"+query,{headers,cache:"no-store"});
          const fallbackBody=await fallback.json();
          if(fallback.ok && (fallbackBody.candles||[]).length) body=fallbackBody;
          else if(!(body.candles||[]).length) throw new Error(fallbackBody.detail||"Daily candles unavailable");
        }
        const crypto=isCryptoChartSymbol(symbol);
        const current=(body.candles||[]).map(x=>({timestamp:Number(x.timestamp??x.time),open:Number(x.open),high:Number(x.high),low:Number(x.low),close:Number(x.close)})).filter(x=>validChartCandle(x,crypto));
        if(alive)setDailyBars(current);
      } catch(e) { if(alive)setDailyBars([]); }
    }
    loadDaily();
    return()=>{alive=false;};
  },[api,token,symbol,previewOnly]);
  useEffect(()=>{
    let alive=true,timer=null;
    setBrokerQuote(null);
    onQuoteChange(null,"Waiting for a fresh Exness quote…");
    async function loadXmQuote(){
      try {
        const response=await fetch(api+"/v1/market/exness/quote?symbol="+encodeURIComponent(marketSymbol),{headers:{Authorization:"Bearer "+token},cache:"no-store"});
        const body=await response.json();
        if(!response.ok) throw new Error(body.detail||"Exness live quote unavailable");
        const bid=Number(body.bid),ask=Number(body.ask);
        if(!(bid>0&&ask>0&&ask>=bid)) throw new Error("Exness Bid/Ask quote is not valid");
        if(body.stale){
          const age=Number.isFinite(Number(body.age_seconds))?Math.round(Number(body.age_seconds))+"s":"unknown age";
          if(alive){setPriceStatus("Exness tick is stale ("+age+") · waiting for a fresh market price");onQuoteChange(null,"Exness tick is stale ("+age+"). Waiting for a fresh "+symbol+" market price.");}
          return;
        }
        const price=(bid+ask)/2, baseline=liveCandleRef.current?.close??barsRef.current[barsRef.current.length-1]?.close;
        if(isCryptoChartSymbol(symbol)&&Number.isFinite(baseline)&&baseline>0&&Math.abs(price-baseline)/baseline>0.25){
          if(alive){setPriceStatus("Rejected anomalous Exness crypto quote · waiting for a consistent tick");onQuoteChange(null,"Anomalous crypto quote rejected; waiting for a consistent tick.");}
          return;
        }
        if(alive){
          const fresh={...body,bid,ask,contract_size:0,received_at:Date.now()};
          // Avoid rerendering the chart when Exness repeats an unchanged quote.
          setBrokerQuote(current=>current&&current.bid===bid&&current.ask===ask?current:fresh);
          setPriceStatus("Live Exness ticks · candle updating");
          onQuoteChange(fresh,"");
        }
      } catch(e) {
        if(alive){
          setPriceStatus("Exness quote temporarily unavailable · retaining last valid price");
          onQuoteChange(null,e.message||"Exness quote unavailable.");
        }
      }
    }
    loadXmQuote();timer=setInterval(loadXmQuote,1500);
    return()=>{alive=false;if(timer)clearInterval(timer);};
  },[api,token,symbol,feedSymbol,onQuoteChange]);
  useEffect(()=>{
    let alive=true, timer=null;
    async function load(){
      const headers=token?{Authorization:"Bearer "+token}:{};
      const query="?symbol="+encodeURIComponent(marketSymbol)+"&timeframe="+encodeURIComponent(timeframe);
      try {
        let response=await fetch(api+"/v1/market/exness/candles"+query.replace("timeframe="+encodeURIComponent(timeframe),"timeframe="+encodeURIComponent(timeframe==="MN1"?"MN":timeframe))+"&limit=500",{headers,cache:"no-store"});
        let body=await response.json();
        if(!response.ok) throw new Error(body.detail||body.message||"Exness candle feed unavailable");
        let source=body.source||body.provider||"SiftingIO";
        const primaryFresh=body.received_at && (Date.now()-Date.parse(body.received_at))<=75000;
        const primaryUnavailable=!(body.candles||[]).length;
        if(false){
          const fallback=await fetch(api+"/v1/market/external-candles"+query,{headers,cache:"no-store"});
          const fallbackBody=await fallback.json();
          if(fallback.ok && (fallbackBody.candles||[]).length){
            body=fallbackBody; source=body.provider||"backup feed";
          } else if(!(body.candles||[]).length) {
            throw new Error(fallbackBody.detail||fallbackBody.message||"No backup market data is configured");
          } else {
            source="XM MT5 · stale feed";
          }
        }
        const crypto=isCryptoChartSymbol(symbol);
        const current=(body.candles||[]).map(x=>({timestamp:Number(x.timestamp??x.time),open:Number(x.open),high:Number(x.high),low:Number(x.low),close:Number(x.close),volume:Number(x.volume??x.tick_volume??0)})).filter(x=>validChartCandle(x,crypto));
        if(alive){
          setPivot(previewOnly?null:(body.pivot_points||null));
          setMarketAnalysis(previewOnly?null:(body.analysis||null));
          setBars(current);
          setBarsTimeframe(timeframe);
          setStatus(current.length?(previewOnly?"Basic market chart · "+source:"Live Exness chart · "+source):"No market candles returned yet");
        }
      } catch(e) { if(alive) setStatus("Exness chart unavailable · "+e.message); }
    }
    setBars([]);setBarsTimeframe(null);setStatus("Loading "+symbol+" candles from Exness…");
    load();
    return ()=>{alive=false;};
  },[api,token,symbol,feedSymbol,timeframe,previewOnly]);
  useEffect(()=>{
    autoFollowRef.current=true;
    setAutoFollow(true);
    let alive=true, ro=null, library=null, instance=null;
    const markChartInteraction=(event)=>{
      // Manual navigation remains in effect until the user explicitly taps Go live.
      if(event?.type==="pointermove"&&event.buttons===0)return;
      autoFollowRef.current=false;
      setAutoFollow(false);
      if(interactionTimerRef.current){clearTimeout(interactionTimerRef.current);interactionTimerRef.current=null;}
    };
    async function startChart(){
      try {
        renderedBarsTimeRef.current=null;
        library=await import("lightweight-charts");
        
        if(!alive || !host.current) return;
        instance=library.createChart(host.current,{
          width:host.current.clientWidth,
          height:host.current.clientHeight,
          layout:{background:{type:"solid",color:"rgba(8,15,27,0.58)"},textColor:chartPalette.text,fontFamily:"Inter, system-ui, sans-serif",attributionLogo:false},
          grid:{vertLines:{color:chartPalette.grid,visible:appearance.showGrid},horzLines:{color:chartPalette.grid,visible:appearance.showGrid}},
          crosshair:{mode:appearance.crosshair==="hidden"?library.CrosshairMode?.Hidden??2:appearance.crosshair==="magnet"?library.CrosshairMode?.Magnet??1:library.CrosshairMode?.Normal??0},
          rightPriceScale:{borderColor:chartPalette.border,scaleMargins:{top:0.08,bottom:0.22}},
          timeScale:{borderColor:chartPalette.border,timeVisible:true,secondsVisible:false},
          handleScroll:{mouseWheel:true,pressedMouseMove:true,horzTouchDrag:true,vertTouchDrag:true},
          handleScale:{mouseWheel:true,pinch:true,axisPressedMouseMove:{price:true,time:false},axisDoubleClickReset:true},
          localization:{locale:"en-US"}
        });
        const candles=instance.addSeries(library.CandlestickSeries,{
          upColor:appearance.up,downColor:appearance.down,borderUpColor:appearance.up,borderDownColor:appearance.down,
          wickUpColor:appearance.up,wickDownColor:appearance.down,priceLineVisible:false,lastValueVisible:false
        });
        const volume=instance.addSeries(library.HistogramSeries,{
          priceFormat:{type:"volume"},priceScaleId:"volume",lastValueVisible:false,priceLineVisible:false
        });
        volume.priceScale().applyOptions({scaleMargins:{top:0.82,bottom:0},visible:false});
        const lineSeries=instance.addSeries(library.LineSeries,{color:"#38bdf8",lineWidth:2,priceLineVisible:false,lastValueVisible:false,visible:false});
        const areaSeries=instance.addSeries(library.AreaSeries,{lineColor:"#38bdf8",topColor:"rgba(56,189,248,.28)",bottomColor:"rgba(56,189,248,.015)",lineWidth:2,priceLineVisible:false,lastValueVisible:false,visible:false});
        const barSeries=instance.addSeries(library.BarSeries,{upColor:"#22c55e",downColor:"#ef4444",openVisible:true,thinBars:false,priceLineVisible:false,lastValueVisible:false,visible:false});
        chart.current={instance,candles,volume,lineSeries,areaSeries,barSeries,LineSeries:library.LineSeries,BaselineSeries:library.BaselineSeries,lines:[],priceLines:[]};
        const chartHost=host.current;
        chartHost.addEventListener("wheel",markChartInteraction,{passive:true});
        chartHost.addEventListener("pointerdown",markChartInteraction,{passive:true});
        chartHost.addEventListener("pointermove",markChartInteraction,{passive:true});
        chartHost.addEventListener("touchstart",markChartInteraction,{passive:true});
        instance.subscribeClick(param=>{
          if(!param?.time)return;
          const candle=param.seriesData?.get(candles);
          if(candle){const candleTime=typeof param.time==="number"?param.time:Math.floor(Date.UTC(param.time.year,param.time.month-1,param.time.day)/1000);const timestamp=candleTime*1000;const sourceBars=barsRef.current;const sourceIndex=sourceBars.findIndex(k=>Math.floor(Number(k.timestamp)>1e12?Number(k.timestamp)/1000:Number(k.timestamp))===candleTime);const sourceBar=sourceIndex>=0?sourceBars[sourceIndex]:null;const previousBar=sourceIndex>0?sourceBars[sourceIndex-1]:null;setSelectedCandle({timestamp,open:Number(candle.open),high:Number(candle.high),low:Number(candle.low),close:Number(candle.close),volume:Number(sourceBar?.volume)||0,previousClose:previousBar?Number(previousBar.close):null});}
          if(drawingToolRef.current!=="cursor"&&param.point){const price=candles.coordinateToPrice(param.point.y),time=instance.timeScale().coordinateToTime(param.point.x);if(!Number.isFinite(price)||!time)return;const point={time,price};
            if(drawingToolRef.current==="horizontal"){const id=Date.now();setDrawings(items=>[...items,{id,type:"horizontal",price,color:"#fbbf24",visible:true,name:"Horizontal line"}]);setSelectedDrawingId(id);setDrawingTool("cursor");}
            else if(drawingToolRef.current==="channel"){if(!drawingDraftRef.current)setDrawingDraft({from:point});else if(!drawingDraftRef.current.to)setDrawingDraft({...drawingDraftRef.current,to:point});else{const {from,to}=drawingDraftRef.current;const ratio=to.time===from.time?0:(time-from.time)/(to.time-from.time);const basePrice=from.price+(to.price-from.price)*ratio;const offset=price-basePrice;const id=Date.now();setDrawings(items=>[...items,{id,type:"channel",from,to,offset,color:"#34d399",visible:true,name:"Parallel channel"}]);setSelectedDrawingId(id);setDrawingDraft(null);setDrawingTool("cursor");}}
            else if(["trend","fibonacci"].includes(drawingToolRef.current)){if(!drawingDraftRef.current)setDrawingDraft(point);else{const id=Date.now();setDrawings(items=>[...items,{id,type:drawingToolRef.current,from:drawingDraftRef.current,to:point,color:drawingToolRef.current==="fibonacci"?"#fbbf24":"#38bdf8",visible:true,name:drawingToolRef.current==="fibonacci"?"Fibonacci retracement":"Trend line"}]);setSelectedDrawingId(id);setDrawingDraft(null);setDrawingTool("cursor");}}
            else if(drawingToolRef.current==="measure"){if(!drawingDraftRef.current){setDrawingDraft(point);setMeasurement(null);}else{const diff=price-drawingDraftRef.current.price;setMeasurement({difference:diff,percent:drawingDraftRef.current.price?diff/drawingDraftRef.current.price*100:0});setDrawingDraft(null);setDrawingTool("cursor");}}
          }
        });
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
      if(interactionTimerRef.current)clearTimeout(interactionTimerRef.current);
      if(host.current){
        host.current.removeEventListener("wheel",markChartInteraction);
        host.current.removeEventListener("pointerdown",markChartInteraction);
        host.current.removeEventListener("pointermove",markChartInteraction);
        host.current.removeEventListener("touchstart",markChartInteraction);
      }
      if(instance)instance.remove();
      chart.current=null;
      setChartReady(false);
    };
  },[symbol,timeframe,previewOnly]);
  useEffect(()=>{
    const state=chart.current;
    if(!state)return;
    state.instance.applyOptions({
      layout:{background:{type:"solid",color:chartPalette.background},textColor:chartPalette.text},
      grid:{vertLines:{color:chartPalette.grid,visible:appearance.showGrid},horzLines:{color:chartPalette.grid,visible:appearance.showGrid}},
      rightPriceScale:{borderColor:chartPalette.border},
      timeScale:{borderColor:chartPalette.border}
    });
    state.candles.applyOptions({upColor:appearance.up,downColor:appearance.down,borderUpColor:appearance.up,borderDownColor:appearance.down,wickUpColor:appearance.up,wickDownColor:appearance.down});
  },[chartType,chartReady,appearance,chartPalette.background,chartPalette.text,chartPalette.grid,chartPalette.border]);
  useEffect(()=>{
    const state=chart.current;
    if(!state)return;
    const {instance,candles,volume,lineSeries,areaSeries,barSeries,LineSeries}=state;
    const visibleRange=instance.timeScale().getVisibleLogicalRange();
    const priceScale=candles.priceScale();
    const visiblePriceRange=priceScale.getVisibleRange?.();
    const preservePriceRange=!autoFollowRef.current&&visiblePriceRange&&Number.isFinite(visiblePriceRange.from)&&Number.isFinite(visiblePriceRange.to)&&visiblePriceRange.to>visiblePriceRange.from;
    // Keep the chart pinned to the newest/live candle on first load and refresh.
    // If the user has deliberately panned back through history, preserve that view.
    const followLatest=autoFollowRef.current;
    volume.applyOptions({visible:overlays.volume});
    const toTime=value=>Math.floor(Number(value)>1e12?Number(value)/1000:Number(value));
    const data=bars.map(k=>({time:toTime(k.timestamp),open:k.open,high:k.high,low:k.low,close:k.close}))
      .filter(k=>[k.time,k.open,k.high,k.low,k.close].every(Number.isFinite))
      .sort((a,b)=>a.time-b.time);
    const closeData=data.map(k=>({time:k.time,value:k.close}));
    const volumeData=bars.map(k=>({time:toTime(k.timestamp),value:Math.max(0,Number(k.volume)||0),color:k.close>=k.open?"rgba(34,197,94,0.42)":"rgba(239,68,68,0.42)"})).filter(k=>Number.isFinite(k.time)).sort((a,b)=>a.time-b.time);
    if(renderedBarsTimeRef.current===null){
      if(data.length){
        candles.setData(data);lineSeries.setData(closeData);areaSeries.setData(closeData);barSeries.setData(data);volume.setData(volumeData);
        renderedBarsTimeRef.current=data[data.length-1].time;
      }
    }else{
      for(let i=0;i<data.length;i++){
        const point=data[i];
        if(point.time<=renderedBarsTimeRef.current)continue;
        // A live tick owns the active candle. Do not replace it with a slower
        // historical snapshot during the periodic refresh.
        if(liveCandleRef.current&&point.time<=liveCandleRef.current.time){
          renderedBarsTimeRef.current=point.time;
          continue;
        }
        candles.update(point);lineSeries.update({time:point.time,value:point.close});areaSeries.update({time:point.time,value:point.close});barSeries.update(point);
        const vol=volumeData.find(item=>item.time===point.time);
        if(vol)volume.update(vol);
        renderedBarsTimeRef.current=point.time;
      }
    }
    candles.applyOptions({visible:chartType==="candles"});lineSeries.applyOptions({visible:chartType==="line"});areaSeries.applyOptions({visible:chartType==="area"});barSeries.applyOptions({visible:chartType==="bars"});
    state.lines.forEach(line=>{try{instance.removeSeries(line);}catch(e){}});
    state.lines=[];
    state.priceLines.forEach(item=>{try{item.series.removePriceLine(item.line);}catch(e){}});
    state.priceLines=[];
    const addLine=(points,color,width=1,style=0)=>{
      if(!points.length)return;
      const line=instance.addSeries(LineSeries,{color,lineWidth:width,lineStyle:style,priceLineVisible:false,lastValueVisible:false,crosshairMarkerVisible:false});
      line.setData(points);
      state.lines.push(line);
    };
    const priceLineSeries=chartType==="line"?lineSeries:chartType==="area"?areaSeries:chartType==="bars"?barSeries:candles;
    const addPrice=(price,title,color,style=2,width=1,axisLabelVisible=true)=>{
      if(!Number.isFinite(Number(price)))return;
      state.priceLines.push({series:priceLineSeries,line:priceLineSeries.createPriceLine({price:Number(price),title,lineColor:color,lineStyle:style,lineWidth:width,axisLabelVisible})});
    };
    if(data.length){
      const ema=(period)=>{
        let value=null;
        return data.map((k,i)=>{value=value===null?k.close:(k.close*(2/(period+1))+value*(1-2/(period+1)));return {time:k.time,value};});
      };
      // Dedicated, non-repeating palette for each moving-average / trend indicator.
      if(overlays.ema9)addLine(ema(9),indicatorSettings.emaColor,2,0);
      const sma=period=>data.map((k,i)=>({time:k.time,value:i+1<period?null:data.slice(i-period+1,i+1).reduce((sum,x)=>sum+x.close,0)/period})).filter(x=>x.value!==null);
      if(overlays.ma9)addLine(sma(9),indicatorSettings.maColor,2,2);
      if(overlays.bollinger){const period=20,mid=[],upper=[],lower=[];for(let i=period-1;i<data.length;i++){const w=data.slice(i-period+1,i+1),mean=w.reduce((a,k)=>a+k.close,0)/period,sd=Math.sqrt(w.reduce((a,k)=>a+Math.pow(k.close-mean,2),0)/period);mid.push({time:data[i].time,value:mean});upper.push({time:data[i].time,value:mean+2*sd});lower.push({time:data[i].time,value:mean-2*sd});}addLine(mid,indicatorSettings.bollingerColor,1,2);addLine(upper,indicatorSettings.bollingerColor+"cc",1,3);addLine(lower,indicatorSettings.bollingerColor+"cc",1,3);}
      if(overlays.vwap){let pv=0,vol=0;const points=[];data.forEach((k,i)=>{const v=Math.max(0,Number(bars[i]?.volume)||0),typical=(k.high+k.low+k.close)/3;pv+=typical*(v||1);vol+=(v||1);points.push({time:k.time,value:pv/vol});});addLine(points,indicatorSettings.vwapColor,2,0);}
      if(overlays.pivots && pivot){
        const pivotColors={pp:indicatorSettings.pivotPPColor,r1:indicatorSettings.pivotRColor,r2:indicatorSettings.pivotRColor,r3:indicatorSettings.pivotRColor,s1:indicatorSettings.pivotSColor,s2:indicatorSettings.pivotSColor,s3:indicatorSettings.pivotSColor};
        Object.entries(pivot).forEach(([key,value])=>addPrice(value,"PPS "+key.toUpperCase(),pivotColors[key.toLowerCase()]||"#cbd5e1",key==="pp"?0:1,key==="pp"?2:1,false));
      }
      const daily=dailyBars.length?dailyBars[dailyBars.length-1]:null;
      if(overlays.daily && daily){
        // Distinct hues and dash patterns; hide axis tags to avoid collisions.
        addPrice(daily.open,"D-O",indicatorSettings.dailyOpenColor,1,2,false);
        addPrice(daily.high,"D-H",indicatorSettings.dailyHighColor,2,2,false);
        addPrice(daily.low,"D-L",indicatorSettings.dailyLowColor,3,2,false);
        addPrice(daily.close,"D-C",indicatorSettings.dailyCloseColor,0,2,false);
      }
      if(!previewOnly && overlays.liquidity){
        detectLiquidityZones(bars).filter(zone=>!zone.swept).forEach(zone=>{
          const color=zone.type==="BSL"?"#22c55e":"#f472b6";
          const precision=symbol.includes("JPY")?3:(symbol.includes("BTC")||symbol.includes("ETH")?2:5);
          const priceLabel=Number(zone.price).toLocaleString(undefined,{minimumFractionDigits:precision,maximumFractionDigits:precision});
          const sideLabel=zone.type==="BSL"?"BUY-SIDE":"SELL-SIDE";
          const label="PENDING "+sideLabel+" · "+zone.name+" · "+priceLabel;
          // Only untouched liquidity remains on the chart, with its exact pending price.
          addPrice(zone.price,label,color,3,2,false);
        });
      }
      if(!previewOnly && overlays.tradeLevels){
        const signalPlan=marketAnalysis?.signal_plan;
        if(signalPlan){
          addPrice(Number(signalPlan.entry_reference),"SIGNAL ENTRY","#38bdf8",0,2,false);
          addPrice(Number(signalPlan.stop_loss_reference),"SIGNAL STOP","#fb7185",2,2,false);
          addPrice(Number(signalPlan.take_profit_reference),"SIGNAL TARGET","#34d399",2,2,false);
        }
      }
      if(overlays.fib){
        const recent=bars.slice(-80),hi=Math.max(...recent.map(x=>x.high)),lo=Math.min(...recent.map(x=>x.low)),span=hi-lo;
        [0.236,0.382,0.5,0.618,1].forEach((ratio,i)=>addPrice(hi-span*ratio,"FIB "+[23.6,38.2,50,61.8,100][i]+"%","#94a3b8",3,1,false));
      }
      if(overlays.fvg && state.BaselineSeries){
        // Draw each active three-candle imbalance as a filled band from its formation candle to the latest candle.
        const start=Math.max(2,bars.length-120), lastBar=bars[bars.length-1];
        const lastTime=toTime(lastBar.timestamp);
        let shown=0;
        for(let i=start;i<bars.length-1 && shown<20;i++){
          const first=bars[i-2], third=bars[i];
          let lower=null, upper=null, bullish=false;
          if(third.low>first.high){lower=first.high;upper=third.low;bullish=true;}
          else if(third.high<first.low){lower=third.high;upper=first.low;}
          if(lower===null || !(upper>lower))continue;
          // Keep only gaps that have not been completely traversed by later candles.
          const later=bars.slice(i+1);
          const filled=bullish
            ? later.some(k=>k.low<=lower)
            : later.some(k=>k.high>=upper);
          if(filled)continue;
          const zone=instance.addSeries(state.BaselineSeries,{
            baseValue:{type:"price",price:lower},
            topLineColor:bullish?indicatorSettings.fvgBullColor:indicatorSettings.fvgBearColor,
            topFillColor1:bullish?indicatorSettings.fvgBullColor+"3d":indicatorSettings.fvgBearColor+"3d",
            topFillColor2:bullish?indicatorSettings.fvgBullColor+"1f":indicatorSettings.fvgBearColor+"1f",
            bottomLineColor:"rgba(0,0,0,0)",
            bottomFillColor1:"rgba(0,0,0,0)",
            bottomFillColor2:"rgba(0,0,0,0)",
            lineWidth:1,
            priceLineVisible:false,
            lastValueVisible:false,
            crosshairMarkerVisible:false
          });
          zone.setData([
            {time:toTime(third.timestamp),value:upper},
            {time:lastTime,value:upper}
          ]);
          state.lines.push(zone);
          shown++;
        }
      }
      if(overlays.sr && barsTimeframe===timeframe){
        const precision=symbol.includes("JPY")?3:(symbol.includes("BTC")||symbol.includes("ETH")?2:5);
        if(Number.isFinite(supportResistance.support)){
          const price=supportResistance.support.toFixed(precision);
          addPrice(supportResistance.support,"",indicatorSettings.supportColor,0,2,false);
        }
        if(Number.isFinite(supportResistance.resistance)){
          const price=supportResistance.resistance.toFixed(precision);
          addPrice(supportResistance.resistance,"",indicatorSettings.resistanceColor,0,2,false);
        }
      }
      drawings.forEach(d=>{if(d.visible===false)return;const color=d.color||"#fbbf24";if(d.type==="horizontal")addPrice(d.price,d.name||"HORIZONTAL LINE",color,0,2,true);if(d.type==="trend"&&d.from&&d.to){const line=instance.addSeries(LineSeries,{color,lineWidth:2,lineStyle:0,priceLineVisible:false,lastValueVisible:false,crosshairMarkerVisible:false});line.setData([{time:d.from.time,value:d.from.price},{time:d.to.time,value:d.to.price}].sort((a,b)=>a.time-b.time));state.lines.push(line);}if(d.type==="fibonacci"&&d.from&&d.to){const low=Math.min(Number(d.from.price),Number(d.to.price)),high=Math.max(Number(d.from.price),Number(d.to.price)),range=high-low;[0,.236,.382,.5,.618,.786,1].forEach((ratio,index)=>addPrice(low+range*ratio,(d.name||"FIB")+" "+(ratio*100).toFixed(1)+"%",color,index===0||index===6?0:2,index===0||index===6?2:1,false));}if(d.type==="channel"&&d.from&&d.to&&Number.isFinite(Number(d.offset))){const points=[{time:d.from.time,value:Number(d.from.price)},{time:d.to.time,value:Number(d.to.price)}].sort((a,b)=>a.time-b.time);addLine(points,color,2,0);addLine(points.map(p=>({...p,value:p.value+Number(d.offset)})),color,2,0);}});
      const addPeriodLevels=(kind,rows)=>{
        if(rows.length<3)return;
        const keyFor=d=>kind==="weekly"?(()=>{const day=(d.getUTCDay()+6)%7;return Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate()-day);})():Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),1);
        const groups=new Map();
        rows.forEach(k=>{const d=new Date(k.timestamp*1000),key=keyFor(d),g=groups.get(key)||{high:-Infinity,low:Infinity,close:k.close};g.high=Math.max(g.high,k.high);g.low=Math.min(g.low,k.low);g.close=k.close;groups.set(key,g);});
        const completed=[...groups.values()];const prev=completed[completed.length-2];
        if(prev){const prefix=kind==="weekly"?"PW":"PM";addPrice(prev.high,prefix+" HIGH",kind==="weekly"?"#c084fc":"#f472b6",2,1,false);addPrice(prev.low,prefix+" LOW",kind==="weekly"?"#c084fc":"#f472b6",2,1,false);addPrice(prev.close,prefix+" CLOSE",kind==="weekly"?"#c084fc":"#f472b6",0,1,false);}
      };
      if(overlays.weekly)addPeriodLevels("weekly",dailyBars);
      if(overlays.monthly)addPeriodLevels("monthly",dailyBars);
      if(followLatest||!visibleRange){
        if(!visibleRange)instance.timeScale().fitContent();
        instance.timeScale().scrollToRealTime();
      }else{
        instance.timeScale().setVisibleLogicalRange(visibleRange);
      }
      // Indicator/price-line refreshes must not reset a manually selected price window.
      if(preservePriceRange){
        priceScale.setAutoScale(false);
        priceScale.setVisibleRange(visiblePriceRange);
      }
    }
  },[bars,barsTimeframe,supportResistance,dailyBars,pivot,timeframe,symbol,marketAnalysis,previewOnly,chartReady,overlays,autoFollow,chartType,drawings,indicatorSettings]);
  useEffect(()=>{liveCandleRef.current=null;},[symbol,feedSymbol,timeframe]);
  useEffect(()=>()=>{ 
    liveQuotePriceLines.current.forEach(item=>{try{item.series.removePriceLine(item.line);}catch(e){}});
    liveQuotePriceLines.current=[];
  },[symbol,chartReady,chartType]);
  useEffect(()=>{
    const state=chart.current;
    const bid=Number(brokerQuote?.bid),ask=Number(brokerQuote?.ask);
    if(!state||!(bid>0&&ask>=bid))return;
    const priceSeries=chartType==="line"?state.lineSeries:chartType==="area"?state.areaSeries:chartType==="bars"?state.barSeries:state.candles;
    const updateLine=(title,price,color)=>{
      const existing=liveQuotePriceLines.current.find(item=>item.title===title&&item.series===priceSeries);
      if(existing){existing.line.applyOptions({price});return;}
      const line=priceSeries.createPriceLine({price,title,color,lineColor:color,axisLabelColor:color,lineStyle:0,lineWidth:2,axisLabelVisible:true});
      liveQuotePriceLines.current=liveQuotePriceLines.current.filter(item=>item.title!==title);
      liveQuotePriceLines.current.push({series:priceSeries,title,line});
    };
    updateLine("BID",bid,"#ef4444");
    updateLine("ASK",ask,"#3b82f6");
  },[brokerQuote,symbol,chartReady,chartType]);
  useEffect(()=>{
    const state=chart.current;
    if(!state||!brokerQuote)return;
    const bid=Number(brokerQuote.bid),ask=Number(brokerQuote.ask);
    const price=(bid+ask)/2;
    if(!(price>0&&Number.isFinite(price)))return;
    const durations={M1:60,M5:300,M15:900,M30:1800,H1:3600,H4:14400,D1:86400,W1:604800};
    // Use the local receipt clock for the active candle bucket. Exness provider
    // tick timestamps can be delayed or use a different clock basis; using them
    // can leave the live tick plotted in an earlier candle on every instrument.
    const now=Math.floor(Date.now()/1000);
    let bucket;
    if(timeframe==="MN1"){
      const d=new Date(now*1000);bucket=Math.floor(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),1)/1000);
    }else if(timeframe==="W1"){
      const d=new Date(now*1000);const day=(d.getUTCDay()+6)%7;bucket=Math.floor(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate()-day)/1000);
    }else{
      const seconds=durations[timeframe]||60;bucket=Math.floor(now/seconds)*seconds;
    }
    const last=bars.length?bars[bars.length-1]:null;
    const baseline=liveCandleRef.current?.close??last?.close;
    if(isCryptoChartSymbol(symbol)&&Number.isFinite(baseline)&&baseline>0&&Math.abs(price-baseline)/baseline>0.25){
      setBrokerQuote(null);
      setPriceStatus("Rejected anomalous Exness crypto tick · waiting for a consistent quote");
      return;
    }
    const lastTime=last?Math.floor(Number(last.timestamp)>1e12?Number(last.timestamp)/1000:Number(last.timestamp)):0;
    if(lastTime&&bucket<lastTime)return;
    let candle=liveCandleRef.current;
    if(!candle||candle.time!==bucket){
      if(last&&lastTime===bucket){
        candle={time:bucket,open:last.open,high:Math.max(last.high,price),low:Math.min(last.low,price),close:price};
      }else{
        candle={time:bucket,open:price,high:price,low:price,close:price};
      }
      liveCandleRef.current=candle;
    }else{
      candle={...candle,high:Math.max(candle.high,price),low:Math.min(candle.low,price),close:price};
      liveCandleRef.current=candle;
    }
    setLiveCandle(candle);
    try{
      state.candles.update(candle);state.lineSeries.update({time:bucket,value:price});state.areaSeries.update({time:bucket,value:price});state.barSeries.update(candle);
      if(state.volume)state.volume.update({time:bucket,value:0,color:candle.close>=candle.open?"rgba(34,197,94,0.42)":"rgba(239,68,68,0.42)"});
      setLivePrice(price);
      setPriceUpdatedAt(brokerQuote.updated_at||new Date().toISOString());
      setPriceStatus("Live Exness ticks · candle updating");
    }catch(error){console.warn("Exness live candle update skipped",error);}
  },[brokerQuote,bars,timeframe,chartReady]);
  useEffect(()=>{if(!chart.current)return;chart.current.instance.applyOptions({rightPriceScale:{mode:({normal:0,log:1,percentage:2,indexed:3})[scaleMode]??0}});},[scaleMode,chartReady]);
  if(previewOnly)return <div style={{display:"grid",gap:8}}>
    <div style={{display:"grid",gridTemplateColumns:"repeat(3,minmax(0,1fr))",gap:isMobile?5:8,background:"#111827",padding:isMobile?7:10,border:"1px solid #263244",borderRadius:10}}>
      <div style={{background:"#0b1220",padding:9,borderRadius:8}}><small style={{display:"block",color:"#94a3b8",fontSize:10}}>EXNESS BID · LIVE</small><b style={{fontSize:isMobile?12:16,color:"#fb7185",overflowWrap:"anywhere"}}>{brokerQuote?brokerQuote.bid.toFixed(pricePrecision):"—"}</b></div>
      <div style={{background:"#0b1220",padding:9,borderRadius:8}}><small style={{display:"block",color:"#94a3b8",fontSize:10}}>EXNESS ASK · LIVE</small><b style={{fontSize:isMobile?12:16,color:"#34d399",overflowWrap:"anywhere"}}>{brokerQuote?brokerQuote.ask.toFixed(pricePrecision):"—"}</b></div>
      <div style={{background:"#0b1220",padding:9,borderRadius:8}}><small style={{display:"block",color:"#94a3b8",fontSize:10}}>EXNESS SPREAD</small><b style={{fontSize:isMobile?12:16,color:"#facc15",overflowWrap:"anywhere"}}>{brokerQuote?(brokerQuote.ask-brokerQuote.bid).toFixed(pricePrecision):"—"}</b></div>
      <div style={{gridColumn:"1 / -1",fontSize:10,color:"#94a3b8"}}>{brokerQuote?"Exness live quote · updates every 3 seconds":"Quote currently unavailable · market may be closed or this symbol feed may not be enabled."}</div>
    </div>
    <div style={{position:"relative",height:390,minHeight:320,width:"100%",backgroundColor:chartPalette.background,backgroundImage:"none",backgroundSize:"cover",backgroundPosition:"center",border:"1px solid "+chartPalette.border,borderRadius:12,overflow:"hidden"}}><div style={{position:"absolute",inset:0}} ref={host}/>
      <svg aria-label="Saved freehand chart drawings" style={{position:"absolute",inset:0,width:"100%",height:"100%",zIndex:4,pointerEvents:drawingTool==="freehand"?"auto":"none",touchAction:"none",overflow:"visible"}} onPointerDown={event=>{if(drawingTool!=="freehand")return;const state=chart.current;if(!state?.candles)return;const rect=event.currentTarget.getBoundingClientRect();const x=event.clientX-rect.left,y=event.clientY-rect.top;const time=state.instance.timeScale().coordinateToTime(x),price=state.candles.coordinateToPrice(y);if(!time||!Number.isFinite(price))return;event.preventDefault();event.currentTarget.setPointerCapture(event.pointerId);freehandPointerRef.current=event.pointerId;setDrawingDraft({type:"freehand",points:[{time,price}],color:freehandColor});}} onPointerMove={event=>{if(freehandPointerRef.current!==event.pointerId)return;const state=chart.current;if(!state?.candles)return;const rect=event.currentTarget.getBoundingClientRect();const time=state.instance.timeScale().coordinateToTime(event.clientX-rect.left),price=state.candles.coordinateToPrice(event.clientY-rect.top);if(!time||!Number.isFinite(price))return;setDrawingDraft(current=>current?.type==="freehand"?{...current,points:[...current.points,{time,price}]}:current);}} onPointerUp={event=>{if(freehandPointerRef.current!==event.pointerId)return;freehandPointerRef.current=null;const completed=drawingDraftRef.current;if(completed?.type==="freehand"&&completed.points.length>1){const id=Date.now();setDrawings(items=>[...items,{id,type:"freehand",points:completed.points,color:completed.color,visible:true,name:"Freehand drawing"}]);setSelectedDrawingId(id);}setDrawingDraft(null);}} onPointerCancel={()=>{freehandPointerRef.current=null;setDrawingDraft(null);}}>
        {[...drawings.filter(item=>item.type==="freehand"&&item.visible!==false),...(drawingDraft?.type==="freehand"?[{...drawingDraft,id:"draft"}]:[])].map(item=>{const coords=(item.points||[]).map(point=>({x:chart.current?.instance.timeScale().timeToCoordinate(point.time),y:chart.current?.candles.priceToCoordinate(point.price)})).filter(point=>Number.isFinite(point.x)&&Number.isFinite(point.y));if(coords.length<2)return null;return <polyline key={item.id} points={coords.map(point=>point.x+","+point.y).join(" ")} fill="none" stroke={item.color||"#fbbf24"} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>;})}
      </svg><DxbChartBrand/></div>
    <div style={{fontSize:10,color:"#64748b",textAlign:"right"}}>Charting technology by <a href="https://www.tradingview.com/" target="_blank" rel="noopener noreferrer" style={{color:"#94a3b8",textDecoration:"underline"}}>TradingView</a></div>
    <div style={{fontSize:11,color:"#94a3b8"}}>{status} · Basic candlestick view. Advanced tools are available with an active subscription.</div>
  </div>;
  return <div className={expanded?"dxb-chart-workspace dxb-chart-expanded":"dxb-chart-workspace"} style={expanded?{position:"fixed",inset:0,zIndex:9999,display:"grid",gridTemplateRows:"auto auto 1fr",gap:10,padding:12,background:"#070d18",overflowY:"auto"}:{display:"flex",flexDirection:"column",gap:10,minWidth:0}}>
    <div className="dxb-chart-toolbar" style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap",background:"#0b1422",border:"1px solid #24364b",borderRadius:12,padding:10,minWidth:0,boxShadow:"0 8px 22px rgba(0,0,0,.18)"}}>
      <div style={{position:"relative",display:"flex",alignItems:"center",gap:7,color:"#cbd5e1",fontSize:11,fontWeight:800,flex:"1 1 230px",minWidth:0}}>
        <span>SYMBOL</span>
        <button type="button" aria-label="Choose chart instrument" aria-haspopup="dialog" aria-expanded={instrumentPickerOpen} onClick={()=>{setInstrumentPickerOpen(value=>!value);setInstrumentPickerSearch("");}} style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,minWidth:0,flex:1,background:"#0b1220",color:"#f8fafc",border:"1px solid #475569",borderRadius:7,padding:"9px 11px",fontSize:13,fontWeight:800,cursor:"pointer",textAlign:"left"}}>
          <span style={{overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{symbol} <span style={{fontSize:10,color:"#94a3b8",fontWeight:600}}>{instruments.find(item=>item.symbol===symbol)?.category||"Market"}</span></span><span aria-hidden="true">⌄</span>
        </button>
        {instrumentPickerOpen&&<div role="dialog" aria-label="Select chart instrument" style={{position:"absolute",top:"calc(100% + 8px)",left:0,zIndex:1000,width:"min( min(92vw, 520px), calc(100vw - 28px))",maxHeight:"min(72vh,620px)",overflow:"hidden",display:"grid",gridTemplateRows:"auto auto 1fr",background:"#0b1422",border:"1px solid #3b526b",borderRadius:12,boxShadow:"0 18px 50px rgba(0,0,0,.55)",padding:10,gap:9}}>
          <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:8}}><b style={{fontSize:12,color:"#e2e8f0"}}>ALL SUPPORTED INSTRUMENTS <span style={{color:"#7dd3fc"}}>({instruments.length})</span></b><button type="button" onClick={()=>setInstrumentPickerOpen(false)} aria-label="Close instrument selector" style={{background:"#172437",border:"1px solid #34465d",color:"#cbd5e1",borderRadius:6,padding:"5px 9px"}}>✕</button></div>
          <div style={{display:"grid",gap:8}}>
            <input autoFocus aria-label="Search instruments" value={instrumentPickerSearch} onChange={event=>setInstrumentPickerSearch(event.target.value)} placeholder="Search symbol or instrument name…" style={{width:"100%",boxSizing:"border-box",background:"#07101d",color:"#f8fafc",border:"1px solid #38506a",borderRadius:8,padding:"10px 11px",fontSize:13,outline:"none"}}/>
            <div style={{display:"flex",gap:6,overflowX:"auto",paddingBottom:2}}>{instrumentPickerCategories.map(category=><button key={category} type="button" aria-pressed={instrumentPickerCategory===category} onClick={()=>setInstrumentPickerCategory(category)} style={{flex:"0 0 auto",whiteSpace:"nowrap",border:"1px solid "+(instrumentPickerCategory===category?"#0ea5e9":"#34465d"),background:instrumentPickerCategory===category?"#123047":"#101d2d",color:instrumentPickerCategory===category?"#bae6fd":"#aebdce",borderRadius:7,padding:"7px 9px",fontSize:10,fontWeight:800}}>{category}</button>)}</div>
          </div>
          <div style={{overflowY:"auto",minHeight:100,display:"grid",alignContent:"start",gap:10}}>
            {instrumentPickerItems.length?instrumentPickerItems.map(group=><section key={group.category} style={{display:"grid",gap:6}}><div style={{fontSize:10,color:"#7dd3fc",fontWeight:900,letterSpacing:.8}}>{group.category.toUpperCase()} · {group.items.length}</div><div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(118px,1fr))",gap:6}}>{group.items.map(item=><button key={item.symbol} type="button" onClick={()=>{onSymbolChange(item.symbol);setInstrumentPickerOpen(false);setInstrumentPickerSearch("");}} style={{display:"grid",gap:3,minWidth:0,textAlign:"left",background:item.symbol===symbol?"#123b4b":"#101d2d",color:item.symbol===symbol?"#7dd3fc":"#e2e8f0",border:"1px solid "+(item.symbol===symbol?"#0e7490":"#2b4057"),borderRadius:8,padding:"9px 10px",cursor:"pointer"}}><b style={{fontSize:12,overflowWrap:"anywhere"}}>{item.symbol}</b>{item.display_name&&item.display_name!==item.symbol&&<span style={{fontSize:9,color:"#94a3b8",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{item.display_name}</span>}</button>)}</div></section>):<div style={{padding:16,textAlign:"center",fontSize:12,color:"#94a3b8"}}>No supported instruments match this search.</div>}
          </div>
        </div>}
      </div>
      {appearanceOpen&&<section aria-label="Chart appearance settings" style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(145px,1fr))",gap:9,padding:12,margin:"0 0 10px",width:"100%",flex:"1 0 100%",boxSizing:"border-box",border:"1px solid #334155",borderRadius:10,background:"#0b1422"}}>
        <div style={{gridColumn:"1 / -1",display:"flex",alignItems:"center",justifyContent:"space-between",gap:8}}><b style={{fontSize:10,color:"#cbd5e1",letterSpacing:.8}}>CHART APPEARANCE · SAVED ON THIS DEVICE</b><button type="button" onClick={()=>setAppearance({theme:"auto",background:"",text:"",grid:"",border:"",up:"#22c55e",down:"#ef4444",showGrid:true,crosshair:"normal"})} style={{background:"#172437",color:"#cbd5e1",border:"1px solid #475569",borderRadius:6,padding:"6px 8px",fontSize:10}}>Reset</button></div>
        <label style={{display:"grid",gap:4,fontSize:10,color:"#aebdce"}}>Theme<select value={appearance.theme} onChange={e=>setAppearance(v=>({...v,theme:e.target.value}))} style={{padding:7,borderRadius:6,background:"#08111f",color:"#e2e8f0",border:"1px solid #34465d"}}><option value="auto">Automatic by chart type</option><option value="light">Light</option><option value="dark">Dark</option></select></label>
        {["background","text","grid","border","up","down"].map(key=><label key={key} style={{display:"grid",gap:4,fontSize:10,color:"#aebdce"}}>{({background:"Background",text:"Text",grid:"Grid",border:"Scale borders",up:"Bull candle",down:"Bear candle"})[key]}<input type="color" value={appearance[key]||chartPalette[key]} onChange={e=>setAppearance(v=>({...v,[key]:e.target.value}))} style={{width:"100%",height:34,padding:3,borderRadius:6,border:"1px solid #34465d",background:"#08111f"}}/></label>)}
        <label style={{display:"flex",alignItems:"center",gap:7,fontSize:10,color:"#cbd5e1"}}><input type="checkbox" checked={appearance.showGrid} onChange={e=>setAppearance(v=>({...v,showGrid:e.target.checked}))}/> Show grid lines</label>
        <label style={{display:"grid",gap:4,fontSize:10,color:"#aebdce"}}>Crosshair<select value={appearance.crosshair} onChange={e=>setAppearance(v=>({...v,crosshair:e.target.value}))} style={{padding:7,borderRadius:6,background:"#08111f",color:"#e2e8f0",border:"1px solid #34465d"}}><option value="normal">Normal</option><option value="magnet">Magnet</option><option value="hidden">Hidden</option></select></label>
      </section>}
      <div aria-label="Chart timeframe" style={{display:"flex",alignItems:"center",gap:4,overflowX:"auto",maxWidth:"100%",flex:"2 1 360px",padding:"2px 0",WebkitOverflowScrolling:"touch"}}>
        {Object.keys(PERIODS).map(period=><button key={period} type="button" aria-pressed={timeframe===period} onClick={()=>onTimeframeChange?.(period)} style={{flex:"0 0 auto",minWidth:39,minHeight:38,padding:"7px 9px",borderRadius:6,border:"1px solid "+(timeframe===period?"#38bdf8":"#334155"),background:timeframe===period?"#123047":"#0b1220",color:timeframe===period?"#7dd3fc":"#cbd5e1",fontSize:11,fontWeight:800,cursor:"pointer"}}>{period}</button>)}
      </div>
      <label style={{display:"flex",alignItems:"center",gap:5,fontSize:10,color:"#94a3b8"}}>STYLE<select aria-label="Chart style" value={chartType} onChange={e=>setChartType(e.target.value)} style={{background:"#0b1220",color:"#e2e8f0",border:"1px solid #475569",borderRadius:6,padding:"8px"}}><option value="candles">Candles</option><option value="bars">OHLC bars</option><option value="line">Line</option><option value="area">Area</option></select></label>
      <button type="button" onClick={()=>setAppearanceOpen(value=>!value)} aria-expanded={appearanceOpen} style={{background:appearanceOpen?"#123047":"#0b1220",color:"#cbd5e1",border:"1px solid #475569",borderRadius:6,padding:"8px 10px",fontSize:10,fontWeight:800}}>APPEARANCE</button>
      <label style={{display:"flex",alignItems:"center",gap:5,fontSize:10,color:"#94a3b8"}}>SCALE<select aria-label="Price scale mode" value={scaleMode} onChange={e=>setScaleMode(e.target.value)} style={{background:"#0b1220",color:"#e2e8f0",border:"1px solid #475569",borderRadius:6,padding:"8px"}}><option value="normal">Normal</option><option value="log">Log</option><option value="percentage">%</option><option value="indexed">Indexed 100</option></select></label>
      <span aria-live="polite" style={{fontSize:10,fontWeight:800,color:"#7dd3fc",padding:"6px 8px",border:"1px solid "+chartPalette.border,borderRadius:6,whiteSpace:"nowrap"}}>{"DXB · TERMINAL"}</span>
      <button type="button" onClick={()=>setExpanded(value=>!value)} aria-label={expanded?"Exit expanded chart view":"Expand chart"} style={{background:"#1e293b",color:"#f8fafc",border:"1px solid #475569",borderRadius:7,padding:"9px 12px",minHeight:38,fontSize:12,fontWeight:700,cursor:"pointer",flex:"0 0 auto"}}>{expanded?"✕ Exit":"⛶ Expand"}</button>
      <button type="button" onClick={()=>{autoFollowRef.current=true;setAutoFollow(true);if(interactionTimerRef.current){clearTimeout(interactionTimerRef.current);interactionTimerRef.current=null;}chart.current?.candles.priceScale().setAutoScale(true);chart.current?.instance.timeScale().scrollToRealTime();}} aria-pressed={autoFollow} style={{background:autoFollow?"rgba(16,185,129,.16)":"#172437",color:autoFollow?"#6ee7b7":"#cbd5e1",border:"1px solid "+(autoFollow?"#0f766e":"#334155"),borderRadius:7,padding:"9px 12px",minHeight:38,fontSize:12,fontWeight:800,cursor:"pointer",flex:"0 0 auto"}}>{autoFollow?"● LIVE FOLLOW":"↗ Go live"}</button>
    </div>
    <details className="dxb-chart-layouts dxb-advanced-group"><summary>Saved chart layouts <span>Manage reusable chart templates</span></summary><div className="dxb-advanced-content" style={{display:"grid",gridTemplateColumns:isMobile?"minmax(0,1fr)":"minmax(0,1fr) auto",gap:8,alignItems:"end",background:"#0b1422",border:"1px solid #26384d",borderRadius:10,padding:10}} aria-label="Saved chart layouts">
      <div style={{display:"grid",gap:7,minWidth:0}}><b style={{fontSize:11,color:"#cbd5e1"}}>SAVED CHART LAYOUTS · THIS DEVICE</b><div style={{display:"flex",gap:7,flexWrap:"wrap"}}><input aria-label="New chart layout name" value={layoutName} onChange={event=>setLayoutName(event.target.value.slice(0,40))} placeholder="Layout name (e.g. Gold scalping)" maxLength={40} style={{flex:"1 1 150px",minWidth:0,background:"#08111f",border:"1px solid #34465d",borderRadius:7,padding:"9px 10px",color:"#e2e8f0"}}/><button type="button" disabled={!layoutName.trim()} onClick={saveCurrentLayout} style={{background:"#123b36",color:"#6ee7b7",border:"1px solid #16845f",borderRadius:7,padding:"8px 11px",fontSize:11,fontWeight:800}}>Save current</button><button type="button" disabled={!savedLayouts.some(item=>item.id===selectedLayoutId)} onClick={updateCurrentLayout} style={{background:"#172b43",color:"#bfdbfe",border:"1px solid #31577d",borderRadius:7,padding:"8px 11px",fontSize:11,fontWeight:800}}>Update selected</button></div></div>
      <div style={{display:"flex",gap:7,alignItems:"center",flexWrap:"wrap"}}><select aria-label="Choose saved chart layout" value={selectedLayoutId} onChange={event=>setSelectedLayoutId(event.target.value)} style={{minWidth:150,maxWidth:"100%",background:"#08111f",border:"1px solid #34465d",borderRadius:7,padding:"9px 10px",color:"#e2e8f0"}}><option value="">Choose layout…</option>{savedLayouts.map(layout=><option key={layout.id} value={layout.id}>{layout.name}</option>)}</select><button type="button" disabled={!savedLayouts.some(item=>item.id===selectedLayoutId)} onClick={()=>applySavedLayout(savedLayouts.find(item=>item.id===selectedLayoutId))} style={{background:"#123047",color:"#7dd3fc",border:"1px solid #25617d",borderRadius:7,padding:"8px 10px",fontSize:11,fontWeight:800}}>Load</button><button type="button" disabled={!savedLayouts.some(item=>item.id===selectedLayoutId)} onClick={()=>persistLayouts(savedLayouts.filter(item=>item.id!==selectedLayoutId))} style={{background:"#25151b",color:"#fda4af",border:"1px solid #7f1d1d",borderRadius:7,padding:"8px 10px",fontSize:11,fontWeight:800}}>Delete</button></div>
      <small style={{gridColumn:"1 / -1",fontSize:10,color:"#64748b"}}>Drawings save automatically for each symbol and timeframe. Named layouts store chart style, price scale, appearance colours, RSI/MACD parameters and visibility, overlays, panels and drawings. Use Update selected to overwrite a saved template. Stored locally in this browser/device; they are not synced across devices.</small>
    </div></details>
    <div className="dxb-chart-quotes" style={{display:"grid",gridTemplateColumns:"repeat(3,minmax(0,1fr))",gap:8,background:"#111827",padding:10,border:"1px solid #263244",borderRadius:10}}>
      <div style={{background:"#0b1220",padding:9,borderRadius:8}}><small style={{display:"block",color:"#94a3b8",fontSize:10}}>EXNESS BID · LIVE</small><b style={{fontSize:16,color:"#fb7185"}}>{brokerQuote?brokerQuote.bid.toFixed(pricePrecision):"—"}</b></div>
      <div style={{background:"#0b1220",padding:9,borderRadius:8}}><small style={{display:"block",color:"#94a3b8",fontSize:10}}>EXNESS ASK · LIVE</small><b style={{fontSize:16,color:"#34d399"}}>{brokerQuote?brokerQuote.ask.toFixed(pricePrecision):"—"}</b></div>
      <div style={{background:"#0b1220",padding:9,borderRadius:8}}><small style={{display:"block",color:"#94a3b8",fontSize:10}}>EXNESS SPREAD</small><b style={{fontSize:16,color:"#facc15"}}>{brokerQuote?(brokerQuote.ask-brokerQuote.bid).toFixed(pricePrecision):"—"}</b></div>
      <div style={{gridColumn:"1 / -1",fontSize:10,color:"#94a3b8"}}>{brokerQuote?"Live Exness live quote · updates every 3 seconds":"Waiting for Exness live quote."}</div>
    </div>
    <div style={{background:"#111827",border:"1px solid #263244",borderRadius:10,padding:"10px 12px",display:"grid",gridTemplateColumns:isMobile?"repeat(2,minmax(0,1fr))":"repeat(4,minmax(0,1fr))",gap:isMobile?10:8}} aria-label="Selected candle OHLC details">
      <div style={{gridColumn:"1 / -1",display:"flex",justifyContent:"space-between",gap:8,flexWrap:"wrap",alignItems:"center"}}>
        <b style={{fontSize:12,color:"#e2e8f0"}}>{selectedCandle?"SELECTED CANDLE · OHLC":"LATEST CANDLE · OHLC"}</b>
        <span style={{fontSize:10,color:"#94a3b8"}}>{inspectedCandle?.timestamp?new Date(Number(inspectedCandle.timestamp)>1e12?Number(inspectedCandle.timestamp):Number(inspectedCandle.timestamp)*1000).toLocaleString():selectedCandle?new Date(selectedCandle.timestamp).toLocaleString():"Waiting for candle data"}</span>
      </div>
      {[[ "OPEN",inspectedCandle?.open??liveCandle?.open??currentPrice ],[ "HIGH",inspectedCandle?.high??liveCandle?.high ],[ "LOW",inspectedCandle?.low??liveCandle?.low ],[ "CLOSE",inspectedCandle?.close??liveCandle?.close??currentPrice ]].map(([label,value])=><div key={label} style={{minWidth:0}}><small style={{display:"block",fontSize:10,color:"#94a3b8",letterSpacing:.4}}>{label}</small><b style={{display:"block",fontSize:13,fontVariantNumeric:"tabular-nums",color:label==="CLOSE"?"#f8fafc":"#e2e8f0",overflow:"hidden",textOverflow:"ellipsis"}}>{Number.isFinite(Number(value))?Number(value).toFixed(pricePrecision):"—"}</b></div>)}
      <div style={{gridColumn:"1 / -1",fontSize:10,color:"#94a3b8"}}>{selectedCandle?"Historical candle selected · live quote updates continue independently":"Latest available candle · tap/click a candle to inspect historical details."}</div>
    </div>
    <details className="dxb-advanced-group dxb-candle-details"><summary>Candle details <span>Change · range · wick · tick volume · spread</span></summary><div className="dxb-advanced-content"><div style={{background:"#0b1422",border:"1px solid #26384d",borderRadius:10,padding:"10px 12px",display:"grid",gap:9}} aria-label="Detailed candle metrics">
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:8,flexWrap:"wrap"}}><b style={{fontSize:11,color:"#cbd5e1"}}>CANDLE DETAIL</b><span style={{fontSize:10,fontWeight:800,color:candleDirection==="BULLISH"?"#4ade80":candleDirection==="BEARISH"?"#fb7185":"#fbbf24"}}>{candleDirection}</span></div>
      <div style={{display:"grid",gridTemplateColumns:isMobile?"repeat(2,minmax(0,1fr))":"repeat(4,minmax(0,1fr))",gap:8}}>
        {[["CHANGE",candleChange===null?"—":(candleChange>=0?"+":"")+candleChange.toFixed(pricePrecision)+(candleChangePct===null?"":" · "+(candleChangePct>=0?"+":"")+candleChangePct.toFixed(3)+"%")],["RANGE",candleRange===null?"—":candleRange.toFixed(pricePrecision)],["BODY",candleBody===null?"—":candleBody.toFixed(pricePrecision)],["TICK VOLUME",inspectedCandle?.volume==null?"—":Number(inspectedCandle.volume).toLocaleString(undefined,{maximumFractionDigits:2})],["UPPER WICK",upperWick===null?"—":upperWick.toFixed(pricePrecision)],["LOWER WICK",lowerWick===null?"—":lowerWick.toFixed(pricePrecision)],["BODY / RANGE",candleRange>0?(candleBody/candleRange*100).toFixed(1)+"%":"—"],["LIVE SPREAD",brokerQuote?(brokerQuote.ask-brokerQuote.bid).toFixed(pricePrecision):"—"]].map(([label,value])=><div key={label} style={{background:"#111d2d",padding:"8px 9px",borderRadius:7,minWidth:0}}><small style={{display:"block",fontSize:9,color:"#94a3b8",letterSpacing:.35}}>{label}</small><b style={{display:"block",fontSize:12,color:"#e2e8f0",fontVariantNumeric:"tabular-nums",overflowWrap:"anywhere"}}>{value}</b></div>)}
      </div>
      <small style={{fontSize:10,color:"#64748b"}}>Change is measured against the previous candle close. Tick volume is provider-reported candle volume, not centralized exchange volume. Live spread is the current Exness Bid/Ask spread, not a historical candle value.</small>
    </div></div></details>
    {marketAnalysis&&<div style={{background:"#111827",border:"1px solid #263244",borderRadius:12,padding:14,display:"grid",gap:8}}>
      <div style={{display:"flex",justifyContent:"space-between",gap:8,flexWrap:"wrap",alignItems:"center"}}>
        <b style={{fontSize:14}}>DXB independent market analysis</b>
        <span style={{fontSize:12,fontWeight:800,color:marketAnalysis.signal==="BUY_CANDIDATE"?"#34d399":marketAnalysis.signal==="SELL_CANDIDATE"?"#fb7185":"#fbbf24"}}>{(marketAnalysis.signal||"HOLD").replaceAll("_"," ")}</span>
      </div>
      <div style={{fontSize:12,color:"#cbd5e1"}}>Trend: {marketAnalysis.trend||"—"} · Ruleset: {marketAnalysis.ruleset||"baseline"}</div>
      {marketAnalysis.signal_plan&&<div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(130px,1fr))",gap:8}}>
        {[["Entry reference",marketAnalysis.signal_plan.entry_reference],["Stop reference",marketAnalysis.signal_plan.stop_loss_reference],["Target reference",marketAnalysis.signal_plan.take_profit_reference],["Risk / reward","1 : "+Number(marketAnalysis.signal_plan.risk_reward||0).toFixed(2)]].map(([label,value])=><div key={label} style={{background:"#0b1220",padding:9,borderRadius:8}}><small style={{display:"block",color:"#94a3b8"}}>{label}</small><b>{typeof value==="number"?value.toFixed(symbol.includes("JPY")?3:(symbol.includes("BTC")?2:5)):value}</b></div>)}
      </div>}
      <small style={{color:"#fbbf24"}}>{marketAnalysis.price_basis||"Market data basis"} · {marketAnalysis.signal_plan?.note||marketAnalysis.warning||"Analytical candidate only; not a validated trading strategy."}</small>
    </div>}
    <details className="dxb-advanced-group dxb-chart-tools"><summary>Indicators, drawings & chart tools <span>Overlays · drawing tools · RSI · MACD · colours</span></summary><div className="dxb-advanced-content"><div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:8,flexWrap:"wrap"}}><b style={{fontSize:13}}>Chart indicators & overlays</b>{isMobile&&<button type="button" onClick={()=>setMobileToolsOpen(v=>!v)} style={{background:"#1e293b",color:"#e2e8f0",border:"1px solid #475569",borderRadius:7,padding:"7px 10px",fontSize:11}}>{mobileToolsOpen?"Hide tools":"Show tools"}</button>}<button type="button" onClick={()=>setOverlays({ema9:false,ma9:false,bollinger:false,vwap:false,fib:false,fvg:false,sr:false,pivots:false,daily:false,weekly:false,monthly:false,liquidity:false,tradeLevels:false,volume:false})} style={{background:"#1e293b",color:"#cbd5e1",border:"1px solid #475569",borderRadius:7,padding:"6px 9px",fontSize:11}}>Clear all</button></div><div style={{display:"flex",flexWrap:"wrap",gap:7}}>{(!isMobile||mobileToolsOpen)&&[["ema9","EMA 9"],["ma9","SMA 9"],["bollinger","Bollinger 20,2"],["vwap","VWAP*"],["fib","Fibonacci"],["fvg","FVG zones"],["sr","Support / Resistance"],["pivots","Pivot Points"],["daily","Daily OHLC"],["weekly","Weekly levels"],["monthly","Monthly levels"],["liquidity","Liquidity zones"],["tradeLevels","Signal levels"],["volume","Tick volume"]].map(([key,label])=><button key={key} type="button" aria-pressed={overlays[key]} onClick={()=>setOverlays(v=>({...v,[key]:!v[key]}))} style={{background:overlays[key]?"#123b36":"#0b1220",color:overlays[key]?"#6ee7b7":"#cbd5e1",border:"1px solid "+(overlays[key]?"#16845f":"#334155"),borderRadius:8,padding:"7px 10px",fontSize:11,fontWeight:700,cursor:"pointer"}}>{overlays[key]?"✓ ":""}{label}</button>)}</div>
      <div style={{display:"flex",flexWrap:"wrap",gap:7,borderTop:"1px solid #263244",paddingTop:9}}><span style={{fontSize:10,color:"#94a3b8",alignSelf:"center",fontWeight:800}}>DRAW:</span>{[["cursor","Cursor / Pan"],["freehand","Freehand pen"],["horizontal","Horizontal line"],["trend","Trend line"],["channel","Parallel channel · 3 points"],["fibonacci","Fibonacci retracement"],["measure","Measure"]].map(([key,label])=><button key={key} type="button" aria-pressed={drawingTool===key} onClick={()=>{setDrawingTool(key);setDrawingDraft(null);setMeasurement(null);}} style={{background:drawingTool===key?"#243b53":"#0b1220",color:drawingTool===key?"#7dd3fc":"#cbd5e1",border:"1px solid "+(drawingTool===key?"#38bdf8":"#334155"),borderRadius:8,padding:"7px 10px",fontSize:11,fontWeight:700}}>{label}</button>)}<button type="button" onClick={()=>setDrawings(items=>items.slice(0,-1))} disabled={!drawings.length} style={{background:"#0b1220",color:"#cbd5e1",border:"1px solid #334155",borderRadius:8,padding:"7px 10px",fontSize:11}}>Undo</button><button type="button" onClick={()=>{setDrawings([]);setDrawingDraft(null);setMeasurement(null);}} style={{background:"#0b1220",color:"#fca5a5",border:"1px solid #7f1d1d",borderRadius:8,padding:"7px 10px",fontSize:11}}>Clear drawings</button><button type="button" onClick={()=>chart.current?.instance.timeScale().fitContent()} style={{background:"#0b1220",color:"#cbd5e1",border:"1px solid #334155",borderRadius:8,padding:"7px 10px",fontSize:11}}>Fit history</button></div>
      <label style={{display:"inline-flex",alignItems:"center",gap:6,fontSize:10,color:"#cbd5e1"}}>PEN COLOUR <input aria-label="Freehand pen colour" type="color" value={freehandColor} onChange={event=>setFreehandColor(event.target.value)} style={{width:32,height:27,padding:2,background:"#0b1220",border:"1px solid #334155",borderRadius:5}}/></label><small style={{color:"#94a3b8"}}>Drag on chart to draw · choose Cursor / Pan to move the chart</small>
      {drawingDraft&&<small style={{color:"#fbbf24"}}>{drawingTool==="channel"?(drawingDraft.to?"Tap a third point to set channel width.":"Tap a second point to set the channel direction."):"Tap a second chart point to finish the "+(drawingTool==="fibonacci"?"Fibonacci retracement":drawingTool==="trend"?"trend line":"measurement")+"."}</small>}
      {measurement&&<small style={{color:"#fbbf24"}}>MEASUREMENT · {measurement.difference>=0?"+":""}{measurement.difference.toFixed(pricePrecision)} ({measurement.percent>=0?"+":""}{measurement.percent.toFixed(3)}%)</small>}
      {drawings.length>0&&<div style={{display:"grid",gap:9,borderTop:"1px solid #263244",paddingTop:10}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:8,flexWrap:"wrap"}}><b style={{fontSize:11,color:"#cbd5e1"}}>DRAWING OBJECTS · {drawings.length}</b><small style={{fontSize:10,color:"#64748b"}}>Saved automatically for this symbol and timeframe</small></div>
        <div style={{display:"grid",gap:6}}>{drawings.map((drawing,index)=><div key={drawing.id} style={{display:"flex",alignItems:"center",gap:7,flexWrap:"wrap",padding:"7px 9px",border:"1px solid "+(selectedDrawingId===drawing.id?"#b99756":"#293846"),borderRadius:8,background:selectedDrawingId===drawing.id?"rgba(216,182,107,.08)":"#0b1220"}}>
          <button type="button" onClick={()=>setSelectedDrawingId(drawing.id)} style={{flex:1,minWidth:130,textAlign:"left",background:"transparent",border:0,color:"#dbe4ed",fontSize:11,fontWeight:750}}>{drawing.name||({horizontal:"Horizontal line",trend:"Trend line",fibonacci:"Fibonacci retracement",channel:"Parallel channel"}[drawing.type]||"Drawing")} <small style={{color:"#718096"}}>#{index+1}</small></button>
          <button type="button" onClick={()=>setDrawings(items=>items.map(item=>item.id===drawing.id?{...item,visible:item.visible===false}:item))} aria-label={drawing.visible===false?"Show drawing":"Hide drawing"} style={{background:"#152231",color:"#cbd5e1",border:"1px solid #34465d",borderRadius:6,padding:"5px 8px",fontSize:10}}>{drawing.visible===false?"Show":"Hide"}</button>
          <button type="button" onClick={()=>setDrawings(items=>items.filter(item=>item.id!==drawing.id))} aria-label="Delete drawing" style={{background:"#25151b",color:"#fda4af",border:"1px solid #7f1d1d",borderRadius:6,padding:"5px 8px",fontSize:10}}>Delete</button>
        </div>)}</div>
        {drawings.some(item=>item.id===selectedDrawingId)&&<div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap",padding:"8px 9px",border:"1px solid #34465d",borderRadius:8,background:"#0a1119"}}>
          <b style={{fontSize:10,color:"#94a3b8"}}>EDIT SELECTED</b>
          <input aria-label="Drawing name" value={drawings.find(item=>item.id===selectedDrawingId)?.name||""} onChange={event=>setDrawings(items=>items.map(item=>item.id===selectedDrawingId?{...item,name:event.target.value.slice(0,40)}:item))} placeholder="Object name" style={{minWidth:120,flex:"1 1 140px",background:"#08111f",border:"1px solid #34465d",borderRadius:7,padding:"7px 8px",color:"#e2e8f0",fontSize:11}}/>
          <input aria-label="Drawing colour" type="color" value={drawings.find(item=>item.id===selectedDrawingId)?.color||"#fbbf24"} onChange={event=>setDrawings(items=>items.map(item=>item.id===selectedDrawingId?{...item,color:event.target.value}:item))} style={{width:42,height:32,padding:2,border:"1px solid #34465d",borderRadius:6,background:"#08111f"}}/>
          {drawings.find(item=>item.id===selectedDrawingId)?.type==="channel"&&<input aria-label="Channel offset" type="number" step="any" value={drawings.find(item=>item.id===selectedDrawingId)?.offset??0} onChange={event=>{const value=Number(event.target.value);setDrawings(items=>items.map(item=>item.id===selectedDrawingId?{...item,offset:value}:item));}} style={{width:130,background:"#08111f",border:"1px solid #34465d",borderRadius:7,padding:"7px 8px",color:"#e2e8f0",fontSize:11}}/>}{drawings.find(item=>item.id===selectedDrawingId)?.type==="horizontal"&&<input aria-label="Horizontal line price" type="number" step="any" value={drawings.find(item=>item.id===selectedDrawingId)?.price??""} onChange={event=>{const value=Number(event.target.value);setDrawings(items=>items.map(item=>item.id===selectedDrawingId?{...item,price:value}:item));}} style={{width:130,background:"#08111f",border:"1px solid #34465d",borderRadius:7,padding:"7px 8px",color:"#e2e8f0",fontSize:11}}/>}
          <button type="button" onClick={()=>{setDrawings(items=>items.filter(item=>item.id!==selectedDrawingId));setSelectedDrawingId(null);}} style={{background:"#25151b",color:"#fda4af",border:"1px solid #7f1d1d",borderRadius:7,padding:"7px 10px",fontSize:10}}>Remove object</button>
        </div>}
      </div>}<small style={{color:"#64748b"}}>*VWAP is estimated using Exness candle tick-volume weighting; it is not centralized exchange volume.</small>
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(145px,1fr))",gap:8,padding:"10px",border:"1px solid #26384d",borderRadius:10,background:"#0a111b"}}>
      <div style={{gridColumn:"1 / -1",display:"flex",justifyContent:"space-between",alignItems:"center",gap:8,flexWrap:"wrap"}}><b style={{fontSize:10,color:"#cbd5e1",letterSpacing:.8}}>INDICATOR PARAMETERS · SAVED ON THIS DEVICE</b><button type="button" onClick={()=>setIndicatorSettings({rsiPeriod:14,rsiUpper:70,rsiMiddle:50,rsiLower:30,rsiColor:"#a78bfa",macdFast:12,macdSlow:26,macdSignal:9,macdColor:"#38bdf8",signalColor:"#f59e0b"})} style={{background:"#172235",border:"1px solid #34465d",color:"#cbd5e1",borderRadius:6,padding:"5px 8px",fontSize:10}}>Reset defaults</button></div>
      <label style={{display:"grid",gap:4,color:"#aebdce",fontSize:10}}>RSI period<input type="number" min="2" max="100" value={indicatorSettings.rsiPeriod} onChange={e=>setIndicatorSettings(v=>({...v,rsiPeriod:Math.max(2,Math.min(100,Number(e.target.value)||2))}))} style={{width:"100%",background:"#08111f",border:"1px solid #34465d",borderRadius:6,padding:7,color:"#e2e8f0"}}/></label>
      <label style={{display:"grid",gap:4,color:"#aebdce",fontSize:10}}>RSI upper level<input type="number" min="1" max="99" value={indicatorSettings.rsiUpper} onChange={e=>setIndicatorSettings(v=>({...v,rsiUpper:Math.max(1,Math.min(99,Number(e.target.value)||1))}))} style={{width:"100%",background:"#08111f",border:"1px solid #34465d",borderRadius:6,padding:7,color:"#e2e8f0"}}/></label>
      <label style={{display:"grid",gap:4,color:"#aebdce",fontSize:10}}>RSI middle level<input type="number" min="1" max="99" value={indicatorSettings.rsiMiddle} onChange={e=>setIndicatorSettings(v=>({...v,rsiMiddle:Math.max(1,Math.min(99,Number(e.target.value)||1))}))} style={{width:"100%",background:"#08111f",border:"1px solid #34465d",borderRadius:6,padding:7,color:"#e2e8f0"}}/></label>
      <label style={{display:"grid",gap:4,color:"#aebdce",fontSize:10}}>RSI lower level<input type="number" min="1" max="99" value={indicatorSettings.rsiLower} onChange={e=>setIndicatorSettings(v=>({...v,rsiLower:Math.max(1,Math.min(99,Number(e.target.value)||1))}))} style={{width:"100%",background:"#08111f",border:"1px solid #34465d",borderRadius:6,padding:7,color:"#e2e8f0"}}/></label>
      <label style={{display:"grid",gap:4,color:"#aebdce",fontSize:10}}>RSI line colour<input type="color" value={indicatorSettings.rsiColor} onChange={e=>setIndicatorSettings(v=>({...v,rsiColor:e.target.value}))} style={{width:"100%",height:34,background:"#08111f",border:"1px solid #34465d",borderRadius:6,padding:3}}/></label>
      <label style={{display:"grid",gap:4,color:"#aebdce",fontSize:10}}>MACD fast period<input type="number" min="2" max="100" value={indicatorSettings.macdFast} onChange={e=>setIndicatorSettings(v=>{const fast=Math.max(2,Math.min(99,Number(e.target.value)||2));return {...v,macdFast:fast,macdSlow:Math.max(v.macdSlow,fast+1)};})} style={{width:"100%",background:"#08111f",border:"1px solid #34465d",borderRadius:6,padding:7,color:"#e2e8f0"}}/></label>
      <label style={{display:"grid",gap:4,color:"#aebdce",fontSize:10}}>MACD slow period<input type="number" min="3" max="200" value={indicatorSettings.macdSlow} onChange={e=>setIndicatorSettings(v=>{const slow=Math.max(3,Math.min(200,Number(e.target.value)||3));return {...v,macdSlow:slow,macdFast:Math.min(v.macdFast,slow-1)};})} style={{width:"100%",background:"#08111f",border:"1px solid #34465d",borderRadius:6,padding:7,color:"#e2e8f0"}}/></label>
      <label style={{display:"grid",gap:4,color:"#aebdce",fontSize:10}}>MACD signal period<input type="number" min="2" max="100" value={indicatorSettings.macdSignal} onChange={e=>setIndicatorSettings(v=>({...v,macdSignal:Math.max(2,Math.min(100,Number(e.target.value)||2))}))} style={{width:"100%",background:"#08111f",border:"1px solid #34465d",borderRadius:6,padding:7,color:"#e2e8f0"}}/></label>
      <label style={{display:"grid",gap:4,color:"#aebdce",fontSize:10}}>MACD line colour<input type="color" value={indicatorSettings.macdColor} onChange={e=>setIndicatorSettings(v=>({...v,macdColor:e.target.value}))} style={{width:"100%",height:34,background:"#08111f",border:"1px solid #34465d",borderRadius:6,padding:3}}/></label>
      <label style={{display:"grid",gap:4,color:"#aebdce",fontSize:10}}>Signal line colour<input type="color" value={indicatorSettings.signalColor} onChange={e=>setIndicatorSettings(v=>({...v,signalColor:e.target.value}))} style={{width:"100%",height:34,background:"#08111f",border:"1px solid #34465d",borderRadius:6,padding:3}}/></label>
      {indicatorSettings.macdFast>=indicatorSettings.macdSlow&&<small style={{gridColumn:"1 / -1",color:"#fbbf24"}}>MACD fast period should be lower than slow period. The chart will use the selected values until corrected.</small>}
      {(indicatorSettings.rsiLower>=indicatorSettings.rsiMiddle||indicatorSettings.rsiMiddle>=indicatorSettings.rsiUpper)&&<small style={{gridColumn:"1 / -1",color:"#fbbf24"}}>RSI levels should be ordered lower, middle, upper.</small>}
    </div>
    <div aria-label="Indicator colour settings" style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(135px,1fr))",gap:8,padding:10,border:"1px solid #334b63",borderRadius:10,background:"linear-gradient(145deg,#101d2c,#0a1320)"}}>
      <div style={{gridColumn:"1 / -1",display:"flex",alignItems:"center",justifyContent:"space-between",gap:8,flexWrap:"wrap"}}>
        <b style={{fontSize:11,color:"#f8fafc",letterSpacing:.7}}>INDICATOR COLOURS · CUSTOMIZE VISIBILITY</b>
        <small style={{fontSize:10,color:"#cbd5e1"}}>Saved automatically on this device</small>
      </div>
      {[[ "emaColor","EMA 9" ],[ "maColor","SMA 9" ],[ "bollingerColor","Bollinger Bands" ],[ "vwapColor","VWAP" ],[ "pivotPPColor","Pivot PP" ],[ "pivotRColor","Pivot Resistance" ],[ "pivotSColor","Pivot Support" ],[ "dailyOpenColor","Daily Open" ],[ "dailyHighColor","Daily High" ],[ "dailyLowColor","Daily Low" ],[ "dailyCloseColor","Daily Close" ],[ "supportColor","Support" ],[ "resistanceColor","Resistance" ],[ "fvgBullColor","Bullish FVG" ],[ "fvgBearColor","Bearish FVG" ],[ "rsiColor","RSI Line" ],[ "macdColor","MACD Line" ],[ "signalColor","MACD Signal" ]].map(([key,label])=><label key={key} style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:7,minWidth:0,padding:"7px 8px",border:"1px solid #2b4055",borderRadius:7,background:"#0b1420",color:"#f1f5f9",fontSize:10,fontWeight:700}}>
        <span style={{overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{label}</span>
        <input aria-label={label+" colour"} type="color" value={indicatorSettings[key]} onChange={event=>setIndicatorSettings(value=>({...value,[key]:event.target.value}))} style={{width:36,height:29,flex:"0 0 36px",padding:2,background:"#08111f",border:"1px solid #64748b",borderRadius:5}}/>
      </label>)}
    </div>
    <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap",padding:"9px 11px",background:"#0b1422",border:"1px solid #26384d",borderRadius:10}}>
      <b style={{fontSize:11,color:"#cbd5e1",marginRight:4}}>SEPARATE MOMENTUM PANELS</b>
      {[[ "rsi","RSI "+indicatorSettings.rsiPeriod ],[ "macd","MACD "+indicatorSettings.macdFast+"·"+indicatorSettings.macdSlow+"·"+indicatorSettings.macdSignal ]].map(([key,label])=><button key={key} type="button" aria-pressed={indicatorPanels[key]} onClick={()=>setIndicatorPanels(v=>({...v,[key]:!v[key]}))} style={{background:indicatorPanels[key]?"#243b53":"#0b1220",color:indicatorPanels[key]?"#7dd3fc":"#cbd5e1",border:"1px solid "+(indicatorPanels[key]?"#38bdf8":"#334155"),borderRadius:7,padding:"7px 10px",fontSize:11,fontWeight:800}}>{indicatorPanels[key]?"✓ ":""}{label}</button>)}
      <small style={{color:"#64748b"}}>Independent panels · do not change existing chart overlays or signal rules.</small>
    </div>
    {indicatorPanels.rsi&&<div style={{background:"#080f1b",border:"1px solid #26384d",borderRadius:10,overflow:"hidden"}}><div style={{display:"flex",justifyContent:"space-between",padding:"7px 10px",fontSize:10,fontWeight:800,color:"#c4b5fd"}}><span>RSI · {indicatorSettings.rsiPeriod} · WILDER</span><span>{indicatorSettings.rsiUpper} / {indicatorSettings.rsiMiddle} / {indicatorSettings.rsiLower} reference levels</span></div><div ref={rsiHost} style={{height:142,width:"100%"}}/></div>}
    {indicatorPanels.macd&&<div style={{background:"#080f1b",border:"1px solid #26384d",borderRadius:10,overflow:"hidden"}}><div style={{display:"flex",justifyContent:"space-between",padding:"7px 10px",fontSize:10,fontWeight:800,color:"#7dd3fc"}}><span>MACD · {indicatorSettings.macdFast} / {indicatorSettings.macdSlow} / {indicatorSettings.macdSignal}</span><span style={{color:"#fbbf24"}}>Signal line · histogram</span></div><div ref={macdHost} style={{height:152,width:"100%"}}/></div>}

    </div></details>
    {levels&&<div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(145px,1fr))",gap:8}}>
      <div style={{background:"#111827",padding:12,borderRadius:10}}><small style={{color:"#94a3b8"}}>AUTO DIRECTION</small><b style={{display:"block",color:levels.direction.startsWith("LONG")?"#34d399":"#fb7185"}}>{levels.direction}</b></div>
      <div style={{background:"#111827",padding:12,borderRadius:10}}><small style={{color:"#94a3b8"}}>SUGGESTED ENTRY</small><b style={{display:"block"}}>{levels.entry.toFixed(5)}</b></div>
      <div style={{background:"#111827",padding:12,borderRadius:10}}><small style={{color:"#94a3b8"}}>STOP LOSS</small><b style={{display:"block"}}>{levels.stop.toFixed(5)}</b></div>
      <div style={{background:"#111827",padding:12,borderRadius:10}}><small style={{color:"#94a3b8"}}>TAKE PROFIT</small><b style={{display:"block"}}>{levels.target.toFixed(5)}</b></div>
      <div style={{background:"#111827",padding:12,borderRadius:10}}><small style={{color:"#94a3b8"}}>RISK / REWARD</small><b style={{display:"block"}}>1 : {levels.rr.toFixed(2)}</b></div>
    </div>}
    <div className="dxb-main-chart" style={{position:"relative",height:expanded?"min(76vh,900px)":compact?(isMobile?"min(42vh,360px)":"min(38vh,390px)"):isMobile?"min(68vh,680px)":"min(62vh,620px)",minHeight:expanded?420:compact?250:isMobile?430:390,width:"100%",backgroundColor:chartPalette.background,backgroundImage:wallpaperVisible?"linear-gradient(rgba(5,12,22,.48),rgba(5,12,22,.48)),url(\"/images/file_0000000050549208b2ae8a46d52213a0.png\")":"none",backgroundSize:"cover",backgroundPosition:"center",border:"1px solid "+chartPalette.border,borderRadius:12,overflow:"hidden"}}>
      <div style={{position:"absolute",inset:0}} ref={host}/><svg aria-label="Saved freehand chart drawings" style={{position:"absolute",inset:0,width:"100%",height:"100%",zIndex:4,pointerEvents:drawingTool==="freehand"?"auto":"none",touchAction:"none",overflow:"visible"}} onPointerDown={event=>{if(drawingTool!=="freehand")return;const state=chart.current;if(!state?.candles)return;const rect=event.currentTarget.getBoundingClientRect();const x=event.clientX-rect.left,y=event.clientY-rect.top;const time=state.instance.timeScale().coordinateToTime(x),price=state.candles.coordinateToPrice(y);if(!time||!Number.isFinite(price))return;event.preventDefault();event.currentTarget.setPointerCapture(event.pointerId);freehandPointerRef.current=event.pointerId;setDrawingDraft({type:"freehand",points:[{time,price}],color:freehandColor});}} onPointerMove={event=>{if(freehandPointerRef.current!==event.pointerId)return;const state=chart.current;if(!state?.candles)return;const rect=event.currentTarget.getBoundingClientRect();const time=state.instance.timeScale().coordinateToTime(event.clientX-rect.left),price=state.candles.coordinateToPrice(event.clientY-rect.top);if(!time||!Number.isFinite(price))return;setDrawingDraft(current=>current?.type==="freehand"?{...current,points:[...current.points,{time,price}]}:current);}} onPointerUp={event=>{if(freehandPointerRef.current!==event.pointerId)return;freehandPointerRef.current=null;const completed=drawingDraftRef.current;if(completed?.type==="freehand"&&completed.points.length>1){const id=Date.now();setDrawings(items=>[...items,{id,type:"freehand",points:completed.points,color:completed.color,visible:true,name:"Freehand drawing"}]);setSelectedDrawingId(id);}setDrawingDraft(null);}} onPointerCancel={()=>{freehandPointerRef.current=null;setDrawingDraft(null);}}>
        {[...drawings.filter(item=>item.type==="freehand"&&item.visible!==false),...(drawingDraft?.type==="freehand"?[{...drawingDraft,id:"draft"}]:[])].map(item=>{const coords=(item.points||[]).map(point=>({x:chart.current?.instance.timeScale().timeToCoordinate(point.time),y:chart.current?.candles.priceToCoordinate(point.price)})).filter(point=>Number.isFinite(point.x)&&Number.isFinite(point.y));if(coords.length<2)return null;return <polyline key={item.id} points={coords.map(point=>point.x+","+point.y).join(" ")} fill="none" stroke={item.color||"#fbbf24"} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>;})}
      </svg>
      {isMobile&&<div
        aria-label="Drag vertically to zoom the price scale; double tap to reset"
        title="Drag up or down to resize candles. Double tap to reset."
        onPointerDown={handlePriceScaleTouchStart}
        onPointerMove={handlePriceScaleTouchMove}
        onPointerUp={handlePriceScaleTouchEnd}
        onPointerCancel={handlePriceScaleTouchEnd}
        onLostPointerCapture={handlePriceScaleTouchEnd}
        style={{position:"absolute",right:0,top:0,bottom:22,width:58,zIndex:5,touchAction:"none",background:"transparent",cursor:"ns-resize"}}
      />}
      <div aria-label="Current market session" style={{position:"absolute",top:8,right:66,zIndex:6,pointerEvents:"none",display:"flex",alignItems:"center",gap:6,maxWidth:"calc(100% - 130px)",padding:"6px 9px",borderRadius:7,border:"1px solid rgba(148,163,184,.35)",background:"rgba(7,17,31,.88)",backdropFilter:"blur(6px)",boxShadow:"0 3px 12px rgba(0,0,0,.22)"}}>
        <span style={{width:7,height:7,borderRadius:99,background:activeMarketSessions.length?"#22c55e":"#64748b",boxShadow:activeMarketSessions.length?"0 0 8px rgba(34,197,94,.8)":"none",flexShrink:0}}/>
        <span style={{fontSize:10,fontWeight:850,letterSpacing:.35,color:"#e2e8f0",whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>{activeMarketSessions.length?activeMarketSessions.map(session=>session.name).join(" · ")+" SESSION":"MARKET CLOSED"}</span>
      </div>
      <DxbChartBrand/>
      {overlays.sr&&barsTimeframe===timeframe&&<div style={{position:"absolute",top:"50%",left:10,transform:"translateY(-50%)",zIndex:2,display:"flex",flexDirection:"column",alignItems:"flex-start",gap:8,maxWidth:"min(72%,280px)",pointerEvents:"none"}}>
        {Number.isFinite(supportResistance.support)&&<span style={{background:"rgba(127,29,29,0.92)",border:"1px solid #ef4444",borderRadius:6,padding:"5px 8px",color:"#fff",fontSize:11,fontWeight:800}}>SUPPORT · {supportResistance.support.toFixed(pricePrecision)}</span>}
        {Number.isFinite(supportResistance.resistance)&&<span style={{background:"rgba(20,83,45,0.92)",border:"1px solid #22c55e",borderRadius:6,padding:"5px 8px",color:"#fff",fontSize:11,fontWeight:800}}>RESISTANCE · {supportResistance.resistance.toFixed(pricePrecision)}</span>}
      </div>}
    </div>
    <div style={{fontSize:12,color:"#94a3b8"}}>{status} · Exness is the live chart-data source. The MT5 bridge is optional and is used only for personal account information.</div>
    <div style={{fontSize:10,color:"#64748b",textAlign:"right"}}>Charting technology by <a href="https://www.tradingview.com/" target="_blank" rel="noopener noreferrer" style={{color:"#94a3b8",textDecoration:"underline"}}>TradingView</a></div>
    <LiquidityZones bars={bars} symbol={symbol}/>
    {pivot&&<div style={{background:"#111827",padding:12,borderRadius:10}}><b>Pivot Points Standard (PPS) · Previous completed daily candle</b><div style={{display:"flex",gap:12,flexWrap:"wrap",marginTop:8}}>{Object.entries(pivot).map(([k,v])=><span key={k} style={{fontSize:12,color:"#cbd5e1"}}>{k.toUpperCase()}: {Number(v).toFixed(5)}</span>)}</div></div>}
    <div style={{background:"#101b29",padding:13,borderRadius:10,border:"1px solid #3b526b",boxShadow:"0 5px 18px rgba(0,0,0,.18)"}}>
      <b style={{display:"block",fontSize:13,color:"#f8fafc",letterSpacing:.25}}>Chart indicator colour key</b>
      <div style={{display:"flex",gap:12,flexWrap:"wrap",marginTop:11,fontSize:12}}>
        {[[ "EMA 9",indicatorSettings.emaColor],[ "SMA 9",indicatorSettings.maColor],[ "Pivot PP",indicatorSettings.pivotPPColor],[ "Pivot R levels",indicatorSettings.pivotRColor],[ "Pivot S levels",indicatorSettings.pivotSColor],[ "VWAP",indicatorSettings.vwapColor],[ "Support",indicatorSettings.supportColor],[ "Resistance",indicatorSettings.resistanceColor],[ "Daily OHLC",indicatorSettings.dailyHighColor],[ "Bullish FVG",indicatorSettings.fvgBullColor],[ "Bearish FVG",indicatorSettings.fvgBearColor]].map(([label,color])=><span key={label} style={{display:"inline-flex",alignItems:"center",gap:7,color:"#f1f5f9",fontWeight:700,background:"#0a1320",border:"1px solid #33465d",borderRadius:6,padding:"6px 8px"}}><i style={{display:"inline-block",width:23,height:4,background:color,borderRadius:3,boxShadow:"0 0 5px "+color}}/>{label}</span>)}
      </div>
    </div>
    <style jsx>{`
      .dxb-advanced-group{order:5!important;border:1px solid #26394d!important;border-radius:11px!important;background:linear-gradient(145deg,#0d1927,#09121e)!important;padding:0!important;overflow:hidden}
      .dxb-advanced-group>summary{list-style:none;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:13px 15px;color:#dce7f2!important;font-size:13px;font-weight:800;cursor:pointer}
      .dxb-advanced-group>summary::-webkit-details-marker{display:none}
      .dxb-advanced-group>summary:after{content:"+";font-size:20px;color:#7dd3fc;font-weight:500}
      .dxb-advanced-group[open]>summary:after{content:"−"}
      .dxb-advanced-group>summary span{margin-left:auto;color:#7f91a5;font-size:11px;font-weight:500;text-align:right}
      .dxb-advanced-content{padding:0 12px 12px;display:grid;gap:10px}
      .dxb-chart-tools{order:6!important}
      .dxb-chart-layouts{order:5!important}
      .dxb-chart-workspace>div[aria-label="Selected candle OHLC details"]{order:3!important}
      .dxb-chart-workspace>div[aria-label="Detailed candle metrics"]{order:4!important}
      .dxb-chart-workspace>div[style*="DXB independent market analysis"]{order:7!important}
      @media(max-width:640px){.dxb-advanced-group>summary{align-items:flex-start;font-size:12px}.dxb-advanced-group>summary span{font-size:10px}.dxb-advanced-content{padding:0 8px 9px}}
      .dxb-chart-workspace{display:flex;flex-direction:column;gap:9px}
      .dxb-chart-toolbar{order:0!important;position:relative;border-color:#26384a!important;background:linear-gradient(180deg,#101b29,#0a1320)!important;box-shadow:0 8px 24px rgba(0,0,0,.2)!important}
      .dxb-chart-quotes{order:1!important;background:#0b1420!important;border-color:#25384b!important;gap:7px!important;padding:8px!important}
      .dxb-chart-quotes>div:not([style*="grid-column"]){border:1px solid #203449;background:linear-gradient(145deg,#101e2d,#0b1522)!important;padding:10px!important}
      .dxb-main-chart{order:2!important;border-radius:9px!important;box-shadow:0 12px 28px rgba(0,0,0,.22)}
      .dxb-chart-layouts{order:5!important}
      .dxb-chart-workspace:not(.dxb-chart-expanded)>*{order:3;min-width:0}
      .dxb-chart-workspace button{transition:border-color .15s ease,background .15s ease}
      @media(max-width:640px){
        .dxb-chart-toolbar{gap:7px!important;padding:8px!important;border-radius:10px!important}
        .dxb-chart-toolbar>label:first-child{flex-basis:100%!important}
        .dxb-chart-toolbar [aria-label="Chart timeframe"]{flex:1 1 100%!important;max-width:100%!important}
        .dxb-chart-quotes{grid-template-columns:repeat(3,minmax(0,1fr))!important}
        .dxb-chart-quotes>div:not([style*="grid-column"]){padding:8px 6px!important}
        .dxb-chart-quotes b{font-size:clamp(11px,3.5vw,15px)!important;overflow-wrap:anywhere}
        .dxb-main-chart{min-height:430px!important}
      }
    `}</style>
    {dailyBars.length>0&&<div style={{background:"#111827",padding:12,borderRadius:10,border:"1px solid #263244"}}>
      <b>Daily OHLC · Current D1 candle</b>
      <div style={{display:"grid",gridTemplateColumns:"repeat(4,minmax(0,1fr))",gap:8,marginTop:10}}>
        {[[ "HIGH",dailyBars[dailyBars.length-1].high,"#00f5d4","D-H · dashed"],["LOW",dailyBars[dailyBars.length-1].low,"#ff4d6d","D-L · long dash"],["OPEN",dailyBars[dailyBars.length-1].open,"#c77dff","D-O · dotted"],["CLOSE",dailyBars[dailyBars.length-1].close,"#fca311","D-C · solid"]].map(([k,v,color,style])=><div key={k} style={{background:"#0b1220",padding:9,borderRadius:8,borderLeft:"3px solid "+color,minWidth:0}}><small style={{display:"block",color,fontWeight:800}}>{k} · {style}</small><b style={{display:"block",fontSize:12,color:"#f8fafc",overflowWrap:"anywhere"}}>{Number(v).toFixed(pricePrecision)}</b></div>)}
      </div>
      <small style={{display:"block",color:"#94a3b8",marginTop:8}}>Daily candle boundaries follow the market data provider or broker session, not necessarily UAE midnight. OHLC right-axis labels are hidden to avoid collisions; each level is identified by its unique colour and line style, with exact values shown above.</small>
    </div>}
    <div style={{fontSize:12,color:"#94a3b8"}}>Automatic levels are analytical estimates, not guaranteed entries or safe trades. Confirm spread, volatility and broker pricing before acting.</div>
  </div>;
}