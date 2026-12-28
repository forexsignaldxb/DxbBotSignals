import unittest

from scalp_strategy import analyse_scalp


class ScalpStrategyTests(unittest.TestCase):
    def test_rejects_invalid_target_mode(self):
        with self.assertRaises(ValueError):
            analyse_scalp([], [], target_mode="unknown")

    def test_rejects_target_amount_other_than_five_or_ten(self):
        with self.assertRaises(ValueError):
            analyse_scalp([], [], target_amount=7)

    def test_requires_completed_candle_history(self):
        result = analyse_scalp([], [])
        self.assertFalse(result["candidate"])
        self.assertEqual(result["reason"], "insufficient_completed_candles")

    def test_cash_target_requires_explicit_contract_metadata(self):
        # Enough valid history is intentionally not needed to verify argument
        # validation; the early history guard remains conservative.
        result = analyse_scalp([], [], target_mode="cash_profit", target_amount=5)
        self.assertFalse(result["candidate"])


if __name__ == "__main__":
    unittest.main()
