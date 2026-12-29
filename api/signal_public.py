"""Whitelisted signal fields safe for a future signals-only user view."""

PUBLIC_SIGNAL_FIELDS = (
    "id",
    "symbol",
    "market_category",
    "direction",
    "timeframe",
    "entry_price",
    "stop_loss",
    "take_profit",
    "status",
    "market_data_source",
    "created_at",
    "updated_at",
    "closed_at",
)


def public_signal_payload(signal):
    """Return only published trade details; never expose strategy internals."""
    if not isinstance(signal, dict):
        return {}
    return {key: signal[key] for key in PUBLIC_SIGNAL_FIELDS if key in signal}
