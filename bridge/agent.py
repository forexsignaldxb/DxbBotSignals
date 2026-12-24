import os, time, logging
from dotenv import load_dotenv
import requests
import MetaTrader5 as mt5

load_dotenv()
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
BASE = os.getenv("API_BASE_URL", "").rstrip("/")
BRIDGE_CODE = os.getenv("DXB_CENTRAL_BRIDGE_CODE", "").strip()
ALL_SYMBOLS = os.getenv("ALL_SYMBOLS", "true").strip().lower() == "true"
SYMBOL_REFRESH_SECONDS = int(os.getenv("SYMBOL_REFRESH_SECONDS", "300"))
SYMBOLS = [s.strip() for s in os.getenv("SYMBOLS", "GOLD,EURUSD").split(",") if s.strip()]
ENERGY_WORDS = ("oil", "energy", "brent", "crude", "gas", "natural gas")
CRYPTO_WORDS = ("crypto", "cryptocurrency", "bitcoin", "ethereum", "digital assets")
CRYPTO_BASES = {"BTC","XBT","ETH","XRP","SOL","ADA","DOGE","LTC","BCH","DOT","AVAX","LINK","XLM","TRX","BNB","TON","SHIB","ETC","NEAR","ATOM","UNI","APT","FIL","ICP","SUI"}
METAL_WORDS = ("metal", "gold", "silver", "platinum", "palladium")
INDEX_WORDS = ("index", "indices", "us30", "wall street", "nas100", "nasdaq", "ustec", "spx", "sp500", "s&p", "ger40", "ger30", "dax", "de40", "uk100", "ftse", "jp225", "japan225", "hk50", "china50", "aus200", "french40", "eu50", "stoxx", "swiss20")

def classify_symbol(info):
    name = str(getattr(info, "name", "") or "")
    path = str(getattr(info, "path", "") or "")
    description = str(getattr(info, "description", "") or "")
    combined = " ".join((name, path, description)).lower()
    calc_mode = getattr(info, "trade_calc_mode", None)
    stock_modes = {getattr(mt5, "SYMBOL_CALC_MODE_EXCH_STOCKS", -999),
                   getattr(mt5, "SYMBOL_CALC_MODE_EXCH_STOCKS_MOEX", -998)}
    if calc_mode in stock_modes:
        return None
    upper_name = name.upper()
    # Detect broker-listed crypto CFDs/spot pairs without treating fiat FX as crypto.
    base = str(getattr(info, "currency_base", "") or "").upper()
    quote = str(getattr(info, "currency_profit", "") or "").upper()
    crypto_pair = (base in CRYPTO_BASES and quote in {"USD","USDT","EUR","GBP","BTC","ETH"}) or any(upper_name.startswith(asset) for asset in CRYPTO_BASES)
    if any(word in combined for word in CRYPTO_WORDS) or "crypto" in path.lower() or crypto_pair:
        return "Crypto"
    # Keep only FX, metals, commodities (including energy CFDs), indices, and crypto.
    if any(word in combined for word in INDEX_WORDS):
        return "Indices"
    if any(word in combined for word in METAL_WORDS) or upper_name.startswith(("XAU","XAG","XPT","XPD")):
        return "Metals"
    if any(word in combined for word in ENERGY_WORDS) or any(word in path.lower() for word in ("commodity","commodities","agriculture")):
        return "Commodities"
    base = str(getattr(info, "currency_base", "") or "").upper()
    profit = str(getattr(info, "currency_profit", "") or "").upper()
    major_minor_currencies = {"USD", "EUR", "GBP", "JPY", "CHF", "CAD", "AUD", "NZD"}
    if base in major_minor_currencies and profit in major_minor_currencies and base != profit:
        return "Forex"
    return None


FOREX_ACTIVITY = {}

def forex_tick_volume(info, lookback_bars=288):
    """Sum recent completed M5 tick volume as a broker-relative activity proxy."""
    name = str(getattr(info, "name", "") or "")
    rates = mt5.copy_rates_from_pos(name, mt5.TIMEFRAME_M5, 1, lookback_bars)
    if rates is None or len(rates) < 12:
        return 0
    return sum(int(row["tick_volume"]) for row in rates)


def discover_symbols():
    global FOREX_ACTIVITY
    found = mt5.symbols_get()
    if found is None:
        logging.warning("Could not retrieve MT5 symbol catalogue: %s", mt5.last_error())
        return []
    candidates = []
    forex_activity = []
    for info in found:
        category = classify_symbol(info)
        name = str(getattr(info, "name", "") or "").strip()
        if category is None or not name:
            continue
        if not mt5.symbol_select(name, True):
            logging.warning("Could not enable MT5 symbol %s: %s", name, mt5.last_error())
            continue
        activity = forex_tick_volume(info) if category == "Forex" else 0
        candidates.append((name, category, activity))
        if category == "Forex" and activity > 0:
            forex_activity.append(activity)

    # Keep every eligible major/minor pair visible. Preferred means at or
    # above the median M5 tick activity across this broker's available pairs.
    forex_floor = sorted(forex_activity)[len(forex_activity) // 2] if forex_activity else 0
    FOREX_ACTIVITY = {
        name: {"tick_volume_24h": activity,
               "liquidity_preferred": bool(activity > 0 and activity >= forex_floor)}
        for name, category, activity in candidates if category == "Forex"
    }
    selected = [(name, category) for name, category, activity in candidates]
    preferred_count = sum(1 for item in FOREX_ACTIVITY.values() if item["liquidity_preferred"])
    logging.info(
        "Discovered %s eligible MT5 instruments; Forex=%s (preferred/high activity=%s; "
        "median 24h M5 tick-volume threshold=%s), plus Metals, Commodities and Indices. "
        "All eligible major/minor Forex pairs remain visible; stocks/shares excluded.",
        len(selected), len(FOREX_ACTIVITY), preferred_count, forex_floor
    )
    return selected

TF_NAMES = [s.strip().upper() for s in os.getenv("TIMEFRAMES", "M1,M5,M15,M30,H1,H4,D1,W1,MN1").split(",") if s.strip()]
BARS = int(os.getenv("BARS", "300"))
POLL = int(os.getenv("POLL_SECONDS", "15"))
HISTORICAL_CANDLE_SYNC_ENABLED = os.getenv("HISTORICAL_CANDLE_SYNC_ENABLED", "true").strip().lower() == "true"
TF_MAP = {
    "M1":mt5.TIMEFRAME_M1, "M2":mt5.TIMEFRAME_M2, "M3":mt5.TIMEFRAME_M3,
    "M4":mt5.TIMEFRAME_M4, "M5":mt5.TIMEFRAME_M5, "M6":mt5.TIMEFRAME_M6,
    "M10":mt5.TIMEFRAME_M10, "M12":mt5.TIMEFRAME_M12, "M15":mt5.TIMEFRAME_M15,
    "M20":mt5.TIMEFRAME_M20, "M30":mt5.TIMEFRAME_M30, "H1":mt5.TIMEFRAME_H1,
    "H2":mt5.TIMEFRAME_H2, "H3":mt5.TIMEFRAME_H3, "H4":mt5.TIMEFRAME_H4,
    "H6":mt5.TIMEFRAME_H6, "H8":mt5.TIMEFRAME_H8, "H12":mt5.TIMEFRAME_H12,
    "D1":mt5.TIMEFRAME_D1, "W1":mt5.TIMEFRAME_W1, "MN1":mt5.TIMEFRAME_MN1
}

def sync_catalogue(symbols, broker_name, session):
    """Send MT5 inventory plus contract identity fields for conservative master matching."""
    payload = {
        "broker": broker_name,
        "symbols": [
            {
                "symbol": name,
                "category": category,
                "description": str(getattr(mt5.symbol_info(name), "description", "") or ""),
                "path": str(getattr(mt5.symbol_info(name), "path", "") or ""),
                "currency_base": str(getattr(mt5.symbol_info(name), "currency_base", "") or ""),
                "currency_profit": str(getattr(mt5.symbol_info(name), "currency_profit", "") or ""),
                "contract_size": float(getattr(mt5.symbol_info(name), "trade_contract_size", 0) or 0),
                "tick_size": float(getattr(mt5.symbol_info(name), "trade_tick_size", 0) or 0),
            }
            for name, category in symbols
        ],
    }
    try:
        response = session.post(
            f"{BASE}/v1/central/market/catalogue-sync",
            json=payload,
            headers={"X-Central-Bridge-Code": BRIDGE_CODE},
            timeout=45,
        )
        response.raise_for_status()
        result = response.json()
        logging.info(
            "MT5 master catalogue sync: broker=%s received=%s matched=%s declined=%s",
            result.get("broker", broker_name),
            result.get("mt5_symbols_received", 0),
            result.get("matched_count", 0),
            result.get("unmatched_count", 0),
        )
        if result.get("declined_symbols"):
            logging.warning("MT5 symbols declined by master matcher: %s", result["declined_symbols"][:25])
        if result.get("ambiguous_matches"):
            logging.warning("Ambiguous MT5 master matches: %s", result["ambiguous_matches"])
        return True
    except Exception as exc:
        logging.warning("Could not synchronise MT5 master catalogue: %s", exc)
        return False


def main():
    if not BASE or not BRIDGE_CODE:
        raise SystemExit("Set API_BASE_URL and your admin DXB_CENTRAL_BRIDGE_CODE in bridge/.env")
    if not mt5.initialize():
        raise SystemExit(f"MT5 initialize failed: {mt5.last_error()}")
    terminal = mt5.terminal_info()
    account = mt5.account_info()
    # The terminal company is often MetaQuotes Ltd.; use the actual trading server
    # (for example XMGLOBALMUMT52) as the broker identity sent to the API.
    broker_name = str(getattr(account, "server", "") or getattr(terminal, "company", "") or getattr(terminal, "name", "") or "Unknown MT5 broker").strip()
    logging.info("Central DXB market feed connected to MT5 terminal: %s", terminal)
    logging.info("Central DXB broker identity: server=%s company=%s", broker_name, getattr(terminal, "company", ""))
    if not HISTORICAL_CANDLE_SYNC_ENABLED:
        logging.warning("Historical candle synchronization is DISABLED; live MT5 specs and bid/ask publishing remain enabled.")
    session = requests.Session()
    symbols = []
    last_symbol_refresh = 0
    last_candle_times = {}
    while True:
        if ALL_SYMBOLS and (not symbols or time.time() - last_symbol_refresh >= SYMBOL_REFRESH_SECONDS):
            symbols = discover_symbols()
            sync_catalogue(symbols, broker_name, session)
            last_symbol_refresh = time.time()
        elif not ALL_SYMBOLS and not symbols:
            symbols = []
            for name in SYMBOLS:
                info = mt5.symbol_info(name)
                category = classify_symbol(info) if info is not None else None
                if category is not None and mt5.symbol_select(name, True):
                    symbols.append((name, category))
        terminal_state = mt5.terminal_info()
        if terminal_state is None or not bool(getattr(terminal_state, "connected", True)):
            logging.warning("MT5 terminal connection lost; attempting to reconnect")
            mt5.shutdown()
            time.sleep(5)
            if not mt5.initialize():
                logging.warning("MT5 reconnect failed: %s", mt5.last_error())
                continue
            terminal = mt5.terminal_info()
            broker_name = str(getattr(terminal, "company", "") or getattr(terminal, "name", "") or "Unknown MT5 broker")
            logging.info("MT5 terminal reconnected: %s", terminal)
            if ALL_SYMBOLS:
                last_symbol_refresh = 0
        # Central feed only: never publish private account balances or open positions.
        for symbol, category in symbols:
            if not mt5.symbol_select(symbol, True):
                logging.warning("Symbol unavailable in MT5: %s", symbol)
                continue
            # Send the broker's actual contract/tick specifications for this symbol.
            try:
                info = mt5.symbol_info(symbol)
                if info is not None:
                    tick = mt5.symbol_info_tick(symbol)
                    spec_payload = {
                        "symbol": symbol,
                        "broker": broker_name,
                        "category": category,
                        "tick_volume_24h": int(FOREX_ACTIVITY.get(symbol, {}).get("tick_volume_24h", 0)),
                        "liquidity_preferred": bool(FOREX_ACTIVITY.get(symbol, {}).get("liquidity_preferred", False)) if category == "Forex" else False,
                        "description": str(getattr(info, "description", "") or ""),
                        "path": str(getattr(info, "path", "") or ""),
                        "contract_size": float(getattr(info, "trade_contract_size", 0) or 0),
                        "tick_size": float(getattr(info, "trade_tick_size", 0) or 0),
                        "tick_value": float(getattr(info, "trade_tick_value", 0) or 0),
                        "currency_profit": str(getattr(info, "currency_profit", "") or ""),
                        "currency_base": str(getattr(info, "currency_base", "") or ""),
                        "currency_margin": str(getattr(info, "currency_margin", "") or ""),
                        "volume_min": float(getattr(info, "volume_min", 0) or 0),
                        "volume_max": float(getattr(info, "volume_max", 0) or 0),
                        "volume_step": float(getattr(info, "volume_step", 0) or 0),
                        "point": float(getattr(info, "point", 0) or 0),
                        "bid": float(getattr(tick, "bid", 0) or 0) if tick else 0,
                        "ask": float(getattr(tick, "ask", 0) or 0) if tick else 0,
                        "quote_time_msc": int(getattr(tick, "time_msc", 0) or 0) if tick else 0,
                    }
                    spec_resp = session.post(
                        f"{BASE}/v1/central/market/specs",
                        json=spec_payload,
                        headers={"X-Central-Bridge-Code":BRIDGE_CODE}, timeout=15
                    )
                    spec_resp.raise_for_status()
                    logging.info("Updated broker contract specification for %s (%s)", symbol, broker_name)
            except Exception as exc:
                logging.warning("Could not update broker specification for %s: %s", symbol, exc)
            if HISTORICAL_CANDLE_SYNC_ENABLED:
                for tf_name in TF_NAMES:
                    timeframe = TF_MAP.get(tf_name)
                    if timeframe is None:
                        continue
                    # Upload a full history window only when the latest completed bar changes.
                    marker_key = (symbol, tf_name)
                    marker = mt5.copy_rates_from_pos(symbol, timeframe, 1, 1)
                    if marker is None or len(marker) < 1:
                        logging.warning("No completed candle marker for %s %s: %s", symbol, tf_name, mt5.last_error())
                        continue
                    newest_completed = int(marker[0]["time"])
                    if last_candle_times.get(marker_key) == newest_completed:
                        continue
                    rates = mt5.copy_rates_from_pos(symbol, timeframe, 1, BARS)
                    if rates is None or len(rates) < 60:
                        logging.warning("Insufficient history for %s %s: %s", symbol, tf_name, mt5.last_error())
                        continue
                    daily_rates = mt5.copy_rates_from_pos(symbol, mt5.TIMEFRAME_D1, 0, 10)
                    if daily_rates is None or len(daily_rates) < 2:
                        logging.warning("Insufficient D1 history for pivot calculation: %s", symbol)
                        continue
                    daily_candles = [{
                        "time": int(r["time"]), "open": float(r["open"]),
                        "high": float(r["high"]), "low": float(r["low"]),
                        "close": float(r["close"]), "tick_volume": float(r["tick_volume"])
                    } for r in daily_rates]
                    candles = []
                    for r in rates:
                        candles.append({
                            "time": int(r["time"]), "open": float(r["open"]),
                            "high": float(r["high"]), "low": float(r["low"]),
                            "close": float(r["close"]), "tick_volume": float(r["tick_volume"])
                        })
                    try:
                        resp = session.post(
                            f"{BASE}/v1/central/market/update",
                            json={"symbol":symbol, "timeframe":tf_name, "candles":candles, "daily_candles":daily_candles},
                            headers={"X-Central-Bridge-Code":BRIDGE_CODE}, timeout=20
                        )
                        resp.raise_for_status()
                        last_candle_times[marker_key] = newest_completed
                        logging.info("Updated %s %s (%s candles)", symbol, tf_name, len(candles))
                    except Exception as exc:
                        logging.error("API update failed for %s %s: %s", symbol, tf_name, exc)
            # When historical sync is disabled, contract specs (including live bid/ask ticks)
            # continue to be published above; only candle-history uploads are skipped.
        time.sleep(POLL)

if __name__ == "__main__":
    try:
        main()
    finally:
        mt5.shutdown()
