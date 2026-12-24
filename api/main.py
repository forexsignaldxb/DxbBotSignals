import os, hmac, json, time, hashlib, logging, urllib.request, urllib.parse, urllib.error
from datetime import datetime, timezone
from typing import Any
from fastapi import FastAPI, Header, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from indicators import analyse, atr

SUPABASE_URL = os.getenv("SUPABASE_URL", "").rstrip("/")
SUPABASE_ANON_KEY = os.getenv("SUPABASE_ANON_KEY", "")
origins = [x.strip() for x in os.getenv("CORS_ORIGINS", "*").split(",") if x.strip()]
app = FastAPI(title="DXB BOT SIGNALS API", version="0.2.0")
app.add_middleware(CORSMiddleware, allow_origins=origins if origins != ["*"] else ["*"], allow_credentials=False, allow_methods=["GET", "POST"], allow_headers=["*"])

LATEST: dict[str, dict[str, dict[str, Any]]] = {}
ACCOUNT_SNAPSHOT: dict[str, dict[str, Any]] = {}
BROKER_SPECS: dict[str, dict[str, dict[str, Any]]] = {}
BRIDGE_LAST_SEEN: dict[str, str] = {}
CENTRAL_FEED_LAST_SEEN: str | None = None
CENTRAL_BRIDGE_CODE = os.getenv("DXB_CENTRAL_BRIDGE_CODE", "").strip()

def resolve_central_bridge_user(value: str | None) -> str:
    if not CENTRAL_BRIDGE_CODE:
        raise HTTPException(503, "Central bridge code is not configured")
    if not value or not hmac.compare_digest(value, CENTRAL_BRIDGE_CODE):
        raise HTTPException(401, "Invalid central bridge code")
    return "central"



def resolve_bridge_user(value: str | None) -> str:
    if not value:
        raise HTTPException(401, "Personal MT5 bridge token is required")
    if not SUPABASE_URL or not SUPABASE_ANON_KEY:
        raise HTTPException(503, "Bridge token verification is not configured")
    req = urllib.request.Request(
        SUPABASE_URL + "/rest/v1/rpc/resolve_mt5_bridge_token",
        data=json.dumps({"p_token": value}).encode("utf-8"),
        headers={"apikey": SUPABASE_ANON_KEY, "Authorization": "Bearer " + SUPABASE_ANON_KEY,
                 "Content-Type": "application/json", "Accept": "application/json"},
        method="POST"
    )
    try:
        with urllib.request.urlopen(req, timeout=12) as response:
            uid = json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError:
        raise HTTPException(503, "Could not verify personal bridge token")
    except Exception:
        raise HTTPException(503, "Bridge token verification service unavailable")
    if not uid:
        raise HTTPException(401, "Invalid or revoked personal bridge token")
    BRIDGE_LAST_SEEN[str(uid)] = datetime.now(timezone.utc).isoformat()
    return str(uid)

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

class BrokerSymbolSpec(BaseModel):
    symbol: str = Field(min_length=1,max_length=40)
    broker: str = Field(min_length=1,max_length=120)
    contract_size: float
    tick_size: float
    tick_value: float
    currency_profit: str = ""
    currency_base: str = ""
    currency_margin: str = ""
    volume_min: float = 0
    volume_max: float = 0
    volume_step: float = 0
    point: float = 0
    bid: float = 0
    ask: float = 0
    quote_time_msc: int = 0
    account_currency: str = ""
    category: str = "Other"
    description: str = ""
    path: str = ""
    tick_volume_24h: int = 0
    liquidity_preferred: bool = False

class CatalogueInventorySymbol(BaseModel):
    symbol: str = Field(min_length=1, max_length=40)
    category: str = Field(default="Other", max_length=40)
    description: str = Field(default="", max_length=160)
    path: str = Field(default="", max_length=160)

class CatalogueInventory(BaseModel):
    broker: str = Field(min_length=1, max_length=120)
    symbols: list[CatalogueInventorySymbol] = Field(min_length=1, max_length=2000)

def canonical_market_symbol(value: str) -> str:
    """Conservative XM/MT5 symbol normalizer; avoids fuzzy partial matches."""
    import re
    symbol = re.sub(r"[^A-Z0-9]", "", (value or "").upper())
    aliases = {
        "GOLD":"XAUUSD", "SILVER":"XAGUSD",
        "PLATINUM":"XPTUSD", "PALLADIUM":"XPDUSD"
    }
    if symbol in aliases:
        return aliases[symbol]
    # Remove common broker suffixes only when a standard instrument remains.
    for suffix in ("PRO", "ECN", "RAW", "VIP", "STD", "STANDARD", "MICRO"):
        if symbol.endswith(suffix) and len(symbol) > len(suffix) + 3:
            candidate = symbol[:-len(suffix)]
            if candidate in aliases:
                return aliases[candidate]
            symbol = candidate
            break
    # Common single-character separators are removed above; only strip an
    # initial 'M' when the remainder is a known canonical-looking market code.
    if symbol.startswith("M") and len(symbol) in (7, 8, 9):
        candidate = symbol[1:]
        if (len(candidate) == 6 and candidate.isalpha()) or candidate in {"XAUUSD","XAGUSD","XPTUSD","XPDUSD"}:
            symbol = candidate
    return aliases.get(symbol, symbol)

def supabase_service_request(path: str, payload: Any, method: str = "POST"):
    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not SUPABASE_URL or not service_key:
        raise HTTPException(503, "Server-side catalogue synchronisation is not configured.")
    req = urllib.request.Request(
        SUPABASE_URL + path,
        data=json.dumps(payload).encode("utf-8"),
        headers={"apikey":service_key,"Authorization":"Bearer "+service_key,
                 "Content-Type":"application/json",
                 "Prefer":("resolution=merge-duplicates,return=minimal" if method == "POST" else "return=minimal")},
        method=method
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as response:
            return response.status
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8","replace")[:500]
        logging.error("Supabase catalogue sync failed: %s", detail)
        raise HTTPException(502, "Supabase catalogue synchronisation failed: " + detail)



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

def require_active_account(authorization: str | None):
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(401, "Sign in to view your bridge status")
    token = authorization.split(" ", 1)[1].strip()
    user = supabase_get("/auth/v1/user", token)
    uid = user.get("id")
    if not uid:
        raise HTTPException(401, "Invalid session")
    q = urllib.parse.urlencode({"id":"eq."+uid,"select":"account_status","limit":"1"})
    profiles = supabase_get("/rest/v1/profiles?"+q, token)
    if not profiles or profiles[0].get("account_status") != "active":
        raise HTTPException(403, "Account is not active")
    return uid

def require_admin(authorization: str | None):
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(401,"Sign in to access the private market feed")
    token=authorization.split(" ",1)[1].strip()
    user=supabase_get("/auth/v1/user",token)
    uid=user.get("id")
    if not uid or (user.get("email") or "").lower() != "arshxdxb@gmail.com":
        raise HTTPException(403,"Private market data is restricted to the owner account")
    q=urllib.parse.urlencode({"id":"eq."+uid,"select":"role,account_status","limit":"1"})
    profiles=supabase_get("/rest/v1/profiles?"+q,token)
    if not profiles or profiles[0].get("account_status")!="active" or profiles[0].get("role")!="admin":
        raise HTTPException(403,"Owner admin access is required")
    return uid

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
def market_update(payload: MarketUpdate, x_user_bridge_token: str | None = Header(default=None)):
    uid = resolve_bridge_user(x_user_bridge_token)
    rows=[c.model_dump() for c in payload.candles]
    daily=[c.model_dump() for c in payload.daily_candles]
    analysis=analyse(rows,daily)
    key=f"{payload.symbol}:{payload.timeframe}"
    record={"symbol":payload.symbol,"timeframe":payload.timeframe,"received_at":datetime.now(timezone.utc).isoformat(),"last_price":rows[-1]["close"],"analysis":analysis,"candles":rows[-300:]}
    LATEST.setdefault(uid, {})[key]=record
    return {"accepted":True,"key":key,"result":{k:v for k,v in record.items() if k!="candles"}}

@app.get("/v1/public/market/candles")
def public_market_candles(
    symbol: str=Query(min_length=1,max_length=40),
    timeframe: str=Query(min_length=1,max_length=12),
    authorization: str | None=Header(default=None)
):
    """Basic chart access for signed-in active accounts; advanced data remains subscription-gated."""
    require_active_account(authorization)
    record=LATEST.get("central", {}).get(f"{symbol.upper()}:{timeframe.upper()}")
    if not record:
        return {"symbol":symbol.upper(),"timeframe":timeframe.upper(),"candles":[],"source":"Central MT5 feed"}
    candles=[{"timestamp":x["time"],"open":x["open"],"high":x["high"],"low":x["low"],"close":x["close"],"volume":x.get("tick_volume",0)} for x in record.get("candles",[])]
    return {"symbol":symbol.upper(),"timeframe":timeframe.upper(),"candles":candles,"received_at":record["received_at"],"source":"Central MT5 feed"}

@app.get("/v1/bridge/status")
def bridge_status(authorization: str | None = Header(default=None)):
    uid = require_active_account(authorization)
    latest = BRIDGE_LAST_SEEN.get(uid)
    snapshot = ACCOUNT_SNAPSHOT.get(uid, {})
    connected = False
    if latest:
        try:
            connected = (datetime.now(timezone.utc) - datetime.fromisoformat(latest)).total_seconds() <= 45
        except ValueError:
            connected = False
    return {"connected": connected, "last_seen_at": latest,
            "open_positions": len(snapshot.get("positions", [])) if connected else 0,
            "account_updated_at": snapshot.get("updated_at")}

@app.post("/v1/central/market/update")
def central_market_update(payload: MarketUpdate, x_central_bridge_code: str | None = Header(default=None)):
    global CENTRAL_FEED_LAST_SEEN
    resolve_central_bridge_user(x_central_bridge_code)
    rows=[item.model_dump() for item in payload.candles]
    daily=[item.model_dump() for item in payload.daily_candles]
    analysis=analyse(rows,daily)
    key=f"{payload.symbol.upper()}:{payload.timeframe.upper()}"
    received=datetime.now(timezone.utc).isoformat()
    record={"symbol":payload.symbol.upper(),"timeframe":payload.timeframe.upper(),
            "received_at":received,"last_price":rows[-1]["close"],
            "analysis":analysis,"candles":rows[-300:]}
    LATEST.setdefault("central", {})[key]=record
    CENTRAL_FEED_LAST_SEEN=received
    return {"accepted":True,"key":key,"received_at":received}

@app.post("/v1/central/market/specs")
def central_market_specs(payload: BrokerSymbolSpec, x_central_bridge_code: str | None = Header(default=None)):
    global CENTRAL_FEED_LAST_SEEN
    resolve_central_bridge_user(x_central_bridge_code)
    if payload.contract_size<=0 or payload.tick_size<0 or payload.tick_value<0:
        raise HTTPException(400,"Invalid MT5 symbol specification")
    received=datetime.now(timezone.utc).isoformat()
    BROKER_SPECS.setdefault("central", {})[payload.symbol.upper()]={**payload.model_dump(),"updated_at":received}
    CENTRAL_FEED_LAST_SEEN=received
    return {"accepted":True,"symbol":payload.symbol.upper(),"broker":payload.broker,"updated_at":received}

@app.get("/v1/market/feed-status")
def central_market_feed_status(authorization: str | None = Header(default=None)):
    require_member(authorization)
    connected=False
    if CENTRAL_FEED_LAST_SEEN:
        try:
            connected=(datetime.now(timezone.utc)-datetime.fromisoformat(CENTRAL_FEED_LAST_SEEN)).total_seconds()<=60
        except ValueError:
            connected=False
    return {"connected":connected,"last_seen_at":CENTRAL_FEED_LAST_SEEN,
            "symbols":len(BROKER_SPECS.get("central",{})),
            "timeframes":len(LATEST.get("central",{})),
            "source":"Central DXB MT5 terminal"}

@app.get("/v1/signals")
def signals(authorization: str | None = Header(default=None)):
    uid = require_member(authorization)
    items=[{k:v for k,v in record.items() if k!="candles"} for record in LATEST.get("central", {}).values()]
    return {"items":items,"count":len(items)}

@app.get("/v1/market/candles")
def market_candles(symbol: str=Query(min_length=1,max_length=40),timeframe: str=Query(min_length=1,max_length=12),authorization: str | None=Header(default=None)):
    require_member(authorization)
    record=LATEST.get("central", {}).get(f"{symbol.upper()}:{timeframe.upper()}")
    if not record: return {"symbol":symbol.upper(),"timeframe":timeframe.upper(),"candles":[],"source":"Central MT5 feed"}
    candles=[{"timestamp":x["time"],"open":x["open"],"high":x["high"],"low":x["low"],"close":x["close"],"volume":x.get("tick_volume",0)} for x in record.get("candles",[])]
    return {"symbol":symbol.upper(),"timeframe":timeframe.upper(),"candles":candles,"received_at":record["received_at"],"source":"Central MT5 feed"}


TD_API_KEY = os.getenv("TWELVE_DATA_API_KEY", "")
MARKET_DATA_INTERNAL_DISPLAY_ENABLED = os.getenv("MARKET_DATA_INTERNAL_DISPLAY_ENABLED", "false").strip().lower() == "true"
# External redistribution remains disabled; the internal feed is owner-only.
TD_SYMBOLS = {
    "GOLD":"XAU/USD", "XAUUSD":"XAU/USD", "XAUEUR":"XAU/EUR",
    "SILVER":"XAG/USD", "XAGUSD":"XAG/USD",
    "BTCUSD":"BTC/USD", "ETHUSD":"ETH/USD", "XRPUSD":"XRP/USD",
    "BCHUSD":"BCH/USD", "LTCUSD":"LTC/USD", "ADAUSD":"ADA/USD",
    "SOLUSD":"SOL/USD", "DOGEUSD":"DOGE/USD",
    "BTCEUR":"BTC/EUR", "BTCGBP":"BTC/GBP"
}
TD_COMMODITIES = {"COCOA","COFFEE","CORN","COTTON","SOYBEAN","SUGAR","WHEAT","COPPER"}
TD_INTERVALS = {"M1":"1min","M5":"5min","M15":"15min","M30":"30min","H1":"1h","H4":"4h","D1":"1day","W1":"1week","MN1":"1month"}
# FXCM is the preferred independent backup. Credentials and per-symbol offer IDs
# are supplied through Render environment variables, never hard-coded.
FXCM_API_TOKEN = os.getenv("FXCM_ACCESS_TOKEN", "").strip()
FXCM_API_BASE = os.getenv("FXCM_API_BASE", "https://api.fxcm.com").rstrip("/")
try:
    FXCM_OFFER_IDS = {str(k).upper(): int(v) for k, v in json.loads(os.getenv("FXCM_OFFER_IDS", "{}")).items()}
except (TypeError, ValueError, json.JSONDecodeError):
    FXCM_OFFER_IDS = {}
FXCM_PERIODS = {"M1":"m1","M5":"m5","M15":"m15","M30":"m30",
                "H1":"H1","H4":"H4","D1":"D1","W1":"W1","MN1":"M1"}
OANDA_ACCESS_TOKEN = os.getenv("OANDA_ACCESS_TOKEN", "").strip()
OANDA_API_BASE = os.getenv("OANDA_API_BASE", "https://api-fxtrade.oanda.com").rstrip("/")
OANDA_INSTRUMENTS = {
    "GOLD":"XAU_USD", "XAUUSD":"XAU_USD", "EURUSD":"EUR_USD",
    "GBPUSD":"GBP_USD", "USDJPY":"USD_JPY", "AUDUSD":"AUD_USD",
    "USDCAD":"USD_CAD", "USDCHF":"USD_CHF", "NZDUSD":"NZD_USD"
}
OANDA_GRANULARITIES = {"M1":"M1","M5":"M5","M15":"M15","M30":"M30",
                       "H1":"H1","H4":"H4","D1":"D","W1":"W","MN1":"M"}

def oanda_fetch_candles(instrument: str, granularity: str, count: int = 500) -> list[dict[str, Any]]:
    params = urllib.parse.urlencode({"price":"M","granularity":granularity,"count":str(count)})
    url = f"{OANDA_API_BASE}/v3/instruments/{urllib.parse.quote(instrument, safe='_')}/candles?{params}"
    req = urllib.request.Request(url, headers={
        "Authorization":"Bearer "+OANDA_ACCESS_TOKEN,
        "Accept":"application/json",
        "User-Agent":"DXB-BOT-SIGNALS/1.0"
    })
    with urllib.request.urlopen(req, timeout=15) as response:
        payload = json.loads(response.read().decode("utf-8"))
    rows=[]
    for item in payload.get("candles", []):
        try:
            mid=item["mid"]
            stamp=datetime.fromisoformat(item["time"].replace("Z","+00:00"))
            rows.append({"timestamp":int(stamp.timestamp()*1000),"open":float(mid["o"]),
                         "high":float(mid["h"]),"low":float(mid["l"]),
                         "close":float(mid["c"]),"volume":float(item.get("volume",0))})
        except (KeyError,TypeError,ValueError):
            continue
    return rows

def oanda_market_result(requested: str, timeframe: str, instrument: str) -> dict[str, Any]:
    candles=oanda_fetch_candles(instrument,OANDA_GRANULARITIES[timeframe])
    if not candles:
        raise ValueError("OANDA returned no candles for this symbol/timeframe")
    daily=oanda_fetch_candles(instrument,"D",3) if timeframe!="D1" else candles[-3:]
    pivot=None
    if len(daily)>=2:
        previous=daily[-2]
        dh,dl,dc=previous["high"],previous["low"],previous["close"]
        pp=(dh+dl+dc)/3
        pivot={"pp":pp,"r1":2*pp-dl,"s1":2*pp-dh,"r2":pp+(dh-dl),"s2":pp-(dh-dl)}
    analysis_rows=[{"time":int(c["timestamp"]/1000),"open":c["open"],"high":c["high"],
                    "low":c["low"],"close":c["close"],"tick_volume":c.get("volume",0)} for c in candles]
    daily_rows=[{"time":int(c["timestamp"]/1000),"open":c["open"],"high":c["high"],
                 "low":c["low"],"close":c["close"],"tick_volume":c.get("volume",0)} for c in daily]
    market_analysis=analyse(analysis_rows,daily_rows) if len(analysis_rows)>=60 else {
        "signal":"HOLD","trend":"INSUFFICIENT_DATA",
        "warning":"At least 60 candles are required for the baseline signal rules."
    }
    market_analysis["provider"]="OANDA"
    market_analysis["price_basis"]="OANDA midpoint candles; not XM execution prices"
    return {"symbol":requested,"timeframe":timeframe,"provider":"OANDA","candles":candles,
            "count":len(candles),"pivot_points":pivot,"analysis":market_analysis,
            "updated_at":datetime.now(timezone.utc).isoformat(),"cached":False}


def fxcm_fetch_candles(offer_id: int, period: str, limit: int = 500) -> list[dict[str, Any]]:
    params = urllib.parse.urlencode({"num": str(min(max(limit, 1), 10000))})
    url = f"{FXCM_API_BASE}/candles/{offer_id}/{period}/?{params}"
    req = urllib.request.Request(url, headers={
        "Authorization": "Bearer " + FXCM_API_TOKEN,
        "Accept": "application/json",
        "User-Agent": "DXB-BOT-SIGNALS/1.0"
    })
    with urllib.request.urlopen(req, timeout=15) as response:
        payload = json.loads(response.read().decode("utf-8"))
    if payload.get("response", {}).get("error"):
        raise ValueError("FXCM returned a candle-data error")
    rows = []
    for item in payload.get("candles", []):
        try:
            if len(item) < 10:
                continue
            # FXCM order: epoch, bid O/C/H/L, ask O/C/H/L, tick quantity.
            bid_open, bid_close, bid_high, bid_low = map(float, item[1:5])
            ask_open, ask_close, ask_high, ask_low = map(float, item[5:9])
            rows.append({
                "timestamp": int(float(item[0]) * 1000),
                "open": (bid_open + ask_open) / 2,
                "high": (bid_high + ask_high) / 2,
                "low": (bid_low + ask_low) / 2,
                "close": (bid_close + ask_close) / 2,
                "volume": float(item[9] or 0)
            })
        except (TypeError, ValueError, IndexError):
            continue
    rows.sort(key=lambda row: row["timestamp"])
    return rows

def fxcm_market_result(requested: str, timeframe: str, offer_id: int) -> dict[str, Any]:
    candles = fxcm_fetch_candles(offer_id, FXCM_PERIODS[timeframe])
    if not candles:
        raise ValueError("FXCM returned no candles for this symbol/timeframe")
    daily = fxcm_fetch_candles(offer_id, "D1", 3) if timeframe != "D1" else candles[-3:]
    pivot = None
    if len(daily) >= 2:
        previous = daily[-2]
        dh, dl, dc = previous["high"], previous["low"], previous["close"]
        pp = (dh + dl + dc) / 3
        pivot = {"pp": pp, "r1": 2*pp-dl, "s1": 2*pp-dh,
                 "r2": pp+(dh-dl), "s2": pp-(dh-dl)}
    analysis_rows = [{"time": int(c["timestamp"]/1000), "open": c["open"],
                      "high": c["high"], "low": c["low"], "close": c["close"],
                      "tick_volume": c.get("volume", 0)} for c in candles]
    daily_rows = [{"time": int(c["timestamp"]/1000), "open": c["open"],
                   "high": c["high"], "low": c["low"], "close": c["close"],
                   "tick_volume": c.get("volume", 0)} for c in daily]
    market_analysis = analyse(analysis_rows, daily_rows) if len(analysis_rows) >= 60 else {
        "signal": "HOLD", "trend": "INSUFFICIENT_DATA",
        "warning": "At least 60 candles are required for the baseline signal rules."
    }
    market_analysis["provider"] = "FXCM"
    market_analysis["price_basis"] = "FXCM bid/ask midpoint candles; not XM execution prices"
    return {"symbol": requested, "timeframe": timeframe, "provider": "FXCM",
            "candles": candles, "count": len(candles), "pivot_points": pivot,
            "analysis": market_analysis, "updated_at": datetime.now(timezone.utc).isoformat(),
            "cached": False}

DAILY_PIVOT_CACHE: dict[str, tuple[float, dict[str, float]]] = {}

LIVE_PRICE_CACHE: dict[str, tuple[float, float]] = {}
# Process-local provider cache and backoff prevent repeated client polling from
# consuming Twelve Data credits. Cached values are explicitly timestamped.
EXTERNAL_CANDLE_CACHE: dict[str, tuple[float, dict[str, Any]]] = {}
TD_RATE_LIMITED_UNTIL = 0.0
TD_RATE_LIMIT_BACKOFF_SECONDS = 90

def td_cache_ttl(timeframe: str) -> int:
    return {"M1": 30, "M5": 60, "M15": 120, "M30": 180,
            "H1": 300, "H4": 600, "D1": 1800, "W1": 3600,
            "MN1": 7200}.get(timeframe.upper(), 60)

@app.get("/v1/market/external-price")
def external_market_price(
    symbol: str=Query(min_length=1,max_length=40),
    authorization: str | None=Header(default=None)
):
    global TD_RATE_LIMITED_UNTIL
    require_admin(authorization)
    requested=symbol.upper()
    spec=BROKER_SPECS.get("central", {}).get(requested)
    if spec and float(spec.get("bid",0) or 0)>0 and float(spec.get("ask",0) or 0)>0:
        try:
            fresh=(datetime.now(timezone.utc)-datetime.fromisoformat(spec.get("updated_at",""))).total_seconds()<=60
        except ValueError:
            fresh=False
        if fresh:
            bid=float(spec["bid"]); ask=float(spec["ask"])
            return {"symbol":requested,"price":(bid+ask)/2,"bid":bid,"ask":ask,"spread":ask-bid,
                    "provider":"Central MT5 feed","updated_at":spec.get("updated_at")}
    if not MARKET_DATA_INTERNAL_DISPLAY_ENABLED:
        raise HTTPException(503,"Private independent market data is not enabled.")
    if not TD_API_KEY:
        raise HTTPException(503,"Independent market data provider API key is not configured.")
    ticker=TD_SYMBOLS.get(requested)
    if ticker is None and len(requested)==6 and requested.isalpha():
        ticker=requested[:3]+"/"+requested[3:]
    if ticker is None and requested in TD_COMMODITIES:
        ticker=requested
    if ticker is None:
        raise HTTPException(400,"This instrument is not in the supported DXB market list.")
    cached=LIVE_PRICE_CACHE.get(ticker)
    now=time.time()
    if cached and now-cached[0] < 60:
        return {"symbol":requested,"price":cached[1],"provider":"Twelve Data","bid":None,"ask":None,"spread":None,"cached":True,"updated_at":datetime.fromtimestamp(cached[0],timezone.utc).isoformat()}
    if now < TD_RATE_LIMITED_UNTIL:
        if cached and now-cached[0] < 300:
            return {"symbol":requested,"price":cached[1],"provider":"Twelve Data","bid":None,"ask":None,"spread":None,"cached":True,"stale":True,"updated_at":datetime.fromtimestamp(cached[0],timezone.utc).isoformat()}
        raise HTTPException(503,"Market data provider is rate-limiting requests. Please retry shortly.")
    params=urllib.parse.urlencode({"symbol":ticker,"apikey":TD_API_KEY})
    request=urllib.request.Request("https://api.twelvedata.com/price?"+params,headers={"Accept":"application/json","User-Agent":"DXB-BOT-SIGNALS/1.0"})
    try:
        with urllib.request.urlopen(request,timeout=10) as response:
            payload=json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        logging.warning("Twelve Data price HTTP error: status=%s reason=%s", exc.code, exc.reason)
        if exc.code == 429:
            TD_RATE_LIMITED_UNTIL = max(TD_RATE_LIMITED_UNTIL, time.time() + TD_RATE_LIMIT_BACKOFF_SECONDS)
            if cached and time.time()-cached[0] < 300:
                return {"symbol":requested,"price":cached[1],"provider":"Twelve Data","bid":None,"ask":None,"spread":None,"cached":True,"stale":True,"updated_at":datetime.fromtimestamp(cached[0],timezone.utc).isoformat()}
        raise HTTPException(502,f"Market quote provider returned HTTP {exc.code}")
    except Exception as exc:
        logging.warning("Twelve Data price connection error: %s", type(exc).__name__)
        raise HTTPException(502,"Could not retrieve the latest independent market quote.")
    try:
        price=float(payload["price"])
        if not price>0: raise ValueError("Invalid quote")
    except (KeyError,TypeError,ValueError):
        raise HTTPException(502,payload.get("message","No live quote returned for this instrument."))
    LIVE_PRICE_CACHE[ticker]=(time.time(),price)
    return {"symbol":requested,"price":price,"provider":"Twelve Data","bid":None,"ask":None,"spread":None,"cached":False,"updated_at":datetime.now(timezone.utc).isoformat()}





class OpenPosition(BaseModel):
    ticket: int
    symbol: str
    side: str
    volume: float
    price_open: float
    profit: float
    swap: float = 0
    stop_loss: float = 0
    take_profit: float = 0
    opened_at: int = 0

class AccountPositionsUpdate(BaseModel):
    account_type: str = "Standard"
    balance: float
    equity: float
    margin: float = 0
    free_margin: float = 0
    currency: str = ""
    positions: list[OpenPosition] = []

@app.post("/v1/market/positions")
def update_account_positions(payload: AccountPositionsUpdate, x_user_bridge_token: str | None=Header(default=None)):
    uid = resolve_bridge_user(x_user_bridge_token)
    account_type=payload.account_type.strip().title()
    if account_type not in ("Standard","Micro"):
        raise HTTPException(400,"Account type must be Standard or Micro")
    ACCOUNT_SNAPSHOT[uid] = {**payload.model_dump(),"account_type":account_type,"updated_at":datetime.now(timezone.utc).isoformat()}
    BRIDGE_LAST_SEEN[uid] = ACCOUNT_SNAPSHOT[uid]["updated_at"]
    return {"accepted":True,"positions":len(payload.positions)}

@app.get("/v1/market/positions")
def get_account_positions(authorization: str | None=Header(default=None)):
    uid=require_member(authorization)
    if uid not in ACCOUNT_SNAPSHOT:
        raise HTTPException(404,"No MT5 account positions received yet. Connect your personal MT5 bridge.")
    return ACCOUNT_SNAPSHOT[uid]




@app.post("/v1/market/specs")
def update_broker_specs(payload: BrokerSymbolSpec, x_user_bridge_token: str | None=Header(default=None)):
    uid = resolve_bridge_user(x_user_bridge_token)
    if payload.contract_size<=0 or payload.tick_size<0 or payload.tick_value<0:
        raise HTTPException(400,"Invalid MT5 symbol specification")
    BROKER_SPECS.setdefault(uid, {})[payload.symbol.upper()]={**payload.model_dump(),"updated_at":datetime.now(timezone.utc).isoformat()}
    BRIDGE_LAST_SEEN[uid] = BROKER_SPECS[uid][payload.symbol.upper()]["updated_at"]
    return {"accepted":True,"symbol":payload.symbol.upper(),"broker":payload.broker}

@app.post("/v1/central/market/catalogue-sync")
def central_catalogue_sync(payload: CatalogueInventory, x_central_bridge_code: str | None = Header(default=None)):
    """Store the exact eligible instrument inventory from the connected XM demo MT5 terminal."""
    global CENTRAL_FEED_LAST_SEEN
    resolve_central_bridge_user(x_central_bridge_code)
    broker_name = payload.broker.strip()
    broker_lower = broker_name.lower()
    if "xm" not in broker_lower and "trading point" not in broker_lower:
        raise HTTPException(409, "The connected MT5 terminal is not identified as XM. No catalogue changes were made.")
    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not SUPABASE_URL or not service_key:
        raise HTTPException(503, "Server-side MT5 catalogue synchronisation is not configured.")

    # The demo terminal is the source of truth. Keep the PDF import under its
    # separate XMTrading source as a backup; never fuzzy-match PDF names here.
    sync_time = datetime.now(timezone.utc).isoformat()
    source_name = "XM_MT5_DEMO"
    allowed_categories = {"Forex", "Metals", "Crypto", "Commodities"}
    seen = set()
    rows = []
    for item in payload.symbols:
        symbol = item.symbol.strip()
        category = item.category.strip()
        if not symbol or category not in allowed_categories or symbol.upper() in seen:
            continue
        seen.add(symbol.upper())
        display_category = "Precious Metals" if category == "Metals" else category
        rows.append({
            "source": source_name,
            "source_url": "XM demo MT5 terminal inventory",
            "source_updated_at": sync_time,
            "symbol": symbol,
            "display_name": symbol,
            "category": display_category,
            "instrument_group": item.path or None,
            "product_type": "XM MT5 Demo",
            "broker_symbol": symbol,
            "live_feed_available": True,
            "is_active": True,
            "metadata": {
                "catalogue_source": "xm_demo_mt5",
                "broker": broker_name,
                "description": item.description,
                "path": item.path,
                "exact_mt5_symbol": True
            }
        })
    if not rows:
        raise HTTPException(422, "The XM demo terminal returned no supported Forex, Metals, Crypto or Commodities symbols. The existing catalogue was left unchanged.")

    # Upsert the complete new inventory first. Only after it succeeds do we
    # deactivate older inventory snapshots, so a failed import cannot blank the list.
    for start in range(0, len(rows), 200):
        batch = rows[start:start+200]
        path = "/rest/v1/market_instruments?on_conflict=source,symbol"
        supabase_service_request(path, batch, "POST")

    stale_query = urllib.parse.urlencode({
        "source": "eq." + source_name,
        "is_active": "eq.true",
        "source_updated_at": "lt." + sync_time
    })
    supabase_service_request("/rest/v1/market_instruments?" + stale_query, {"is_active": False}, "PATCH")

    CENTRAL_FEED_LAST_SEEN = sync_time
    category_counts = {}
    for item in rows:
        category_counts[item["category"]] = category_counts.get(item["category"], 0) + 1
    return {
        "success": True,
        "broker": broker_name,
        "catalogue_source": source_name,
        "mt5_symbols_received": len(payload.symbols),
        "supported_symbols_stored": len(rows),
        "matched_count": len(rows),
        "unmatched_count": 0,
        "category_counts": category_counts,
        "updated_at": sync_time
    }

@app.get("/v1/market/symbols")
def get_central_market_symbols(authorization: str | None=Header(default=None)):
    require_member(authorization)
    items=[]
    now=datetime.now(timezone.utc)
    for symbol, spec in BROKER_SPECS.get("central", {}).items():
        try:
            age=(now-datetime.fromisoformat(spec.get("updated_at",""))).total_seconds()
        except ValueError:
            continue
        if age > 120:
            continue
        items.append({
            "symbol": symbol,
            "category": spec.get("category") or "Other",
            "description": spec.get("description") or "",
            "path": spec.get("path") or "",
            "tick_volume_24h": spec.get("tick_volume_24h", 0),
            "liquidity_preferred": bool(spec.get("liquidity_preferred", False)),
            "bid": spec.get("bid", 0),
            "ask": spec.get("ask", 0),
            "updated_at": spec.get("updated_at")
        })
    items.sort(key=lambda item: (item["category"], item["symbol"]))
    return {"items": items, "count": len(items), "source": "Connected MT5 broker central feed"}

@app.get("/v1/market/specs")
def get_broker_specs(
    symbol: str=Query(min_length=1,max_length=40),
    broker: str=Query(min_length=1,max_length=120),
    authorization: str | None=Header(default=None)
):
    uid = require_member(authorization)
    spec=BROKER_SPECS.get("central", {}).get(symbol.upper())
    if not spec:
        raise HTTPException(404,"No central MT5 contract specification received yet.")
    try:
        if (datetime.now(timezone.utc)-datetime.fromisoformat(spec.get("updated_at",""))).total_seconds()>60:
            raise HTTPException(503,"Central MT5 quote is stale; waiting for the terminal to update.")
    except ValueError:
        raise HTTPException(503,"Central MT5 quote timestamp is invalid.")
    requested=broker.strip().lower()
    actual=str(spec.get("broker","")).lower()
    aliases={"xm":["xm","trading point"],"exness":["exness"],"ic markets":["ic markets","international capital markets"],"pepperstone":["pepperstone"]}
    accepted=aliases.get(requested,[requested])
    known_aliases=[x for values in aliases.values() for x in values]
    matches=any(alias in actual for alias in accepted) if requested!="other" else not any(alias in actual for alias in known_aliases)
    if not matches:
        raise HTTPException(409,"The connected MT5 broker does not match the broker selected in the tracker.")
    return spec

@app.get("/v1/market/external-candles")
def external_market_candles(
    symbol: str=Query(min_length=1,max_length=40),
    timeframe: str=Query(min_length=1,max_length=12),
    authorization: str | None=Header(default=None)
):
    require_admin(authorization)
    if not MARKET_DATA_INTERNAL_DISPLAY_ENABLED:
        raise HTTPException(503,"Private independent market data is not enabled.")
    requested=symbol.upper()
    if FXCM_API_TOKEN and requested in FXCM_OFFER_IDS and timeframe.upper() in FXCM_PERIODS:
        try:
            return fxcm_market_result(requested, timeframe.upper(), FXCM_OFFER_IDS[requested])
        except urllib.error.HTTPError as exc:
            logging.warning("FXCM candle provider HTTP error: status=%s reason=%s", exc.code, exc.reason)
        except Exception as exc:
            logging.warning("FXCM candle provider unavailable: %s", type(exc).__name__)
    oanda_instrument=OANDA_INSTRUMENTS.get(requested)
    if oanda_instrument is None and len(requested)==6 and requested.isalpha():
        oanda_instrument=requested[:3]+"_"+requested[3:]
    if OANDA_ACCESS_TOKEN and oanda_instrument and timeframe.upper() in OANDA_GRANULARITIES:
        try:
            return oanda_market_result(requested,timeframe.upper(),oanda_instrument)
        except urllib.error.HTTPError as exc:
            logging.warning("OANDA candle provider HTTP error: status=%s reason=%s",exc.code,exc.reason)
        except Exception as exc:
            logging.warning("OANDA candle provider unavailable: %s",type(exc).__name__)
    if not TD_API_KEY:
        raise HTTPException(503,"No configured backup provider is currently available. Configure FXCM credentials/offer IDs, OANDA credentials, or Twelve Data.")
    ticker=TD_SYMBOLS.get(requested)
    if ticker is None and len(requested)==6 and requested.isalpha():
        # Standard major/minor FX pair, e.g. EURGBP -> EUR/GBP.
        ticker=requested[:3]+"/"+requested[3:]
    if ticker is None and requested in TD_COMMODITIES:
        # Keep the XM-style commodity symbol; the provider may not list every futures contract.
        ticker=requested
    if ticker is None:
        raise HTTPException(400,"This instrument is not in the supported DXB market list.")
    interval=TD_INTERVALS.get(timeframe.upper())
    if not interval:
        raise HTTPException(400,"This timeframe is not supported by the independent market data provider yet.")
    global TD_RATE_LIMITED_UNTIL
    cache_key=f"{ticker}:{interval}"
    now=time.time()
    cached_candles=EXTERNAL_CANDLE_CACHE.get(cache_key)
    cache_ttl=td_cache_ttl(timeframe)
    if cached_candles and now-cached_candles[0] < cache_ttl:
        result=dict(cached_candles[1]); result["cached"]=True
        return result
    if now < TD_RATE_LIMITED_UNTIL:
        if cached_candles and now-cached_candles[0] < 3600:
            result=dict(cached_candles[1]); result["cached"]=True; result["stale"]=True
            return result
        raise HTTPException(503,"Market data provider is rate-limiting requests. Please retry shortly.")
    params=urllib.parse.urlencode({"symbol":ticker,"interval":interval,"outputsize":"500","format":"JSON","apikey":TD_API_KEY})
    request=urllib.request.Request("https://api.twelvedata.com/time_series?"+params,headers={"Accept":"application/json","User-Agent":"DXB-BOT-SIGNALS/1.0"})
    try:
        with urllib.request.urlopen(request,timeout=18) as response:
            payload=json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        logging.warning("Twelve Data time_series HTTP error: status=%s reason=%s", exc.code, exc.reason)
        if exc.code == 429:
            TD_RATE_LIMITED_UNTIL = max(TD_RATE_LIMITED_UNTIL, time.time() + TD_RATE_LIMIT_BACKOFF_SECONDS)
            if cached_candles and time.time()-cached_candles[0] < 3600:
                result=dict(cached_candles[1]); result["cached"]=True; result["stale"]=True
                return result
        raise HTTPException(502,f"Market data provider returned HTTP {exc.code}")
    except Exception as exc:
        logging.warning("Twelve Data time_series connection error: %s", type(exc).__name__)
        raise HTTPException(502,"Could not connect to independent market data provider")
    if payload.get("status")=="error" or "values" not in payload:
        raise HTTPException(502,payload.get("message","No market data returned for this symbol"))
    candles=[]
    for row in reversed(payload.get("values",[])):
        try:
            stamp=datetime.strptime(row["datetime"],"%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc)
            candles.append({"timestamp":int(stamp.timestamp()*1000),"open":float(row["open"]),"high":float(row["high"]),"low":float(row["low"]),"close":float(row["close"]),"volume":float(row.get("volume") or 0)})
        except (KeyError,TypeError,ValueError):
            continue
    pivot=None
    cached=DAILY_PIVOT_CACHE.get(ticker)
    if cached and time.time()-cached[0] < 3600:
        pivot=cached[1]
    else:
        daily_params=urllib.parse.urlencode({"symbol":ticker,"interval":"1day","outputsize":"3","format":"JSON","apikey":TD_API_KEY})
        daily_request=urllib.request.Request("https://api.twelvedata.com/time_series?"+daily_params,headers={"Accept":"application/json","User-Agent":"DXB-BOT-SIGNALS/1.0"})
        try:
            with urllib.request.urlopen(daily_request,timeout=18) as response:
                daily_payload=json.loads(response.read().decode("utf-8"))
            daily_values=daily_payload.get("values",[])
            if len(daily_values)>=2:
                previous=daily_values[1]
                dh,dl,dc=float(previous["high"]),float(previous["low"]),float(previous["close"])
                pp=(dh+dl+dc)/3
                pivot={"pp":pp,"r1":2*pp-dl,"s1":2*pp-dh,"r2":pp+(dh-dl),"s2":pp-(dh-dl)}
                DAILY_PIVOT_CACHE[ticker]=(time.time(),pivot)
        except Exception:
            pivot=None
    daily_candles=[]
    if "daily_values" in locals():
        for row in reversed(daily_values):
            try:
                daily_candles.append({"time":0,"open":float(row["open"]),"high":float(row["high"]),
                                      "low":float(row["low"]),"close":float(row["close"]),"tick_volume":0})
            except (KeyError,TypeError,ValueError):
                continue
    analysis_candles=[{"time":int(c["timestamp"]/1000),"open":c["open"],"high":c["high"],
                       "low":c["low"],"close":c["close"],"tick_volume":c.get("volume",0)}
                      for c in candles]
    market_analysis=analyse(analysis_candles,daily_candles) if len(analysis_candles)>=60 else {
        "signal":"HOLD","trend":"INSUFFICIENT_DATA","warning":"At least 60 candles are required for the baseline signal rules."
    }
    atr_value=atr(analysis_candles,14) if len(analysis_candles)>=14 else None
    signal_plan=None
    if atr_value and market_analysis.get("signal") in ("BUY_CANDIDATE","SELL_CANDIDATE"):
        direction=market_analysis["signal"].replace("_CANDIDATE","")
        entry=float(candles[-1]["close"])
        stop=entry-(1.5*atr_value) if direction=="BUY" else entry+(1.5*atr_value)
        target=entry+(3*atr_value) if direction=="BUY" else entry-(3*atr_value)
        signal_plan={"direction":direction,"entry_reference":entry,"stop_loss_reference":stop,
                     "take_profit_reference":target,"risk_reward":2.0,"atr_14":atr_value,
                     "price_basis":"provider mid-price candle close","executable":False,
                     "note":"Analytical reference only. Confirm the execution broker Bid/Ask, spread and slippage separately."}
    market_analysis["signal_plan"]=signal_plan
    market_analysis["provider"]="Twelve Data"
    market_analysis["price_basis"]="mid-price candles; not broker Bid/Ask"
    result={"symbol":ticker,"timeframe":timeframe.upper(),"provider":"Twelve Data","candles":candles,
            "count":len(candles),"pivot_points":pivot,"analysis":market_analysis,
            "updated_at":datetime.now(timezone.utc).isoformat(),"cached":False}
    EXTERNAL_CANDLE_CACHE[cache_key]=(time.time(),result)
    return result


BINANCE_SPOT_SYMBOLS = {
    "BTCUSD":"BTCUSDT", "ETHUSD":"ETHUSDT", "XRPUSD":"XRPUSDT",
    "BCHUSD":"BCHUSDT", "LTCUSD":"LTCUSDT", "ADAUSD":"ADAUSDT",
    "SOLUSD":"SOLUSDT", "DOGEUSD":"DOGEUSDT",
    "BTCEUR":"BTCEUR", "BTCGBP":"BTCGBP"
}

@app.get("/v1/market/order-flow")
def market_order_flow(
    symbol: str=Query(min_length=1,max_length=40),
    authorization: str | None=Header(default=None)
):
    require_member(authorization)
    requested=symbol.upper()
    exchange_symbol=BINANCE_SPOT_SYMBOLS.get(requested)
    if not exchange_symbol:
        raise HTTPException(501, "Exchange-reported public executions are not currently available for this instrument. A licensed provider feed is required; no estimated orders are displayed.")
    params=urllib.parse.urlencode({"symbol":exchange_symbol,"limit":"50"})
    request=urllib.request.Request("https://api.binance.com/api/v3/aggTrades?"+params,headers={"Accept":"application/json","User-Agent":"DXB-BOT-SIGNALS/1.0"})
    try:
        with urllib.request.urlopen(request,timeout=12) as response:
            rows=json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        raise HTTPException(502,"Exchange trade feed request failed")
    except Exception:
        raise HTTPException(502,"Could not connect to the exchange trade feed")
    if not isinstance(rows,list):
        raise HTTPException(502,"Exchange returned an unexpected trade-feed response")
    trades=[]
    buy_qty=sell_qty=0.0
    for row in rows:
        try:
            qty=float(row["q"])
            buyer_is_maker=bool(row["m"])
            side="SELL" if buyer_is_maker else "BUY"
            if side=="BUY": buy_qty+=qty
            else: sell_qty+=qty
            trades.append({
                "trade_id":str(row["a"]),
                "price":float(row["p"]),
                "quantity":qty,
                "side":side,
                "timestamp":int(row["T"]),
                "source":"Binance Spot",
            })
        except (KeyError,TypeError,ValueError):
            continue
    total=buy_qty+sell_qty
    return {
        "requested_symbol":requested,
        "exchange_symbol":exchange_symbol,
        "source":"Binance Spot aggregate trades",
        "price_basis":"USDT proxy for USD-quoted symbols" if requested.endswith("USD") else "Exchange quote currency",
        "is_proxy":requested.endswith("USD"),
        "buy_quantity":buy_qty,
        "sell_quantity":sell_qty,
        "buy_percent":(buy_qty/total*100) if total else 0,
        "sell_percent":(sell_qty/total*100) if total else 0,
        "trades":trades,
        "updated_at":datetime.now(timezone.utc).isoformat(),
    }


@app.get("/v1/market/catalogue")
def market_catalogue(
    authorization: str | None = Header(default=None),
    category: str | None = Query(default=None, max_length=40),
    search: str | None = Query(default=None, max_length=80),
    limit: int = Query(default=500, ge=1, le=1000),
    offset: int = Query(default=0, ge=0, le=100000)
):
    """Return only the latest exact XM demo MT5 inventory; PDF catalogue is backup-only."""
    require_active_account(authorization)
    filters = {
        "select":"symbol,display_name,category,instrument_group,product_type,broker_symbol,live_feed_available",
        "source":"eq.XM_MT5_DEMO",
        "is_active":"eq.true",
        "order":"category.asc,symbol.asc",
        "limit":str(limit),
        "offset":str(offset)
    }
    if category and category.lower() != "all":
        filters["category"] = "eq." + category
    if search and search.strip():
        safe = search.strip().replace("*", "")
        filters["or"] = "(symbol.ilike.*" + safe + "*,display_name.ilike.*" + safe + "*)"
    path = "/rest/v1/market_instruments?" + urllib.parse.urlencode(filters, safe="(),.*")
    rows = supabase_get(path, authorization.split(" ", 1)[1].strip())
    return {
        "items": rows,
        "count": len(rows),
        "limit": limit,
        "offset": offset,
        "source": "XM demo MT5 terminal",
        "live_prices_require_bridge": True
    }

@app.post("/v1/admin/market/catalogue/import-xm")
def import_xm_market_catalogue(authorization: str | None = Header(default=None)):
    """Owner-only import of the official XMTrading PDF into the permanent Supabase catalogue."""
    require_admin(authorization)
    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not service_key:
        raise HTTPException(503, "Server-side catalogue import is not configured. Add SUPABASE_SERVICE_ROLE_KEY to the backend Render service.")
    try:
        import io
        import pdfplumber
        source_url = "https://cloud.xmtrading.com/static/pdf/System-PDFs/XMTrading-Terms-and-Conditions-Loyalty-Program.pdf?v=4b1f499fd4dc68f76a5d9cf86307ed4a"
        request = urllib.request.Request(source_url, headers={"User-Agent":"DXB-BOT-SIGNALS/1.0"})
        with urllib.request.urlopen(request, timeout=45) as response:
            pdf_bytes = response.read()
        def normalize_category(value: str) -> str | None:
            value = " ".join((value or "").upper().split())
            if value.startswith("FX") or value == "FOREX":
                return "Forex"
            if "CRYPTO" in value:
                return "Crypto"
            if "PRECIOUS METAL" in value or value == "METALS":
                return "Precious Metals"
            if "ENERG" in value:
                return "Energies"
            if "COMMODIT" in value:
                return "Commodities"
            if "EQUITY INDIC" in value or value.startswith("INDICES"):
                return "Equity Indices"
            if value in ("STOCK", "STOCKS", "STOCK CFD", "STOCK CFDS"):
                return "Stocks"
            if "ETF" in value:
                return "ETF Derivatives"
            if "THEMATIC" in value:
                return "Thematic Indices"
            return None
        records = {}
        with pdfplumber.open(io.BytesIO(pdf_bytes)) as pdf:
            for page in pdf.pages:
                for table in (page.extract_tables() or []):
                    for row in table:
                        if not row or len(row) < 3:
                            continue
                        symbol = " ".join(str(row[0] or "").split()).strip()
                        group = " ".join(str(row[1] or "").split()).strip()
                        raw_category = " ".join(str(row[-1] or "").split()).strip()
                        category = normalize_category(raw_category)
                        if not symbol or not category or symbol.lower() in {
                            "general symbol","instrument","company","symbol","instrument / symbol"
                        }:
                            continue
                        records[symbol] = {
                            "source":"XMTrading","source_url":source_url,
                            "source_updated_at":datetime.now(timezone.utc).isoformat(),
                            "symbol":symbol,"display_name":symbol,"category":category,
                            "instrument_group":group or None,"product_type":raw_category,
                            "broker_symbol":None,"live_feed_available":False,
                            "is_active":True,"metadata":{"import_method":"official_pdf_table_extraction"}
                        }
        if not records:
            raise HTTPException(422, "No instrument rows could be extracted from the official PDF; no database rows were changed.")
        rows = list(records.values())
        inserted = 0
        for start in range(0, len(rows), 200):
            batch = rows[start:start+200]
            url = SUPABASE_URL + "/rest/v1/market_instruments?on_conflict=source,symbol"
            req = urllib.request.Request(url, data=json.dumps(batch).encode("utf-8"), headers={
                "apikey":service_key,"Authorization":"Bearer "+service_key,
                "Content-Type":"application/json",
                "Prefer":"resolution=merge-duplicates,return=minimal"
            }, method="POST")
            try:
                with urllib.request.urlopen(req, timeout=30) as response:
                    if response.status not in (200,201,204):
                        raise ValueError("Supabase upsert returned an unexpected status")
            except urllib.error.HTTPError as exc:
                detail = exc.read().decode("utf-8","replace")[:500]
                raise HTTPException(502, "Supabase catalogue import failed: "+detail)
            inserted += len(batch)
        counts = {}
        for item in rows:
            counts[item["category"]] = counts.get(item["category"],0)+1
        return {"success":True,"source":"XMTrading official PDF","rows_upserted":inserted,
                "category_counts":counts,"pdf_bytes":len(pdf_bytes),
                "source_url":source_url,"updated_at":datetime.now(timezone.utc).isoformat()}
    except HTTPException:
        raise
    except Exception as exc:
        logging.exception("XM catalogue import failed")
        raise HTTPException(502, "Could not download or parse the official XMTrading PDF: "+str(exc)[:300])
