-- =============================================================================
-- 0003: business settings, tax rates, invoice series, role discount limits,
--       per-organization document counters
-- No real business data (GSTIN, address, tax rates) is inserted here.
-- =============================================================================

create table public.business_settings (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  -- Business profile (entered by the owner)
  legal_name text,
  trade_name text,
  gstin text check (gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  pan text check (pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  address_line1 text,
  address_line2 text,
  city text,
  state_name text,
  state_code text check (state_code ~ '^[0-9]{2}$'),
  pincode text check (pincode ~ '^[1-9][0-9]{5}$'),
  phone text,
  email text check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  -- Currency / financial year
  currency_code text not null default 'INR' check (currency_code ~ '^[A-Z]{3}$'),
  financial_year_start_month smallint not null default 4 check (financial_year_start_month between 1 and 12),
  -- Credit rules (defaults supplied by the business owner: 90 days, 18% p.a.)
  default_credit_days integer not null default 90 check (default_credit_days between 0 and 3650),
  overdue_interest_rate numeric(5, 2) not null default 18.00 check (overdue_interest_rate between 0 and 100),
  interest_grace_days integer not null default 0 check (interest_grace_days between 0 and 365),
  block_credit_when_overdue boolean not null default false,
  -- Tax / invoice behaviour
  prices_include_tax boolean not null default false,
  round_off_invoice_total boolean not null default true,
  invoice_prefix text not null default 'INV' check (invoice_prefix ~ '^[A-Za-z0-9]{1,8}$'),
  invoice_number_padding smallint not null default 5 check (invoice_number_padding between 1 and 10),
  invoice_include_financial_year boolean not null default true,
  invoice_separator text not null default '/' check (invoice_separator in ('/', '-')),
  invoice_terms text check (length(invoice_terms) <= 2000),
  -- Inventory
  remnant_threshold_meters numeric(12, 3) check (remnant_threshold_meters > 0),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null,
  -- GST invoice numbers are limited to 16 characters. Invoice numbers use the
  -- short FY label ("26-27", 5 chars), so: prefix + sep + [fy + sep] + padding ≤ 16.
  constraint business_settings_invoice_number_fits check (
    length(invoice_prefix) + 1 + invoice_number_padding
      + case when invoice_include_financial_year then 6 else 0 end <= 16
  )
);
create trigger business_settings_updated_at before update on public.business_settings
  for each row execute function app.set_updated_at();

comment on column public.business_settings.overdue_interest_rate is
  'Simple interest, percent per annum, Actual/365 day count, on overdue principal.';
comment on column public.business_settings.remnant_threshold_meters is
  'Rolls with remaining length > 0 and below this are classified as remnants. NULL disables remnant classification.';

-- GST rates are configured by the business; nothing is seeded.
create table public.tax_rates (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  name text not null check (length(btrim(name)) between 1 and 60),
  rate numeric(5, 2) not null check (rate between 0 and 100),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, name),
  unique (organization_id, id)
);
create trigger tax_rates_updated_at before update on public.tax_rates
  for each row execute function app.set_updated_at();

-- Invoice number sequences per organization / store / financial year.
create table public.invoice_series (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  store_id uuid,
  financial_year text not null check (financial_year ~ '^[0-9]{4}(-[0-9]{2})?$'),
  prefix text not null,
  next_number integer not null default 1 check (next_number >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organization_id, store_id) references public.stores (organization_id, id),
  unique nulls not distinct (organization_id, store_id, financial_year, prefix)
);
create trigger invoice_series_updated_at before update on public.invoice_series
  for each row execute function app.set_updated_at();

-- Maximum effective discount (vs list price) a role may give. No row = no limit.
create table public.role_discount_limits (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  role public.app_role not null,
  max_discount_percent numeric(5, 2) not null check (max_discount_percent between 0 and 100),
  updated_at timestamptz not null default now(),
  primary key (organization_id, role)
);

-- Generic gap-free counters (roll codes, transfer numbers…), locked per row.
create table public.document_counters (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  counter_key text not null check (counter_key ~ '^[a-z_:0-9-]{1,60}$'),
  next_value bigint not null default 1 check (next_value >= 1),
  primary key (organization_id, counter_key)
);

create or replace function app.next_counter(p_org uuid, p_key text)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_value bigint;
begin
  insert into public.document_counters (organization_id, counter_key, next_value)
  values (p_org, p_key, 2)
  on conflict (organization_id, counter_key)
  do update set next_value = public.document_counters.next_value + 1
  returning next_value - 1 into v_value;
  return v_value;
end;
$$;
revoke all on function app.next_counter(uuid, text) from public;

-- Financial-year label for a date ("2026-27" for April start; "2026" for January start).
create or replace function app.financial_year_label(p_date date, p_start_month integer)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_start_month = 1 then extract(year from p_date)::int::text
    else (
      case when extract(month from p_date) >= p_start_month
        then extract(year from p_date)::int
        else extract(year from p_date)::int - 1 end
    )::text || '-' || lpad((((case when extract(month from p_date) >= p_start_month
        then extract(year from p_date)::int
        else extract(year from p_date)::int - 1 end) + 1) % 100)::text, 2, '0')
  end
$$;

-- Short FY label used inside invoice numbers: '2026-27' → '26-27'; '2026' stays '2026'.
create or replace function app.short_financial_year_label(p_label text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_label ~ '^[0-9]{4}-[0-9]{2}$' then right(split_part(p_label, '-', 1), 2) || '-' || split_part(p_label, '-', 2)
    else p_label
  end
$$;

-- Allocates the next invoice number atomically (row lock on the series).
-- Mirrors formatInvoiceNumber() in src/domain/financial-year.ts.
create or replace function app.next_invoice_number(p_org uuid, p_store uuid, p_invoice_date date)
returns table (out_invoice_number text, out_financial_year text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.business_settings%rowtype;
  v_fy text;
  v_seq integer;
  v_number text;
begin
  select * into s from public.business_settings where organization_id = p_org;
  if not found then
    raise exception 'Business settings are missing for this organization' using errcode = 'P0001';
  end if;
  v_fy := app.financial_year_label(p_invoice_date, s.financial_year_start_month);

  insert into public.invoice_series (organization_id, store_id, financial_year, prefix, next_number)
  values (p_org, p_store, v_fy, s.invoice_prefix, 2)
  on conflict (organization_id, store_id, financial_year, prefix)
  do update set next_number = public.invoice_series.next_number + 1
  returning next_number - 1 into v_seq;

  v_number := concat_ws(
    s.invoice_separator,
    s.invoice_prefix,
    case when s.invoice_include_financial_year then app.short_financial_year_label(v_fy) end,
    lpad(v_seq::text, s.invoice_number_padding, '0')
  );
  if length(v_number) > 16 then
    raise exception 'Invoice number % exceeds 16 characters; shorten the prefix or padding', v_number
      using errcode = 'P0001';
  end if;
  out_invoice_number := v_number;
  out_financial_year := v_fy;
  return next;
end;
$$;
revoke all on function app.next_invoice_number(uuid, uuid, date) from public;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.business_settings enable row level security;
alter table public.tax_rates enable row level security;
alter table public.invoice_series enable row level security;
alter table public.role_discount_limits enable row level security;
alter table public.document_counters enable row level security;

-- Every member can read settings (POS needs invoice/tax behaviour).
create policy "members read settings" on public.business_settings
  for select to authenticated using (organization_id = (select app.current_org_id()));
create policy "owners update settings" on public.business_settings
  for update to authenticated
  using (organization_id = (select app.current_org_id()) and (select app.has_permission('settings.manage')))
  with check (organization_id = (select app.current_org_id()));

create policy "members read tax rates" on public.tax_rates
  for select to authenticated using (organization_id = (select app.current_org_id()));
create policy "owners insert tax rates" on public.tax_rates
  for insert to authenticated
  with check (organization_id = (select app.current_org_id()) and (select app.has_permission('settings.manage')));
create policy "owners update tax rates" on public.tax_rates
  for update to authenticated
  using (organization_id = (select app.current_org_id()) and (select app.has_permission('settings.manage')))
  with check (organization_id = (select app.current_org_id()));

create policy "settings viewers read invoice series" on public.invoice_series
  for select to authenticated
  using (organization_id = (select app.current_org_id()) and (select app.has_permission('settings.view')));

create policy "members read discount limits" on public.role_discount_limits
  for select to authenticated using (organization_id = (select app.current_org_id()));
create policy "owners manage discount limits" on public.role_discount_limits
  for all to authenticated
  using (organization_id = (select app.current_org_id()) and (select app.has_permission('settings.manage')))
  with check (organization_id = (select app.current_org_id()) and (select app.has_permission('settings.manage')));

-- invoice_series and document_counters are written only by SECURITY DEFINER functions.
revoke insert, update, delete on public.invoice_series, public.document_counters from anon, authenticated;
revoke insert, delete on public.business_settings from anon, authenticated;
