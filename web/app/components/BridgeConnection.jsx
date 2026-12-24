"use client";

import { useCallback, useEffect, useState } from "react";

const panel = {background:"#111827",border:"1px solid #263244",borderRadius:14,padding:18};
const muted = {color:"#94a3b8",fontSize:13,lineHeight:1.6};
const button = {background:"#38bdf8",color:"#06111e",border:0,borderRadius:9,padding:"11px 15px",fontWeight:800,cursor:"pointer"};
const secondary = {...button,background:"#263244",color:"#e5e7eb"};
const code = {display:"block",whiteSpace:"pre-wrap",overflowWrap:"anywhere",background:"#080d18",border:"1px solid #334155",borderRadius:9,padding:13,color:"#bae6fd",fontSize:12,lineHeight:1.7};

export default function BridgeConnection({db, session, api, onMessage, onError}) {
  const [token,setToken] = useState("");
  const [busy,setBusy] = useState(false);
  const [status,setStatus] = useState(null);
  const [copied,setCopied] = useState(false);
  const loadStatus = useCallback(async () => {
    if(!session?.access_token || !api) return;
    try {
      const r = await fetch(api+"/v1/bridge/status",{headers:{Authorization:"Bearer "+session.access_token},cache:"no-store"});
      const j = await r.json();
      if(r.ok) setStatus(j);
      else if(r.status===404) setStatus({connected:false});
    } catch(e) { setStatus(null); }
  },[session?.access_token,api]);
  useEffect(()=>{loadStatus();const t=setInterval(loadStatus,10000);return()=>clearInterval(t);},[loadStatus]);
  async function generate() {
    if(!db) return onError?.("Supabase client is unavailable.");
    setBusy(true);
    try {
      const {data,error}=await db.rpc("create_my_mt5_bridge_token");
      if(error) throw error;
      if(!data) throw new Error("A personal token was not returned.");
      setToken(data);setCopied(false);
      onMessage?.("Your personal MT5 bridge token was generated. Copy it now and keep it private.");
      await loadStatus();
    } catch(e) { onError?.(e.message||String(e)); }
    finally { setBusy(false); }
  }
  async function revoke() {
    if(!db) return onError?.("Supabase client is unavailable.");
    if(!window.confirm("Revoke your current MT5 bridge token? Your Windows bridge will stop sending data until you generate a new token.")) return;
    setBusy(true);
    try {
      const {error}=await db.rpc("revoke_my_mt5_bridge_token");
      if(error) throw error;
      setToken("");setStatus({connected:false});
      onMessage?.("Your MT5 bridge token has been revoked.");
    } catch(e) { onError?.(e.message||String(e)); }
    finally { setBusy(false); }
  }
  const env = "API_BASE_URL=https://dxbbotsignals.onrender.com\nDXB_BRIDGE_TOKEN="+(token||"paste-your-personal-token-here")+"\nSYMBOLS=GOLD,EURUSD\nMT5_ACCOUNT_TYPE=Standard\nTIMEFRAMES=M1,M5,M15,M30,H1,H4,D1,W1,MN1\nBARS=300\nPOLL_SECONDS=15";
  async function copyConfig() {
    try { await navigator.clipboard.writeText(env);setCopied(true);onMessage?.("Bridge configuration copied. Paste it into your bridge/.env file."); }
    catch(e) { onError?.("Clipboard access was blocked. Select and copy the configuration manually."); }
  }
  return <div style={{display:"grid",gap:14}}>
    <section style={{...panel,borderColor:"#28516a",background:"linear-gradient(135deg,#102536,#111827 65%)"}}>
      <div style={{color:"#7dd3fc",fontSize:11,fontWeight:800,letterSpacing:2}}>PERSONAL MT5 CONNECTION</div>
      <h2 style={{fontSize:23,margin:"8px 0"}}>Connect your own MetaTrader 5</h2>
      <p style={muted}>Generate a private token for this DXB account. Your Windows bridge uses the public DXB API address and this personal token. It never needs our Render API key, Supabase secret key or your MT5 password.</p>
      <div style={{display:"flex",gap:10,alignItems:"center",flexWrap:"wrap",marginTop:14}}>
        <span style={{border:"1px solid "+(status?.connected?"#166534":"#854d0e"),background:status?.connected?"#052e22":"#422006",color:status?.connected?"#86efac":"#fcd34d",padding:"7px 11px",borderRadius:20,fontSize:12,fontWeight:800}}>{status?.connected?"BRIDGE DATA RECEIVED":"WAITING FOR BRIDGE"}</span>
        <span style={muted}>{status?.last_seen_at?"Last update: "+new Date(status.last_seen_at).toLocaleString():"No connection data received yet"}</span>
      </div>
      {status?.connected&&<p style={muted}>Open MT5 positions reported: {status.open_positions??0}</p>}
    </section>
    <section style={panel}>
      <h3 style={{margin:"0 0 8px",fontSize:17}}>01 · Generate your private token</h3>
      <p style={muted}>Only one active token is allowed per account. Generating a replacement invalidates the previous token immediately. The full token is shown only once and is not recoverable later.</p>
      <div style={{display:"flex",gap:9,flexWrap:"wrap",marginTop:12}}>
        <button disabled={busy} style={button} onClick={generate}>{busy?"Please wait…":"Generate personal connection token"}</button>
        <button disabled={busy} style={secondary} onClick={revoke}>Revoke token</button>
      </div>
      {token&&<div style={{marginTop:14}}>
        <div style={{fontSize:12,color:"#fbbf24",fontWeight:800,marginBottom:7}}>PRIVATE TOKEN · DO NOT SHARE</div>
        <code style={code}>{token}</code>
      </div>}
    </section>
    <section style={panel}>
      <h3 style={{margin:"0 0 8px",fontSize:17}}>02 · Configure your Windows bridge</h3>
      <ol style={{...muted,paddingLeft:20}}>
        <li>Install Windows 10/11, Python 3.11 (64-bit) and MetaTrader 5 desktop.</li>
        <li>Download the DXB BOT SIGNALS repository and open its <b>bridge</b> folder.</li>
        <li>Copy <b>.env.example</b> and rename the copy to <b>.env</b>.</li>
        <li>Paste the configuration below into the .env file. Replace the placeholder with your personal token.</li>
        <li>Open PowerShell in the bridge folder and install the packages.</li>
      </ol>
      <pre style={code}>{env}</pre>
      <button style={{...button,marginTop:10}} onClick={copyConfig}>Copy bridge configuration</button>
      {copied&&<span style={{...muted,marginLeft:10,color:"#86efac"}}>Copied</span>}
    </section>
    <section style={panel}>
      <h3 style={{margin:"0 0 8px",fontSize:17}}>03 · Install and start</h3>
      <pre style={code}>py -m venv .venv{"\n"}.\.venv\Scripts\Activate.ps1{"\n"}pip install -r requirements.txt{"\n"}python agent.py</pre>
      <p style={muted}>API endpoint: <b>https://dxbbotsignals.onrender.com</b></p>
      <p style={muted}>Health check: <a href="https://dxbbotsignals.onrender.com/health" target="_blank" rel="noreferrer" style={{color:"#7dd3fc"}}>Check DXB API status</a></p>
    </section>
    <section style={{...panel,borderColor:"#854d0e"}}>
      <h3 style={{margin:"0 0 8px",fontSize:17,color:"#fbbf24"}}>Security and availability</h3>
      <p style={muted}>Never share your token or commit your .env file to GitHub. If exposed, revoke it and generate a replacement. Your PC, MT5 terminal, internet connection and bridge process must remain running for live updates. This bridge currently transmits market/account data only; it does not execute trades.</p>
    </section>
  </div>;
}
