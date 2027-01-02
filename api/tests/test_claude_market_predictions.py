import unittest
from claude_market_predictions import _features, SCENARIOS, SECONDS

class ClaudeMarketPredictionTests(unittest.TestCase):
    def test_feature_calculation(self):
        rows=[]
        for i in range(80):
            close=100+i*0.25
            rows.append({"timestamp":1800000000000+i*900000,"open":close-0.1,"high":close+0.4,"low":close-0.4,"close":close})
        result=_features(rows,"M15")
        self.assertEqual(result["closed_candles"],80)
        self.assertEqual(result["trend_alignment"],"BULLISH")
        self.assertGreater(result["ema_9"],result["ema_21"])
    def test_scenario_set(self):
        self.assertEqual(len(SCENARIOS),8)
        self.assertIn("no_trade",SCENARIOS)
        self.assertEqual(SECONDS["H1"],3600)

if __name__=="__main__": unittest.main()
