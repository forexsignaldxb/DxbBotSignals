"""Classic Pivot Points Standard calculated from the previous completed D1 candle."""
def pivot_points_standard(high: float, low: float, close: float) -> dict[str, float]:
    if high < low:
        raise ValueError("High cannot be lower than low")
    p = (high + low + close) / 3.0
    levels = {
        "P": p,
        "R1": 2*p-low, "S1": 2*p-high,
        "R2": p+(high-low), "S2": p-(high-low),
        "R3": high+2*(p-low), "S3": low-2*(high-p),
    }
    return {key: round(value, 5) for key, value in levels.items()}

def pivots_from_previous_day(candle: dict) -> dict[str, float]:
    return pivot_points_standard(float(candle["high"]), float(candle["low"]), float(candle["close"]))
