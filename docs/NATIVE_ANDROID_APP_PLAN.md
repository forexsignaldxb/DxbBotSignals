# Native Android App — Implementation Plan

## Repository layout
- `web/`: existing independent website.
- `api/`: shared Render API and server-side integrations.
- `mobile/`: native Expo + React Native Android application.

Keep all changes on a feature branch until reviewed. Do not replace production website services during mobile development.

## Native navigation
- Dashboard: account and market overview.
- Signals: active signal feed and signal history.
- Charts: Exness candles, Bid/Ask, symbol/timeframe controls, and signal overlays.
- Account: profile, subscription state, preferences, and sign out.
- Admin-only tools remain protected by both server-side authorization and role checks.

## Market restrictions
Only forex, crypto pairs, and precious metals gold/silver are in scope. Exclude indices, stocks, and other commodities. Exness credentials and private signing keys remain on the server.

## Signal contract
Each signal record should contain:
- Stable signal ID, instrument, market category, direction, timeframe.
- Entry, stop-loss, take-profit level(s).
- Created, updated, and optional expiry timestamps.
- Server-controlled status: ACTIVE, TP_HIT, SL_HIT, CLOSED, CANCELLED, or EXPIRED.

Signal generation and status reconciliation must run server-side using validated Exness market data and correct Bid/Ask side. Persist signal history in Supabase with appropriate access controls. The legacy `GET /v1/signals` endpoint reads the old central MT5 in-memory feed and must not be used by the new app.

## Security
- Use the signed-in Supabase access token for member requests.
- Never bundle service-role keys, Exness API credentials, private signing keys, or bridge passcodes in the app.
- Enforce membership and admin authorization on every protected backend operation.
- Trading execution is not part of this initial mobile UI milestone.

## Cleanup
Remove obsolete mobile UI references to MT5, SiftingIO, bridge status, and old unused navigation only after verifying they have no remaining dependencies. Keep existing production records and services intact while the new experience is tested.
