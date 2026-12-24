"use client";

import { useMemo, useState } from "react";

const styles = {
  panel:{background:"#111827",border:"1px solid #263244",borderRadius:15,padding:18},
  input:{width:"100%",boxSizing:"border-box",background:"#080d18",border:"1px solid #334155",borderRadius:9,padding:12,color:"#e5e7eb",marginTop:6},
  muted:{color:"#94a3b8",fontSize:13},
  label:{display:"block",fontSize:13,color:"#cbd5e1"}
};

function defaults(symbol, category) {
  if(category?.startsWith("Forex")) return {contract:100000,step:symbol.endsWith("JPY")?0.01:0.0001,currency:symbol.slice(-3)};
  if(category==="Metals") return {contract:symbol==="SILVER"?5000:100,step:symbol==="SILVER"?0.001:0.01,currency:symbol==="XAUEUR"?"EUR":"USD"};
  if(category==="Crypto") return {contract:1,step:0.01,currency:symbol.slice(-3)};
  return {contract:1,step:0.01,currency:"USD"};
}

export default function ProfitLossCalculator({instruments=[]}) {
  const [symbol,setSymbol]=useState("EURUSD");
  const [direction,setDirection]=useState("LONG");
  const [entry,setEntry]=useState("");
  const [exit,setExit]=useState("");
  const [lots,setLots]=useState("0.10");
  const selected=instruments.find(x=>x.symbol===symbol)||instruments[0]||{symbol:"EURUSD",category:"Forex majors"};
  const base=defaults(selected.symbol,selected.category);
  const [contract,setContract]=useState(String(base.contract));
  const [customStep,setCustomStep]=useState(String(base.step));
  const valid=Number(entry)>0&&Number(exit)>0&&Number(lots)>0&&Number(contract)>0&&Number(customStep)>0;
  const result=useMemo(()=>{
    if(!valid)return null;
    const delta=(Number(exit)-Number(entry))*(direction==="LONG"?1:-1);
    const amount=delta*Number(lots)*Number(contract);
    return {amount,ticks:delta/Number(customStep),delta};
  },[entry,exit,lots,contract,customStep,direction,valid]);
  const money=n=>new Intl.NumberFormat(undefined,{minimumFractionDigits:2,maximumFractionDigits:2}).format(n);
  const field=(label,value,onChange,type="number",step="any")=><label style={styles.label}>{label}<input style={styles.input} type={type} step={step} value={value} onChange={e=>onChange(e.target.value)} /></label>;
  return <section style={{...styles.panel,display:"grid",gap:15}}>
    <div><h2 style={{fontSize:20,margin:"0 0 6px"}}>Profit / Loss Calculator</h2><p style={styles.muted}>Estimate gross trade P/L from your instrument, direction, entry, exit and lot size.</p></div>
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(180px,1fr))",gap:12}}>
      <label style={styles.label}>Instrument<select style={styles.input} value={symbol} onChange={e=>{const next=instruments.find(x=>x.symbol===e.target.value);setSymbol(e.target.value);const d=defaults(e.target.value,next?.category);setContract(String(d.contract));setCustomStep(String(d.step));}}>{instruments.map(x=><option key={x.symbol} value={x.symbol}>{x.symbol} · {x.category}</option>)}</select></label>
      <label style={styles.label}>Position<select style={styles.input} value={direction} onChange={e=>setDirection(e.target.value)}><option value="LONG">Long / Buy</option><option value="SHORT">Short / Sell</option></select></label>
      {field("Entry price",entry,setEntry)}
      {field("Exit price",exit,setExit)}
      {field("Lot size",lots,setLots)}
      {field("Contract size per 1.00 lot",contract,setContract)}
      {field("Pip / point size",customStep,setCustomStep)}
    </div>
    {result?<div style={{background:"#080f1c",border:"1px solid #334155",borderRadius:12,padding:16}}>
      <div style={{...styles.muted,marginBottom:6}}>ESTIMATED GROSS {result.amount>=0?"PROFIT":"LOSS"}</div>
      <div style={{fontSize:"clamp(28px,5vw,40px)",fontWeight:850,color:result.amount>=0?"#34d399":"#fb7185"}}>{result.amount>=0?"+":"−"}{money(Math.abs(result.amount))} {base.currency}</div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(130px,1fr))",gap:10,marginTop:14}}>
        <div><div style={styles.muted}>Price movement</div><b>{result.delta>=0?"+":""}{result.delta.toFixed(6)}</b></div>
        <div><div style={styles.muted}>Pips / points</div><b>{result.ticks>=0?"+":""}{result.ticks.toFixed(1)}</b></div>
        <div><div style={styles.muted}>Position size</div><b>{money(Number(lots)*Number(contract))} units</b></div>
      </div>
    </div>:<div style={{background:"#080f1c",border:"1px solid #334155",borderRadius:10,padding:14,color:"#94a3b8",fontSize:13}}>Enter valid entry and exit prices and a lot size to calculate your estimate.</div>}
    <p style={{...styles.muted,margin:0,lineHeight:1.6}}>Calculation: (Exit − Entry) × contract size × lots, reversed for Short. Defaults are illustrative: Forex 100,000 units per lot; Gold 100 oz; Silver 5,000 oz; crypto 1 coin; commodities 1 unit. Check and adjust contract size and pip/point size to match your broker's exact symbol specifications. Result excludes spread, commission, swaps, slippage and account-currency conversion. This is an estimate, not a guaranteed broker result.</p>
  </section>;
}
