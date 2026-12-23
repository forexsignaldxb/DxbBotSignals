"""Read-only market data helpers for the XM MetaTrader 5 terminal."""
from __future__ import annotations
from datetime import datetime, timezone
import MetaTrader5 as mt5
import pandas as pd

TIMEFRAME_MAP = {
    "M1": mt5.TIMEFRAME_M1, "M2": mt5.TIMEFRAME_M2, "M3": mt5.TIMEFRAME_M3,
    "M4": mt5.TIMEFRAME_M4, "M5": mt5.TIMEFRAME_M5, "M6": mt5.TIMEFRAME_M6,
    "M10": mt5.TIMEFRAME_M10, "M12": mt5.TIMEFRAME_M12, "M15": mt5.TIMEFRAME_M15,
    "M20": mt5.TIMEFRAME_M20, "M30": mt5.TIMEFRAME_M30, "H1": mt5.TIMEFRAME_H1,
    "H2": mt5.TIMEFRAME_H2, "H3": mt5.TIMEFRAME_H3, "H4": mt5.TIMEFRAME_H4,
    "H6": mt5.TIMEFRAME_H6, "H8": mt5.TIMEFRAME_H8, "H12": mt5.TIMEFRAME_H12,
    "D1": mt5.TIMEFRAME_D1, "W1": mt5.TIMEFRAME_W1, "MN1": mt5.TIMEFRAME_MN1,
}

def initialize_mt5() -> None:
    """Connect to an already installed and logged-in MT5 terminal."""
    if not mt5.initialize():
        raise RuntimeError(f"MT5 initialize failed: {mt5.last_error()}")

def shutdown_mt5() -> None:
    mt5.shutdown()

def available_symbols(search: str | None = None) -> list[str]:
    symbols = mt5.symbols_get()
    if symbols is None:
        return []
    names = [s.name for s in symbols]
    return [n for n in names if search.lower() in n.lower()] if search else names

def get_candles(symbol: str, timeframe: str = "M15", count: int = 500,
                completed_only: bool = True) -> pd.DataFrame:
    """Return OHLCV candles oldest-to-newest; exclude the forming candle by default."""
    tf = TIMEFRAME_MAP.get(timeframe.upper())
    if tf is None:
        raise ValueError(f"Unsupported MT5 timeframe: {timeframe}")
    if not mt5.symbol_select(symbol, True):
        raise RuntimeError(f"Cannot select {symbol}: {mt5.last_error()}")
    start_pos = 1 if completed_only else 0
    rates = mt5.copy_rates_from_pos(symbol, tf, start_pos, count)
    if rates is None or len(rates) == 0:
        raise RuntimeError(f"No rates for {symbol} {timeframe}: {mt5.last_error()}")
    frame = pd.DataFrame(rates)
    frame["time"] = pd.to_datetime(frame["time"], unit="s", utc=True)
    frame.rename(columns={"tick_volume":"volume"}, inplace=True)
    return frame[["time","open","high","low","close","volume","spread","real_volume"]]

def get_previous_daily_candle(symbol: str) -> dict:
    """Return the most recently completed daily candle for classic PPS."""
    if not mt5.symbol_select(symbol, True):
        raise RuntimeError(f"Cannot select {symbol}: {mt5.last_error()}")
    rates = mt5.copy_rates_from_pos(symbol, mt5.TIMEFRAME_D1, 1, 1)
    if rates is None or len(rates) < 1:
        raise RuntimeError(f"No completed D1 candle for {symbol}: {mt5.last_error()}")
    r = rates[0]
    return {"time":datetime.fromtimestamp(int(r["time"]),tz=timezone.utc),
            "open":float(r["open"]),"high":float(r["high"]),
            "low":float(r["low"]),"close":float(r["close"]),
            "tick_volume":int(r["tick_volume"])}
