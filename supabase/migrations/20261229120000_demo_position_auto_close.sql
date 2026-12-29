-- Add demo-only automatic SL/TP closure and durable close reason to the private journal.
alter table public.dxb_manual_positions
  add column if not exists position_type text not null default 'MANUAL'
    check (position_type in ('DEMO','MANUAL')),
  add column if not exists close_reason text
    check (close_reason is null or close_reason in ('STOP_LOSS','TAKE_PROFIT','MANUAL'));

create index if not exists dxb_manual_positions_demo_open_idx
  on public.dxb_manual_positions(user_id, symbol)
  where status = 'OPEN' and position_type = 'DEMO';
