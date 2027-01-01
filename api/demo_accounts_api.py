"""Authenticated, server-mediated demo-account lifecycle API.

No endpoint in this module places broker orders or enables live-money execution.
"""
from __future__ import annotations

import json
import logging
import os
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Callable
from decimal import Decimal
from uuid import UUID

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field


class DemoAccountReload(BaseModel):
    target_balance: Decimal = Field(gt=0, le=5000, max_digits=14, decimal_places=2)


class DemoAccountSelection(BaseModel):
    account_id: UUID


def _private_rest(path: str, method: str = "GET", payload: Any = None):
    base_url = os.getenv("SUPABASE_URL", "").rstrip("/")
    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not base_url or not service_key:
        raise HTTPException(503, "Private demo-account storage is not configured.")
    body = None if payload is None else json.dumps(payload).encode("utf-8")
    request = urllib.request.Request(
        base_url + path,
        data=body,
        headers={
            "apikey": service_key,
            "Authorization": "Bearer " + service_key,
            "Accept": "application/json",
            "Content-Type": "application/json",
            "Prefer": "return=representation",
        },
        method=method,
    )
    try:
        with urllib.request.urlopen(request, timeout=15) as response:
            raw = response.read().decode("utf-8")
            return json.loads(raw) if raw else None
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", "replace")[:500]
        logging.error("Demo-account storage request failed (%s): %s", exc.code, detail)
        if exc.code == 404:
            raise HTTPException(404, "Demo account not found.")
        if exc.code in (409, 422):
            raise HTTPException(409, "The demo-account request conflicts with account rules.")
        raise HTTPException(502, "Could not complete the demo-account request.")
    except HTTPException:
        raise
    except Exception:
        logging.exception("Demo-account storage unavailable")
        raise HTTPException(503, "Private demo-account storage is unavailable.")


def _rpc(name: str, payload: dict[str, Any]):
    rows = _private_rest("/rest/v1/rpc/" + name, "POST", payload)
    if isinstance(rows, list):
        return rows[0] if rows else None
    return rows


def create_demo_accounts_router(require_member: Callable[[str | None], str]) -> APIRouter:
    router = APIRouter(prefix="/v1/demo-accounts", tags=["demo-accounts"])

    @router.get("")
    def list_accounts(authorization: str | None = Header(default=None)):
        user_id = require_member(authorization)
        query = urllib.parse.urlencode({
            "user_id": "eq." + user_id,
            "select": "id,account_code,balance,leverage,status,is_default,created_at,updated_at,closed_at",
            "order": "created_at.asc,account_number.asc",
            "limit": "10",
        })
        rows = _private_rest("/rest/v1/demo_accounts?" + query) or []
        return {"items": rows, "count": len(rows),
                "default_account_id": next((row["id"] for row in rows
                                             if row.get("is_default") and row.get("status") == "active"), None)}

    @router.post("")
    def create_account(
        authorization: str | None = Header(default=None),
        idempotency_key: str = Header(alias="Idempotency-Key", min_length=8, max_length=128),
    ):
        user_id = require_member(authorization)
        row = _rpc("create_demo_account", {
            "p_user_id": user_id,
            "p_idempotency_key": idempotency_key,
        })
        if not row:
            raise HTTPException(500, "The demo account was not created.")
        return {"item": row}

    @router.put("/default")
    def set_default(payload: DemoAccountSelection,
                    authorization: str | None = Header(default=None)):
        user_id = require_member(authorization)
        row = _rpc("set_demo_default_account", {
            "p_user_id": user_id,
            "p_account_id": str(payload.account_id),
        })
        if not row:
            raise HTTPException(404, "Active demo account not found.")
        return {"item": row}

    @router.post("/{account_id}/reload")
    def reload_account(
        account_id: UUID,
        payload: DemoAccountReload,
        authorization: str | None = Header(default=None),
        idempotency_key: str = Header(alias="Idempotency-Key", min_length=8, max_length=128),
    ):
        user_id = require_member(authorization)
        row = _rpc("reload_demo_account", {
            "p_user_id": user_id,
            "p_account_id": str(account_id),
            "p_target_balance": str(payload.target_balance),
            "p_idempotency_key": idempotency_key,
        })
        if not row:
            raise HTTPException(404, "Active demo account not found.")
        return {"item": row}

    @router.post("/{account_id}/close")
    def close_account(account_id: UUID,
                      authorization: str | None = Header(default=None)):
        user_id = require_member(authorization)
        row = _rpc("close_demo_account", {
            "p_user_id": user_id,
            "p_account_id": str(account_id),
        })
        if not row:
            raise HTTPException(404, "Demo account not found.")
        return {"item": row}

    return router
