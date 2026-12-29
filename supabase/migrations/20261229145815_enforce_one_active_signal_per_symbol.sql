-- Enforce one open signal per instrument across every timeframe.
-- Preserve the earliest active signal for each symbol; mark any later stacked
-- active records as cancelled so existing data satisfies the new invariant.
with ranked_active as (
  select
    id,
    row_number() over (
      partition by symbol
      order by created_at asc, id asc
    ) as active_rank
  from public.trading_signals
  where status = 'ACTIVE'
)
update public.trading_signals as signals
set
  status = 'CANCELLED',
  updated_at = now(),
  closed_at = coalesce(signals.closed_at, now())
from ranked_active
where signals.id = ranked_active.id
  and ranked_active.active_rank > 1;

-- Database-level protection closes the race between overlapping API workers.
create unique index if not exists trading_signals_one_active_per_symbol_idx
  on public.trading_signals (symbol)
  where status = 'ACTIVE';

comment on index public.trading_signals_one_active_per_symbol_idx is
  'At most one ACTIVE DXB signal per instrument, independent of timeframe.';
