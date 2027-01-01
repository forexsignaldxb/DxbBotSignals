# Demo-account foundation — implementation boundary

## Scope of this first stage
- Define deterministic demo-account policy rules independently of persistence and broker execution.
- Keep the feature demo-only. No live-money order path is introduced.
- A user may have one to three active demo accounts. Each account starts at USD 2,000.
- Reload is a target balance and may raise an account to, but never above, USD 5,000.
- Account identifiers use AEDXB7701, AEDXB7702, ...; production allocation MUST be backed by a globally unique PostgreSQL sequence and a transaction. The Python formatter does not allocate numbers.
- Default leverage is 1:1000. The per-trade loss ceiling is 5% of the explicitly stored account risk basis. The daily loss ceiling is 10% of opening-of-day equity.
- An account with open positions cannot be closed. Open positions must be closed or otherwise safely resolved and retained in history first.

## Security and persistence requirements for the next stage
1. Every account row is owned by the authenticated Supabase user; never accept owner IDs from request bodies.
2. Account reads and writes must enforce owner scoping in database policy and server-side filters.
3. Allocate identifiers using a database sequence/transaction. Never derive the next ID from a max-value query or an in-process counter.
4. Enforce the three-active-account cap atomically in the database to prevent concurrent requests creating a fourth account.
5. Use a durable ledger for initial funding and reloads; no direct balance mutation without an auditable ledger entry.
6. Make account creation/reload idempotent against duplicate requests.
7. Preserve closed accounts and trade history; do not delete or recycle account identifiers.
8. Risk enforcement and daily-loss blocking must be server-side. Use UTC day boundaries unless product policy is deliberately changed; include realized and floating P&L in the daily-loss calculation.
9. Keep MT5 integration and all order execution out of this foundation.

## Not enabled by this PR
No Supabase migration is applied, no existing Supabase objects or settings are changed, no Render environment variables are changed, and no account API is enabled. The follow-up persistence migration and API must be reviewed and explicitly enabled after the owner authorizes the database change.
