"""Owner-only API for running and reviewing isolated Exness historical backtests."""
from __future__ import annotations

import json
import logging
import math
import os
import re
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from typing import Any, Literal

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

from backtest import run_backtest


class BacktestRunRequest(BaseModel):
    symbol: str = Field(min_length=3, max_length=40)
    timeframe: Literal["M5", "M15", "H1", "H4"] = "M15"
    test_type: Literal["BACKTEST", "RETEST"] = "BACKTEST"
    start: str = Field(min_length=20, max_length=40)
    end: str = Field(min_length=20, max_length=40)
    spread: float = Field(ge=0, le=100000)


def _parse_period(start: str, end: str):
    try:
        start_dt = datetime.fromisoformat(start.replace("Z", "+00:00"))
        end_dt = datetime.fromisoformat(end.replace("Z", "+00:00"))
    except ValueError:
        raise HTTPException(400, "Start and end must be valid ISO-8601 timestamps.")
    if start_dt.tzinfo is None or end_dt.tzinfo is None:
        raise HTTPException(400, "Start and end must include a timezone offset.")
    if end_dt <= start_dt:
        raise HTTPException(400, "End must be later than start.")
    if (end_dt - start_dt).total_seconds() > 3 * 86400:
        raise HTTPException(400, "Each run is limited to a maximum three-day test window.")
    if end_dt > datetime.now(timezone.utc):
        raise HTTPException(400, "The test period must end in the past; forming candles are excluded.")
    return start_dt, end_dt


def _rest(path: str, method: str = "GET", payload: Any = None):
    base = os.getenv("SUPABASE_URL", "").rstrip("/")
    key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not base or not key:
        raise HTTPException(503, "Private backtest report storage is not configured.")
    body = None if payload is None else json.dumps(payload, separators=(",", ":")).encode("utf-8")
    req = urllib.request.Request(
        base + path, data=body,
        headers={
            "apikey": key, "Authorization": "Bearer " + key,
            "Accept": "application/json", "Content-Type": "application/json",
            "Prefer": "return=representation",
        },
        method=method,
    )
    try:
        with urllib.request.urlopen(req, timeout=25) as response:
            raw = response.read().decode("utf-8")
            return json.loads(raw) if raw else None
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", "replace")[:300]
        logging.error("Backtest report storage returned HTTP %s: %s", exc.code, detail)
        raise HTTPException(502, "Backtest report storage request failed.")
    except Exception:
        logging.exception("Backtest report storage unavailable")
        raise HTTPException(503, "Backtest report storage is unavailable.")


def _stamp(row: dict[str, Any]) -> float:
    value = float(row.get("timestamp", row.get("time", 0)))
    return value / 1000 if value > 10_000_000_000 else value


def create_backtest_admin_router(require_admin, exness_feed, is_supported_symbol):
    router = APIRouter()

    @router.get("/v1/admin/backtest/reports")
    def list_backtest_reports(
        limit: int = 30,
        authorization: str | None = Header(default=None),
    ):
        require_admin(authorization)
        safe_limit = max(1, min(int(limit), 50))
        query = urllib.parse.urlencode({
            "select": "id,test_type,symbol,timeframe,period_start,period_end_exclusive,created_at,report",
            "strategy_version": "eq.baseline-v0.2",
            "order": "created_at.desc",
            "limit": str(safe_limit),
        })
        items = _rest("/rest/v1/strategy_backtest_reports?" + query) or []
        return {"items": items, "count": len(items), "strategy_version": "baseline-v0.2"}

    @router.post("/v1/admin/backtest/exness/run")
    def run_exness_backtest(
        payload: BacktestRunRequest,
        authorization: str | None = Header(default=None),
    ):
        admin_id = require_admin(authorization)
        symbol = payload.symbol.strip().upper()
        if not re.fullmatch(r"[A-Z0-9._-]{3,40}", symbol) or not is_supported_symbol(symbol):
            raise HTTPException(400, "Choose a supported forex pair, crypto pair, gold or silver instrument.")
        start_dt, end_dt = _parse_period(payload.start, payload.end)

        controls_query = urllib.parse.urlencode({
            "strategy_version": "eq.baseline-v0.2",
            "select": "backtest_enabled,retest_required",
            "limit": "1",
        })
        controls = _rest("/rest/v1/strategy_validation_controls?" + controls_query)
        if not controls:
            raise HTTPException(503, "Strategy validation controls are not initialized.")
        if not controls[0].get("backtest_enabled", True):
            raise HTTPException(409, "Backtesting is switched off in the owner validation controls.")

        if payload.test_type == "RETEST":
            prior_query = urllib.parse.urlencode({
                "strategy_version": "eq.baseline-v0.2",
                "test_type": "eq.BACKTEST",
                "select": "period_start,period_end_exclusive",
                "order": "created_at.desc",
                "limit": "50",
            })
            prior = _rest("/rest/v1/strategy_backtest_reports?" + prior_query) or []
            if not prior:
                raise HTTPException(409, "Run and save a backtest before starting the independent retest.")
            for saved in prior:
                prior_start = datetime.fromisoformat(saved["period_start"].replace("Z", "+00:00"))
                prior_end = datetime.fromisoformat(saved["period_end_exclusive"].replace("Z", "+00:00"))
                if start_dt < prior_end and end_dt > prior_start:
                    raise HTTPException(409, "The retest period must not overlap any saved backtest period.")

        allowed_seconds = {"M5": 300, "M15": 900, "H1": 3600, "H4": 14400}
        try:
            market = exness_feed.candles(
                symbol, payload.timeframe, 1000,
                start=start_dt, end=end_dt,
            )
        except Exception as exc:
            status = getattr(exc, "status_code", 503)
            detail = getattr(exc, "detail", "Exness historical candles are unavailable.")
            raise HTTPException(status, detail)

        now_ts = datetime.now(timezone.utc).timestamp()
        start_ts, end_ts = start_dt.timestamp(), end_dt.timestamp()
        seconds = allowed_seconds[payload.timeframe]
        warmup_start = start_ts - 52 * seconds
        closed = []
        for row in market.get("candles", []):
            try:
                stamp = _stamp(row)
                if stamp >= warmup_start and stamp < end_ts and stamp + seconds <= now_ts:
                    closed.append({
                        "time": int(stamp),
                        "open": float(row["open"]), "high": float(row["high"]),
                        "low": float(row["low"]), "close": float(row["close"]),
                        "tick_volume": float(row.get("tick_volume", row.get("volume", 0)) or 0),
                    })
            except (KeyError, TypeError, ValueError):
                continue
        closed.sort(key=lambda item: item["time"])
        warmup_count = sum(1 for row in closed if row["time"] < start_ts)
        period_count = sum(1 for row in closed if row["time"] >= start_ts)
        if warmup_count < 52:
            raise HTTPException(422, "Exness returned fewer than 52 closed warm-up candles for this date range.")
        if period_count < 1:
            raise HTTPException(422, "No completed Exness candles were returned inside the selected test period.")

        try:
            report = run_backtest(
                closed, symbol, payload.timeframe, start_dt.isoformat(),
                end_dt.isoformat(), spread=payload.spread,
            )
        except ValueError as exc:
            raise HTTPException(422, str(exc))

        report.update({
            "provider": "Exness",
            "price_basis": "Bid OHLC candles",
            "test_type": payload.test_type,
            "warmup_candles": warmup_count,
            "period_candles": period_count,
            "owner_review_status": "PENDING",
            "validation_note": "A saved report is not an automatic pass. Owner-defined acceptance criteria and explicit approval are still required.",
        })
        record = {
            "strategy_version": "baseline-v0.2",
            "test_type": payload.test_type,
            "symbol": symbol,
            "timeframe": payload.timeframe,
            "period_start": start_dt.isoformat(),
            "period_end_exclusive": end_dt.isoformat(),
            "spread_price_units": payload.spread,
            "status": "COMPLETED",
            "report": report,
            "created_by": admin_id,
        }
        rows = _rest("/rest/v1/strategy_backtest_reports", "POST", record)
        if not isinstance(rows, list) or not rows:
            raise HTTPException(502, "The backtest ran but its report could not be confirmed as saved.")
        return {"item": rows[0], "report": report}

    return router
