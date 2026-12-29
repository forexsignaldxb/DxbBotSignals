import unittest
from datetime import datetime, timedelta, timezone
from position_monitor import evaluate_demo_exit, validate_position_levels


def quote(bid, ask, received_at=None):
    return {"bid": bid, "ask": ask, "received_at": received_at or datetime.now(timezone.utc).isoformat()}

class DemoPositionMonitorTests(unittest.TestCase):
    def test_buy_stop_uses_bid(self):
        result = evaluate_demo_exit({"direction":"BUY","stop_loss":2300,"take_profit":2400},quote(2299.5,2300))
        self.assertEqual(result, {"reason":"STOP_LOSS","close_price":2299.5,"quote_side":"BID"})
    def test_buy_target_uses_bid(self):
        result = evaluate_demo_exit({"direction":"BUY","stop_loss":2300,"take_profit":2400},quote(2400.2,2400.5))
        self.assertEqual(result["reason"], "TAKE_PROFIT")
        self.assertEqual(result["quote_side"], "BID")
    def test_sell_stop_uses_ask(self):
        result = evaluate_demo_exit({"direction":"SELL","stop_loss":2400,"take_profit":2300},quote(2400,2400.3))
        self.assertEqual(result["reason"], "STOP_LOSS")
        self.assertEqual(result["close_price"], 2400.3)
    def test_sell_target_uses_ask(self):
        result = evaluate_demo_exit({"direction":"SELL","stop_loss":2400,"take_profit":2300},quote(2299.8,2300))
        self.assertEqual(result["reason"], "TAKE_PROFIT")
        self.assertEqual(result["quote_side"], "ASK")
    def test_bad_quote_or_unreached_level_does_not_close(self):
        pos={"direction":"BUY","stop_loss":2300,"take_profit":2400}
        self.assertIsNone(evaluate_demo_exit(pos,quote(0,0)))
        self.assertIsNone(evaluate_demo_exit(pos,quote(2350,2350.2)))
        self.assertIsNone(evaluate_demo_exit(pos,quote(2401,2399)))
    def test_stale_quote_does_not_close_position(self):
        stale = (datetime.now(timezone.utc) - timedelta(seconds=45)).isoformat()
        self.assertIsNone(evaluate_demo_exit(
            {"direction":"BUY","stop_loss":2300,"take_profit":2400},
            quote(2290,2290.2,stale),
        ))

    def test_levels_are_validated_against_direction(self):
        validate_position_levels("BUY",2350,2300,2400)
        validate_position_levels("SELL",2350,2400,2300)
        with self.assertRaises(ValueError): validate_position_levels("BUY",2350,2360,None)
        with self.assertRaises(ValueError): validate_position_levels("SELL",2350,2340,None)

if __name__ == "__main__":
    unittest.main()
