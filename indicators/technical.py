"""Technical indicators for analysis only. No trade execution is performed."""
from __future__ import annotations
import pandas as pd

def ema(series: pd.Series, period: int) -> pd.Series:
    return series.ewm(span=period, adjust=False, min_periods=period).mean()

def rsi(series: pd.Series, period: int = 14) -> pd.Series:
    delta = series.diff()
    gain = delta.clip(lower=0)
    loss = -delta.clip(upper=0)
    avg_gain = gain.ewm(alpha=1/period, adjust=False, min_periods=period).mean()
    avg_loss = loss.ewm(alpha=1/period, adjust=False, min_periods=period).mean()
    rs = avg_gain / avg_loss.replace(0, pd.NA)
    result = 100 - (100 / (1 + rs))
    result = result.mask((avg_loss == 0) & (avg_gain > 0), 100)
    result = result.mask((avg_gain == 0) & (avg_loss > 0), 0)
    return result

def add_technical_indicators(frame: pd.DataFrame) -> pd.DataFrame:
    required = {"high","low","close"}
    missing = required.difference(frame.columns)
    if missing:
        raise ValueError(f"Missing OHLC columns: {sorted(missing)}")
    data = frame.copy()
    close = pd.to_numeric(data["close"])
    data["EMA_20"] = ema(close, 20)
    data["EMA_50"] = ema(close, 50)
    data["EMA_200"] = ema(close, 200)
    data["RSI_14"] = rsi(close, 14)
    data["Trend"] = "SIDEWAYS"
    data.loc[(data["EMA_20"] > data["EMA_50"]) & (data["EMA_50"] > data["EMA_200"]), "Trend"] = "BULLISH"
    data.loc[(data["EMA_20"] < data["EMA_50"]) & (data["EMA_50"] < data["EMA_200"]), "Trend"] = "BEARISH"
    # Three-candle Fair Value Gap candidates.
    data["Bullish_FVG"] = False
    data["Bearish_FVG"] = False
    if len(data) >= 3:
        data.loc[data.index[2:], "Bullish_FVG"] = (
            data["low"].iloc[2:].to_numpy() > data["high"].iloc[:-2].to_numpy()
        )
        data.loc[data.index[2:], "Bearish_FVG"] = (
            data["high"].iloc[2:].to_numpy() < data["low"].iloc[:-2].to_numpy()
        )
    return data

def latest_signal(frame: pd.DataFrame) -> str:
    if frame.empty:
        return "HOLD"
    row = frame.iloc[-1]
    if row.get("Trend") == "BULLISH" and pd.notna(row.get("RSI_14")) and row["RSI_14"] < 70:
        return "BUY_CANDIDATE"
    if row.get("Trend") == "BEARISH" and pd.notna(row.get("RSI_14")) and row["RSI_14"] > 30:
        return "SELL_CANDIDATE"
    return "HOLD"
