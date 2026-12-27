# DXB BOT SIGNALS — Full Strategy v1.0 (Draft Rulebook)

**Status:** DRAFT — research/design only; not approved for live signals  
**Version:** `full-strategy-v1.0-draft`  
**Supertrend:** Explicitly excluded  
**Execution:** No broker order execution; signals are analytical candidates until separately approved  
**Relationship to baseline:** This is a separate ruleset. Do not replace, overwrite, or silently alter `baseline-v0.1`.

> This document is a proposed, testable specification. Values marked **PROPOSED — OWNER REVIEW REQUIRED** are design suggestions, not user-approved settings. No strategy profitability or validation is claimed.

## 1. Purpose and instrument scope

Build a rule-based, auditable signal candidate system for:
- MT5 forex currency pairs;
- crypto pairs;
- precious metals: gold and silver only.

Exclude other commodities, indices, and stocks. Instrument availability depends on the selected market-data provider and its redistribution rights. A symbol must not be scanned if reliable, permissioned price data is unavailable.

Supported execution-chart timeframes in the current project are M5, M15, H1, and H4. Higher-timeframe context uses completed D1, W1, and MN1 candles. A signal must never use an unfinished candle for a decision.

## 2. Indicator and market-structure components

All components below are calculated independently of Supertrend. Supertrend must not be imported, calculated, displayed as a strategy dependency, used as a filter, or included in scoring.

### 2.1 EMA market context

**PROPOSED — OWNER REVIEW REQUIRED:** EMA 20, EMA 50, and EMA 200 on monthly, weekly, daily, and the selected execution timeframe.

For each completed higher-timeframe candle:
- Bullish structure: close > EMA 20, EMA 20 > EMA 50, and EMA 50 > EMA 200.
- Bearish structure: close < EMA 20, EMA 20 < EMA 50, and EMA 50 < EMA 200.
- Otherwise: mixed/neutral.

Use the last fully completed candle from each higher timeframe. Do not forward-fill a value from a candle that had not closed at the signal timestamp.

**Context proposal:** D1 direction is the primary directional gate. W1 and MN1 are supporting context. A candidate may proceed when D1 agrees and at least one of W1/MN1 agrees; disagreement from the other higher timeframe is recorded as a conflict and reduces the confluence score. If D1 is neutral or conflicts with the proposed direction, return HOLD. This gate is proposed and requires owner review.

### 2.2 Moving averages on execution timeframe

Use EMA 20/50/200 as the proposed execution-chart trend and dynamic context. For a BUY, prefer price above EMA 20 and EMA 50 with EMA 20 above EMA 50. For a SELL, use the inverse. A pullback may temporarily touch or cross EMA 20; the entry candle must close back in the intended direction. EMA 200 is contextual, not a standalone entry trigger.

### 2.3 OHLC and candle confirmation

Use completed OHLC candles only. Detect, at minimum:
- bullish/bearish engulfing;
- bullish/bearish pin bar (long rejection wick);
- strong directional close / range expansion;
- break and close beyond the prior candle or confirmed swing level.

**PROPOSED — OWNER REVIEW REQUIRED:** A rejection candle's relevant wick should be at least 2 times its body; a directional confirmation candle should close in the outer 25% of its range. Define zero-body and zero-range edge cases safely. A pattern alone never creates a signal; it must occur at a qualifying location and agree with directional context.

### 2.4 Fibonacci retracements

Use the most recent confirmed impulse swing in the candidate direction, not an arbitrary rolling high/low. Calculate 23.6%, 38.2%, 50%, 61.8%, and 78.6% retracement levels.

A swing becomes confirmed only after the right-side confirmation candles have closed. **PROPOSED — OWNER REVIEW REQUIRED:** three candles on each side for swing confirmation, with a maximum 100 execution-timeframe candle search window. Until confirmation, the swing and its Fibonacci levels are unavailable. Never backdate a signal using a swing that was not yet confirmed at that time.

A pullback into the 38.2%–61.8% zone is preferred; 50% and 61.8% are recorded as individual confluences. Fibonacci proximity alone is not an entry.

### 2.5 Fair Value Gap (FVG)

Use a three-candle imbalance definition:
- Bullish FVG: candle 3 low is above candle 1 high; zone is candle 1 high to candle 3 low.
- Bearish FVG: candle 3 high is below candle 1 low; zone is candle 3 high to candle 1 low.

The third candle must be closed before the FVG is known. Record zone bounds, direction, creation time, first revisit, mitigation, and invalidation. Do not use a future candle to decide whether an earlier gap was filled. **PROPOSED — OWNER REVIEW REQUIRED:** consider a gap active until fully filled or invalidated by a completed close through its far boundary. A revisit and rejection can add confluence; an untouched gap is not an entry trigger.

### 2.6 Support and resistance

Derive horizontal levels from confirmed swing highs/lows and prior completed D1/W1/MN1 highs/lows. Merge nearby levels into zones rather than treating every tick as a separate level.

**PROPOSED — OWNER REVIEW REQUIRED:** use the same 3-left/3-right confirmed swing rule as Fibonacci; merge levels within 0.25 x ATR(14) on the execution timeframe. Record the source timeframe, number of touches, last touch, and whether the zone has been broken. Do not use future touches or future-confirmed swings in historical calculations.

### 2.7 Pivot Points Standard

Use classic Standard pivots from the previous completed period:
- P = (H + L + C) / 3
- R1 = 2P - L; S1 = 2P - H
- R2 = P + (H - L); S2 = P - (H - L)
- R3 = H + 2(P - L); S3 = L - 2(H - P)

Calculate and label daily, weekly, and monthly pivot families separately, using only the prior completed D1/W1/MN1 candle respectively. Pivot proximity is contextual confluence, not a standalone signal.

### 2.9 Live buyer/seller order-flow panel (new requirement; design only)

The strategy research interface must show both sides of live order-flow evidence simultaneously:
- **Left panel — Buyers:** buyer-initiated/aggressive buying activity and supported buy-side volume/imbalance.
- **Right panel — Sellers:** seller-initiated/aggressive selling activity and supported sell-side volume/imbalance.
- Both panels remain visible together, use the same instrument, source, aggregation window, and update timestamp, and refresh from the same live-data cycle. Show source, event time, last update time, and any feed delay/staleness.
- Show a central comparison of buy versus sell activity and net imbalance only when the source supports that calculation. Do not hide one side when the other dominates.
- This is an analytical order-flow display only. It must not create market orders, place trades, or independently publish signals.

**Data-source truth and limitations**
- Actual aggressor-side flow requires trade-level executions with reliable aggressor-side classification (or equivalent exchange-provided buyer/seller-initiated volume). A Level 2 order book is resting liquidity, not completed buying/selling; display it separately if ever supported.
- For crypto, use supported exchange trade streams and preserve the exchange/market identifier. Never imply one exchange's tape represents the entire crypto market.
- Spot FX has no single consolidated global trade tape. For forex and broker CFDs, display only the provider-specific tick/volume or trade classification that is actually supplied. Label it clearly as provider-specific activity, not global market order flow.
- Candle volume or tick volume can support an explicitly labelled estimated buy/sell pressure calculation only if the methodology is separately documented and approved. It is not confirmed buyer/seller execution volume.
- If reliable classification is unavailable, show **UNAVAILABLE** or a clearly labelled estimate; never fabricate or silently substitute data. If either side is missing/stale, visibly mark the comparison incomplete and do not calculate a misleading imbalance.
- Keep provider, instrument mapping, price basis, classification method, window, timestamp, and data quality metadata with every observation.

No thresholds, ratios, imbalance triggers, scoring weights, or signal rules are approved by this requirement. Order flow is evidence for research only until its data source, classification, calculations, and use in strategy decisions are separately validated and approved.

### 2.8 Volatility

ATR(14) may be used for volatility normalization, stop buffers, and level clustering. ATR is not a directional indicator. It must not recreate Supertrend or act as a substitute trend filter.

## 3. Proposed BUY setup

A BUY candidate is eligible only when all hard gates pass:

1. **Data gate:** sufficient, valid, time-aligned candles exist for every required timeframe; all decision candles are closed.
2. **Higher-timeframe gate:** D1 structure is bullish and at least one of W1 or MN1 is bullish (proposed; owner review required).
3. **Execution trend:** execution timeframe is not in a confirmed bearish EMA 20/50 alignment.
4. **Location:** price has pulled back into at least one objectively identified demand/support area, active bullish FVG, or the proposed Fibonacci 38.2%–61.8% retracement zone.
5. **Confirmation:** a completed bullish rejection/engulfing candle or a completed close above a defined local trigger high occurs at that location.
6. **Risk gate:** a valid structural stop can be placed and the estimated reward-to-risk meets the owner-approved minimum.
7. **No duplicate/conflict:** no existing active BUY/SELL signal for the same instrument/timeframe; no opposing candidate is active.

If any hard gate fails, output HOLD with machine-readable reason codes. Confluence points cannot override a failed hard gate.

## 4. Proposed SELL setup

Mirror the BUY rules:
1. Valid, synchronized completed candles.
2. D1 structure bearish and at least one of W1/MN1 bearish (proposed; owner review required).
3. Execution timeframe is not in confirmed bullish EMA 20/50 alignment.
4. Pullback into supply/resistance, active bearish FVG, or proposed Fibonacci retracement zone.
5. Completed bearish rejection/engulfing candle or close below a defined local trigger low.
6. Valid structural stop and owner-approved minimum reward-to-risk.
7. No active duplicate or opposing signal for the same instrument/timeframe.

Otherwise output HOLD with reason codes.

## 5. Confluence scoring (supporting evidence only)

**PROPOSED — OWNER REVIEW REQUIRED:** Use a transparent 0–10 score after all hard gates pass. Suggested components:
- D1/W1/MN1 EMA alignment: 0–2 points;
- execution EMA structure: 0–1;
- confirmed support/resistance location: 0–1;
- Fibonacci confluence: 0–1;
- active FVG confluence/rejection: 0–1;
- Standard pivot confluence: 0–1;
- qualifying OHLC confirmation: 0–2;
- relative tick-volume confirmation, where provider volume is meaningful: 0–1.

Suggested candidate threshold: 7/10. Missing data is **unknown**, not a zero-quality observation; do not silently award points or treat missing components as confirmation. Report each component, evidence timestamp, and reason. This threshold and weights are not approved and must be confirmed before implementation.

## 6. Entry, stop-loss, and take-profit proposal

- Evaluate setup only after the signal candle closes.
- Proposed entry: next execution-timeframe candle open, adjusted to executable side (BUY at Ask; SELL at Bid). Do not use the signal candle close as a fill.
- Stop-loss: beyond the confirmed structural swing that invalidates the setup, plus a volatility buffer.
- **PROPOSED — OWNER REVIEW REQUIRED:** buffer 0.2 x ATR(14); if structural stop distance is not positive, data is missing, or stop distance is unreasonably large under an owner-defined cap, reject the candidate.
- **PROPOSED — OWNER REVIEW REQUIRED:** initial target at 2R, with optional next confirmed opposing S/R or pivot used as a nearer target only if the minimum reward-to-risk is still met.
- Define R as the initial entry-to-stop distance, including the modeled spread and relevant costs. Show both price distance and R multiple.
- Never widen a stop after entry as a way to hide risk. Any break-even or trailing-stop policy must be separately specified and approved before implementation.

No position sizing or account-risk percentage is prescribed in this draft. Do not infer account balance, leverage, lot size, or risk tolerance.

## 7. Signal lifecycle and publication safety

Candidate states should be explicit: `HOLD`, `BUY_CANDIDATE`, `SELL_CANDIDATE`, then (only after separate approval) website-published signal lifecycle states such as `PUBLISHED`, `ENTRY_REACHED`, `TP`, `SL`, or `INVALIDATED`.

- The website remains the source of truth.
- Telegram, when configured, mirrors the exact website-published event; it must not generate a separate signal.
- Deduplicate lifecycle events and use safe retry handling.
- No automatic broker execution.
- The draft strategy must not feed the production scanner, public signal feed, Telegram, or mobile notifications.
- Existing baseline behavior remains separate until a deliberate, reviewed migration is authorized.

## 8. Historical testing and independent retest

Before any signal publication is considered:
1. Freeze and identify an immutable strategy version and its exact parameters.
2. Backtest with completed candles, next-bar-open entries, executable bid/ask assumptions, spread, commissions, swaps/funding where applicable, and conservative handling of intrabar ambiguity.
3. Use sufficient warm-up history for all monthly/weekly/daily and execution indicators.
4. Prevent look-ahead and survivorship/data-selection bias; document missing candles, symbol changes, and provider limitations.
5. Record per instrument and timeframe: trade ledger, closed trades, wins/losses, win rate, profit factor, expectancy, net R, maximum drawdown, gross/net P&L, costs, and open-at-end positions.
6. Run a separate, non-overlapping out-of-sample retest with the same frozen rules and no tuning on the retest period.
7. Keep backtest and retest reports separate. Any code or parameter change creates a new version and invalidates prior evidence for that changed version.
8. Apply acceptance thresholds only after the owner defines and approves them. This draft does not invent a minimum sample size, pass threshold, drawdown cap, or date range.
9. Require explicit owner approval after both test stages. Passing validation permits signal review only; it does not authorize automatic trading.

## 9. Data quality and fail-closed behavior

Return HOLD / DATA_UNAVAILABLE if:
- any required timeframe has insufficient warm-up or a missing/stale candle;
- candles are duplicated, out of order, malformed, or have invalid OHLC relationships;
- market-data timestamps cannot be aligned safely;
- the source does not provide permitted and sufficiently reliable data;
- spread/cost assumptions are missing for a test requiring them;
- required indicator values are undefined.

Store provider, symbol mapping, timezone, candle timestamps, spread/cost assumptions, and calculation version with each test. Never fill missing candles with fabricated prices.

## 10. Versioning and separation

- Current baseline remains `baseline-v0.1` and is not this draft.
- This document defines `full-strategy-v1.0-draft` only.
- Do not compare old baseline backtests as if they represented this full strategy.
- Do not activate this draft by changing a dashboard switch or merging documentation.
- Implementation, tests, backtest engine integration, retest, acceptance criteria, and owner approval are separate future gates.

## 11. Owner decisions required before implementation

The following are intentionally unresolved:
1. Approve or change EMA periods (proposed 20/50/200) and higher-timeframe alignment gate.
2. Approve swing confirmation lookback (proposed 3 left / 3 right) and 100-bar search window.
3. Approve candle-pattern thresholds (proposed wick/body 2:1 and close in outer 25%).
4. Approve S/R clustering tolerance (proposed 0.25 x ATR(14)).
5. Approve confluence weights and candidate threshold (proposed 7/10).
6. Approve stop buffer (proposed 0.2 x ATR(14)), target method (proposed 2R), and minimum reward-to-risk.
7. Define max stop distance, max simultaneous exposure, risk per trade, and any session/news filters—or explicitly choose not to use them.
8. Define validation sample-size, backtest/retest duration, minimum performance and maximum drawdown thresholds.
9. Confirm whether the full strategy should generate candidates on all M5/M15/H1/H4 timeframes or a subset.

Until these decisions are reviewed, this document is a draft specification and must not be treated as an approved trading strategy.
