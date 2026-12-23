async function getSignals() {
  const base = process.env.NEXT_PUBLIC_API_URL;
  if (!base) return {items:[], error:"Set NEXT_PUBLIC_API_URL to your Render API URL."};
  try {
    const r = await fetch(`${base}/v1/signals`, {cache:"no-store"});
    if (!r.ok) throw new Error(`API returned ${r.status}`);
    return await r.json();
  } catch (e) { return {items:[], error:e.message}; }
}
export default async function Home() {
  const data = await getSignals();
  return <main style={{maxWidth:1200,margin:"0 auto",padding:28}}>
    <header style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:16,flexWrap:"wrap"}}>
      <div><div style={{color:"#7dd3fc",fontSize:12,letterSpacing:2}}>DIRHAM • MARKETS</div><h1 style={{margin:"8px 0"}}>Forex Signal Engine</h1><p style={{color:"#94a3b8"}}>Market analysis · Signals only · MT5 bridge</p></div>
      <span style={{border:"1px solid #334155",borderRadius:20,padding:"8px 12px",color:"#fbbf24"}}>PAPER / SIGNAL MODE</span>
    </header>
    <section style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(180px,1fr))",gap:12,marginTop:24}}>
      {["Gold","Forex","Indices","Crypto"].map(x=><div key={x} style={{background:"#111827",border:"1px solid #263244",borderRadius:12,padding:18}}><small style={{color:"#94a3b8"}}>MARKET</small><h2>{x}</h2><span style={{color:"#64748b"}}>Awaiting MT5 feed</span></div>)}
    </section>
    <section style={{marginTop:24,background:"#111827",border:"1px solid #263244",borderRadius:12,padding:20}}>
      <h2>Latest analysis</h2>
      {data.error && <p style={{color:"#fbbf24"}}>{data.error}</p>}
      {!data.items?.length && <p style={{color:"#94a3b8"}}>No market data received yet. Start the Windows bridge after configuring the API.</p>}
      {data.items?.map(x=><div key={`${x.symbol}-${x.timeframe}`} style={{borderTop:"1px solid #263244",padding:"14px 0",display:"flex",justifyContent:"space-between",gap:12,flexWrap:"wrap"}}>
        <b>{x.symbol} · {x.timeframe}</b><span>{x.analysis?.trend}</span><strong style={{color:x.analysis?.signal==="BUY_CANDIDATE"?"#34d399":x.analysis?.signal==="SELL_CANDIDATE"?"#fb7185":"#fbbf24"}}>{x.analysis?.signal}</strong><span>{x.last_price}</span>
      </div>)}
    </section>
    <p style={{color:"#64748b",fontSize:12,marginTop:24}}>Tick volume is broker-provided activity, not centralized traded volume. Signals are analytical candidates, not financial advice.</p>
  </main>;
}
