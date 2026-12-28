-- Private owner-only manually entered position journal.
create table if not exists public.dxb_manual_positions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  symbol text not null check (length(symbol) between 1 and 40),
  direction text not null check (direction in ('BUY','SELL')),
  entry_price numeric(24,10) not null check (entry_price > 0),
  volume numeric(20,8) not null check (volume > 0),
  contract_size numeric(20,8) not null check (contract_size > 0),
  stop_loss numeric(24,10) check (stop_loss is null or stop_loss > 0),
  take_profit numeric(24,10) check (take_profit is null or take_profit > 0),
  status text not null default 'OPEN' check (status in ('OPEN','CLOSED')),
  close_price numeric(24,10) check (close_price is null or close_price > 0),
  closed_at timestamptz,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists dxb_manual_positions_user_status_created_idx
  on public.dxb_manual_positions(user_id, status, created_at desc);
alter table public.dxb_manual_positions enable row level security;
revoke all on public.dxb_manual_positions from anon, authenticated;
grant all on public.dxb_manual_positions to service_role;
