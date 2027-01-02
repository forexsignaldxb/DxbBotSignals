"""Fail-closed demo order sizing using trusted, exact broker contract inputs.

This module calculates a preview only. It never places or persists orders.
Callers must obtain these inputs from a verified broker-specification service;
client-provided contract or margin values must never be accepted.
"""
from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal, InvalidOperation, ROUND_FLOOR
import re


class DemoOrderCalculationError(ValueError):
    """Order inputs or trusted instrument specifications are invalid."""


def _positive(value: Decimal | int | str, label: str) -> Decimal:
    try:
        result = Decimal(str(value))
    except (InvalidOperation, ValueError, TypeError):
        raise DemoOrderCalculationError(f"{label} must be numeric.") from None
    if not result.is_finite() or result <= 0:
        raise DemoOrderCalculationError(f"{label} must be finite and positive.")
    return result


@dataclass(frozen=True)
class TrustedInstrumentSpec:
    symbol: str
    price_value_per_lot: Decimal
    margin_per_lot: Decimal
    min_volume: Decimal
    max_volume: Decimal
    volume_step: Decimal
    version: str
    verified: bool = False


@dataclass(frozen=True)
class DemoOrderPreview:
    symbol: str
    direction: str
    entry: Decimal
    stop_loss: Decimal
    take_profit: Decimal | None
    volume: Decimal
    estimated_stop_loss: Decimal
    margin_required: Decimal
    risk_budget: Decimal
    risk_reward: Decimal | None
    specification_version: str


def calculate_demo_order_preview(
    *,
    symbol: str,
    direction: str,
    entry: Decimal | int | str,
    stop_loss: Decimal | int | str,
    account_equity: Decimal | int | str,
    free_margin: Decimal | int | str,
    spec: TrustedInstrumentSpec,
    take_profit: Decimal | int | str | None = None,
    max_risk_percent: Decimal = Decimal("5"),
    minimum_risk_reward: Decimal = Decimal("1.3"),
    requested_volume: Decimal | int | str | None = None,
) -> DemoOrderPreview:
    """Size down to the nearest valid lot step; reject if even minimum lot is unsafe."""
    code = str(symbol or "").strip().upper()
    side = str(direction or "").strip().upper()
    if not re.fullmatch(r"[A-Z0-9_.-]{2,32}", code) or code != spec.symbol.upper():
        raise DemoOrderCalculationError("Instrument specification does not exactly match the requested broker symbol.")
    if side not in {"BUY", "SELL"}:
        raise DemoOrderCalculationError("Direction must be BUY or SELL.")
    if not spec.verified or not str(spec.version).strip():
        raise DemoOrderCalculationError("A verified, versioned broker contract specification is required.")

    price = _positive(entry, "Entry price")
    stop = _positive(stop_loss, "Stop-loss price")
    equity = _positive(account_equity, "Account equity")
    free = _positive(free_margin, "Free margin")
    price_value = _positive(spec.price_value_per_lot, "Price value per lot")
    margin_per_lot = _positive(spec.margin_per_lot, "Margin per lot")
    minimum = _positive(spec.min_volume, "Minimum volume")
    maximum = _positive(spec.max_volume, "Maximum volume")
    step = _positive(spec.volume_step, "Volume step")
    if maximum < minimum:
        raise DemoOrderCalculationError("Broker volume limits are inconsistent.")
    if (side == "BUY" and stop >= price) or (side == "SELL" and stop <= price):
        raise DemoOrderCalculationError("Stop-loss must be below entry for BUY and above entry for SELL.")

    risk_cap = _positive(max_risk_percent, "Maximum risk percent")
    rr_floor = _positive(minimum_risk_reward, "Minimum risk/reward")
    if risk_cap > Decimal("5"):
        raise DemoOrderCalculationError("Per-trade risk cannot exceed the 5% platform limit.")

    tp = _positive(take_profit, "Take-profit price") if take_profit is not None else None
    risk_distance = abs(price - stop)
    reward_ratio = None
    if tp is not None:
        if (side == "BUY" and tp <= price) or (side == "SELL" and tp >= price):
            raise DemoOrderCalculationError("Take-profit must be beyond entry in the trade direction.")
        reward_ratio = abs(tp - price) / risk_distance
        if reward_ratio < rr_floor:
            raise DemoOrderCalculationError("Take-profit does not meet the minimum 1:1.3 risk/reward ratio.")

    if maximum < minimum or (minimum / step) != (minimum / step).to_integral_value():
        raise DemoOrderCalculationError("Broker volume limits or step are inconsistent.")
    budget = (equity * risk_cap / Decimal("100")).quantize(Decimal("0.01"))
    loss_per_lot = risk_distance * price_value
    if requested_volume is None:
        raw_volume = budget / loss_per_lot
        stepped = (raw_volume / step).to_integral_value(rounding=ROUND_FLOOR) * step
        volume = min(stepped, maximum)
        if volume < minimum:
            raise DemoOrderCalculationError("Minimum broker volume would exceed the 5% trade-risk budget.")
    else:
        volume = _positive(requested_volume, "Requested volume")
        if volume < minimum or volume > maximum:
            raise DemoOrderCalculationError("Requested volume is outside the verified broker volume limits.")
        if (volume / step) != (volume / step).to_integral_value():
            raise DemoOrderCalculationError("Requested volume does not match the verified broker volume step.")
    estimated_loss = (volume * loss_per_lot).quantize(Decimal("0.01"))
    margin = (volume * margin_per_lot).quantize(Decimal("0.01"))
    if estimated_loss > budget:
        raise DemoOrderCalculationError("Calculated stop-loss risk exceeds the configured risk budget.")
    if margin > free:
        raise DemoOrderCalculationError("Insufficient free margin for the calculated demo volume.")

    return DemoOrderPreview(
        symbol=code, direction=side, entry=price, stop_loss=stop,
        take_profit=tp, volume=volume, estimated_stop_loss=estimated_loss,
        margin_required=margin, risk_budget=budget, risk_reward=reward_ratio,
        specification_version=spec.version,
    )
