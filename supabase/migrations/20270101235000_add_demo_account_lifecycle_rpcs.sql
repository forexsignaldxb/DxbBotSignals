-- Authenticated demo-account lifecycle RPCs. Browser roles cannot execute these functions.
alter table public.demo_accounts
    add column if not exists creation_key text;

create unique index if not exists demo_accounts_user_creation_key_unique
    on public.demo_accounts(user_id, creation_key)
    where creation_key is not null;

create or replace function public.create_demo_account(
    p_user_id uuid,
    p_idempotency_key text
)
returns public.demo_accounts
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
    existing public.demo_accounts;
    created public.demo_accounts;
    active_count integer;
begin
    if p_user_id is null or p_idempotency_key is null
       or length(p_idempotency_key) < 8 or length(p_idempotency_key) > 128 then
        raise exception 'A valid account creation idempotency key is required'
            using errcode = '22023';
    end if;

    perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 7701));

    select * into existing
    from public.demo_accounts
    where user_id = p_user_id and creation_key = p_idempotency_key;
    if found then
        return existing;
    end if;

    select count(*) into active_count
    from public.demo_accounts
    where user_id = p_user_id and status = 'active';
    if active_count >= 3 then
        raise exception 'A user may have at most three active demo accounts'
            using errcode = '23514';
    end if;

    insert into public.demo_accounts(user_id, creation_key, is_default)
    values (p_user_id, p_idempotency_key, active_count = 0)
    returning * into created;
    return created;
end;
$$;

create or replace function public.set_demo_default_account(
    p_user_id uuid,
    p_account_id uuid
)
returns public.demo_accounts
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
    selected public.demo_accounts;
begin
    if p_user_id is null or p_account_id is null then
        raise exception 'User and account are required' using errcode = '22023';
    end if;

    perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 7701));
    select * into selected
    from public.demo_accounts
    where id = p_account_id and user_id = p_user_id and status = 'active'
    for update;
    if not found then
        raise exception 'Active demo account not found' using errcode = 'P0002';
    end if;

    update public.demo_accounts
    set is_default = false, updated_at = now()
    where user_id = p_user_id and status = 'active' and is_default;

    update public.demo_accounts
    set is_default = true, updated_at = now()
    where id = p_account_id and user_id = p_user_id;

    select * into selected from public.demo_accounts where id = p_account_id;
    return selected;
end;
$$;

create or replace function public.reload_demo_account(
    p_user_id uuid,
    p_account_id uuid,
    p_target_balance numeric,
    p_idempotency_key text
)
returns public.demo_accounts
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
    account_row public.demo_accounts;
    prior public.demo_account_ledger;
    delta numeric(14,2);
    ledger_key text;
begin
    if p_user_id is null or p_account_id is null
       or p_target_balance is null or p_target_balance <= 0
       or p_target_balance > 5000
       or p_idempotency_key is null
       or length(p_idempotency_key) < 8 or length(p_idempotency_key) > 128 then
        raise exception 'A valid target balance and idempotency key are required'
            using errcode = '22023';
    end if;

    ledger_key := 'reload:' || p_account_id::text || ':' || p_idempotency_key;
    select * into account_row
    from public.demo_accounts
    where id = p_account_id and user_id = p_user_id
    for update;
    if not found then
        raise exception 'Demo account not found' using errcode = 'P0002';
    end if;

    select * into prior from public.demo_account_ledger
    where idempotency_key = ledger_key;
    if found then
        if prior.user_id <> p_user_id or
           coalesce((prior.metadata->>'target_balance')::numeric, -1) <> p_target_balance then
            raise exception 'Idempotency key was already used with different reload details'
                using errcode = '23505';
        end if;
        return account_row;
    end if;

    if account_row.status <> 'active' then
        raise exception 'Active demo account not found' using errcode = 'P0002';
    end if;
    if p_target_balance <= account_row.balance then
        raise exception 'Target balance must exceed the current balance'
            using errcode = '22023';
    end if;

    delta := p_target_balance - account_row.balance;
    update public.demo_accounts
    set balance = p_target_balance, updated_at = now()
    where id = p_account_id
    returning * into account_row;

    insert into public.demo_account_ledger
        (account_id, user_id, entry_type, amount, balance_after,
         idempotency_key, metadata)
    values
        (p_account_id, p_user_id, 'reload', delta, p_target_balance,
         ledger_key, jsonb_build_object('target_balance', p_target_balance,
                                        'source', 'authenticated_demo_account_api'));
    return account_row;
end;
$$;

create or replace function public.close_demo_account(
    p_user_id uuid,
    p_account_id uuid
)
returns public.demo_accounts
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
    account_row public.demo_accounts;
    replacement_id uuid;
begin
    if p_user_id is null or p_account_id is null then
        raise exception 'User and account are required' using errcode = '22023';
    end if;

    perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 7701));
    select * into account_row
    from public.demo_accounts
    where id = p_account_id and user_id = p_user_id
    for update;
    if not found then
        raise exception 'Demo account not found' using errcode = 'P0002';
    end if;
    if account_row.status = 'closed' then
        return account_row;
    end if;

    if exists (
        select 1 from public.demo_trades
        where account_id = p_account_id and user_id = p_user_id
          and status in ('PENDING', 'OPEN')
    ) then
        raise exception 'Resolve all pending and open demo trades before closing this account'
            using errcode = '23514';
    end if;

    if account_row.is_default then
        select id into replacement_id
        from public.demo_accounts
        where user_id = p_user_id and status = 'active' and id <> p_account_id
        order by created_at, account_number
        limit 1
        for update;
        update public.demo_accounts
        set is_default = false, updated_at = now()
        where id = p_account_id;

        if replacement_id is not null then
            update public.demo_accounts
            set is_default = true, updated_at = now()
            where id = replacement_id;
        end if;
    end if;

    update public.demo_accounts
    set status = 'closed', is_default = false,
        closed_at = now(), updated_at = now()
    where id = p_account_id
    returning * into account_row;
    return account_row;
end;
$$;

revoke all on function public.create_demo_account(uuid, text) from public, anon, authenticated;
revoke all on function public.set_demo_default_account(uuid, uuid) from public, anon, authenticated;
revoke all on function public.reload_demo_account(uuid, uuid, numeric, text) from public, anon, authenticated;
revoke all on function public.close_demo_account(uuid, uuid) from public, anon, authenticated;
grant execute on function public.create_demo_account(uuid, text) to service_role;
grant execute on function public.set_demo_default_account(uuid, uuid) to service_role;
grant execute on function public.reload_demo_account(uuid, uuid, numeric, text) to service_role;
grant execute on function public.close_demo_account(uuid, uuid) to service_role;
