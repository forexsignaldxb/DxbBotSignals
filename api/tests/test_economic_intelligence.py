import unittest

from economic_intelligence import _ema, _event_observations, _technical_context


class EconomicIntelligenceTests(unittest.TestCase):
    def test_ema_requires_enough_history(self):
        self.assertIsNone(_ema([1, 2, 3], 5))
        self.assertAlmostEqual(_ema([1, 2, 3, 4, 5], 3), 4.0)

    def test_technical_context_builds_levels_and_two_risk_reward_candidates(self):
        candles = []
        for i in range(90):
            close = 100 + i * 0.1
            candles.append({
                "open": close - 0.05,
                "high": close + 0.4,
                "low": close - 0.4,
                "close": close,
                "timestamp": i,
            })
        quote = {"bid": 108.8, "ask": 108.9}
        result = _technical_context(candles, quote)
        self.assertEqual(result["candles_used"], 89)
        self.assertGreater(result["levels"]["atr_14"], 0)
        self.assertIn("LONG_BREAKOUT", result["candidate_levels"])
        candidate = result["candidate_levels"]["LONG_BREAKOUT"]
        self.assertAlmostEqual(candidate["target_1"] - candidate["entry"],
                               1.3 * candidate["risk_distance"], places=6)
        self.assertEqual(candidate["risk_reward"], "1:1.3")

    def test_event_observations_do_not_invent_consensus(self):
        news = {
            "metrics": [{"key": "cpi", "actual": 3.1, "previous": 3.0, "unit": "%"}],
            "calendar": [{"title": "Consumer Price Index", "release_at": "2027-02-01T13:30:00Z"}],
            "updated_at": "2027-01-02T00:00:00Z",
        }
        result = _event_observations("CPI", news)
        self.assertIsNone(result["official_consensus_forecast"])
        self.assertEqual(result["official_observations"][0]["actual"], 3.1)
        self.assertIsNotNone(result["next_scheduled_release"])


if __name__ == "__main__":
    unittest.main()
