# DXB historical backtest (experimental baseline)

This module is an **offline research tool**. It does not connect to a broker,
place orders, publish signals, write to Supabase, or enable the live scanner.

It replays the currently implemented `baseline-v0.1` candidate rules:
SMA 20/50 alignment only. Supertrend is not used. This is **not** the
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


## Backtest / retest approval gate

The isolated `api/backtest_workflow.py` module defines the validation order
used by the admin workflow:

1. **Backtest switch ON:** a strategy version must have a completed backtest.
2. **Retest required:** it must pass on a different, out-of-sample period. Reusing
   the same period is rejected.
3. **Owner approval:** both tests passing is still insufficient until the owner
   explicitly approves the strategy for signal review.

The final state is `APPROVED_FOR_SIGNAL_REVIEW`, not permission to place trades.
The module is a pure validation helper with unit tests; it does not itself
persist approval state, render dashboard switches, publish signals, or enable
the live scanner. Those integrations must be completed and verified before
this gate can control production signal delivery. Until then, keep live signal
activation disabled for any strategy awaiting validation.


## Persistent owner dashboard controls

The owner-only Admin panel reads and updates `public.strategy_validation_controls`
through the authenticated API. The table has RLS enabled and direct
`anon`/`authenticated` table privileges revoked; only the server-side
Supabase service role can access it. Changes are written to
`admin_audit_logs`.

The dashboard currently exposes the backtest master switch (default ON).
Changing that switch clears prior test evidence and owner approval. The
independent retest remains mandatory and cannot be switched off. Test results
and owner approval remain false until a future integration records genuine
backtest/retest reports; this dashboard control does not fabricate test
evidence or activate live signal delivery.


## Owner dashboard historical replay (PR #18)

The owner-only Admin panel can run and persist a historical replay using the
Exness candle adapter. Select an instrument, M5/M15/H1/H4 timeframe, test
stage (initial backtest or independent retest), timezone-local start/end and
an explicit constant spread in the instrument's price units. The browser sends
UTC ISO timestamps. The API uses completed Bid candles only, requires 52
warm-up candles, and limits each test to three days and the latest 1,000
provider candles available from the adapter.

Reports are stored privately in public.strategy_backtest_reports; the table
has RLS enabled and direct anon/authenticated grants revoked. Only the
server-side API service role reads and writes reports. The saved JSON report
contains the trade ledger and metrics: closed trades, wins/losses/breakeven,
win rate, gross profit/loss in R, profit factor, expectancy in R, net closed R,
net R including open-position mark-to-market, and maximum drawdown in R.

A retest requires a saved initial backtest and a non-overlapping historical
period. Saving either report does not mark evidence as passed. Strategy
acceptance thresholds have not yet been defined; owner review and approval
remain separate, and the final validation stage only allows signal review.
This feature does not activate the scanner, publish live signals, or place
broker orders.

Data limitations remain: Exness currently provides Bid OHLC candles rather
than historical Ask candles or variable historical spread. The spread is a
user-entered constant assumption. A three-day request can also fail if the
provider's latest 1,000 candles do not contain the selected period or the
required warm-up. This dashboard replays only experimental baseline-v0.1
(SMA20/50 alignment only), not the complete intended strategy. Supertrend is excluded from both the baseline and the planned full strategy.


## Strategy indicator change — Supertrend removed

Supertrend has been removed from the baseline candidate logic and its backtest report, and is excluded from the separate full-strategy design. The baseline now uses its SMA 20/50 trend alignment without a Supertrend confirmation. ATR(14) remains a volatility measure for stop/target sizing; it is not Supertrend and is not a direction filter. Historical reports created before this change must not be compared as if they used the updated rule definition.
