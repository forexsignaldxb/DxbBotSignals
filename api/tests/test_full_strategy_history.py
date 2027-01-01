"""Tests for isolated historical candle retrieval."""
import unittest
from datetime import datetime, timezone

from full_strategy_history import (
    HistoricalDataError,
    exness_history_fetcher,
    retrieve_historical_candles,
)


class FakeFeed:
    def __init__(self):
        self.calls = []

    def candles(self, **kwargs):
        self.calls.append(kwargs)
        return {
            "provider": "Exness",
            "symbol": kwargs["symbol"],
            "timeframe": kwargs["timeframe"],
            "price_basis": "Bid OHLC",
            "candles": [],
        }


class HistoricalRetrievalTests(unittest.TestCase):
    def setUp(self):
        self.start = datetime(2025, 1, 1, 1, tzinfo=timezone.utc)
        self.end = datetime(2025, 1, 1, 3, tzinfo=timezone.utc)
        self.now = datetime(2025, 1, 1, 4, tzinfo=timezone.utc)
        self.rows = [
            {"timestamp": "2025-01-01T00:00:00Z", "open": 1.1, "high": 1.2, "low": 1.0, "close": 1.15},
            {"timestamp": "2025-01-01T01:00:00Z", "open": 1.15, "high": 1.25, "low": 1.1, "close": 1.2},
            {"timestamp": "2025-01-01T02:00:00Z", "open": 1.2, "high": 1.3, "low": 1.15, "close": 1.25},
            {"timestamp": "2025-01-01T03:00:00Z", "open": 1.25, "high": 1.35, "low": 1.2, "close": 1.3},
        ]

    def fetcher(self, symbol, timeframe, start, end):
        return {
            "provider": "Exness",
            "symbol": symbol,
            "timeframe": timeframe,
            "price_basis": "Bid OHLC",
            "candles": self.rows,
        }

    def retrieve(self, fetcher=None, **kwargs):
        args = {
            "provider": "Exness",
            "symbol": "EURUSD",
            "timeframe": "H1",
            "start": self.start,
            "end": self.end,
            "as_of": self.now,
        }
        args.update(kwargs)
        return retrieve_historical_candles(fetcher or self.fetcher, **args)

    def test_splits_warmup_and_requested_period(self):
        result = self.retrieve()
        self.assertEqual(result["data_status"], "READY")
        self.assertEqual(result["warmup_count"], 1)
        self.assertEqual(result["period_count"], 2)
        self.assertEqual([c["timestamp"] for c in result["period_candles"]], [1735693200, 1735696800])

    def test_excludes_end_boundary_candle(self):
        result = self.retrieve()
        self.assertTrue(all(c["timestamp"] < int(self.end.timestamp()) for c in result["period_candles"]))

    def test_separates_forming_candle(self):
        result = self.retrieve(as_of=datetime(2025, 1, 1, 3, 30, tzinfo=timezone.utc))
        self.assertEqual(result["forming_count"], 1)
        self.assertEqual(result["period_count"], 2)

    def test_requires_timezone_aware_range(self):
        with self.assertRaisesRegex(HistoricalDataError, "start_timezone_required"):
            self.retrieve(start=datetime(2025, 1, 1, 1))

    def test_rejects_future_end(self):
        with self.assertRaisesRegex(HistoricalDataError, "range_end_in_future"):
            self.retrieve(end=datetime(2025, 1, 1, 5, tzinfo=timezone.utc))

    def test_rejects_provider_mismatch(self):
        def wrong(*args):
            data = self.fetcher(*args)
            data["provider"] = "Other"
            return data
        with self.assertRaisesRegex(HistoricalDataError, "provider_identity_mismatch"):
            self.retrieve(fetcher=wrong)

    def test_rejects_symbol_mismatch(self):
        def wrong(*args):
            data = self.fetcher(*args)
            data["symbol"] = "GBPUSD"
            return data
        with self.assertRaisesRegex(HistoricalDataError, "symbol_identity_mismatch"):
            self.retrieve(fetcher=wrong)

    def test_rejects_timeframe_mismatch(self):
        def wrong(*args):
            data = self.fetcher(*args)
            data["timeframe"] = "M15"
            return data
        with self.assertRaisesRegex(HistoricalDataError, "timeframe_identity_mismatch"):
            self.retrieve(fetcher=wrong)

    def test_rejects_missing_price_basis(self):
        def missing(*args):
            data = self.fetcher(*args)
            data["price_basis"] = ""
            return data
        with self.assertRaisesRegex(HistoricalDataError, "price_basis_missing"):
            self.retrieve(fetcher=missing)

    def test_rejects_provider_limit_exceeded(self):
        with self.assertRaisesRegex(HistoricalDataError, "max_candles_out_of_range"):
            self.retrieve(max_candles=1001)

    def test_no_completed_period_is_unavailable(self):
        def warmup_only(symbol, timeframe, start, end):
            data = self.fetcher(symbol, timeframe, start, end)
            data["candles"] = self.rows[:1]
            return data
        result = self.retrieve(fetcher=warmup_only)
        self.assertEqual(result["data_status"], "DATA_UNAVAILABLE")
        self.assertEqual(result["reason"], "no_completed_period_candles")
        self.assertEqual(result["warmup_count"], 1)
        self.assertEqual(result["period_count"], 0)

    def test_exness_adapter_uses_monthly_provider_alias_and_range(self):
        feed = FakeFeed()
        fetch = exness_history_fetcher(feed)
        fetch("EURUSD", "MN1", self.start, self.end)
        self.assertEqual(feed.calls[0]["timeframe"], "MN")
        self.assertEqual(feed.calls[0]["limit"], 1000)
        self.assertEqual(feed.calls[0]["start"], self.start)
        self.assertEqual(feed.calls[0]["end"], self.end)


if __name__ == "__main__":
    unittest.main()
