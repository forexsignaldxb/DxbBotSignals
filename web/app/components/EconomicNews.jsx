"use client";

import {useCallback,useEffect,useMemo,useState} from "react";

const groups=["All","Inflation","Interest Rates","Employment","Wages","US Demand & Supply"];
const fmt=(value,unit)=>{
 if(value===null||value===undefined)return "—";
 const n=Number(value);
 if(!Number.isFinite(n))return "—";
 if(unit==="USD millions")return "$"+n.toLocaleString("en-US",{maximumFractionDigits:0})+"m";
 if(unit==="USD billions")return "$"+n.toLocaleString("en-US",{maximumFractionDigits:1})+"bn";
 if(unit==="thousand barrels")return n.toLocaleString("en-US",{maximumFractionDigits:0})+"k bbl";
 if(unit==="thousand jobs added")return (n>0?"+":"")+n.toLocaleString("en-US",{maximumFractionDigits:0})+"k";
 if(unit==="USD/hour")return "$"+n.toFixed(2);
 if(unit==="%")return n.toFixed(2)+"%";
 if(unit==="index")return n.toFixed(2);
 return n.toLocaleString("en-US",{maximumFractionDigits:2})+" "+unit;
};
const descriptions={
 "Inflation":"CPI and core CPI track price pressure. Markets compare the release with expectations and the prior trend.",
 "Interest Rates":"The effective federal funds rate reflects the overnight interbank rate; FOMC decisions and target-range announcements are published by the Federal Reserve.",
 "Employment":"Payroll growth and unemployment help assess labour-market strength and the outlook for monetary policy.",
 "Wages":"Hourly earnings and working hours provide a view of labour costs and household income momentum.",
 "US Demand & Supply":"Retail sales proxy consumer demand; industrial production and inventories help track activity and supply conditions. Crude stocks are relevant to energy markets."
};
export default function EconomicNews({api,token}){
 const [data,setData]=useState(null),[loading,setLoading]=useState(true),[error,setError]=useState(""),[group,setGroup]=useState("All"),[lastRefresh,setLastRefresh]=useState(null);
 const load=useCallback(async(force=false)=>{
  if(!api||!token){setError("Market data service is not configured.");setLoading(false);return;}
  setLoading(true);
  try{
   const r=await fetch(api+"/v1/economic-news"+(force?"?refresh=true":""),{headers:{Authorization:"Bearer "+token,Accept:"application/json"},cache:"no-store"});
   const d=await r.json().catch(()=>({}));
   if(!r.ok)throw new Error(d.detail||"Could not load US economic data.");
   setData(d);setLastRefresh(new Date());setError("");
  }catch(e){setError(e.message||"Economic data is temporarily unavailable.");}
  finally{setLoading(false);}
 },[api,token]);
 useEffect(()=>{load();const timer=setInterval(load,15*60*1000);return()=>clearInterval(timer);},[load]);
 const metrics=useMemo(()=>data?.metrics?.filter(x=>group==="All"||x.group===group)||[],[data,group]);
 const available=(data?.metrics||[]).filter(x=>x.status==="available").length;
 const localTime=value=>{try{return new Date(value).toLocaleString("en-AE",{timeZone:"Asia/Dubai",dateStyle:"medium",timeStyle:"short"});}catch{return value;}};
 return <section style={{display:"grid",gap:14,color:"#e5edf7",minWidth:0}}>
  <header style={{background:"linear-gradient(135deg,#10263a,#0b1726)",border:"1px solid #29445d",borderRadius:18,padding:20,display:"grid",gap:8}}>
   <div style={{fontSize:11,fontWeight:900,letterSpacing:2,color:"#7dd3fc"}}>MACROECONOMIC INTELLIGENCE · UNITED STATES</div>
   <div style={{display:"flex",justifyContent:"space-between",gap:12,alignItems:"center",flexWrap:"wrap"}}>
    <div><h2 style={{fontSize:25,margin:"0 0 5px",fontWeight:900}}>Forex News & Economic Data</h2><p style={{margin:0,color:"#9fb0c4",fontSize:13,lineHeight:1.6}}>Official US releases that can influence USD pairs, gold, indices and energy markets.</p></div>
    <button onClick={()=>load(true)} disabled={loading} style={{border:0,borderRadius:10,padding:"11px 15px",fontWeight:850,background:"#38bdf8",color:"#061522",cursor:"pointer",opacity:loading?.6:1}}>{loading?"Updating…":"↻ Refresh data"}</button>
   </div>
   <div style={{display:"flex",gap:8,flexWrap:"wrap",fontSize:12,color:"#a8b7c9"}}><span style={{padding:"6px 9px",background:"#102f36",borderRadius:8,color:"#86efac"}}>{available} official data series</span><span style={{padding:"6px 9px",background:"#17263a",borderRadius:8}}>Official BLS + Federal Reserve FRED</span><span style={{padding:"6px 9px",background:"#17263a",borderRadius:8}}>Times shown in Dubai (GST)</span></div>
  </header>
  {error&&<div role="alert" style={{padding:12,border:"1px solid #92400e",borderRadius:10,color:"#fcd34d",background:"#42200655"}}>{error}</div>}
  {data?.errors?.length>0&&<div style={{padding:11,border:"1px solid #854d0e",borderRadius:10,color:"#fcd34d",fontSize:12}}>Some official sources did not respond: {data.errors.join("; ")}. Available series remain visible.</div>}
  <nav aria-label="Economic data categories" style={{display:"flex",gap:7,overflowX:"auto",paddingBottom:3}}>{groups.map(x=><button key={x} onClick={()=>setGroup(x)} style={{whiteSpace:"nowrap",border:"1px solid "+(group===x?"#0ea5e9":"#2b4057"),background:group===x?"#12334a":"#0d1726",color:group===x?"#bae6fd":"#a8b7c9",padding:"9px 12px",borderRadius:9,fontWeight:800,cursor:"pointer"}}>{x}</button>)}</nav>
  {group!=="All"&&<p style={{margin:"-4px 0 0",fontSize:12,color:"#9fb0c4",lineHeight:1.6}}>{descriptions[group]}</p>}
  <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,235px),1fr))",gap:10}}>
   {metrics.map(m=><article key={m.key} style={{background:"linear-gradient(145deg,#111d2d,#0b1421)",border:"1px solid #26384d",borderRadius:13,padding:14,display:"grid",gap:8,minWidth:0}}>
    <div style={{fontSize:11,color:"#8ca3bb",fontWeight:850,letterSpacing:.7}}>{m.group.toUpperCase()}</div>
    <div style={{fontSize:14,fontWeight:850,minHeight:34,lineHeight:1.3}}>{m.name}</div>
    {m.status==="available"?<><div style={{fontSize:24,fontWeight:900,fontVariantNumeric:"tabular-nums",color:"#e0f2fe"}}>{fmt(m.actual,m.unit)}</div><div style={{display:"flex",justifyContent:"space-between",gap:8,fontSize:11,color:"#9fb0c4"}}><span>Previous: {fmt(m.previous,m.key==="payrolls"?"thousand jobs added":m.unit)}</span><span>{m.period}</span></div>{m.change!==null&&<div style={{fontSize:12,color:m.change>0?"#86efac":m.change<0?"#fca5a5":"#cbd5e1"}}>Change: {fmt(m.change,m.key==="payrolls"?"thousand jobs added":m.unit)}</div>}</>:<div style={{fontSize:13,color:"#fbbf24"}}>Data temporarily unavailable</div>}
    <div style={{fontSize:10,color:"#647b93"}}>Source: {m.source}</div>
   </article>)}
  </div>
  <section style={{background:"#0d1726",border:"1px solid #26384d",borderRadius:15,padding:16,display:"grid",gap:10}}>
   <div style={{display:"flex",justifyContent:"space-between",gap:10,flexWrap:"wrap",alignItems:"center"}}><h3 style={{margin:0,fontSize:18}}>Upcoming US economic releases</h3><span style={{fontSize:11,color:"#8ca3bb"}}>BLS official calendar · Dubai time</span></div>
   {data?.calendar?.length?data.calendar.map((e,i)=><div key={e.release_at+i} style={{display:"flex",justifyContent:"space-between",gap:12,alignItems:"center",padding:"11px 0",borderTop:"1px solid #26384d",flexWrap:"wrap"}}><div style={{fontWeight:750,fontSize:13}}>{e.title}</div><div style={{fontSize:12,color:"#7dd3fc",fontVariantNumeric:"tabular-nums"}}>{localTime(e.release_at)}</div></div>):<div style={{fontSize:13,color:"#9fb0c4"}}>{loading?"Loading release schedule…":"No matching BLS releases are currently listed in the next 120 days."}</div>}
   <a href="https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm" target="_blank" rel="noreferrer" style={{fontSize:12,color:"#7dd3fc",textDecoration:"none",paddingTop:8}}>Federal Reserve FOMC meeting calendar ↗</a>
  </section>
  <section style={{background:"#0d1726",border:"1px solid #26384d",borderRadius:15,padding:15,display:"grid",gap:10}}>
   <h3 style={{margin:0,fontSize:17}}>Official economic release reports</h3>
   <p style={{margin:0,fontSize:12,color:"#9fb0c4",lineHeight:1.6}}>Open the source agency's full release tables, explanations and methodology from inside this workspace.</p>
   <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(210px,1fr))",gap:9}}>
    {[
     ["CPI & Core CPI","https://www.bls.gov/news.release/cpi.htm","BLS · Inflation report"],
     ["Employment Situation & Payrolls","https://www.bls.gov/news.release/empsit.htm","BLS · Jobs and unemployment"],
     ["Wages & Real Earnings","https://www.bls.gov/news.release/realer.htm","BLS · Earnings report"],
     ["Federal Reserve rate decisions","https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm","Federal Reserve · FOMC statements"],
     ["Retail sales","https://www.census.gov/retail/index.html","US Census Bureau · Consumer demand"],
     ["Industrial production & capacity","https://www.federalreserve.gov/releases/g17/","Federal Reserve · US production"],
     ["Crude oil supply report","https://www.eia.gov/petroleum/supply/weekly/","EIA · Weekly petroleum data"]
    ].map(([name,url,source])=><a key={name} href={url} target="_blank" rel="noreferrer" style={{display:"grid",gap:5,padding:12,border:"1px solid #2b4057",borderRadius:10,background:"#101e30",textDecoration:"none"}}><span style={{fontSize:13,fontWeight:850,color:"#dbeafe"}}>{name} ↗</span><span style={{fontSize:11,color:"#8ca3bb"}}>{source}</span></a>)}
   </div>
  </section>
  <section style={{background:"#0d1726",border:"1px solid #26384d",borderRadius:15,padding:15,display:"grid",gap:8}}>
   <div style={{fontWeight:850,fontSize:14}}>Data transparency</div>
   <p style={{margin:0,fontSize:12,color:"#9fb0c4",lineHeight:1.65}}>{data?.forecast_note||"Actual and previous values are sourced from official statistical agencies. Market-consensus forecasts are not supplied by these sources and will not be fabricated."}</p>
   <div style={{display:"flex",gap:12,flexWrap:"wrap"}}>{(data?.sources||[]).map(s=><a key={s.name} href={s.url} target="_blank" rel="noreferrer" style={{fontSize:11,color:"#7dd3fc"}}>{s.name} ↗</a>)}</div>
   <div style={{fontSize:10,color:"#647b93"}}>Data last fetched: {data?.updated_at?new Date(data.updated_at).toLocaleString("en-AE",{timeZone:"Asia/Dubai"}):"—"} · Refreshes every 15 minutes{lastRefresh?" · This page refreshed locally":""}</div>
  </section>
 </section>;
}
