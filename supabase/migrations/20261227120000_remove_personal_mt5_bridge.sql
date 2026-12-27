-- Remove both MT5 bridge token systems from the database.
-- All previously issued personal and central bridge tokens are invalidated.
drop function if exists public.create_my_mt5_bridge_token();
drop function if exists public.get_my_mt5_bridge_token_status();
drop function if exists public.revoke_my_mt5_bridge_token();
drop function if exists public.resolve_mt5_bridge_token(text);

drop function if exists public.create_my_mt5_central_bridge_token();
drop function if exists public.revoke_my_mt5_central_bridge_token();
drop function if exists public.resolve_mt5_central_bridge_token(text);

drop table if exists private.mt5_bridge_tokens;
drop table if exists private.mt5_central_bridge_tokens;
