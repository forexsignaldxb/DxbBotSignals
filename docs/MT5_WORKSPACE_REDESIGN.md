# MT5-Style Workspace Redesign

Status: approved requirements; implementation must be delivered in small, testable changes.

## Product scope
DXB BOT SIGNALS remains a private, single-owner, read-only market-analysis workspace. Do not add public registration, customer accounts, subscriptions, multi-user features, or trade execution.

## Shared navigation
- Market Watch: instrument directory grouped by Forex, Commodities, Metals, Crypto, and Stocks.
- Charts: multi-instrument chart workspace. Each open chart tab retains its own symbol, timeframe, chart preferences, and overlays.
- Signals: separate signal feed and signal history; selecting a signal may open its instrument chart.
- Settings: appearance, chart defaults, watchlist, and workspace preferences.

## Instrument catalogue and provider constraints
- Prefer the connected Exness account's eligible instrument catalogue and verified instrument metadata.
- Do not assume all categories are available from one Exness API. Show source and availability per instrument.
- Exness Trading API eligibility depends on account type. If the owner cannot identify their account type, provide read-only connection diagnostics and clear setup guidance.
- Stocks and any instruments unavailable through the Exness Trading API require an explicitly configured, separately licensed data provider. Never label third-party data as Exness data.
- Keep unsupported/unverified instruments visible only as unavailable or omit them; never fabricate symbols, quotes, candles, or spreads.

## Chart requirements
- Match the professional MT5 chart workflow: candlesticks, OHLC/crosshair, bid/ask reference lines, price/time scales, zoom, pan, drawing tools, and indicator controls.
- Support MT5 periods: M1, M2, M3, M4, M5, M6, M10, M12, M15, M20, M30, H1, H2, H3, H4, H6, H8, H12, D1, W1, MN1.
- Verify actual provider candle-period support and use documented aggregation only when needed; do not present unsupported intervals as broker-native.
- Multi-chart tabs must preserve independent settings and avoid opening an unbounded number of high-frequency data streams. Start with a sensible cap and request data only for the active chart plus a limited background set.

## Appearance and preferences
- Dark, Light, and System appearance modes.
- Apply consistently to Android and website; store locally and synchronize only through the authenticated owner profile if a suitable private preference store is available.
- Chart-specific preferences: bullish/bearish candle colors, background, grid, bid/ask lines, auto-scroll, chart shift, and indicator visibility.
- Workspace preferences: default timeframe, watchlist, open chart tabs, and last selected section.
- Never store credentials, API signing keys, or master passcodes in preferences or client-side source.

## Delivery and safety gates
1. Inspect and fix any reproducible Android runtime crash before publishing a new APK. A lack of telemetry is not proof of no crash.
2. Implement the shared theme/settings foundation and verify on web and physical Android.
3. Implement category-based Market Watch using verified instrument metadata.
4. Implement independent multi-chart tabs and full timeframe selector.
5. Validate each data source, spread, quote freshness, and candle timestamps.
6. Run type checks, lint/tests, web build, and Android physical-device smoke tests before release.
7. Do not deploy or create a new APK until tests pass. Keep website and Android behavior aligned.

## Existing strategy constraints
Keep the approved Supertrend ATR 20 / factor 2.0 and existing strategy configuration. Do not invent or enable unapproved BUY/SELL trigger rules. No automatic order placement.
