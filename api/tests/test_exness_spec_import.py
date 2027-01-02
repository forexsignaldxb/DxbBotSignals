import unittest
from unittest.mock import Mock, patch

from fastapi import HTTPException

from exness_market import ExnessMarketFeed
from exness_instrument_specs import (
    ExnessSpecImportRequest, _pending_spec_candidate, create_exness_specs_admin_router,
)


class ExnessPendingSpecImportTests(unittest.TestCase):
    def test_candidate_preserves_broker_fields_but_never_enables_sizing(self):
        raw = {
            "instrument": "EURUSD", "contract_size": "100000", "point_digits": 5,
            "volume_min": "0.01", "volume_max": "200", "volume_step": "0.01",
            "margin_currency": "EUR", "calc_mode": "forex", "margin_percent": "1",
        }
        row = _pending_spec_candidate("EURUSD", raw)
        self.assertEqual(row["contract_size"], "100000")
        self.assertEqual(row["tick_size"], "0.00001")
        self.assertEqual(row["minimum_volume"], "0.01")
        self.assertEqual(row["maximum_volume"], "200")
        self.assertEqual(row["volume_step"], "0.01")
        self.assertEqual(row["verification_status"], "pending")
        self.assertFalse(row["position_sizing_enabled"])
        self.assertIsNone(row["price_value_per_lot"])
        self.assertIsNone(row["margin_per_lot"])
        self.assertEqual(len(row["source_sha256"]), 64)

    def test_market_adapter_requests_exact_account_specific_condition_path(self):
        feed = ExnessMarketFeed()
        with patch.object(feed, "ensure_ready", return_value="https://gateway.example") as ready, patch.object(feed, "_config", return_value=("api-key", "private", "12345", "https://discovery.example", object())) as config, patch.object(feed, "_get_json", return_value={"volume_min": "0.01"}) as get_json:
            result = feed.instrument_conditions("EURUSD.PRO")
        self.assertEqual(result["volume_min"], "0.01")
        self.assertEqual(get_json.call_args.args[1], "/v1/configuration/accounts/12345/instruments/EURUSD.PRO/conditions")
        ready.assert_called_once()
        config.assert_called_once()

    def test_candidate_rejects_missing_or_invalid_volume_limits(self):
        self.assertIsNone(_pending_spec_candidate("EURUSD", {"volume_min": "0.01"}))
        self.assertIsNone(_pending_spec_candidate("BAD SYMBOL", {"volume_min": "0.01"}))

    def test_admin_import_reports_unavailable_symbol_without_blocking_batch(self):
        feed = Mock()
        feed.instrument_catalogue.return_value = {"tradable_instruments": ["EURUSD"]}
        router = create_exness_specs_admin_router(lambda auth: "admin-id", feed)
        endpoint = next(route.endpoint for route in router.routes if route.path.endswith("/import-pending"))
        with patch("exness_instrument_specs._private_rest", return_value=[]):
            result = endpoint(ExnessSpecImportRequest(symbols=["GBPUSD"]), authorization="token")
        self.assertEqual(result["requested"], 1)
        self.assertEqual(result["candidates_received"], 0)
        self.assertEqual(result["skipped"], [{
            "symbol": "GBPUSD",
            "reason": "not_in_current_tradable_account_catalogue",
        }])
        feed.instrument_conditions.assert_not_called()

    def test_admin_import_upserts_pending_rows_without_overwriting_existing(self):
        feed = Mock()
        feed.instrument_catalogue.return_value = {"tradable_instruments": ["EURUSD"]}
        feed.instrument_conditions.return_value = {
            "volume_min": "0.01", "volume_max": "200", "volume_step": "0.01",
            "contract_size": "100000", "point_digits": 5, "calc_mode": "forex",
        }
        router = create_exness_specs_admin_router(lambda auth: "admin-id", feed)
        endpoint = next(route.endpoint for route in router.routes if route.path.endswith("/import-pending"))
        with patch("exness_instrument_specs._private_rest", return_value=[{"symbol": "EURUSD"}]) as rest:
            result = endpoint(ExnessSpecImportRequest(symbols=["eurusd", "EURUSD"]), authorization="token")
        self.assertEqual(result["new_pending_records"], 1)
        self.assertFalse(result["position_sizing_enabled"])
        self.assertEqual(result["verification_status"], "pending")
        args = rest.call_args.kwargs
        self.assertEqual(args["method"], "POST")
        self.assertIn("ignore-duplicates", args["prefer"])
        self.assertFalse(args["payload"][0]["position_sizing_enabled"])


if __name__ == "__main__":
    unittest.main()
