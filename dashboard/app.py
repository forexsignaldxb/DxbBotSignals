"""Local Streamlit analysis dashboard. Read-only MT5 data; signals only."""
import streamlit as st
import plotly.graph_objects as go
from market_data import initialize_mt5, shutdown_mt5, available_symbols, get_candles, TIMEFRAME_MAP
from indicators.technical import add_technical_indicators, latest_signal
from indicators.pivots import pivots_from_previous_day
import MetaTrader5 as mt5

st.set_page_config(page_title="Forex Signal Provider", page_icon="📈", layout="wide")
st.title("Advanced Forex Signal Provider")
st.caption("XM MT5 market analysis · PPS · Signals only · No automatic execution")

@st.cache_resource
def connect_terminal():
    initialize_mt5()
    return True

try:
    connect_terminal()
    connected = True
except Exception as exc:
    connected = False
    st.error(f"MT5 connection failed: {exc}")

if connected:
    candidates = available_symbols()
    preferred = [s for s in candidates if any(k in s.upper() for k in ("GOLD","EURUSD","GBPUSD","US30","BTC"))]
    symbols = preferred or candidates
    if not symbols:
        st.warning("No symbols found. Check that MT5 is logged in and Market Watch is populated.")
        st.stop()
    c1,c2,c3 = st.columns(3)
    symbol = c1.selectbox("Market / symbol", symbols, index=symbols.index("GOLD") if "GOLD" in symbols else 0)
    timeframe = c2.selectbox("Timeframe", list(TIMEFRAME_MAP.keys()), index=list(TIMEFRAME_MAP.keys()).index("M15"))
    bars = c3.selectbox("History bars", [200,300,500,1000], index=1)
    try:
        raw = get_candles(symbol, timeframe, bars, completed_only=True)
        data = add_technical_indicators(raw)
        signal = latest_signal(data)
        last = data.iloc[-1]
        a,b,c,d = st.columns(4)
        a.metric("Last completed close", f"{last['close']:.5f}")
        b.metric("Signal candidate", signal)
        c.metric("Trend", str(last["Trend"]))
        d.metric("RSI (14)", "—" if str(last["RSI_14"])=="nan" else f"{last['RSI_14']:.2f}")
        fig = go.Figure(data=[go.Candlestick(x=data["time"],open=data["open"],high=data["high"],low=data["low"],close=data["close"],name=symbol)])
        for col,color in [("EMA_20","#facc15"),("EMA_50","#38bdf8"),("EMA_200","#c084fc")]:
            fig.add_trace(go.Scatter(x=data["time"],y=data[col],mode="lines",name=col,line={"width":1.3,"color":color}))
        fig.update_layout(height=650,xaxis_rangeslider_visible=False,template="plotly_dark",title=f"{symbol} · {timeframe}")
        st.plotly_chart(fig,use_container_width=True)
        st.subheader("Pivot Points Standard — previous completed D1 candle")
        previous = get_candles(symbol,"D1",2,completed_only=True).iloc[-1]
        pivots = pivots_from_previous_day(previous.to_dict())
        st.dataframe([{"Level":k,"Price":v} for k,v in pivots.items()],use_container_width=True,hide_index=True)
        st.subheader("Recent technical data")
        st.dataframe(data.tail(20).sort_values("time",ascending=False),use_container_width=True,hide_index=True)
    except Exception as exc:
        st.error(f"Unable to load analysis: {exc}")

st.warning("Signals are analytical candidates, not financial advice. Tick volume is broker-provided activity, not centralized traded volume. This dashboard never places orders.")
