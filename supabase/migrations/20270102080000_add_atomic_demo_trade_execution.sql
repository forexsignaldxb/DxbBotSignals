-- Atomic, server-mediated demo order opening and closing.
-- No broker order endpoint is called. The API supplies only values calculated
-- from a fresh Exness quote and a current verified specification.
begin;

-- Demo account balance must be allowed to grow or shrink with realized P/L.
-- The $5,000 cap remains on reload requests and initial account funding.
alter table public.demo_accounts drop constraint if exists demo_accounts_balance_check;
alter table public.demo_accounts add constraint demo_accounts_balance_nonnegative check (balance >= 0);
alter table public.demo_account_ledger drop constraint if exists demo_account_ledger_balance_after_check;
alter table public.demo_account_ledger add constraint demo_account_ledger_balance_after_nonnegative check (balance_after >= 0);

alter table public.demo_trades
    add column if not exists specification_version text,
    add column if not exists close_price numeric(20,10),
    add column if not exists close_idempotency_key text,
    add column if not exists price_value_per_lot numeric(24,10);

create unique index if not exists demo_trades_close_idempotency_unique
    on public.demo_trades(close_idempotency_key)
    where close_idempotency_key is not null;

create or replace function public.open_demo_trade(
    p_user_id uuid,
    p_account_id uuid,
    p_idempotency_key text,
    p_source text,
    p_symbol text,
    p_direction text,
    p_volume numeric,
    p_execution_entry numeric,
    p_stop_loss numeric,
    p_take_profit numeric,
    p_estimated_stop_loss numeric,
    p_margin_required numeric,
    p_specification_version text,
    p_price_value_per_lot numeric
)
returns public.demo_trades
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
    account_row public.demo_accounts;
    prior public.demo_trades;
    created public.demo_trades;
    risk_row public.demo_daily_risk;
    day_utc date := (now() at time zone 'UTC')::date;
    equity numeric(18,2);
    used_margin numeric(18,2);
    daily_loss numeric(18,2);
    calculated_loss numeric(14,2);
begin
    if p_user_id is null or p_account_id is null
       or p_idempotency_key is null or length(p_idempotency_key) < 8 or length(p_idempotency_key) > 128
       or p_source not in ('manual','market_watch','signal')
       or p_symbol is null or p_symbol !~ '^[A-Z0-9_.-]{2,32}$'
       or p_symbol in ('US30_X10','US500_X100','USTEC_X100')
       or p_direction not in ('BUY','SELL')
       or p_volume is null or p_volume <= 0 or p_volume <> round(p_volume, 4)
       or p_execution_entry is null or p_execution_entry <= 0
       or p_stop_loss is null or p_stop_loss <= 0
       or p_estimated_stop_loss is null or p_estimated_stop_loss <= 0
       or p_margin_required is null or p_margin_required <= 0
       or p_price_value_per_lot is null or p_price_value_per_lot <= 0
       or p_specification_version is null or length(trim(p_specification_version)) = 0 then
        raise exception 'Demo order request is incomplete or invalid' using errcode = '22023';
    end if;

    perform pg_advisory_xact_lock(hashtextextended(p_idempotency_key, 8801));
    select * into prior from public.demo_trades
    where idempotency_key = p_idempotency_key;
    if found then
        if prior.user_id <> p_user_id or prior.account_id <> p_account_id
           or prior.source <> p_source or prior.symbol <> p_symbol
           or prior.direction <> p_direction or prior.volume <> p_volume
           or prior.execution_entry <> p_execution_entry
           or prior.stop_loss <> p_stop_loss
           or prior.take_profit is distinct from p_take_profit
           or prior.specification_version <> p_specification_version
           or prior.price_value_per_lot <> p_price_value_per_lot then
            raise exception 'Idempotency key was already used for different order details' using errcode = '23505';
        end if;
        return prior;
    end if;

    select * into account_row
    from public.demo_accounts
    where id = p_account_id and user_id = p_user_id and status = 'active'
    for update;
    if not found then
        raise exception 'Active demo account not found' using errcode = 'P0002';
    end if;

    select coalesce(sum(floating_pnl),0), coalesce(sum(margin_required),0)
      into equity, used_margin
    from public.demo_trades
    where account_id = p_account_id and user_id = p_user_id and status = 'OPEN';
    equity := account_row.balance + equity;

    insert into public.demo_daily_risk(account_id,user_id,utc_day,opening_equity)
    values (p_account_id,p_user_id,day_utc,equity)
    on conflict (account_id,utc_day) do nothing;
    select * into risk_row from public.demo_daily_risk
    where account_id = p_account_id and utc_day = day_utc
    for update;
    daily_loss := greatest(0, -(risk_row.realized_pnl + risk_row.floating_pnl));

    calculated_loss := round(abs(p_execution_entry - p_stop_loss) * p_volume * p_price_value_per_lot, 2);
    if abs(calculated_loss - p_estimated_stop_loss) > 0.01 then
        raise exception 'Server-calculated stop-loss amount does not match the trade inputs' using errcode = '23514';
    end if;
    if calculated_loss > equity * 0.05 then
        raise exception 'Estimated stop-loss risk exceeds the 5%% per-trade limit' using errcode = '23514';
    end if;
    if daily_loss >= risk_row.opening_equity * 0.10 then
        raise exception 'Daily loss limit reached; new demo orders are blocked' using errcode = '23514';
    end if;
    if p_margin_required > equity - used_margin then
        raise exception 'Insufficient free margin for this demo order' using errcode = '23514';
    end if;
    if (p_direction = 'BUY' and p_stop_loss >= p_execution_entry)
       or (p_direction = 'SELL' and p_stop_loss <= p_execution_entry) then
        raise exception 'Stop-loss is on the wrong side of the entry price' using errcode = '22023';
    end if;
    if p_take_profit is not null then
        if (p_direction = 'BUY' and p_take_profit <= p_execution_entry)
           or (p_direction = 'SELL' and p_take_profit >= p_execution_entry) then
            raise exception 'Take-profit is on the wrong side of the entry price' using errcode = '22023';
        end if;
        if abs(p_take_profit - p_execution_entry) / abs(p_execution_entry - p_stop_loss) < 1.3 then
            raise exception 'Take-profit does not meet the minimum 1:1.3 risk/reward ratio' using errcode = '23514';
        end if;
    end if;

    insert into public.demo_trades(
        account_id,user_id,idempotency_key,source,symbol,direction,order_type,status,
        volume,requested_entry,execution_entry,stop_loss,take_profit,
        estimated_stop_loss,margin_required,specification_version,price_value_per_lot,opened_at
    ) values (
        p_account_id,p_user_id,p_idempotency_key,p_source,p_symbol,p_direction,'MARKET','OPEN',
        p_volume,p_execution_entry,p_execution_entry,p_stop_loss,p_take_profit,
        calculated_loss,p_margin_required,p_specification_version,p_price_value_per_lot,now()
    ) returning * into created;
    return created;
end;
$$;

create or replace function public.close_demo_trade(
    p_user_id uuid,
    p_account_id uuid,
    p_trade_id uuid,
    p_idempotency_key text,
    p_close_price numeric,
    p_realized_pnl numeric
)
returns public.demo_trades
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
    account_row public.demo_accounts;
    trade_row public.demo_trades;
    prior public.demo_trades;
    closed public.demo_trades;
    ledger_key text;
    day_utc date := (now() at time zone 'UTC')::date;
    new_balance numeric(14,2);
begin
    if p_user_id is null or p_account_id is null or p_trade_id is null
       or p_idempotency_key is null or length(p_idempotency_key) < 8 or length(p_idempotency_key) > 128
       or p_close_price is null or p_close_price <= 0 or p_realized_pnl is null then
        raise exception 'Demo close request is invalid' using errcode = '22023';
    end if;

    perform pg_advisory_xact_lock(hashtextextended(p_idempotency_key, 8802));
    select * into prior from public.demo_trades
    where close_idempotency_key = p_idempotency_key;
    if found then
        if prior.user_id <> p_user_id or prior.account_id <> p_account_id or prior.id <> p_trade_id
           or prior.close_price <> p_close_price or prior.realized_pnl <> p_realized_pnl then
            raise exception 'Close idempotency key was already used for another trade' using errcode = '23505';
        end if;
        return prior;
    end if;

    select * into account_row from public.demo_accounts
    where id = p_account_id and user_id = p_user_id
    for update;
    if not found then
        raise exception 'Demo account not found' using errcode = 'P0002';
    end if;

    select * into trade_row from public.demo_trades
    where id = p_trade_id and account_id = p_account_id and user_id = p_user_id
    for update;
    if not found or trade_row.status <> 'OPEN' then
        raise exception 'Open demo trade not found' using errcode = 'P0002';
    end if;

    new_balance := account_row.balance + p_realized_pnl;
    if new_balance < 0 then
        raise exception 'Close would make demo account balance negative' using errcode = '23514';
    end if;

    update public.demo_accounts
    set balance = new_balance, updated_at = now()
    where id = p_account_id;

    update public.demo_trades
    set status = 'CLOSED', close_price = p_close_price,
        realized_pnl = p_realized_pnl, floating_pnl = 0,
        close_idempotency_key = p_idempotency_key,
        closed_at = now(), updated_at = now()
    where id = p_trade_id
    returning * into closed;

    insert into public.demo_daily_risk(account_id,user_id,utc_day,opening_equity)
    values (p_account_id,p_user_id,day_utc,greatest(account_row.balance, 0.01))
    on conflict (account_id,utc_day) do nothing;

    update public.demo_daily_risk
    set realized_pnl = realized_pnl + p_realized_pnl,
        floating_pnl = floating_pnl - trade_row.floating_pnl,
        updated_at = now()
    where account_id = p_account_id and utc_day = day_utc;

    ledger_key := 'demo-close:' || p_trade_id::text;
    if p_realized_pnl <> 0 then
        insert into public.demo_account_ledger(
            account_id,user_id,entry_type,amount,balance_after,
            reference_type,reference_id,idempotency_key,metadata
        ) values (
            p_account_id,p_user_id,'realized_pnl',p_realized_pnl,new_balance,
            'demo_trade',p_trade_id,ledger_key,
            jsonb_build_object('close_price',p_close_price,'source','demo_execution_api')
        );
    end if;
    return closed;
end;
$$;

revoke all on function public.open_demo_trade(uuid,uuid,text,text,text,text,numeric,numeric,numeric,numeric,numeric,numeric,text,numeric) from public, anon, authenticated;
revoke all on function public.close_demo_trade(uuid,uuid,uuid,text,numeric,numeric) from public, anon, authenticated;
grant execute on function public.open_demo_trade(uuid,uuid,text,text,text,text,numeric,numeric,numeric,numeric,numeric,numeric,text,numeric) to service_role;
grant execute on function public.close_demo_trade(uuid,uuid,uuid,text,numeric,numeric) to service_role;

comment on function public.open_demo_trade is
'Atomically records a demo-only market order after server-side verified quote/spec/risk validation. No broker execution.';
comment on function public.close_demo_trade is
'Atomically closes a demo-only trade, updates account balance and appends realized P/L ledger entry.';

commit;
