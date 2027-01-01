# Persistent demo-account database foundation

## Tables and controls
- `demo_accounts`: owner-scoped account records, globally unique AEDXB identifiers from a PostgreSQL sequence starting at 7701, $2,000 starting balance, $5,000 cap, fixed 1:1000 leverage, active/closed lifecycle, and one selected default account per user.
- An advisory-lock trigger enforces at most three active accounts per user under concurrent creation/reactivation.
- `demo_account_ledger`: immutable-by-privilege funding ledger. Account creation automatically records the initial $2,000 funding event with an idempotency key.
- `demo_trades`: durable demo order/trade journal with idempotency, source, order type, execution, SL/TP, risk, margin, P&L and terminal status fields. It is storage only; no broker execution is added by this migration.
- `demo_daily_risk`: UTC opening-equity and realized/floating P&L snapshot for server-side daily loss calculations.
- `demo_risk_settings`: private singleton defaults of 5% max trade risk, 10% daily loss, 1:1000 leverage and 1:1.3 risk/reward.

## Security boundary
All five tables have RLS enabled, no browser-role policies, and privileges revoked from `anon` and `authenticated`. The backend must use its configured service-role connection after authenticating the user, deriving the user ID from the verified access token, and filtering every account/trade query by that ID. Never accept an owner ID or P&L value from the browser.

The account limit trigger and initial funding trigger are narrowly scoped database triggers. No browser role can invoke their functions directly. Closed accounts and trade rows are retained; no destructive cascade is used.

## Deliberately not enabled
This migration does not create an order-placement endpoint, does not connect the tables to the existing manual-position journal, does not calculate contract-size risk without verified broker specifications, and does not enable MT5 or real-money execution. The next implementation stage must add authenticated account APIs and atomic balance/ledger operations, then integrate the fail-closed risk gate with a demo-only order workflow.
