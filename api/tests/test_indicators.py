import unittest

from indicators import analyse, sma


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


class IndicatorTests(unittest.TestCase):
    def test_sma_returns_none_before_warmup(self):
        self.assertIsNone(sma([1, 2, 3], 5))

    def test_analysis_uses_sma_trend_without_supertrend_output(self):
        result = analyse(candles(), [])
        self.assertEqual(result["trend"], "UPTREND")
        self.assertEqual(result["signal"], "BUY_CANDIDATE")
        self.assertNotIn("supertrend", result)

    def test_analysis_does_not_require_supertrend_warmup(self):
        result = analyse(candles(50), [])
        self.assertEqual(result["signal"], "BUY_CANDIDATE")
        self.assertNotIn("supertrend", result)


if __name__ == "__main__":
    unittest.main()
