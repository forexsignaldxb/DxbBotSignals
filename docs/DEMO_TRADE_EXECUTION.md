# Demo trade execution stage

## Scope and safety
- This is a simulated demo-only execution path. It never calls Exness broker order endpoints.
- The three symbols `US30_X10`, `US500_X100`, and `USTEC_X100` are explicitly blocked from preview, opening, and closing through this workflow.
- Every order requires a fresh Exness Bid/Ask quote (maximum age 15 seconds), a current verified/versioned Exness instrument specification, a valid Stop Loss, a server-side risk calculation, and an explicit confirmation header.
- Market orders only in this stage. Pending order types, signal workflow wiring, one-click opt-in, and automated SL/TP monitoring remain later milestones.
- Client-supplied contract values, margin, entry price, P/L, and account ownership are never trusted.

## API
- `POST /v1/demo-trades/preview`: calculates a market-order preview. Omit `volume` to size automatically within the 5% risk budget, or supply a manual lot volume that must meet the broker's volume step and remain within the same risk budget.
- `POST /v1/demo-trades`: records the demo order only after `X-Trade-Confirmation: confirmed` and an `Idempotency-Key` are supplied.
- `GET /v1/demo-trades?account_id=<uuid>`: returns account-scoped trade history and current persisted account summary.
- `POST /v1/demo-trades/<trade-id>/close`: closes an open demo trade using a fresh executable quote and the original stored account-currency value-per-lot.

## Database migration
The migration adds atomic, service-role-only RPCs for opening and closing trades. It locks the account row, enforces the 5% per-trade loss ceiling, 10% daily loss ceiling and available margin, checks order direction and minimum reward/risk, prevents duplicate requests, updates balance and appends realized P/L to the immutable ledger.

The migration is committed but must be applied to Supabase before order execution can work. Until then, the new order API remains unavailable rather than falling back to client-side or in-memory trade storage.

## UI and remaining integration
- The React demo terminal is wired to preview, explicit confirmation, open-position close, and trade-history APIs.
- Add persistent floating P/L refresh and a supervised position monitor for automatic SL/TP exits.
- Add end-to-end tests against an isolated database and verify account isolation and concurrency.
- Keep signal orders on explicit confirmation; Market Watch one-click execution stays opt-in and disabled by default.
