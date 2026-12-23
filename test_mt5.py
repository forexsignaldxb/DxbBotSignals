"""Simple read-only test for the local MetaTrader 5 Python connection."""
import MetaTrader5 as mt5

def main():
    if not mt5.initialize():
        print("MT5 initialize failed:", mt5.last_error())
        return 1
    try:
        print("MT5 connected:", mt5.terminal_info())
        print("Account:", mt5.account_info())
        for symbol in ("GOLD","EURUSD"):
            if not mt5.symbol_select(symbol, True):
                print(f"{symbol}: unavailable", mt5.last_error())
                continue
            rates = mt5.copy_rates_from_pos(symbol, mt5.TIMEFRAME_M15, 1, 5)
            if rates is None:
                print(f"{symbol}: no completed M15 candles", mt5.last_error())
            else:
                print(f"{symbol}: received {len(rates)} completed M15 candles")
                for candle in rates[-3:]:
                    print(" ", int(candle["time"]), "O", candle["open"], "H", candle["high"],
                          "L", candle["low"], "C", candle["close"])
        print("Read-only test complete. No orders were sent.")
        return 0
    finally:
        mt5.shutdown()

if __name__ == "__main__":
    raise SystemExit(main())
