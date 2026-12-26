"""Offline historical replay for the current DXB baseline candidate rules.

This is deliberately isolated from the live scanner and has no broker order,
database-write, or signal-publication functionality. It evaluates baseline-v0.1
only; it is not the complete approved multi-indicator strategy.

CSV columns: timestamp,open,high,low,close[,volume]
Timestamp must be ISO-8601 with timezone or Unix seconds/milliseconds.
"""
from __future__ import annotations

import argparse
import csv
import json
import math
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterable

from indicators import analyse, atr

RULESET = "baseline-v0.1"
SUPER_TREND = {"atr_period": 20, "multiplier": 2.0}


def _timestamp(value: Any) -> int:
    if isinstance(value, (int, float)):
        number = float(value)
        return int(number / 1000 if number > 10_000_000_000 else number)
    text = str(value).strip()
    try:
        return int(datetime.fromisoformat(text.replace("Z", "+00:00")).timestamp())
    except ValueError:
        number = float(text)
        return int(number / 1000 if number > 10_000_000_000 else number)


def load_candles_csv(path: str | Path) -> list[dict[str, Any]]:
    candles: list[dict[str, Any]] = []
    with open(path, "r", newline="", encoding="utf-8-sig") as handle:
        reader = csv.DictReader(handle)
        required = {"timestamp", "open", "high", "low", "close"}
        if not reader.fieldnames or not required.issubset({x.strip().lower() for x in reader.fieldnames}):
            raise ValueError("CSV must contain timestamp,open,high,low,close columns.")
        for line, row in enumerate(reader, start=2):
            normalized = {str(k).strip().lower(): v for k, v in row.items() if k is not None}
            try:
                item = {
                    "time": _timestamp(normalized["timestamp"]),
                    "open": float(normalized["open"]),
                    "high": float(normalized["high"]),
                    "low": float(normalized["low"]),
                    "close": float(normalized["close"]),
                    "tick_volume": float(normalized.get("volume") or normalized.get("tick_volume") or 0),
                }
            except (KeyError, TypeError, ValueError) as exc:
                raise ValueError(f"Invalid candle data on CSV line {line}.") from exc
            _validate_candle(item, line)
            candles.append(item)
    candles.sort(key=lambda item: item["time"])
    if len(candles) < 52:
        raise ValueError("At least 52 candles are required for warm-up and a next-bar entry.")
    if len({item["time"] for item in candles}) != len(candles):
        raise ValueError("CSV contains duplicate candle timestamps.")
    return candles


def _validate_candle(candle: dict[str, Any], index: int) -> None:
    values = [candle[k] for k in ("open", "high", "low", "close")]
    if not all(math.isfinite(v) and v > 0 for v in values):
        raise ValueError(f"Candle {index} has a non-positive or non-finite OHLC price.")
    if candle["high"] < max(candle["open"], candle["close"], candle["low"]):
        raise ValueError(f"Candle {index} has an invalid high.")
    if candle["low"] > min(candle["open"], candle["close"], candle["high"]):
        raise ValueError(f"Candle {index} has an invalid low.")


def _in_window(stamp: int, start: int, end: int) -> bool:
    return start <= stamp < end


def run_backtest(
    candles: Iterable[dict[str, Any]],
    symbol: str,
    timeframe: str,
    start: str,
    end: str,
    spread: float = 0.0,
) -> dict[str, Any]:
    """Replay closed-bar candidates; entry occurs at the next bar open.

    start/end are timezone-aware ISO timestamps; end is exclusive. spread is
    an explicit full bid/ask spread in the instrument's quoted price units.
    Zero is permitted for plumbing tests but must not be treated as realistic
    trading costs. The engine assumes a constant spread because historical
    ask candles are not currently available in the Exness adapter.
    """
    if spread < 0 or not math.isfinite(spread):
        raise ValueError("spread must be a finite non-negative price amount.")
    start_dt = datetime.fromisoformat(start.replace("Z", "+00:00"))
    end_dt = datetime.fromisoformat(end.replace("Z", "+00:00"))
    if start_dt.tzinfo is None or end_dt.tzinfo is None or end_dt <= start_dt:
        raise ValueError("start and end must be timezone-aware and end must be after start.")
    start_ts, end_ts = int(start_dt.timestamp()), int(end_dt.timestamp())
    data = sorted((dict(c) for c in candles), key=lambda item: _timestamp(item.get("time", item.get("timestamp"))))
    normalized = []
    for index, candle in enumerate(data):
        item = {
            "time": _timestamp(candle.get("time", candle.get("timestamp"))),
            "open": float(candle["open"]), "high": float(candle["high"]),
            "low": float(candle["low"]), "close": float(candle["close"]),
            "tick_volume": float(candle.get("tick_volume", candle.get("volume", 0)) or 0),
        }
        _validate_candle(item, index)
        normalized.append(item)
    if len(normalized) < 52:
        raise ValueError("At least 52 candles including pre-window warm-up are required.")
    if len({c["time"] for c in normalized}) != len(normalized):
        raise ValueError("Duplicate candle timestamps are not allowed.")
    if any(normalized[i]["time"] >= normalized[i + 1]["time"] for i in range(len(normalized) - 1)):
        raise ValueError("Candle timestamps must be strictly increasing.")

    trades: list[dict[str, Any]] = []
    skipped_open = 0
    i = 50

    # Evaluate a new setup only after the prior position has fully exited.
    # The next bar after an exit is the earliest eligible new signal bar.
    while i < len(normalized) - 1:
        signal_bar = normalized[i]
        next_bar = normalized[i + 1]
        if not _in_window(signal_bar["time"], start_ts, end_ts):
            i += 1
            continue
        history = normalized[: i + 1]
        analysis = analyse(history, [])
        direction = "BUY" if analysis["signal"] == "BUY_CANDIDATE" else (
            "SELL" if analysis["signal"] == "SELL_CANDIDATE" else None
        )
        atr_value = atr(history, 14)
        if direction is None or not atr_value or atr_value <= 0:
            i += 1
            continue

        entry = next_bar["open"] + spread if direction == "BUY" else next_bar["open"]
        risk = 1.5 * atr_value
        stop = entry - risk if direction == "BUY" else entry + risk
        target = entry + 3.0 * atr_value if direction == "BUY" else entry - 3.0 * atr_value
        trade = {
            "symbol": symbol.upper(), "timeframe": timeframe.upper(), "direction": direction,
            "signal_time": signal_bar["time"], "entry_time": next_bar["time"],
            "entry": entry, "stop_loss": stop, "take_profit": target,
            "risk": risk, "spread_assumption": spread,
        }
        # Process the entry bar too; conservative stop-first if both levels
        # are touched within one OHLC candle because tick order is unavailable.
        exited = False
        for j in range(i + 1, len(normalized)):
            bar = normalized[j]
            if direction == "BUY":
                stop_hit = bar["low"] <= stop
                target_hit = bar["high"] >= target
                if stop_hit:
                    exit_price = min(stop, bar["open"])
                    outcome = "SL"
                elif target_hit:
                    exit_price = target
                    outcome = "TP"
                else:
                    skipped_open += 1
                    continue
                pnl = exit_price - entry
            else:
                ask_high, ask_low = bar["high"] + spread, bar["low"] + spread
                stop_hit = ask_high >= stop
                target_hit = ask_low <= target
                if stop_hit:
                    exit_price = max(stop, bar["open"] + spread)
                    outcome = "SL"
                elif target_hit:
                    exit_price = target
                    outcome = "TP"
                else:
                    skipped_open += 1
                    continue
                pnl = entry - exit_price
            trades.append({
                **trade, "exit_time": bar["time"], "exit": exit_price,
                "outcome": outcome, "pnl_price": pnl,
                "r_multiple": pnl / risk if risk else 0.0,
                "bars_held": j - i,
                "same_bar_stop_target_ambiguity": bool(stop_hit and target_hit),
            })
            i = j + 1
            exited = True
            break
        if not exited:
            # Open trade is not silently counted as a win/loss. Mark to market
            # at the final available close using the conservative executable side.
            last = normalized[-1]
            exit_price = last["close"] if direction == "BUY" else last["close"] + spread
            pnl = exit_price - entry if direction == "BUY" else entry - exit_price
            trades.append({
                **trade, "exit_time": last["time"], "exit": exit_price,
                "outcome": "OPEN_AT_DATA_END", "pnl_price": pnl,
                "r_multiple": pnl / risk if risk else 0.0,
                "bars_held": len(normalized) - 1 - i,
                "same_bar_stop_target_ambiguity": False,
            })
            break

    closed = [t for t in trades if t["outcome"] in ("TP", "SL")]
    wins = sum(1 for t in closed if t["r_multiple"] > 0)
    losses = sum(1 for t in closed if t["r_multiple"] < 0)
    breakeven = sum(1 for t in closed if t["r_multiple"] == 0)
    gross_profit_r = sum(t["r_multiple"] for t in closed if t["r_multiple"] > 0)
    gross_loss_r = abs(sum(t["r_multiple"] for t in closed if t["r_multiple"] < 0))
    net_closed_r = sum(t["r_multiple"] for t in closed)
    profit_factor = round(gross_profit_r / gross_loss_r, 4) if gross_loss_r > 0 else None
    expectancy_r = round(net_closed_r / len(closed), 4) if closed else None
    total_r = sum(t["r_multiple"] for t in trades)
    equity = 0.0
    peak = 0.0
    max_drawdown_r = 0.0
    for trade in trades:
        equity += trade["r_multiple"]
        peak = max(peak, equity)
        max_drawdown_r = max(max_drawdown_r, peak - equity)

    return {
        "symbol": symbol.upper(), "timeframe": timeframe.upper(),
        "period_start": start, "period_end_exclusive": end,
        "ruleset": RULESET, "supertrend": SUPER_TREND,
        "strategy_status": "EXPERIMENTAL_BASELINE_NOT_FULL_APPROVED_STRATEGY",
        "data_source_assumption": "OHLC input; spread is a constant user-supplied assumption; no historical Ask candles.",
        "spread_price_units": spread,
        "candles_loaded": len(normalized),
        "signals_executed": len(trades),
        "closed_trades": len(closed),
        "wins": wins, "losses": losses, "breakeven": breakeven,
        "win_rate_percent": round(wins / len(closed) * 100, 2) if closed else None,
        "gross_profit_r": round(gross_profit_r, 4),
        "gross_loss_r": round(gross_loss_r, 4),
        "profit_factor": profit_factor,
        "expectancy_r": expectancy_r,
        "net_closed_r_multiple": round(net_closed_r, 4),
        "net_r_multiple_including_open_mark_to_market": round(total_r, 4),
        "max_drawdown_r": round(max_drawdown_r, 4),
        "open_at_data_end": sum(1 for t in trades if t["outcome"] == "OPEN_AT_DATA_END"),
        "bars_skipped_while_position_open": skipped_open,
        "trades": trades,
        "warnings": [
            "This replays baseline-v0.1 (SMA20/50 plus Supertrend 20/2), not the full approved multi-indicator strategy.",
            "Historical Ask candles and variable historical spread are unavailable in the current adapter; spread is modelled as a constant input.",
            "If stop and target are both touched in one OHLC candle, the stop is assumed first.",
            "The engine uses next-candle-open entries and completed candles only to avoid look-ahead.",
            "Results are research output, not a prediction or proof of future profitability.",
        ],
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Run an offline DXB baseline strategy backtest from OHLC CSV.")
    parser.add_argument("csv", help="CSV with timestamp,open,high,low,close[,volume]")
    parser.add_argument("--symbol", required=True)
    parser.add_argument("--timeframe", required=True)
    parser.add_argument("--start", required=True, help="Timezone-aware ISO start, e.g. 2026-12-19T00:00:00+04:00")
    parser.add_argument("--end", required=True, help="Timezone-aware ISO exclusive end")
    parser.add_argument("--spread", type=float, default=0.0, help="Full bid/ask spread in price units; default 0 is not realistic.")
    parser.add_argument("--output", default="backtest-report.json")
    args = parser.parse_args()
    candles = load_candles_csv(args.csv)
    report = run_backtest(candles, args.symbol, args.timeframe, args.start, args.end, args.spread)
    Path(args.output).write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps({k: v for k, v in report.items() if k != "trades"}, indent=2))
    print(f"Full trade ledger saved to {args.output}")


if __name__ == "__main__":
    main()
