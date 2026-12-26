from math import isfinite


def sma(values, period):
    if len(values) < period:
        return None
    return sum(values[-period:]) / period


def atr(candles, period=10):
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


def supertrend(candles, period=20, multiplier=2.0):
    """Canonical ATR Supertrend using Wilder ATR and recursively trailed bands.

    The returned value/direction represent the latest completed candle supplied
    by the caller. Callers must exclude a still-forming candle when they need
    non-repainting signals.
    """
    if period <= 0 or multiplier <= 0:
        raise ValueError("Supertrend period and multiplier must be positive.")
    if len(candles) < period:
        return {
            "value": None, "direction": "UNKNOWN",
            "period": period, "multiplier": multiplier,
        }

    true_ranges = []
    for i, candle in enumerate(candles):
        high, low = float(candle["high"]), float(candle["low"])
        previous_close = float(candles[i-1]["close"]) if i else float(candle["close"])
        true_ranges.append(max(high-low, abs(high-previous_close), abs(low-previous_close)))

    # Wilder's smoothed ATR, seeded with the first period's simple average.
    atr_values = [None] * (period - 1)
    current_atr = sum(true_ranges[:period]) / period
    atr_values.append(current_atr)
    for tr in true_ranges[period:]:
        current_atr = ((current_atr * (period - 1)) + tr) / period
        atr_values.append(current_atr)

    final_upper = None
    final_lower = None
    direction = None
    supertrend_value = None

    for i in range(period - 1, len(candles)):
        candle = candles[i]
        high, low, close = float(candle["high"]), float(candle["low"]), float(candle["close"])
        midpoint = (high + low) / 2.0
        basic_upper = midpoint + multiplier * atr_values[i]
        basic_lower = midpoint - multiplier * atr_values[i]

        if final_upper is None:
            final_upper = basic_upper
            final_lower = basic_lower
            direction = "BULLISH" if close >= midpoint else "BEARISH"
        else:
            previous_close = float(candles[i-1]["close"])
            previous_upper = final_upper
            previous_lower = final_lower
            final_upper = (
                basic_upper if basic_upper < previous_upper or previous_close > previous_upper
                else previous_upper
            )
            final_lower = (
                basic_lower if basic_lower > previous_lower or previous_close < previous_lower
                else previous_lower
            )

            if direction == "BEARISH" and close > final_upper:
                direction = "BULLISH"
            elif direction == "BULLISH" and close < final_lower:
                direction = "BEARISH"

        supertrend_value = final_lower if direction == "BULLISH" else final_upper

    return {
        "value": round(supertrend_value, 8),
        "direction": direction,
        "period": period,
        "multiplier": multiplier,
        "atr": round(atr_values[-1], 8),
    }


def classic_daily_pivots(daily_candles):
    # Classic daily pivots use the previous completed D1 candle.
    if len(daily_candles) < 2:
        return {}
    p = daily_candles[-2]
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
        "23.6%":0.236, "38.2%":0.382, "50.0%":0.5, "61.8%":0.618, "78.6%":0.786
    }.items()}


def analyse(candles, daily_candles):
    closes = [float(c["close"]) for c in candles]
    volumes = [float(c.get("tick_volume", 0)) for c in candles]
    last = closes[-1]
    st = supertrend(candles)
    fast, slow = sma(closes, 20), sma(closes, 50)
    if fast is None or slow is None:
        trend = "INSUFFICIENT_DATA"
    elif last > fast > slow:
        trend = "UPTREND"
    elif last < fast < slow:
        trend = "DOWNTREND"
    else:
        trend = "SIDEWAYS"
    avg_vol = sum(volumes[-20:]) / min(20, len(volumes))
    vol_ratio = (volumes[-1] / avg_vol) if avg_vol > 0 else None
    pivots = classic_daily_pivots(daily_candles)
    fib = fibonacci_levels(candles)
    # Conservative, transparent candidate logic. No order is ever sent.
    buy = trend == "UPTREND" and st["direction"] == "BULLISH"
    sell = trend == "DOWNTREND" and st["direction"] == "BEARISH"
    signal = "BUY_CANDIDATE" if buy else "SELL_CANDIDATE" if sell else "HOLD"
    return {
        "signal": signal,
        "trend": trend,
        "supertrend": st,
        "pivot_points_standard": pivots,
        "fibonacci_retracements": fib,
        "volume": {"last_tick_volume": volumes[-1], "average_20": round(avg_vol, 2),
                   "relative_to_average": round(vol_ratio, 2) if vol_ratio is not None else None,
                   "type": "broker_tick_volume"},
        "last_price": last,
        "ruleset": "baseline-v0.1",
        "warning": "Analytical candidate only; not a validated trading strategy."
    }
