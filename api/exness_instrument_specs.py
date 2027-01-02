"""Private, fail-closed access to verified Exness instrument specifications.

This module never invents contract values and never treats another broker's
catalogue as an Exness specification. Unverified or expired rows are unavailable
to position sizing.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
from decimal import Decimal, InvalidOperation
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from typing import Any, Callable

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field


def _private_rest(path: str, method: str = "GET", payload: Any = None, prefer: str | None = None) -> Any:
    base_url = os.getenv("SUPABASE_URL", "").rstrip("/")
    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not base_url or not service_key:
        raise HTTPException(503, "Private instrument specification storage is not configured.")
    body = None if payload is None else json.dumps(payload, separators=(",", ":")).encode("utf-8")
    headers = {
        "apikey": service_key,
        "Authorization": "Bearer " + service_key,
        "Accept": "application/json",
    }
    if body is not None:
        headers["Content-Type"] = "application/json"
    if prefer:
        headers["Prefer"] = prefer
    request = urllib.request.Request(base_url + path, data=body, headers=headers, method=method)
    try:
        with urllib.request.urlopen(request, timeout=12) as response:
            raw = response.read().decode("utf-8")
            return json.loads(raw) if raw else []
    except urllib.error.HTTPError:
        raise HTTPException(503, "Verified instrument specification lookup failed.") from None
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(503, "Private instrument specification storage is unavailable.") from None


def _valid_row(row: dict[str, Any], symbol: str, now: datetime | None = None) -> bool:
    now = now or datetime.now(timezone.utc)
    if str(row.get("broker", "")).lower() != "exness":
        return False
    if str(row.get("symbol", "")).upper() != symbol:
        return False
    if row.get("verification_status") != "verified" or row.get("position_sizing_enabled") is not True:
        return False
    if not row.get("verified_at") or not row.get("verified_by") or not row.get("source_sha256"):
        return False
    try:
        expires = datetime.fromisoformat(str(row["expires_at"]).replace("Z", "+00:00"))
        if expires.tzinfo is None or expires <= now:
            return False
    except (KeyError, TypeError, ValueError):
        return False
    for key in ("price_value_per_lot", "margin_per_lot", "minimum_volume", "maximum_volume", "volume_step"):
        try:
            if float(row[key]) <= 0:
                return False
        except (KeyError, TypeError, ValueError):
            return False
    return True


def get_verified_spec(symbol: str) -> dict[str, Any]:
    code = str(symbol or "").strip().upper()
    if not code or len(code) > 32:
        raise HTTPException(400, "A valid exact Exness broker symbol is required.")
    query = urllib.parse.urlencode({
        "broker": "eq.Exness",
        "symbol": "eq." + code,
        "verification_status": "eq.verified",
        "position_sizing_enabled": "eq.true",
        "select": "broker,symbol,account_type,specification_version,contract_size,tick_size,"
                  "tick_value_per_lot,price_value_per_lot,margin_rate,margin_currency,margin_per_lot,"
                  "minimum_volume,maximum_volume,volume_step,calculation_mode,source,source_sha256,"
                  "verification_status,position_sizing_enabled,verified_at,verified_by,expires_at",
        "order": "effective_at.desc",
        "limit": "10",
    })
    rows = _private_rest("/rest/v1/exness_instrument_specs?" + query)
    valid = [row for row in (rows or []) if isinstance(row, dict) and _valid_row(row, code)]
    if not valid:
        raise HTTPException(404, "No current verified Exness specification is enabled for position sizing.")
    return valid[0]


def create_exness_specs_router(require_member: Callable[[str | None], str]) -> APIRouter:
    router = APIRouter(prefix="/v1/demo-instruments", tags=["demo-instrument-specifications"])

    @router.get("/{symbol}/specification")
    def read_specification(symbol: str, authorization: str | None = Header(default=None)):
        require_member(authorization)
        row = get_verified_spec(symbol)
        # Only the normalized, non-secret contract fields needed by the calculator are returned.
        return {"item": row}

    return router


class ExnessSpecImportRequest(BaseModel):
    symbols: list[str] = Field(min_length=1, max_length=10)


def _positive_decimal(value: Any) -> Decimal | None:
    try:
        parsed = Decimal(str(value))
        return parsed if parsed.is_finite() and parsed > 0 else None
    except (InvalidOperation, TypeError, ValueError):
        return None


def _pending_spec_candidate(symbol: str, raw: dict[str, Any]) -> dict[str, Any] | None:
    """Normalize broker-returned conditions without inventing sizing conversions."""
    code = str(symbol or "").strip().upper()
    if not re.fullmatch(r"[A-Z0-9._-]{2,32}", code) or not isinstance(raw, dict):
        return None
    minimum = _positive_decimal(raw.get("volume_min"))
    maximum = _positive_decimal(raw.get("volume_max"))
    step = _positive_decimal(raw.get("volume_step"))
    if not minimum or not maximum or not step or maximum < minimum:
        return None
    contract_size = _positive_decimal(raw.get("contract_size"))
    point_digits = raw.get("point_digits")
    tick_size = Decimal(1).scaleb(-point_digits) if isinstance(point_digits, int) and 0 <= point_digits <= 12 else None
    canonical = json.dumps(raw, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    digest = hashlib.sha256(canonical.encode("utf-8")).hexdigest()
    return {
        "broker": "Exness",
        "symbol": code,
        "account_type": "unclassified",
        "specification_version": "pending-" + digest[:16],
        "contract_size": str(contract_size) if contract_size else None,
        "tick_size": str(tick_size) if tick_size else None,
        "tick_value_per_lot": None,
        "price_value_per_lot": None,
        "margin_rate": None,
        "margin_currency": str(raw.get("margin_currency") or "").strip() or None,
        "margin_per_lot": None,
        "minimum_volume": str(minimum),
        "maximum_volume": str(maximum),
        "volume_step": str(step),
        "calculation_mode": str(raw.get("calc_mode") or "").strip() or None,
        "source": "Exness Trading API instrument conditions",
        "source_url": "https://www.exness-api.com/reference/trading/get-instrument-condition",
        "source_sha256": digest,
        "raw_specification": raw,
        "verification_status": "pending",
        "position_sizing_enabled": False,
        "expires_at": None,
    }


def create_exness_specs_admin_router(require_admin: Callable[[str | None], str], feed: Any) -> APIRouter:
    router = APIRouter(prefix="/v1/admin/exness/instrument-specifications", tags=["admin-exness-specifications"])

    @router.get("/status")
    def specification_status(authorization: str | None = Header(default=None)):
        require_admin(authorization)
        symbols = ("XAUUSD", "BTCUSD", "USOIL", "EURUSD")
        query = urllib.parse.urlencode({
            "broker": "eq.Exness",
            "symbol": "in.(" + ",".join(symbols) + ")",
            "select": "symbol,verification_status,position_sizing_enabled,specification_version,"
                      "source,source_sha256,verified_at,verified_by,expires_at,effective_at",
            "order": "effective_at.desc",
            "limit": "100",
        })
        rows = _private_rest("/rest/v1/exness_instrument_specs?" + query) or []
        grouped = {symbol: [] for symbol in symbols}
        for row in rows:
            if isinstance(row, dict):
                code = str(row.get("symbol", "")).upper()
                if code in grouped:
                    grouped[code].append(row)
        items = []
        for symbol in symbols:
            candidates = grouped[symbol]
            valid_rows = [row for row in candidates if _valid_row(row, symbol)]
            row = valid_rows[0] if valid_rows else (candidates[0] if candidates else None)
            enabled = bool(valid_rows)
            items.append({
                "symbol": symbol,
                "status": "verified_enabled" if enabled else (
                    str(row.get("verification_status") or "missing") if row else "missing"
                ),
                "position_sizing_enabled": enabled,
                "specification_version": row.get("specification_version") if row else None,
                "source": row.get("source") if row else None,
                "verified_at": row.get("verified_at") if row else None,
                "expires_at": row.get("expires_at") if row else None,
            })
        return {"items": items, "all_ready": all(item["position_sizing_enabled"] for item in items)}

    @router.post("/import-pending")
    def import_pending_specs(payload: ExnessSpecImportRequest,
                             authorization: str | None = Header(default=None)):
        require_admin(authorization)
        catalogue = feed.instrument_catalogue(force_refresh=True)
        tradable = {str(item).upper() for item in catalogue.get("tradable_instruments", [])}
        requested = []
        skipped = []
        for value in payload.symbols:
            symbol = str(value or "").strip().upper()
            if not re.fullmatch(r"[A-Z0-9._-]{2,32}", symbol):
                raise HTTPException(400, "Each symbol must be an exact Exness broker symbol.")
            if symbol not in requested:
                requested.append(symbol)
            if symbol not in tradable:
                skipped.append({"symbol": symbol, "reason": "not_in_current_tradable_account_catalogue"})

        candidates = []
        tradable_requested = [symbol for symbol in requested if symbol in tradable]
        for symbol in tradable_requested:
            try:
                raw = feed.instrument_conditions(symbol)
            except Exception:
                skipped.append({"symbol": symbol, "reason": "broker_conditions_unavailable"})
                continue
            candidate = _pending_spec_candidate(symbol, raw)
            if candidate is None:
                skipped.append({"symbol": symbol, "reason": "broker_conditions_incomplete"})
            else:
                candidates.append(candidate)

        inserted = 0
        if candidates:
            query = urllib.parse.urlencode({
                "on_conflict": "broker,symbol,account_type,specification_version"
            })
            rows = _private_rest(
                "/rest/v1/exness_instrument_specs?" + query,
                method="POST",
                payload=candidates,
                prefer="resolution=ignore-duplicates,return=representation",
            )
            inserted = len(rows) if isinstance(rows, list) else (1 if isinstance(rows, dict) else 0)
        return {
            "success": True,
            "requested": len(requested),
            "candidates_received": len(candidates),
            "new_pending_records": inserted,
            "skipped": skipped,
            "position_sizing_enabled": False,
            "verification_status": "pending",
            "note": "Broker conditions are stored as unverified candidates only. Monetary conversion and account margin inputs must be independently verified before sizing can be enabled.",
        }

    return router
