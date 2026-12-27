# Full Strategy v1.0 — Implementation Readiness Plan

**Status:** Planning only. No production scanner or publication changes are authorized by this document.

## Repository findings (reviewed 2026-12-27)

- Exness candle adapter supports M1/M3/M5/M10/M15/M30/H1/H2/H4/D1/W1 and monthly candles under key `MN`; historical requests are capped at 1,000 candles and use broker Bid OHLC.
- SiftingIO supports M1/M5/M15/M30/H1/H4/D1/W1/MN1, up to 1,000 candles, and labels its candles as aggregated reference OHLC, not broker execution prices.
- Existing `api/exness_signals.py` scanner calls shared `analyse()`, persists production signals, and sends lifecycle push events. The full strategy must remain isolated from this scanner.

## Required normalization

- Normalize monthly aliases `MN` and `MN1` to one internal timeframe identifier.
- Normalize timestamp field names and units to UTC Unix seconds.
- Preserve provider, symbol mapping, price basis (Bid, midpoint/reference, or other), and source timestamp.
- Validate strictly increasing timestamps, duplicate absence, OHLC integrity, and candle completeness.
- Determine candle completion from timeframe boundaries and provider timestamps; never assume the newest returned candle is closed.
- Fail closed; never fabricate missing candles.

## History and timeframe requirements

The draft proposes EMA 20/50/200 on MN1, W1, D1, and the selected execution timeframe. EMA 200 on monthly candles requires at least 200 completed monthly candles plus warm-up. Although the adapter limit is 1,000, a provider may not return sufficient history for every symbol. Newer crypto listings may lack the required history.

Return `DATA_UNAVAILABLE` if any required timeframe lacks sufficient completed history. Do not silently shorten EMA periods or substitute a lower timeframe. The current scanner's normal candle request is not proof that sufficient multi-timeframe history exists.

## Price-basis and backtest limitations

- Exness historical candles are Bid OHLC; BUY entries/exits and SELL exits need executable Bid/Ask assumptions. Constant spread is not historical variable spread.
- SiftingIO candles are reference OHLC, not broker execution prices.
- Do not combine a signal from one provider with fills from another without recording and validating the price-basis difference.
- Include historical spread, commissions, swaps/funding, gaps, and instrument contract specifications where available. Otherwise disclose the limitation.
- Use conservative intrabar handling when OHLC cannot establish whether stop or target was hit first.

## Live buyer/seller order-flow requirement (design only)

The research UI must keep a buyer panel on the left and a seller panel on the right visible simultaneously, fed by the same instrument/source/window and timestamp. Show source identity, event/update times, feed delay, and stale/incomplete status. A central buy/sell comparison or net imbalance is permitted only when both sides are supported by valid source data.

Data classification must be honest:
- Exchange trade prints with reliable aggressor-side classification can support actual exchange-specific aggressive buy/sell flow.
- Level 2 order-book depth is resting liquidity, not executed order flow; keep it distinct.
- Spot FX has no consolidated global tape. Provider-specific activity must be labelled as such, never as global buyer/seller volume.
- Candle/tick-volume-derived pressure is an estimate, not confirmed executions, and requires a separately documented, approved method.
- Missing or stale data must show UNAVAILABLE/incomplete; never fabricate values or compute an imbalance from one-sided data.


### Compact order-flow overlay on every applicable pair chart

- Place a small buyer-left / seller-right summary directly on each supported pair chart wherever that chart's instrument has a validated, permissioned flow source; do not create only a separate large panel.
- Keep both sides simultaneously visible with concise values and restrained green/red styling. Maintain the same source, instrument, aggregation window, and update cycle for the pair.
- Apply consistently to chart views for forex pairs, crypto pairs, XAUUSD, and XAGUSD only when their provider actually supports the relevant classification.
- Use a chart-safe position that avoids obscuring candles, price scale, crosshair details, and chart controls. On mobile, use a compact strip or small discoverable collapsible overlay.
- Include concise source and freshness status; show UNAVAILABLE/stale/incomplete when data cannot be trusted. Never substitute fabricated zeroes or an unlabelled estimate.
- Display only: no new signal triggers, scoring, alerts, market-order controls, or trade execution. Treat as a UI requirement in this draft; production chart rollout remains a separate reviewed implementation step.

This feature is a live analytical display only. It does not restore market-order functionality, execute trades, or publish signals. No numeric thresholds, weights, or strategy triggers are approved. Provider integrations and instrument coverage must be validated before implementation.

## Safe implementation sequence

1. Keep the rulebook versioned and separate.
2. Add a provider-neutral candle normalization module with unit tests.
3. Add a pure `full_strategy_v1_draft` module accepting normalized, completed MN1/W1/D1/execution candles and returning evidence plus HOLD/candidate reason codes. No database writes, publication, push, Telegram, or broker execution.
4. Add deterministic tests for indicators, confirmed swings, FVG lifecycle, pivots, scoring, missing/stale data, and no-lookahead behavior.
5. Add a separate historical replay engine; never reuse baseline results as full-strategy evidence.
6. Verify private report storage and owner-only validation controls for this version.
7. After owner approval of parameters and acceptance criteria, run a historical backtest and then a separate, non-overlapping retest.
8. Keep production publication gates closed until both tests pass and the owner explicitly approves signal review.

## Known blockers

- All numeric values in the rulebook remain proposed and require owner review.
- Exness uses `MN` while SiftingIO uses `MN1`; aliases must be normalized.
- Historical execution costs are incomplete; choose an approved source or record conservative assumptions.
- The production scanner calls shared `analyse()`; the draft strategy must not replace or alter that call.
- The allowed execution timeframe subset remains to be confirmed.
- Validation sample size, duration, pass thresholds, drawdown limit, and risk limits remain undefined and must not be invented.

## Implementation acceptance criteria

- Deterministic and reproducible calculations for a frozen dataset and version.
- No future-candle or unconfirmed-swing look-ahead.
- Missing/stale/invalid higher-timeframe data returns HOLD / DATA_UNAVAILABLE.
- Baseline behavior and tests remain unchanged.
- Draft code cannot write live signals or trigger notifications.
- Tests prove Supertrend is not imported, calculated, or used.
- Separate reports identify strategy version, provider, price basis, period, costs, and data limitations.
