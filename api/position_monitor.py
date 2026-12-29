"""Pure rules for automatically closing demo journal positions from executable quotes."""
from typing import Any

def validate_position_levels(direction: str, entry_price: float, stop_loss: float | None, take_profit: float | None) -> None:
    direction = str(direction).upper()
    entry = float(entry_price)
    if direction == "BUY":
        if stop_loss is not None and float(stop_loss) >= entry:
            raise ValueError("For BUY positions, stop loss must be below entry price.")
        if take_profit is not None and float(take_profit) <= entry:
            raise ValueError("For BUY positions, take profit must be above entry price.")
    elif direction == "SELL":
        if stop_loss is not None and float(stop_loss) <= entry:
            raise ValueError("For SELL positions, stop loss must be above entry price.")
        if take_profit is not None and float(take_profit) >= entry:
            raise ValueError("For SELL positions, take profit must be below entry price.")
    else:
        raise ValueError("Direction must be BUY or SELL.")

def evaluate_demo_exit(position: dict[str, Any], quote: dict[str, Any]) -> dict[str, Any] | None:
    """BUY exits use Bid; SELL exits use Ask, matching executable close sides."""
    try:
        bid, ask = float(quote.get("bid", 0)), float(quote.get("ask", 0))
        stop = float(position["stop_loss"]) if position.get("stop_loss") is not None else None
        target = float(position["take_profit"]) if position.get("take_profit") is not None else None
    except (TypeError, ValueError, KeyError):
        return None
    if bid <= 0 or ask <= 0 or ask < bid:
        return None
    direction = str(position.get("direction", "")).upper()
    if direction == "BUY":
        if stop is not None and bid <= stop:
            return {"reason": "STOP_LOSS", "close_price": bid, "quote_side": "BID"}
        if target is not None and bid >= target:
            return {"reason": "TAKE_PROFIT", "close_price": bid, "quote_side": "BID"}
    elif direction == "SELL":
        if stop is not None and ask >= stop:
            return {"reason": "STOP_LOSS", "close_price": ask, "quote_side": "ASK"}
        if target is not None and ask <= target:
            return {"reason": "TAKE_PROFIT", "close_price": ask, "quote_side": "ASK"}
    return None
