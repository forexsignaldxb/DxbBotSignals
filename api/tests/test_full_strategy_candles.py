"""Unit tests for provider-neutral candle normalization."""
import unittest
from datetime import datetime, timezone

from full_strategy_candles import (
    CandleDataError,
    normalize_candles,
    normalize_timeframe,
)


class CandleNormalizationTests(unittest.TestCase):
    def setUp(self):
        self.rows = [
            {"timestamp": 1735689600000, "open": 1.1, "high": 1.2, "low": 1.0, "close": 1.15, "volume": 12},
            {"timestamp": 1735693200, "open": 1.15, "high": 1.25, "low": 1.1, "close": 1.2},
        ]

    def normalize(self, rows=None, **kwargs):
        args = {
            "provider": "ExampleFeed",
            "symbol": "eurusd",
            "timeframe": "H1",
            "price_basis": "bid_ohlc",
            "as_of": "2025-01-01T02:00:00Z",
        }
        args.update(kwargs)
        return normalize_candles(self.rows if rows is None else rows, **args)

    def test_monthly_aliases_normalize(self):
        self.assertEqual(normalize_timeframe("MN"), "MN1")
        self.assertEqual(normalize_timeframe("mn1"), "MN1")

    def test_millisecond_and_second_timestamps_become_utc_seconds(self):
        result = self.normalize()
        self.assertEqual([c["timestamp"] for c in result["candles"]], [1735689600, 1735693200])
        self.assertEqual(result["candles"][0]["volume"], 12.0)

    def test_latest_unfinished_candle_is_separated(self):
        result = self.normalize(as_of="2025-01-01T01:30:00Z")
        self.assertEqual(len(result["candles"]), 1)
        self.assertEqual(len(result["forming_candles"]), 1)
        self.assertFalse(result["forming_candles"][0]["is_complete"])

    def test_monthly_boundary_uses_calendar_month(self):
        row = [{"timestamp": "2025-01-01T00:00:00Z", "open": 10, "high": 12, "low": 9, "close": 11}]
        result = self.normalize(row, timeframe="MN", as_of="2025-02-01T00:00:00Z")
        self.assertEqual(len(result["candles"]), 1)
        self.assertEqual(result["candles"][0]["timeframe"], "MN1")

    def test_rejects_duplicate_or_out_of_order_timestamps(self):
        with self.assertRaisesRegex(CandleDataError, "timestamps_not_strictly_increasing"):
            self.normalize([self.rows[0], self.rows[0]])

    def test_rejects_invalid_ohlc_relationship(self):
        bad = [{"timestamp": 1735689600, "open": 1.1, "high": 1.0, "low": 0.9, "close": 1.05}]
        with self.assertRaisesRegex(CandleDataError, "ohlc_relationship_invalid"):
            self.normalize(bad)

    def test_rejects_naive_iso_timestamp(self):
        bad = [{"timestamp": "2025-01-01T00:00:00", "open": 1, "high": 2, "low": 0.5, "close": 1.5}]
        with self.assertRaisesRegex(CandleDataError, "timestamp_timezone_missing"):
            self.normalize(bad)

    def test_no_closed_candles_fails_closed(self):
        result = self.normalize(as_of="2024-12-31T23:59:59Z")
        self.assertEqual(result["data_status"], "DATA_UNAVAILABLE")
        self.assertEqual(result["reason"], "no_completed_candles")

    def test_price_basis_is_mandatory(self):
        with self.assertRaisesRegex(CandleDataError, "price_basis_missing"):
            self.normalize(price_basis="")

    def test_unknown_timeframe_is_rejected(self):
        with self.assertRaisesRegex(CandleDataError, "timeframe_unsupported"):
            self.normalize(timeframe="Q1")


if __name__ == "__main__":
    unittest.main()
