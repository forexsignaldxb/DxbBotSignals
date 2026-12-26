"""Owner-admin strategy validation gate.

This module is deliberately independent from the live scanner. It describes
whether a strategy version has completed a backtest, a separate out-of-sample
retest, and explicit owner approval. It never publishes signals or places
orders. Persistence and authenticated dashboard controls are supplied by the
API/dashboard layer; callers must not treat this in-memory value as durable.
"""
from __future__ import annotations

from dataclasses import dataclass
from enum import Enum


class ValidationStage(str, Enum):
    BLOCKED = "BLOCKED"
    BACKTEST_REQUIRED = "BACKTEST_REQUIRED"
    RETEST_REQUIRED = "RETEST_REQUIRED"
    OWNER_APPROVAL_REQUIRED = "OWNER_APPROVAL_REQUIRED"
    APPROVED_FOR_SIGNAL_REVIEW = "APPROVED_FOR_SIGNAL_REVIEW"


@dataclass(frozen=True)
class ValidationControls:
    backtest_enabled: bool = True
    retest_required: bool = True


@dataclass(frozen=True)
class ValidationEvidence:
    strategy_version: str
    backtest_passed: bool = False
    retest_passed: bool = False
    owner_approved: bool = False
    backtest_period: str | None = None
    retest_period: str | None = None


def validation_stage(
    controls: ValidationControls,
    evidence: ValidationEvidence,
) -> ValidationStage:
    """Return the next required gate; passing a gate never enables execution."""
    if not controls.backtest_enabled:
        return ValidationStage.BLOCKED
    if not evidence.strategy_version.strip():
        return ValidationStage.BLOCKED
    if not evidence.backtest_passed or not evidence.backtest_period:
        return ValidationStage.BACKTEST_REQUIRED
    if controls.retest_required:
        if (
            not evidence.retest_passed
            or not evidence.retest_period
            or evidence.retest_period == evidence.backtest_period
        ):
            return ValidationStage.RETEST_REQUIRED
    if not evidence.owner_approved:
        return ValidationStage.OWNER_APPROVAL_REQUIRED
    return ValidationStage.APPROVED_FOR_SIGNAL_REVIEW


def may_enter_signal_review(
    controls: ValidationControls,
    evidence: ValidationEvidence,
) -> bool:
    """Signal-review eligibility only; this is not permission to trade."""
    return validation_stage(controls, evidence) is ValidationStage.APPROVED_FOR_SIGNAL_REVIEW
