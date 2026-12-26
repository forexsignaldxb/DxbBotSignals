# DXB BOT SIGNALS — Native Android app

The Android app is a native Expo + React Native application. It is not a WebView and does not display the website inside the app. It has its own mobile-first screens and navigation while sharing the existing Supabase identity and Render API.

## Current app direction

- Native bottom tabs: Dashboard, Signals, Charts, Account.
- Dark mobile interface with touch-friendly controls.
- Supabase email/password authentication using the existing project.
- Exness live Bid / Ask quote and historical candle endpoints.
- Supported market scope: forex, crypto, gold and silver only.
- No MT5 bridge, central MT5 feed, SiftingIO fallback, or MT5 account panel in the new mobile experience.
- Signals have a dedicated tab. It displays only records returned by the new Exness-based signal API; it must not use the legacy `/v1/signals` endpoint because that endpoint reads the old central MT5 in-memory feed.

## Configuration

Copy `.env.example` to `.env` in this folder and set:

- `EXPO_PUBLIC_API_URL=https://dxbbotsignals.onrender.com`
- `EXPO_PUBLIC_SUPABASE_URL=https://gqdrqgzkivbkzfwlljnd.supabase.co`
- `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=` your project's Supabase publishable key.

Never put a Supabase service-role key, Exness API credentials/private signing key, or other server secret in the mobile app or an `EXPO_PUBLIC_*` variable.

## Existing backend integration

- `GET /v1/market/exness/quote?symbol=EURUSD`
- `GET /v1/market/exness/candles?symbol=EURUSD&timeframe=M15&limit=300`
- `GET /v1/signals/exness`
- `GET /v1/signals/exness/{signal_id}`

The app sends the signed-in Supabase access token as a Bearer token. The API checks account and subscription permissions.

## Signal API dependency

The dedicated Signals UI uses the Exness-only `GET /v1/signals/exness` endpoint. The API persists signal records in `public.trading_signals`, generates candidates from completed Exness candles, and monitors active signal exits from live Exness Bid/Ask ticks. BUY exits are checked against Bid; SELL exits are checked against Ask. Supported lifecycle values are ACTIVE, TP_HIT, SL_HIT, CLOSED, CANCELLED, and EXPIRED. If the backend endpoint is unavailable, the app shows a service-not-connected message rather than falling back to legacy MT5 signals.

## Run on Android

From the repository root:

```powershell
cd mobile
npm install
npx expo start
```

Use Expo Go only if it supports the SDK configured in `package.json`; otherwise use a development build.

## Build an installable APK

An Expo account and linked EAS project are required. The existing `eas.json` preview profile is configured for an APK:

```powershell
cd mobile
npx eas-cli login
npx eas-cli build --platform android --profile preview
```

## Production safety

The native app is developed separately from `web/`. Do not replace the current website deployment or change its Render service while testing the mobile app. Audit backend callers and database dependencies before deleting legacy code or environment variables. Do not delete user records or production data during cleanup.
