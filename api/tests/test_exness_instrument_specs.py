import unittest
from datetime import datetime, timezone, timedelta
from unittest.mock import patch

from fastapi import HTTPException

from exness_instrument_specs import _valid_row, get_verified_spec, create_exness_specs_router


class ExnessInstrumentSpecTests(unittest.TestCase):
    def row(self, **overrides):
        expires = (datetime.now(timezone.utc) + timedelta(days=1)).isoformat()
        value = {
            "broker": "Exness", "symbol": "EURUSD", "verification_status": "verified",
            "position_sizing_enabled": True, "verified_at": datetime.now(timezone.utc).isoformat(),
            "verified_by": "owner-id", "source_sha256": "a" * 64, "expires_at": expires,
            "price_value_per_lot": "100000", "margin_per_lot": "100",
            "minimum_volume": "0.01", "maximum_volume": "100", "volume_step": "0.01",
        }
        value.update(overrides)
        return value

    def test_accepts_only_current_verified_exness_row(self):
        self.assertTrue(_valid_row(self.row(), "EURUSD"))

    def test_rejects_wrong_broker_symbol_or_unverified_row(self):
        self.assertFalse(_valid_row(self.row(broker="MetaQuotes Ltd."), "EURUSD"))
        self.assertFalse(_valid_row(self.row(symbol="GBPUSD"), "EURUSD"))
        self.assertFalse(_valid_row(self.row(verification_status="pending"), "EURUSD"))
        self.assertFalse(_valid_row(self.row(position_sizing_enabled=False), "EURUSD"))

    def test_rejects_expired_or_incomplete_evidence(self):
        self.assertFalse(_valid_row(self.row(expires_at=(datetime.now(timezone.utc)-timedelta(seconds=1)).isoformat()), "EURUSD"))
        self.assertFalse(_valid_row(self.row(source_sha256=None), "EURUSD"))
        self.assertFalse(_valid_row(self.row(margin_per_lot=None), "EURUSD"))

    def test_lookup_fails_closed_without_verified_row(self):
        with patch("exness_instrument_specs._private_rest", return_value=[]):
            with self.assertRaises(HTTPException) as caught:
                get_verified_spec("EURUSD")
        self.assertEqual(caught.exception.status_code, 404)

    def test_router_requires_member_and_exposes_read_only_spec_route(self):
        calls = []
        router = create_exness_specs_router(lambda authorization: calls.append(authorization) or "user-id")
        self.assertEqual({route.path for route in router.routes}, {"/v1/demo-instruments/{symbol}/specification"})
        self.assertTrue(calls == [])


if __name__ == "__main__":
    unittest.main()
