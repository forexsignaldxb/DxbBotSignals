"""Read-only historical candle retrieval for isolated full-strategy research.

This module is dependency-injected: callers supply a provider fetch function.
It does not import the production scanner, persist data, publish signals, or trade.
"""
from __future__ import annotations

from datetime import datetime, timezone
import re
from typing import Any, Callable

from full_strategy_candles import CandleDataError, normalize_candles, normalize_timeframe


class HistoricalDataError(ValueError):
    """Raised when a historical request or provider response is unsafe."""


MAX_PROVIDER_CANDLES = 1000
FetchHistory = Callable[[str, str, datetime, datetime], dict[str, Any]]


def _aware_utc(value: datetime, field: str) -> datetime:
    if not isinstance(value, datetime) or value.tzinfo is None or value.utcoffset() is None:
        raise HistoricalDataError(field + "_timezone_required")
    return value.astimezone(timezone.utc)


def retrieve_historical_candles(
    fetch_history: FetchHistory,
    *,
    provider: str,
    symbol: str,
    timeframe: str,
    start: datetime,
    end: datetime,
    as_of: datetime | None = None,
    max_candles: int = MAX_PROVIDER_CANDLES,
) -> dict[str, Any]:
    """Fetch a bounded history window and split warm-up from evaluation candles.

    start is inclusive and end is exclusive. Provider fetchers may return
    earlier warm-up candles; those are preserved separately. All output candles
    are normalized and completed as of the supplied timestamp.
    """
    if not callable(fetch_history):
        raise HistoricalDataError("history_fetcher_invalid")
    if not provider or not str(provider).strip():
        raise HistoricalDataError("provider_missing")
    if not symbol or not str(symbol).strip():
        raise HistoricalDataError("symbol_missing")
    if isinstance(max_candles, bool) or not isinstance(max_candles, int):
        raise HistoricalDataError("max_candles_invalid")
    if max_candles < 1 or max_candles > MAX_PROVIDER_CANDLES:
        raise HistoricalDataError("max_candles_out_of_range")

    start_utc = _aware_utc(start, "start")
    end_utc = _aware_utc(end, "end")
    now_utc = _aware_utc(as_of or datetime.now(timezone.utc), "as_of")
    if end_utc <= start_utc:
        raise HistoricalDataError("range_invalid")
    if end_utc > now_utc:
        raise HistoricalDataError("range_end_in_future")

    try:
        tf = normalize_timeframe(timeframe)
        response = fetch_history(str(symbol).strip().upper(), tf, start_utc, end_utc)
    except (CandleDataError, HistoricalDataError):
        raise
    except Exception as exc:
        # Do not leak provider credentials, URLs, or upstream response bodies.
        raise HistoricalDataError("provider_fetch_failed:" + type(exc).__name__) from None

    if not isinstance(response, dict):
        raise HistoricalDataError("provider_response_invalid")
    actual_provider = str(response.get("provider") or "").strip()
    if actual_provider.casefold() != str(provider).strip().casefold():
        raise HistoricalDataError("provider_identity_mismatch")
    price_basis = str(response.get("price_basis") or "").strip()
    if not price_basis:
        raise HistoricalDataError("price_basis_missing")
    expected_symbol = re.sub(r"[^A-Z0-9]", "", str(symbol).upper())
    actual_symbol = re.sub(r"[^A-Z0-9]", "", str(response.get("symbol") or "").upper())
    if actual_symbol != expected_symbol:
        raise HistoricalDataError("symbol_identity_mismatch")
    try:
        actual_timeframe = normalize_timeframe(str(response.get("timeframe") or ""))
    except CandleDataError:
        raise HistoricalDataError("timeframe_identity_mismatch") from None
    if actual_timeframe != tf:
        raise HistoricalDataError("timeframe_identity_mismatch")
    rows = response.get("candles")
    if not isinstance(rows, list):
        raise HistoricalDataError("provider_candles_invalid")
    if len(rows) > max_candles:
        raise HistoricalDataError("provider_candle_limit_exceeded")

    try:
        normalized = normalize_candles(
            rows,
            provider=actual_provider,
            symbol=actual_symbol,
            timeframe=actual_timeframe,
            price_basis=price_basis,
            # normalize_candles accepts Unix timestamps, not datetime objects.
            as_of=now_utc.timestamp(),
        )
    except CandleDataError as exc:
        raise HistoricalDataError("candle_validation_failed:" + str(exc)) from None

    start_ts = int(start_utc.timestamp())
    end_ts = int(end_utc.timestamp())
    closed = normalized["candles"]
    period = [c for c in closed if start_ts <= c["timestamp"] < end_ts]
    warmup = [c for c in closed if c["timestamp"] < start_ts]
    forming = normalized["forming_candles"]

    return {
        "data_status": "READY" if period else "DATA_UNAVAILABLE",
        "reason": None if period else "no_completed_period_candles",
        "provider": actual_provider,
        "symbol": normalized["symbol"],
        "timeframe": normalized["timeframe"],
        "price_basis": normalized["price_basis"],
        "requested_start": start_utc.isoformat(),
        "requested_end_exclusive": end_utc.isoformat(),
        "as_of": normalized["as_of"],
        "warmup_candles": warmup,
        "period_candles": period,
        "forming_candles": forming,
        "warmup_count": len(warmup),
        "period_count": len(period),
        "forming_count": len(forming),
        "provider_candle_count": len(rows),
        "closed_candles_only": True,
    }


def exness_history_fetcher(feed: Any) -> FetchHistory:
    """Adapt the existing read-only Exness candle method without importing it."""
    if feed is None or not callable(getattr(feed, "candles", None)):
        raise HistoricalDataError("exness_feed_invalid")

    def fetch(symbol: str, timeframe: str, start: datetime, end: datetime) -> dict[str, Any]:
        return feed.candles(
            symbol=symbol,
            timeframe="MN" if timeframe == "MN1" else timeframe,
            limit=MAX_PROVIDER_CANDLES,
            start=start,
            end=end,
        )

    return fetch
