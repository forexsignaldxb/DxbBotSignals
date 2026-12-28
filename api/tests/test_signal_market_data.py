import unittest

from signal_market_data import completed_candles


def candle(timestamp, **overrides):
    row = {"timestamp": timestamp, "open": 1.1, "high": 1.2,
           "low": 1.0, "close": 1.15, "volume": 10}
    row.update(overrides)
    return row


class CompletedCandleTests(unittest.TestCase):
    def test_keeps_latest_bar_when_its_close_boundary_has_passed(self):
        now = 1_800_000_000_000
        rows = [candle(now - 900_000), candle(now - 1_800_000)]
        result = completed_candles(rows, "M15", now)
        self.assertEqual([row["timestamp"] for row in result], [now - 1_800_000, now - 900_000])

    def test_excludes_current_forming_bar(self):
        now = 1_800_000_000_000
        rows = [candle(now - 900_000), candle(now - 300_000)]
        result = completed_candles(rows, "M15", now)
        self.assertEqual([row["timestamp"] for row in result], [now - 900_000])

    def test_deduplicates_timestamps(self):
        now = 1_800_000_000_000
        rows = [candle(now - 900_000), candle(now - 900_000, close=1.16)]
        result = completed_candles(rows, "M15", now)
        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]["close"], 1.16)

    def test_drops_invalid_ohlc_and_non_finite_values(self):
        now = 1_800_000_000_000
        rows = [
            candle(now - 900_000, high=1.05),
            candle(now - 1_800_000, close=float("nan")),
            candle(now - 2_700_000),
        ]
        result = completed_candles(rows, "M15", now)
        self.assertEqual([row["timestamp"] for row in result], [now - 2_700_000])

    def test_unknown_timeframe_returns_no_data(self):
        self.assertEqual(completed_candles([candle(1_700_000_000_000)], "M1", 1_900_000_000_000), [])


if __name__ == "__main__":
    unittest.main()
