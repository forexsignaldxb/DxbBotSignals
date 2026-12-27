# DXB BOT SIGNALS

DXB BOT SIGNALS is a read-only market-analysis and trading-signal workspace. It does not connect to an MT5 desktop terminal and does not place, modify, or close broker orders.

## Architecture

- `web/`: Next.js website.
- `api/`: FastAPI service for market data, Exness signal analysis, strategy validation, and owner-only administration.
- `mobile/`: Expo / React Native application.
- `supabase/migrations/`: database schema and security changes.
- Market data is provided by the configured SiftingIO and Exness integrations.
- No MT5 bridge, MT5 account balance reporting, open-position ingestion, or MT5 token management is included.

## Supported instruments

- Forex currency pairs.
- Cryptocurrency pairs.
- Precious metals: gold and silver only.

Other commodities, indices, and stocks are outside the intended instrument scope.

## Safety and operating limits

- Market data and signals are for analysis; they are not guaranteed trading advice.
- No automatic trade execution is implemented.
- Strategy backtesting and independent retesting are validation only; do not infer or promise profitability.
- Owner/admin settings, API credentials, and private account information must remain server-side.
- Confirm market-data redistribution permissions before making any feed available publicly.

## Local development

### API

```powershell
cd api
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn main:app --reload
```

### Website

```powershell
cd web
npm install
npm run dev
```

Set `NEXT_PUBLIC_API_URL` to the API base URL in the local web environment. Never put service-role keys, broker secrets, or private signing keys in any `NEXT_PUBLIC_*` variable.

### Android app

```powershell
cd mobile
npm install
npx expo start
```

## Render deployment

### API service

- Repository: `forexsignaldxb/DxbBotSignals`
- Root directory: `api`
- Build command: `pip install -r requirements.txt`
- Start command: `uvicorn main:app --host 0.0.0.0 --port $PORT`
- API base URL: `https://dxbbotsignals.onrender.com`

### Website service

- Repository: `forexsignaldxb/DxbBotSignals`
- Root directory: `web`
- Build command: `npm install && npm run build`
- Start command: `npm start`
- Website URL: `https://dxb-forex-signal-web.onrender.com`

## Remove an old Windows MT5 bridge installation

If an earlier version of this project was installed on a Windows PC, run `bridge/uninstall_bridge.ps1` in PowerShell. It removes the old scheduled task, stops the personal bridge process, and deletes the local token files, virtual environment, and logs. Then delete the remaining `bridge` folder manually. This does not uninstall MetaTrader 5 or change your broker account.

## Security

- Never commit passwords, API tokens, private signing keys, or local `.env` files.
- Keep Supabase service-role credentials on the server only.
- Keep owner/admin endpoints authenticated and separate from public market-data routes.
