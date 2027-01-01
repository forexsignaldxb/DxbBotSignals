"""Pure, deterministic rules for the DXB BOT SIGNALS demo-account foundation.

No persistence or broker execution lives here. Database allocation must use a
PostgreSQL sequence/transaction in the follow-up migration, never a process counter.
"""
from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from typing import Final

STARTING_BALANCE: Final = Decimal("2000.00")
MAX_BALANCE: Final = Decimal("5000.00")
MAX_ACTIVE_ACCOUNTS: Final = 3
ACCOUNT_ID_PREFIX: Final = "AEDXB"
FIRST_ACCOUNT_NUMBER: Final = 7701
MAX_TRADE_RISK_PERCENT: Final = Decimal("5")
DAILY_LOSS_LIMIT_PERCENT: Final = Decimal("10")
DEFAULT_LEVERAGE: Final = 1000
DEFAULT_RISK_REWARD: Final = Decimal("1.3")


class DemoAccountRuleError(ValueError):
    """A requested demo-account operation violates a platform rule."""


def money(value: Decimal | int | float | str) -> Decimal:
    try:
        result = Decimal(str(value)).quantize(Decimal("0.01"))
    except (InvalidOperation, ValueError, TypeError):
        raise DemoAccountRuleError("Amount must be a valid monetary value.") from None
    if not result.is_finite():
        raise DemoAccountRuleError("Amount must be finite.")
    return result


def account_identifier(sequence_number: int) -> str:
    """Format a globally allocated sequence value; never allocate locally."""
    if isinstance(sequence_number, bool) or sequence_number < FIRST_ACCOUNT_NUMBER:
        raise DemoAccountRuleError("Account sequence number is invalid.")
    return f"{ACCOUNT_ID_PREFIX}{sequence_number}"


def validate_account_creation(active_account_count: int) -> None:
    if active_account_count < 0:
        raise DemoAccountRuleError("Active account count cannot be negative.")
    if active_account_count >= MAX_ACTIVE_ACCOUNTS:
        raise DemoAccountRuleError("A user may have at most three active demo accounts.")


def validate_reload(current_balance: Decimal | int | float | str,
                    requested_balance: Decimal | int | float | str) -> Decimal:
    """Return the new balance; the $5,000 value is a cap, not an extra credit."""
    current, requested = money(current_balance), money(requested_balance)
    if current < 0 or requested <= 0:
        raise DemoAccountRuleError("Balances must be non-negative and reload must be positive.")
    if requested > MAX_BALANCE:
        raise DemoAccountRuleError("A demo account balance cannot exceed $5,000.")
    if requested <= current:
        raise DemoAccountRuleError("Reload balance must be greater than the current balance.")
    if current > MAX_BALANCE:
        raise DemoAccountRuleError("Current balance exceeds the configured demo cap.")
    return requested


def maximum_trade_loss(account_basis: Decimal | int | float | str) -> Decimal:
    basis = money(account_basis)
    if basis <= 0:
        raise DemoAccountRuleError("Account risk basis must be positive.")
    return (basis * MAX_TRADE_RISK_PERCENT / Decimal("100")).quantize(Decimal("0.01"))


def daily_loss_limit(day_open_equity: Decimal | int | float | str) -> Decimal:
    equity = money(day_open_equity)
    if equity <= 0:
        raise DemoAccountRuleError("Daily opening equity must be positive.")
    return (equity * DAILY_LOSS_LIMIT_PERCENT / Decimal("100")).quantize(Decimal("0.01"))


@dataclass(frozen=True)
class AccountClosureCheck:
    allowed: bool
    reason: str


def check_account_closure(open_position_count: int) -> AccountClosureCheck:
    if open_position_count < 0:
        raise DemoAccountRuleError("Open position count cannot be negative.")
    if open_position_count:
        return AccountClosureCheck(False, "Close or safely resolve all open positions before account closure.")
    return AccountClosureCheck(True, "No open positions; closure may be requested.")
