import os
import time
import logging
from dotenv import load_dotenv
import requests
import MetaTrader5 as mt5

if not load_dotenv(".env.personal"):
    load_dotenv(".env")

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(message)s"
)

BASE = os.getenv("API_BASE_URL", "https://dxbbotsignals.onrender.com").rstrip("/")
TOKEN = os.getenv("DXB_BRIDGE_TOKEN", "").strip()
SYMBOLS = [s.strip() for s in os.getenv("SYMBOLS", "EURUSD,GOLD,SILVER,BTCUSD").split(",") if s.strip()]
ACCOUNT_TYPE = os.getenv("MT5_ACCOUNT_TYPE", "Standard").strip().title()
POLL_SECONDS = max(5, int(os.getenv("POLL_SECONDS", "10")))
CANDLE_PUBLISH_SECONDS = max(5, int(os.getenv("CANDLE_PUBLISH_SECONDS", "10")))
CANDLE_BARS = max(60, min(1000, int(os.getenv("CANDLE_BARS", "300"))))
CANDLE_TIMEFRAMES = [s.strip().upper() for s in os.getenv(
    "CANDLE_TIMEFRAMES", "M1,M5,M15,M30,H1,H4,D1,W1,MN1"
).split(",") if s.strip()]
TF_MAP = {
    "M1": mt5.TIMEFRAME_M1, "M5": mt5.TIMEFRAME_M5,
    "M15": mt5.TIMEFRAME_M15, "M30": mt5.TIMEFRAME_M30,
    "H1": mt5.TIMEFRAME_H1, "H4": mt5.TIMEFRAME_H4,
    "D1": mt5.TIMEFRAME_D1, "W1": mt5.TIMEFRAME_W1,
    "MN1": mt5.TIMEFRAME_MN1,
}

def api_post(session, path, payload):
    response = session.post(
        BASE + path,
        json=payload,
        headers={"X-User-Bridge-Token": TOKEN},
        timeout=15,
    )
    response.raise_for_status()
    return response.json()

def connect_mt5():
    if mt5.initialize():
        return True
    logging.warning("MT5 initialize failed: %s", mt5.last_error())
    return False

def send_account_snapshot(session):
    account = mt5.account_info()
    if account is None:
        logging.warning("MT5 account information unavailable: %s", mt5.last_error())
        return

    positions = mt5.positions_get()
    if positions is None:
        logging.warning("Could not read MT5 positions: %s", mt5.last_error())
        return

    rows = []
    for position in positions:
        rows.append({
            "ticket": int(position.ticket),
            "symbol": str(position.symbol),
            "side": "BUY" if int(position.type) == mt5.POSITION_TYPE_BUY else "SELL",
            "volume": float(position.volume),
            "price_open": float(position.price_open),
            "profit": float(position.profit),
            "swap": float(position.swap),
            "stop_loss": float(position.sl),
            "take_profit": float(position.tp),
            "opened_at": int(position.time),
        })

    payload = {
        "account_type": ACCOUNT_TYPE,
        "balance": float(account.balance),
        "equity": float(account.equity),
        "margin": float(account.margin),
        "free_margin": float(account.margin_free),
        "currency": str(account.currency),
        "positions": rows,
    }
    result = api_post(session, "/v1/market/positions", payload)
    logging.info("Account snapshot sent: %s open position(s)", result.get("positions", 0))

def send_symbol_specs(session, symbol, broker_name):
    if not mt5.symbol_select(symbol, True):
        logging.warning("Symbol unavailable in Market Watch: %s", symbol)
        return

    info = mt5.symbol_info(symbol)
    tick = mt5.symbol_info_tick(symbol)
    if info is None or tick is None:
        logging.warning("No symbol specification or quote for %s", symbol)
        return

    payload = {
        "symbol": symbol,
        "broker": broker_name,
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
        "bid": float(getattr(tick, "bid", 0) or 0),
        "ask": float(getattr(tick, "ask", 0) or 0),
        "quote_time_msc": int(getattr(tick, "time_msc", 0) or 0),
        "account_currency": str(getattr(mt5.account_info(), "currency", "") or ""),
    }
    api_post(session, "/v1/market/specs", payload)

def send_market_candles(session, symbol, timeframe_name):
    timeframe = TF_MAP.get(timeframe_name)
    if timeframe is None:
        return False
    rates = mt5.copy_rates_from_pos(symbol, timeframe, 0, CANDLE_BARS)
    if rates is None or len(rates) < 60:
        logging.debug("Waiting for MT5 candle history: %s %s", symbol, timeframe_name)
        return False
    daily_rates = mt5.copy_rates_from_pos(symbol, mt5.TIMEFRAME_D1, 0, 10)
    if daily_rates is None or len(daily_rates) < 2:
        logging.debug("Waiting for daily MT5 history: %s", symbol)
        return False
    candles = [{
        "time": int(row["time"]), "open": float(row["open"]),
        "high": float(row["high"]), "low": float(row["low"]),
        "close": float(row["close"]), "tick_volume": float(row["tick_volume"])
    } for row in rates]
    daily_candles = [{
        "time": int(row["time"]), "open": float(row["open"]),
        "high": float(row["high"]), "low": float(row["low"]),
        "close": float(row["close"]), "tick_volume": float(row["tick_volume"])
    } for row in daily_rates]
    result = api_post(session, "/v1/market/update", {
        "symbol": symbol, "timeframe": timeframe_name,
        "candles": candles, "daily_candles": daily_candles
    })
    logging.debug("Published personal MT5 candles: %s %s (%s bars)", symbol, timeframe_name, len(candles))
    return bool(result.get("accepted"))


def main():
    if not BASE or not TOKEN:
        raise SystemExit("Set API_BASE_URL and DXB_BRIDGE_TOKEN in bridge/.env.personal")
    if ACCOUNT_TYPE not in ("Standard", "Micro"):
        raise SystemExit("MT5_ACCOUNT_TYPE must be Standard or Micro")

    session = requests.Session()
    last_candle_publish = {}
    logging.info("Starting PERSONAL DXB bridge. It sends private account snapshots and broker MT5 candles; it cannot place trades.")

    while True:
        terminal = mt5.terminal_info()
        if terminal is None or not bool(getattr(terminal, "connected", True)):
            logging.warning("MT5 terminal is disconnected; retrying initialization")
            mt5.shutdown()
            time.sleep(3)
            if not connect_mt5():
                time.sleep(5)
                continue
            terminal = mt5.terminal_info()

        account = mt5.account_info()
        if account is None:
            logging.warning("No logged-in MT5 account detected; retrying")
            mt5.shutdown()
            time.sleep(5)
            connect_mt5()
            continue

        broker_name = str(
            getattr(terminal, "company", "") or
            getattr(terminal, "name", "") or
            "MetaTrader 5 broker"
        )

        try:
            send_account_snapshot(session)
            for symbol in SYMBOLS:
                try:
                    send_symbol_specs(session, symbol, broker_name)
                except requests.RequestException as exc:
                    logging.warning("API rejected symbol data for %s: %s", symbol, exc)
                except Exception:
                    logging.exception("Could not publish symbol data for %s", symbol)

                for timeframe_name in CANDLE_TIMEFRAMES:
                    publish_key = (symbol, timeframe_name)
                    last_sent = last_candle_publish.get(publish_key, 0)
                    if time.time() - last_sent < CANDLE_PUBLISH_SECONDS:
                        continue
                    try:
                        if send_market_candles(session, symbol, timeframe_name):
                            last_candle_publish[publish_key] = time.time()
                    except requests.RequestException as exc:
                        logging.warning("Could not publish MT5 candles for %s %s: %s", symbol, timeframe_name, exc)
                    except Exception:
                        logging.exception("Unexpected candle publishing error for %s %s", symbol, timeframe_name)
        except requests.HTTPError as exc:
            status = exc.response.status_code if exc.response is not None else "unknown"
            logging.error("DXB API returned HTTP %s. Check token and account access.", status)
            if status in (401, 403):
                logging.error("Personal bridge token expired, revoked, or account not permitted. Generate a fresh token in the DXB dashboard, update DXB_BRIDGE_TOKEN in .env, then restart this bridge.")
                raise SystemExit("Personal bridge authorization is no longer valid.")
        except requests.RequestException as exc:
            logging.warning("DXB API connection problem: %s", exc)
        except Exception:
            logging.exception("Unexpected personal bridge error")

        time.sleep(POLL_SECONDS)

if __name__ == "__main__":
    try:
        if not connect_mt5():
            raise SystemExit("Open the MT5 desktop terminal, sign in, then start this bridge.")
        main()
    finally:
        mt5.shutdown()
