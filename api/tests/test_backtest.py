import unittest
from datetime import datetime, timezone, timedelta

from backtest import run_backtest


def sample_candles(count=120):
    start = datetime(2026, 12, 18, tzinfo=timezone.utc)
    rows = []
    price = 1.1000
    for i in range(count):
        price += 0.0002
        rows.append({
            "time": int((start + timedelta(minutes=15 * i)).timestamp()),
            "open": price - 0.0001, "high": price + 0.0002,
            "low": price - 0.0002, "close": price,
            "tick_volume": 100 + i,
        })
    return rows


class BacktestTests(unittest.TestCase):
    def test_report_identifies_experimental_ruleset_and_statistics(self):
        report = run_backtest(
            sample_candles(), "EURUSD", "M15",
            "2026-12-19T00:00:00+00:00", "2026-12-20T00:00:00+00:00",
            spread=0.0001,
        )
        self.assertEqual(report["ruleset"], "baseline-v0.1")
        self.assertEqual(report["supertrend"], {"atr_period": 20, "multiplier": 2.0})
        self.assertEqual(report["strategy_status"], "EXPERIMENTAL_BASELINE_NOT_FULL_APPROVED_STRATEGY")
        self.assertIn("trades", report)
        self.assertIn("profit_factor", report)
        self.assertIn("net_closed_r_multiple", report)
        self.assertIn("expectancy_r", report)
        self.assertGreaterEqual(report["wins"], 0)
        self.assertGreaterEqual(report["losses"], 0)

    def test_rejects_naive_dates(self):
        with self.assertRaises(ValueError):
            run_backtest(sample_candles(), "EURUSD", "M15",
                         "2026-12-19T00:00:00", "2026-12-20T00:00:00")

    def test_rejects_negative_spread(self):
        with self.assertRaises(ValueError):
            run_backtest(sample_candles(), "EURUSD", "M15",
                         "2026-12-19T00:00:00+00:00",
                         "2026-12-20T00:00:00+00:00", spread=-0.1)

    def test_rejects_duplicate_timestamps(self):
        rows = sample_candles()
        rows[1]["time"] = rows[0]["time"]
        with self.assertRaises(ValueError):
            run_backtest(rows, "EURUSD", "M15",
                         "2026-12-19T00:00:00+00:00",
                         "2026-12-20T00:00:00+00:00", spread=0.0)


if __name__ == "__main__":
    unittest.main()
