# Demo order sizing stage

The demo order calculator is a deterministic, preview-only risk component.

- Requires an exact symbol match and a verified, versioned broker specification.
- Uses account-currency price value per lot and margin per lot supplied by a trusted server-side specification/valuation service.
- Sizes down to the broker volume step and rejects if minimum volume exceeds the 5% risk budget.
- Validates BUY/SELL stop-loss direction, optional take-profit direction and minimum 1:1.3 reward/risk, and free margin.
- Does not accept contract data from the browser, persist orders, or call an execution API.

## Deliberate integration gate

The current Exness market-data adapter is read-only and does not expose verified contract specifications or order execution. Therefore this module is not wired to a public order endpoint and cannot enable Buy/Sell. Before integration, build and verify the Exness instrument-specification importer/valuation layer (including account-currency conversion and margin calculation), then add an atomic, idempotent server-side demo trade transaction and tests. Live-money execution remains out of scope.
