# Experimental Scalp Rejection v1

This module is a **separate, opt-in strategy specification and pure candidate calculator**. It does not alter baseline signals, submit broker orders, or publish Telegram notifications.

## Entry logic
- Analyse completed Exness M5 candles; ignore the currently forming candle.
- Derive swing support/resistance from confirmed two-bars-left/two-bars-right pivots.
- Require price to test the nearest level and close back away from it.
- Require a rejection wick of at least 35% of the candle range.
- Require RSI(14) to turn in the rejection direction.
- Use H1 EMA(9)/SMA(9) context to reject entries directly against a strong H1 trend.
- Stop goes beyond the tested level with an ATR(14) buffer.

## Targets
- `price_move`: target amount is an absolute quoted-price movement of 5 or 10. This is not a universal setting: a $5 move has a very different meaning on XAUUSD, BTCUSD, and FX pairs.
- `cash_profit`: target amount is account-currency profit of 5 or 10. Requires explicit lot size and broker contract size. No contract size or lot assumptions are made.
- A candidate is rejected if the selected target cannot achieve at least 1:1.5 reward/risk. The target is not silently widened.

## Safety / scope
- Experimental candidate only. No 90%/95% accuracy claim.
- No automatic execution.
- No live worker, persistent signal insertion, UI exposure, or notifications are enabled by this module alone.
- Integration requires instrument-specific contract metadata and a separate scalp signal lifecycle/namespace so baseline signals remain unchanged.
