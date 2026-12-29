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


def support_resistance(candles, lookback=50, pivot_width=2):
    """Return the latest confirmed swing support/resistance from this timeframe only.

    The latest candle is excluded from level discovery so its breakout can be
    evaluated without using the candle itself to define the level.
    A swing is confirmed only after pivot_width closed candles on its right.
    """
    history = candles[-(lookback + pivot_width * 2 + 1):-1]
    if len(history) < pivot_width * 2 + 1:
        return {"support": None, "resistance": None}
    support = resistance = None
    for i in range(pivot_width, len(history) - pivot_width):
        bar = history[i]
        left = history[i - pivot_width:i]
        right = history[i + 1:i + pivot_width + 1]
        high = float(bar["high"])
        low = float(bar["low"])
        if high > max(float(x["high"]) for x in left) and high >= max(float(x["high"]) for x in right):
            resistance = high
        if low < min(float(x["low"]) for x in left) and low <= min(float(x["low"]) for x in right):
            support = low
    return {
        "support": round(support, 8) if support is not None else None,
        "resistance": round(resistance, 8) if resistance is not None else None,
    }


def analyse(candles, daily_candles):
    if not candles:
        return {
            "signal": "HOLD", "trend": "INSUFFICIENT_DATA",
            "ema_9": None, "sma_9": None,
            "pivot_points_standard": classic_daily_pivots(daily_candles),
            "fibonacci_retracements": {},
            "support_resistance": {"support": None, "resistance": None},
            "entry_confirmation": {"confirmed": False, "reason": "no_candles"},
            "last_price": None, "ruleset": "baseline-v0.3",
            "warning": "Analytical candidate only; baseline rules are not a validated trading strategy."
        }
    closes = [float(c["close"]) for c in candles]
    volumes = [float(c.get("tick_volume", 0)) for c in candles]
    last = closes[-1]
    previous = closes[-2] if len(closes) > 1 else None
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
    levels = support_resistance(candles)
    last_bar = candles[-1]
    bullish_close = float(last_bar["close"]) > float(last_bar["open"])
    bearish_close = float(last_bar["close"]) < float(last_bar["open"])
    resistance = levels["resistance"]
    support = levels["support"]
    bullish_breakout = bool(
        resistance is not None and previous is not None
        and previous <= resistance and last > resistance and bullish_close
    )
    bearish_breakout = bool(
        support is not None and previous is not None
        and previous >= support and last < support and bearish_close
    )
    buy = trend == "UPTREND" and bullish_breakout and ema9 is not None and last > ema9
    sell = trend == "DOWNTREND" and bearish_breakout and ema9 is not None and last < ema9
    signal = "BUY_CANDIDATE" if buy else "SELL_CANDIDATE" if sell else "HOLD"

    if trend == "INSUFFICIENT_DATA":
        reason = "insufficient_ema_sma_history"
    elif trend not in ("UPTREND", "DOWNTREND"):
        reason = "ema9_sma9_trend_not_aligned"
    elif trend == "UPTREND" and resistance is None:
        reason = "no_confirmed_timeframe_resistance"
    elif trend == "DOWNTREND" and support is None:
        reason = "no_confirmed_timeframe_support"
    elif trend == "UPTREND" and not bullish_close:
        reason = "breakout_candle_not_bullish"
    elif trend == "DOWNTREND" and not bearish_close:
        reason = "breakdown_candle_not_bearish"
    elif trend == "UPTREND" and not bullish_breakout:
        reason = "resistance_breakout_not_confirmed"
    elif trend == "DOWNTREND" and not bearish_breakout:
        reason = "support_breakdown_not_confirmed"
    else:
        reason = "confirmed_timeframe_breakout"

    return {
        "signal": signal,
        "trend": trend,
        "ema_9": round(ema9, 8) if ema9 is not None else None,
        "sma_9": round(sma9, 8) if sma9 is not None else None,
        "pivot_points_standard": pivots,
        "fibonacci_retracements": fib,
        "support_resistance": levels,
        "entry_confirmation": {
            "confirmed": buy or sell,
            "reason": reason,
            "candle_direction": "BULLISH" if bullish_close else "BEARISH" if bearish_close else "NEUTRAL",
            "previous_close": previous,
            "resistance_breakout": bullish_breakout,
            "support_breakdown": bearish_breakout,
            "source_timeframe_only": True,
        },
        "volume": {"last_tick_volume": volumes[-1], "average_20": round(avg_vol, 2),
                   "relative_to_average": round(vol_ratio, 2) if vol_ratio is not None else None,
                   "type": "broker_tick_volume"},
        "last_price": last,
        "ruleset": "baseline-v0.3",
        "warning": "Analytical candidate only; baseline rules are not a validated trading strategy."
    }
