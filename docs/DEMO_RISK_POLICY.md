# Demo risk policy foundation

The server-side risk gate in `api/demo_risk_policy.py` validates trusted account and
instrument calculations before a demo order can be accepted:

- Maximum stop-loss risk: 5% of current account equity.
- Daily loss stop: 10% of opening-of-day equity.
- Required margin must not exceed free margin.
- Missing, non-finite, negative, or zero stop-risk inputs fail closed.

The private `demo_risk_settings` singleton migration stores the platform defaults
(5%, 10%, 1:1000, and 1:1.3). Browser roles have no table access; the intended
owner-authorized backend uses the service role.

## Integration boundary

This is a policy and persistence foundation, not a completed order executor.
The current application does not yet have a full independent demo-account order
path that calculates exact stop-loss cash risk and margin from imported Exness
contract specifications. Do not call the policy from a client, trust client
estimates, or enable execution until that server-side calculation and transaction
path exists. Real-money execution remains disabled.
