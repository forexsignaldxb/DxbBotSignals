"""Private, fail-closed access to verified Exness instrument specifications.

This module never invents contract values and never treats another broker's
catalogue as an Exness specification. Unverified or expired rows are unavailable
to position sizing.
"""
from __future__ import annotations

import json
import os
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from typing import Any, Callable

from fastapi import APIRouter, Header, HTTPException


def _private_rest(path: str) -> Any:
    base_url = os.getenv("SUPABASE_URL", "").rstrip("/")
    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not base_url or not service_key:
        raise HTTPException(503, "Private instrument specification storage is not configured.")
    request = urllib.request.Request(
        base_url + path,
        headers={
            "apikey": service_key,
            "Authorization": "Bearer " + service_key,
            "Accept": "application/json",
        },
    )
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
