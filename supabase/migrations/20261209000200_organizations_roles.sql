-- =============================================================================
-- 0002: organizations, stores, permissions, role_permissions, profiles,
--       authorization helper functions
-- =============================================================================

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger organizations_updated_at before update on public.organizations
  for each row execute function app.set_updated_at();

create table public.stores (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  code text not null check (code ~ '^[A-Z0-9_-]{1,20}$'),
  name text not null check (length(btrim(name)) between 1 and 120),
  address_line1 text,
  address_line2 text,
  city text,
  state_name text,
  state_code text check (state_code ~ '^[0-9]{2}$'),
  pincode text check (pincode ~ '^[1-9][0-9]{5}$'),
  phone text,
  gstin text check (gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, code),
  unique (organization_id, id)
);
create trigger stores_updated_at before update on public.stores
  for each row execute function app.set_updated_at();

-- Global permission catalogue (same for every organization).
create table public.permissions (
  code text primary key check (code ~ '^[a-z_]+\.[a-z_]+$'),
  description text not null
);

create table public.role_permissions (
  role public.app_role not null,
  permission_code text not null references public.permissions (code) on delete cascade,
  primary key (role, permission_code)
);

-- One profile per auth user; a user belongs to exactly one organization and has one role.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete restrict,
  full_name text not null check (length(btrim(full_name)) between 1 and 120),
  phone text check (phone ~ '^[0-9+() -]{6,20}$'),
  role public.app_role not null,
  default_store_id uuid,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organization_id, default_store_id) references public.stores (organization_id, id)
);
create index profiles_organization_idx on public.profiles (organization_id);
create trigger profiles_updated_at before update on public.profiles
  for each row execute function app.set_updated_at();

-- ---------------------------------------------------------------------------
-- Authorization helpers. SECURITY DEFINER so they can read profiles regardless
-- of RLS; they only ever look at the CALLER's own row (auth.uid()).
-- ---------------------------------------------------------------------------
create or replace function app.current_org_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.organization_id from public.profiles p where p.id = auth.uid() and p.is_active
$$;

create or replace function app.current_app_role()
returns public.app_role
language sql
stable
security definer
set search_path = ''
as $$
  select p.role from public.profiles p where p.id = auth.uid() and p.is_active
$$;

create or replace function app.has_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    join public.role_permissions rp on rp.role = p.role
    where p.id = auth.uid() and p.is_active and rp.permission_code = p_permission
  )
$$;

-- Raises 42501 (insufficient_privilege) unless the caller has the permission.
-- Returns the caller's organization id for convenience.
create or replace function app.require_permission(p_permission text)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;
  if not app.has_permission(p_permission) then
    raise exception 'Permission denied: %', p_permission using errcode = '42501';
  end if;
  v_org := app.current_org_id();
  return v_org;
end;
$$;

revoke all on function app.current_org_id() from public;
revoke all on function app.current_app_role() from public;
revoke all on function app.has_permission(text) from public;
revoke all on function app.require_permission(text) from public;
grant execute on function app.current_org_id() to authenticated, service_role;
grant execute on function app.current_app_role() to authenticated, service_role;
grant execute on function app.has_permission(text) to authenticated, service_role;
grant execute on function app.require_permission(text) to authenticated, service_role;

-- Returns the caller's permission codes (used by the UI to show/hide actions).
create or replace function public.my_permissions()
returns setof text
language sql
stable
security definer
set search_path = ''
as $$
  select rp.permission_code
  from public.profiles p
  join public.role_permissions rp on rp.role = p.role
  where p.id = auth.uid() and p.is_active
$$;
revoke all on function public.my_permissions() from public, anon;
grant execute on function public.my_permissions() to authenticated;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.organizations enable row level security;
alter table public.stores enable row level security;
alter table public.permissions enable row level security;
alter table public.role_permissions enable row level security;
alter table public.profiles enable row level security;

create policy "members read own organization" on public.organizations
  for select to authenticated using (id = (select app.current_org_id()));
create policy "owners update organization" on public.organizations
  for update to authenticated
  using (id = (select app.current_org_id()) and (select app.has_permission('settings.manage')))
  with check (id = (select app.current_org_id()));

create policy "members read stores" on public.stores
  for select to authenticated using (organization_id = (select app.current_org_id()));
create policy "settings managers insert stores" on public.stores
  for insert to authenticated
  with check (organization_id = (select app.current_org_id()) and (select app.has_permission('settings.manage')));
create policy "settings managers update stores" on public.stores
  for update to authenticated
  using (organization_id = (select app.current_org_id()) and (select app.has_permission('settings.manage')))
  with check (organization_id = (select app.current_org_id()));

create policy "authenticated read permission catalogue" on public.permissions
  for select to authenticated using (true);
create policy "authenticated read role permissions" on public.role_permissions
  for select to authenticated using (true);

create policy "members read profiles in organization" on public.profiles
  for select to authenticated using (organization_id = (select app.current_org_id()) or id = (select auth.uid()));
-- Users may edit only their own name/phone (column privileges below). Role,
-- organization and active flag change only through owner-only functions.
create policy "users update own profile" on public.profiles
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

revoke insert, update, delete on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (full_name, phone) on public.profiles to authenticated;

revoke insert, update, delete on public.permissions, public.role_permissions from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Permission catalogue + default role matrix.
-- Mirrors src/domain/permissions.ts (checked by supabase/tests/schema.test.ts).
-- ---------------------------------------------------------------------------
insert into public.permissions (code, description) values
  ('settings.view', 'View business settings'),
  ('settings.manage', 'Change business settings, tax rates and invoice series'),
  ('users.view', 'View staff users'),
  ('users.manage', 'Assign roles and activate/deactivate staff'),
  ('catalog.view', 'View products, variants and prices'),
  ('catalog.manage', 'Create and edit products, variants and attributes'),
  ('pricing.manage', 'Change retail/wholesale prices and bulk discount rules'),
  ('customers.view', 'View customers'),
  ('customers.manage', 'Create and edit customers and credit terms'),
  ('suppliers.view', 'View suppliers'),
  ('suppliers.manage', 'Create and edit suppliers'),
  ('warehouses.manage', 'Create and edit warehouses and locations'),
  ('inventory.view', 'View stock, rolls and movements'),
  ('inventory.receive', 'Receive rolls and piece stock'),
  ('inventory.adjust', 'Adjust stock and record damage'),
  ('inventory.transfer', 'Transfer stock between warehouses'),
  ('sales.view', 'View invoices'),
  ('sales.create', 'Create sales invoices (POS)'),
  ('sales.wholesale', 'Bill at wholesale prices'),
  ('sales.negotiate_price', 'Enter negotiated prices'),
  ('sales.approve_below_minimum', 'Approve prices below the minimum price'),
  ('sales.cancel', 'Cancel issued invoices'),
  ('payments.record', 'Record cash receipts (cashier-attested)'),
  ('payments.verify', 'Verify non-cash payments against bank/gateway evidence'),
  ('credit.view', 'View customer ledgers, dues and interest'),
  ('credit.manage', 'Post interest, adjustments and allocate payments'),
  ('reports.view', 'View business analytics');

insert into public.role_permissions (role, permission_code)
select 'owner'::public.app_role, code from public.permissions;

insert into public.role_permissions (role, permission_code)
select 'manager'::public.app_role, code from public.permissions
where code not in ('users.manage', 'settings.manage');

insert into public.role_permissions (role, permission_code) values
  ('cashier', 'catalog.view'), ('cashier', 'customers.view'), ('cashier', 'customers.manage'),
  ('cashier', 'inventory.view'), ('cashier', 'sales.view'), ('cashier', 'sales.create'),
  ('cashier', 'sales.wholesale'), ('cashier', 'sales.negotiate_price'), ('cashier', 'payments.record'),
  ('cashier', 'credit.view'),
  ('warehouse_staff', 'catalog.view'), ('warehouse_staff', 'suppliers.view'), ('warehouse_staff', 'inventory.view'),
  ('warehouse_staff', 'inventory.receive'), ('warehouse_staff', 'inventory.adjust'), ('warehouse_staff', 'inventory.transfer'),
  ('accountant', 'settings.view'), ('accountant', 'catalog.view'), ('accountant', 'customers.view'),
  ('accountant', 'suppliers.view'), ('accountant', 'suppliers.manage'), ('accountant', 'inventory.view'),
  ('accountant', 'sales.view'), ('accountant', 'payments.record'), ('accountant', 'payments.verify'),
  ('accountant', 'credit.view'), ('accountant', 'credit.manage'), ('accountant', 'reports.view');
