"""Deterministic server-side demo-order risk gate.

Inputs must be computed by trusted server-side account and instrument services.
This module does not execute orders or trust client-supplied P&L.
"""
from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from typing import Final

MAX_TRADE_RISK_PERCENT: Final = Decimal("5")
DAILY_LOSS_LIMIT_PERCENT: Final = Decimal("10")
DEFAULT_LEVERAGE: Final = 1000
DEFAULT_RISK_REWARD: Final = Decimal("1.3")


class DemoRiskError(ValueError):
    """A requested demo order violates a risk or margin control."""


def _amount(value: Decimal | int | float | str, label: str) -> Decimal:
    try:
        result = Decimal(str(value))
    except (InvalidOperation, ValueError, TypeError):
        raise DemoRiskError(f"{label} must be a valid number.") from None
    if not result.is_finite() or result < 0:
        raise DemoRiskError(f"{label} must be finite and non-negative.")
    return result


@dataclass(frozen=True)
class DemoRiskDecision:
    allowed: bool
    reason: str
    max_trade_loss: Decimal
    estimated_trade_loss: Decimal
    daily_loss_limit: Decimal
    current_daily_loss: Decimal
    margin_required: Decimal
    free_margin: Decimal


def evaluate_demo_order_risk(
    *,
    account_equity: Decimal | int | float | str,
    day_open_equity: Decimal | int | float | str,
    current_daily_loss: Decimal | int | float | str,
    estimated_stop_loss: Decimal | int | float | str,
    margin_required: Decimal | int | float | str,
    free_margin: Decimal | int | float | str,
) -> DemoRiskDecision:
    """Fail closed unless server-computed risk and margin inputs satisfy limits.

    current_daily_loss is positive for a loss and zero when flat/profitable.
    estimated_stop_loss and margin_required must be calculated server-side from
    exact broker contract specifications and executable entry/stop prices.
    """
    equity = _amount(account_equity, "Account equity")
    opening = _amount(day_open_equity, "Opening equity")
    daily_loss = _amount(current_daily_loss, "Current daily loss")
    trade_loss = _amount(estimated_stop_loss, "Estimated stop-loss amount")
    margin = _amount(margin_required, "Required margin")
    free = _amount(free_margin, "Free margin")
    if equity <= 0 or opening <= 0:
        raise DemoRiskError("Account equity and opening equity must be positive.")

    max_trade = (equity * MAX_TRADE_RISK_PERCENT / Decimal("100")).quantize(Decimal("0.01"))
    day_limit = (opening * DAILY_LOSS_LIMIT_PERCENT / Decimal("100")).quantize(Decimal("0.01"))
    allowed, reason = True, "Risk and margin checks passed."
    if daily_loss >= day_limit:
        allowed, reason = False, "Daily loss limit reached; new demo orders are blocked."
    elif trade_loss <= 0:
        allowed, reason = False, "A positive, server-calculated stop-loss risk is required."
    elif trade_loss > max_trade:
        allowed, reason = False, "Estimated stop-loss risk exceeds the 5% per-trade limit."
    elif margin > free:
        allowed, reason = False, "Insufficient free margin for this demo order."

    return DemoRiskDecision(
        allowed=allowed, reason=reason, max_trade_loss=max_trade,
        estimated_trade_loss=trade_loss, daily_loss_limit=day_limit,
        current_daily_loss=daily_loss, margin_required=margin, free_margin=free,
    )
