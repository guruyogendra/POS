-- =============================================================================
-- 0015: Retail / wholesale billing — GST treatment
--
--  * Tax basis per selling channel (business setting):
--      retail_prices_include_tax    default TRUE  (shelf price is what the customer pays)
--      wholesale_prices_include_tax default FALSE (GST is added on top of the wholesale price)
--    The old single prices_include_tax flag is no longer read by billing.
--  * GST rates get effective-dated versions with an append-only audit trail.
--    Billing uses the version in force on the invoice date. Rate changes cannot
--    be backdated (issued invoices keep the rate they were billed at).
--  * Product HSN / GST-rate assignments are audited (product_tax_history).
--  * GSTIN checksum, GSTIN↔state and GSTIN↔PAN consistency for the business,
--    customers and suppliers (NOT VALID: enforced for new and changed rows).
--  * Customers: PAN. State code is filled from the GSTIN when left blank.
--  * Sales invoices: idempotency key (client_request_id), seller snapshot
--    (GSTIN, legal name), buyer state, invoice kind (b2b / b2c), review flags.
--  * create_sales_invoice v3:
--      - channel tax basis; effective-dated rates
--      - place of supply: retail = the shop's state unless explicitly given
--        (flagged for review when it differs); wholesale = explicit, else the
--        customer's state, else STOP with an explanation
--      - wholesale bills need a customer record
--      - B2B (buyer GSTIN) needs the business GSTIN, a valid buyer GSTIN and
--        an HSN code on every line; otherwise STOP
--      - a replayed client_request_id returns the original invoice (no duplicate)
--
-- No business data (GST rates, HSN codes, GSTINs) is inserted.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- GSTIN checksum (same mod-36 algorithm as src/domain/gst.ts gstinCheckChar)
-- Structure + checksum only: it does NOT prove the GSTIN is active on the GST portal.
-- ---------------------------------------------------------------------------
create or replace function app.gstin_is_valid(p text)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  c constant text := '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  s integer := 0;
  prod integer;
  i integer;
begin
  if p is null then return null; end if;
  if p !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' then return false; end if;
  for i in 1 .. 14 loop
    prod := (strpos(c, substr(p, i, 1)) - 1) * case when i % 2 = 1 then 1 else 2 end;
    s := s + prod / 36 + prod % 36;
  end loop;
  return substr(c, ((36 - s % 36) % 36) + 1, 1) = substr(p, 15, 1);
end;
$$;
grant execute on function app.gstin_is_valid(text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Business settings: per-channel tax basis + GSTIN consistency
-- ---------------------------------------------------------------------------
alter table public.business_settings
  add column retail_prices_include_tax boolean not null default true,
  add column wholesale_prices_include_tax boolean not null default false;
comment on column public.business_settings.retail_prices_include_tax is
  'Retail selling prices already include GST (customer pays the shelf price). Taxable value is extracted on the invoice.';
comment on column public.business_settings.wholesale_prices_include_tax is
  'Wholesale selling prices include GST. Default false: GST is added on top of the wholesale price.';
comment on column public.business_settings.prices_include_tax is
  'SUPERSEDED by retail_prices_include_tax / wholesale_prices_include_tax (migration 0015). Not read by billing.';

alter table public.business_settings
  add constraint business_settings_gstin_checksum check (gstin is null or app.gstin_is_valid(gstin)) not valid,
  add constraint business_settings_gstin_state check (gstin is null or state_code is null or left(gstin, 2) = state_code) not valid,
  add constraint business_settings_gstin_pan check (gstin is null or pan is null or substr(gstin, 3, 10) = pan) not valid;

-- ---------------------------------------------------------------------------
-- Customers / suppliers: PAN, GSTIN consistency, state from GSTIN
-- ---------------------------------------------------------------------------
alter table public.customers
  add column pan text check (pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$');
alter table public.customers
  add constraint customers_gstin_checksum check (gstin is null or app.gstin_is_valid(gstin)) not valid,
  add constraint customers_gstin_state check (gstin is null or state_code is null or left(gstin, 2) = state_code) not valid,
  add constraint customers_gstin_pan check (gstin is null or pan is null or substr(gstin, 3, 10) = pan) not valid;
alter table public.suppliers
  add constraint suppliers_gstin_checksum check (gstin is null or app.gstin_is_valid(gstin)) not valid;

create or replace function app.fill_state_from_gstin()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.gstin := nullif(upper(btrim(new.gstin)), '');
  if new.gstin is not null and new.state_code is null then
    new.state_code := left(new.gstin, 2);
  end if;
  return new;
end;
$$;
create trigger customers_fill_state before insert or update of gstin, state_code on public.customers
  for each row execute function app.fill_state_from_gstin();

-- ---------------------------------------------------------------------------
-- GST rate versions (effective dates + audit trail)
-- ---------------------------------------------------------------------------
create table public.tax_rate_versions (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations (id) on delete restrict,
  tax_rate_id uuid not null,
  rate numeric(5, 2) not null check (rate between 0 and 100),
  effective_from date not null,
  note text check (length(note) <= 500),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (organization_id, tax_rate_id) references public.tax_rates (organization_id, id)
);
create index tax_rate_versions_lookup_idx on public.tax_rate_versions (tax_rate_id, effective_from desc, id desc);
create trigger tax_rate_versions_append_only before update or delete on public.tax_rate_versions
  for each row execute function app.prevent_mutation();
alter table public.tax_rate_versions enable row level security;
create policy "members read tax rate versions" on public.tax_rate_versions
  for select to authenticated using (organization_id = (select app.current_org_id()));
revoke insert, update, delete, truncate on public.tax_rate_versions from anon, authenticated;
revoke all on public.tax_rate_versions from anon;

comment on table public.tax_rate_versions is
  'Append-only history of GST rate values. The version with the latest effective_from <= invoice date applies.';

-- Rate in force on a date (latest effective_from <= date; later entries win on the same date).
create or replace function app.tax_rate_on(p_tax_rate_id uuid, p_date date)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select v.rate from public.tax_rate_versions v
   where v.tax_rate_id = p_tax_rate_id and v.effective_from <= p_date
   order by v.effective_from desc, v.id desc
   limit 1
$$;
revoke all on function app.tax_rate_on(uuid, date) from public, anon;
grant execute on function app.tax_rate_on(uuid, date) to authenticated, service_role;

-- Keeps tax_rates.rate equal to the rate in force today (display convenience).
create or replace function app.apply_due_tax_rates(p_org uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('app.tax_rate_sync', 'on', true);
  update public.tax_rates t
     set rate = c.rate
    from (select t2.id, app.tax_rate_on(t2.id, app.today_ist()) as rate
            from public.tax_rates t2 where t2.organization_id = p_org) c
   where t.id = c.id and c.rate is not null and t.rate <> c.rate;
  perform set_config('app.tax_rate_sync', 'off', true);
end;
$$;
revoke all on function app.apply_due_tax_rates(uuid) from public, anon, authenticated;

-- A new tax rate starts with a version effective today.
create or replace function app.tax_rate_initial_version()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.tax_rate_versions (organization_id, tax_rate_id, rate, effective_from, note)
  values (new.organization_id, new.id, new.rate, app.today_ist(), 'Rate created');
  return new;
end;
$$;
create trigger tax_rates_initial_version after insert on public.tax_rates
  for each row execute function app.tax_rate_initial_version();

-- Rate values change only through set_tax_rate (so every change has a date and reason).
create or replace function app.guard_tax_rate_value()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.rate is distinct from old.rate and coalesce(current_setting('app.tax_rate_sync', true), '') <> 'on' then
    raise exception 'Change GST rates with set_tax_rate (an effective date and reason are recorded)' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger tax_rates_guard_value before update on public.tax_rates
  for each row execute function app.guard_tax_rate_value();

-- Existing rates (if any) get their current value as the first version.
insert into public.tax_rate_versions (organization_id, tax_rate_id, rate, effective_from, note, created_by)
select t.organization_id, t.id, t.rate, least((t.created_at at time zone 'Asia/Kolkata')::date, app.today_ist()),
       'Existing rate when effective dating was introduced', null
  from public.tax_rates t
 where not exists (select 1 from public.tax_rate_versions v where v.tax_rate_id = t.id);

create or replace function public.set_tax_rate(p_tax_rate_id uuid, p_rate numeric, p_effective_from date, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_permission('settings.manage');
begin
  if p_rate is null or p_rate < 0 or p_rate > 100 then
    raise exception 'GST rate must be between 0 and 100' using errcode = '22023';
  end if;
  if p_effective_from is null then
    raise exception 'Effective date is required' using errcode = '22023';
  end if;
  if p_effective_from < app.today_ist() then
    raise exception 'GST rate changes cannot be backdated; issued invoices keep the rate they were billed at' using errcode = '22023';
  end if;
  if length(btrim(coalesce(p_note, ''))) < 3 then
    raise exception 'Give a reason for the rate change (e.g. the notification or accountant advice)' using errcode = '22023';
  end if;
  perform 1 from public.tax_rates where id = p_tax_rate_id and organization_id = v_org for update;
  if not found then raise exception 'Tax rate not found' using errcode = 'P0002'; end if;
  insert into public.tax_rate_versions (organization_id, tax_rate_id, rate, effective_from, note)
  values (v_org, p_tax_rate_id, round(p_rate, 2), p_effective_from, btrim(p_note));
  perform app.apply_due_tax_rates(v_org);
end;
$$;
revoke all on function public.set_tax_rate(uuid, numeric, date, text) from public, anon;
grant execute on function public.set_tax_rate(uuid, numeric, date, text) to authenticated;

-- Current and scheduled rate per tax rate, for the settings screen.
create view public.tax_rate_schedule with (security_invoker = true) as
select t.id as tax_rate_id, t.organization_id, t.name, t.is_active,
       app.tax_rate_on(t.id, app.today_ist()) as current_rate,
       (select v.rate from public.tax_rate_versions v
         where v.tax_rate_id = t.id and v.effective_from > app.today_ist()
         order by v.effective_from, v.id desc limit 1) as next_rate,
       (select v.effective_from from public.tax_rate_versions v
         where v.tax_rate_id = t.id and v.effective_from > app.today_ist()
         order by v.effective_from, v.id desc limit 1) as next_effective_from
  from public.tax_rates t;

create view public.tax_rate_version_details with (security_invoker = true) as
select v.id, v.organization_id, v.tax_rate_id, t.name as tax_rate_name, v.rate, v.effective_from, v.note,
       v.created_at, v.created_by, coalesce(p.full_name, case when v.created_by is null then 'System' end) as created_by_name
  from public.tax_rate_versions v
  join public.tax_rates t on t.id = v.tax_rate_id
  left join public.profiles p on p.id = v.created_by;

-- ---------------------------------------------------------------------------
-- Product HSN / GST-rate assignment history
-- ---------------------------------------------------------------------------
create table public.product_tax_history (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations (id) on delete restrict,
  product_id uuid not null,
  old_hsn_code_id uuid,
  new_hsn_code_id uuid,
  old_tax_rate_id uuid,
  new_tax_rate_id uuid,
  changed_by uuid default auth.uid() references auth.users (id) on delete set null,
  changed_at timestamptz not null default now(),
  foreign key (organization_id, product_id) references public.products (organization_id, id)
);
create index product_tax_history_product_idx on public.product_tax_history (product_id, changed_at desc);
create trigger product_tax_history_append_only before update or delete on public.product_tax_history
  for each row execute function app.prevent_mutation();
alter table public.product_tax_history enable row level security;
create policy "catalogue viewers read product tax history" on public.product_tax_history
  for select to authenticated
  using (organization_id = (select app.current_org_id()) and (select app.has_permission('catalog.view')));
revoke insert, update, delete, truncate on public.product_tax_history from anon, authenticated;
revoke all on public.product_tax_history from anon;

create or replace function app.record_product_tax_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.hsn_code_id is null and new.tax_rate_id is null then return new; end if;
    insert into public.product_tax_history (organization_id, product_id, new_hsn_code_id, new_tax_rate_id)
    values (new.organization_id, new.id, new.hsn_code_id, new.tax_rate_id);
  elsif new.hsn_code_id is distinct from old.hsn_code_id or new.tax_rate_id is distinct from old.tax_rate_id then
    insert into public.product_tax_history (organization_id, product_id, old_hsn_code_id, new_hsn_code_id, old_tax_rate_id, new_tax_rate_id)
    values (new.organization_id, new.id, old.hsn_code_id, new.hsn_code_id, old.tax_rate_id, new.tax_rate_id);
  end if;
  return new;
end;
$$;
create trigger products_tax_history after insert or update of hsn_code_id, tax_rate_id on public.products
  for each row execute function app.record_product_tax_change();

-- ---------------------------------------------------------------------------
-- Sales invoices: idempotency, seller/buyer snapshot, invoice kind, review flags
-- ---------------------------------------------------------------------------
alter table public.sales_invoices
  add column client_request_id text check (client_request_id ~ '^[A-Za-z0-9_-]{8,100}$'),
  add column seller_gstin text,
  add column seller_legal_name text,
  add column customer_state_code text check (customer_state_code ~ '^[0-9]{2}$'),
  add column invoice_kind text not null default 'b2c' check (invoice_kind in ('b2b', 'b2c')),
  add column tax_review_reasons text[] not null default '{}';
update public.sales_invoices set invoice_kind = 'b2b' where customer_gstin is not null and invoice_kind <> 'b2b';
alter table public.sales_invoices
  add constraint sales_invoices_request_uq unique (organization_id, client_request_id),
  add constraint sales_invoices_kind_matches_gstin check ((invoice_kind = 'b2b') = (customer_gstin is not null)) not valid;
comment on column public.sales_invoices.client_request_id is
  'Idempotency key from the POS. Replaying the same key returns the original invoice instead of billing twice.';
comment on column public.sales_invoices.tax_review_reasons is
  'Reasons this invoice needs owner/accountant review, e.g. seller_gstin_missing, retail_place_of_supply_differs.';

-- ---------------------------------------------------------------------------
-- create_sales_invoice v3
-- payload = {
--   "channel": "retail" | "wholesale",
--   "client_request_id": text (8–100 chars [A-Za-z0-9_-]) — recommended,
--   "store_id": uuid | null,
--   "customer_id": uuid | null   (required for wholesale),
--   "customer_name": text        (retail walk-in only),
--   "place_of_supply_state_code": "NN" | null,
--   "is_credit_sale": bool, "bill_discount": numeric, "notes": text,
--   "lines": [{ "variant_id", "warehouse_id", "roll_id"?, "quantity",
--               "negotiated_price"?, "discount_percent"?, "discount_amount"? }]
-- }
-- ---------------------------------------------------------------------------
create or replace function public.create_sales_invoice(p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_permission('sales.create');
  v_uid uuid := auth.uid();
  v_role public.app_role := app.current_app_role();
  s public.business_settings;
  v_channel public.sale_channel;
  v_today date := app.today_ist();
  v_customer public.customers;
  v_has_customer boolean := false;
  v_is_credit boolean := coalesce((p_payload ->> 'is_credit_sale')::boolean, false);
  v_store uuid := nullif(p_payload ->> 'store_id', '')::uuid;
  v_request text := nullif(btrim(p_payload ->> 'client_request_id'), '');
  v_existing public.sales_invoices;
  v_incl boolean;
  v_b2b boolean := false;
  v_reasons text[] := '{}';
  v_seller_state text;
  v_pos text;
  v_supply public.supply_type;
  v_line jsonb;
  v_no integer := 0;
  v_info record;
  v_line_rate numeric(5, 2);
  v_qty numeric(12, 3);
  v_list numeric(14, 2);
  v_min numeric(14, 2);
  v_unit numeric(14, 2);
  v_source public.price_source;
  v_neg numeric;
  v_pct numeric(5, 2);
  v_amt numeric(14, 2);
  v_gross numeric(14, 2);
  v_ldisc numeric(14, 2);
  v_approved uuid;
  v_bill numeric(14, 2) := round(coalesce((p_payload ->> 'bill_discount')::numeric, 0), 2);
  v_net_sum numeric(14, 2);
  v_bill_paise bigint;
  v_leftover bigint;
  v_limit numeric(5, 2);
  v_total numeric(14, 2);
  v_grand numeric(14, 2);
  v_number text;
  v_fy text;
  v_invoice_id uuid;
  v_credit_days integer;
  v_due date;
  v_rate numeric(5, 2);
  v_outstanding numeric(14, 2);
  r record;
  v_roll public.rolls;
  v_piece integer;
  v_threshold numeric;
begin
  -- Channel & permissions --------------------------------------------------
  v_channel := (p_payload ->> 'channel')::public.sale_channel;
  if v_channel is null then
    raise exception 'channel is required' using errcode = '22023';
  end if;
  if v_channel = 'wholesale' and not app.has_permission('sales.wholesale') then
    raise exception 'Permission denied: sales.wholesale' using errcode = '42501';
  end if;

  -- Idempotency: the same request key never bills twice ---------------------
  if v_request is not null then
    if v_request !~ '^[A-Za-z0-9_-]{8,100}$' then
      raise exception 'Invalid client_request_id' using errcode = '22023';
    end if;
    perform pg_advisory_xact_lock(hashtextextended(v_org::text || ':sale:' || v_request, 0));
    select * into v_existing from public.sales_invoices where organization_id = v_org and client_request_id = v_request;
    if found then
      if v_existing.channel <> v_channel then
        raise exception 'This request key was already used for a % invoice', v_existing.channel using errcode = '22023';
      end if;
      return v_existing.id;
    end if;
  end if;

  select * into s from public.business_settings where organization_id = v_org;
  if not found then
    raise exception 'Business settings are missing' using errcode = 'P0001';
  end if;
  v_threshold := s.remnant_threshold_meters;
  v_incl := case when v_channel = 'retail' then s.retail_prices_include_tax else s.wholesale_prices_include_tax end;
  perform app.apply_due_tax_rates(v_org);

  if v_store is not null then
    select state_code into v_seller_state from public.stores where id = v_store and organization_id = v_org and is_active;
    if not found then raise exception 'Store not found' using errcode = 'P0002'; end if;
  end if;
  v_seller_state := coalesce(v_seller_state, s.state_code);
  if v_seller_state is null then
    raise exception 'Set the business state code in Settings before billing (needed for GST)' using errcode = 'P0001';
  end if;

  -- Customer (row lock serialises credit-limit checks) ----------------------
  if nullif(p_payload ->> 'customer_id', '') is not null then
    select * into v_customer from public.customers
     where id = (p_payload ->> 'customer_id')::uuid and organization_id = v_org and is_active
     for update;
    if not found then raise exception 'Customer not found or inactive' using errcode = 'P0002'; end if;
    v_has_customer := true;
  end if;
  if v_channel = 'wholesale' and not v_has_customer then
    raise exception 'Select the wholesale customer: a wholesale invoice needs the buyer''s name, state and billing address'
      using errcode = '22023';
  end if;
  if v_is_credit and not v_has_customer then
    raise exception 'A customer is required for credit sales' using errcode = '22023';
  end if;
  if v_is_credit and not v_customer.credit_allowed then
    raise exception 'Credit is not enabled for this customer' using errcode = 'P0001';
  end if;

  -- B2B prerequisites ---------------------------------------------------------
  v_b2b := v_has_customer and v_customer.gstin is not null;
  if v_b2b then
    if not app.gstin_is_valid(v_customer.gstin) then
      raise exception 'Customer GSTIN % fails the format/checksum check; correct it before issuing a B2B invoice', v_customer.gstin
        using errcode = 'P0001';
    end if;
    if s.gstin is null then
      raise exception 'Business GSTIN is not set in Settings: a B2B tax invoice cannot be issued' using errcode = 'P0001';
    end if;
  elsif s.gstin is null then
    v_reasons := array_append(v_reasons, 'seller_gstin_missing');
  end if;

  -- Place of supply -------------------------------------------------------------
  v_pos := nullif(btrim(p_payload ->> 'place_of_supply_state_code'), '');
  if v_pos is null then
    if v_channel = 'retail' and not v_b2b then
      v_pos := v_seller_state; -- over-the-counter sale: goods are delivered at the shop
    else
      v_pos := coalesce(case when v_has_customer then v_customer.state_code end,
                        case when v_b2b then left(v_customer.gstin, 2) end);
      if v_pos is null then
        raise exception 'Place of supply is missing: set the customer''s state or choose the place of supply' using errcode = '22023';
      end if;
    end if;
  end if;
  if v_pos !~ '^[0-9]{2}$' then
    raise exception 'Invalid place of supply state code' using errcode = '22023';
  end if;
  if v_channel = 'retail' and v_pos <> v_seller_state then
    v_reasons := array_append(v_reasons, 'retail_place_of_supply_differs');
  end if;
  v_supply := case when v_pos = v_seller_state then 'intra_state' else 'inter_state' end;

  if jsonb_typeof(p_payload -> 'lines') <> 'array' or jsonb_array_length(p_payload -> 'lines') = 0 then
    raise exception 'An invoice needs at least one line' using errcode = '22023';
  end if;
  if jsonb_array_length(p_payload -> 'lines') > 200 then
    raise exception 'Too many lines (max 200)' using errcode = '22023';
  end if;

  create temp table if not exists _sale_lines (
    line_no integer primary key,
    variant_id uuid, warehouse_id uuid, roll_id uuid, uom public.uom_kind,
    description text, hsn text, quantity numeric(12, 3),
    list_price numeric(14, 2), unit_price numeric(14, 2), price_source public.price_source,
    discount_percent numeric(5, 2), discount_amount numeric(14, 2),
    gross numeric(14, 2), line_discount numeric(14, 2), net numeric(14, 2),
    bill_share numeric(14, 2) default 0, taxable numeric(14, 2), gst_rate numeric(5, 2),
    cgst numeric(14, 2) default 0, sgst numeric(14, 2) default 0, igst numeric(14, 2) default 0,
    line_total numeric(14, 2), approved_by uuid
  ) on commit drop;
  truncate _sale_lines;

  -- Price every line ---------------------------------------------------------
  for v_line in select * from jsonb_array_elements(p_payload -> 'lines')
  loop
    v_no := v_no + 1;
    select v.id, v.sku, v.is_active and p.is_active as active, p.name as product_name, u.kind as uom,
           h.code as hsn, p.tax_rate_id
      into v_info
      from public.product_variants v
      join public.products p on p.id = v.product_id
      join public.units u on u.id = p.unit_id
      left join public.hsn_codes h on h.id = p.hsn_code_id
     where v.id = (v_line ->> 'variant_id')::uuid and v.organization_id = v_org;
    if not found then raise exception 'Line %: product variant not found', v_no using errcode = 'P0002'; end if;
    if not v_info.active then raise exception 'Line %: % is inactive', v_no, v_info.sku using errcode = 'P0001'; end if;
    if v_info.tax_rate_id is null then
      raise exception 'Line %: no GST rate is configured for %', v_no, v_info.product_name using errcode = 'P0001';
    end if;
    v_line_rate := app.tax_rate_on(v_info.tax_rate_id, v_today);
    if v_line_rate is null then
      raise exception 'Line %: the GST rate for % is not in force yet on %', v_no, v_info.product_name, v_today using errcode = 'P0001';
    end if;
    if v_b2b and v_info.hsn is null then
      raise exception 'Line %: set the HSN code for % — it is required on a B2B tax invoice', v_no, v_info.product_name
        using errcode = 'P0001';
    end if;

    v_qty := round((v_line ->> 'quantity')::numeric, 3);
    if v_qty is null or v_qty <= 0 then raise exception 'Line %: quantity must be greater than zero', v_no using errcode = '22023'; end if;
    if v_info.uom = 'piece' and v_qty <> trunc(v_qty) then
      raise exception 'Line %: piece quantities must be whole numbers', v_no using errcode = '22023';
    end if;
    if v_info.uom = 'meter' and nullif(v_line ->> 'roll_id', '') is null then
      raise exception 'Line %: select the roll to cut from', v_no using errcode = '22023';
    end if;

    select pp.price, pp.min_price into v_list, v_min
      from public.product_prices pp
     where pp.variant_id = v_info.id and pp.tier = v_channel::text::public.price_tier and pp.effective_to is null;
    if not found then
      raise exception 'Line %: no % price is set for %', v_no, v_channel, v_info.sku using errcode = 'P0001';
    end if;

    v_neg := nullif(v_line ->> 'negotiated_price', '')::numeric;
    v_approved := null;
    if v_neg is null then
      v_unit := v_list;
      v_source := v_channel::text::public.price_source;
    else
      if not app.has_permission('sales.negotiate_price') then
        raise exception 'Permission denied: sales.negotiate_price' using errcode = '42501';
      end if;
      if v_neg < 0 then raise exception 'Line %: price cannot be negative', v_no using errcode = '22023'; end if;
      v_unit := round(v_neg, 2);
      v_source := 'negotiated';
      if v_min is not null and v_unit < v_min then
        if not app.has_permission('sales.approve_below_minimum') then
          raise exception 'Line %: price is below the minimum and needs approval', v_no using errcode = '42501';
        end if;
        v_approved := v_uid;
      end if;
    end if;

    v_pct := round(coalesce((v_line ->> 'discount_percent')::numeric, 0), 2);
    v_amt := round(coalesce((v_line ->> 'discount_amount')::numeric, 0), 2);
    if v_pct < 0 or v_pct > 100 or v_amt < 0 then
      raise exception 'Line %: invalid discount', v_no using errcode = '22023';
    end if;
    v_gross := round(v_qty * v_unit, 2);
    v_ldisc := round(v_gross * v_pct / 100, 2) + v_amt;
    if v_ldisc > v_gross then
      raise exception 'Line %: discount exceeds the line amount', v_no using errcode = '22023';
    end if;

    insert into _sale_lines (line_no, variant_id, warehouse_id, roll_id, uom, description, hsn, quantity,
      list_price, unit_price, price_source, discount_percent, discount_amount, gross, line_discount, net, gst_rate, approved_by)
    values (v_no, v_info.id, (v_line ->> 'warehouse_id')::uuid, nullif(v_line ->> 'roll_id', '')::uuid, v_info.uom,
      v_info.product_name || ' (' || v_info.sku || ')', v_info.hsn, v_qty,
      v_list, v_unit, v_source, v_pct, v_amt, v_gross, v_ldisc, v_gross - v_ldisc, v_line_rate, v_approved);
  end loop;

  -- Bill discount: largest-remainder split in paise (matches allocateProportionally) --
  select sum(net) into v_net_sum from _sale_lines;
  if v_bill < 0 or v_bill > v_net_sum then
    raise exception 'Bill discount must be between 0 and the invoice value' using errcode = '22023';
  end if;
  if v_bill > 0 then
    v_bill_paise := (v_bill * 100)::bigint;
    with w as (
      select line_no, (net * 100)::bigint as wt from _sale_lines
    ), f as (
      select line_no, (v_bill_paise * wt) / (v_net_sum * 100)::bigint as fl,
             (v_bill_paise * wt) % (v_net_sum * 100)::bigint as rem
        from w
    )
    update _sale_lines sl set bill_share = f.fl / 100.0 from f where f.line_no = sl.line_no;
    v_leftover := v_bill_paise - (select sum((bill_share * 100)::bigint) from _sale_lines);
    with ranked as (
      select line_no,
             row_number() over (order by ((v_bill_paise * (net * 100)::bigint) % (v_net_sum * 100)::bigint) desc, line_no) as rn
        from _sale_lines
    )
    update _sale_lines sl set bill_share = sl.bill_share + 0.01
      from ranked where ranked.line_no = sl.line_no and ranked.rn <= v_leftover;
  end if;

  -- Discount limits per role (effective discount vs list value) --------------
  select max_discount_percent into v_limit from public.role_discount_limits where organization_id = v_org and role = v_role;
  if v_limit is not null and not app.has_permission('sales.approve_below_minimum') then
    if exists (
      select 1 from _sale_lines
       where round(quantity * list_price, 2) > 0
         and (round(quantity * list_price, 2) - (net - bill_share)) * 100 / round(quantity * list_price, 2) > v_limit
    ) then
      raise exception 'Discount exceeds the % %% limit for your role', v_limit using errcode = '42501';
    end if;
  end if;

  -- GST per line (matches src/domain/gst.ts computeGstInclusive / computeGstExclusive) --
  if v_incl then
    update _sale_lines set taxable = round((net - bill_share) * 100 / (100 + gst_rate), 2);
    update _sale_lines set
      cgst = case when v_supply = 'intra_state' then round(((net - bill_share) - taxable) / 2, 2) else 0 end,
      igst = case when v_supply = 'inter_state' then (net - bill_share) - taxable else 0 end;
    update _sale_lines set sgst = case when v_supply = 'intra_state' then (net - bill_share) - taxable - cgst else 0 end;
  else
    update _sale_lines set taxable = net - bill_share;
    update _sale_lines set
      cgst = case when v_supply = 'intra_state' then round(taxable * gst_rate / 200, 2) else 0 end,
      sgst = case when v_supply = 'intra_state' then round(taxable * gst_rate / 200, 2) else 0 end,
      igst = case when v_supply = 'inter_state' then round(taxable * gst_rate / 100, 2) else 0 end;
  end if;
  update _sale_lines set line_total = taxable + cgst + sgst + igst;

  select sum(line_total) into v_total from _sale_lines;
  v_grand := case when s.round_off_invoice_total then round(v_total, 0) else v_total end;

  -- Credit terms & limits ------------------------------------------------------
  if v_is_credit then
    v_credit_days := coalesce(v_customer.credit_days, s.default_credit_days);
    v_due := v_today + v_credit_days;
    v_rate := coalesce(v_customer.interest_rate, s.overdue_interest_rate);
    select coalesce(sum(app.invoice_outstanding(i.id)), 0) into v_outstanding
      from public.sales_invoices i where i.customer_id = v_customer.id and i.status = 'issued';
    if v_customer.credit_limit is not null and v_outstanding + v_grand > v_customer.credit_limit then
      raise exception 'Credit limit exceeded (outstanding %, this bill %, limit %)', v_outstanding, v_grand, v_customer.credit_limit
        using errcode = 'P0001';
    end if;
    if s.block_credit_when_overdue and exists (
      select 1 from public.sales_invoices i
       where i.customer_id = v_customer.id and i.status = 'issued' and i.is_credit_sale
         and i.due_date < v_today and app.invoice_outstanding(i.id) > 0
    ) then
      raise exception 'Customer has overdue invoices; credit is blocked' using errcode = 'P0001';
    end if;
  end if;

  -- Invoice number + header ------------------------------------------------------
  select n.out_invoice_number, n.out_financial_year into v_number, v_fy from app.next_invoice_number(v_org, v_store, v_today) n;

  insert into public.sales_invoices (
    organization_id, store_id, invoice_number, invoice_date, financial_year, channel, customer_id,
    customer_name, customer_gstin, customer_phone, billing_address, customer_state_code,
    seller_state_code, seller_gstin, seller_legal_name, place_of_supply_state_code, supply_type, prices_include_tax,
    invoice_kind, tax_review_reasons, client_request_id,
    gross_amount, discount_amount, taxable_amount, cgst_amount, sgst_amount, igst_amount, round_off, grand_total,
    is_credit_sale, credit_days, due_date, interest_rate, notes
  )
  select v_org, v_store, v_number, v_today, v_fy, v_channel, case when v_has_customer then v_customer.id end,
    case when v_has_customer then coalesce(nullif(btrim(v_customer.business_name), ''), v_customer.name)
         else coalesce(nullif(btrim(p_payload ->> 'customer_name'), ''), 'Walk-in customer') end,
    case when v_has_customer then v_customer.gstin end,
    case when v_has_customer then v_customer.phone end,
    case when v_has_customer then nullif(concat_ws(', ', v_customer.address_line1, v_customer.address_line2, v_customer.city, v_customer.state_name, v_customer.pincode), '') end,
    case when v_has_customer then v_customer.state_code end,
    v_seller_state, s.gstin, coalesce(s.legal_name, s.trade_name), v_pos, v_supply, v_incl,
    case when v_b2b then 'b2b' else 'b2c' end, v_reasons, v_request,
    sum(gross), sum(line_discount + bill_share), sum(taxable), sum(cgst), sum(sgst), sum(igst), v_grand - v_total, v_grand,
    v_is_credit, v_credit_days, v_due, v_rate, nullif(btrim(p_payload ->> 'notes'), '')
  from _sale_lines
  returning id into v_invoice_id;

  insert into public.sales_invoice_lines (
    organization_id, invoice_id, line_no, variant_id, warehouse_id, roll_id, description, hsn_code, uom_kind, quantity,
    list_price, unit_price, price_source, discount_percent, discount_amount, gross_amount, line_discount, bill_discount_share,
    taxable_value, gst_rate, cgst_amount, sgst_amount, igst_amount, line_total, below_minimum_approved_by
  )
  select v_org, v_invoice_id, line_no, variant_id, warehouse_id, roll_id, description, hsn, uom, quantity,
    list_price, unit_price, price_source, discount_percent, discount_amount, gross, line_discount, bill_share,
    taxable, gst_rate, cgst, sgst, igst, line_total, approved_by
  from _sale_lines;

  -- Stock: rolls (locked in id order) -------------------------------------------
  for r in
    select roll_id, variant_id, warehouse_id, sum(quantity) as qty
      from _sale_lines where uom = 'meter'
     group by roll_id, variant_id, warehouse_id
     order by roll_id
  loop
    select * into v_roll from public.rolls where id = r.roll_id and organization_id = v_org for update;
    if not found then raise exception 'Roll not found' using errcode = 'P0002'; end if;
    if v_roll.variant_id <> r.variant_id then
      raise exception 'Roll % does not belong to the selected product', v_roll.roll_code using errcode = 'P0001';
    end if;
    if v_roll.warehouse_id <> r.warehouse_id then
      raise exception 'Roll % is not in the selected warehouse', v_roll.roll_code using errcode = 'P0001';
    end if;
    if v_roll.status not in ('available', 'remnant') then
      raise exception 'Roll % is % and cannot be sold', v_roll.roll_code, v_roll.status using errcode = 'P0001';
    end if;
    if v_roll.remaining_length < r.qty then
      raise exception 'Roll % has only % m remaining (requested % m)', v_roll.roll_code, v_roll.remaining_length, r.qty
        using errcode = 'P0001';
    end if;
    update public.rolls
       set remaining_length = remaining_length - r.qty,
           status = app.classify_roll(remaining_length - r.qty, v_threshold, status)
     where id = r.roll_id
    returning * into v_roll;
    insert into public.stock_movements (organization_id, movement_type, variant_id, warehouse_id, roll_id,
      quantity_delta, balance_after, reference_type, reference_id)
    values (v_org, 'sale', r.variant_id, r.warehouse_id, r.roll_id, -r.qty, v_roll.remaining_length, 'sales_invoice', v_invoice_id);
  end loop;

  -- Stock: pieces (locked in variant/warehouse order) ---------------------------
  for r in
    select variant_id, warehouse_id, sum(quantity)::integer as qty
      from _sale_lines where uom = 'piece'
     group by variant_id, warehouse_id
     order by variant_id, warehouse_id
  loop
    select quantity into v_piece from public.piece_stock
     where variant_id = r.variant_id and warehouse_id = r.warehouse_id and organization_id = v_org
     for update;
    if coalesce(v_piece, 0) < r.qty then
      raise exception 'Insufficient stock: % available, % requested', coalesce(v_piece, 0), r.qty using errcode = 'P0001';
    end if;
    update public.piece_stock set quantity = quantity - r.qty
     where variant_id = r.variant_id and warehouse_id = r.warehouse_id;
    insert into public.stock_movements (organization_id, movement_type, variant_id, warehouse_id,
      quantity_delta, balance_after, reference_type, reference_id)
    values (v_org, 'sale', r.variant_id, r.warehouse_id, -r.qty, v_piece - r.qty, 'sales_invoice', v_invoice_id);
  end loop;

  -- Ledger: every invoice for a known customer is a debit -----------------------
  if v_has_customer then
    insert into public.customer_ledger_entries (organization_id, customer_id, entry_date, entry_type, debit, invoice_id, description)
    values (v_org, v_customer.id, v_today, 'invoice', v_grand, v_invoice_id, 'Invoice ' || v_number);
  end if;

  return v_invoice_id;
end;
$$;
