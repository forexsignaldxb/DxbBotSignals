"""Private owner-device push notifications for DXB BOT SIGNALS."""
from __future__ import annotations

import json
import logging
import os
import re
import urllib.error
import urllib.request
import urllib.parse
from typing import Any

DEFAULT_PREFERENCES = {
    "new_signal": True,
    "entry_reached": True,
    "tp1_reached": True,
    "sl_reached": True,
}
_ALLOWED_EVENTS = set(DEFAULT_PREFERENCES)


def _config() -> tuple[str, str]:
    base = os.getenv("SUPABASE_URL", "").rstrip("/")
    key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not base or not key:
        raise RuntimeError("Push notification storage is not configured.")
    return base, key


def _rest(path: str, method: str = "GET", payload: Any = None, prefer: str | None = None):
    base, key = _config()
    body = None if payload is None else json.dumps(payload, separators=(",", ":")).encode()
    headers = {"apikey": key, "Authorization": "Bearer " + key, "Accept": "application/json"}
    if body is not None:
        headers["Content-Type"] = "application/json"
    if prefer:
        headers["Prefer"] = prefer
    req = urllib.request.Request(base + path, data=body, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=15) as response:
            raw = response.read().decode()
            return json.loads(raw) if raw else None
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", "replace")[:300]
        logging.warning("Push notification storage HTTP %s: %s", exc.code, detail)
        raise RuntimeError("Push notification storage is temporarily unavailable.")
    except Exception:
        logging.exception("Push notification storage transport failed")
        raise RuntimeError("Push notification storage is temporarily unavailable.")


def register_device(user_id: str, expo_push_token: str) -> dict[str, Any]:
    token = expo_push_token.strip()
    if not re.fullmatch(r"(ExpoPushToken|ExponentPushToken)\[[A-Za-z0-9_-]+\]", token):
        raise ValueError("The device did not return a valid Expo push token.")
    rows = _rest(
        "/rest/v1/dxb_push_devices?on_conflict=expo_push_token",
        "POST",
        {"user_id": user_id, "expo_push_token": token, "active": True},
        "resolution=merge-duplicates,return=representation",
    )
    return {"registered": bool(rows), "device_count": len(rows or [])}


def get_preferences(user_id: str) -> dict[str, bool]:
    query = urllib.parse.urlencode({"select": "preferences", "user_id": "eq." + user_id, "active": "eq.true"})
    rows = _rest("/rest/v1/dxb_push_devices?" + query)
    if not rows:
        return dict(DEFAULT_PREFERENCES)
    prefs = dict(DEFAULT_PREFERENCES)
    for row in rows:
        prefs.update({k: bool(v) for k, v in (row.get("preferences") or {}).items() if k in _ALLOWED_EVENTS})
    return prefs


def update_preferences(user_id: str, preferences: dict[str, bool]) -> dict[str, bool]:
    if set(preferences) - _ALLOWED_EVENTS:
        raise ValueError("Unsupported notification preference.")
    current = get_preferences(user_id)
    current.update({k: bool(v) for k, v in preferences.items()})
    query = urllib.parse.urlencode({"user_id": "eq." + user_id})
    _rest("/rest/v1/dxb_push_devices?" + query, "PATCH", {"preferences": current, "updated_at": __import__("datetime").datetime.now(__import__("datetime").timezone.utc).isoformat()})
    return current


def _send(messages: list[dict[str, Any]]) -> int:
    if not messages:
        return 0
    headers = {"Accept": "application/json", "Content-Type": "application/json"}
    access_token = os.getenv("EXPO_ACCESS_TOKEN", "").strip()
    if access_token:
        headers["Authorization"] = "Bearer " + access_token
    request = urllib.request.Request(
        "https://exp.host/--/api/v2/push/send",
        data=json.dumps(messages, separators=(",", ":")).encode(),
        headers=headers,
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            result = json.loads(response.read().decode() or "{}")
        tickets = result.get("data", [])
        accepted = sum(1 for ticket in tickets if ticket.get("status") == "ok")
        for ticket in tickets:
            if ticket.get("status") != "ok":
                logging.warning("Expo push ticket error: %s", ticket.get("message", "unknown"))
        return accepted
    except Exception:
        logging.exception("Expo push send failed")
        return 0


def send_signal_event(event_type: str, event_key: str, title: str, body: str,
                      signal_id: str | None = None, user_id: str | None = None) -> int:
    if event_type not in _ALLOWED_EVENTS:
        logging.warning("Ignoring unsupported push event type: %s", event_type)
        return 0
    try:
        event = {
            "event_key": event_key,
            "event_type": event_type,
            "signal_id": signal_id,
            "payload": {"title": title, "body": body},
        }
        inserted = _rest(
            "/rest/v1/dxb_push_events?on_conflict=event_key",
            "POST", event, "resolution=ignore-duplicates,return=representation",
        )
        if not inserted:
            return 0
        filters = {"select": "expo_push_token,preferences", "active": "eq.true"}
        if user_id:
            filters["user_id"] = "eq." + user_id
        rows = _rest("/rest/v1/dxb_push_devices?" + urllib.parse.urlencode(filters))
        messages = []
        for row in rows or []:
            prefs = dict(DEFAULT_PREFERENCES)
            prefs.update(row.get("preferences") or {})
            if prefs.get(event_type, False):
                messages.append({
                    "to": row["expo_push_token"],
                    "title": title,
                    "body": body,
                    "sound": "default",
                    "channelId": "trading-signals",
                    "data": {"screen": "Signals", "signalId": signal_id, "eventType": event_type},
                })
        return _send(messages)
    except Exception:
        logging.exception("Could not dispatch signal notification")
        return 0


def send_test_notification(user_id: str) -> int:
    query = urllib.parse.urlencode({
        "select": "expo_push_token",
        "user_id": "eq." + user_id,
        "active": "eq.true",
    })
    rows = _rest("/rest/v1/dxb_push_devices?" + query)
    messages = [{
        "to": row["expo_push_token"],
        "title": "DXB BOT SIGNALS — Test notification",
        "body": "Push delivery is working. This is a simulated test; no trade was placed.",
        "sound": "default",
        "channelId": "trading-signals",
        "data": {"screen": "Signals", "eventType": "test"},
    } for row in rows or []]
    if not messages:
        raise ValueError("No registered device found. Enable notifications on this phone first.")
    accepted = _send(messages)
    if accepted < 1:
        raise RuntimeError("Expo did not accept the test notification. Check Android push credentials and try again.")
    return accepted
