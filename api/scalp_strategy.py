"""Experimental M5 support/resistance rejection scalp rules.

Pure analysis only: this module does not place orders, persist signals, or claim
a win rate. Callers must provide completed, same-provider candles and explicit
contract specifications for monetary targets.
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


def _rsi(closes: list[float], period: int = 14) -> float | None:
    if len(closes) < period + 1:
        return None
    changes = [closes[i] - closes[i - 1] for i in range(1, len(closes))]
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


def _swing_levels(candles: list[dict[str, Any]], side: str) -> list[float]:
    levels = []
    for i in range(2, len(candles) - 2):
        bar = candles[i]
        neighbours = candles[i - 2:i] + candles[i + 1:i + 3]
        if side == "support" and all(bar["low"] <= x["low"] for x in neighbours):
            levels.append(float(bar["low"]))
        elif side == "resistance" and all(bar["high"] >= x["high"] for x in neighbours):
            levels.append(float(bar["high"]))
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
    """Return a confirmed scalp candidate or a no-trade reason.

    target_mode='price_move': target_amount is an absolute quoted-price move.
    target_mode='cash_profit': target_amount is account-currency profit and
    requires explicit lots and contract_size (units per lot).
    """
    if target_mode not in {"price_move", "cash_profit"}:
        raise ValueError("target_mode must be price_move or cash_profit")
    if target_amount not in {5.0, 10.0}:
        raise ValueError("target_amount must be 5 or 10")
    if min_risk_reward < 1.0:
        raise ValueError("min_risk_reward must be at least 1.0")
    if len(m5_candles) < 40 or len(h1_candles) < 30:
        return {"candidate": False, "reason": "insufficient_completed_candles"}

    bars = m5_candles[:-1]  # exclude potentially forming candle
    context = h1_candles[:-1]
    if len(bars) < 35 or len(context) < 25:
        return {"candidate": False, "reason": "insufficient_completed_candles"}
    closes = [float(x["close"]) for x in bars]
    h1_closes = [float(x["close"]) for x in context]
    atr = _atr(bars)
    rsi_now, rsi_prev = _rsi(closes), _rsi(closes[:-1])
    ema9, sma9 = _ema(h1_closes, 9), sum(h1_closes[-9:]) / 9
    if not atr or atr <= 0 or rsi_now is None or rsi_prev is None or ema9 is None:
        return {"candidate": False, "reason": "indicator_data_unavailable"}

    h1_up = h1_closes[-1] > ema9 and ema9 > sma9
    h1_down = h1_closes[-1] < ema9 and ema9 < sma9
    last = bars[-1]
    span = max(float(last["high"]) - float(last["low"]), 1e-12)
    lower_wick = min(float(last["open"]), float(last["close"])) - float(last["low"])
    upper_wick = float(last["high"]) - max(float(last["open"]), float(last["close"]))
    tolerance = max(atr * 0.20, abs(float(last["close"])) * 0.00005)

    supports = [x for x in _swing_levels(bars[-100:], "support")
                if x <= float(last["close"]) + tolerance]
    resistances = [x for x in _swing_levels(bars[-100:], "resistance")
                   if x >= float(last["close"]) - tolerance]
    support = max(supports) if supports else None
    resistance = min(resistances) if resistances else None

    buy_rejection = (
        support is not None and float(last["low"]) <= support + tolerance
        and float(last["close"]) > support
        and float(last["close"]) > float(last["open"])
        and lower_wick / span >= 0.35
        and rsi_now >= rsi_prev and rsi_now <= 50
        and not h1_down
    )
    sell_rejection = (
        resistance is not None and float(last["high"]) >= resistance - tolerance
        and float(last["close"]) < resistance
        and float(last["close"]) < float(last["open"])
        and upper_wick / span >= 0.35
        and rsi_now <= rsi_prev and rsi_now >= 50
        and not h1_up
    )
    if buy_rejection == sell_rejection:
        return {"candidate": False, "reason": "no_unique_confirmed_rejection",
                "support": support, "resistance": resistance, "rsi14": round(rsi_now, 2)}

    direction = "BUY" if buy_rejection else "SELL"
    level = support if direction == "BUY" else resistance
    entry = float(last["close"])
    buffer = max(atr * 0.25, tolerance)
    stop = float(level) - buffer if direction == "BUY" else float(level) + buffer
    risk = abs(entry - stop)
    if risk <= 0:
        return {"candidate": False, "reason": "invalid_stop_distance"}

    if target_mode == "price_move":
        target_distance = target_amount
    else:
        if lots is None or contract_size is None or lots <= 0 or contract_size <= 0:
            return {"candidate": False, "reason": "cash_target_requires_valid_lots_and_contract_size"}
        target_distance = target_amount / (lots * contract_size)
    if target_distance / risk < min_risk_reward:
        return {"candidate": False, "reason": "target_does_not_meet_minimum_risk_reward",
                "risk_distance": round(risk, 8),
                "target_distance": round(target_distance, 8),
                "required_risk_reward": min_risk_reward}

    target = entry + target_distance if direction == "BUY" else entry - target_distance
    return {
        "candidate": True, "strategy": "SCALP_REJECTION_V1", "direction": direction,
        "timeframe": "M5", "entry_reference": round(entry, 8),
        "stop_loss": round(stop, 8), "take_profit": round(target, 8),
        "target_mode": target_mode, "target_amount": target_amount,
        "risk_reward": round(target_distance / risk, 2),
        "support": round(support, 8) if support is not None else None,
        "resistance": round(resistance, 8) if resistance is not None else None,
        "atr14": round(atr, 8), "rsi14": round(rsi_now, 2),
        "h1_context": "UPTREND" if h1_up else "DOWNTREND" if h1_down else "NEUTRAL",
        "confirmation": "completed M5 rejection candle; wick >= 35%; RSI direction; H1 opposing-trend filter",
        "warning": "Experimental analytical candidate only; no accuracy or profitability claim.",
    }
