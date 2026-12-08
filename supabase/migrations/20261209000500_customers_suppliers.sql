-- =============================================================================
-- 0005: customers (with credit terms) and suppliers
-- =============================================================================

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  customer_type public.customer_type not null default 'retail',
  name text not null check (length(btrim(name)) between 1 and 160),
  business_name text,
  gstin text check (gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  phone text check (phone ~ '^[0-9+() -]{6,20}$'),
  email text check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  address_line1 text,
  address_line2 text,
  city text,
  state_name text,
  state_code text check (state_code ~ '^[0-9]{2}$'),
  pincode text check (pincode ~ '^[1-9][0-9]{5}$'),
  -- Credit terms (NULL = use business_settings defaults)
  credit_allowed boolean not null default false,
  credit_limit numeric(14, 2) check (credit_limit >= 0),
  credit_days integer check (credit_days between 0 and 3650),
  interest_rate numeric(5, 2) check (interest_rate between 0 and 100),
  notes text check (length(notes) <= 2000),
  is_active boolean not null default true,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id)
);
create index customers_name_trgm_idx on public.customers using gin (name extensions.gin_trgm_ops);
create index customers_phone_idx on public.customers (organization_id, phone);
create trigger customers_updated_at before update on public.customers
  for each row execute function app.set_updated_at();

create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  name text not null check (length(btrim(name)) between 1 and 160),
  business_name text,
  gstin text check (gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  phone text check (phone ~ '^[0-9+() -]{6,20}$'),
  email text check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  address_line1 text,
  address_line2 text,
  city text,
  state_name text,
  state_code text check (state_code ~ '^[0-9]{2}$'),
  pincode text check (pincode ~ '^[1-9][0-9]{5}$'),
  payment_terms_days integer check (payment_terms_days between 0 and 3650),
  notes text check (length(notes) <= 2000),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id)
);
create index suppliers_name_trgm_idx on public.suppliers using gin (name extensions.gin_trgm_ops);
create trigger suppliers_updated_at before update on public.suppliers
  for each row execute function app.set_updated_at();

alter table public.customers enable row level security;
alter table public.suppliers enable row level security;

create policy "customer viewers read customers" on public.customers
  for select to authenticated
  using (organization_id = (select app.current_org_id()) and (select app.has_permission('customers.view')));
create policy "customer managers insert customers" on public.customers
  for insert to authenticated
  with check (organization_id = (select app.current_org_id()) and (select app.has_permission('customers.manage')));
create policy "customer managers update customers" on public.customers
  for update to authenticated
  using (organization_id = (select app.current_org_id()) and (select app.has_permission('customers.manage')))
  with check (organization_id = (select app.current_org_id()));

-- Credit terms are financially sensitive: only credit.manage may set or change them.
create or replace function app.guard_customer_credit_terms()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (tg_op = 'INSERT' and (new.credit_allowed or new.credit_limit is not null or new.credit_days is not null or new.interest_rate is not null))
     or (tg_op = 'UPDATE' and (new.credit_allowed, new.credit_limit, new.credit_days, new.interest_rate)
         is distinct from (old.credit_allowed, old.credit_limit, old.credit_days, old.interest_rate)) then
    if auth.uid() is not null and not app.has_permission('credit.manage') then
      raise exception 'Permission denied: credit.manage is required to change credit terms' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
create trigger customers_guard_credit_terms before insert or update on public.customers
  for each row execute function app.guard_customer_credit_terms();

create policy "supplier viewers read suppliers" on public.suppliers
  for select to authenticated
  using (organization_id = (select app.current_org_id()) and (select app.has_permission('suppliers.view')));
create policy "supplier managers insert suppliers" on public.suppliers
  for insert to authenticated
  with check (organization_id = (select app.current_org_id()) and (select app.has_permission('suppliers.manage')));
create policy "supplier managers update suppliers" on public.suppliers
  for update to authenticated
  using (organization_id = (select app.current_org_id()) and (select app.has_permission('suppliers.manage')))
  with check (organization_id = (select app.current_org_id()));

revoke delete on public.customers, public.suppliers from anon, authenticated;
