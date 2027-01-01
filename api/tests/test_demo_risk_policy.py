import unittest
from decimal import Decimal

from demo_risk_policy import DemoRiskError, evaluate_demo_order_risk


class DemoRiskPolicyTests(unittest.TestCase):
    def evaluate(self, **overrides):
        values = {
            "account_equity": "2000",
            "day_open_equity": "2000",
            "current_daily_loss": "0",
            "estimated_stop_loss": "100",
            "margin_required": "50",
            "free_margin": "500",
        }
        values.update(overrides)
        return evaluate_demo_order_risk(**values)

    def test_accepts_order_at_five_percent_trade_risk_with_sufficient_margin(self):
        result = self.evaluate()
        self.assertTrue(result.allowed)
        self.assertEqual(result.max_trade_loss, Decimal("100.00"))
        self.assertEqual(result.daily_loss_limit, Decimal("200.00"))

    def test_rejects_trade_risk_above_five_percent(self):
        result = self.evaluate(estimated_stop_loss="100.01")
        self.assertFalse(result.allowed)
        self.assertIn("5%", result.reason)

    def test_rejects_order_when_daily_loss_limit_is_reached(self):
        result = self.evaluate(current_daily_loss="200")
        self.assertFalse(result.allowed)
        self.assertIn("Daily loss limit", result.reason)

    def test_rejects_insufficient_free_margin(self):
        result = self.evaluate(margin_required="500.01", free_margin="500")
        self.assertFalse(result.allowed)
        self.assertIn("free margin", result.reason)

    def test_requires_positive_stop_loss_risk(self):
        result = self.evaluate(estimated_stop_loss="0")
        self.assertFalse(result.allowed)

    def test_rejects_invalid_or_non_finite_account_inputs(self):
        for value in ("-1", "NaN", "Infinity", "not-a-number"):
            with self.subTest(value=value):
                with self.assertRaises(DemoRiskError):
                    self.evaluate(account_equity=value)


if __name__ == "__main__":
    unittest.main()
