import os, hmac, json, time, urllib.request, urllib.parse, urllib.error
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

LATEST: dict[str, dict[str, dict[str, Any]]] = {}
ACCOUNT_SNAPSHOT: dict[str, dict[str, Any]] = {}
BROKER_SPECS: dict[str, dict[str, dict[str, Any]]] = {}
BRIDGE_LAST_SEEN: dict[str, str] = {}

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
def public_market_candles(symbol: str=Query(min_length=1,max_length=40), timeframe: str=Query(min_length=1,max_length=12)):
    """Free chart preview: candles only; no signals, indicators or account data."""
    record=LATEST.get("public", {}).get(f"{symbol.upper()}:{timeframe.upper()}")
    if not record:
        return {"symbol":symbol.upper(),"timeframe":timeframe.upper(),"candles":[],"source":"MT5 bridge"}
    candles=[]
    for row in record.get("candles",[]):
        try:
            candles.append({
                "timestamp":int(row.get("time",0)),
                "open":float(row["open"]),
                "high":float(row["high"]),
                "low":float(row["low"]),
                "close":float(row["close"]),
                "volume":float(row.get("tick_volume",0))
            })
        except (KeyError,TypeError,ValueError):
            continue
    return {"symbol":symbol.upper(),"timeframe":timeframe.upper(),"candles":candles,"source":"MT5 bridge","received_at":record.get("received_at")}



@app.get("/v1/bridge/status")
def bridge_status(authorization: str | None = Header(default=None)):
    uid = require_member(authorization)
    latest = BRIDGE_LAST_SEEN.get(uid)
    snapshot = ACCOUNT_SNAPSHOT.get(uid, {})
    return {"connected": bool(latest), "last_seen_at": latest,
            "open_positions": len(snapshot.get("positions", [])),
            "account_updated_at": snapshot.get("updated_at")}

@app.get("/v1/signals")
def signals(authorization: str | None = Header(default=None)):
    uid = require_member(authorization)
    items=[{k:v for k,v in record.items() if k!="candles"} for record in LATEST.get(uid, {}).values()]
    return {"items":items,"count":len(items)}

@app.get("/v1/market/candles")
def market_candles(symbol: str=Query(min_length=1,max_length=40),timeframe: str=Query(min_length=1,max_length=12),authorization: str | None=Header(default=None)):
    uid = require_member(authorization)
    record=LATEST.get(uid, {}).get(f"{symbol.upper()}:{timeframe.upper()}")
    if not record: return {"symbol":symbol,"timeframe":timeframe,"candles":[]}
    return {"symbol":symbol,"timeframe":timeframe,"candles":record.get("candles",[]),"received_at":record["received_at"]}


TD_API_KEY = os.getenv("TWELVE_DATA_API_KEY", "")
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
DAILY_PIVOT_CACHE: dict[str, tuple[float, dict[str, float]]] = {}

LIVE_PRICE_CACHE: dict[str, tuple[float, float]] = {}

@app.get("/v1/market/external-price")
def external_market_price(
    symbol: str=Query(min_length=1,max_length=40),
    authorization: str | None=Header(default=None)
):
    require_member(authorization)
    if not TD_API_KEY:
        raise HTTPException(503,"Live quote provider is not configured. Add TWELVE_DATA_API_KEY with the required market-data licence.")
    requested=symbol.upper()
    ticker=TD_SYMBOLS.get(requested)
    if ticker is None and len(requested)==6 and requested.isalpha():
        ticker=requested[:3]+"/"+requested[3:]
    if ticker is None and requested in TD_COMMODITIES:
        ticker=requested
    if ticker is None:
        raise HTTPException(400,"This instrument is not in the supported DXB market list.")
    cached=LIVE_PRICE_CACHE.get(ticker)
    if cached and time.time()-cached[0] < 3:
        return {"symbol":ticker,"price":cached[1],"provider":"Twelve Data","cached":True,"updated_at":datetime.now(timezone.utc).isoformat()}
    params=urllib.parse.urlencode({"symbol":ticker,"apikey":TD_API_KEY})
    request=urllib.request.Request("https://api.twelvedata.com/price?"+params,headers={"Accept":"application/json","User-Agent":"DXB-BOT-SIGNALS/1.0"})
    try:
        with urllib.request.urlopen(request,timeout=10) as response:
            payload=json.loads(response.read().decode("utf-8"))
    except Exception:
        raise HTTPException(502,"Could not retrieve the latest market quote.")
    try:
        price=float(payload["price"])
        if not price>0: raise ValueError("Invalid quote")
    except (KeyError,TypeError,ValueError):
        raise HTTPException(502,payload.get("message","No live quote returned for this instrument."))
    LIVE_PRICE_CACHE[ticker]=(time.time(),price)
    return {"symbol":ticker,"price":price,"provider":"Twelve Data","cached":False,"updated_at":datetime.now(timezone.utc).isoformat()}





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
    token=authorization.split(" ",1)[1].strip() if authorization else ""
    profile_query=urllib.parse.urlencode({"id":"eq."+uid,"select":"role","limit":"1"})
    profile_rows=supabase_get("/rest/v1/profiles?"+profile_query,token)
    if not profile_rows or profile_rows[0].get("role")!="admin":
        raise HTTPException(403,"MT5 account positions are private to the account owner. Individual member bridge connections are required for personal position syncing.")
    if not ACCOUNT_SNAPSHOT:
        raise HTTPException(404,"No MT5 account positions received yet. Connect the MT5 bridge.")
    return ACCOUNT_SNAPSHOT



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

@app.post("/v1/market/specs")
def update_broker_specs(payload: BrokerSymbolSpec, x_user_bridge_token: str | None=Header(default=None)):
    uid = resolve_bridge_user(x_user_bridge_token)
    if payload.contract_size<=0 or payload.tick_size<0 or payload.tick_value<0:
        raise HTTPException(400,"Invalid MT5 symbol specification")
    BROKER_SPECS.setdefault(uid, {})[payload.symbol.upper()]={**payload.model_dump(),"updated_at":datetime.now(timezone.utc).isoformat()}
    BRIDGE_LAST_SEEN[uid] = BROKER_SPECS[uid][payload.symbol.upper()]["updated_at"]
    return {"accepted":True,"symbol":payload.symbol.upper(),"broker":payload.broker}

@app.get("/v1/market/specs")
def get_broker_specs(
    symbol: str=Query(min_length=1,max_length=40),
    broker: str=Query(min_length=1,max_length=120),
    authorization: str | None=Header(default=None)
):
    uid = require_member(authorization)
    spec=BROKER_SPECS.get(uid, {}).get(symbol.upper())
    if not spec:
        raise HTTPException(404,"No live MT5 contract specification received yet. Connect the selected broker's MT5 bridge.")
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
    require_member(authorization)
    if not TD_API_KEY:
        raise HTTPException(503,"Independent market data is not configured yet. Admin must add TWELVE_DATA_API_KEY after obtaining the required commercial redistribution licence.")
    requested=symbol.upper()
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
    params=urllib.parse.urlencode({"symbol":ticker,"interval":interval,"outputsize":"500","format":"JSON","apikey":TD_API_KEY})
    request=urllib.request.Request("https://api.twelvedata.com/time_series?"+params,headers={"Accept":"application/json","User-Agent":"DXB-BOT-SIGNALS/1.0"})
    try:
        with urllib.request.urlopen(request,timeout=18) as response:
            payload=json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        raise HTTPException(502,"Market data provider request failed")
    except Exception:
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
    return {"symbol":ticker,"timeframe":timeframe.upper(),"provider":"Twelve Data","candles":candles,"count":len(candles),"pivot_points":pivot,"updated_at":datetime.now(timezone.utc).isoformat()}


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
