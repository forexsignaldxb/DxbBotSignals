import os, hmac, json, time, hashlib, logging, threading, urllib.request, urllib.parse, urllib.error
from datetime import datetime, timezone
from typing import Any
from fastapi import FastAPI, Header, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from indicators import analyse, atr
from exness_market import exness_feed, ExnessAPIError
from exness_signals import exness_signal_engine
from push_notifications import register_device, get_preferences, update_preferences, send_test_notification
from backtest_admin import create_backtest_admin_router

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
    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not SUPABASE_URL or not service_key:
        raise HTTPException(503, "Server-side bridge token verification is not configured")
    req = urllib.request.Request(
        SUPABASE_URL + "/rest/v1/rpc/resolve_mt5_bridge_token",
        data=json.dumps({"p_token": value}).encode("utf-8"),
        headers={"apikey": service_key, "Authorization": "Bearer " + service_key,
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
    currency_base: str = Field(default="", max_length=12)
    currency_profit: str = Field(default="", max_length=12)
    contract_size: float = 0
    tick_size: float = 0

class CatalogueInventory(BaseModel):
    broker: str = Field(min_length=1, max_length=120)
    symbols: list[CatalogueInventorySymbol] = Field(min_length=1, max_length=2000)

def broker_catalogue_source(broker_name: str) -> str:
    import re
    slug = re.sub(r"[^A-Z0-9]+", "_", (broker_name or "").upper()).strip("_")
    return "MT5_MATCHED_" + (slug[:48] or "UNKNOWN")


def canonical_market_symbol(value: str, category: str = "", currency_base: str = "",
                            currency_profit: str = "", description: str = "", path: str = "") -> str | None:
    """Conservative cross-broker identity matcher. Unknown or ambiguous markets are declined."""
    import re
    raw = (value or "").strip().upper()
    symbol = re.sub(r"[^A-Z0-9]", "", raw)
    base = re.sub(r"[^A-Z0-9]", "", (currency_base or "").upper())
    quote = re.sub(r"[^A-Z0-9]", "", (currency_profit or "").upper())
    kind = (category or "").strip().lower().replace("_", " ")
    details = " ".join((description or "", path or "")).lower()

    iso = set(("USD EUR GBP JPY CHF CAD AUD NZD CNY HKD SGD CNH MXN ZAR TRY NOK SEK DKK PLN CZK HUF RUB ILS AED SAR QAR THB INR KRW TWD BRL CLP COP PEN IDR MYR PHP VND").split())
    crypto = set(("BTC XBT ETH XRP SOL ADA DOGE LTC BCH DOT AVAX LINK XLM TRX BNB TON SHIB ETC NEAR ATOM UNI APT FIL ICP SUI").split())
    quotes = {"USD", "USDT", "EUR", "GBP", "BTC", "ETH"}

    if kind == "forex":
        if base in iso and quote in iso and base != quote:
            return base + quote
        candidate = symbol
        for suffix in ("STANDARD", "MICRO", "PRO", "ECN", "RAW", "VIP", "STD", "M"):
            if candidate.endswith(suffix) and len(candidate) > len(suffix):
                candidate = candidate[:-len(suffix)]
                break
        if len(candidate) == 6 and candidate[:3] in iso and candidate[3:] in iso and candidate[:3] != candidate[3:]:
            return candidate
        return None

    if kind in ("metals", "precious metals"):
        metal_codes = {"GOLD":"XAU", "XAU":"XAU", "SILVER":"XAG", "XAG":"XAG",
                       }
        # Accept exact metal symbols and known broker suffixes only. A broad
        # startswith("GOLD")/description match can incorrectly map mining shares
        # such as Gold Fields or Goldman Sachs to the Gold CFD.
        allowed_suffixes = {"", "M", "PRO", "ECN", "RAW", "STD", "CASH", "SPOT", "CFD"}
        metal = metal_codes.get(base)
        if not metal:
            for name, code in metal_codes.items():
                if symbol.startswith(name) and symbol[len(name):] in allowed_suffixes:
                    metal = code
                    break
        if metal:
            q = quote if quote in iso else ("EUR" if symbol.endswith("EUR") else "USD")
            return metal + q
        return None

    if kind == "crypto":
        if base in crypto and quote in quotes:
            return ("BTC" if base == "XBT" else base) + quote
        allowed_suffixes = {"", "M", "PRO", "ECN", "RAW", "VIP", "STD", "STANDARD", "MICRO", "CASH", "SPOT", "CFD"}
        for asset in sorted(crypto, key=len, reverse=True):
            for q in ("USDT", "USD", "EUR", "GBP", "BTC", "ETH"):
                suffix = symbol[len(asset + q):] if symbol.startswith(asset + q) else None
                if suffix in allowed_suffixes:
                    return ("BTC" if asset == "XBT" else asset) + q
        return None

    return None
    return None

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
    symbol_key = payload.symbol.upper()
    timeframe_key = payload.timeframe.upper()
    key=f"{symbol_key}:{timeframe_key}"
    record={"symbol":symbol_key,"timeframe":timeframe_key,"received_at":datetime.now(timezone.utc).isoformat(),"last_price":rows[-1]["close"],"analysis":analysis,"candles":rows[-300:]}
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
TD_RATE_LIMIT_BACKOFF_SECONDS = 300
TD_PROVIDER_REQUEST_LOCK = threading.Lock()
TD_LAST_REQUEST_AT = 0.0
TD_MIN_REQUEST_INTERVAL_SECONDS = 1.25

def td_cache_ttl(timeframe: str) -> int:
    # Longer cache windows reduce provider calls when many charts refresh together.
    return {"M1": 60, "M5": 120, "M15": 240, "M30": 360,
            "H1": 600, "H4": 1200, "D1": 3600, "W1": 7200,
            "MN1": 14400}.get(timeframe.upper(), 120)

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
            retry_after = exc.headers.get("Retry-After") if exc.headers else None
            try:
                backoff = max(TD_RATE_LIMIT_BACKOFF_SECONDS, int(retry_after or 0))
            except (TypeError, ValueError):
                backoff = TD_RATE_LIMIT_BACKOFF_SECONDS
            TD_RATE_LIMITED_UNTIL = max(TD_RATE_LIMITED_UNTIL, time.time() + backoff)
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



# SiftingIO external market data. The API key is server-side only.
SIFTINGIO_API_KEY = os.getenv("SIFTINGIO_API_KEY", "").strip()
SIFTINGIO_BASE = "https://api.sifting.io"
SIFTINGIO_QUOTE_CACHE: dict[str, tuple[float, dict[str, Any]]] = {}
SIFTINGIO_CANDLE_CACHE: dict[str, tuple[float, dict[str, Any]]] = {}
SIFTINGIO_INTERVALS = {"M1":"1m","M5":"5m","M15":"15m","M30":"30m",
                       "H1":"1h","H4":"4h","D1":"1d","W1":"1w","MN1":"1mo"}
SIFTINGIO_COMMODITIES = {"XAUUSD","XAGUSD"}  # Gold and silver only; no other commodities.
SIFTINGIO_CRYPTO = {"BTCUSD","ETHUSD","XRPUSD","SOLUSD","ADAUSD","DOGEUSD","LTCUSD",
                    "BCHUSD","DOTUSD","AVAXUSD","LINKUSD","BNBUSD","ETCUSD"}

def siftingio_market(symbol: str) -> str:
    s = symbol.upper().replace("/", "").replace("_", "")
    if s in SIFTINGIO_COMMODITIES:
        return "commodities"
    if s in SIFTINGIO_CRYPTO:
        return "crypto"
    if len(s) == 6 and s.isalpha():
        return "forex"
    raise HTTPException(400, "This symbol is not mapped to a supported SiftingIO market.")

def siftingio_request(path: str) -> dict[str, Any]:
    if not SIFTINGIO_API_KEY:
        raise HTTPException(503, "SiftingIO API key is not configured on the backend.")
    req = urllib.request.Request(
        SIFTINGIO_BASE + path,
        headers={"X-API-Key": SIFTINGIO_API_KEY, "Accept": "application/json",
                 "Accept-Encoding": "gzip", "User-Agent": "DXB-BOT-SIGNALS/1.0"}
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as response:
            raw = response.read()
            if response.headers.get("Content-Encoding", "").lower() == "gzip":
                import gzip
                raw = gzip.decompress(raw)
            payload = json.loads(raw.decode("utf-8"))
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", "replace")[:300]
        logging.warning("SiftingIO HTTP error %s: %s", exc.code, detail)
        if exc.code == 429:
            raise HTTPException(503, "SiftingIO rate limit reached. Retry after its rate-limit window.")
        if exc.code in (401, 403):
            raise HTTPException(502, "SiftingIO rejected the key or this market feed is not enabled.")
        if exc.code == 404:
            raise HTTPException(404, "SiftingIO has no data for this symbol or endpoint.")
        raise HTTPException(502, "SiftingIO market-data request failed.")
    except HTTPException:
        raise
    except Exception as exc:
        logging.warning("SiftingIO request failed: %s", type(exc).__name__)
        raise HTTPException(502, "Could not connect to SiftingIO market data.")
    if isinstance(payload, dict) and (payload.get("error") or payload.get("message") and not payload.get("data")):
        raise HTTPException(502, str(payload.get("message") or payload.get("error"))[:240])
    return payload


# Public instrument directory. Listing symbols does not imply that every feed is enabled
# for this API key; actual quote/candle requests are checked by SiftingIO.
SIFTINGIO_FOREX = [
    "EURUSD","GBPUSD","USDJPY","USDCHF","AUDUSD","USDCAD","NZDUSD",
    "EURGBP","EURJPY","EURCHF","EURAUD","EURCAD","EURNZD",
    "GBPJPY","GBPCHF","GBPAUD","GBPCAD","GBPNZD",
    "AUDJPY","AUDNZD","AUDCAD","AUDCHF","CADJPY","CADCHF",
    "CHFJPY","NZDJPY","NZDCAD","NZDCHF","USDSGD","USDCNH","USDINR"
]
SIFTINGIO_INSTRUMENTS = (
    [{"symbol": s, "category": "Forex", "display_name": s, "provider": "SiftingIO"} for s in SIFTINGIO_FOREX]
    + [{"symbol": s, "category": "Precious Metals",
        "display_name": {"XAUUSD":"Gold","XAGUSD":"Silver"}[s], "provider":"SiftingIO"}
       for s in sorted(SIFTINGIO_COMMODITIES)]
    + [{"symbol": s, "category": "Crypto", "display_name": s, "provider": "SiftingIO"} for s in sorted(SIFTINGIO_CRYPTO)]
)

@app.get("/v1/market/siftingio/instruments")
def siftingio_instrument_directory():
    return {"provider":"SiftingIO", "items":SIFTINGIO_INSTRUMENTS,
            "count":len(SIFTINGIO_INSTRUMENTS),
            "notice":"Supported instruments are forex, crypto, gold and silver only. Live availability depends on SiftingIO market-feed permissions."}



@app.get("/v1/market/siftingio/quote")
def siftingio_member_quote(symbol: str = Query(min_length=1, max_length=40),
                           authorization: str | None = Header(default=None)):
    require_member(authorization)
    requested = symbol.upper().replace("/", "").replace("_", "")
    market = siftingio_market(requested)
    key = market + ":" + requested
    now = time.time()
    cached = SIFTINGIO_QUOTE_CACHE.get(key)
    if cached and now - cached[0] < 1800:
        return {**cached[1], "cached": True}
    payload = siftingio_request(f"/v1/last/quote/{market}/{urllib.parse.quote(requested, safe='')}")
    try:
        bid, ask, stamp = float(payload["b"]), float(payload["a"]), int(payload["t"])
        if bid <= 0 or ask <= 0 or ask < bid: raise ValueError("Invalid bid/ask")
    except (KeyError, TypeError, ValueError):
        raise HTTPException(502, "SiftingIO returned an invalid quote for this instrument.")
    result = {"symbol":requested,"bid":bid,"ask":ask,"price":(bid+ask)/2,
              "spread":ask-bid,"provider":"SiftingIO","market":market,
              "updated_at":datetime.fromtimestamp(stamp/1000,timezone.utc).isoformat(),
              "quote_time_msc":stamp,
              "price_basis":"Aggregated SiftingIO reference quote; not an executable broker quote"}
    SIFTINGIO_QUOTE_CACHE[key]=(now,result)
    return result

@app.get("/v1/market/siftingio/candles")
def siftingio_member_candles(symbol: str = Query(min_length=1,max_length=40),
                             timeframe: str = Query(default="M15",min_length=2,max_length=4),
                             limit: int = Query(default=300,ge=60,le=1000),
                             authorization: str | None = Header(default=None)):
    require_member(authorization)
    requested=symbol.upper().replace("/","").replace("_","")
    market=siftingio_market(requested)
    tf=timeframe.upper()
    interval=SIFTINGIO_INTERVALS.get(tf)
    if not interval: raise HTTPException(400,"Unsupported timeframe.")
    cache_key=f"{market}:{requested}:{tf}:{limit}"
    now=time.time()
    cached=SIFTINGIO_CANDLE_CACHE.get(cache_key)
    # Short cache allows the active chart candle to refresh while limiting upstream REST usage.
    if cached and now-cached[0]<10: return {**cached[1],"cached":True}
    # SiftingIO historical bars require a start date. Request enough lookback for the
    # selected timeframe and requested candle count; the endpoint defaults end to now.
    interval_seconds = {"1m":60,"5m":300,"15m":900,"30m":1800,"1h":3600,
                        "4h":14400,"1d":86400,"1w":604800,"1mo":2678400}[interval]
    start_date = datetime.fromtimestamp(now - (limit * interval_seconds), timezone.utc).date().isoformat()
    params=urllib.parse.urlencode({"start":start_date,"interval":interval,"limit":str(limit)})
    payload=siftingio_request(f"/v1/hist/{market}/{urllib.parse.quote(requested,safe='')}/bars?{params}")
    raw_rows=payload.get("data",[]) if isinstance(payload,dict) else []
    candles=[]
    for row in raw_rows if isinstance(raw_rows,list) else []:
        try:
            stamp=int(row["t"])
            # Lightweight Charts expects Unix seconds, SiftingIO timestamps are milliseconds.
            if stamp>10_000_000_000: stamp=stamp//1000
            candles.append({"timestamp":stamp,"open":float(row["o"]),"high":float(row["h"]),
                            "low":float(row["l"]),"close":float(row["c"]),"volume":float(row.get("v",0) or 0)})
        except (KeyError,TypeError,ValueError): continue
    candles.sort(key=lambda item:item["timestamp"])
    if not candles: raise HTTPException(404,"SiftingIO returned no historical candles for this symbol and timeframe.")
    result={"symbol":requested,"timeframe":tf,"candles":candles,"count":len(candles),
            "provider":"SiftingIO","source":"SiftingIO","received_at":datetime.now(timezone.utc).isoformat(),
            "price_basis":"Aggregated SiftingIO reference OHLC; not broker execution prices"}
    SIFTINGIO_CANDLE_CACHE[cache_key]=(now,result)
    return result


@app.get("/v1/admin/market/siftingio/quote")
def siftingio_admin_quote(symbol: str = Query(min_length=1, max_length=40),
                          authorization: str | None = Header(default=None)):
    require_admin(authorization)
    requested = symbol.upper().replace("/", "").replace("_", "")
    market = siftingio_market(requested)
    key = market + ":" + requested
    now = time.time()
    cached = SIFTINGIO_QUOTE_CACHE.get(key)
    if cached and now - cached[0] < 10:
        return {**cached[1], "cached": True}
    payload = siftingio_request(f"/v1/last/quote/{market}/{urllib.parse.quote(requested, safe='')}")
    try:
        bid = float(payload["b"])
        ask = float(payload["a"])
        stamp = int(payload["t"])
        if bid <= 0 or ask <= 0 or ask < bid:
            raise ValueError("Invalid bid/ask")
    except (KeyError, TypeError, ValueError):
        raise HTTPException(502, "SiftingIO returned an invalid quote for this instrument.")
    result = {"symbol": requested, "bid": bid, "ask": ask, "price": (bid + ask) / 2,
              "spread": ask - bid, "provider": "SiftingIO", "market": market,
              "quote_time": datetime.fromtimestamp(stamp / 1000, timezone.utc).isoformat(),
              "quote_time_msc": stamp, "cached": False,
              "price_basis": "SiftingIO aggregated reference quote; not an executable broker quote"}
    SIFTINGIO_QUOTE_CACHE[key] = (now, result)
    return result

@app.get("/v1/admin/market/siftingio/candles")
def siftingio_admin_candles(symbol: str = Query(min_length=1, max_length=40),
                            timeframe: str = Query(default="M15", min_length=2, max_length=4),
                            limit: int = Query(default=300, ge=60, le=1000),
                            authorization: str | None = Header(default=None)):
    require_admin(authorization)
    requested = symbol.upper().replace("/", "").replace("_", "")
    market = siftingio_market(requested)
    tf = timeframe.upper()
    interval = SIFTINGIO_INTERVALS.get(tf)
    if not interval:
        raise HTTPException(400, "Unsupported timeframe. Use M1, M5, M15, M30, H1, H4, D1, W1 or MN1.")
    cache_key = f"{market}:{requested}:{tf}:{limit}"
    now = time.time()
    cached = SIFTINGIO_CANDLE_CACHE.get(cache_key)
    if cached and now - cached[0] < 30:
        return {**cached[1], "cached": True}
    params = urllib.parse.urlencode({"interval": interval, "limit": str(limit)})
    payload = siftingio_request(f"/v1/hist/{market}/{urllib.parse.quote(requested, safe='')}/bars?{params}")
    raw_rows = payload.get("data", []) if isinstance(payload, dict) else []
    candles = []
    for row in raw_rows if isinstance(raw_rows, list) else []:
        try:
            candles.append({"timestamp": int(row["t"]), "open": float(row["o"]),
                            "high": float(row["h"]), "low": float(row["l"]),
                            "close": float(row["c"]), "volume": float(row.get("v", 0) or 0)})
        except (KeyError, TypeError, ValueError):
            continue
    candles.sort(key=lambda item: item["timestamp"])
    if not candles:
        raise HTTPException(404, "SiftingIO returned no historical candles for this symbol and timeframe.")
    result = {"symbol": requested, "timeframe": tf, "provider": "SiftingIO",
              "candles": candles, "count": len(candles),
              "updated_at": datetime.now(timezone.utc).isoformat(),
              "cached": False, "price_basis": "SiftingIO aggregated reference OHLC; not broker execution prices"}
    SIFTINGIO_CANDLE_CACHE[cache_key] = (now, result)
    return result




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




@app.get("/v1/market/personal-candles")
def personal_market_candles(
    symbol: str = Query(min_length=1, max_length=40),
    timeframe: str = Query(min_length=1, max_length=12),
    authorization: str | None = Header(default=None)
):
    """Return the signed-in user's own MT5 candle history, never another user's feed."""
    uid = require_member(authorization)
    requested_symbol = symbol.upper()
    timeframe_key = timeframe.upper()
    key = f"{requested_symbol}:{timeframe_key}"
    record = LATEST.get(uid, {}).get(key)

    # Resolve common broker aliases such as GOLD -> XAUUSD and SILVER -> XAGUSD
    # using the specifications published by this same user's personal terminal.
    if not record:
        for broker_symbol, spec in BROKER_SPECS.get(uid, {}).items():
            base = str(spec.get("currency_base") or "").upper()
            quote = str(spec.get("currency_profit") or "").upper()
            broker_name = broker_symbol.upper()
            canonical = None
            if base in ("XAU", "GOLD") or broker_name.startswith("GOLD"):
                canonical = "XAU" + (quote if quote in ("USD", "EUR", "GBP") else "USD")
            elif base in ("XAG", "SILVER") or broker_name.startswith("SILVER"):
                canonical = "XAG" + (quote if quote in ("USD", "EUR", "GBP") else "USD")
            elif len(base) == 3 and len(quote) == 3 and base.isalpha() and quote.isalpha():
                canonical = base + quote
            if canonical == requested_symbol:
                record = LATEST.get(uid, {}).get(f"{broker_symbol.upper()}:{timeframe_key}")
                if record:
                    break

    if not record:
        return {"symbol": requested_symbol, "timeframe": timeframe_key,
                "candles": [], "source": "Personal MT5 bridge"}
    candles = [{
        "timestamp": int(item["time"]),
        "open": item["open"], "high": item["high"],
        "low": item["low"], "close": item["close"],
        "volume": item.get("tick_volume", 0)
    } for item in record.get("candles", [])]
    return {
        "symbol": symbol.upper(), "timeframe": timeframe.upper(),
        "candles": candles, "count": len(candles),
        "received_at": record.get("received_at"),
        "source": "Personal MT5 broker feed",
        "price_basis": "Broker MT5 OHLC candles"
    }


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
    """Match this MT5 server's inventory to the shared master catalogue; decline unknown symbols."""
    global CENTRAL_FEED_LAST_SEEN
    resolve_central_bridge_user(x_central_bridge_code)
    broker_name = payload.broker.strip()
    if not broker_name or broker_name.lower() == "unknown mt5 broker":
        raise HTTPException(409, "MT5 broker identity is missing. No catalogue changes were made.")
    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not SUPABASE_URL or not service_key:
        raise HTTPException(503, "Server-side MT5 catalogue synchronisation is not configured.")

    sync_time = datetime.now(timezone.utc).isoformat()
    source_name = broker_catalogue_source(broker_name)
    allowed_categories = {"Forex", "Metals", "Crypto", "Commodities"}
    candidates: dict[str, list[dict[str, Any]]] = {}
    declined = []
    for item in payload.symbols:
        symbol = item.symbol.strip()
        category = item.category.strip()
        if not symbol or category not in allowed_categories:
            declined.append({"symbol": symbol, "reason": "Unsupported category or empty symbol"})
            continue
        canonical = canonical_market_symbol(
            symbol, category, item.currency_base, item.currency_profit,
            item.description, item.path
        )
        if not canonical:
            declined.append({"symbol": symbol, "reason": "No verified master-catalogue match"})
            continue
        candidates.setdefault(canonical, []).append({
            "symbol": symbol, "category": category, "canonical": canonical,
            "description": item.description, "path": item.path,
            "currency_base": item.currency_base, "currency_profit": item.currency_profit,
            "contract_size": item.contract_size, "tick_size": item.tick_size
        })

    rows = []
    ambiguous = []
    for canonical, matches in candidates.items():
        unique = {item["symbol"].upper(): item for item in matches}
        if len(unique) > 1:
            exact = [item for item in unique.values()
                     if "".join(ch for ch in item["symbol"].upper() if ch.isalnum()) == canonical]
            if len(exact) == 1:
                chosen = exact[0]
                rejected = [x for x in unique.values() if x is not chosen]
                ambiguous.append({"master_symbol": canonical, "declined_symbols": [x["symbol"] for x in rejected]})
                declined.extend({"symbol": x["symbol"], "reason": "A stronger exact-symbol match was selected"} for x in rejected)
            else:
                ambiguous.append({"master_symbol": canonical, "declined_symbols": [x["symbol"] for x in unique.values()]})
                declined.extend({"symbol": x["symbol"], "reason": "Ambiguous duplicate master match"} for x in unique.values())
                continue
        else:
            chosen = next(iter(unique.values()))
        display_category = "Precious Metals" if chosen["category"] == "Metals" else chosen["category"]
        rows.append({
            "source": source_name,
            "source_url": "Connected MT5 terminal inventory",
            "source_updated_at": sync_time,
            "symbol": canonical,
            "display_name": canonical,
            "category": display_category,
            "instrument_group": chosen["path"] or None,
            "product_type": "MT5 matched master instrument",
            "broker_symbol": chosen["symbol"],
            "live_feed_available": True,
            "is_active": True,
            "metadata": {
                "catalogue_source": "mt5_master_match",
                "master_symbol": canonical,
                "broker": broker_name,
                "broker_symbol": chosen["symbol"],
                "broker_category": chosen["category"],
                "description": chosen["description"],
                "path": chosen["path"],
                "currency_base": chosen["currency_base"],
                "currency_profit": chosen["currency_profit"],
                "contract_size": chosen["contract_size"],
                "tick_size": chosen["tick_size"],
                "verified_match": True
            }
        })

    if not rows:
        raise HTTPException(422, "No supported MT5 instruments matched the master catalogue. All unmatched instruments were declined; the previous catalogue was left unchanged.")

    # Store only verified matches. Preserve other brokers' inventories in their own source namespace.
    for start in range(0, len(rows), 200):
        supabase_service_request("/rest/v1/market_instruments?on_conflict=source,symbol",
                                 rows[start:start+200], "POST")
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
        "matched_count": len(rows),
        "unmatched_count": len(declined),
        "ambiguous_matches": ambiguous,
        "declined_symbols": declined[:100],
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
    """Return verified master matches for the currently connected MT5 broker only."""
    require_active_account(authorization)
    live_specs = BROKER_SPECS.get("central", {})
    if not live_specs:
        return {"items": [], "count": 0, "limit": limit, "offset": offset,
                "source": "Verified MT5 master catalogue", "live_prices_require_bridge": True}

    latest_spec = max(live_specs.values(), key=lambda spec: spec.get("updated_at", ""))
    broker_name = str(latest_spec.get("broker") or "")
    if not broker_name:
        return {"items": [], "count": 0, "limit": limit, "offset": offset,
                "source": "Verified MT5 master catalogue", "live_prices_require_bridge": True}
    source_name = broker_catalogue_source(broker_name)
    filters = {
        "select":"symbol,display_name,category,instrument_group,product_type,broker_symbol,live_feed_available,metadata",
        "source":"eq." + source_name,
        "is_active":"eq.true",
        "order":"category.asc,symbol.asc",
        "limit":"1000"
    }
    path = "/rest/v1/market_instruments?" + urllib.parse.urlencode(filters, safe="(),.*")
    rows = supabase_get(path, authorization.split(" ", 1)[1].strip())
    live_by_master = {}
    now = datetime.now(timezone.utc)
    for broker_symbol, spec in live_specs.items():
        try:
            age = (now - datetime.fromisoformat(spec.get("updated_at", ""))).total_seconds()
        except (ValueError, TypeError):
            continue
        if age > 120 or str(spec.get("broker") or "") != broker_name:
            continue
        master = canonical_market_symbol(
            broker_symbol, spec.get("category", ""), spec.get("currency_base", ""),
            spec.get("currency_profit", ""), spec.get("description", ""), spec.get("path", "")
        )
        if master:
            live_by_master[master] = {"symbol": broker_symbol, "broker_symbol": broker_symbol}
    matched = []
    for row in rows:
        live = live_by_master.get(row.get("symbol"))
        if not live:
            continue
        item = {**row, **live, "master_symbol": row.get("symbol"), "live_feed_available": True}
        if category and category.lower() != "all" and item.get("category", "").lower() != category.lower():
            continue
        if search and search.strip():
            needle = search.strip().lower()
            if needle not in item.get("symbol", "").lower() and needle not in item.get("master_symbol", "").lower() and needle not in item.get("display_name", "").lower():
                continue
        matched.append(item)
    matched.sort(key=lambda item: (item.get("category", ""), item.get("master_symbol", "")))
    return {
        "items": matched[offset:offset+limit],
        "count": len(matched),
        "limit": limit,
        "offset": offset,
        "source": "Verified MT5 master catalogue",
        "broker": broker_name,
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


@app.get("/v1/market/exness/status")
def exness_market_status(authorization: str | None = Header(default=None)):
    """Owner-only diagnostic; never returns API credentials or private signing material."""
    require_admin(authorization)
    return exness_feed.status()

@app.get("/v1/market/exness/instruments")
def exness_market_instruments(
    authorization: str | None = Header(default=None),
    refresh: bool = Query(default=False)
):
    """Owner-only full account instrument catalogue from Exness Trading API."""
    require_admin(authorization)
    try:
        return exness_feed.instrument_catalogue(force_refresh=refresh)
    except ExnessAPIError as exc:
        raise HTTPException(exc.status_code, exc.detail)


@app.get("/v1/market/exness/quote")
def exness_market_quote(
    symbol: str = Query(min_length=1, max_length=40),
    authorization: str | None = Header(default=None)
):
    require_member(authorization)
    try:
        return exness_feed.quote(symbol)
    except ExnessAPIError as exc:
        raise HTTPException(exc.status_code, exc.detail)


@app.get("/v1/market/exness/candles")
def exness_market_candles(
    symbol: str = Query(min_length=1, max_length=40),
    timeframe: str = Query(default="M15", min_length=2, max_length=4),
    limit: int = Query(default=300, ge=60, le=1000),
    authorization: str | None = Header(default=None)
):
    require_member(authorization)
    try:
        return exness_feed.candles(symbol, timeframe, limit)
    except ExnessAPIError as exc:
        raise HTTPException(exc.status_code, exc.detail)

@app.get("/v1/admin/backtest/exness/candles")
def exness_backtest_candles(
    symbol: str = Query(min_length=1, max_length=40),
    timeframe: str = Query(default="M15", min_length=2, max_length=4),
    start: str = Query(min_length=20, max_length=40),
    end: str = Query(min_length=20, max_length=40),
    authorization: str | None = Header(default=None),
):
    """Owner-only closed Exness Bid candles for an isolated historical replay."""
    require_admin(authorization)
    allowed_seconds = {"M5": 300, "M15": 900, "H1": 3600, "H4": 14400}
    tf = timeframe.upper()
    if tf not in allowed_seconds:
        raise HTTPException(400, "Backtest timeframe must be M5, M15, H1 or H4.")
    try:
        start_dt = datetime.fromisoformat(start.replace("Z", "+00:00"))
        end_dt = datetime.fromisoformat(end.replace("Z", "+00:00"))
    except ValueError:
        raise HTTPException(400, "start and end must be ISO-8601 timestamps.")
    if start_dt.tzinfo is None or end_dt.tzinfo is None:
        raise HTTPException(400, "start and end must include a timezone offset.")
    start_ts, end_ts = start_dt.timestamp(), end_dt.timestamp()
    now_ts = datetime.now(timezone.utc).timestamp()
    if end_ts <= start_ts or end_ts > now_ts or end_ts - start_ts > 3 * 86400:
        raise HTTPException(400, "Backtest window must be positive, completed and no longer than 3 days.")
    try:
        market = exness_feed.candles(symbol, tf, 1000)
    except ExnessAPIError as exc:
        raise HTTPException(exc.status_code, exc.detail)
    seconds = allowed_seconds[tf]
    # Require indicator warm-up before the requested window and exclude any
    # candle that has not fully closed at request time.
    warmup_start = start_ts - 52 * seconds
    closed = [
        row for row in market.get("candles", [])
        if float(row.get("timestamp", 0)) / 1000 >= warmup_start
        and float(row.get("timestamp", 0)) / 1000 + seconds <= now_ts
        and float(row.get("timestamp", 0)) / 1000 < end_ts
    ]
    warmup = [row for row in closed if float(row.get("timestamp", 0)) / 1000 < start_ts]
    period = [row for row in closed if float(row.get("timestamp", 0)) / 1000 >= start_ts]
    if len(warmup) < 52:
        raise HTTPException(422, "Exness returned fewer than 52 closed warm-up candles; this timeframe cannot be tested reliably for the requested window.")
    return {
        "symbol": market.get("symbol", symbol.upper()),
        "timeframe": tf,
        "provider": "Exness",
        "price_basis": "Bid OHLC candles",
        "period_start": start_dt.isoformat(),
        "period_end_exclusive": end_dt.isoformat(),
        "warmup_candle_count": len(warmup),
        "period_candle_count": len(period),
        "candles": warmup + period,
        "spread_note": "Historical Ask candles and variable historical spread are not provided; apply and disclose a separate spread assumption in the replay.",
        "closed_candles_only": True,
    }

# Last in-process scanner report is private to this API instance.
EXNESS_LAST_SCAN_REPORT: dict[str, Any] | None = None

def _exness_market_session(symbol: str, now: datetime) -> str:
    """Conservative weekly-session estimate; never treats a weekday feed failure as a closure."""
    code = (symbol or "").upper()
    crypto_bases = ("BTC", "XBT", "ETH", "XRP", "SOL", "ADA", "DOGE", "LTC",
                    "BCH", "DOT", "AVAX", "LINK", "XLM", "TRX", "BNB", "TON",
                    "SHIB", "ETC", "NEAR", "ATOM", "UNI", "APT", "FIL", "ICP", "SUI")
    if any(code.startswith(base) for base in crypto_bases):
        return "OPEN_24_7"
    weekday = now.weekday()
    minute = now.hour * 60 + now.minute
    if weekday == 5 or (weekday == 6 and minute < 22 * 60) or (weekday == 4 and minute >= 22 * 60):
        return "CLOSED_WEEKEND"
    return "EXPECTED_OPEN"

def _exness_scanner_status_payload() -> dict[str, Any]:
    now = datetime.now(timezone.utc)
    symbols = tuple(x.strip().upper() for x in os.getenv(
        "DXB_SIGNAL_SYMBOLS", "EURUSD,GBPUSD,USDJPY,XAUUSD,XAGUSD,BTCUSD,ETHUSD"
    ).split(",") if x.strip())
    report = EXNESS_LAST_SCAN_REPORT or {}
    result_by_symbol: dict[str, list[dict[str, Any]]] = {}
    for row in report.get("results", []):
        if isinstance(row, dict) and row.get("symbol"):
            result_by_symbol.setdefault(str(row["symbol"]).upper(), []).append(row)
    items = []
    for symbol in symbols:
        session = exness_feed.market_session(symbol, now) if hasattr(exness_feed, "market_session") else _exness_market_session(symbol, now)
        rows = result_by_symbol.get(symbol, [])
        if any(row.get("result") == "created" for row in rows):
            state = "SIGNAL_CREATED"
        elif any(row.get("result") in ("no_candidate", "active_signal_exists") for row in rows):
            state = "SCANNING"
        elif session == "CLOSED_WEEKEND" or any(row.get("result") == "market_closed" for row in rows):
            state = "MARKET_CLOSED"
        elif any(row.get("result") in ("quote_unavailable", "skipped") for row in rows):
            state = "WAITING_FOR_LIVE_QUOTE"
        elif any(row.get("result") in ("insufficient_candles", "market_data_unavailable") for row in rows):
            state = "WAITING_FOR_CANDLES"
        else:
            state = "WAITING_FOR_LIVE_QUOTE" if not rows else "SCANNING"
        items.append({"symbol": symbol, "status": state, "session": session,
                      "accessible": state != "MARKET_CLOSED",
                      "quote_available": state not in ("MARKET_CLOSED", "WAITING_FOR_LIVE_QUOTE"),
                      "timeframes": [str(row.get("timeframe")) for row in rows if row.get("timeframe")]})
    return {"items": items, "last_scan_at": report.get("scanned_at"),
            "scanner_status": report.get("status", "waiting"),
            "checked_at": now.isoformat(),
            "session_note": "Weekend session estimate only. Weekday holidays and broker-specific closures are shown as quote/feed waiting, not confirmed market closures."}

@app.get("/v1/signals/exness-scanner-status")
def exness_scanner_status(authorization: str | None = Header(default=None)):
    require_member(authorization)
    return _exness_scanner_status_payload()

# Persistent Exness-only signal feed. The legacy /v1/signals endpoint above
# remains untouched for backward compatibility; the new clients use this route.
@app.get("/v1/signals/exness")
def exness_signals_list(
    status: str | None = Query(default=None, max_length=16),
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0, le=10000),
    authorization: str | None = Header(default=None),
):
    require_member(authorization)
    normalized = status.upper() if status else None
    try:
        items = exness_signal_engine.list_signals(normalized, limit, offset)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    except RuntimeError as exc:
        raise HTTPException(503, str(exc))
    return {"items": items, "count": len(items), "limit": limit, "offset": offset,
            "source": "DXB Exness signal engine"}


class PushDeviceRegistration(BaseModel):
    expo_push_token: str = Field(min_length=20, max_length=256)


class PushPreferencesPayload(BaseModel):
    preferences: dict[str, bool]


@app.post("/v1/mobile/push/register")
def mobile_push_register(payload: PushDeviceRegistration, authorization: str | None = Header(default=None)):
    uid = require_admin(authorization)
    try:
        return register_device(uid, payload.expo_push_token)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    except RuntimeError as exc:
        raise HTTPException(503, str(exc))


@app.get("/v1/mobile/push/preferences")
def mobile_push_preferences(authorization: str | None = Header(default=None)):
    uid = require_admin(authorization)
    try:
        return {"preferences": get_preferences(uid)}
    except RuntimeError as exc:
        raise HTTPException(503, str(exc))


@app.put("/v1/mobile/push/preferences")
def mobile_push_preferences_update(payload: PushPreferencesPayload, authorization: str | None = Header(default=None)):
    uid = require_admin(authorization)
    try:
        return {"preferences": update_preferences(uid, payload.preferences)}
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    except RuntimeError as exc:
        raise HTTPException(503, str(exc))


@app.post("/v1/mobile/push/test")
def mobile_push_test(authorization: str | None = Header(default=None)):
    uid = require_admin(authorization)
    try:
        return {"accepted": send_test_notification(uid), "simulated": True}
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    except RuntimeError as exc:
        raise HTTPException(503, str(exc))


@app.get("/v1/signals/exness/{signal_id}")
def exness_signal_detail(
    signal_id: str,
    authorization: str | None = Header(default=None),
):
    require_member(authorization)
    try:
        item = exness_signal_engine.get_signal(signal_id)
    except RuntimeError as exc:
        raise HTTPException(503, str(exc))
    if not item:
        raise HTTPException(404, "Signal not found")
    return item


@app.post("/v1/admin/signals/exness/scan")
def exness_signals_admin_scan(authorization: str | None = Header(default=None)):
    require_admin(authorization)
    global EXNESS_LAST_SCAN_REPORT
    try:
        report = exness_signal_engine.scan(exness_feed)
        EXNESS_LAST_SCAN_REPORT = report
        return report
    except RuntimeError as exc:
        raise HTTPException(503, str(exc))


_SIGNAL_WORKER_STARTED = False


def _run_exness_signal_worker():
    global EXNESS_LAST_SCAN_REPORT
    interval = max(180, min(1800, int(os.getenv("DXB_SIGNAL_SCAN_INTERVAL_SECONDS", "300"))))
    logging.warning("Exness signal worker loop entered; scan interval seconds=%s", interval)
    last_scan = 0.0
    while True:
        now = time.time()
        if now - last_scan >= interval:
            try:
                logging.warning("Exness signal scan starting")
                report = exness_signal_engine.scan(exness_feed)
                EXNESS_LAST_SCAN_REPORT = report
                logging.warning("Exness signal scan completed: %s", json.dumps(report, default=str)[:1200])
            except Exception:
                logging.exception("Exness signal background scan failed")
            last_scan = time.time()
        try:
            monitor = exness_signal_engine.monitor_active(exness_feed)
            if monitor.get("status_updates"):
                logging.info("Exness signal status updates: %s", json.dumps(monitor, default=str)[:1200])
        except Exception:
            logging.exception("Exness active-signal monitor failed")
        time.sleep(5)


@app.on_event("startup")
def start_exness_signal_worker():
    global _SIGNAL_WORKER_STARTED
    enabled_raw = os.getenv("DXB_SIGNAL_ENGINE_ENABLED", "false").strip().lower()
    enabled = enabled_raw == "true"
    logging.warning("Exness worker startup hook executed; enabled=%s", enabled)
    if _SIGNAL_WORKER_STARTED:
        logging.warning("Exness worker startup skipped; worker already marked started")
        return
    if not enabled:
        logging.warning("Exness signal engine disabled; admin scan endpoint remains available")
        return
    thread = threading.Thread(target=_run_exness_signal_worker, name="dxb-exness-signal-worker", daemon=True)
    thread.start()
    _SIGNAL_WORKER_STARTED = True
    logging.warning("Exness signal background worker thread launched")

class StrategyValidationControlUpdate(BaseModel):
    backtest_enabled: bool


def _strategy_validation_rest(path: str, method: str = "GET", payload: Any = None):
    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not SUPABASE_URL or not service_key:
        raise HTTPException(503, "Private strategy validation storage is not configured.")
    body = None if payload is None else json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        SUPABASE_URL + path, data=body,
        headers={"apikey": service_key, "Authorization": "Bearer " + service_key,
                 "Accept": "application/json", "Content-Type": "application/json",
                 "Prefer": "return=representation"},
        method=method
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as response:
            raw = response.read().decode("utf-8")
            return json.loads(raw) if raw else None
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", "replace")[:400]
        logging.error("Strategy validation storage request failed: %s", detail)
        raise HTTPException(502, "Could not read or update private strategy validation settings.")
    except Exception:
        logging.exception("Strategy validation storage unavailable")
        raise HTTPException(503, "Private strategy validation storage is unavailable.")


def _strategy_validation_row():
    query = urllib.parse.urlencode({"strategy_version": "eq.baseline-v0.1", "select": "*", "limit": "1"})
    rows = _strategy_validation_rest("/rest/v1/strategy_validation_controls?" + query)
    if rows:
        return rows[0]
    created = _strategy_validation_rest("/rest/v1/strategy_validation_controls", "POST",
                                        {"strategy_version": "baseline-v0.1"})
    if isinstance(created, list) and created:
        return created[0]
    raise HTTPException(503, "Could not initialize the strategy validation record.")


def _strategy_validation_response(row: dict[str, Any]):
    from backtest_workflow import ValidationControls, ValidationEvidence, validation_stage
    controls = ValidationControls(bool(row.get("backtest_enabled", True)), bool(row.get("retest_required", True)))
    evidence = ValidationEvidence(
        strategy_version=str(row.get("strategy_version", "")),
        backtest_passed=bool(row.get("backtest_passed", False)),
        retest_passed=bool(row.get("retest_passed", False)),
        owner_approved=bool(row.get("owner_approved", False)),
        backtest_period=row.get("backtest_period"),
        retest_period=row.get("retest_period")
    )
    return {
        "strategy_version": row.get("strategy_version"),
        "backtest_enabled": controls.backtest_enabled,
        "retest_required": controls.retest_required,
        "backtest_passed": evidence.backtest_passed,
        "retest_passed": evidence.retest_passed,
        "backtest_period": evidence.backtest_period,
        "retest_period": evidence.retest_period,
        "owner_approved": evidence.owner_approved,
        "owner_approved_at": row.get("owner_approved_at"),
        "stage": validation_stage(controls, evidence).value,
        "updated_at": row.get("updated_at")
    }


@app.get("/v1/admin/strategy-validation")
def get_strategy_validation(authorization: str | None = Header(default=None)):
    require_admin(authorization)
    return {"settings": _strategy_validation_response(_strategy_validation_row())}


@app.patch("/v1/admin/strategy-validation")
def update_strategy_validation(payload: StrategyValidationControlUpdate,
                                authorization: str | None = Header(default=None)):
    admin_id = require_admin(authorization)
    current = _strategy_validation_row()
    enabled = bool(payload.backtest_enabled)
    changed = enabled != bool(current.get("backtest_enabled", True))
    updates = {"backtest_enabled": enabled, "updated_by": admin_id,
               "updated_at": datetime.now(timezone.utc).isoformat()}
    if changed:
        updates.update({"backtest_passed": False, "retest_passed": False,
                        "backtest_period": None, "retest_period": None,
                        "owner_approved": False, "owner_approved_at": None})
    query = urllib.parse.urlencode({"strategy_version": "eq.baseline-v0.1"})
    rows = _strategy_validation_rest("/rest/v1/strategy_validation_controls?" + query, "PATCH", updates)
    if not rows:
        raise HTTPException(500, "Strategy validation settings were not saved.")
    _strategy_validation_rest("/rest/v1/admin_audit_logs", "POST", {
        "admin_id": admin_id, "action": "strategy_validation_controls_updated",
        "target_type": "strategy_validation",
        "details": {"strategy_version": "baseline-v0.1", "backtest_enabled": enabled,
                    "evidence_reset": changed}
    })
    return {"settings": _strategy_validation_response(rows[0]), "evidence_reset": changed}

def _backtest_symbol_supported(symbol: str) -> bool:
    return any(canonical_market_symbol(symbol, category) for category in ("Forex", "Metals", "Crypto"))


app.include_router(create_backtest_admin_router(require_admin, exness_feed, _backtest_symbol_supported))
