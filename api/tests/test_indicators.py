import unittest

from indicators import analyse, sma, support_resistance


def candles(count=60, step=0.5):
    rows = []
    price = 100.0
    for _ in range(count):
        close = price + step
        rows.append({
            "open": price,
            "high": close + 0.1,
            "low": price - 0.1,
            "close": close,
            "tick_volume": 100,
        })
        price = close
    return rows


def breakout_candles(direction="BUY"):
    rows = []
    if direction == "BUY":
        closes = [100 + i * 0.18 for i in range(50)] + [109.0, 108.5, 109.0, 108.8, 112.0]
    else:
        closes = [120 - i * 0.18 for i in range(50)] + [111.0, 111.5, 111.0, 111.2, 108.0]
    previous = closes[0] - (0.18 if direction == "BUY" else -0.18)
    for i, close in enumerate(closes):
        open_price = previous
        high = max(open_price, close) + 0.2
        low = min(open_price, close) - 0.2
        if direction == "BUY" and i == 50:
            high = 111.0
        if direction == "SELL" and i == 50:
            low = 109.0
        rows.append({
            "open": open_price, "high": high, "low": low,
            "close": close, "tick_volume": 100,
        })
        previous = close
    return rows


class IndicatorTests(unittest.TestCase):
    def test_sma_returns_none_before_warmup(self):
        self.assertIsNone(sma([1, 2, 3], 5))

    def test_trend_only_is_not_enough_to_create_candidate(self):
        result = analyse(candles(), [])
        self.assertEqual(result["trend"], "UPTREND")
        self.assertEqual(result["signal"], "HOLD")
        self.assertEqual(result["entry_confirmation"]["reason"], "no_confirmed_timeframe_resistance")
        self.assertNotIn("supertrend", result)

    def test_buy_requires_bullish_close_above_confirmed_resistance(self):
        result = analyse(breakout_candles("BUY"), [])
        self.assertEqual(result["trend"], "UPTREND")
        self.assertEqual(result["signal"], "BUY_CANDIDATE")
        self.assertTrue(result["entry_confirmation"]["confirmed"])
        self.assertTrue(result["entry_confirmation"]["resistance_breakout"])
        self.assertTrue(result["entry_confirmation"]["source_timeframe_only"])

    def test_sell_requires_bearish_close_below_confirmed_support(self):
        result = analyse(breakout_candles("SELL"), [])
        self.assertEqual(result["trend"], "DOWNTREND")
        self.assertEqual(result["signal"], "SELL_CANDIDATE")
        self.assertTrue(result["entry_confirmation"]["confirmed"])
        self.assertTrue(result["entry_confirmation"]["support_breakdown"])

    def test_analysis_does_not_require_supertrend_warmup(self):
        result = analyse(candles(50), [])
        self.assertEqual(result["signal"], "HOLD")
        self.assertNotIn("supertrend", result)

    def test_support_resistance_excludes_latest_candle_from_level_discovery(self):
        rows = breakout_candles("BUY")
        levels = support_resistance(rows)
        self.assertEqual(levels["resistance"], 111.0)
        self.assertNotEqual(levels["resistance"], rows[-1]["high"])


if __name__ == "__main__":
    unittest.main()
