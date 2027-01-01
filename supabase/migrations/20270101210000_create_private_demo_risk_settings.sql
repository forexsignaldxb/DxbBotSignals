-- Private singleton policy defaults for the demo-order risk gate.
-- Browser roles receive no access; the authenticated owner API uses service_role.
create table if not exists public.demo_risk_settings (
    id boolean primary key default true check (id),
    max_trade_risk_percent numeric(5,2) not null default 5.00
        check (max_trade_risk_percent > 0 and max_trade_risk_percent <= 5.00),
    daily_loss_limit_percent numeric(5,2) not null default 10.00
        check (daily_loss_limit_percent > 0 and daily_loss_limit_percent <= 10.00),
    default_leverage integer not null default 1000
        check (default_leverage = 1000),
    default_risk_reward numeric(6,3) not null default 1.300
        check (default_risk_reward > 0),
    updated_by uuid null references auth.users(id) on delete set null,
    updated_at timestamptz not null default now()
);

insert into public.demo_risk_settings (id)
values (true)
on conflict (id) do nothing;

alter table public.demo_risk_settings enable row level security;
revoke all on table public.demo_risk_settings from anon, authenticated;
grant all on table public.demo_risk_settings to service_role;

comment on table public.demo_risk_settings is
'Private platform demo-order risk defaults. Access only through owner-authorized server endpoints using service_role; never expose to browser roles.';
