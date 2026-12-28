"""Validation and completion filtering for live signal-scanner candles."""
from __future__ import annotations

import math
import time
from typing import Any


TIMEFRAME_SECONDS = {
    "M5": 300, "M15": 900, "M30": 1800,
    "H1": 3600, "H4": 14400, "D1": 86400,
}


def completed_candles(rows: Any, timeframe: str, now_ms: int | None = None) -> list[dict[str, Any]]:
    """Return unique, valid candles whose full timeframe has elapsed.

    Exness candle timestamps are candle-open times in milliseconds. Filtering
    by the actual close boundary avoids both intrabar repainting and blindly
    discarding the newest bar when the provider has already closed it.
    """
    seconds = TIMEFRAME_SECONDS.get(str(timeframe).upper())
    if seconds is None or not isinstance(rows, list):
        return []
    current_ms = int(time.time() * 1000) if now_ms is None else int(now_ms)
    unique: dict[int, dict[str, Any]] = {}
    for row in rows:
        if not isinstance(row, dict):
            continue
        try:
            stamp = int(row["timestamp"])
            values = {key: float(row[key]) for key in ("open", "high", "low", "close")}
        except (KeyError, TypeError, ValueError, OverflowError):
            continue
        if stamp <= 0 or stamp + seconds * 1000 > current_ms:
            continue
        if not all(math.isfinite(value) and value > 0 for value in values.values()):
            continue
        high, low = values["high"], values["low"]
        if high < max(values["open"], values["close"], low):
            continue
        if low > min(values["open"], values["close"], high):
            continue
        clean = dict(row)
        clean.update(values)
        clean["timestamp"] = stamp
        unique[stamp] = clean
    return [unique[stamp] for stamp in sorted(unique)]
