create table if not exists public.strategy_backtest_reports (
  id uuid primary key default gen_random_uuid(),
  strategy_version text not null,
  test_type text not null check (test_type in ('BACKTEST', 'RETEST')),
  symbol text not null,
  timeframe text not null check (timeframe in ('M5', 'M15', 'H1', 'H4')),
  period_start timestamptz not null,
  period_end_exclusive timestamptz not null,
  spread_price_units double precision not null check (spread_price_units >= 0),
  status text not null default 'COMPLETED' check (status in ('COMPLETED')),
  report jsonb not null,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  constraint strategy_backtest_period_valid check (period_end_exclusive > period_start)
);
create index if not exists strategy_backtest_reports_version_created_idx
  on public.strategy_backtest_reports (strategy_version, created_at desc);
create index if not exists strategy_backtest_reports_type_created_idx
  on public.strategy_backtest_reports (strategy_version, test_type, created_at desc);
alter table public.strategy_backtest_reports enable row level security;
revoke all on table public.strategy_backtest_reports from public, anon, authenticated;
grant all on table public.strategy_backtest_reports to service_role;
comment on table public.strategy_backtest_reports is
'Private owner-only historical backtest and independent retest reports. Full metrics and trade ledger are stored in report JSONB; accessed only by the authenticated DXB API using service_role.';
