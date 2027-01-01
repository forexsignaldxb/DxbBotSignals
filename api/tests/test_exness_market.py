import base64
import json
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import Mock, patch

from exness_market import (
    ExnessMarketFeed,
    _base_url,
    _load_signing_key,
    _signed_get_headers,
)


RFC8032_PRIVATE_KEY = (
    "9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60"
    "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a"
)


class ExnessSigningTests(unittest.TestCase):
    def test_rfc8032_private_key_loads(self):
        key = _load_signing_key(RFC8032_PRIVATE_KEY)
        self.assertEqual(key.__class__.__name__, "Ed25519PrivateKey")

    def test_signed_get_headers_match_exact_path(self):
        key = _load_signing_key(RFC8032_PRIVATE_KEY)
        path = "/v1/trading/access-point?account_id=123456"
        headers = _signed_get_headers("test-api-key", key, path)
        payload = json.loads(base64.urlsafe_b64decode(
            headers["EXN-DATA"] + "=" * (-len(headers["EXN-DATA"]) % 4)
        ))
        signature = base64.urlsafe_b64decode(
            headers["EXN-SIGN"] + "=" * (-len(headers["EXN-SIGN"]) % 4)
        )
        self.assertEqual(payload["path"], path)
        self.assertEqual(payload["method"], "GET")
        self.assertEqual(payload["idempotency_key"], "")
        key.public_key().verify(signature, json.dumps(
            payload, separators=(",", ":"), ensure_ascii=False
        ).encode("utf-8"))
        self.assertEqual(headers["EXN-IDEMPOTENCY-KEY"], "")

    def test_gateway_requires_clean_https_base_url(self):
        self.assertEqual(_base_url("https://api.exness.com"), "https://api.exness.com")
        with self.assertRaises(ValueError):
            _base_url("http://api.exness.com")
        with self.assertRaises(ValueError):
            _base_url("https://user:pass@api.exness.com/path")


class ExnessDiagnosticsTests(unittest.TestCase):
    def test_status_reports_per_symbol_tick_age_and_bid_ask_without_secrets(self):
        feed = ExnessMarketFeed()
        received = datetime.now(timezone.utc).isoformat()
        feed._subscribed.add("BTCUSD")
        feed._quotes["BTCUSD"] = {
            "symbol": "BTCUSD", "bid": 100.0, "ask": 101.0,
            "updated_at": "2026-12-26T14:00:00+00:00",
            "received_at": received,
        }
        feed._ws_state = "connected"
        with patch.dict("os.environ", {"EXN_API_KEY": "test", "EXN_PRIVATE_KEY": "test", "EXN_ACCOUNT_ID": "test", "EXN_DISCOVERY_BASE_URL": "https://example.test"}), patch.object(feed, "ensure_ready", return_value="https://example.test"):
            result = feed.status()

        self.assertEqual(result["websocket"], "connected")
        self.assertEqual(result["subscribed_symbols"], ["BTCUSD"])
        self.assertEqual(len(result["quotes"]), 1)
        quote = result["quotes"][0]
        self.assertEqual(quote["symbol"], "BTCUSD")
        self.assertTrue(quote["bid_available"])
        self.assertTrue(quote["ask_available"])
        self.assertTrue(quote["fresh_within_120_seconds"])
        self.assertGreaterEqual(quote["tick_age_seconds"], 0)
        self.assertIn("provider_tick_timestamp", quote)
        self.assertNotIn("api_key", result)
        self.assertNotIn("private_key", result)

    def test_status_reports_missing_quote_for_subscribed_symbol(self):
        feed = ExnessMarketFeed()
        feed._subscribed.add("ETHUSD")
        with patch.dict("os.environ", {"EXN_API_KEY": "test", "EXN_PRIVATE_KEY": "test", "EXN_ACCOUNT_ID": "test", "EXN_DISCOVERY_BASE_URL": "https://example.test"}), patch.object(feed, "ensure_ready", return_value="https://example.test"):
            result = feed.status()

        quote = result["quotes"][0]
        self.assertEqual(quote["symbol"], "ETHUSD")
        self.assertFalse(quote["has_quote"])
        self.assertIsNone(quote["tick_age_seconds"])
        self.assertFalse(quote["fresh_within_120_seconds"])


    def test_quote_preserves_exact_broker_suffix_for_live_lookup(self):
        feed = ExnessMarketFeed()
        received = datetime.now(timezone.utc).isoformat()
        feed._quotes["EURUSD.PRO"] = {
            "symbol": "EURUSD.PRO", "bid": 1.08, "ask": 1.0801,
            "price": 1.08005, "received_at": received,
        }
        with patch.object(feed, "_start_stream") as start, patch.object(feed, "market_session", return_value="EXPECTED_OPEN"):
            result = feed.quote("eurusd.pro")
        start.assert_called_once_with("EURUSD.PRO")
        self.assertEqual(result["symbol"], "EURUSD.PRO")

    def test_quote_marks_old_cached_tick_stale(self):
        feed = ExnessMarketFeed()
        received = (datetime.now(timezone.utc) - timedelta(seconds=30)).isoformat()
        feed._quotes["USDJPY"] = {
            "symbol": "USDJPY", "bid": 156.100, "ask": 156.105,
            "price": 156.1025, "received_at": received,
        }
        with patch.object(feed, "_start_stream"), patch.object(feed, "market_session", return_value="EXPECTED_OPEN"):
            result = feed.quote("USDJPY")

        self.assertTrue(result["stale"])
        self.assertGreaterEqual(result["age_seconds"], 30)

    def test_quote_marks_recent_tick_fresh(self):
        feed = ExnessMarketFeed()
        received = datetime.now(timezone.utc).isoformat()
        feed._quotes["USDJPY"] = {
            "symbol": "USDJPY", "bid": 156.100, "ask": 156.105,
            "price": 156.1025, "received_at": received,
        }
        with patch.object(feed, "_start_stream"), patch.object(feed, "market_session", return_value="EXPECTED_OPEN"):
            result = feed.quote("USDJPY")

        self.assertFalse(result["stale"])
        self.assertLess(result["age_seconds"], 15)

    def test_quote_polling_does_not_resubscribe_existing_symbol(self):
        feed = ExnessMarketFeed()
        thread = Mock()
        thread.is_alive.return_value = True
        app = Mock()
        feed._ws_thread = thread
        feed._ws_app = app
        feed._subscribed.add("USDJPY")
        with patch("exness_market.websocket", object()), \
             patch.object(feed, "ensure_ready", return_value="https://example.test"), \
             patch.object(feed, "_config", return_value=("key", "private", "123", "https://gateway.test", object())), \
             patch.object(feed, "_load_api_limits", return_value={}), \
             patch.object(feed, "market_session", return_value="EXPECTED_OPEN"), \
             patch.object(feed, "_queue_subscription_batches") as queue:
            feed._start_stream("USDJPY")
            queue.assert_not_called()
            feed._start_stream("EURUSD")
            queue.assert_called_once_with(app, ["EURUSD"])

    def test_account_instrument_catalogue_fetches_full_and_tradable_lists(self):
        feed = ExnessMarketFeed()
        calls = []

        def fake_get_json(host, path, api_key, private_key):
            calls.append(path)
            if "tradable_only=true" in path:
                return {"instruments": ["EURUSD", "XAUUSD", "US500", "WTI"]}
            return {"instruments": ["EURUSD", "XAUUSD", "US500", "AAPL", "WTI", "EURUSD"]}

        with patch.dict("os.environ", {
            "EXN_API_KEY": "test", "EXN_PRIVATE_KEY": "test",
            "EXN_ACCOUNT_ID": "123456", "EXN_DISCOVERY_BASE_URL": "https://example.test"
        }):
            with patch.object(feed, "ensure_ready", return_value="https://example.test"):
                with patch.object(feed, "_config", return_value=("key", None, "123456", None, object())):
                    with patch.object(feed, "_get_json", side_effect=fake_get_json):
                        with patch.object(feed, "market_session", return_value="EXPECTED_OPEN"), \
                         patch.object(feed, "_start_streams") as subscribe:
                            result = feed.instrument_catalogue()
                            subscribe.assert_called_once_with(["EURUSD", "US500", "WTI", "XAUUSD"])

        self.assertEqual(result["count"], 5)
        self.assertEqual(result["tradable_count"], 4)
        self.assertEqual(result["market_data_supported_count"], 4)
        self.assertEqual(
            [(item["symbol"], item["tradable"], item["market_data_supported"]) for item in result["instruments"]],
            [("AAPL", False, False), ("EURUSD", True, True), ("US500", True, True),
             ("WTI", True, True), ("XAUUSD", True, True)]
        )
        self.assertEqual(result["market_data_instruments"], ["EURUSD", "US500", "WTI", "XAUUSD"])
        self.assertEqual(len(calls), 2)
        self.assertTrue(any("tradable_only=false" in path for path in calls))
        self.assertTrue(any("tradable_only=true" in path for path in calls))
        self.assertTrue(result["stocks_api_restricted"])

    def test_account_instrument_catalogue_uses_five_minute_cache(self):
        feed = ExnessMarketFeed()
        with patch.dict("os.environ", {
            "EXN_API_KEY": "test", "EXN_PRIVATE_KEY": "test",
            "EXN_ACCOUNT_ID": "123456", "EXN_DISCOVERY_BASE_URL": "https://example.test"
        }):
            with patch.object(feed, "ensure_ready", return_value="https://example.test"):
                with patch.object(feed, "_config", return_value=("key", None, "123456", None, object())):
                    with patch.object(feed, "_get_json", side_effect=[
                        {"instruments": ["EURUSD"]}, {"instruments": ["EURUSD"]}
                    ]) as request:
                        with patch.object(feed, "_start_streams") as subscribe:
                            first = feed.instrument_catalogue()
                            second = feed.instrument_catalogue()
                            self.assertEqual(subscribe.call_count, 2)

        self.assertFalse(first["cached"])
        self.assertTrue(second["cached"])
        self.assertEqual(request.call_count, 2)


class ExnessRejectedSymbolCacheTests(unittest.TestCase):
    def test_forced_catalogue_refresh_does_not_resubscribe_provider_rejected_symbol(self):
        feed = ExnessMarketFeed()
        feed._rejected_symbols.add("USTEC_X100")

        with patch.dict("os.environ", {
            "EXN_API_KEY": "test", "EXN_PRIVATE_KEY": "test",
            "EXN_ACCOUNT_ID": "123456", "EXN_DISCOVERY_BASE_URL": "https://example.test"
        }):
            with patch.object(feed, "ensure_ready", return_value="https://example.test"), \
                 patch.object(feed, "_config", return_value=("key", None, "123456", None, object())), \
                 patch.object(feed, "_get_json", side_effect=[
                     {"instruments": ["EURUSD", "USTEC_X100"]},
                     {"instruments": ["EURUSD", "USTEC_X100"]},
                 ]), patch.object(feed, "market_session", return_value="EXPECTED_OPEN"), \
                patch.object(feed, "_start_streams") as subscribe:
                result = feed.instrument_catalogue(force_refresh=True)

        self.assertIn("USTEC_X100", feed._rejected_symbols)
        self.assertEqual(result["market_data_instruments"], ["EURUSD"])
        self.assertEqual(result["market_data_supported_count"], 1)
        self.assertFalse(next(
            item for item in result["instruments"] if item["symbol"] == "USTEC_X100"
        )["market_data_supported"])
        subscribe.assert_called_once_with(["EURUSD"])


class ExnessScopeTests(unittest.TestCase):
    def test_only_supported_dxbscope_instruments_are_allowed(self):
        self.assertTrue(ExnessMarketFeed.supported_symbol("EURUSD"))
        self.assertTrue(ExnessMarketFeed.supported_symbol("XAUUSD"))
        self.assertTrue(ExnessMarketFeed.supported_symbol("XAGUSD"))
        self.assertTrue(ExnessMarketFeed.supported_symbol("BTCUSD"))
        self.assertTrue(ExnessMarketFeed.supported_symbol("ETHUSDT"))
        self.assertTrue(ExnessMarketFeed.supported_symbol("US500"))
        self.assertTrue(ExnessMarketFeed.supported_symbol("USTEC"))
        self.assertTrue(ExnessMarketFeed.supported_symbol("WTI"))
        self.assertTrue(ExnessMarketFeed.supported_symbol("USOIL"))
        self.assertTrue(ExnessMarketFeed.supported_symbol("EURUSDm"))
        self.assertTrue(ExnessMarketFeed.supported_symbol("BTCUSDc"))
        self.assertTrue(ExnessMarketFeed.supported_symbol("EURUSD.pro"))
        self.assertFalse(ExnessMarketFeed.supported_symbol("AAPL"))

    def test_account_websocket_limits_are_loaded_and_cached(self):
        feed = ExnessMarketFeed()
        payload = {
            "limits": {
                "websocket": {
                    "endpoints": [{
                        "path": "/v1/server-events/accounts/{account_id}/ws/ticks",
                        "subscription_operation_rate": {
                            "ticks": {"limit": 2, "window_seconds": 10, "burst": 2}
                        },
                    }]
                }
            }
        }
        with patch.object(feed, "ensure_ready", return_value="https://example.test"), \
             patch.object(feed, "_config", return_value=("key", "private", "123", "https://gateway.test", object())), \
             patch.object(feed, "_get_json", return_value=payload) as get_json:
            first = feed._load_api_limits()
            second = feed._load_api_limits()
        self.assertEqual(first, payload["limits"])
        self.assertEqual(second, payload["limits"])
        self.assertEqual(feed._tick_subscription_rate["limit"], 2)
        get_json.assert_called_once()
        self.assertEqual(
            get_json.call_args.args[:3],
            ("https://example.test", "/v1/configuration/accounts/123/limits", "key"),
        )
        self.assertEqual(len(get_json.call_args.args), 4)

    def test_websocket_rate_limit_backoff_uses_account_specific_bucket(self):
        self.assertEqual(
            ExnessMarketFeed._subscription_refill_seconds(
                {"limit": 2, "window_seconds": 10, "burst": 2}
            ),
            5.25,
        )
        self.assertEqual(ExnessMarketFeed._subscription_refill_seconds(None), 30.0)
        self.assertEqual(
            ExnessMarketFeed._subscription_batch_plan(
                {"limit": 25, "window_seconds": 1.0, "burst": 100}
            ),
            (1, 0.05),
        )
        self.assertEqual(
            ExnessMarketFeed._subscription_batch_plan(
                {"limit": 2, "window_seconds": 10.0, "burst": 10}
            ),
            (1, 5.01),
        )
        self.assertTrue(ExnessMarketFeed._is_ws_rate_limit_error({
            "code": 3015, "error_message": "REQUEST_RATE_LIMIT"
        }))
        self.assertTrue(ExnessMarketFeed._is_ws_rate_limit_error({
            "code": 1, "error_message": "SYSTEM_RATE_LIMIT"
        }))
        self.assertFalse(ExnessMarketFeed._is_ws_rate_limit_error({
            "code": 4004, "error_message": "MARKET_NO_QUOTES"
        }))

    def test_websocket_200_ack_is_success_not_an_api_error(self):
        self.assertTrue(ExnessMarketFeed._is_success_ws_ack({"code": 200, "id": "sub-1"}))
        self.assertTrue(ExnessMarketFeed._is_success_ws_ack({"code": "200"}))
        self.assertFalse(ExnessMarketFeed._is_success_ws_ack({"code": 4001, "error_message": "trade disabled"}))
        self.assertFalse(ExnessMarketFeed._is_success_ws_ack({"code": 200, "error_message": "explicit error"}))

    def test_tick_watchlist_is_sent_in_account_rate_limited_batches(self):
        feed = ExnessMarketFeed()
        thread = Mock()
        thread.is_alive.return_value = True
        app = Mock()
        feed._ws_thread = thread
        feed._ws_app = app
        feed._tick_subscription_rate = {"limit": 25, "window_seconds": 1.0, "burst": 100}
        with patch("exness_market.websocket", object()), \
             patch.object(feed, "ensure_ready", return_value="https://example.test"), \
             patch.object(feed, "_config", return_value=("key", "private", "123", "https://gateway.test", object())), \
             patch.object(feed, "_load_api_limits", return_value={}), \
             patch.object(feed, "market_session", return_value="EXPECTED_OPEN"), \
             patch("exness_market.threading.Thread") as thread_factory:
            feed._start_streams(["EURUSD", "US500", "WTI", "AAPL"])
            send_batches = thread_factory.call_args.kwargs["target"]
            send_batches()
        self.assertEqual(app.send.call_count, 3)
        payloads = [json.loads(call.args[0]) for call in app.send.call_args_list]
        self.assertEqual(
            [payload["subscribe"]["instruments"] for payload in payloads],
            [["EURUSD"], ["US500"], ["WTI"]],
        )
        self.assertTrue(all(payload["subscribe"]["send-last-ticks-on-subscribe"] for payload in payloads))
        self.assertEqual(feed._subscribed, {"EURUSD", "US500", "WTI"})

    def test_118_instruments_use_single_symbol_rate_limited_operations(self):
        feed = ExnessMarketFeed()
        app = Mock()
        feed._ws_app = app
        feed._tick_subscription_rate = {"limit": 25, "window_seconds": 1.0, "burst": 100}
        symbols = [f"SYMBOL{i:03d}" for i in range(118)]
        feed._desired_symbols.update(symbols)
        with patch("exness_market.threading.Thread") as thread_factory, \
             patch("exness_market.time.sleep") as sleep:
            feed._queue_subscription_batches(app, symbols)
            send_batches = thread_factory.call_args.kwargs["target"]
            send_batches()
        self.assertEqual(app.send.call_count, 118)
        sent = [json.loads(call.args[0])["subscribe"]["instruments"] for call in app.send.call_args_list]
        self.assertTrue(all(len(batch) == 1 for batch in sent))
        self.assertEqual([batch[0] for batch in sent], sorted(symbols))
        self.assertEqual(sleep.call_count, 117)
        self.assertAlmostEqual(sleep.call_args.args[0], 0.05)
        self.assertEqual(len(feed._subscribed), 118)

    def test_unavailable_symbol_is_removed_from_cached_catalogue(self):
        feed = ExnessMarketFeed()
        feed._instrument_catalogue = {
            "instruments": [
                {"symbol": "EURUSD", "market_data_supported": True},
                {"symbol": "US500", "market_data_supported": True},
            ],
            "market_data_supported_count": 2,
            "market_data_instruments": ["EURUSD", "US500"],
        }
        feed._desired_symbols.update(["EURUSD", "US500"])
        feed._subscribed.update(["EURUSD", "US500"])
        feed._mark_symbol_unavailable("US500", "MARKET_INSTRUMENT_NOT_FOUND")
        self.assertEqual(feed._rejected_symbols, {"US500"})
        self.assertEqual(feed._desired_symbols, {"EURUSD"})
        self.assertEqual(feed._subscribed, {"EURUSD"})
        self.assertEqual(feed._instrument_catalogue["market_data_supported_count"], 1)
        self.assertEqual(feed._instrument_catalogue["market_data_instruments"], ["EURUSD"])
        self.assertFalse(feed._instrument_catalogue["instruments"][1]["market_data_supported"])

    def test_crypto_is_open_24_7_including_weekends(self):
        saturday = datetime(2026, 12, 26, 12, 0, tzinfo=timezone.utc)
        for symbol in ("BTCUSD", "ETHUSD", "BTCUSDT"):
            self.assertEqual(ExnessMarketFeed.market_session(symbol, saturday), "OPEN_24_7")

    def test_forex_and_metals_are_closed_during_weekend(self):
        saturday = datetime(2026, 12, 26, 12, 0, tzinfo=timezone.utc)
        for symbol in ("EURUSD", "EURUSDm", "EURUSD.pro", "GBPUSD", "USDJPY", "XAUUSD", "XAGUSD", "US500", "WTI"):
            self.assertEqual(ExnessMarketFeed.market_session(symbol, saturday), "CLOSED_WEEKEND")

    def test_forex_weekday_is_expected_open(self):
        monday = datetime(2026, 12, 28, 12, 0, tzinfo=timezone.utc)
        self.assertEqual(ExnessMarketFeed.market_session("EURUSD", monday), "EXPECTED_OPEN")

    def test_timeframe_map_contains_supported_chart_periods(self):
        for timeframe in ("M1", "M5", "M15", "H1", "H4", "D1"):
            self.assertIn(timeframe, ExnessMarketFeed.TIMEFRAMES)


    def test_candle_response_rejects_invalid_ohlc_and_sorts_unique_timestamps(self):
        feed = ExnessMarketFeed()
        captured = {}
        rows = [
            {"time": "2026-12-28T10:02:00Z", "open": 100, "high": 101, "low": 99, "close": 100.5, "volume": 12},
            {"time": "2026-12-28T10:01:00Z", "open": 100, "high": 98, "low": 99, "close": 100.5, "volume": 12},
            {"time": "2026-12-28T10:02:00Z", "open": 100, "high": 102, "low": 99, "close": 101, "volume": 15},
            {"time": "2026-12-28T10:03:00Z", "open": 100, "high": float("inf"), "low": 99, "close": 100, "volume": 1},
            {"time": "2026-12-28T10:04:00Z", "open": -1, "high": 102, "low": 99, "close": 100, "volume": 1},
        ]

        def fake_get_json(access_point, path, api_key, private_key):
            return {"candles": rows}

        with patch.object(feed, "ensure_ready", return_value="https://example.test"):
            with patch.object(feed, "_config", return_value=("key", None, "account", None, object())):
                with patch.object(feed, "_get_json", side_effect=fake_get_json):
                    result = feed.candles("BTCUSD", "M1", 500)


        self.assertEqual(result["count"], 1)
        self.assertEqual(result["rejected_candles"], 3)
        self.assertEqual([row["timestamp"] for row in result["candles"]],
                         sorted(row["timestamp"] for row in result["candles"]))
        latest = result["candles"][-1]
        self.assertEqual(latest["close"], 101)
        self.assertEqual(latest["high"], 102)

    def test_crypto_candles_reject_extreme_ohlc_outliers(self):
        feed = ExnessMarketFeed()
        rows = [
            {"time": "2026-12-28T10:00:00Z", "open": 48900, "high": 49000, "low": 48800, "close": 48950},
            {"time": "2026-12-28T10:01:00Z", "open": 3603, "high": 48920, "low": 3602, "close": 48910},
            {"time": "2026-12-28T10:02:00Z", "open": 48950, "high": 50200, "low": 48800, "close": 50000},
        ]

        with (
            patch.object(feed, "ensure_ready", return_value="https://example.test"),
            patch.object(feed, "_config", return_value=("key", None, "account", None, object())),
            patch.object(feed, "_get_json", return_value={"candles": rows}),
        ):
            result = feed.candles("BTCUSD", "M15", 500)

        self.assertEqual(result["count"], 2)
        self.assertEqual(result["rejected_candles"], 1)
        self.assertEqual([candle["open"] for candle in result["candles"]], [48900, 48950])

    def test_historical_candles_are_anchored_to_requested_period(self):
        from urllib.parse import parse_qs, urlparse

        feed = ExnessMarketFeed()
        start = datetime(2024, 1, 10, tzinfo=timezone.utc)
        end = start + timedelta(days=1)
        captured = {}

        def fake_get_json(access_point, path, api_key, private_key):
            captured["path"] = path
            return {"candles": []}

        with patch.object(feed, "ensure_ready", return_value="https://example.test"), \
             patch.object(feed, "_config", return_value=("key", None, "account", None, object())), \
             patch.object(feed, "_get_json", side_effect=fake_get_json):
            feed.candles("EURUSD", "M15", 1000, start=start, end=end)

        query = parse_qs(urlparse(captured["path"]).query)
        expected_start = start - timedelta(minutes=15 * 100)
        self.assertEqual(query["from"][0], expected_start.isoformat(timespec="seconds"))
        self.assertEqual(query["to"][0], end.isoformat(timespec="seconds"))
        self.assertEqual(query["instrument"][0], "EURUSD")
        self.assertNotIn("count", query)
        self.assertEqual(query["price_type"][0], "bid")

    def test_historical_candles_reject_ranges_over_provider_limit(self):
        feed = ExnessMarketFeed()
        start = datetime(2024, 1, 1, tzinfo=timezone.utc)
        end = start + timedelta(days=10)
        with patch.object(feed, "ensure_ready", return_value="https://example.test"), \
             patch.object(feed, "_config", return_value=("key", None, "account", None, object())):
            with self.assertRaises(Exception):
                feed.candles("EURUSD", "M5", 1000, start=start, end=end)



if __name__ == "__main__":
    unittest.main()
