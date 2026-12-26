-- Private, single-owner Android push delivery and deduplicated event history.
create table if not exists public.dxb_push_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  expo_push_token text not null unique,
  active boolean not null default true,
  preferences jsonb not null default '{"new_signal":true,"entry_reached":true,"tp1_reached":true,"sl_reached":true,"signal_closed":true}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists dxb_push_devices_user_active_idx on public.dxb_push_devices(user_id, active);

create table if not exists public.dxb_push_events (
  event_key text primary key,
  event_type text not null check (event_type in ('new_signal','entry_reached','tp1_reached','sl_reached','signal_closed')),
  signal_id uuid,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.dxb_push_devices enable row level security;
alter table public.dxb_push_events enable row level security;
revoke all on public.dxb_push_devices from anon, authenticated;
revoke all on public.dxb_push_events from anon, authenticated;
grant all on public.dxb_push_devices to service_role;
grant all on public.dxb_push_events to service_role;
