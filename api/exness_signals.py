"""DXB strategy signal persistence and lifecycle management.

DXB strategy rules decide whether a signal exists. Exness is only the
market-data source for quotes and candles; this module does not use a broker
signal feed or copy broker recommendations.
"""
from __future__ import annotations

import json
import logging
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from typing import Any

from indicators import analyse, atr
from signal_market_data import completed_candles
from exness_market import ExnessAPIError
from push_notifications import send_signal_event


DEFAULT_SYMBOLS = ("EURUSD", "GBPUSD", "USDJPY", "XAUUSD", "XAGUSD", "BTCUSD", "ETHUSD")
DEFAULT_TIMEFRAMES = ("M15",)
# H1 has repeatedly returned fewer than the 50 required closed candles for
# five of the seven default markets in the latest live Exness scanner reports.
# Keep H1 available for chart viewing and historical signal records, but do
# not create new H1 signals until live feed health is confirmed again.
DISABLED_SIGNAL_TIMEFRAMES = {"H1"}
ALLOWED_TIMEFRAMES = {"M5", "M15", "M30", "H1", "H4", "D1"}
ALLOWED_STATUSES = {"ACTIVE", "TP_HIT", "SL_HIT", "CLOSED", "CANCELLED", "EXPIRED"}


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _parse_quote_time(value: Any) -> float | None:
    if isinstance(value, (int, float)):
        stamp = float(value)
        return stamp / 1000 if stamp > 10_000_000_000 else stamp
    if isinstance(value, str):
        try:
            return datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp()
        except ValueError:
            try:
                stamp = float(value)
                return stamp / 1000 if stamp > 10_000_000_000 else stamp
            except ValueError:
                return None
    return None


class ExnessSignalEngine:
    def __init__(self) -> None:
        self._scan_lock = __import__("threading").Lock()
        self._timeframe_eligibility: dict[tuple[str, str], str] = {}
        self._timeframe_eligibility_updated_at = 0.0

    def set_timeframe_eligibility(self, results: list[dict[str, Any]]) -> None:
        """Apply the latest completed Exness data-health scan to signal scanning."""
        eligibility: dict[tuple[str, str], str] = {}
        for row in results:
            symbol = str(row.get("symbol") or "").upper()
            timeframe = str(row.get("timeframe") or "").upper()
            status = str(row.get("status") or "unknown")
            if symbol and timeframe:
                eligibility[(symbol, timeframe)] = status
        self._timeframe_eligibility = eligibility
        self._timeframe_eligibility_updated_at = time.time()

    def _timeframe_eligibility_reason(self, symbol: str, timeframe: str) -> str | None:
        # M15 remains the established baseline when diagnostics have not yet run.
        # Any additional interval must be explicitly healthy in a recent Exness scan.
        age = time.time() - self._timeframe_eligibility_updated_at
        has_scan = self._timeframe_eligibility_updated_at > 0
        if not has_scan or age > 1800:
            return None if timeframe == "M15" else "awaiting_recent_completed_exness_health_scan"
        status = self._timeframe_eligibility.get((symbol, timeframe))
        if status == "healthy":
            return None
        if status is None:
            return "not_in_latest_exness_health_scan"
        return "exness_data_health_" + status

    def _config(self) -> tuple[str, str]:
        base = os.getenv("SUPABASE_URL", "").rstrip("/")
        key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
        if not base or not key:
            raise RuntimeError("Signal storage is not configured on the API server.")
        return base, key

    def _request(self, path: str, method: str = "GET", payload: Any = None,
                 prefer: str | None = None) -> Any:
        base, key = self._config()
        body = None if payload is None else json.dumps(payload, separators=(",", ":")).encode("utf-8")
        headers = {
            "apikey": key,
            "Authorization": "Bearer " + key,
            "Accept": "application/json",
        }
        if body is not None:
            headers["Content-Type"] = "application/json"
        if prefer:
            headers["Prefer"] = prefer
        request = urllib.request.Request(base + path, data=body, headers=headers, method=method)
        try:
            with urllib.request.urlopen(request, timeout=15) as response:
                raw = response.read().decode("utf-8")
                return json.loads(raw) if raw else None
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode("utf-8", "replace")[:300]
            if exc.code == 409:
                return None
            logging.warning("Exness signal storage HTTP %s: %s", exc.code, detail)
            raise RuntimeError("Signal storage request failed (HTTP " + str(exc.code) + ").")
        except Exception as exc:
            logging.warning("Exness signal storage transport error: %s", type(exc).__name__)
            raise RuntimeError("Signal storage is temporarily unavailable.")

    def list_signals(self, status: str | None = None, limit: int = 50,
                     offset: int = 0) -> list[dict[str, Any]]:
        filters: dict[str, str] = {
            "select": "id,symbol,market_category,direction,timeframe,entry_price,stop_loss,take_profit,status,source,market_data_source,source_candle_time,ruleset,created_at,updated_at,closed_at",
            "order": "created_at.desc",
            "limit": str(limit),
            "offset": str(offset),
        }
        if status:
            if status not in ALLOWED_STATUSES:
                raise ValueError("Unsupported signal status.")
            filters["status"] = "eq." + status
        path = "/rest/v1/trading_signals?" + urllib.parse.urlencode(filters, safe="(),.*")
        result = self._request(path)
        return result if isinstance(result, list) else []

    def get_signal(self, signal_id: str) -> dict[str, Any] | None:
        path = "/rest/v1/trading_signals?" + urllib.parse.urlencode({
            "select": "*", "id": "eq." + signal_id, "limit": "1"
        }, safe="(),.*")
        result = self._request(path)
        return result[0] if isinstance(result, list) and result else None

    def _active_for(self, symbol: str) -> list[dict[str, Any]]:
        """Return every active signal for an instrument, across all timeframes."""
        path = "/rest/v1/trading_signals?" + urllib.parse.urlencode({
            "select": "id,symbol,timeframe,direction,entry_price,stop_loss,take_profit,status",
            "symbol": "eq." + symbol,
            "status": "eq.ACTIVE",
            "order": "created_at.asc",
            "limit": "100",
        }, safe="(),.*")
        result = self._request(path)
        return result if isinstance(result, list) else []

    def _update_status(self, signal: dict[str, Any], quote: dict[str, Any]) -> str | None:
        direction = signal.get("direction")
        bid, ask = float(quote["bid"]), float(quote["ask"])
        # Long exits execute against Bid; short exits execute against Ask.
        exit_price = bid if direction == "BUY" else ask
        stop = float(signal["stop_loss"])
        target = float(signal["take_profit"])
        next_status = None
        # If a quote gaps across both levels, conservatively record the stop first.
        if (direction == "BUY" and exit_price <= stop) or (direction == "SELL" and exit_price >= stop):
            next_status = "SL_HIT"
        elif (direction == "BUY" and exit_price >= target) or (direction == "SELL" and exit_price <= target):
            next_status = "TP_HIT"
        signal_id = str(signal.get("id") or "")
        if not next_status:
            entry = float(signal.get("entry_price") or 0)
            entry_reached = (direction == "BUY" and ask >= entry) or (direction == "SELL" and bid <= entry)
            if entry_reached and signal_id:
                send_signal_event(
                    "entry_reached", signal_id + ":entry_reached",
                    "DXB BOT SIGNALS — Entry reached",
                    f"{signal.get('symbol', '')} {direction} entry level has been reached.",
                    signal_id=signal_id,
                )
            return None
        stamp = _now()
        self._request(
            "/rest/v1/trading_signals?id=eq." + urllib.parse.quote(str(signal["id"]), safe=""),
            method="PATCH",
            payload={"status": next_status, "updated_at": stamp, "closed_at": stamp},
            prefer="return=minimal",
        )
        if signal_id:
            event_type = "sl_reached" if next_status == "SL_HIT" else "tp1_reached"
            event_label = "Stop-loss reached" if next_status == "SL_HIT" else "Take-profit 1 reached"
            send_signal_event(
                event_type, signal_id + ":" + event_type,
                "DXB BOT SIGNALS — " + event_label,
                f"{signal.get('symbol', '')} {direction}: {event_label.lower()}.",
                signal_id=signal_id,
            )
        return next_status

    def _market_category(self, symbol: str) -> str:
        if symbol in ("XAUUSD", "XAGUSD"):
            return "Precious Metals"
        crypto_bases = {
            "BTC", "ETH", "XRP", "SOL", "ADA", "DOGE", "LTC", "BCH", "DOT",
            "AVAX", "LINK", "XLM", "TRX", "BNB", "TON", "SHIB", "ETC",
            "NEAR", "ATOM", "UNI", "APT", "FIL", "ICP", "SUI"
        }
        for quote in ("USDT", "USD", "EUR", "GBP", "BTC", "ETH"):
            if symbol.endswith(quote) and symbol[:-len(quote)] in crypto_bases:
                return "Crypto"
        return "Forex"

    def _scan_pair(self, feed: Any, symbol: str, timeframe: str) -> dict[str, Any]:
        quote = feed.quote(symbol)
        quote_stamp = _parse_quote_time(quote.get("updated_at"))
        if quote_stamp is None or time.time() - quote_stamp > 120 or quote_stamp - time.time() > 30:
            return {"symbol": symbol, "timeframe": timeframe, "result": "skipped", "reason": "stale_or_unverifiable_quote"}

        active = self._active_for(symbol)
        transitioned = []
        for signal in active:
            new_status = self._update_status(signal, quote)
            if new_status:
                transitioned.append({"id": signal["id"], "status": new_status})

        # Enforce one open signal per instrument, not one per timeframe. This
        # blocks a second BUY or SELL candidate until every earlier signal for
        # this symbol has reached TP/SL or has been manually closed/cancelled.
        still_active = self._active_for(symbol)
        if still_active:
            return {"symbol": symbol, "timeframe": timeframe, "result": "active_signal_exists",
                    "active_signal_id": still_active[0].get("id"),
                    "active_signal_timeframe": still_active[0].get("timeframe"),
                    "status_updates": transitioned}

        market = feed.candles(symbol, timeframe, 120)
        # Filter by each candle's actual close boundary. This avoids using
        # a forming bar without unnecessarily dropping a bar already closed by Exness.
        completed = completed_candles(market.get("candles", []), timeframe)
        if len(completed) < 50:
            return {"symbol": symbol, "timeframe": timeframe, "result": "insufficient_candles",
                    "status_updates": transitioned}
        candles = []
        for row in completed:
            candles.append({
                "time": int(int(row["timestamp"]) / 1000),
                "open": float(row["open"]), "high": float(row["high"]),
                "low": float(row["low"]), "close": float(row["close"]),
                "tick_volume": float(row.get("volume", 0) or 0),
            })
        latest_closed = int(completed[-1]["timestamp"])
        daily = []
        if timeframe != "D1":
            try:
                daily_market = feed.candles(symbol, "D1", 4)
                for row in completed_candles(daily_market.get("candles", []), "D1"):
                    daily.append({
                        "time": int(int(row["timestamp"]) / 1000),
                        "open": float(row["open"]), "high": float(row["high"]),
                        "low": float(row["low"]), "close": float(row["close"]),
                        "tick_volume": float(row.get("volume", 0) or 0),
                    })
            except ExnessAPIError:
                daily = []

        analysis = analyse(candles, daily)
        atr_value = atr(candles, 14)
        candidate = analysis.get("signal")
        if candidate not in ("BUY_CANDIDATE", "SELL_CANDIDATE") or not atr_value or atr_value <= 0:
            return {"symbol": symbol, "timeframe": timeframe, "result": "no_candidate",
                    "analysis_signal": candidate, "status_updates": transitioned}

        direction = "BUY" if candidate == "BUY_CANDIDATE" else "SELL"
        bid, ask = float(quote["bid"]), float(quote["ask"])
        entry = ask if direction == "BUY" else bid
        stop = entry - 1.5 * atr_value if direction == "BUY" else entry + 1.5 * atr_value
        target = entry + 3.0 * atr_value if direction == "BUY" else entry - 3.0 * atr_value
        if min(entry, stop, target) <= 0:
            return {"symbol": symbol, "timeframe": timeframe, "result": "invalid_price_levels"}
        precision = 8 if self._market_category(symbol) == "Crypto" else 6
        record = {
            "symbol": symbol,
            "market_category": self._market_category(symbol),
            "direction": direction,
            "timeframe": timeframe,
            "entry_price": round(entry, precision),
            "stop_loss": round(stop, precision),
            "take_profit": round(target, precision),
            "status": "ACTIVE",
            "source": "DXB Strategy",
            "market_data_source": "Exness",
            "source_candle_time": latest_closed,
            "ruleset": "baseline-v0.3",
            "analysis": {
                "trend": analysis.get("trend"),
                "ema_9": analysis.get("ema_9"),
                "sma_9": analysis.get("sma_9"),
                "atr_14": atr_value,
                "risk_reward": 2.0,
                "support_resistance": analysis.get("support_resistance"),
                "entry_confirmation": analysis.get("entry_confirmation"),
                "entry_price_basis": "Exness Ask for BUY; Exness Bid for SELL",
                "exit_price_basis": "Exness Bid for BUY; Exness Ask for SELL",
                "signal_warning": "Analytical candidate only; baseline rules are not a validated trading strategy.",
            },
        }
        try:
            inserted = self._request(
                "/rest/v1/trading_signals",
                method="POST",
                payload=record,
                prefer="return=representation",
            )
        except RuntimeError:
            raise
        if isinstance(inserted, list) and inserted:
            created_signal = inserted[0]
            send_signal_event(
                "new_signal", str(created_signal.get("id")) + ":new_signal",
                "DXB BOT SIGNALS — New " + direction + " signal",
                f"{symbol} {direction} signal created on {timeframe}. Open DXB BOT SIGNALS to review entry, stop-loss and target.",
                signal_id=str(created_signal.get("id")),
            )
            return {"symbol": symbol, "timeframe": timeframe, "result": "created",
                    "signal": created_signal, "status_updates": transitioned}
        return {"symbol": symbol, "timeframe": timeframe, "result": "duplicate_or_not_created",
                "status_updates": transitioned}

    def monitor_active(self, feed: Any) -> dict[str, Any]:
        """Track active signal exits against the latest streamed Exness Bid/Ask."""
        filters = {
            "select": "id,symbol,direction,stop_loss,take_profit,status",
            "status": "eq.ACTIVE",
            "order": "created_at.asc",
            "limit": "1000",
        }
        path = "/rest/v1/trading_signals?" + urllib.parse.urlencode(filters, safe="(),.*")
        active = self._request(path)
        rows = active if isinstance(active, list) else []
        updated = []
        for signal in rows:
            symbol = str(signal.get("symbol") or "").upper()
            if not symbol:
                continue
            try:
                quote = feed.quote(symbol)
                quote_stamp = _parse_quote_time(quote.get("updated_at"))
                if quote_stamp is None or time.time() - quote_stamp > 120 or quote_stamp - time.time() > 30:
                    continue
                status = self._update_status(signal, quote)
                if status:
                    updated.append({"id": signal["id"], "symbol": symbol, "status": status})
            except ExnessAPIError:
                # A disconnected or closed-market quote is not evidence that a
                # stop or target has been reached; leave the signal ACTIVE.
                continue
        return {"active_checked": len(rows), "status_updates": updated, "checked_at": _now()}

    def scan(self, feed: Any) -> dict[str, Any]:
        if not self._scan_lock.acquire(blocking=False):
            return {"status": "already_running", "results": []}
        try:
            symbols = tuple(x.strip().upper() for x in os.getenv(
                "DXB_SIGNAL_SYMBOLS", ",".join(DEFAULT_SYMBOLS)
            ).split(",") if x.strip())
            configured_timeframes = tuple(x.strip().upper() for x in os.getenv(
                "DXB_SIGNAL_TIMEFRAMES", ",".join(DEFAULT_TIMEFRAMES)
            ).split(",") if x.strip())
            if not symbols or any(tf not in ALLOWED_TIMEFRAMES for tf in configured_timeframes):
                raise RuntimeError("Signal scanner symbols or timeframes are invalid.")
            disabled = tuple(tf for tf in configured_timeframes if tf in DISABLED_SIGNAL_TIMEFRAMES)
            timeframes = tuple(tf for tf in configured_timeframes if tf not in DISABLED_SIGNAL_TIMEFRAMES)
            results = [
                {"timeframe": tf, "result": "timeframe_disabled",
                 "reason": "Disabled for new signals because recent Exness scans returned insufficient closed candles."}
                for tf in disabled
            ]
            if not timeframes:
                return {"status": "completed", "results": results, "scanned_at": _now()}
            quotes: dict[str, dict[str, Any]] = {}
            for symbol in symbols:
                try:
                    session = feed.market_session(symbol) if hasattr(feed, "market_session") else "EXPECTED_OPEN"
                    if session == "CLOSED_WEEKEND":
                        results.append({"symbol": symbol, "result": "market_closed",
                                        "reason": "Weekend trading session is closed; bid/ask and signal scanning are paused."})
                        continue
                    if not feed.supported_symbol(symbol):
                        results.append({"symbol": symbol, "result": "unsupported_symbol"})
                        continue
                    quotes[symbol] = feed.quote(symbol)
                except ExnessAPIError as exc:
                    results.append({"symbol": symbol, "result": "quote_unavailable",
                                    "reason": exc.detail})
            for symbol in symbols:
                if symbol not in quotes:
                    continue
                for timeframe in timeframes:
                    eligibility_reason = self._timeframe_eligibility_reason(symbol, timeframe)
                    if eligibility_reason:
                        results.append({
                            "symbol": symbol, "timeframe": timeframe,
                            "result": "timeframe_not_eligible",
                            "reason": eligibility_reason,
                        })
                        continue
                    try:
                        # Use the already-cached live quote for this symbol so a
                        # single WebSocket tick subscription is shared per scan.
                        class CachedFeed:
                            def quote(self, requested: str) -> dict[str, Any]:
                                return quotes[requested]
                            def candles(self, requested: str, tf: str, limit: int) -> dict[str, Any]:
                                return feed.candles(requested, tf, limit)
                        results.append(self._scan_pair(CachedFeed(), symbol, timeframe))
                    except ExnessAPIError as exc:
                        results.append({"symbol": symbol, "timeframe": timeframe,
                                        "result": "market_data_unavailable", "reason": exc.detail})
                    except Exception as exc:
                        logging.exception("Signal scan failed for %s %s", symbol, timeframe)
                        results.append({"symbol": symbol, "timeframe": timeframe,
                                        "result": "error", "reason": str(exc)[:160]})
            return {"status": "completed", "results": results, "scanned_at": _now()}
        finally:
            self._scan_lock.release()


exness_signal_engine = ExnessSignalEngine()
