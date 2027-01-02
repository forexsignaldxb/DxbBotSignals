"""Read-only Exness Trading API market-data adapter.

Secrets are read only from server environment variables. No order/trading methods
are implemented in this module.
"""
from __future__ import annotations

import base64
import hashlib
import json
import logging
import math
import os
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from typing import Any

try:
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
except ImportError:  # pragma: no cover - dependency is installed by requirements
    serialization = None
    Ed25519PrivateKey = None

try:
    import websocket
except ImportError:  # pragma: no cover - dependency is installed by requirements
    websocket = None


class ExnessAPIError(Exception):
    def __init__(self, status_code: int, detail: str):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


def _b64url(value: bytes) -> str:
    return base64.urlsafe_b64encode(value).decode("ascii").rstrip("=")


def _base_url(value: str) -> str:
    parsed = urllib.parse.urlsplit(value.strip())
    if (parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password
            or parsed.path not in ("", "/") or parsed.query or parsed.fragment):
        raise ValueError("Expected an HTTPS base URL without credentials, path, query or fragment")
    return "https://" + parsed.netloc


def _load_signing_key(value: str):
    if Ed25519PrivateKey is None or serialization is None:
        raise RuntimeError("Exness signing dependency is unavailable")
    text = value.strip()
    if text.startswith("-----BEGIN PRIVATE KEY-----"):
        key = serialization.load_pem_private_key(text.encode("utf-8"), password=None)
        if not isinstance(key, Ed25519PrivateKey):
            raise ValueError("Expected an Ed25519 private key")
        return key
    if not re.fullmatch(r"[0-9a-fA-F]{128}", text):
        raise ValueError("Expected 128 hexadecimal characters or an unencrypted PKCS#8 PEM key")
    raw = bytes.fromhex(text)
    key = Ed25519PrivateKey.from_private_bytes(raw[:32])
    public = key.public_key().public_bytes(
        serialization.Encoding.Raw, serialization.PublicFormat.Raw
    )
    if public != raw[32:]:
        raise ValueError("Private key public half does not match its seed")
    return key


def _signed_get_headers(api_key: str, private_key: Any, path: str) -> dict[str, str]:
    timestamp = int(time.time() * 1000)
    payload = json.dumps({
        "api_key": api_key,
        "idempotency_key": "",
        "timestamp": timestamp,
        "sign_version": 1,
        "method": "GET",
        "path": path,
        "body_hash": _b64url(hashlib.sha256(b"").digest()),
    }, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    return {
        "EXN-API-KEY": api_key,
        "EXN-IDEMPOTENCY-KEY": "",
        "EXN-TIMESTAMP": str(timestamp),
        "EXN-SIGN-VERSION": "1",
        "EXN-DATA": _b64url(payload),
        "EXN-SIGN": _b64url(private_key.sign(payload)),
        "Accept": "application/json",
        "User-Agent": "DXB-BOT-SIGNALS/1.0",
    }


class ExnessMarketFeed:
    TIMEFRAMES = {
        "M1": 60, "M3": 180, "M5": 300, "M10": 600, "M15": 900,
        "M30": 1800, "H1": 3600, "H2": 7200, "H4": 14400,
        "D1": 86400, "W1": 604800, "MN": 2592000,
        "S1": 1, "S5": 5, "S15": 15,
    }
    CRYPTO_BASES = {
        "BTC", "XBT", "ETH", "XRP", "SOL", "ADA", "DOGE", "LTC",
        "BCH", "DOT", "AVAX", "LINK", "XLM", "TRX", "BNB", "TON",
        "SHIB", "ETC", "NEAR", "ATOM", "UNI", "APT", "FIL", "ICP", "SUI",
    }
    FIAT = {
        "USD", "EUR", "GBP", "JPY", "CHF", "CAD", "AUD", "NZD",
        "CNY", "CNH", "HKD", "SGD", "AED", "SAR", "QAR", "INR", "MXN", "ZAR",
        "TRY", "NOK", "SEK", "DKK", "PLN", "CZK", "HUF", "RUB", "ILS",
        "THB", "KRW", "TWD", "BRL", "CLP", "COP", "PEN", "IDR", "MYR", "PHP", "VND",
    }
    INDEX_PREFIXES = (
        "US30", "US500", "USTEC", "NAS100", "SPX500", "UK100", "DE30",
        "DE40", "GER40", "FRA40", "FR40", "JP225", "HK50", "AUS200",
        "EU50", "STOXX50", "CH20", "ES35", "IT40", "SA40", "DXY",
    )
    ENERGY_PREFIXES = ("USOIL", "UKOIL", "XNG", "NATGAS", "BRENT", "WTI", "NGAS", "GAS")

    def __init__(self):
        self._lock = threading.RLock()
        self._access_point: str | None = None
        self._account_checked = False
        self._last_error: str | None = None
        self._ws_app = None
        self._ws_thread: threading.Thread | None = None
        self._subscribed: set[str] = set()
        self._desired_symbols: set[str] = set()
        self._rejected_symbols: set[str] = set()
        self._pending_subscriptions: dict[str, list[str]] = {}
        self._subscription_batch_app = None
        self._quotes: dict[str, dict[str, Any]] = {}
        self._ws_state = "disconnected"
        self._last_ws_error: str | None = None
        self._ws_retry_after = 0.0
        self._ws_retry_delay_seconds = 1.0
        self._subscription_retry_scheduled = False
        self._api_limits: dict[str, Any] | None = None
        self._api_limits_at = 0.0
        self._tick_subscription_rate: dict[str, Any] | None = None
        self._instrument_catalogue: dict[str, Any] | None = None
        self._instrument_catalogue_at: float = 0.0

    def _config(self) -> tuple[str, str, str, str, Any]:
        api_key = os.getenv("EXN_API_KEY", "").strip()
        private_text = os.getenv("EXN_PRIVATE_KEY", "").strip()
        account_id = os.getenv("EXN_ACCOUNT_ID", "").strip()
        gateway = os.getenv("EXN_DISCOVERY_BASE_URL", "").strip()
        if not all((api_key, private_text, account_id, gateway)):
            missing = [name for name, value in (
                ("EXN_API_KEY", api_key), ("EXN_PRIVATE_KEY", private_text),
                ("EXN_ACCOUNT_ID", account_id), ("EXN_DISCOVERY_BASE_URL", gateway)
            ) if not value]
            raise ExnessAPIError(503, "Missing server configuration: " + ", ".join(missing))
        if not re.fullmatch(r"[1-9][0-9]{0,19}", account_id) or int(account_id) > 2**64 - 1:
            raise ExnessAPIError(503, "EXN_ACCOUNT_ID must be a positive unsigned 64-bit decimal string")
        try:
            return api_key, private_text, account_id, _base_url(gateway), _load_signing_key(private_text)
        except Exception as exc:
            raise ExnessAPIError(503, "Exness signing configuration is invalid: " + str(exc))

    def _get_json(self, host: str, path: str, api_key: str, private_key: Any) -> dict[str, Any]:
        request = urllib.request.Request(
            host + path,
            headers=_signed_get_headers(api_key, private_key, path),
            method="GET",
        )
        opener = urllib.request.build_opener(
            urllib.request.HTTPHandler(),
            urllib.request.HTTPSHandler(),
            _NoRedirect(),
        )
        try:
            with opener.open(request, timeout=15) as response:
                payload = json.loads(response.read().decode("utf-8"))
                if not isinstance(payload, dict):
                    raise ExnessAPIError(502, "Exness returned an unexpected response")
                return payload
        except urllib.error.HTTPError as exc:
            # Never return upstream response bodies; they can contain sensitive diagnostic data.
            if exc.code in (401, 403):
                raise ExnessAPIError(exc.code, "Exness rejected the Trading API request. Check the Trading Read-only scope, authorised account, key and signing configuration.")
            if exc.code == 429:
                raise ExnessAPIError(429, "Exness rate limit reached. Retry later.")
            raise ExnessAPIError(502, "Exness API request failed with HTTP " + str(exc.code))
        except ExnessAPIError:
            raise
        except Exception as exc:
            logging.warning("Exness API transport error: %s", type(exc).__name__)
            raise ExnessAPIError(502, "Could not connect to the Exness API")

    def ensure_ready(self) -> str:
        with self._lock:
            if self._access_point and self._account_checked:
                return self._access_point
        api_key, _, account_id, gateway, private_key = self._config()
        configured_access_point = os.getenv("EXN_API_BASE_URL", "").strip()
        if configured_access_point:
            try:
                access_point = _base_url(configured_access_point)
            except ValueError as exc:
                raise ExnessAPIError(503, str(exc))
        else:
            discovery_path = "/v1/trading/access-point?" + urllib.parse.urlencode({"account_id": account_id})
            discovery = self._get_json(gateway, discovery_path, api_key, private_key)
            value = discovery.get("access_point")
            if not isinstance(value, str) or not value:
                raise ExnessAPIError(502, "Exness discovery response did not contain an account access point")
            try:
                access_point = _base_url(value)
            except ValueError:
                raise ExnessAPIError(502, "Exness returned an invalid account access point")
        # A read-only account request verifies the discovered host, key, signature and account scope.
        self._get_json(
            access_point,
            "/v1/configuration/accounts/" + account_id + "/account",
            api_key,
            private_key,
        )
        with self._lock:
            self._access_point = access_point
            self._account_checked = True
            self._last_error = None
        return access_point

    @staticmethod
    def _symbol_core(value: str) -> str:
        raw = str(value or "").strip().upper()
        # Broker symbols may carry a suffix after a separator (for example,
        # EURUSD.pro) or an account suffix (EURUSDm). Classify the underlying
        # market while retaining the exact symbol for Exness requests.
        symbol = re.split(r"[._-]", raw, maxsplit=1)[0]
        symbol = re.sub(r"[^A-Z0-9]", "", symbol)
        if len(symbol) > 6 and symbol[-1] in ("M", "C", "R", "Z"):
            return symbol[:-1]
        return symbol

    @staticmethod
    def _is_success_ws_ack(message: dict[str, Any]) -> bool:
        code = str(message.get("code", "")).strip().upper()
        return not message.get("error_message") and code in ("200", "OK", "SUCCESS", "0")

    @classmethod
    def is_crypto_symbol(cls, value: str) -> bool:
        symbol = cls._symbol_core(value)
        for quote in ("USDT", "USD", "EUR", "GBP", "BTC", "ETH"):
            if symbol.endswith(quote) and symbol[:-len(quote)] in cls.CRYPTO_BASES:
                return True
        return False

    @classmethod
    def market_session(cls, value: str, now: datetime | None = None) -> str:
        """Return OPEN_24_7, EXPECTED_OPEN or CLOSED_WEEKEND (UTC, conservative)."""
        if cls.is_crypto_symbol(value):
            return "OPEN_24_7"
        symbol = cls._symbol_core(value)
        if not cls.supported_symbol(value):
            return "UNKNOWN"
        current = now or datetime.now(timezone.utc)
        if current.tzinfo is None:
            current = current.replace(tzinfo=timezone.utc)
        current = current.astimezone(timezone.utc)
        symbol = cls._symbol_core(value)
        weekday = current.weekday()  # Monday=0, Sunday=6
        minute = current.hour * 60 + current.minute
        # Conservative weekend window: Friday 22:00 UTC through Sunday 21:00 UTC.
        # This avoids falsely blocking the earlier seasonal Sunday open.
        if weekday == 5 or (weekday == 4 and minute >= 22 * 60) or (weekday == 6 and minute < 21 * 60):
            return "CLOSED_WEEKEND"
        return "EXPECTED_OPEN"

    @classmethod
    def supported_symbol(cls, value: str) -> bool:
        symbol = cls._symbol_core(value)
        if symbol in ("XAUUSD", "XAGUSD"):
            return True
        if len(symbol) == 6 and symbol[:3] in cls.FIAT and symbol[3:] in cls.FIAT and symbol[:3] != symbol[3:]:
            return True
        for quote in ("USDT", "USD", "EUR", "GBP", "BTC", "ETH"):
            if symbol.endswith(quote) and symbol[:-len(quote)] in cls.CRYPTO_BASES:
                return True
        if symbol.startswith(cls.INDEX_PREFIXES) or symbol.startswith(cls.ENERGY_PREFIXES):
            return True
        return False

    def status(self) -> dict[str, Any]:
        configured = all(os.getenv(name, "").strip() for name in (
            "EXN_API_KEY", "EXN_PRIVATE_KEY", "EXN_ACCOUNT_ID", "EXN_DISCOVERY_BASE_URL"
        ))
        if not configured:
            missing = [name for name in (
                "EXN_API_KEY", "EXN_PRIVATE_KEY", "EXN_ACCOUNT_ID", "EXN_DISCOVERY_BASE_URL"
            ) if not os.getenv(name, "").strip()]
            return {"provider": "Exness", "configured": False, "connected": False,
                    "status": "missing_configuration", "missing": missing,
                    "note": "Add the missing values to the Render service environment. Never send credentials in chat."}
        try:
            self.ensure_ready()
        except ExnessAPIError as exc:
            with self._lock:
                self._last_error = exc.detail
            return {"provider": "Exness", "configured": True, "connected": False,
                    "status": "authentication_or_scope_error" if exc.status_code in (401, 403) else "connection_error",
                    "http_status": exc.status_code, "message": exc.detail,
                    "note": "The current Partnership Read-only key is not authorised for Trading API market data." if exc.status_code == 403 else None}
        now = datetime.now(timezone.utc)
        with self._lock:
            symbols = sorted(self._subscribed | set(self._quotes))
            quote_diagnostics = []
            for symbol in symbols:
                quote = self._quotes.get(symbol)
                received_at = quote.get("received_at") if quote else None
                age_seconds = None
                if received_at:
                    try:
                        received_dt = datetime.fromisoformat(str(received_at).replace("Z", "+00:00"))
                        if received_dt.tzinfo is None:
                            received_dt = received_dt.replace(tzinfo=timezone.utc)
                        age_seconds = max(0.0, round((now - received_dt.astimezone(timezone.utc)).total_seconds(), 3))
                    except (TypeError, ValueError):
                        age_seconds = None
                quote_diagnostics.append({
                    "symbol": symbol,
                    "subscribed": symbol in self._subscribed,
                    "has_quote": bool(quote),
                    "bid_available": bool(quote and quote.get("bid") is not None),
                    "ask_available": bool(quote and quote.get("ask") is not None),
                    "bid": quote.get("bid") if quote else None,
                    "ask": quote.get("ask") if quote else None,
                    "provider_tick_timestamp": quote.get("updated_at") if quote else None,
                    "received_at": received_at,
                    "tick_age_seconds": age_seconds,
                    "fresh_within_15_seconds": age_seconds is not None and age_seconds <= 15,
                    "fresh_within_120_seconds": age_seconds is not None and age_seconds <= 120,
                })
            return {"provider": "Exness", "configured": True, "connected": True,
                    "status": "account_verified", "websocket": self._ws_state,
                    "websocket_error": self._last_ws_error,
                    "last_api_error": self._last_error,
                    "cached_quotes": len(self._quotes),
                    "fresh_quotes": sum(1 for item in quote_diagnostics if item["tick_age_seconds"] is not None and item["tick_age_seconds"] <= 15),
                    "stale_quotes": sum(1 for item in quote_diagnostics if item["tick_age_seconds"] is None or item["tick_age_seconds"] > 15),
                    "subscribed_count": len(self._subscribed),
                    "desired_subscription_count": len(self._desired_symbols),
                    "subscription_retry_after_seconds": round(max(0.0, self._ws_retry_after - time.monotonic()), 1),
                    "tick_subscription_rate": self._tick_subscription_rate,
                    "subscribed_symbols": sorted(self._subscribed),
                    "quotes": quote_diagnostics,
                    "checked_at": now.isoformat(),
                    "note": "Owner-only diagnostics. Tick age is measured from local receipt time; provider timestamps are shown separately."}

    @staticmethod
    def _is_ws_rate_limit_error(message: dict[str, Any]) -> bool:
        detail = str(message.get("error_message") or "").upper()
        code = str(message.get("code") or "").strip()
        return detail in ("REQUEST_RATE_LIMIT", "SYSTEM_RATE_LIMIT") or code in ("3015", "1")

    @staticmethod
    def _subscription_refill_seconds(rate: dict[str, Any] | None, fallback: float = 30.0) -> float:
        if not isinstance(rate, dict):
            return fallback
        try:
            limit = float(rate.get("limit", 0))
            window = float(rate.get("window_seconds", 0))
            if limit > 0 and window > 0 and math.isfinite(limit) and math.isfinite(window):
                return max(0.25, window / limit + 0.25)
        except (TypeError, ValueError):
            pass
        return fallback

    @staticmethod
    def _subscription_batch_plan(rate: dict[str, Any] | None) -> tuple[int, float]:
        if not isinstance(rate, dict):
            return 1, 30.0
        try:
            limit = float(rate.get("limit", 0))
            window = float(rate.get("window_seconds", 0))
            burst = float(rate.get("burst", 0))
            if limit > 0 and window > 0 and burst > 0 and all(math.isfinite(x) for x in (limit, window, burst)):
                # Subscribe one symbol per operation. A bad broker symbol then
                # cannot invalidate 24 good symbols in the same request.
                return 1, max(0.05, window / limit + 0.01)
        except (TypeError, ValueError, OverflowError):
            pass
        return 1, 30.0

    def _mark_symbol_unavailable(self, symbol: str, reason: str):
        key = str(symbol or "").strip().upper()
        if not key:
            return
        with self._lock:
            self._rejected_symbols.add(key)
            self._desired_symbols.discard(key)
            self._subscribed.discard(key)
            if self._instrument_catalogue:
                for item in self._instrument_catalogue.get("instruments", []):
                    if str(item.get("symbol", "")).upper() == key:
                        item["market_data_supported"] = False
                self._instrument_catalogue["market_data_supported_count"] = sum(
                    1 for item in self._instrument_catalogue.get("instruments", [])
                    if item.get("market_data_supported")
                )
                self._instrument_catalogue["market_data_instruments"] = [
                    item for item in self._instrument_catalogue.get("market_data_instruments", [])
                    if str(item).upper() != key
                ]
        logging.warning("Exness market-data symbol %s was excluded after provider response %s", key, reason)


    def _queue_subscription_batches(self, app, instruments: list[str]):
        with self._lock:
            if self._subscription_batch_app is app or self._ws_app is not app:
                return
            pending = sorted(set(instruments) - self._subscribed)
            if not pending:
                return
            self._subscription_batch_app = app
        chunk_size, delay = self._subscription_batch_plan(self._tick_subscription_rate)

        def send_batches():
            try:
                chunks = [pending[i:i + chunk_size] for i in range(0, len(pending), chunk_size)]
                for index, chunk in enumerate(chunks):
                    if index:
                        time.sleep(delay)
                    with self._lock:
                        if self._ws_app is not app or time.monotonic() < self._ws_retry_after:
                            return
                        request_id = "dxb-ticks-" + str(time.time_ns())
                        self._subscribed.update(chunk)
                        self._pending_subscriptions[request_id] = list(chunk)
                    try:
                        app.send(json.dumps({
                            "id": request_id,
                            "subscribe": {"event": "ticks", "instruments": chunk,
                                          "send-last-ticks-on-subscribe": True}
                        }))
                        logging.warning("Sent Exness tick batch %s/%s containing %s instruments",
                                        index + 1, len(chunks), len(chunk))
                    except Exception as exc:
                        with self._lock:
                            self._pending_subscriptions.pop(request_id, None)
                            self._subscribed.difference_update(chunk)
                            self._last_ws_error = "Could not send tick batch (" + type(exc).__name__ + ")"
                        logging.warning("Could not send Exness tick batch: %s", type(exc).__name__)
                        self._schedule_subscription_retry(max(delay, self._ws_retry_delay_seconds))
                        return
            finally:
                with self._lock:
                    if self._subscription_batch_app is app:
                        self._subscription_batch_app = None
                    remaining = sorted(self._desired_symbols - self._subscribed)
                    current_app = self._ws_app
                if remaining and current_app is not None and time.monotonic() >= self._ws_retry_after:
                    self._queue_subscription_batches(current_app, remaining)

        threading.Thread(target=send_batches, name="exness-tick-batch-sender", daemon=True).start()

    def _load_api_limits(self, force_refresh: bool = False) -> dict[str, Any]:
        with self._lock:
            if self._api_limits is not None and time.time() - self._api_limits_at < 300 and not force_refresh:
                return self._api_limits
        access_point = self.ensure_ready()
        api_key, _, account_id, _, private_key = self._config()
        path = "/v1/configuration/accounts/" + account_id + "/limits"
        payload = self._get_json(access_point, path, api_key, private_key)
        limits = payload.get("limits", payload)
        if not isinstance(limits, dict):
            raise ExnessAPIError(502, "Exness returned invalid account rate limits")
        websocket_limits = limits.get("websocket", {})
        endpoints = websocket_limits.get("endpoints", []) if isinstance(websocket_limits, dict) else []
        tick_rate = None
        for endpoint in endpoints if isinstance(endpoints, list) else []:
            if not isinstance(endpoint, dict) or not str(endpoint.get("path", "")).endswith("/ws/ticks"):
                continue
            rates = endpoint.get("subscription_operation_rate", {})
            if isinstance(rates, dict):
                candidate = rates.get("ticks") or rates.get("subscribe") or rates.get("subscription")
                if isinstance(candidate, dict):
                    tick_rate = candidate
                    break
        with self._lock:
            self._api_limits = limits
            self._api_limits_at = time.time()
            self._tick_subscription_rate = tick_rate
        if tick_rate:
            logging.warning("Loaded Exness ticks subscription token bucket: %s", json.dumps(tick_rate, sort_keys=True))
        else:
            logging.warning("Exness account limits did not include a ticks subscription rate; conservative backoff will be used")
        return limits

    def _schedule_subscription_retry(self, wait_seconds: float):
        with self._lock:
            if self._subscription_retry_scheduled:
                return
            self._subscription_retry_scheduled = True

        def retry():
            # Leave a small margin beyond the server token-refill estimate so
            # the retry cannot race the refill boundary or an active batch sender.
            time.sleep(max(0.25, wait_seconds) + 0.5)
            with self._lock:
                self._subscription_retry_scheduled = False
                desired = sorted(self._desired_symbols)
            if desired:
                try:
                    self._load_api_limits(force_refresh=True)
                except ExnessAPIError as exc:
                    logging.warning("Could not refresh Exness limits after tick rate limit: %s", exc.detail)
                try:
                    self._start_streams(desired)
                except ExnessAPIError as exc:
                    logging.warning("Exness delayed tick subscription retry failed: %s", exc.detail)

        threading.Thread(target=retry, name="exness-tick-subscription-retry", daemon=True).start()

    def instrument_catalogue(self, force_refresh: bool = False) -> dict[str, Any]:
        """Return the complete account instrument list and its currently tradable subset."""
        with self._lock:
            cached = self._instrument_catalogue
            cache_age = time.time() - self._instrument_catalogue_at
            if cached is not None and cache_age < 300 and not force_refresh:
                result = {**cached, "cached": True, "cache_age_seconds": round(cache_age, 1)}
                try:
                    self._start_streams(result.get("market_data_instruments", []))
                except ExnessAPIError as exc:
                    logging.warning("Exness cached watchlist subscription could not start: %s", exc.detail)
                return result

        access_point = self.ensure_ready()
        api_key, _, account_id, _, private_key = self._config()

        def fetch_list(tradable_only: bool) -> list[str]:
            query = urllib.parse.urlencode({"tradable_only": "true" if tradable_only else "false"})
            path = "/v1/configuration/accounts/" + account_id + "/instruments?" + query
            payload = self._get_json(access_point, path, api_key, private_key)
            values = payload.get("instruments")
            if not isinstance(values, list):
                raise ExnessAPIError(502, "Exness returned an invalid account instrument catalogue")
            result = []
            seen = set()
            for value in values:
                if not isinstance(value, str):
                    continue
                symbol = value.strip()
                if not re.fullmatch(r"[A-Za-z0-9._-]{1,11}", symbol):
                    continue
                key = symbol.upper()
                if key not in seen:
                    seen.add(key)
                    result.append(symbol)
            return sorted(result, key=str.upper)

        # Keep provider-confirmed unsupported symbols excluded across forced
        # catalogue refreshes. Otherwise each health scan resubscribes invalid
        # aliases and repeats MARKET_INSTRUMENT_NOT_FOUND. A service restart
        # naturally clears this process-local cache and permits a fresh retry.
        all_instruments = fetch_list(False)
        tradable_instruments = fetch_list(True)
        tradable = {item.upper() for item in tradable_instruments}
        now = datetime.now(timezone.utc).isoformat()
        market_data_instruments = [
            item for item in tradable_instruments
            if self.supported_symbol(item) and item.upper() not in self._rejected_symbols
            and self.market_session(item) != "CLOSED_WEEKEND"
        ]
        result = {
            "provider": "Exness",
            "source": "Exness Trading API account instrument catalogue",
            "account_verified": True,
            "tradable_only_filter": False,
            "instruments": [
                {"symbol": item, "tradable": item.upper() in tradable,
                 "market_data_supported": self.supported_symbol(item) and item.upper() not in self._rejected_symbols}
                for item in all_instruments
            ],
            "count": len(all_instruments),
            "tradable_count": len(tradable),
            "market_data_supported_count": sum(1 for item in all_instruments if self.supported_symbol(item) and item.upper() not in self._rejected_symbols),
            "market_data_instruments": market_data_instruments,
            "tradable_instruments": tradable_instruments,
            "stocks_api_restricted": True,
            "updated_at": now,
            "cache_ttl_seconds": 300,
        }
        try:
            self._start_streams(market_data_instruments)
        except ExnessAPIError as exc:
            logging.warning("Exness watchlist subscription could not start: %s", exc.detail)
        with self._lock:
            self._instrument_catalogue = result
            self._instrument_catalogue_at = time.time()
        return {**result, "cached": False, "cache_age_seconds": 0}

    def instrument_conditions(self, symbol: str) -> dict[str, Any]:
        """Fetch exact account-specific Exness trading conditions for one symbol."""
        requested = str(symbol or "").strip().upper()
        if not re.fullmatch(r"[A-Z0-9._-]{1,11}", requested):
            raise ExnessAPIError(400, "A valid exact Exness broker symbol is required.")
        access_point = self.ensure_ready()
        api_key, _, account_id, _, private_key = self._config()
        path = (
            "/v1/configuration/accounts/" + account_id + "/instruments/"
            + urllib.parse.quote(requested, safe="") + "/conditions"
        )
        payload = self._get_json(access_point, path, api_key, private_key)
        if not isinstance(payload, dict):
            raise ExnessAPIError(502, "Exness returned invalid instrument conditions.")
        return payload
    def _start_stream(self, symbol: str):
        self._start_streams([symbol])

    def _start_streams(self, symbols: list[str] | tuple[str, ...]):
        requested = sorted({
            str(item).strip().upper() for item in symbols
            if isinstance(item, str) and self.supported_symbol(item)
            and str(item).strip().upper() not in self._rejected_symbols
            and self.market_session(item) != "CLOSED_WEEKEND"
        }, key=str.upper)
        if not requested:
            return
        if websocket is None:
            raise ExnessAPIError(503, "WebSocket dependency is unavailable")
        try:
            self._load_api_limits()
        except ExnessAPIError as exc:
            logging.warning("Could not refresh Exness API limits before ticks subscription: %s", exc.detail)
        access_point = self.ensure_ready()
        api_key, _, account_id, _, private_key = self._config()
        path = "/v1/server-events/accounts/" + account_id + "/ws/ticks"
        ws_url = "wss://" + urllib.parse.urlsplit(access_point).netloc + path
        with self._lock:
            self._desired_symbols.update(requested)
            if time.monotonic() < self._ws_retry_after:
                return
            desired = sorted(self._desired_symbols)
            new_symbols = [item for item in desired if item.upper() not in self._subscribed]
            if self._ws_thread and self._ws_thread.is_alive():
                app = self._ws_app
                if app and new_symbols:
                    self._queue_subscription_batches(app, new_symbols)
                return
            self._ws_state = "connecting"

        def on_open(app):
            with self._lock:
                self._ws_state = "connected"
                self._last_ws_error = None
                instruments = sorted(self._desired_symbols)
                can_send = time.monotonic() >= self._ws_retry_after
            if instruments and can_send:
                self._queue_subscription_batches(app, instruments)
                logging.warning("Queued Exness tick watchlist: %s instruments", len(instruments))

        def on_message(app, message):
            try:
                payload = json.loads(message)
                rows = payload if isinstance(payload, list) else [payload]
                for row in rows:
                    if not isinstance(row, dict):
                        continue
                    # Subscription acknowledgements and other control responses
                    # are valid WebSocket messages, but are not price ticks.
                    if not all(key in row for key in ("instrument", "bid", "ask")):
                        if self._is_success_ws_ack(row):
                            with self._lock:
                                self._pending_subscriptions.pop(str(row.get("id", "")), None)
                                self._last_ws_error = None
                                self._ws_retry_delay_seconds = 1.0
                            logging.warning("Exness tick subscription acknowledged (request %s); subscribed watchlist size=%s",
                                            row.get("id", "unknown"), len(self._subscribed))
                        elif "error_message" in row or "code" in row:
                            detail = str(row.get("error_message") or row.get("description") or row.get("code"))
                            if self._is_ws_rate_limit_error(row):
                                wait = self._subscription_refill_seconds(self._tick_subscription_rate)
                                with self._lock:
                                    request_id = str(row.get("id", ""))
                                    failed_symbols = self._pending_subscriptions.pop(request_id, None)
                                    if failed_symbols is None:
                                        self._subscribed.clear()
                                    else:
                                        self._subscribed.difference_update(failed_symbols)
                                    wait = max(wait, self._ws_retry_delay_seconds)
                                    self._ws_retry_after = time.monotonic() + wait
                                    self._ws_retry_delay_seconds = min(wait * 2, 120.0)
                                    self._last_ws_error = "Exness tick subscription rate limited; retrying in " + str(round(wait, 1)) + "s"
                                logging.warning("Exness tick subscription rate limited; retrying after %.1fs for %s instruments", wait, len(self._desired_symbols))
                                self._schedule_subscription_retry(wait)
                            else:
                                with self._lock:
                                    failed_symbols = self._pending_subscriptions.pop(str(row.get("id", "")), None)
                                    self._last_ws_error = "Exness tick stream error: " + detail[:160]
                                if failed_symbols:
                                    # With single-symbol subscription requests, isolate
                                    # unavailable symbols instead of retrying a bad batch
                                    # forever and blocking the rest of the watchlist.
                                    for failed_symbol in failed_symbols:
                                        self._mark_symbol_unavailable(failed_symbol, detail[:80])
                            logging.warning("Exness tick stream reported an API error: %s", detail[:160])
                        continue
                    instrument = str(row.get("instrument") or "").upper()
                    bid, ask = float(row["bid"]), float(row["ask"])
                    stamp = row.get("timestamp")
                    if not instrument or bid <= 0 or ask < bid:
                        continue
                    with self._lock:
                        received_at = datetime.now(timezone.utc).isoformat()
                        first_tick = instrument not in self._quotes
                        self._quotes[instrument] = {
                            "symbol": instrument, "bid": bid, "ask": ask,
                            "price": (bid + ask) / 2, "spread": ask - bid,
                            "provider": "Exness", "updated_at": stamp or received_at,
                            "received_at": received_at,
                            "price_basis": "Exness account Bid/Ask quote",
                        }
                    if first_tick:
                        logging.warning("Received first Exness live tick for %s", instrument)
            except (ValueError, TypeError, json.JSONDecodeError):
                logging.warning("Ignored malformed Exness tick payload (invalid JSON or price fields)")

        def on_error(app, error):
            logging.warning("Exness WebSocket error: %s", type(error).__name__)
            with self._lock:
                self._ws_state = "error"
                self._last_ws_error = "WebSocket error (" + type(error).__name__ + ")"

        def on_close(app, status_code, message):
            with self._lock:
                self._ws_state = "disconnected"
                if self._ws_app is app:
                    self._ws_app = None
                self._subscribed.clear()
                self._pending_subscriptions.clear()
                if self._subscription_batch_app is app:
                    self._subscription_batch_app = None
                if status_code is not None:
                    self._last_ws_error = "WebSocket closed (code " + str(status_code) + ")"

        def run():
            delay = 2
            while True:
                try:
                    # A fresh timestamp/signature is required for every WebSocket handshake.
                    headers = _signed_get_headers(api_key, private_key, path)
                    headers.pop("Accept", None)
                    app = websocket.WebSocketApp(
                        ws_url, header=headers, on_open=on_open,
                        on_message=on_message, on_error=on_error, on_close=on_close,
                    )
                    with self._lock:
                        self._ws_app = app
                    app.run_forever(ping_interval=20, ping_timeout=10)
                except Exception as exc:
                    logging.warning("Exness WebSocket reconnect: %s", type(exc).__name__)
                with self._lock:
                    if self._ws_app is app:
                        self._ws_app = None
                    self._subscribed.clear()
                    self._pending_subscriptions.clear()
                    if self._subscription_batch_app is app:
                        self._subscription_batch_app = None
                    self._ws_state = "reconnecting"
                time.sleep(delay)
                delay = min(delay * 2, 30)

        thread = threading.Thread(target=run, name="exness-market-feed", daemon=True)
        with self._lock:
            self._ws_thread = thread
        thread.start()

    def quote(self, symbol: str) -> dict[str, Any]:
        requested = str(symbol or "").strip().upper()
        if not re.fullmatch(r"[A-Z0-9._-]{1,11}", requested) or not self.supported_symbol(requested):
            raise ExnessAPIError(400, "This instrument is outside the supported Exness market-data scope.")
        if self.market_session(requested) == "CLOSED_WEEKEND":
            raise ExnessAPIError(423, "MARKET_CLOSED: This Exness market is closed for the weekend. Bid/Ask quotes are unavailable until trading reopens.")
        with self._lock:
            if requested in self._rejected_symbols:
                raise ExnessAPIError(404, "Exness did not provide live market data for this instrument.")
        self._start_stream(requested)
        with self._lock:
            quote = self._quotes.get(requested)
            state = self._ws_state
        if not quote:
            raise ExnessAPIError(503, "Exness live tick stream is " + state + "; waiting for the first quote.")
        result = dict(quote)
        try:
            received = datetime.fromisoformat(str(result.get("received_at", "")).replace("Z", "+00:00"))
            if received.tzinfo is None:
                received = received.replace(tzinfo=timezone.utc)
            age = max(0.0, (datetime.now(timezone.utc) - received.astimezone(timezone.utc)).total_seconds())
        except (TypeError, ValueError, OverflowError):
            age = None
        result["age_seconds"] = round(age, 1) if age is not None else None
        result["stale"] = age is None or age > 15
        return result

    def candles(
        self, symbol: str, timeframe: str, limit: int,
        start: datetime | None = None, end: datetime | None = None,
    ) -> dict[str, Any]:
        requested = str(symbol or "").strip().upper()
        tf = (timeframe or "").upper()
        if not re.fullmatch(r"[A-Z0-9._-]{1,11}", requested) or not self.supported_symbol(requested):
            raise ExnessAPIError(400, "This instrument is outside the supported Exness market-data scope.")
        if start is None and end is None and self.market_session(requested) == "CLOSED_WEEKEND":
            raise ExnessAPIError(423, "MARKET_CLOSED: Live candles are unavailable while this Exness market is closed for the weekend.")
        if tf not in self.TIMEFRAMES:
            raise ExnessAPIError(400, "Unsupported Exness candle timeframe.")
        if (start is None) != (end is None):
            raise ExnessAPIError(400, "Historical candle requests require both start and end timestamps.")
        access_point = self.ensure_ready()
        api_key, _, account_id, _, private_key = self._config()
        seconds = self.TIMEFRAMES[tf]
        if start is not None and end is not None:
            if start.tzinfo is None or end.tzinfo is None or end <= start:
                raise ExnessAPIError(400, "Historical candle range must use timezone-aware timestamps with end after start.")
            # Fetch extra history so provider gaps or boundary rounding do not consume the 52 valid warm-up candles required by the backtest.
            fetch_start = start - timedelta(seconds=100 * seconds)
            requested_count = math.ceil((end - fetch_start).total_seconds() / seconds) + 2
            if requested_count > 1000:
                raise ExnessAPIError(400, "The selected historical range exceeds the 1,000-candle provider limit.")
            # Exness requires either from+to OR from+count; never send all three.
            # The extended from timestamp includes a 48-candle buffer; the backtest still validates at least 52 closed warm-up candles.
            query_values = {
                "instrument": requested, "timeframe": tf,
                "from": fetch_start.astimezone(timezone.utc).isoformat(timespec="seconds"),
                "to": end.astimezone(timezone.utc).isoformat(timespec="seconds"),
                "price_type": "bid",
            }
        else:
            fetch_start = datetime.now(timezone.utc) - timedelta(seconds=seconds * limit)
            query_values = {
                "instrument": requested, "timeframe": tf,
                "from": fetch_start.isoformat(timespec="seconds"),
                "count": str(limit), "price_type": "bid",
            }
        query = urllib.parse.urlencode(query_values)
        path = "/v1/market-data/accounts/" + account_id + "/candles?" + query
        payload = self._get_json(access_point, path, api_key, private_key)
        candles_by_time = {}
        rejected_candles = 0
        rows = payload.get("candles", [])
        if not isinstance(rows, list):
            rows = []
        for row in rows:
            try:
                if not isinstance(row, dict):
                    raise ValueError("Candle row must be an object")
                stamp = datetime.fromisoformat(str(row["time"]).replace("Z", "+00:00"))
                if stamp.tzinfo is None:
                    stamp = stamp.replace(tzinfo=timezone.utc)
                timestamp = int(stamp.timestamp() * 1000)
                values = {
                    key: float(row[key])
                    for key in ("open", "high", "low", "close")
                }
                if timestamp <= 0 or not all(math.isfinite(value) and value > 0 for value in values.values()):
                    raise ValueError("Candle timestamp or OHLC values are invalid")
                high, low = values["high"], values["low"]
                if high < max(values["open"], values["close"], low):
                    raise ValueError("Candle high is below another OHLC value")
                if low > min(values["open"], values["close"], high):
                    raise ValueError("Candle low is above another OHLC value")
                # Crypto candles can be volatile, but an isolated OHLC range above
                # 25% of its close is almost always a malformed provider bar (for
                # example, a BTC candle mixing a four-digit value with a ~49k quote).
                # Reject it rather than letting one bad wick distort the chart scale.
                if self.is_crypto_symbol(requested) and (high - low) / values["close"] > 0.25:
                    raise ValueError("Crypto candle range is an implausible outlier")
                volume = float(row.get("volume") or 0)
                if not math.isfinite(volume) or volume < 0:
                    volume = 0.0
                candles_by_time[timestamp] = {
                    "timestamp": timestamp, **values, "volume": volume,
                }
            except (KeyError, TypeError, ValueError, OverflowError, OSError):
                rejected_candles += 1
        candles = [candles_by_time[key] for key in sorted(candles_by_time)]
        return {
            "symbol": requested, "timeframe": tf, "provider": "Exness",
            "candles": candles, "count": len(candles),
            "rejected_candles": rejected_candles,
            "updated_at": datetime.now(timezone.utc).isoformat(),
            "price_basis": "Exness broker bid candles",
        }


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


exness_feed = ExnessMarketFeed()
