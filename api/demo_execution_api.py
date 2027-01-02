"""Authenticated, demo-only order preview, execution and close API.

Every price, broker specification and valuation input is obtained server-side.
This module never calls a broker order endpoint and fails closed on stale quotes,
unverified specifications, excluded instruments, missing stop loss or risk failure.
"""
from __future__ import annotations

import urllib.parse
from decimal import Decimal
from typing import Any, Callable
from uuid import UUID

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

from demo_accounts_api import _private_rest, _rpc
from demo_order_calculator import (
    DemoOrderCalculationError, TrustedInstrumentSpec, calculate_demo_order_preview,
)
from demo_risk_policy import DemoRiskError, evaluate_demo_order_risk
from exness_instrument_specs import get_verified_spec

EXCLUDED_SYMBOLS = frozenset({"US30_X10", "US500_X100", "USTEC_X100"})


class DemoOrderInput(BaseModel):
    account_id: UUID
    symbol: str = Field(min_length=2, max_length=32, pattern=r"^[A-Za-z0-9_.-]+$")
    direction: str = Field(pattern=r"^(BUY|SELL)$")
    stop_loss: Decimal = Field(gt=0, max_digits=20, decimal_places=10)
    take_profit: Decimal | None = Field(default=None, gt=0, max_digits=20, decimal_places=10)
    volume: Decimal | None = Field(default=None, gt=0, max_digits=14, decimal_places=4)
    source: str = Field(default="manual", pattern=r"^(manual|market_watch|signal)$")
    expected_execution_price: Decimal | None = Field(default=None, gt=0, max_digits=20, decimal_places=10)
    expected_specification_version: str | None = Field(default=None, min_length=1, max_length=128)


class DemoTradeCloseInput(BaseModel):
    account_id: UUID


def _account(user_id: str, account_id: UUID) -> dict[str, Any]:
    query = urllib.parse.urlencode({
        "id": "eq." + str(account_id),
        "user_id": "eq." + user_id,
        "status": "eq.active",
        "select": "id,user_id,balance,leverage,status,account_code",
        "limit": "1",
    })
    rows = _private_rest("/rest/v1/demo_accounts?" + query) or []
    if not rows:
        raise HTTPException(404, "Active demo account not found.")
    return rows[0]


def _spec(symbol: str) -> tuple[dict[str, Any], TrustedInstrumentSpec]:
    code = symbol.strip().upper()
    if code in EXCLUDED_SYMBOLS:
        raise HTTPException(422, "This instrument is excluded from demo trading because its broker conditions are unavailable.")
    row = get_verified_spec(code)
    try:
        spec = TrustedInstrumentSpec(
            symbol=code,
            price_value_per_lot=Decimal(str(row["price_value_per_lot"])),
            margin_per_lot=Decimal(str(row["margin_per_lot"])),
            min_volume=Decimal(str(row["minimum_volume"])),
            max_volume=Decimal(str(row["maximum_volume"])),
            volume_step=Decimal(str(row["volume_step"])),
            version=str(row["specification_version"]),
            verified=True,
        )
    except (KeyError, ValueError, TypeError):
        raise HTTPException(422, "Verified broker valuation inputs are incomplete; this instrument cannot be traded.") from None
    return row, spec


def _quote(feed: Any, symbol: str) -> dict[str, Any]:
    try:
        quote = feed.quote(symbol)
    except Exception as exc:
        status = getattr(exc, "status_code", None)
        raise HTTPException(status or 503, "A current Exness Bid/Ask quote is unavailable; no demo order was placed.") from None
    try:
        age = Decimal(str(quote.get("age_seconds")))
    except (ValueError, TypeError):
        age = Decimal("NaN")
    if quote.get("stale") or not age.is_finite() or age < 0 or age > 15:
        raise HTTPException(503, "The Exness quote is stale; refresh the market price before trading.")
    try:
        bid, ask = Decimal(str(quote["bid"])), Decimal(str(quote["ask"]))
    except (KeyError, ValueError, TypeError):
        raise HTTPException(503, "The Exness quote is incomplete.") from None
    if not bid.is_finite() or not ask.is_finite() or bid <= 0 or ask < bid:
        raise HTTPException(503, "The Exness Bid/Ask quote is invalid.")
    return quote


def _account_state(user_id: str, account: dict[str, Any]) -> tuple[Decimal, Decimal, Decimal, Decimal, Decimal]:
    account_id = str(account["id"])
    query = urllib.parse.urlencode({
        "account_id": "eq." + account_id,
        "user_id": "eq." + user_id,
        "select": "status,margin_required,floating_pnl,realized_pnl,opened_at,closed_at",
        "order": "created_at.desc",
        "status": "eq.OPEN", "limit": "1000",
    })
    trades = _private_rest("/rest/v1/demo_trades?" + query) or []
    open_trades = [row for row in trades if row.get("status") == "OPEN"]
    balance = Decimal(str(account["balance"]))
    floating = sum((Decimal(str(row.get("floating_pnl") or 0)) for row in open_trades), Decimal("0"))
    used_margin = sum((Decimal(str(row.get("margin_required") or 0)) for row in open_trades), Decimal("0"))
    equity = balance + floating
    free_margin = equity - used_margin
    day = urllib.parse.quote(__import__("datetime").datetime.now(__import__("datetime").timezone.utc).date().isoformat())
    risk_query = urllib.parse.urlencode({
        "account_id": "eq." + account_id, "user_id": "eq." + user_id,
        "utc_day": "eq." + day,
        "select": "opening_equity,realized_pnl,floating_pnl", "limit": "1",
    })
    risk_rows = _private_rest("/rest/v1/demo_daily_risk?" + risk_query) or []
    if risk_rows:
        opening = Decimal(str(risk_rows[0]["opening_equity"]))
        daily_net = Decimal(str(risk_rows[0].get("realized_pnl") or 0)) + Decimal(str(risk_rows[0].get("floating_pnl") or 0))
    else:
        opening, daily_net = equity, Decimal("0")
    daily_loss = max(Decimal("0"), -daily_net)
    return equity, free_margin, daily_loss, opening, used_margin


def _build_preview(payload: DemoOrderInput, user_id: str, feed: Any) -> tuple[dict[str, Any], dict[str, Any], Any, dict[str, Any]]:
    account = _account(user_id, payload.account_id)
    spec_row, spec = _spec(payload.symbol)
    quote = _quote(feed, payload.symbol.upper())
    direction = payload.direction.upper()
    entry = Decimal(str(quote["ask"] if direction == "BUY" else quote["bid"]))
    equity, free_margin, daily_loss, opening_equity, _ = _account_state(user_id, account)
    try:
        preview = calculate_demo_order_preview(
            symbol=payload.symbol.upper(), direction=direction, entry=entry,
            stop_loss=payload.stop_loss, take_profit=payload.take_profit,
            account_equity=equity, free_margin=free_margin, spec=spec,
            requested_volume=payload.volume,
        )
        risk = evaluate_demo_order_risk(
            account_equity=equity, day_open_equity=opening_equity,
            current_daily_loss=daily_loss,
            estimated_stop_loss=preview.estimated_stop_loss,
            margin_required=preview.margin_required, free_margin=free_margin,
        )
    except (DemoOrderCalculationError, DemoRiskError) as exc:
        raise HTTPException(422, str(exc)) from None
    if not risk.allowed:
        raise HTTPException(422, risk.reason)
    result = {
        "symbol": preview.symbol, "direction": preview.direction,
        "order_type": "MARKET", "entry": str(preview.entry),
        "execution_price": str(entry), "stop_loss": str(preview.stop_loss),
        "take_profit": str(preview.take_profit) if preview.take_profit is not None else None,
        "volume": str(preview.volume), "estimated_stop_loss": str(preview.estimated_stop_loss),
        "margin_required": str(preview.margin_required), "risk_budget": str(preview.risk_budget),
        "risk_reward": str(preview.risk_reward) if preview.risk_reward is not None else None,
        "specification_version": preview.specification_version,
        "quote_received_at": quote.get("received_at"),
        "account_equity": str(equity), "free_margin": str(free_margin),
        "daily_loss": str(daily_loss), "daily_loss_limit": str(risk.daily_loss_limit),
    }
    return result, account, spec_row, quote


def _require_preview_confirmation(payload: DemoOrderInput, preview: dict[str, Any]) -> None:
    if payload.expected_execution_price is None or not payload.expected_specification_version:
        raise HTTPException(400, "Review the latest execution price and specification before confirming.")
    if (payload.expected_execution_price != Decimal(preview["execution_price"])
            or payload.expected_specification_version != preview["specification_version"]):
        raise HTTPException(409, "The quote or broker specification changed. Review the order again before confirming.")


def create_demo_execution_router(require_member: Callable[[str | None], str], feed: Any) -> APIRouter:
    router = APIRouter(prefix="/v1/demo-trades", tags=["demo-trading"])

    @router.get("/quote")
    def demo_quote(symbol: str, authorization: str | None = Header(default=None)):
        require_member(authorization)
        code = str(symbol or "").strip().upper()
        if code in EXCLUDED_SYMBOLS:
            raise HTTPException(422, "This instrument is excluded from demo trading.")
        quote = _quote(feed, code)
        bid = Decimal(str(quote["bid"]))
        ask = Decimal(str(quote["ask"]))
        return {
            "symbol": code, "bid": str(bid), "ask": str(ask),
            "spread": str(ask - bid), "provider": "Exness",
            "received_at": quote.get("received_at"),
            "age_seconds": quote.get("age_seconds"), "stale": False,
            "demo_only": True,
        }

    @router.post("/preview")
    def preview_order(payload: DemoOrderInput, authorization: str | None = Header(default=None)):
        user_id = require_member(authorization)
        result, _, _, _ = _build_preview(payload, user_id, feed)
        return {"preview": result, "demo_only": True, "requires_confirmation": True}

    @router.post("")
    def open_order(
        payload: DemoOrderInput,
        authorization: str | None = Header(default=None),
        idempotency_key: str = Header(alias="Idempotency-Key", min_length=8, max_length=128),
        x_trade_confirmation: str | None = Header(default=None),
    ):
        user_id = require_member(authorization)
        if x_trade_confirmation != "confirmed":
            raise HTTPException(400, "Explicit demo-order confirmation is required.")
        prior_query = urllib.parse.urlencode({
            "idempotency_key": "eq." + idempotency_key,
            "user_id": "eq." + user_id,
            "account_id": "eq." + str(payload.account_id),
            "select": "*", "limit": "1",
        })
        prior_rows = _private_rest("/rest/v1/demo_trades?" + prior_query) or []
        if prior_rows:
            prior = prior_rows[0]
            same_request = (
                prior.get("symbol") == payload.symbol.upper()
                and prior.get("direction") == payload.direction
                and prior.get("source") == payload.source
                and Decimal(str(prior.get("stop_loss"))) == payload.stop_loss
                and ((prior.get("take_profit") is None and payload.take_profit is None)
                     or (prior.get("take_profit") is not None and payload.take_profit is not None
                         and Decimal(str(prior.get("take_profit"))) == payload.take_profit))
                and (payload.volume is None or Decimal(str(prior.get("volume"))) == payload.volume)
                and payload.expected_execution_price == Decimal(str(prior.get("execution_entry")))
                and payload.expected_specification_version == prior.get("specification_version")
            )
            if not same_request:
                raise HTTPException(409, "This idempotency key was already used for a different demo order.")
            account = _account(user_id, payload.account_id)
            return {"item": prior, "account_code": account["account_code"], "demo_only": True, "replayed": True}
        preview, account, spec_row, _quote_row = _build_preview(payload, user_id, feed)
        _require_preview_confirmation(payload, preview)
        row = _rpc("open_demo_trade", {
            "p_user_id": user_id, "p_account_id": str(payload.account_id),
            "p_idempotency_key": idempotency_key, "p_source": payload.source,
            "p_symbol": preview["symbol"], "p_direction": preview["direction"],
            "p_volume": preview["volume"], "p_execution_entry": preview["execution_price"],
            "p_stop_loss": preview["stop_loss"], "p_take_profit": preview["take_profit"],
            "p_estimated_stop_loss": preview["estimated_stop_loss"],
            "p_margin_required": preview["margin_required"],
            "p_price_value_per_lot": str(Decimal(str(spec_row["price_value_per_lot"]))),
            "p_specification_version": preview["specification_version"],
        })
        if not row:
            raise HTTPException(500, "The demo trade could not be recorded.")
        return {"item": row, "account_code": account["account_code"], "demo_only": True}

    @router.get("")
    def list_trades(account_id: UUID, authorization: str | None = Header(default=None)):
        user_id = require_member(authorization)
        _account(user_id, account_id)
        query = urllib.parse.urlencode({
            "account_id": "eq." + str(account_id), "user_id": "eq." + user_id,
            "select": "*", "order": "created_at.desc", "limit": "500",
        })
        rows = _private_rest("/rest/v1/demo_trades?" + query) or []
        account = _account(user_id, account_id)
        equity, free_margin, daily_loss, opening, used_margin = _account_state(user_id, account)
        return {"items": rows, "summary": {
            "balance": str(account["balance"]), "equity": str(equity),
            "free_margin": str(free_margin), "used_margin": str(used_margin),
            "daily_loss": str(daily_loss), "day_open_equity": str(opening),
        }, "demo_only": True}

    @router.post("/{trade_id}/close")
    def close_trade(
        trade_id: UUID, payload: DemoTradeCloseInput,
        authorization: str | None = Header(default=None),
        idempotency_key: str = Header(alias="Idempotency-Key", min_length=8, max_length=128),
    ):
        user_id = require_member(authorization)
        account = _account(user_id, payload.account_id)
        query = urllib.parse.urlencode({
            "id": "eq." + str(trade_id), "account_id": "eq." + str(payload.account_id),
            "user_id": "eq." + user_id, "status": "eq.OPEN", "select": "*", "limit": "1",
        })
        rows = _private_rest("/rest/v1/demo_trades?" + query) or []
        if not rows:
            raise HTTPException(404, "Open demo trade not found.")
        trade = rows[0]
        quote = _quote(feed, trade["symbol"])
        close_price = Decimal(str(quote["bid"] if trade["direction"] == "BUY" else quote["ask"]))
        entry = Decimal(str(trade["execution_entry"]))
        volume = Decimal(str(trade["volume"]))
        stored_value = trade.get("price_value_per_lot")
        if not stored_value:
            _spec_row, _ = _spec(trade["symbol"])
            stored_value = _spec_row["price_value_per_lot"]
        value = Decimal(str(stored_value))
        pnl = ((close_price - entry) if trade["direction"] == "BUY" else (entry - close_price)) * volume * value
        pnl = pnl.quantize(Decimal("0.01"))
        row = _rpc("close_demo_trade", {
            "p_user_id": user_id, "p_account_id": str(payload.account_id),
            "p_trade_id": str(trade_id), "p_idempotency_key": idempotency_key,
            "p_close_price": str(close_price), "p_realized_pnl": str(pnl),
        })
        if not row:
            raise HTTPException(500, "The demo trade could not be closed.")
        return {"item": row, "close_price": str(close_price), "realized_pnl": str(pnl),
                "account_code": account["account_code"], "demo_only": True}

    return router
