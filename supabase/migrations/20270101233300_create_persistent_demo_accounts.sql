-- Persistent, isolated demo-account foundation. No broker execution is enabled.
create sequence if not exists public.demo_account_number_seq
    start with 7701 increment by 1 minvalue 7701;

create table if not exists public.demo_accounts (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete restrict,
    account_number bigint not null unique default nextval('public.demo_account_number_seq'),
    account_code text generated always as ('AEDXB' || account_number::text) stored unique,
    balance numeric(14,2) not null default 2000.00
        check (balance >= 0 and balance <= 5000.00),
    leverage integer not null default 1000 check (leverage = 1000),
    status text not null default 'active' check (status in ('active','closed')),
    is_default boolean not null default false,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    closed_at timestamptz,
    constraint demo_accounts_id_user_unique unique (id, user_id),
    constraint demo_accounts_closed_at_check check (
        (status = 'closed' and closed_at is not null) or
        (status = 'active' and closed_at is null)
    )
);

create unique index if not exists demo_accounts_one_default_per_user
    on public.demo_accounts(user_id) where is_default and status = 'active';
create index if not exists demo_accounts_user_status_idx
    on public.demo_accounts(user_id, status, created_at);

-- Serialize account creation/reactivation per user so concurrent requests cannot
-- bypass the three-active-account cap.
create or replace function public.enforce_demo_account_limit()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
    active_count integer;
begin
    if tg_op = 'INSERT' and new.balance <> 2000.00 then
        raise exception 'New demo accounts must start with a $2,000.00 balance'
            using errcode = '23514';
    end if;
    if tg_op = 'UPDATE' and new.user_id is distinct from old.user_id then
        raise exception 'Demo account ownership cannot be changed'
            using errcode = '23514';
    end if;
    if tg_op = 'UPDATE' and old.status = 'closed' and new.status <> 'closed' then
        raise exception 'Closed demo accounts cannot be reactivated'
            using errcode = '23514';
    end if;
    perform pg_advisory_xact_lock(hashtextextended(new.user_id::text, 7701));
    if new.status = 'active' then
        if tg_op = 'INSERT' then
            select count(*) into active_count
            from public.demo_accounts
            where user_id = new.user_id and status = 'active';
        elsif old.status is distinct from 'active' or old.user_id is distinct from new.user_id then
            select count(*) into active_count
            from public.demo_accounts
            where user_id = new.user_id and status = 'active' and id <> new.id;
        else
            active_count := 0;
        end if;
        if active_count >= 3 then
            raise exception 'A user may have at most three active demo accounts'
                using errcode = '23514';
        end if;
    end if;
    return new;
end;
$$;

drop trigger if exists demo_accounts_enforce_limit on public.demo_accounts;
create trigger demo_accounts_enforce_limit
before insert or update of user_id, status on public.demo_accounts
for each row execute function public.enforce_demo_account_limit();

create table if not exists public.demo_account_ledger (
    id uuid primary key default gen_random_uuid(),
    account_id uuid not null,
    user_id uuid not null references auth.users(id) on delete restrict,
    foreign key (account_id, user_id) references public.demo_accounts(id, user_id) on delete restrict,
    entry_type text not null check (entry_type in
        ('initial_funding','reload','realized_pnl','correction')),
    amount numeric(14,2) not null check (amount <> 0),
    balance_after numeric(14,2) not null check (balance_after >= 0 and balance_after <= 5000.00),
    reference_type text,
    reference_id uuid,
    idempotency_key text not null unique,
    metadata jsonb not null default '{}'::jsonb,
    created_at timestamptz not null default now()
);
create index if not exists demo_account_ledger_account_time_idx
    on public.demo_account_ledger(account_id, created_at desc);

-- Every account is born with an auditable $2,000 funding entry.
create or replace function public.record_demo_account_initial_funding()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
    insert into public.demo_account_ledger
        (account_id, user_id, entry_type, amount, balance_after, idempotency_key, metadata)
    values
        (new.id, new.user_id, 'initial_funding', new.balance, new.balance,
         'initial:' || new.id::text, jsonb_build_object('source','account_creation'));
    return new;
end;
$$;

drop trigger if exists demo_accounts_initial_funding on public.demo_accounts;
create trigger demo_accounts_initial_funding
after insert on public.demo_accounts
for each row execute function public.record_demo_account_initial_funding();

create table if not exists public.demo_trades (
    id uuid primary key default gen_random_uuid(),
    account_id uuid not null,
    user_id uuid not null references auth.users(id) on delete restrict,
    foreign key (account_id, user_id) references public.demo_accounts(id, user_id) on delete restrict,
    idempotency_key text not null unique,
    source text not null check (source in ('market_watch','signal','manual')),
    symbol text not null check (symbol ~ '^[A-Z0-9_.-]{2,32}$'),
    direction text not null check (direction in ('BUY','SELL')),
    order_type text not null check (order_type in ('MARKET','LIMIT','STOP','STOP_LIMIT')),
    status text not null default 'PENDING'
        check (status in ('PENDING','OPEN','CLOSED','FAILED','CANCELLED')),
    volume numeric(14,4) not null check (volume > 0),
    requested_entry numeric(20,10),
    execution_entry numeric(20,10),
    stop_loss numeric(20,10),
    take_profit numeric(20,10),
    estimated_stop_loss numeric(14,2),
    margin_required numeric(14,2),
    realized_pnl numeric(14,2),
    floating_pnl numeric(14,2) not null default 0,
    failure_reason text,
    opened_at timestamptz,
    closed_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    check (requested_entry is null or requested_entry > 0),
    check (execution_entry is null or execution_entry > 0),
    check (stop_loss is null or stop_loss > 0),
    check (take_profit is null or take_profit > 0),
    check (estimated_stop_loss is null or estimated_stop_loss >= 0),
    check (margin_required is null or margin_required >= 0)
);
create index if not exists demo_trades_account_status_time_idx
    on public.demo_trades(account_id, status, created_at desc);
create index if not exists demo_trades_user_time_idx
    on public.demo_trades(user_id, created_at desc);

-- UTC day snapshot supports a deterministic 10% daily-loss gate. The API must
-- calculate realized plus floating P&L from trusted server-side trade records.
create table if not exists public.demo_daily_risk (
    account_id uuid not null,
    user_id uuid not null references auth.users(id) on delete restrict,
    foreign key (account_id, user_id) references public.demo_accounts(id, user_id) on delete restrict,
    utc_day date not null,
    opening_equity numeric(14,2) not null check (opening_equity > 0),
    realized_pnl numeric(14,2) not null default 0,
    floating_pnl numeric(14,2) not null default 0,
    updated_at timestamptz not null default now(),
    primary key (account_id, utc_day)
);

create table if not exists public.demo_risk_settings (
    id boolean primary key default true check (id),
    max_trade_risk_percent numeric(5,2) not null default 5.00
        check (max_trade_risk_percent > 0 and max_trade_risk_percent <= 5.00),
    daily_loss_limit_percent numeric(5,2) not null default 10.00
        check (daily_loss_limit_percent > 0 and daily_loss_limit_percent <= 10.00),
    default_leverage integer not null default 1000 check (default_leverage = 1000),
    default_risk_reward numeric(6,3) not null default 1.300
        check (default_risk_reward > 0),
    updated_by uuid references auth.users(id) on delete set null,
    updated_at timestamptz not null default now()
);
insert into public.demo_risk_settings(id) values (true) on conflict (id) do nothing;

-- All demo data is server-mediated. Browser roles have no table or sequence access.
alter table public.demo_accounts enable row level security;
alter table public.demo_account_ledger enable row level security;
alter table public.demo_trades enable row level security;
alter table public.demo_daily_risk enable row level security;
alter table public.demo_risk_settings enable row level security;

revoke all on table public.demo_accounts, public.demo_account_ledger,
    public.demo_trades, public.demo_daily_risk, public.demo_risk_settings
    from anon, authenticated;
grant all on table public.demo_accounts, public.demo_trades,
    public.demo_daily_risk, public.demo_risk_settings to service_role;
grant select, insert on table public.demo_account_ledger to service_role;
revoke update, delete, truncate on table public.demo_account_ledger from service_role;
revoke all on sequence public.demo_account_number_seq from anon, authenticated;
grant usage, select on sequence public.demo_account_number_seq to service_role;

revoke all on function public.enforce_demo_account_limit() from public, anon, authenticated;
revoke all on function public.record_demo_account_initial_funding() from public, anon, authenticated;

comment on table public.demo_accounts is
'Private user-owned demo accounts. All access is through authenticated DXB API server; no live-money execution.';
comment on table public.demo_account_ledger is
'Append-only audit ledger for demo balance funding and future realized P&L entries.';
comment on table public.demo_trades is
'Demo-only order and trade journal. This table does not execute broker orders.';
comment on table public.demo_daily_risk is
'UTC opening-equity and P&L snapshots for server-side demo daily-loss enforcement.';
comment on table public.demo_risk_settings is
'Private demo risk defaults: maximum 5% per trade, 10% daily loss, leverage 1:1000, RR 1:1.3.';
