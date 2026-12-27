-- Remove personal MT5 bridge credentials and all token RPCs.
-- This intentionally revokes every previously issued personal bridge token.
drop function if exists public.create_my_mt5_bridge_token();
drop function if exists public.get_my_mt5_bridge_token_status();
drop function if exists public.revoke_my_mt5_bridge_token();
drop function if exists public.resolve_mt5_bridge_token(text);
drop table if exists private.mt5_bridge_tokens;
