import unittest
from datetime import datetime, timezone

from exness_signals import ExnessSignalEngine, _parse_quote_time


class ExnessSignalEngineTests(unittest.TestCase):
    def setUp(self):
        self.engine = ExnessSignalEngine()
        self.requests = []
        self.engine._request = lambda path, method="GET", payload=None, prefer=None: self.requests.append(
            {"path": path, "method": method, "payload": payload, "prefer": prefer}
        )

    def test_quote_time_parses_iso_timestamp(self):
        value = "2026-12-26T10:00:00+00:00"
        self.assertEqual(_parse_quote_time(value), datetime(2026, 12, 26, 10, 0, tzinfo=timezone.utc).timestamp())

    def test_quote_time_parses_epoch_milliseconds(self):
        self.assertEqual(_parse_quote_time(1_800_000_000_000), 1_800_000_000)

    def test_market_categories_are_limited_to_supported_markets(self):
        self.assertEqual(self.engine._market_category("EURUSD"), "Forex")
        self.assertEqual(self.engine._market_category("XAUUSD"), "Precious Metals")
        self.assertEqual(self.engine._market_category("BTCUSDT"), "Crypto")

    def test_buy_signal_uses_bid_to_close_at_take_profit(self):
        signal = {"id": "signal-1", "direction": "BUY", "stop_loss": 1.09, "take_profit": 1.12}
        status = self.engine._update_status(signal, {"bid": 1.121, "ask": 1.122})
        self.assertEqual(status, "TP_HIT")
        self.assertEqual(self.requests[0]["payload"]["status"], "TP_HIT")

    def test_buy_signal_uses_bid_to_close_at_stop_loss(self):
        signal = {"id": "signal-2", "direction": "BUY", "stop_loss": 1.09, "take_profit": 1.12}
        status = self.engine._update_status(signal, {"bid": 1.089, "ask": 1.090})
        self.assertEqual(status, "SL_HIT")

    def test_sell_signal_uses_ask_to_close_at_take_profit(self):
        signal = {"id": "signal-3", "direction": "SELL", "stop_loss": 1.11, "take_profit": 1.08}
        status = self.engine._update_status(signal, {"bid": 1.079, "ask": 1.080})
        self.assertEqual(status, "TP_HIT")

    def test_sell_signal_uses_ask_to_close_at_stop_loss(self):
        signal = {"id": "signal-4", "direction": "SELL", "stop_loss": 1.11, "take_profit": 1.08}
        status = self.engine._update_status(signal, {"bid": 1.109, "ask": 1.111})
        self.assertEqual(status, "SL_HIT")

    def test_stop_loss_wins_if_quote_gaps_across_both_levels(self):
        signal = {"id": "signal-5", "direction": "BUY", "stop_loss": 1.09, "take_profit": 1.12}
        status = self.engine._update_status(signal, {"bid": 1.08, "ask": 1.13})
        self.assertEqual(status, "SL_HIT")

    def test_no_status_change_when_levels_not_reached(self):
        signal = {"id": "signal-6", "direction": "BUY", "stop_loss": 1.09, "take_profit": 1.12}
        status = self.engine._update_status(signal, {"bid": 1.10, "ask": 1.101})
        self.assertIsNone(status)
        self.assertEqual(self.requests, [])


if __name__ == "__main__":
    unittest.main()
