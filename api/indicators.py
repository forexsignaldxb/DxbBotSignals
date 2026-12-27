def sma(values, period):
    if len(values) < period:
        return None
    return sum(values[-period:]) / period


def ema(values, period):
    if len(values) < period:
        return None
    alpha = 2 / (period + 1)
    value = sum(values[:period]) / period
    for price in values[period:]:
        value = alpha * price + (1 - alpha) * value
    return value


def atr(candles, period=14):
    """Wilder RMA ATR, seeded with the first period's simple average."""
    trs = []
    for i, c in enumerate(candles):
        prev_close = candles[i-1]["close"] if i else c["close"]
        trs.append(max(c["high"]-c["low"], abs(c["high"]-prev_close), abs(c["low"]-prev_close)))
    if len(trs) < period:
        return None
    value = sum(trs[:period]) / period
    for tr in trs[period:]:
        value = (value * (period - 1) + tr) / period
    return value


def classic_daily_pivots(daily_candles):
    # The caller supplies completed daily candles; use the latest completed bar.
    if not daily_candles:
        return {}
    p = daily_candles[-1]
    pivot = (p["high"] + p["low"] + p["close"]) / 3
    r1 = 2*pivot - p["low"]
    s1 = 2*pivot - p["high"]
    r2 = pivot + (p["high"] - p["low"])
    s2 = pivot - (p["high"] - p["low"])
    r3 = p["high"] + 2*(pivot-p["low"])
    s3 = p["low"] - 2*(p["high"]-pivot)
    return {k: round(v, 6) for k,v in {
        "P":pivot, "R1":r1, "S1":s1, "R2":r2, "S2":s2, "R3":r3, "S3":s3
    }.items()}


def fibonacci_levels(candles, lookback=100):
    data = candles[-lookback:]
    if len(data) < 10:
        return {}
    hi = max(c["high"] for c in data)
    lo = min(c["low"] for c in data)
    span = hi-lo
    if span <= 0:
        return {}
    # Retracement levels measured down from the swing high.
    return {label: round(hi-span*ratio, 6) for label,ratio in {
        "23.6%":0.236, "38.2%":0.382, "50.0%":0.5, "61.8%":0.618, "100.0%":1.0
    }.items()}


def analyse(candles, daily_candles):
    closes = [float(c["close"]) for c in candles]
    volumes = [float(c.get("tick_volume", 0)) for c in candles]
    last = closes[-1]
    ema9, sma9 = ema(closes, 9), sma(closes, 9)
    if ema9 is None or sma9 is None:
        trend = "INSUFFICIENT_DATA"
    elif last > ema9 and ema9 > sma9:
        trend = "UPTREND"
    elif last < ema9 and ema9 < sma9:
        trend = "DOWNTREND"
    else:
        trend = "SIDEWAYS"
    avg_vol = sum(volumes[-20:]) / min(20, len(volumes))
    vol_ratio = (volumes[-1] / avg_vol) if avg_vol > 0 else None
    pivots = classic_daily_pivots(daily_candles)
    fib = fibonacci_levels(candles)
    # EMA 9 + SMA 9 alignment on the latest completed candle. No orders are sent.
    buy = trend == "UPTREND"
    sell = trend == "DOWNTREND"
    signal = "BUY_CANDIDATE" if buy else "SELL_CANDIDATE" if sell else "HOLD"
    return {
        "signal": signal,
        "trend": trend,
        "ema_9": round(ema9, 8) if ema9 is not None else None,
        "sma_9": round(sma9, 8) if sma9 is not None else None,
        "pivot_points_standard": pivots,
        "fibonacci_retracements": fib,
        "volume": {"last_tick_volume": volumes[-1], "average_20": round(avg_vol, 2),
                   "relative_to_average": round(vol_ratio, 2) if vol_ratio is not None else None,
                   "type": "broker_tick_volume"},
        "last_price": last,
        "ruleset": "baseline-v0.2",
        "warning": "Analytical candidate only; baseline rules are not a validated trading strategy."
    }
