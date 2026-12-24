"use client";

import { useCallback, useEffect, useState } from "react";

const panel = {background:"#111827",border:"1px solid #263244",borderRadius:14,padding:18};
const muted = {color:"#94a3b8",fontSize:13,lineHeight:1.6};
const button = {background:"#38bdf8",color:"#06111e",border:0,borderRadius:9,padding:"11px 15px",fontWeight:800,cursor:"pointer"};
const secondary = {...button,background:"#263244",color:"#e5e7eb"};
const code = {display:"block",whiteSpace:"pre-wrap",overflowWrap:"anywhere",background:"#080d18",border:"1px solid #334155",borderRadius:9,padding:13,color:"#bae6fd",fontSize:12,lineHeight:1.7};

export default function CentralBridgeConnection({db,session,api,onMessage,onError}) {
  const [bridgeCode,setBridgeCode]=useState("");
  const [status,setStatus]=useState(null);
  const [copied,setCopied]=useState(false);
  const loadStatus=useCallback(async()=>{
    if(!session?.access_token||!api)return;
    try{
      const r=await fetch(api+"/v1/market/feed-status",{headers:{Authorization:"Bearer "+session.access_token},cache:"no-store"});
      const j=await r.json();
      if(r.ok)setStatus(j);
      else setStatus({connected:false,error:j.detail||"Unable to check central feed"});
    }catch(e){setStatus({connected:false,error:"API status unavailable"});}
  },[session?.access_token,api]);
  useEffect(()=>{loadStatus();const t=setInterval(loadStatus,10000);return()=>clearInterval(t);},[loadStatus]);
  const env="API_BASE_URL=https://dxbbotsignals.onrender.com\nDXB_CENTRAL_BRIDGE_CODE="+(bridgeCode||"paste-your-admin-central-bridge-code-here")+"\nALL_SYMBOLS=true\nSYMBOL_REFRESH_SECONDS=300\nTIMEFRAMES=M1,M5,M15,M30,H1,H4,D1,W1,MN1\nBARS=300\nPOLL_SECONDS=10";
  async function copyConfig(){
    try{await navigator.clipboard.writeText(env);setCopied(true);onMessage?.("Central bridge configuration copied. Paste it into bridge/.env.");}
    catch(e){onError?.("Clipboard access was blocked. Select and copy the configuration manually.");}
  }
  return <div style={{display:"grid",gap:14}}>
    <section style={{...panel,borderColor:"#28516a",background:"linear-gradient(135deg,#102536,#111827 65%)"}}>
      <div style={{color:"#7dd3fc",fontSize:11,fontWeight:800,letterSpacing:2}}>DXB CENTRAL MARKET FEED</div>
      <h2 style={{fontSize:23,margin:"8px 0"}}>Your MT5 terminal powers the market feed</h2>
      <p style={muted}>Connect one administrator-controlled XM MT5 terminal. DXB publishes market candles, broker Bid/Ask quotes and contract specifications to eligible members. Customer account balances, open positions, login details and trading credentials are not sent to the shared feed. The current website quote panel is configured to validate XM broker specifications.</p>
      <div style={{display:"flex",gap:10,alignItems:"center",flexWrap:"wrap",marginTop:14}}>
        <span style={{border:"1px solid "+(status?.connected?"#166534":"#854d0e"),background:status?.connected?"#052e22":"#422006",color:status?.connected?"#86efac":"#fcd34d",padding:"7px 11px",borderRadius:20,fontSize:12,fontWeight:800}}>{status?.connected?"CENTRAL FEED LIVE":"WAITING FOR CENTRAL MT5"}</span>
        <span style={muted}>{status?.last_seen_at?"Last update: "+new Date(status.last_seen_at).toLocaleString():"No central data received yet"}</span>
      </div>
      {status?.connected&&<p style={muted}>Symbols: {status.symbols??0} · Timeframe feeds: {status.timeframes??0}</p>}
      {status?.error&&<p style={{...muted,color:"#fca5a5"}}>{status.error}</p>}
    </section>
    <section style={panel}>
      <h3 style={{margin:"0 0 8px",fontSize:17}}>01 · Central bridge validation code</h3>
      <p style={muted}>This shared alphanumeric code is checked by the DXB API before it accepts MT5 market data. It is configured privately in Render and must match the code in your Windows bridge. Do not publish it or send it to other users.</p>
      <label style={{display:"block",fontSize:13,color:"#cbd5e1",marginTop:11}}>Admin central bridge code
        <input type="password" autoComplete="off" value={bridgeCode} onChange={e=>setBridgeCode(e.target.value)} placeholder="Enter the 16-character code" style={{display:"block",width:"100%",boxSizing:"border-box",background:"#080d18",border:"1px solid #334155",borderRadius:9,padding:12,color:"#e5e7eb",marginTop:6}} />
      </label>
      <div style={{display:"flex",gap:9,flexWrap:"wrap",marginTop:12}}>
        <button style={secondary} onClick={loadStatus}>Refresh feed status</button>
      </div>
      <p style={{...muted,marginTop:10}}>To rotate the code, change DXB_CENTRAL_BRIDGE_CODE in the Render API service environment, deploy, then enter the new code here and update the Windows .env file.</p>
    </section>
    <section style={panel}>
      <h3 style={{margin:"0 0 8px",fontSize:17}}>02 · Configure your Windows PC</h3>
      <ol style={{...muted,paddingLeft:20}}>
        <li>Use your Windows 10/11 PC with XM MetaTrader 5 desktop logged in to the broker account supplying the shared prices.</li>
        <li>Install Python 3.11 (64-bit), then <a href="https://github.com/forexsignaldxb/DxbBotSignals/archive/refs/heads/main.zip" target="_blank" rel="noreferrer" style={{color:"#7dd3fc"}}>download the DXB BOT SIGNALS bridge files</a> and open the <b>bridge</b> folder.</li>
        <li>Copy <b>.env.example</b> to <b>.env</b>, then paste the configuration below. Enter the same administrator code in the configuration above.</li>
        <li>The bridge discovers all eligible MT5 instruments automatically and excludes stocks/shares. Add only symbols you are authorised to redistribute.</li>
      </ol>
      <pre style={code}>{env}</pre>
      <button style={{...button,marginTop:10}} onClick={copyConfig}>Copy central bridge configuration</button>
      {copied&&<span style={{...muted,marginLeft:10,color:"#86efac"}}>Copied</span>}
    </section>
    <section style={panel}>
      <h3 style={{margin:"0 0 8px",fontSize:17}}>03 · Install and start the central feed</h3>
      <pre style={code}>py -m venv .venv{"\n"} .\\.venv\\Scripts\\Activate.ps1{"\n"}pip install -r requirements.txt{"\n"}python agent.py</pre>
      <p style={muted}>API: <b>https://dxbbotsignals.onrender.com</b> · <a href="https://dxbbotsignals.onrender.com/health" target="_blank" rel="noreferrer" style={{color:"#7dd3fc"}}>Check API health</a></p>
      <p style={muted}>Keep the PC powered on, MT5 logged in, and the Python bridge running. Configure Windows Task Scheduler for automatic startup after you verify the connection manually.</p>
    </section>
    <section style={{...panel,borderColor:"#854d0e"}}>
      <h3 style={{margin:"0 0 8px",fontSize:17,color:"#fbbf24"}}>Data sharing and safety</h3>
      <p style={muted}>This central bridge publishes market prices, historical candles and symbol specifications only. It does not publish your account balance, equity, open positions, MT5 password or execute trades. Members see the shared feed subject to their access permissions. Confirm that your broker agreement permits redistribution of its market data before enabling customer access.</p>
    </section>
  </div>;
}
