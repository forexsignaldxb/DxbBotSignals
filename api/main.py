import os, hmac
from datetime import datetime, timezone
from typing import Any
from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from indicators import analyse

API_KEY = os.getenv("BRIDGE_API_KEY", "")
origins = [x.strip() for x in os.getenv("CORS_ORIGINS", "*").split(",") if x.strip()]
app = FastAPI(title="Dirham Forex Signal Engine API", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins if origins != ["*"] else ["*"],
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)

LATEST: dict[str, dict[str, Any]] = {}

class Candle(BaseModel):
    time: int
    open: float
    high: float
    low: float
    close: float
    tick_volume: float = 0

class MarketUpdate(BaseModel):
    symbol: str = Field(min_length=1, max_length=40)
    timeframe: str = Field(min_length=1, max_length=12)
    candles: list[Candle] = Field(min_length=60, max_length=2000)
    daily_candles: list[Candle] = Field(min_length=2, max_length=500)

def verify_key(value: str | None):
    if not API_KEY:
        raise HTTPException(503, "Server bridge key is not configured")
    if not value or not hmac.compare_digest(value, API_KEY):
        raise HTTPException(401, "Invalid bridge key")

@app.get("/health")
def health():
    return {"status": "ok", "service": "dirham-signal-api", "utc": datetime.now(timezone.utc).isoformat()}

@app.post("/v1/market/update")
def market_update(payload: MarketUpdate, x_bridge_key: str | None = Header(default=None)):
    verify_key(x_bridge_key)
    rows = [c.model_dump() for c in payload.candles]
    daily_rows = [c.model_dump() for c in payload.daily_candles]
    result = analyse(rows, daily_rows)
    key = f"{payload.symbol}:{payload.timeframe}"
    record = {
        "symbol": payload.symbol,
        "timeframe": payload.timeframe,
        "received_at": datetime.now(timezone.utc).isoformat(),
        "last_price": rows[-1]["close"],
        "analysis": result,
    }
    LATEST[key] = record
    return {"accepted": True, "key": key, "result": record}

@app.get("/v1/signals")
def signals():
    return {"items": list(LATEST.values()), "count": len(LATEST)}
