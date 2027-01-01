"use client";
import { useCallback, useEffect, useState } from "react";

const panel={background:"linear-gradient(145deg,rgba(17,27,43,.98),rgba(10,17,29,.98))",border:"1px solid #26384d",borderRadius:16,padding:18};
const button={border:"1px solid #31506b",borderRadius:10,padding:"10px 13px",background:"#10243a",color:"#dbeafe",fontWeight:750,cursor:"pointer"};
const input={width:"100%",boxSizing:"border-box",background:"#08111f",border:"1px solid #34465d",borderRadius:9,padding:11,color:"#e5e7eb",marginTop:6};
const money=v=>Number(v||0).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
const key=()=>globalThis.crypto?.randomUUID?.()||("dxb-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2));

export default function DemoAccounts({api,token}){
 const [accounts,setAccounts]=useState([]),[defaultId,setDefaultId]=useState(null),[loading,setLoading]=useState(true);
 const [working,setWorking]=useState(""),[targets,setTargets]=useState({}),[notice,setNotice]=useState(""),[error,setError]=useState("");
 const request=useCallback(async(path,options={})=>{
  if(!api)throw new Error("The API URL is not configured.");
  if(!token)throw new Error("Your session has expired. Sign in again.");
  const response=await fetch(api+path,{...options,headers:{Accept:"application/json",Authorization:"Bearer "+token,...(options.body?{"Content-Type":"application/json"}:{}),...(options.headers||{})},cache:"no-store"});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data.detail||data.message||("Request failed (HTTP "+response.status+")."));
  return data;
 },[api,token]);
 const refresh=useCallback(async()=>{
  setLoading(true);setError("");
  try{const data=await request("/v1/demo-accounts");setAccounts(Array.isArray(data.items)?data.items:[]);setDefaultId(data.default_account_id||null);}
  catch(e){setError(e.message||"Could not load demo accounts.");}
  finally{setLoading(false);}
 },[request]);
 useEffect(()=>{refresh();},[refresh]);
 const run=async(id,fn,message)=>{
  setWorking(id);setError("");setNotice("");
  try{await fn();const data=await request("/v1/demo-accounts");setAccounts(data.items||[]);setDefaultId(data.default_account_id||null);setNotice(message);}
  catch(e){setError(e.message||"Request failed.");}
  finally{setWorking("");}
 };
 const active=accounts.filter(a=>a.status==="active").length;
 return <section style={{display:"grid",gap:14}}>
  <section style={panel}>
   <div style={{color:"#7dd3fc",fontSize:11,fontWeight:900,letterSpacing:2}}>DEMO ACCOUNT CENTRE</div>
   <h2 style={{margin:"7px 0",fontSize:23}}>Your demo accounts</h2>
   <p style={{color:"#94a3b8",lineHeight:1.6}}>Each account starts with $2,000. Keep up to three active accounts and reload to a maximum balance of $5,000. Simulated funds only; this page does not place broker orders.</p>
   <div style={{display:"flex",gap:10,flexWrap:"wrap",alignItems:"center"}}>
    <span style={{color:"#cbd5e1",fontSize:13}}>{active} of 3 active accounts</span>
    <button style={button} disabled={!!working||loading||active>=3} onClick={()=>run("create",()=>request("/v1/demo-accounts",{method:"POST",headers:{"Idempotency-Key":key()}}),"Demo account created with $2,000.00.")}>＋ Create demo account</button>
    <button style={button} disabled={!!working||loading} onClick={refresh}>Refresh</button>
   </div>
  </section>
  {notice&&<div role="status" style={{...panel,borderColor:"#23634f",color:"#a7f3d0"}}>{notice}</div>}
  {error&&<div role="alert" style={{...panel,borderColor:"#7f3341",color:"#fecaca"}}>{error}</div>}
  {loading?<section style={panel}>Loading your demo accounts…</section>:accounts.length===0?<section style={panel}>No demo accounts yet. Create your first account to receive the $2,000 starting balance.</section>:
   <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,300px),1fr))",gap:12}}>
    {accounts.map(a=>{const activeAccount=a.status==="active",isDefault=a.id===defaultId||a.is_default;
     return <article key={a.id} style={{...panel,borderColor:isDefault?"#287e68":"#26384d",opacity:activeAccount?1:.72}}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10}}>
       <strong style={{fontSize:18,color:"#f0c45a"}}>{a.account_code}</strong>
       <span style={{fontSize:11,fontWeight:800,color:activeAccount?"#86efac":"#cbd5e1"}}>{activeAccount?"ACTIVE":"CLOSED"}</span>
      </div>
      <div style={{color:"#94a3b8",fontSize:12,marginTop:10}}>Demo balance</div>
      <div style={{fontSize:30,fontWeight:900}}>{"$"+money(a.balance)}</div>
      <div style={{color:"#94a3b8",fontSize:12}}>Leverage 1:{a.leverage||1000} · Simulated funds</div>
      {isDefault&&<div style={{color:"#6ee7b7",fontSize:12,fontWeight:800,marginTop:10}}>✓ DEFAULT ACCOUNT</div>}
      {activeAccount&&<div style={{display:"grid",gap:9,marginTop:14}}>
       {!isDefault&&<button style={button} disabled={!!working} onClick={()=>run("default-"+a.id,()=>request("/v1/demo-accounts/default",{method:"PUT",body:JSON.stringify({account_id:a.id})}),a.account_code+" is now the default account.")}>Set as default</button>}
       <label style={{color:"#cbd5e1",fontSize:12}}>Reload target balance (maximum $5,000)
        <input type="number" min={Number(a.balance)+.01} max="5000" step=".01" style={input} value={targets[a.id]??""} onChange={e=>setTargets(old=>({...old,[a.id]:e.target.value}))} placeholder={"Current $"+money(a.balance)}/>
       </label>
       <button style={button} disabled={!!working||!targets[a.id]} onClick={()=>{
        const amount=Number(targets[a.id]);
        if(!Number.isFinite(amount)||amount<=Number(a.balance)||amount>5000){setError("Enter a target above the current balance and no higher than $5,000.");return;}
        run("reload-"+a.id,()=>request("/v1/demo-accounts/"+a.id+"/reload",{method:"POST",headers:{"Idempotency-Key":key()},body:JSON.stringify({target_balance:amount.toFixed(2)})}),"Balance updated to $"+money(amount)+". Ledger entry recorded.");
       }}>Reload balance</button>
       <button style={{...button,color:"#fca5a5",borderColor:"#713b47"}} disabled={!!working} onClick={()=>{
        if(window.confirm("Close "+a.account_code+" permanently? Pending and open trades must be resolved first."))run("close-"+a.id,()=>request("/v1/demo-accounts/"+a.id+"/close",{method:"POST"}),a.account_code+" closed. History retained.");
       }}>Request account closure</button>
      </div>}
      <div style={{color:"#64748b",fontSize:11,marginTop:13}}>Created {a.created_at?new Date(a.created_at).toLocaleDateString():"—"}{a.closed_at?" · Closed "+new Date(a.closed_at).toLocaleDateString():""}</div>
     </article>;
    })}
   </div>}
  <div style={{...panel,color:"#94a3b8",fontSize:12,lineHeight:1.6}}>Closure is permanent. Pending or open demo trades must be resolved before closure. Closed accounts and their ledger history remain stored.</div>
 </section>;
}
