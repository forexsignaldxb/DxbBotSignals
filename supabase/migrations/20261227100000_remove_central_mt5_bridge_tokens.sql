-- Remove the legacy central MT5 bridge token system.
-- All previously issued central bridge tokens are invalidated.
drop function if exists public.create_my_mt5_central_bridge_token();
drop function if exists public.revoke_my_mt5_central_bridge_token();
drop function if exists public.resolve_mt5_central_bridge_token(text);
drop table if exists private.mt5_central_bridge_tokens;
