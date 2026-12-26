-- Add persistent Exness-derived analytical signals.
-- The API server uses service_role for all writes and reads. Client roles
-- receive no direct table privileges; authorization is enforced by the API.
create table if not exists public.trading_signals (
  id uuid primary key default gen_random_uuid(),
  symbol text not null check (symbol ~ '^[A-Z0-9]{3,20}$'),
  market_category text not null check (market_category in ('Forex', 'Crypto', 'Precious Metals')),
  direction text not null check (direction in ('BUY', 'SELL')),
  timeframe text not null check (timeframe in ('M1','M3','M5','M10','M15','M30','H1','H2','H4','D1','W1','MN')),
  entry_price numeric(24,10) not null check (entry_price > 0),
  stop_loss numeric(24,10) not null check (stop_loss > 0),
  take_profit numeric(24,10) not null check (take_profit > 0),
  status text not null default 'ACTIVE' check (status in ('ACTIVE','TP_HIT','SL_HIT','CLOSED','CANCELLED','EXPIRED')),
  source text not null default 'Exness' check (source = 'Exness'),
  source_candle_time bigint not null check (source_candle_time > 0),
  ruleset text not null,
  analysis jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  closed_at timestamptz,
  constraint trading_signals_unique_source_candle unique (symbol, timeframe, source_candle_time),
  constraint trading_signals_directional_levels check (
    (direction = 'BUY' and stop_loss < entry_price and take_profit > entry_price)
    or
    (direction = 'SELL' and stop_loss > entry_price and take_profit < entry_price)
  )
);

create index if not exists trading_signals_status_created_idx
  on public.trading_signals (status, created_at desc);
create index if not exists trading_signals_symbol_timeframe_created_idx
  on public.trading_signals (symbol, timeframe, created_at desc);

alter table public.trading_signals enable row level security;
revoke all on table public.trading_signals from anon, authenticated;
grant all on table public.trading_signals to service_role;

comment on table public.trading_signals is
  'Persistent Exness-derived analytical signals. All reads/writes are performed by the authenticated DXB API server; client roles have no direct table grants.';
