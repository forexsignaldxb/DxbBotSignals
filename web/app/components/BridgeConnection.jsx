"use client";

import { useCallback, useEffect, useState } from "react";

const panel = {background:"#111827",border:"1px solid #263244",borderRadius:14,padding:18};
const muted = {color:"#94a3b8",fontSize:13,lineHeight:1.6};
const button = {background:"#38bdf8",color:"#06111e",border:0,borderRadius:9,padding:"11px 15px",fontWeight:800,cursor:"pointer"};
const secondary = {...button,background:"#263244",color:"#e5e7eb"};
const code = {display:"block",whiteSpace:"pre-wrap",overflowWrap:"anywhere",background:"#080d18",border:"1px solid #334155",borderRadius:9,padding:13,color:"#bae6fd",fontSize:12,lineHeight:1.7};

export default function BridgeConnection({db,session,api,onMessage,onError}) {
  const [token,setToken]=useState("");
  const [busy,setBusy]=useState(false);
  const [status,setStatus]=useState(null);
  const [snapshot,setSnapshot]=useState(null);
  const [copied,setCopied]=useState(false);
  const [expiresAt,setExpiresAt]=useState(null);
  const [tokenActive,setTokenActive]=useState(false);
  const [secondsLeft,setSecondsLeft]=useState(0);

  const loadTokenStatus=useCallback(async()=>{
    if(!db||!session?.access_token)return;
    const {data,error}=await db.rpc("get_my_mt5_bridge_token_status");
    if(error)throw error;
    const row=Array.isArray(data)?data[0]:data;
    if(row?.active){
      setTokenActive(true);
      setExpiresAt(row.expires_at ? new Date(row.expires_at).getTime() : null);
    }else{
      setTokenActive(false);
      setExpiresAt(null);
      setSecondsLeft(0);
      setToken("");
    }
  },[db,session?.access_token]);

  useEffect(()=>{
    if(!session?.access_token)return;
    loadTokenStatus().catch(error=>onError?.(error.message||String(error)));
  },[session?.access_token,loadTokenStatus]);

  useEffect(()=>{
    if(!expiresAt){setSecondsLeft(0);return;}
    const tick=()=>{
      const left=Math.max(0,Math.ceil((expiresAt-Date.now())/1000));
      setSecondsLeft(left);
      if(left===0){setToken("");setExpiresAt(null);setCopied(false);}
    };
    tick();
    const timer=setInterval(tick,1000);
    return()=>clearInterval(timer);
  },[expiresAt]);

  const loadStatus=useCallback(async()=>{
    if(!session?.access_token||!api)return;
    try{
      const response=await fetch(api+"/v1/bridge/status",{headers:{Authorization:"Bearer "+session.access_token},cache:"no-store"});
      const data=await response.json();
      if(response.ok)setStatus(data);
      else setStatus({connected:false,error:data.detail||"Unable to check bridge status"});
      const accountResponse=await fetch(api+"/v1/market/positions",{headers:{Authorization:"Bearer "+session.access_token},cache:"no-store"});
      if(accountResponse.ok)setSnapshot(await accountResponse.json());
      else if(accountResponse.status===404)setSnapshot(null);
    }catch(error){setStatus({connected:false,error:"API status unavailable"});}
  },[session?.access_token,api]);

  useEffect(()=>{
    loadStatus();
    const timer=setInterval(loadStatus,10000);
    return()=>clearInterval(timer);
  },[loadStatus]);

  async function generate(){
    if(!db)return onError?.("Supabase client is unavailable.");
    setBusy(true);
    try{
      const {data,error}=await db.rpc("create_my_mt5_bridge_token");
      if(error)throw error;
      if(!data)throw new Error("A personal token was not returned.");
      setToken(data);
      setCopied(false);
      const {data:statusData,error:statusError}=await db.rpc("get_my_mt5_bridge_token_status");
      if(statusError)throw statusError;
      const statusRow=Array.isArray(statusData)?statusData[0]:statusData;
      if(!statusRow?.active)throw new Error("Token was created but its active status could not be confirmed. Refresh the bridge panel before using it.");
      setTokenActive(true);
      setExpiresAt(statusRow.expires_at ? new Date(statusRow.expires_at).getTime() : null);
      onMessage?.("Personal MT5 bridge token generated. It expires in 10 minutes; copy it now and keep it private.");
    }catch(error){onError?.(error.message||String(error));}
    finally{setBusy(false);}
  }

  async function revoke(){
    if(!db)return onError?.("Supabase client is unavailable.");
    if(!window.confirm("Revoke your personal MT5 bridge token? The Windows bridge will stop sending account data."))return;
    setBusy(true);
    try{
      const {error}=await db.rpc("revoke_my_mt5_bridge_token");
      if(error)throw error;
      setToken("");
      setExpiresAt(null);
      setSecondsLeft(0);
      setTokenActive(false);
      setStatus({connected:false});
      setSnapshot(null);
      onMessage?.("Your personal MT5 bridge token was revoked.");
    }catch(error){onError?.(error.message||String(error));}
    finally{setBusy(false);}
  }

  const env="API_BASE_URL=https://dxbbotsignals.onrender.com\nDXB_BRIDGE_TOKEN="+(token||"paste-your-personal-token-here")+"\nSYMBOLS=GOLD,EURUSD\nMT5_ACCOUNT_TYPE=Standard\nPOLL_SECONDS=10";

  async function copyConfig(){
    try{
      await navigator.clipboard.writeText(env);
      setCopied(true);
      onMessage?.("Personal bridge configuration copied. Paste it into your .env file.");
    }catch(error){onError?.("Clipboard access was blocked. Select and copy the configuration manually.");}
  }

  return <div style={{display:"grid",gap:14}}>
    <section style={{...panel,borderColor:"#28516a",background:"linear-gradient(135deg,#102536,#111827 65%)"}}>
      <div style={{color:"#7dd3fc",fontSize:11,fontWeight:800,letterSpacing:2}}>MEMBER PERSONAL MT5 CONNECTION</div>
      <h2 style={{fontSize:23,margin:"8px 0"}}>Connect your own MetaTrader 5</h2>
      <p style={muted}>This bridge runs on your Windows PC and reads the MT5 terminal you have already signed in to. DXB does not ask you to enter your MT5 password on the website. Your private token identifies your DXB account.</p>
      <div style={{display:"flex",gap:10,alignItems:"center",flexWrap:"wrap",marginTop:14}}>
        <span style={{border:"1px solid "+(status?.connected?"#166534":"#854d0e"),background:status?.connected?"#052e22":"#422006",color:status?.connected?"#86efac":"#fcd34d",padding:"7px 11px",borderRadius:20,fontSize:12,fontWeight:800}}>{status?.connected?"PERSONAL BRIDGE CONNECTED":"WAITING FOR YOUR MT5 BRIDGE"}</span>
        <span style={muted}>{status?.last_seen_at?"Last update: "+new Date(status.last_seen_at).toLocaleString():"No account data received yet"}</span>
      </div>
      {status?.connected&&<div style={{...muted,marginTop:10}}>Open positions reported: {status.open_positions??0}</div>}
      {snapshot&&<div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(140px,1fr))",gap:9,marginTop:14}}>
        {[["MT5 BALANCE",snapshot.balance,snapshot.currency],["MT5 EQUITY",snapshot.equity,snapshot.currency],["FREE MARGIN",snapshot.free_margin,snapshot.currency],["OPEN POSITIONS",(snapshot.positions||[]).length,""]].map(([label,value,currency])=><div key={label} style={{background:"#080d18",border:"1px solid #263244",borderRadius:9,padding:12}}><div style={muted}>{label}</div><b style={{fontSize:18}}>{typeof value==="number"?value.toFixed(2):value} {currency}</b></div>)}
      </div>}
      {snapshot?.positions?.length>0&&<div style={{overflowX:"auto",marginTop:12}}><table style={{width:"100%",borderCollapse:"collapse",fontSize:12,minWidth:520}}><thead><tr>{["Ticket","Symbol","Side","Lots","Entry","Profit","SL","TP"].map(x=><th key={x} style={{textAlign:"left",padding:8,borderBottom:"1px solid #334155",color:"#94a3b8"}}>{x}</th>)}</tr></thead><tbody>{snapshot.positions.map(position=><tr key={position.ticket}>{[position.ticket,position.symbol,position.side,position.volume,position.price_open,position.profit,position.stop_loss,position.take_profit].map((value,index)=><td key={index} style={{padding:8,borderBottom:"1px solid #1f2937",whiteSpace:"nowrap"}}>{typeof value==="number"?value.toFixed(index===0?0:2):value}</td>)}</tr>)}</tbody></table></div>}
      {status?.error&&<p style={{...muted,color:"#fca5a5"}}>{status.error}</p>}
      <button style={{...secondary,marginTop:12}} onClick={loadStatus}>Refresh connection status</button>
    </section>

    <section style={panel}>
      <h3 style={{margin:"0 0 8px",fontSize:17}}>01 · Generate your private connection token</h3>
      <p style={muted}>Only one active token is allowed per DXB account. The token remains valid until you revoke it or generate a replacement. Signing out does not revoke it. The full token is shown once; the database stores only its hash.</p>
      <div style={{display:"flex",gap:9,flexWrap:"wrap",marginTop:12}}>
        <button disabled={busy} style={button} onClick={generate}>{busy?"Please wait…":"Generate personal bridge token"}</button>
        <button disabled={busy} style={secondary} onClick={revoke}>Revoke token</button>
      </div>
      {token&&<div style={{marginTop:14}}>
        <div style={{fontSize:12,color:"#fbbf24",fontWeight:800,marginBottom:7}}>PRIVATE TOKEN · DO NOT SHARE</div>
        <code style={code}>{token}</code>
      </div>}
      {expiresAt&&secondsLeft>0&&<div role="status" style={{marginTop:12,padding:12,border:"1px solid #854d0e",borderRadius:9,background:"#241b0b",color:"#fcd34d",fontWeight:800}}>
        TOKEN EXPIRES IN {String(Math.floor(secondsLeft/60)).padStart(2,"0")}:{String(secondsLeft%60).padStart(2,"0")}
        <div style={{...muted,fontWeight:400,marginTop:4}}>Expiry is enforced by the server. Refreshing this page does not restart the 10-minute period. When you revoke or replace it, update DXB_BRIDGE_TOKEN in your Windows .env.personal file and restart personal_agent.py.</div>
      </div>}
      {!token&&!tokenActive&&<p style={{...muted,marginTop:12}}>No active personal token is available. Generate one when you are ready to connect MT5.</p>}
    </section>

    <section style={panel}>
      <h3 style={{margin:"0 0 8px",fontSize:17}}>02 · Prepare the Windows bridge</h3>
      <ol style={{...muted,paddingLeft:20}}>
        <li>Use Windows 10/11 with Python 3.11 (64-bit) and MetaTrader 5 desktop.</li>
        <li>Sign in to your own MT5 account in the desktop terminal. Start with a demo account.</li>
        <li><a href="https://github.com/forexsignaldxb/DxbBotSignals/archive/refs/heads/main.zip" target="_blank" rel="noreferrer" style={{color:"#7dd3fc"}}>Download DXB BOT SIGNALS files</a> and open the <b>bridge</b> folder.</li>
        <li>Copy <b>.env.personal.example</b> to <b>.env</b>, then paste your personal token into <b>DXB_BRIDGE_TOKEN</b>.</li>
        <li>Set <b>SYMBOLS</b> to exact names shown in your own MT5 Market Watch. Set <b>MT5_ACCOUNT_TYPE</b> to Standard or Micro.</li>
      </ol>
      <pre style={code}>{env}</pre>
      <button style={{...button,marginTop:10}} onClick={copyConfig}>Copy personal bridge configuration</button>
      {copied&&<span style={{...muted,marginLeft:10,color:"#86efac"}}>Copied</span>}
    </section>

    <section style={panel}>
      <h3 style={{margin:"0 0 8px",fontSize:17}}>03 · Install and start on Windows</h3>
      <pre style={code}>py -m venv .venv{"\n"}.\.venv\Scripts\Activate.ps1{"\n"}pip install -r requirements.txt{"\n"}python personal_agent.py</pre>
      <p style={muted}>API: <b>https://dxbbotsignals.onrender.com</b> · <a href="https://dxbbotsignals.onrender.com/health" target="_blank" rel="noreferrer" style={{color:"#7dd3fc"}}>Check API health</a></p>
      <p style={muted}>Keep your PC awake, MT5 logged in, internet connected and this bridge running. After the first successful manual test, configure Windows Task Scheduler to start it automatically.</p>
    </section>

    <section style={{...panel,borderColor:"#854d0e"}}>
      <h3 style={{margin:"0 0 8px",fontSize:17,color:"#fbbf24"}}>What this version can and cannot do</h3>
      <p style={muted}>It sends your own account balance, equity, margin, open positions and selected broker symbol specifications to your signed-in DXB dashboard. Your MT5 password is not sent to DXB.</p>
      <p style={muted}>This is reporting-only. It cannot open, modify or close trades. Your Windows PC, MT5 terminal, internet and bridge must remain running for updates. Never share your token or commit your real .env file to GitHub.</p>
    </section>
  </div>;
}
