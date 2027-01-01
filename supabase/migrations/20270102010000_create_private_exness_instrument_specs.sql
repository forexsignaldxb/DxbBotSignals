-- Trusted, versioned Exness contract specifications for demo risk calculations.
-- No broker values are seeded here: import only a verified broker export/snapshot.
begin;

create table if not exists public.exness_instrument_specs (
    id uuid primary key default gen_random_uuid(),
    broker text not null default 'Exness' check (broker = 'Exness'),
    symbol text not null check (symbol = upper(symbol) and symbol ~ '^[A-Z0-9._-]{2,32}$'),
    account_type text not null default 'standard',
    specification_version text not null check (length(trim(specification_version)) > 0),
    contract_size numeric(24,10) check (contract_size is null or contract_size > 0),
    tick_size numeric(24,12) check (tick_size is null or tick_size > 0),
    tick_value_per_lot numeric(24,10) check (tick_value_per_lot is null or tick_value_per_lot > 0),
    price_value_per_lot numeric(24,10) check (price_value_per_lot is null or price_value_per_lot > 0),
    margin_rate numeric(18,10) check (margin_rate is null or margin_rate > 0),
    margin_currency text,
    margin_per_lot numeric(24,10) check (margin_per_lot is null or margin_per_lot > 0),
    minimum_volume numeric(18,8) not null check (minimum_volume > 0),
    maximum_volume numeric(18,8) not null check (maximum_volume >= minimum_volume),
    volume_step numeric(18,8) not null check (volume_step > 0),
    calculation_mode text,
    source text not null check (length(trim(source)) > 0),
    source_url text,
    source_sha256 text check (source_sha256 is null or source_sha256 ~ '^[a-f0-9]{64}$'),
    raw_specification jsonb not null default '{}'::jsonb,
    verification_status text not null default 'pending'
        check (verification_status in ('pending','verified','rejected','expired')),
    position_sizing_enabled boolean not null default false,
    verified_by uuid references auth.users(id) on delete set null,
    verified_at timestamptz,
    effective_at timestamptz not null default now(),
    expires_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint exness_spec_verified_evidence check (
        verification_status <> 'verified'
        or (verified_by is not null and verified_at is not null and source_sha256 is not null)
    ),
    constraint exness_spec_sizing_evidence check (
        not position_sizing_enabled
        or (
            verification_status = 'verified'
            and price_value_per_lot is not null
            and margin_per_lot is not null
            and expires_at is not null
            and expires_at > now()
        )
    ),
    unique (broker, symbol, account_type, specification_version)
);

create index if not exists exness_instrument_specs_current_idx
    on public.exness_instrument_specs (symbol, account_type, effective_at desc)
    where verification_status = 'verified' and position_sizing_enabled = true;

alter table public.exness_instrument_specs enable row level security;
revoke all on public.exness_instrument_specs from anon, authenticated;
grant all on public.exness_instrument_specs to service_role;

comment on table public.exness_instrument_specs is
'Private, versioned Exness broker contract specifications. No browser access. Rows remain non-executable until source evidence is verified and explicitly enabled for sizing.';

commit;
