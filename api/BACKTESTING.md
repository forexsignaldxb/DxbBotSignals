# DXB historical backtest (experimental baseline)

This module is an **offline research tool**. It does not connect to a broker,
place orders, publish signals, write to Supabase, or enable the live scanner.

It replays the currently implemented `baseline-v0.1` candidate rules:
SMA 20/50 alignment plus Supertrend ATR 20 / factor 2.0. This is **not** the
complete approved strategy (monthly/weekly/daily EMA context, full pivot
families, confirmed swing S/R, Fibonacci swing validation, FVG, liquidity,
OHLC pattern rules, and final score/entry gates are not all implemented).

## Input

Export historical candles to CSV with these columns:

```csv
timestamp,open,high,low,close,volume
2026-12-18T00:00:00Z,1.1000,1.1010,1.0990,1.1005,123
```

Use timezone-aware ISO-8601 timestamps or Unix seconds/milliseconds. Include
at least 50 warm-up candles before the requested test window. Use one CSV per
instrument/timeframe. The `volume` field is broker tick volume when that is
what the source provides.

## Run from the api directory

```bash
python backtest.py candles.csv --symbol EURUSD --timeframe M15 \
  --start 2026-12-19T00:00:00+04:00 \
  --end 2026-12-26T00:00:00+04:00 \
  --spread 0.00010 --output eurusd-m15-backtest.json
```

The end timestamp is exclusive. For 19–25 December Dubai time, use the
exclusive end 26 December at 00:00 +04:00.

## Execution assumptions

- Signal evaluated only after a completed candle.
- Entry at the next candle open.
- BUY entry is Ask (Bid open + supplied full spread); BUY exits use Bid.
- SELL entry is Bid; SELL exits use Ask (Bid OHLC + supplied full spread).
- Current live baseline stop/target distances: 1.5 x ATR(14) and 3 x ATR(14).
- If SL and TP are both touched in one OHLC candle, SL is assumed first.
- A trade still open at the end is marked to market and separately labelled.
- The spread is constant and user-supplied because the current Exness adapter
  supplies Bid candles, not historical Ask candles or historical spread.

A zero spread is allowed for tests only; it is not a realistic cost model.
The report includes explicit warnings and an individual trade ledger.
