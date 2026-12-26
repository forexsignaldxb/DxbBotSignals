# DXB BOT SIGNALS — Android app

A native React Native / Expo application that shares the existing DXB BOT SIGNALS Supabase authentication and Render API. The Android app is separate from the Next.js website; it does not replace or redeploy the website.

## Current foundation

- Email/password sign-in and registration using the existing Supabase project.
- Persistent mobile sessions using AsyncStorage.
- Native bottom navigation: Home, Watchlist, Pairs, Charts, Account.
- Supported instrument directory from the DXB API (forex, crypto, gold and silver).
- Five-symbol watchlist with add/remove controls.
- SiftingIO reference Bid / Ask / spread display.
- SiftingIO historical candles and timeframe selector.
- MT5 balance, equity, margin and open positions when the personal bridge has supplied a snapshot.
- Dark, mobile-first native interface.

The backend currently caches member SiftingIO quote responses for 30 minutes. The app polls the API every minute, but that does not force a fresh upstream SiftingIO quote before the backend cache expires. The UI labels cached quotes. SiftingIO reference prices are not executable broker quotes.

## Configuration

1. Install Node.js LTS and Git on the development PC.
2. Copy `.env.example` to `.env` in this `mobile` folder.
3. Set:
   - `EXPO_PUBLIC_API_URL=https://dxbbotsignals.onrender.com`
   - `EXPO_PUBLIC_SUPABASE_URL=https://gqdrqgzkivbkzfwlljnd.supabase.co`
   - `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=` the project's Supabase publishable key.
4. Never put a Supabase service-role/secret key, MT5 password, bridge token, or SiftingIO API key in the mobile app.

## Run on Android

From PowerShell in the repository:

```powershell
cd mobile
npm install
npx expo start
```

For a device, install Expo Go or use a development build compatible with the project's Expo SDK. Scan the QR code while the PC and phone are on the same network.

## Build an installable APK

An Expo account and EAS project link are required. After signing in:

```powershell
cd mobile
npx eas-cli login
npx eas-cli build:configure
npx eas-cli build --platform android --profile preview
```

The `preview` profile in `eas.json` requests an APK for direct Android installation. EAS may ask to create or configure Android signing credentials.

## Planned native screens

- Full subscription plan selection, payment instructions and payment request submission.
- Native P/L calculator.
- Trading signals and analysis.
- Full personal MT5 bridge setup and status.
- Admin-only tools and payment approvals.
- Push notifications after notification permissions and backend event handling are designed.

## Access and security

Member market endpoints enforce the same active-subscription rules as the website. Admin-only backend routes remain admin-only. The app uses only a Supabase publishable key and the signed-in member's access token; privileged keys must stay on the backend.
