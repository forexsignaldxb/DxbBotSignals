import unittest

from backtest_workflow import (
    ValidationControls,
    ValidationEvidence,
    ValidationStage,
    may_enter_signal_review,
    validation_stage,
)


class BacktestWorkflowTests(unittest.TestCase):
    def test_backtest_switch_off_blocks_everything(self):
        controls = ValidationControls(backtest_enabled=False)
        evidence = ValidationEvidence(
            strategy_version="strategy-v1",
            backtest_passed=True,
            retest_passed=True,
            owner_approved=True,
            backtest_period="2026-01",
            retest_period="2026-02",
        )
        self.assertEqual(validation_stage(controls, evidence), ValidationStage.BLOCKED)
        self.assertFalse(may_enter_signal_review(controls, evidence))

    def test_backtest_must_pass_before_retest(self):
        result = validation_stage(
            ValidationControls(),
            ValidationEvidence(strategy_version="strategy-v1"),
        )
        self.assertEqual(result, ValidationStage.BACKTEST_REQUIRED)

    def test_retest_is_mandatory_and_must_use_separate_period(self):
        controls = ValidationControls(retest_required=True)
        same_period = ValidationEvidence(
            strategy_version="strategy-v1",
            backtest_passed=True,
            backtest_period="2026-01",
            retest_passed=True,
            retest_period="2026-01",
        )
        self.assertEqual(validation_stage(controls, same_period), ValidationStage.RETEST_REQUIRED)

    def test_owner_approval_is_required_after_both_tests(self):
        evidence = ValidationEvidence(
            strategy_version="strategy-v1",
            backtest_passed=True,
            retest_passed=True,
            backtest_period="2026-01",
            retest_period="2026-02",
        )
        self.assertEqual(
            validation_stage(ValidationControls(), evidence),
            ValidationStage.OWNER_APPROVAL_REQUIRED,
        )

    def test_passed_tests_and_owner_approval_only_allow_signal_review(self):
        evidence = ValidationEvidence(
            strategy_version="strategy-v1",
            backtest_passed=True,
            retest_passed=True,
            owner_approved=True,
            backtest_period="2026-01",
            retest_period="2026-02",
        )
        self.assertTrue(may_enter_signal_review(ValidationControls(), evidence))
        self.assertEqual(
            validation_stage(ValidationControls(), evidence),
            ValidationStage.APPROVED_FOR_SIGNAL_REVIEW,
        )


if __name__ == "__main__":
    unittest.main()
