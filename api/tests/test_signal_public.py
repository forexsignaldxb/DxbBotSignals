import unittest

from signal_public import public_signal_payload


class PublicSignalPayloadTests(unittest.TestCase):
    def test_keeps_published_trade_details(self):
        signal = {
            "id": "signal-1",
            "symbol": "XAUUSD",
            "direction": "BUY",
            "timeframe": "M15",
            "entry_price": 2650.0,
            "stop_loss": 2640.0,
            "take_profit": 2680.0,
            "status": "ACTIVE",
            "market_data_source": "Exness",
            "created_at": "2026-12-29T00:00:00Z",
        }
        result = public_signal_payload(signal)
        self.assertEqual(result["symbol"], "XAUUSD")
        self.assertEqual(result["direction"], "BUY")
        self.assertEqual(result["entry_price"], 2650.0)
        self.assertEqual(result["market_data_source"], "Exness")

    def test_removes_strategy_and_indicator_internals(self):
        signal = {
            "id": "signal-2",
            "symbol": "EURUSD",
            "analysis": {"ema9": 1.1, "sma9": 1.09, "atr14": 0.01},
            "ruleset": "baseline-v0.3",
            "indicator_settings": {"ema_period": 9},
            "strategy_config": {"entry_filter": "internal"},
            "debug": {"condition_trace": ["private"]},
        }
        result = public_signal_payload(signal)
        self.assertEqual(set(result), {"id", "symbol"})
        self.assertNotIn("analysis", result)
        self.assertNotIn("ruleset", result)
        self.assertNotIn("indicator_settings", result)
        self.assertNotIn("strategy_config", result)
        self.assertNotIn("debug", result)

    def test_non_dict_input_returns_empty_payload(self):
        self.assertEqual(public_signal_payload(None), {})


if __name__ == "__main__":
    unittest.main()
