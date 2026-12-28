"""DXB Precision Reversal M5 scalp rules.

Private analytical preview only. Uses completed candles, confirmed swing
levels, a liquidity sweep/reclaim, rejection, a subsequent M5 structure shift,
RSI momentum and non-opposing H1 context. No execution or accuracy claim.
"""
from __future__ import annotations

from typing import Any


def _ema(values: list[float], period: int) -> float | None:
    if len(values) < period:
        return None
    alpha = 2.0 / (period + 1)
    value = sum(values[:period]) / period
    for price in values[period:]:
        value = alpha * price + (1.0 - alpha) * value
    return value


def _atr(candles: list[dict[str, Any]], period: int = 14) -> float | None:
    if len(candles) < period + 1:
        return None
    trs = []
    for i, candle in enumerate(candles):
        prev = candles[i - 1]["close"] if i else candle["close"]
        trs.append(max(candle["high"] - candle["low"],
                       abs(candle["high"] - prev), abs(candle["low"] - prev)))
    value = sum(trs[:period]) / period
    for tr in trs[period:]:
        value = (value * (period - 1) + tr) / period
    return value


def _rsi(values: list[float], period: int = 14) -> float | None:
    if len(values) < period + 1:
        return None
    changes = [values[i] - values[i - 1] for i in range(1, len(values))]
    gains = [max(x, 0.0) for x in changes]
    losses = [max(-x, 0.0) for x in changes]
    avg_gain = sum(gains[:period]) / period
    avg_loss = sum(losses[:period]) / period
    for gain, loss in zip(gains[period:], losses[period:]):
        avg_gain = (avg_gain * (period - 1) + gain) / period
        avg_loss = (avg_loss * (period - 1) + loss) / period
    if avg_loss == 0:
        return 100.0 if avg_gain else 50.0
    return 100.0 - 100.0 / (1.0 + avg_gain / avg_loss)


def _swing_levels(candles: list[dict[str, Any]], side: str) -> list[tuple[int, float]]:
    levels: list[tuple[int, float]] = []
    for i in range(2, len(candles) - 2):
        bar = candles[i]
        neighbours = candles[i - 2:i] + candles[i + 1:i + 3]
        if side == "support" and all(bar["low"] <= x["low"] for x in neighbours):
            levels.append((i, float(bar["low"])))
        elif side == "resistance" and all(bar["high"] >= x["high"] for x in neighbours):
            levels.append((i, float(bar["high"])))
    return levels


def analyse_scalp(
    m5_candles: list[dict[str, Any]],
    h1_candles: list[dict[str, Any]],
    *,
    target_mode: str = "price_move",
    target_amount: float = 5.0,
    lots: float | None = None,
    contract_size: float | None = None,
    min_risk_reward: float = 1.5,
) -> dict[str, Any]:
    """Return a high-selectivity candidate or an explicit no-trade reason."""
    if target_mode not in {"price_move", "cash_profit"}:
        raise ValueError("target_mode must be price_move or cash_profit")
    if target_amount not in {5.0, 10.0}:
        raise ValueError("target_amount must be 5 or 10")
    if min_risk_reward < 1.5:
        raise ValueError("min_risk_reward must be at least 1.5")
    if len(m5_candles) < 60 or len(h1_candles) < 60:
        return {"candidate": False, "reason": "insufficient_completed_candles"}

    # API candle feeds may include a forming final bar: never use it.
    bars = m5_candles[:-1]
    context = h1_candles[:-1]
    if len(bars) < 55 or len(context) < 55:
        return {"candidate": False, "reason": "insufficient_completed_candles"}
    try:
        bars = [{k: float(c[k]) for k in ("open", "high", "low", "close")} for c in bars]
        context_closes = [float(c["close"]) for c in context]
    except (KeyError, TypeError, ValueError):
        return {"candidate": False, "reason": "invalid_candle_data"}

    closes = [c["close"] for c in bars]
    atr = _atr(bars)
    rsi_now, rsi_prev = _rsi(closes), _rsi(closes[:-1])
    h1_ema20, h1_ema50 = _ema(context_closes, 20), _ema(context_closes, 50)
    if not atr or atr <= 0 or rsi_now is None or rsi_prev is None or h1_ema20 is None or h1_ema50 is None:
        return {"candidate": False, "reason": "indicator_data_unavailable"}

    h1_up = context_closes[-1] > h1_ema20 > h1_ema50
    h1_down = context_closes[-1] < h1_ema20 < h1_ema50
    h1_context = "UPTREND" if h1_up else "DOWNTREND" if h1_down else "NEUTRAL"
    last = bars[-1]
    tolerance = max(atr * 0.12, abs(last["close"]) * 0.00002)
    levels_support = _swing_levels(bars[:-8], "support")
    levels_resistance = _swing_levels(bars[:-8], "resistance")
    recent_start = max(0, len(bars) - 9)
    buy_setup = None
    sell_setup = None

    # Sweep and reclaim must occur on a completed candle in the recent window.
    for idx in range(recent_start, len(bars) - 1):
        sweep = bars[idx]
        body_top, body_bottom = max(sweep["open"], sweep["close"]), min(sweep["open"], sweep["close"])
        span = max(sweep["high"] - sweep["low"], 1e-12)
        lower_wick = body_bottom - sweep["low"]
        upper_wick = sweep["high"] - body_top
        prior_supports = [v for pivot_i, v in levels_support if pivot_i < idx and v <= sweep["close"] + tolerance]
        prior_resistances = [v for pivot_i, v in levels_resistance if pivot_i < idx and v >= sweep["close"] - tolerance]
        support = max(prior_supports) if prior_supports else None
        resistance = min(prior_resistances) if prior_resistances else None

        if support is not None and sweep["low"] < support - tolerance and sweep["close"] > support and sweep["close"] > sweep["open"] and lower_wick / span >= 0.40:
            buy_setup = (idx, support, sweep["low"])
        if resistance is not None and sweep["high"] > resistance + tolerance and sweep["close"] < resistance and sweep["close"] < sweep["open"] and upper_wick / span >= 0.40:
            sell_setup = (idx, resistance, sweep["high"])

    # The latest completed candle must break the intervening M5 structure.
    if buy_setup:
        sweep_i, support, sweep_low = buy_setup
        intervening = bars[sweep_i + 1:-1]
        prior_structure = bars[max(0, len(bars) - 7):-1]
        structure_high = max((c["high"] for c in prior_structure), default=0.0)
        buy_ok = (bool(intervening) and last["close"] > structure_high
                  and last["close"] > last["open"] and rsi_now >= 52 and rsi_now > rsi_prev
                  and not h1_down)
    else:
        buy_ok = False

    if sell_setup:
        sweep_i, resistance, sweep_high = sell_setup
        intervening = bars[sweep_i + 1:-1]
        prior_structure = bars[max(0, len(bars) - 7):-1]
        structure_low = min((c["low"] for c in prior_structure), default=float("inf"))
        sell_ok = (bool(intervening) and last["close"] < structure_low
                   and last["close"] < last["open"] and rsi_now <= 48 and rsi_now < rsi_prev
                   and not h1_up)
    else:
        sell_ok = False

    if buy_ok == sell_ok:
        return {"candidate": False, "reason": "no_complete_sweep_rejection_structure_shift",
                "rsi14": round(rsi_now, 2), "h1_context": h1_context}

    direction = "BUY" if buy_ok else "SELL"
    level = support if buy_ok else resistance
    extreme = sweep_low if buy_ok else sweep_high
    entry = last["close"]
    buffer = max(atr * 0.20, tolerance)
    stop = extreme - buffer if buy_ok else extreme + buffer
    risk = abs(entry - stop)
    if risk <= 0:
        return {"candidate": False, "reason": "invalid_stop_distance"}

    if target_mode == "price_move":
        target_distance = target_amount
    else:
        if lots is None or contract_size is None or lots <= 0 or contract_size <= 0:
            return {"candidate": False, "reason": "cash_target_requires_valid_lots_and_contract_size"}
        target_distance = target_amount / (lots * contract_size)
    rr = target_distance / risk
    if rr < min_risk_reward:
        return {"candidate": False, "reason": "target_does_not_meet_minimum_risk_reward",
                "risk_distance": round(risk, 8), "target_distance": round(target_distance, 8),
                "required_risk_reward": min_risk_reward}

    target = entry + target_distance if buy_ok else entry - target_distance
    return {
        "candidate": True, "strategy": "DXB_PRECISION_REVERSAL_V1",
        "direction": direction, "timeframe": "M5",
        "entry_reference": round(entry, 8), "stop_loss": round(stop, 8),
        "take_profit": round(target, 8), "target_mode": target_mode,
        "target_amount": target_amount, "risk_reward": round(rr, 2),
        "support": round(level, 8) if buy_ok else None,
        "resistance": round(level, 8) if not buy_ok else None,
        "sweep_extreme": round(extreme, 8), "atr14": round(atr, 8),
        "rsi14": round(rsi_now, 2), "h1_context": h1_context,
        "confirmation": "completed M5 liquidity sweep and reclaim; rejection wick >= 40%; subsequent M5 structure break; RSI momentum; H1 non-opposing context",
        "warning": "Selective experimental preview only. Win rate is unverified; no accuracy or profitability guarantee.",
    }
