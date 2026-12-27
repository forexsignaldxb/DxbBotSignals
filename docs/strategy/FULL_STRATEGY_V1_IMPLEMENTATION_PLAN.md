# Full Strategy v1.0 — Implementation Readiness Plan

**Status:** Planning only. No production scanner or publication changes are authorized by this document.

## 1. Repository findings (reviewed 2026-12-27)

### Exness candle adapter
- `api/exness_market.py` defines M1, M3, M5, M10, M15, M30, H1, H2, H4, D1, W1 and monthly candles under the key `MN`.
- Historical requests are capped at 1,000 candles.
- Returned candle basis is broker Bid OHLC; the adapter does not provide historical Ask candles or a historical variable-spread series in the current implementation.
- The API exposes the authenticated Exness candle route at `/v1/market/exness/candles`.

### SiftingIO candle adapter
- `api/main.py` defines M1, M5, M15, M30, H1, H4, D1, W1 and MN1 intervals.
- The candle endpoint allows 60–1,000 candles and labels its OHLC as aggregated reference data, not broker execution prices.
- Current supported market mapping is forex, selected crypto symbols, and XAUUSD/XAGUSD only.
- Its candle endpoint is member-authenticated.

### Existing scanner
- `api/exness_signals.py` currently scans its configured execution timeframes and calls the shared `analyse()` function.
- It stores the current baseline ruleset and sends lifecycle push events from the production signal engine.
- The full strategy must not be connected to this engine during draft implementation. It must have its own pure analysis module and isolated test harness first.

## 2. Required adapter normalization

Before strategy calculations, add a provider-neutral candle contract:
- Normalize monthly aliases `MN` and `MN1` to one internal timeframe identifier.
- Normalize timestamp field names and units to UTC Unix seconds.
- Preserve provider, symbol mapping, price basis (Bid, midpoint/reference, or other), and source timestamp.
- Validate strictly increasing timestamps, duplicate absence, OHLC integrity, and required candle completeness.
- Determine candle completion using timeframe boundaries and provider timestamps; never assume the latest returned candle is closed.
- Keep raw provider payloads out of public responses and never fabricate missing candles.

## 3. Timeframe and history requirements

Required context timeframes are MN1, W1, D1 plus the selected execution timeframe. The draft proposes EMA 20/50/200 on each. A monthly EMA 200 requires at least 200 completed monthly candles plus warm-up; a 1,000-candle API cap can technically exceed this but only if the provider actually returns sufficient history for that symbol. For some symbols or newer crypto listings, the required warm-up may be unavailable.

Fail closed with `DATA_UNAVAILABLE` when any required timeframe lacks the required completed history. Do not silently shorten EMA periods or substitute a lower timeframe.

The current scanner's normal latest-candle fetch is not proof that enough history exists for the full multi-timeframe strategy. The implementation must request each required timeframe explicitly and check the returned count and candle ages.

## 4. Price-basis and backtest limitations

- Exness historical candles are Bid OHLC. BUY entries/exits and SELL exits require executable Ask/Bid assumptions; a constant spread is not equivalent to historical spread.
- SiftingIO data is explicitly reference OHLC, not the broker's executable prices.
- Do not combine a signal derived from one provider's price series with fills from another without recording and validating the basis difference.
- Historical spread, commissions, swaps/funding, session gaps, and instrument contract specifications must be represented in test reports where available. If unavailable, mark the test limitation; do not claim execution-accurate performance.
- Use conservative intrabar handling when OHLC cannot establish whether stop or target was hit first.

## 5. Safe implementation sequence

1. Keep PR #52 rulebook draft separate and unmerged until reviewed.
2. Add a provider-neutral candle normalization module with unit tests only.
3. Add a pure `full_strategy_v1_draft` analysis module that accepts normalized, completed MN1/W1/D1/execution candles and returns structured evidence plus HOLD/candidate reasons. No database writes, signal publishing, push notifications, Telegram, or broker execution.
4. Add deterministic unit tests for every indicator, swing confirmation, FVG lifecycle, pivots, score calculation, missing/stale data, and no-lookahead behavior.
5. Add a separate historical replay engine for this strategy version; do not reuse baseline results as full-strategy evidence.
6. Verify report storage and the owner-only validation workflow for this version before considering any test run.
7. Only after rule parameters and acceptance criteria are owner-approved, run a historical backtest and then a separate, non-overlapping independent retest.
8. Keep all production publication gates closed until both tests pass and the owner explicitly approves signal review.

## 6. Known blockers / decisions

- All numeric values in the rulebook remain proposed and require owner review.
- Exness uses `MN` while SiftingIO uses `MN1`; normalize aliases explicitly.
- Historical execution costs are incomplete in current candle feeds; choose an approved source or record conservative assumptions.
- The live baseline scanner currently calls shared `analyse()`; the draft strategy must not replace or alter that shared production call.
- The full strategy's allowed execution timeframe subset still requires owner confirmation.
- Validation sample size, test duration, pass thresholds, drawdown limit, and risk limits remain undefined and must not be invented.

## 7. Acceptance criteria for implementation readiness

- All calculations are deterministic and reproducible for a frozen input dataset and version.
- No indicator or pattern uses future candles or unconfirmed swing points.
- Missing/stale/invalid higher-timeframe data produces HOLD / DATA_UNAVAILABLE.
- Baseline tests and behavior remain unchanged.
- Draft strategy code cannot write live signals or trigger notification pathways.
- Unit tests prove Supertrend is not imported, calculated, or used.
- Separate backtest and retest reports identify the exact strategy version, provider, price basis, period, costs, and data limitations.
