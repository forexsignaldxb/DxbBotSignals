import unittest
from decimal import Decimal

from demo_order_calculator import (
    DemoOrderCalculationError, TrustedInstrumentSpec, calculate_demo_order_preview,
)


class DemoOrderCalculatorTests(unittest.TestCase):
    def setUp(self):
        self.spec = TrustedInstrumentSpec(
            symbol="EURUSD", price_value_per_lot=Decimal("100000"),
            margin_per_lot=Decimal("100"), min_volume=Decimal("0.01"),
            max_volume=Decimal("100"), volume_step=Decimal("0.01"),
            version="exness-spec-2027-01-02", verified=True,
        )

    def preview(self, **overrides):
        values = dict(symbol="EURUSD", direction="BUY", entry="1.1000",
                      stop_loss="1.0990", take_profit="1.1013",
                      account_equity="2000", free_margin="500", spec=self.spec)
        values.update(overrides)
        return calculate_demo_order_preview(**values)

    def test_sizes_down_to_step_within_five_percent_budget(self):
        result = self.preview()
        self.assertEqual(result.volume, Decimal("1.00"))
        self.assertEqual(result.estimated_stop_loss, Decimal("100.00"))
        self.assertEqual(result.margin_required, Decimal("100.00"))
        self.assertEqual(result.risk_reward, Decimal("1.3"))

    def test_rejects_unverified_or_mismatched_specification(self):
        with self.assertRaises(DemoOrderCalculationError):
            self.preview(spec=TrustedInstrumentSpec(**{**self.spec.__dict__, "verified": False}))
        with self.assertRaises(DemoOrderCalculationError):
            self.preview(symbol="GBPUSD")

    def test_rejects_wrong_stop_loss_side_and_take_profit(self):
        with self.assertRaises(DemoOrderCalculationError):
            self.preview(stop_loss="1.1010")
        with self.assertRaises(DemoOrderCalculationError):
            self.preview(take_profit="1.1010")

    def test_rejects_minimum_lot_over_risk_budget(self):
        with self.assertRaises(DemoOrderCalculationError):
            self.preview(stop_loss="0.8000")

    def test_rejects_insufficient_margin(self):
        with self.assertRaises(DemoOrderCalculationError):
            self.preview(free_margin="99")

    def test_rejects_client_attempt_to_raise_risk_cap(self):
        with self.assertRaises(DemoOrderCalculationError):
            self.preview(max_risk_percent=Decimal("5.01"))

    def test_rejects_invalid_volume_spec(self):
        bad = TrustedInstrumentSpec(**{**self.spec.__dict__, "volume_step": Decimal("0")})
        with self.assertRaises(DemoOrderCalculationError):
            self.preview(spec=bad)

    def test_accepts_manual_volume_only_when_within_risk_budget(self):
        result = self.preview(requested_volume="0.50")
        self.assertEqual(result.volume, Decimal("0.50"))
        self.assertEqual(result.estimated_stop_loss, Decimal("50.00"))

    def test_rejects_manual_volume_outside_broker_steps_or_risk(self):
        with self.assertRaises(DemoOrderCalculationError):
            self.preview(requested_volume="0.505")
        with self.assertRaises(DemoOrderCalculationError):
            self.preview(requested_volume="1.01")


if __name__ == "__main__":
    unittest.main()
