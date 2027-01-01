import unittest
from decimal import Decimal

from demo_account_rules import (
    DemoAccountRuleError, account_identifier, validate_account_creation,
    validate_reload, maximum_trade_loss, daily_loss_limit, check_account_closure,
)


class DemoAccountRulesTests(unittest.TestCase):
    def test_account_ids_are_formatted_from_external_sequence(self):
        self.assertEqual(account_identifier(7701), "AEDXB7701")
        self.assertEqual(account_identifier(7702), "AEDXB7702")

    def test_account_cap(self):
        validate_account_creation(2)
        with self.assertRaises(DemoAccountRuleError):
            validate_account_creation(3)

    def test_reload_is_a_balance_target_not_an_additive_credit(self):
        self.assertEqual(validate_reload("2000", "5000"), Decimal("5000.00"))
        with self.assertRaises(DemoAccountRuleError):
            validate_reload("2000", "5001")
        with self.assertRaises(DemoAccountRuleError):
            validate_reload("2000", "1999")

    def test_risk_limits(self):
        self.assertEqual(maximum_trade_loss("2000"), Decimal("100.00"))
        self.assertEqual(daily_loss_limit("2000"), Decimal("200.00"))

    def test_closure_requires_no_open_positions(self):
        self.assertFalse(check_account_closure(1).allowed)
        self.assertTrue(check_account_closure(0).allowed)


if __name__ == "__main__":
    unittest.main()
