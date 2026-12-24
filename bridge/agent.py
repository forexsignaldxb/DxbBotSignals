import os, time, logging
from dotenv import load_dotenv
import requests
import MetaTrader5 as mt5

load_dotenv()
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
BASE = os.getenv("API_BASE_URL", "").rstrip("/")
TOKEN = os.getenv("DXB_CENTRAL_BRIDGE_TOKEN", "")
SYMBOLS = [s.strip() for s in os.getenv("SYMBOLS", "GOLD,EURUSD").split(",") if s.strip()]
TF_NAMES = [s.strip().upper() for s in os.getenv("TIMEFRAMES", "M1,M2,M3,M4,M5,M6,M10,M12,M15,M20,M30,H1,H2,H3,H4,H6,H8,H12,D1,W1,MN1").split(",") if s.strip()]
BARS = int(os.getenv("BARS", "300"))
POLL = int(os.getenv("POLL_SECONDS", "15"))
TF_MAP = {
    "M1":mt5.TIMEFRAME_M1, "M2":mt5.TIMEFRAME_M2, "M3":mt5.TIMEFRAME_M3,
    "M4":mt5.TIMEFRAME_M4, "M5":mt5.TIMEFRAME_M5, "M6":mt5.TIMEFRAME_M6,
    "M10":mt5.TIMEFRAME_M10, "M12":mt5.TIMEFRAME_M12, "M15":mt5.TIMEFRAME_M15,
    "M20":mt5.TIMEFRAME_M20, "M30":mt5.TIMEFRAME_M30, "H1":mt5.TIMEFRAME_H1,
    "H2":mt5.TIMEFRAME_H2, "H3":mt5.TIMEFRAME_H3, "H4":mt5.TIMEFRAME_H4,
    "H6":mt5.TIMEFRAME_H6, "H8":mt5.TIMEFRAME_H8, "H12":mt5.TIMEFRAME_H12,
    "D1":mt5.TIMEFRAME_D1, "W1":mt5.TIMEFRAME_W1, "MN1":mt5.TIMEFRAME_MN1
}

def main():
    if not BASE or not TOKEN:
        raise SystemExit("Set API_BASE_URL and your admin DXB_CENTRAL_BRIDGE_TOKEN in bridge/.env")
    if not mt5.initialize():
        raise SystemExit(f"MT5 initialize failed: {mt5.last_error()}")
    terminal = mt5.terminal_info()
    broker_name = str(getattr(terminal, "company", "") or getattr(terminal, "name", "") or "Unknown MT5 broker")
    logging.info("Central DXB market feed connected to MT5 terminal: %s", terminal)
    session = requests.Session()
    while True:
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
        # Central feed only: never publish private account balances or open positions.
        for symbol in SYMBOLS:
            if not mt5.symbol_select(symbol, True):
                logging.warning("Symbol unavailable in Market Watch: %s", symbol)
                continue
            # Send the broker's actual contract/tick specifications for this symbol.
            try:
                info = mt5.symbol_info(symbol)
                if info is not None:
                    tick = mt5.symbol_info_tick(symbol)
                    spec_payload = {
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
                        "bid": float(getattr(tick, "bid", 0) or 0) if tick else 0,
                        "ask": float(getattr(tick, "ask", 0) or 0) if tick else 0,
                        "quote_time_msc": int(getattr(tick, "time_msc", 0) or 0) if tick else 0,
                    }
                    spec_resp = session.post(
                        f"{BASE}/v1/central/market/specs",
                        json=spec_payload,
                        headers={"X-Central-Bridge-Token":TOKEN}, timeout=15
                    )
                    spec_resp.raise_for_status()
                    logging.info("Updated broker contract specification for %s (%s)", symbol, broker_name)
            except Exception as exc:
                logging.warning("Could not update broker specification for %s: %s", symbol, exc)
            for tf_name in TF_NAMES:
                timeframe = TF_MAP.get(tf_name)
                if timeframe is None:
                    continue
                # Start at position 1 to exclude the currently forming candle.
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
                        headers={"X-Central-Bridge-Token":TOKEN}, timeout=20
                    )
                    resp.raise_for_status()
                    logging.info("Updated %s %s", symbol, tf_name)
                except Exception as exc:
                    logging.error("API update failed for %s %s: %s", symbol, tf_name, exc)
        time.sleep(POLL)

if __name__ == "__main__":
    try:
        main()
    finally:
        mt5.shutdown()
