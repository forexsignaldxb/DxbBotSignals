# DXB BOT SIGNALS — Personal MT5 Bridge

This is a **member-specific, read-only account reporting bridge**. It connects to the MetaTrader 5 desktop terminal already open and signed in on the member's Windows PC.

## What it sends
- Account balance, equity, margin, free margin and deposit currency.
- Open position ticket, symbol, side, volume, entry, current MT5 profit, swap, SL and TP.
- Selected symbol contract specifications and Bid/Ask quote.

The API scopes every personal bridge token to the signed-in DXB user. A member can only read their own account snapshot after signing in to DXB.

## What it does NOT do
- It does not ask DXB users to submit their MT5 password to the website.
- It does not transmit MT5 login credentials.
- It does not place, modify or close orders.
- It does not share member balances or positions with other members.
- It operates independently; no administrator central market-feed bridge is part of DXB BOT SIGNALS.

## Windows setup
1. Install Windows 10/11, Python 3.11 64-bit and MetaTrader 5 desktop.
2. Sign in to the member's own MT5 account in the desktop terminal.
3. Download this repository and open the `bridge` folder.
4. In the DXB dashboard, open **My MT5 Bridge** and generate a personal token. It is valid for 10 minutes only; the dashboard displays the server-enforced countdown.
5. Copy `.env.personal.example` to `.env.personal` (or create a file named `.env`) and enter the personal token. Set exact symbols from Market Watch.
6. In PowerShell in the bridge folder:

```powershell
py -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python personal_agent.py
```

Keep MT5 logged in, the Windows PC awake, internet connected and the Python process running. Later, after manual verification, configure Windows Task Scheduler to start the bridge on login and restart it after failure.

## Safety
Use a demo account for initial testing. Keep the personal token private; revoke it from the DXB dashboard if exposed. Never commit a real `.env` file to GitHub. This bridge is reporting-only; automatic order execution is not implemented.
