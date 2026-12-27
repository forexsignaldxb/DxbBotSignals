# Dirham Forex Signal Engine — starter

This is a **signals-only** starter for an XM MT5-connected analysis platform.

## Architecture
- No MT5 bridge is included. Market charts and quotes use the configured SiftingIO and Exness providers.
- `api/`: FastAPI service receives candles and calculates Pivot Points Standard, Supertrend, Fibonacci swing levels, tick-volume context and a basic trend label.
- `web/`: Next.js dashboard starter. Connect it to the API URL after deployment.

No order-placement code is included. The signal engine produces educational/analytical candidates, not guaranteed trading advice.

## Important limitations
1. MT5 Python integration runs on Windows and requires the MT5 desktop terminal installed and logged into your XM account.
2. Symbols vary by XM account/entity. Configure the exact names shown in Market Watch (for example, `GOLD` may be used instead of `XAUUSD`).
3. "All timeframes" means all MT5 timeframes supported by your terminal; availability and history depend on the broker.
4. MT5 `tick_volume` is broker tick activity, not centralized exchange traded volume. This is especially important for OTC forex and CFD symbols.
5. The included classic Pivot Points Standard uses the previous completed D1 candle supplied separately by the bridge, regardless of the chart timeframe.
6. The included signal rules are a transparent baseline and must be backtested/demo-tested. They are not a promise of profitability.

## Local setup (Windows 10/11)
1. Install Python 3.11 (64-bit), MetaTrader 5 desktop, and log into your XM demo account.
2. Configure the approved SiftingIO and Exness market-data integrations in Render. No MT5 terminal or bridge token is required.
3. In PowerShell:
   ```powershell
   cd bridge
   py -m venv .venv
   .\.venv\Scripts\Activate.ps1
   pip install -r requirements.txt
   python personal_agent.py
   ```
4. Confirm that the terminal is open and the configured symbols are visible in Market Watch.

## Deploy API to Render
- Create a new Render **Web Service** from this repository.
- Root directory: `api`
- Build command: `pip install -r requirements.txt`
- Start command: `uvicorn main:app --host 0.0.0.0 --port $PORT`
- Add environment variable `BRIDGE_API_KEY` with a long random secret.
- Add `CORS_ORIGINS` with your deployed website origin.

For a production release, replace the in-memory latest-candle store with Supabase/Postgres, add user authentication, rate limits, structured logs, and persistent signal history.

## Deploy website
Create a Render Static Site (or deploy Next.js as a Node Web Service) from `web`.
Set `NEXT_PUBLIC_API_URL` to the API URL. The current page is a small connectivity/status starter; the chart and signal table are the next UI implementation step.

## Security
- Never put your XM password, MT5 credentials, or bridge API key in frontend code or GitHub.
- Use a demo account while validating data and indicators.
- No MT5 bridge, account-balance reporting, or broker-position ingestion is part of this release.
