"""Provider-neutral candle normalization for isolated strategy research.

This module is deliberately not imported by the production signal scanner.
It performs no I/O, persistence, notifications, or signal generation.
"""
from __future__ import annotations

from datetime import datetime, timezone, timedelta
import math
from typing import Any, Iterable, Mapping


class CandleDataError(ValueError):
    """Raised when candle data cannot be safely normalized."""


_TIMEFRAME_ALIASES = {"MN": "MN1", "MN1": "MN1"}
_FIXED_SECONDS = {
    "M1": 60, "M3": 180, "M5": 300, "M10": 600, "M15": 900,
    "M30": 1800, "H1": 3600, "H2": 7200, "H4": 14400,
    "D1": 86400, "W1": 604800,
}


def normalize_timeframe(value: str) -> str:
    if not isinstance(value, str) or not value.strip():
        raise CandleDataError("timeframe_missing")
    key = value.strip().upper()
    key = _TIMEFRAME_ALIASES.get(key, key)
    if key not in _FIXED_SECONDS and key != "MN1":
        raise CandleDataError("timeframe_unsupported")
    return key


def _utc_datetime(value: Any) -> datetime:
    if isinstance(value, bool):
        raise CandleDataError("timestamp_invalid")
    if isinstance(value, (int, float)):
        if not math.isfinite(float(value)):
            raise CandleDataError("timestamp_invalid")
        stamp = float(value)
        if stamp > 10_000_000_000:
            stamp /= 1000.0
        try:
            return datetime.fromtimestamp(stamp, tz=timezone.utc)
        except (OverflowError, OSError, ValueError):
            raise CandleDataError("timestamp_invalid") from None
    if isinstance(value, str):
        raw = value.strip()
        if not raw:
            raise CandleDataError("timestamp_invalid")
        try:
            numeric = float(raw)
        except ValueError:
            numeric = None
        if numeric is not None:
            return _utc_datetime(numeric)
        try:
            parsed = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        except ValueError:
            raise CandleDataError("timestamp_invalid") from None
        if parsed.tzinfo is None:
            raise CandleDataError("timestamp_timezone_missing")
        return parsed.astimezone(timezone.utc)
    raise CandleDataError("timestamp_invalid")


def _period_end(start: datetime, timeframe: str) -> datetime:
    if timeframe in _FIXED_SECONDS:
        return start + timedelta(seconds=_FIXED_SECONDS[timeframe])
    if timeframe == "MN1":
        if start.month == 12:
            return start.replace(year=start.year + 1, month=1, day=1)
        return start.replace(month=start.month + 1, day=1)
    raise CandleDataError("timeframe_unsupported")


def normalize_candles(
    rows: Iterable[Mapping[str, Any]],
    *,
    provider: str,
    symbol: str,
    timeframe: str,
    price_basis: str,
    as_of: Any,
) -> dict[str, Any]:
    """Validate candles and separate closed bars from the still-forming bar.

    Input order is preserved and must already be strictly chronological.
    Timestamps represent candle opening times. The caller must supply an
    explicit provider and price-basis label; neither is guessed.
    """
    if not provider or not str(provider).strip():
        raise CandleDataError("provider_missing")
    if not symbol or not str(symbol).strip():
        raise CandleDataError("symbol_missing")
    if not price_basis or not str(price_basis).strip():
        raise CandleDataError("price_basis_missing")

    tf = normalize_timeframe(timeframe)
    cutoff = _utc_datetime(as_of)
    normalized: list[dict[str, Any]] = []
    previous: int | None = None

    for index, row in enumerate(rows):
        if not isinstance(row, Mapping):
            raise CandleDataError("candle_not_object")
        stamp_value = row.get("timestamp", row.get("time"))
        opened = _utc_datetime(stamp_value)
        stamp = int(opened.timestamp())
        if previous is not None and stamp <= previous:
            raise CandleDataError("timestamps_not_strictly_increasing")
        previous = stamp

        prices: dict[str, float] = {}
        for field in ("open", "high", "low", "close"):
            try:
                value = float(row[field])
            except (KeyError, TypeError, ValueError, OverflowError):
                raise CandleDataError("ohlc_value_invalid") from None
            if not math.isfinite(value) or value <= 0:
                raise CandleDataError("ohlc_value_invalid")
            prices[field] = value
        if prices["high"] < max(prices["open"], prices["close"], prices["low"]):
            raise CandleDataError("ohlc_relationship_invalid")
        if prices["low"] > min(prices["open"], prices["close"], prices["high"]):
            raise CandleDataError("ohlc_relationship_invalid")

        candle = {
            "timestamp": stamp,
            **prices,
            "provider": str(provider).strip(),
            "symbol": str(symbol).strip().upper(),
            "timeframe": tf,
            "price_basis": str(price_basis).strip(),
            "source_timestamp": stamp_value,
            "source_index": index,
        }
        volume = row.get("volume", row.get("tick_volume"))
        if volume is not None:
            try:
                volume_value = float(volume)
            except (TypeError, ValueError, OverflowError):
                raise CandleDataError("volume_invalid") from None
            if not math.isfinite(volume_value) or volume_value < 0:
                raise CandleDataError("volume_invalid")
            candle["volume"] = volume_value

        candle_end = _period_end(opened, tf)
        candle["close_time"] = int(candle_end.timestamp())
        candle["is_complete"] = candle_end <= cutoff
        normalized.append(candle)

    closed = [item for item in normalized if item["is_complete"]]
    forming = [item for item in normalized if not item["is_complete"]]
    return {
        "provider": str(provider).strip(),
        "symbol": str(symbol).strip().upper(),
        "timeframe": tf,
        "price_basis": str(price_basis).strip(),
        "as_of": int(cutoff.timestamp()),
        "candles": closed,
        "forming_candles": forming,
        "data_status": "READY" if closed else "DATA_UNAVAILABLE",
        "reason": None if closed else "no_completed_candles",
    }
