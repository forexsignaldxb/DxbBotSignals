create table if not exists public.strategy_validation_controls (
  strategy_version text primary key,
  backtest_enabled boolean not null default true,
  retest_required boolean not null default true,
  backtest_passed boolean not null default false,
  retest_passed boolean not null default false,
  backtest_period text,
  retest_period text,
  owner_approved boolean not null default false,
  owner_approved_at timestamptz,
  updated_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint strategy_validation_version_nonempty check (length(trim(strategy_version)) > 0),
  constraint strategy_validation_retest_period_distinct check (
    retest_period is null or backtest_period is null or retest_period <> backtest_period
  ),
  constraint strategy_validation_owner_approval_requires_tests check (
    not owner_approved or (backtest_enabled and backtest_passed and (not retest_required or retest_passed))
  )
);
alter table public.strategy_validation_controls enable row level security;
revoke all on table public.strategy_validation_controls from public, anon, authenticated;
grant all on table public.strategy_validation_controls to service_role;
comment on table public.strategy_validation_controls is
'Private owner-admin controls and evidence for isolated strategy backtest/retest gating. Access only through the authenticated DXB API server using service_role.';
insert into public.strategy_validation_controls (strategy_version)
values ('baseline-v0.1')
on conflict (strategy_version) do nothing;
