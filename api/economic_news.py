"""Official-source US macroeconomic data for the private DXB Forex workspace.

BLS and FRED are public statistical sources. This module displays observations and
release schedules; it does not manufacture market-consensus forecasts or trade signals.
"""
from __future__ import annotations

import csv
import io
import json
import logging
import threading
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

_CACHE: dict[str, object] = {"at": 0.0, "data": None}
_LOCK = threading.Lock()
_CACHE_TTL = 900
_BLS_URL = "https://api.bls.gov/publicAPI/v2/timeseries/data/"
_BLS_SERIES = {
    "CUSR0000SA0": {"key": "cpi", "name": "Consumer Price Index (CPI)", "unit": "index", "group": "Inflation"},
    "CUSR0000SA0L1E": {"key": "core_cpi", "name": "Core CPI (less food and energy)", "unit": "index", "group": "Inflation"},
    "CES0000000001": {"key": "payrolls", "name": "Nonfarm payroll employment", "unit": "thousand jobs", "group": "Employment"},
    "LNS14000000": {"key": "unemployment", "name": "Unemployment rate", "unit": "%", "group": "Employment"},
    "CES0500000003": {"key": "hourly_earnings", "name": "Average hourly earnings", "unit": "USD/hour", "group": "Wages"},
    "CES0500000002": {"key": "weekly_hours", "name": "Average weekly hours", "unit": "hours", "group": "Wages"},
}
_FRED_SERIES = {
    "FEDFUNDS": {"key": "fed_funds", "name": "Effective federal funds rate", "unit": "%", "group": "Interest Rates"},
    "DFEDTARU": {"key": "fed_target_upper", "name": "Federal funds target range — upper bound", "unit": "%", "group": "Interest Rates"},
    "DFEDTARL": {"key": "fed_target_lower", "name": "Federal funds target range — lower bound", "unit": "%", "group": "Interest Rates"},
    "RSXFS": {"key": "retail_sales", "name": "Retail sales and food services", "unit": "USD millions", "group": "US Demand & Supply"},
    "INDPRO": {"key": "industrial_production", "name": "Industrial production index", "unit": "index", "group": "US Demand & Supply"},
    "BUSINV": {"key": "business_inventories", "name": "Business inventories", "unit": "USD billions", "group": "US Demand & Supply"},
    "WCESTUS1": {"key": "crude_inventories", "name": "US commercial crude oil inventories (excluding SPR)", "unit": "thousand barrels", "group": "US Demand & Supply"},
}
_SOURCES = {
    "BLS": "https://www.bls.gov/",
    "FRED": "https://fred.stlouisfed.org/",
    "FOMC": "https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm",
    "EIA": "https://www.eia.gov/petroleum/supply/weekly/",
}


def _request(url: str, data: bytes | None = None, content_type: str | None = None) -> bytes:
    headers = {"User-Agent": "DXB-BOT-SIGNALS/1.0", "Accept": "application/json,text/csv,text/calendar"}
    if content_type:
        headers["Content-Type"] = content_type
    request = urllib.request.Request(url, data=data, headers=headers)
    with urllib.request.urlopen(request, timeout=18) as response:
        return response.read()


def _period_label(item: dict) -> str:
    period = str(item.get("period", ""))
    year = str(item.get("year", ""))
    if period.startswith("M") and period[1:].isdigit():
        return f"{year}-{period[1:].zfill(2)}"
    return year


def _bls_observations() -> dict[str, list[dict]]:
    now = datetime.now(timezone.utc)
    payload = {
        "seriesid": list(_BLS_SERIES),
        "startyear": str(now.year - 2),
        "endyear": str(now.year),
    }
    raw = _request(_BLS_URL, json.dumps(payload).encode(), "application/json")
    result = json.loads(raw.decode("utf-8"))
    if result.get("status") != "REQUEST_SUCCEEDED":
        raise RuntimeError("BLS did not return a successful data response")
    return {row.get("seriesID"): row.get("data", []) for row in result.get("Results", {}).get("series", [])}


def _fred_observations(series_id: str) -> list[dict]:
    url = "https://fred.stlouisfed.org/graph/fredgraph.csv?id=" + series_id
    raw = _request(url).decode("utf-8-sig")
    rows = list(csv.DictReader(io.StringIO(raw)))
    output = []
    for row in rows:
        date = row.get("observation_date") or row.get("DATE") or ""
        value = row.get(series_id) or row.get("VALUE") or ""
        if not date or value in ("", ".", "NA"):
            continue
        try:
            output.append({"date": date, "value": float(value)})
        except ValueError:
            continue
    output.sort(key=lambda item: item["date"], reverse=True)
    return output


def _metric(meta: dict, observations: list[dict], source: str, mode: str = "level") -> dict:
    if not observations:
        return {"key": meta["key"], "name": meta["name"], "group": meta["group"],
                "status": "unavailable", "source": source, "unit": meta["unit"]}
    latest = observations[0]
    previous = observations[1] if len(observations) > 1 else None
    value = float(latest["value"])
    prior = float(previous["value"]) if previous else None
    actual = value
    change = value - prior if prior is not None else None
    if mode == "yoy":
        year_ago = next((x for x in observations if x.get("date") == (
            datetime.strptime(latest["date"], "%Y-%m").replace(year=datetime.strptime(latest["date"], "%Y-%m").year - 1).strftime("%Y-%m")
            if "-" in latest["date"] and len(latest["date"]) == 7 else ""
        )), None)
        if year_ago and float(year_ago["value"]):
            actual = (value / float(year_ago["value"]) - 1) * 100
            change = actual
    return {
        "key": meta["key"], "name": meta["name"], "group": meta["group"],
        "actual": round(actual, 4), "raw_value": round(value, 4),
        "previous": round(prior, 4) if prior is not None else None,
        "change": round(change, 4) if change is not None else None,
        "period": latest["date"], "unit": "%" if mode == "yoy" else meta["unit"],
        "source": source, "status": "available",
    }


def _bls_metric(meta: dict, rows: list[dict], mode: str = "level") -> dict:
    observations = []
    for row in rows:
        try:
            if row.get("period", "").startswith("M") and row.get("period") != "M13":
                observations.append({"date": _period_label(row), "value": float(row["value"])})
        except (KeyError, TypeError, ValueError):
            continue
    observations.sort(key=lambda x: x["date"], reverse=True)
    if not observations:
        return _metric(meta, [], "BLS", mode)
    latest = observations[0]
    previous = observations[1] if len(observations) > 1 else None
    value = latest["value"]
    prior = previous["value"] if previous else None
    actual = value
    change = value - prior if prior is not None else None
    unit = meta["unit"]
    display_previous = prior
    if mode == "yoy" and len(observations) >= 13 and observations[12]["value"]:
        actual = (value / observations[12]["value"] - 1) * 100
        unit = "%"
        if len(observations) >= 14 and observations[13]["value"]:
            display_previous = (observations[1]["value"] / observations[13]["value"] - 1) * 100
            change = actual - display_previous
        else:
            display_previous = None
            change = None
    if meta["key"] == "payrolls" and prior is not None:
        actual = value - prior
        display_previous = observations[1]["value"] - observations[2]["value"] if len(observations) > 2 else None
        change = actual - display_previous if display_previous is not None else actual
        unit = "thousand jobs added"
    return {"key": meta["key"], "name": meta["name"], "group": meta["group"],
            "actual": round(actual, 4), "raw_value": round(value, 4),
            "previous": round(display_previous, 4) if display_previous is not None else None,
            "change": round(change, 4) if change is not None else None,
            "period": latest["date"], "unit": unit, "source": "BLS",
            "status": "available"}


def _bls_calendar() -> list[dict]:
    raw = _request("https://www.bls.gov/schedule/news_release/bls.ics").decode("utf-8", "replace")
    now = datetime.now(timezone.utc)
    end = now + timedelta(days=120)
    events = []
    for block in raw.split("BEGIN:VEVENT")[1:]:
        summary = ""
        start = ""
        for line in block.splitlines():
            if line.startswith("SUMMARY:"):
                summary = line.split(":", 1)[1].replace("\\,", ",").strip()
            elif line.startswith("DTSTART"):
                start = line.split(":", 1)[-1].strip()
        if not summary or not start:
            continue
        try:
            if len(start) == 8:
                local = datetime.strptime(start, "%Y%m%d").replace(tzinfo=ZoneInfo("America/New_York"))
            else:
                local = datetime.strptime(start[:15], "%Y%m%dT%H%M%S").replace(tzinfo=ZoneInfo("America/New_York"))
            utc = local.astimezone(timezone.utc)
        except ValueError:
            continue
        if now <= utc <= end and any(word in summary.lower() for word in (
            "consumer price", "employment situation", "producer price", "employment cost",
            "real earnings", "job openings", "usual weekly earnings", "productivity"
        )):
            events.append({"title": summary, "release_at": utc.isoformat(),
                           "timezone": "America/New_York", "source": "BLS",
                           "url": "https://www.bls.gov/schedule/news_release/bls.ics"})
    events.sort(key=lambda x: x["release_at"])
    return events


def get_economic_news(force: bool = False) -> dict:
    now = time.time()
    with _LOCK:
        cached = _CACHE.get("data")
        if not force and cached and now - float(_CACHE.get("at", 0)) < _CACHE_TTL:
            return dict(cached)
    metrics = []
    errors = []
    try:
        bls = _bls_observations()
        for series_id, meta in _BLS_SERIES.items():
            mode = "yoy" if meta["key"] in ("cpi", "core_cpi") else "level"
            metrics.append(_bls_metric(meta, bls.get(series_id, []), mode))
    except Exception as exc:
        logging.warning("BLS economic data unavailable: %s", exc)
        errors.append("BLS observations temporarily unavailable")
        metrics.extend(_metric(meta, [], "BLS") for meta in _BLS_SERIES.values())
    for series_id, meta in _FRED_SERIES.items():
        try:
            metrics.append(_metric(meta, _fred_observations(series_id), "FRED"))
        except Exception as exc:
            logging.warning("FRED series %s unavailable: %s", series_id, exc)
            errors.append(meta["name"] + " temporarily unavailable")
            metrics.append(_metric(meta, [], "FRED"))
    try:
        calendar = _bls_calendar()
    except Exception as exc:
        logging.warning("BLS calendar unavailable: %s", exc)
        errors.append("BLS release calendar temporarily unavailable")
        calendar = []
    result = {
        "updated_at": datetime.now(timezone.utc).isoformat(),
        "refresh_interval_seconds": _CACHE_TTL,
        "metrics": metrics,
        "calendar": calendar,
        "sources": [
            {"name": "Bureau of Labor Statistics", "url": _SOURCES["BLS"]},
            {"name": "Federal Reserve Economic Data (FRED)", "url": _SOURCES["FRED"]},
            {"name": "Federal Open Market Committee calendar", "url": _SOURCES["FOMC"]},
            {"name": "US Energy Information Administration weekly petroleum report", "url": _SOURCES["EIA"]},
        ],
        "forecast_note": "Official public statistical sources do not publish a unified market-consensus forecast. Forecast values are intentionally not invented; consensus is shown as unavailable unless a licensed forecast provider is added.",
        "errors": errors,
    }
    with _LOCK:
        _CACHE.update({"at": now, "data": result})
    return result
