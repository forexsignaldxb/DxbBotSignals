# DXB BOT SIGNALS — XM MT5 Cloud Execution Plan

Status: design approved; live order execution is NOT implemented.

## Product decision
- First broker integration: XM MT5 only.
- Member controls must be mobile-first and work in a browser.
- The central administrator MT5 market-feed bridge remains read-only and separate from member execution.
- Each member authorizes their own XM trading account independently.
- Other MT5 brokers may be added later behind a broker-adapter interface.

## Required deployment topology
1. Mobile web dashboard: connection status, demo/live mode, risk settings, strategy consent, positions, order history, pause and emergency stop.
2. Authenticated API: verifies the member session, subscription eligibility, account ownership, and explicit execution consent.
3. Execution control plane: queues signed, idempotent trade intents; records audit events; enforces account-level limits.
4. Isolated XM MT5 execution worker per account (or isolated account session): connects to the member's MT5 account using a supported secure credential/terminal arrangement. Never share the central feed terminal's account.
5. Worker reports order acknowledgements, fills, modifications, rejections, positions and health to the API.

## Credential and broker constraints
- Do not collect or store an investor/master password in ordinary application tables, logs, browser storage, chat, or committed environment files.
- Before implementation, verify XM's current terms, API/EA automation rules, account-type compatibility, region eligibility and whether third-party/cloud execution is permitted.
- Prefer a broker-supported authorization/API mechanism if XM provides one for the account and region. Otherwise, use a hardened isolated terminal with encrypted secret storage and restricted access only after legal/security review.
- Do not promise that mobile MT5 itself can host a continuously running Expert Advisor. The cloud worker is what remains online when the phone is off.

## Safe rollout gates
### Gate 1 — demo-only prototype
- Add mobile-first account connection wizard and status UI.
- Support only XM demo accounts.
- Implement account heartbeat, symbol mapping and contract-spec validation.
- Implement a paper/demo execution pipeline with no live account capability.
- Test reconnects, duplicate signals, stale prices, partial fills, rejected orders, market closure and worker restarts.

### Gate 2 — risk and order controls
- Per-trade risk cap and position-size calculation using verified XM contract specifications.
- Maximum daily loss, maximum open positions, maximum aggregate exposure and max lot.
- Mandatory server-side SL/TP validation and broker stop-distance checks.
- Spread, quote-age, slippage and margin guards.
- Idempotency keys and duplicate-order protection.
- Explicit member opt-in, per-signal approval mode, pause, revoke and emergency stop.
- Audit trail for every signal, decision, request, broker response and state change.

### Gate 3 — independent review before live trading
- Security review of credential isolation, tenant boundaries, authorization, key rotation, logs and incident response.
- Confirm XM permission and applicable UAE regulatory requirements with qualified counsel.
- Live trading remains disabled until all gates are signed off and the member separately consents to live mode.

## Non-negotiable safeguards
- Default OFF; demo mode by default.
- No live trading just because a member connects an account.
- User-defined limits may be tightened by platform safety limits but never silently raised.
- Stop opening new trades immediately on stale quotes, worker disconnect, risk-limit breach or emergency stop.
- Do not automatically increase lot size after losses or use martingale/grid recovery.
- Never guarantee profits or reimburse market losses.
- A user can revoke execution authorization at any time; define how existing positions are handled before enabling live mode.

## Initial member settings
- Broker: XM (first integration only)
- Account environment: Demo (mandatory first)
- Execution mode: Off / Approve each signal / Automated (demo only at first)
- Risk per trade: user-selected, bounded by platform maximum
- Daily loss limit: mandatory
- Maximum simultaneous positions: mandatory
- Maximum spread and permitted slippage: mandatory
- Symbols: only symbols confirmed by the connected XM account
- Stop-loss and take-profit: mandatory for automated entries unless a separately reviewed strategy requires otherwise

## Current implementation status
The existing central bridge publishes market candles and specifications only. It does not place orders. No member cloud execution worker, XM account authorization flow, order-routing API, or live trading controls are currently deployed. This document is a staged implementation specification, not a claim that automated trading is available.