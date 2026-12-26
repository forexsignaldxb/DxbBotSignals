-- Personal MT5 bridge tokens are long-lived and revocable by the account owner.
-- Existing active personal tokens are upgraded to non-expiring.
-- Only the server-side API (service_role) may resolve raw bridge tokens.
update private.mt5_bridge_tokens set expires_at = null where revoked_at is null;

create or replace function public.create_my_mt5_bridge_token()
returns text
language plpgsql
security definer
set search_path = ''
as $function$
declare v_token text;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not exists (select 1 from public.profiles p where p.id = auth.uid() and p.account_status = 'active') then
    raise exception 'Active account required';
  end if;
  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into private.mt5_bridge_tokens(user_id, token_hash, created_at, expires_at, revoked_at, last_seen_at)
  values (auth.uid(), encode(extensions.digest(v_token, 'sha256'), 'hex'), now(), null, null, null)
  on conflict (user_id) do update
    set token_hash = excluded.token_hash, created_at = now(),
        expires_at = null, revoked_at = null, last_seen_at = null;
  return v_token;
end;
$function$;

create or replace function public.get_my_mt5_bridge_token_status()
returns table(expires_at timestamptz, active boolean)
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  return query
    select t.expires_at, (t.revoked_at is null and (t.expires_at is null or t.expires_at > now()))
    from private.mt5_bridge_tokens t where t.user_id = auth.uid();
end;
$function$;

create or replace function public.resolve_mt5_bridge_token(p_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare v_user uuid;
begin
  if p_token is null or length(p_token) < 32 or length(p_token) > 256 then return null; end if;
  select t.user_id into v_user
  from private.mt5_bridge_tokens t
  join public.profiles p on p.id = t.user_id and p.account_status = 'active'
  where t.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
    and t.revoked_at is null
    and (t.expires_at is null or t.expires_at > now());
  if v_user is not null then
    update private.mt5_bridge_tokens set last_seen_at = now() where user_id = v_user;
  end if;
  return v_user;
end;
$function$;

revoke execute on function public.create_my_mt5_bridge_token() from public, anon;
revoke execute on function public.get_my_mt5_bridge_token_status() from public, anon;
revoke execute on function public.revoke_my_mt5_bridge_token() from public, anon;
revoke execute on function public.resolve_mt5_bridge_token(text) from public, anon, authenticated;
grant execute on function public.create_my_mt5_bridge_token() to authenticated;
grant execute on function public.get_my_mt5_bridge_token_status() to authenticated;
grant execute on function public.revoke_my_mt5_bridge_token() to authenticated;
grant execute on function public.resolve_mt5_bridge_token(text) to service_role;
