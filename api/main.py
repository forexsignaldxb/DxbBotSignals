import os, hmac, json, urllib.request, urllib.parse, urllib.error
from datetime import datetime, timezone
from typing import Any
from fastapi import FastAPI, Header, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from indicators import analyse

API_KEY = os.getenv("BRIDGE_API_KEY", "")
SUPABASE_URL = os.getenv("SUPABASE_URL", "").rstrip("/")
SUPABASE_ANON_KEY = os.getenv("SUPABASE_ANON_KEY", "")
origins = [x.strip() for x in os.getenv("CORS_ORIGINS", "*").split(",") if x.strip()]
app = FastAPI(title="DXB BOT SIGNALS API", version="0.2.0")
app.add_middleware(CORSMiddleware, allow_origins=origins if origins != ["*"] else ["*"], allow_credentials=False, allow_methods=["GET", "POST"], allow_headers=["*"])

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

def supabase_get(path: str, token: str):
    if not SUPABASE_URL or not SUPABASE_ANON_KEY:
        raise HTTPException(503, "Subscription authorization is not configured")
    req = urllib.request.Request(SUPABASE_URL + path, headers={"apikey":SUPABASE_ANON_KEY,"Authorization":"Bearer "+token,"Accept":"application/json"})
    try:
        with urllib.request.urlopen(req, timeout=12) as response:
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        if exc.code in (401,403):
            raise HTTPException(401,"Sign in again to access member data")
        raise HTTPException(503,"Could not verify membership")
    except Exception:
        raise HTTPException(503,"Could not verify membership")

def require_member(authorization: str | None):
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(401,"Sign in and subscribe to access signals")
    token=authorization.split(" ",1)[1].strip()
    user=supabase_get("/auth/v1/user",token)
    uid=user.get("id")
    if not uid: raise HTTPException(401,"Invalid session")
    q=urllib.parse.urlencode({"id":"eq."+uid,"select":"role,account_status"})
    profiles=supabase_get("/rest/v1/profiles?"+q,token)
    if not profiles or profiles[0].get("account_status")!="active":
        raise HTTPException(403,"Account is not active")
    if profiles[0].get("role")=="admin": return uid
    q=urllib.parse.urlencode({"user_id":"eq."+uid,"status":"eq.active","expires_at":"gt."+datetime.now(timezone.utc).isoformat(),"select":"id","limit":"1"})
    if not supabase_get("/rest/v1/subscriptions?"+q,token):
        raise HTTPException(403,"An active subscription is required")
    return uid

@app.get("/health")
def health():
    return {"status":"ok","service":"dxb-bot-signals-api","utc":datetime.now(timezone.utc).isoformat()}

@app.post("/v1/market/update")
def market_update(payload: MarketUpdate, x_bridge_key: str | None = Header(default=None)):
    verify_key(x_bridge_key)
    rows=[c.model_dump() for c in payload.candles]
    daily=[c.model_dump() for c in payload.daily_candles]
    analysis=analyse(rows,daily)
    key=f"{payload.symbol}:{payload.timeframe}"
    record={"symbol":payload.symbol,"timeframe":payload.timeframe,"received_at":datetime.now(timezone.utc).isoformat(),"last_price":rows[-1]["close"],"analysis":analysis,"candles":rows[-300:]}
    LATEST[key]=record
    return {"accepted":True,"key":key,"result":{k:v for k,v in record.items() if k!="candles"}}

@app.get("/v1/signals")
def signals(authorization: str | None = Header(default=None)):
    require_member(authorization)
    items=[{k:v for k,v in record.items() if k!="candles"} for record in LATEST.values()]
    return {"items":items,"count":len(items)}

@app.get("/v1/market/candles")
def market_candles(symbol: str=Query(min_length=1,max_length=40),timeframe: str=Query(min_length=1,max_length=12),authorization: str | None=Header(default=None)):
    require_member(authorization)
    record=LATEST.get(f"{symbol}:{timeframe}")
    if not record: return {"symbol":symbol,"timeframe":timeframe,"candles":[]}
    return {"symbol":symbol,"timeframe":timeframe,"candles":record.get("candles",[]),"received_at":record["received_at"]}
