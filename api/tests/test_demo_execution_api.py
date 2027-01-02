import unittest
from unittest.mock import patch

from fastapi import HTTPException

from demo_execution_api import EXCLUDED_SYMBOLS, DemoOrderInput, _quote, _spec, _require_preview_confirmation, create_demo_execution_router


class DemoExecutionApiTests(unittest.TestCase):
    def test_three_unsupported_indices_are_blocked_before_spec_lookup(self):
        self.assertEqual(EXCLUDED_SYMBOLS, {"US30_X10", "US500_X100", "USTEC_X100"})
        for symbol in EXCLUDED_SYMBOLS:
            with self.subTest(symbol=symbol):
                with patch("demo_execution_api.get_verified_spec") as lookup:
                    with self.assertRaises(HTTPException) as caught:
                        _spec(symbol)
                self.assertEqual(caught.exception.status_code, 422)
                lookup.assert_not_called()

    def test_stale_quotes_are_rejected(self):
        with self.assertRaises(HTTPException) as caught:
            _quote(type("Feed", (), {"quote": lambda self, symbol: {
                "bid": "1.1000", "ask": "1.1002", "stale": True, "age_seconds": 20
            }})(), "EURUSD")
        self.assertEqual(caught.exception.status_code, 503)

    def test_quote_uses_only_positive_valid_bid_ask(self):
        feed = type("Feed", (), {"quote": lambda self, symbol: {
            "bid": "1.1000", "ask": "1.1002", "stale": False, "age_seconds": 1
        }})()
        self.assertEqual(_quote(feed, "EURUSD")["bid"], "1.1000")

    def test_authenticated_demo_quote_endpoint_returns_bid_ask_and_spread(self):
        feed = type("Feed", (), {"quote": lambda self, symbol: {
            "bid": "1.1000", "ask": "1.1002", "stale": False,
            "age_seconds": 0.5, "received_at": "2027-01-02T00:00:00+00:00"
        }})()
        router = create_demo_execution_router(lambda authorization: "verified-user", feed)
        route = next(route for route in router.routes if route.path == "/v1/demo-trades/quote")
        result = route.endpoint(symbol="EURUSD", authorization="Bearer session")
        self.assertEqual(result["bid"], "1.1000")
        self.assertEqual(result["ask"], "1.1002")
        self.assertEqual(result["spread"], "0.0002")
        self.assertEqual(result["provider"], "Exness")
        self.assertFalse(result["stale"])

    def test_demo_quote_endpoint_keeps_excluded_indices_blocked(self):
        feed = type("Feed", (), {"quote": lambda self, symbol: self.fail("excluded symbol must not request quote")})()
        router = create_demo_execution_router(lambda authorization: "verified-user", feed)
        route = next(route for route in router.routes if route.path == "/v1/demo-trades/quote")
        with self.assertRaises(HTTPException) as caught:
            route.endpoint(symbol="US30_X10", authorization="Bearer session")
        self.assertEqual(caught.exception.status_code, 422)

    def test_order_requires_explicit_confirmation_header(self):
        router = create_demo_execution_router(lambda authorization: "verified-user", object())
        open_route = next(route for route in router.routes if route.path == "/v1/demo-trades" and "POST" in route.methods)
        self.assertIn("x_trade_confirmation", open_route.endpoint.__code__.co_varnames)

    def test_order_input_requires_stop_loss_and_valid_direction(self):
        with self.assertRaises(ValueError):
            DemoOrderInput(account_id="00000000-0000-0000-0000-000000000001",
                           symbol="EURUSD", direction="BUY")
        with self.assertRaises(ValueError):
            DemoOrderInput(account_id="00000000-0000-0000-0000-000000000001",
                           symbol="EURUSD", direction="HOLD", stop_loss="1.0")

    def test_confirmation_requires_same_reviewed_price_and_specification(self):
        payload = DemoOrderInput(
            account_id="00000000-0000-0000-0000-000000000001",
            symbol="EURUSD", direction="BUY", stop_loss="1.0990",
            expected_execution_price="1.1002",
            expected_specification_version="spec-v1",
        )
        preview = {"execution_price":"1.1002","specification_version":"spec-v1"}
        _require_preview_confirmation(payload, preview)
        with self.assertRaises(HTTPException) as caught:
            _require_preview_confirmation(payload, {
                "execution_price":"1.1003","specification_version":"spec-v1"
            })
        self.assertEqual(caught.exception.status_code, 409)
        with self.assertRaises(HTTPException) as caught:
            _require_preview_confirmation(DemoOrderInput(
                account_id="00000000-0000-0000-0000-000000000001",
                symbol="EURUSD", direction="BUY", stop_loss="1.0990"
            ), preview)
        self.assertEqual(caught.exception.status_code, 400)


if __name__ == "__main__":
    unittest.main()
