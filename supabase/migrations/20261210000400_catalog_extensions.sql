-- =============================================================================
-- 0013: catalogue extensions — brands (+ editable brand↔category links),
--       category-scoped attribute values, more variant dimensions (size,
--       fabric, dimension, length, GSM), purchase-cost history, customer-specific
--       prices, price suggestions awaiting owner approval, reorder levels and
--       inventory reporting views.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Brands
-- ---------------------------------------------------------------------------
create table public.brands (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  name text not null check (length(btrim(name)) between 1 and 80),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id)
);
create unique index brands_name_uq on public.brands (organization_id, lower(name));
create trigger brands_updated_at before update on public.brands for each row execute function app.set_updated_at();

-- Which brands are offered in which categories (editable; not a hard restriction on products).
create table public.brand_categories (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  brand_id uuid not null,
  category_id uuid not null,
  primary key (brand_id, category_id),
  foreign key (organization_id, brand_id) references public.brands (organization_id, id) on delete cascade,
  foreign key (organization_id, category_id) references public.product_categories (organization_id, id) on delete cascade
);
create index brand_categories_category_idx on public.brand_categories (category_id);

alter table public.products add column brand_id uuid;
alter table public.products add constraint products_brand_fk
  foreign key (organization_id, brand_id) references public.brands (organization_id, id);
create index products_brand_idx on public.products (organization_id, brand_id);

-- Attribute values may be limited to categories (no rows = usable everywhere).
create table public.attribute_value_categories (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  attribute_value_id uuid not null,
  category_id uuid not null,
  primary key (attribute_value_id, category_id),
  foreign key (organization_id, attribute_value_id) references public.attribute_values (organization_id, id) on delete cascade,
  foreign key (organization_id, category_id) references public.product_categories (organization_id, id) on delete cascade
);
create index attribute_value_categories_category_idx on public.attribute_value_categories (category_id);

-- ---------------------------------------------------------------------------
-- More variant dimensions
-- ---------------------------------------------------------------------------
alter table public.product_variants
  add column size_id uuid,
  add column fabric_id uuid,
  add column dimension_id uuid,
  add column length_id uuid,
  add column gsm_id uuid;
alter table public.product_variants
  add constraint product_variants_size_fk foreign key (organization_id, size_id) references public.attribute_values (organization_id, id),
  add constraint product_variants_fabric_fk foreign key (organization_id, fabric_id) references public.attribute_values (organization_id, id),
  add constraint product_variants_dimension_fk foreign key (organization_id, dimension_id) references public.attribute_values (organization_id, id),
  add constraint product_variants_length_fk foreign key (organization_id, length_id) references public.attribute_values (organization_id, id),
  add constraint product_variants_gsm_fk foreign key (organization_id, gsm_id) references public.attribute_values (organization_id, id);

-- Replace the variant uniqueness rule to include the new dimensions.
do $$
declare
  v_name text;
begin
  select conname into v_name from pg_constraint
   where conrelid = 'public.product_variants'::regclass and contype = 'u' and array_length(conkey, 1) = 6;
  if v_name is not null then
    execute format('alter table public.product_variants drop constraint %I', v_name);
  end if;
end;
$$;
alter table public.product_variants add constraint product_variants_attribute_combination_uq
  unique nulls not distinct (product_id, fabric_count_id, colour_id, width_id, design_id, quality_id,
                             size_id, fabric_id, dimension_id, length_id, gsm_id);
create index product_variants_size_idx on public.product_variants (size_id) where size_id is not null;

create or replace function app.check_variant_attributes()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_pairs constant text[][] := array[
    array['colour', coalesce(new.colour_id::text, '')],
    array['width', coalesce(new.width_id::text, '')],
    array['design', coalesce(new.design_id::text, '')],
    array['quality', coalesce(new.quality_id::text, '')],
    array['size', coalesce(new.size_id::text, '')],
    array['fabric', coalesce(new.fabric_id::text, '')],
    array['dimension', coalesce(new.dimension_id::text, '')],
    array['length', coalesce(new.length_id::text, '')],
    array['gsm', coalesce(new.gsm_id::text, '')]
  ];
  i integer;
begin
  for i in 1 .. array_length(v_pairs, 1) loop
    if v_pairs[i][2] <> '' and not exists (
      select 1 from public.attribute_values av
      where av.id = v_pairs[i][2]::uuid and av.attribute = v_pairs[i][1]::public.product_attribute
    ) then
      raise exception 'Attribute value % is not a %', v_pairs[i][2], v_pairs[i][1] using errcode = '23514';
    end if;
  end loop;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Purchase cost history (visible only with costs.view)
-- ---------------------------------------------------------------------------
create table public.variant_costs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  variant_id uuid not null,
  cost numeric(14, 2) not null check (cost >= 0),
  effective_from timestamptz not null default now(),
  effective_to timestamptz,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (organization_id, variant_id) references public.product_variants (organization_id, id),
  check (effective_to is null or effective_to >= effective_from)
);
create unique index variant_costs_current_uq on public.variant_costs (variant_id) where effective_to is null;

create or replace function app.apply_variant_cost(p_org uuid, p_variant_id uuid, p_cost numeric)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_current public.variant_costs;
begin
  select * into v_current from public.variant_costs where variant_id = p_variant_id and effective_to is null for update;
  if found and p_cost is not null and v_current.cost = round(p_cost, 2) then return false; end if;
  if not found and p_cost is null then return false; end if;
  if p_cost is not null and p_cost < 0 then raise exception 'Cost must be zero or more' using errcode = '22023'; end if;
  update public.variant_costs set effective_to = now() where variant_id = p_variant_id and effective_to is null;
  if p_cost is not null then
    insert into public.variant_costs (organization_id, variant_id, cost) values (p_org, p_variant_id, round(p_cost, 2));
  end if;
  return true;
end;
$$;
revoke all on function app.apply_variant_cost(uuid, uuid, numeric) from public;

-- ---------------------------------------------------------------------------
-- Customer-specific prices (pre-agreed; applied in POS as a negotiated price,
-- so minimum-price rules still apply server-side)
-- ---------------------------------------------------------------------------
create table public.customer_prices (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  customer_id uuid not null,
  variant_id uuid not null,
  price numeric(14, 2) not null check (price >= 0),
  notes text check (length(notes) <= 500),
  updated_by uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (customer_id, variant_id),
  foreign key (organization_id, customer_id) references public.customers (organization_id, id) on delete cascade,
  foreign key (organization_id, variant_id) references public.product_variants (organization_id, id) on delete cascade
);
create index customer_prices_variant_idx on public.customer_prices (variant_id);
create trigger customer_prices_updated_at before update on public.customer_prices for each row execute function app.set_updated_at();

-- ---------------------------------------------------------------------------
-- Price suggestions: proposed prices that are NOT live until approved
-- ---------------------------------------------------------------------------
create table public.price_suggestions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  variant_id uuid not null,
  tier public.price_tier not null,
  suggested_price numeric(14, 2) not null check (suggested_price >= 0),
  source text not null default 'import' check (length(source) <= 120),
  status public.suggestion_status not null default 'pending',
  notes text check (length(notes) <= 500),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  approved_price numeric(14, 2) check (approved_price >= 0),
  foreign key (organization_id, variant_id) references public.product_variants (organization_id, id) on delete cascade
);
create unique index price_suggestions_pending_uq on public.price_suggestions (variant_id, tier) where status = 'pending';

-- Adds/replaces pending suggestions. p_items: [{"variant_id", "tier", "price", "source"?, "notes"?}]
create or replace function public.suggest_prices(p_items jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_permission('catalog.manage');
  v_item jsonb;
  v_count integer := 0;
begin
  for v_item in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb))
  loop
    if not exists (select 1 from public.product_variants where id = (v_item ->> 'variant_id')::uuid and organization_id = v_org) then
      raise exception 'Variant not found' using errcode = 'P0002';
    end if;
    delete from public.price_suggestions
     where variant_id = (v_item ->> 'variant_id')::uuid and tier = (v_item ->> 'tier')::public.price_tier and status = 'pending';
    insert into public.price_suggestions (organization_id, variant_id, tier, suggested_price, source, notes)
    values (v_org, (v_item ->> 'variant_id')::uuid, (v_item ->> 'tier')::public.price_tier, round((v_item ->> 'price')::numeric, 2),
            coalesce(nullif(v_item ->> 'source', ''), 'import'), nullif(v_item ->> 'notes', ''));
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- Approve (optionally with an edited price) or reject a suggestion (pricing.manage).
create or replace function public.review_price_suggestion(p_suggestion_id uuid, p_approve boolean, p_price numeric default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_permission('pricing.manage');
  v_s public.price_suggestions;
  v_min numeric;
  v_price numeric;
begin
  select * into v_s from public.price_suggestions where id = p_suggestion_id and organization_id = v_org for update;
  if not found then raise exception 'Suggestion not found' using errcode = 'P0002'; end if;
  if v_s.status <> 'pending' then raise exception 'Suggestion already reviewed' using errcode = 'P0001'; end if;
  if p_approve then
    v_price := round(coalesce(p_price, v_s.suggested_price), 2);
    select min_price into v_min from public.product_prices where variant_id = v_s.variant_id and tier = v_s.tier and effective_to is null;
    if v_min is not null and v_min > v_price then v_min := null; end if;
    perform app.apply_variant_price(v_org, v_s.variant_id, v_s.tier, v_price, v_min);
    update public.price_suggestions set status = 'approved', approved_price = v_price, reviewed_by = auth.uid(), reviewed_at = now()
     where id = p_suggestion_id;
  else
    update public.price_suggestions set status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now() where id = p_suggestion_id;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Reorder levels (low-stock alerts per variant and location)
-- ---------------------------------------------------------------------------
create table public.stock_reorder_levels (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  variant_id uuid not null,
  warehouse_id uuid not null,
  min_quantity numeric(12, 3) not null check (min_quantity > 0),
  updated_at timestamptz not null default now(),
  primary key (variant_id, warehouse_id),
  foreign key (organization_id, variant_id) references public.product_variants (organization_id, id) on delete cascade,
  foreign key (organization_id, warehouse_id) references public.warehouses (organization_id, id) on delete cascade
);

create or replace function public.set_reorder_level(p_variant_id uuid, p_warehouse_id uuid, p_min_quantity numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.current_org_id();
begin
  if not (app.has_permission('inventory.adjust') or app.has_permission('warehouses.manage')) then
    raise exception 'Permission denied: inventory.adjust' using errcode = '42501';
  end if;
  if not app.can_access_location(p_warehouse_id) then
    raise exception 'You do not have access to this location' using errcode = '42501';
  end if;
  if not exists (select 1 from public.product_variants where id = p_variant_id and organization_id = v_org) then
    raise exception 'Variant not found' using errcode = 'P0002';
  end if;
  if p_min_quantity is null or p_min_quantity <= 0 then
    delete from public.stock_reorder_levels where variant_id = p_variant_id and warehouse_id = p_warehouse_id;
  else
    insert into public.stock_reorder_levels (organization_id, variant_id, warehouse_id, min_quantity)
    values (v_org, p_variant_id, p_warehouse_id, round(p_min_quantity, 3))
    on conflict (variant_id, warehouse_id) do update set min_quantity = excluded.min_quantity, updated_at = now();
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- save_product: + brand, new variant dimensions, purchase cost
-- ---------------------------------------------------------------------------
create or replace function public.save_product(p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_permission('catalog.manage');
  v_id uuid := nullif(p_payload ->> 'id', '')::uuid;
  v_existing public.products;
  v_variant jsonb;
  v_variant_id uuid;
  v_price_changes integer := 0;
begin
  if jsonb_typeof(p_payload -> 'variants') <> 'array' or jsonb_array_length(p_payload -> 'variants') = 0 then
    raise exception 'A product needs at least one variant' using errcode = '22023';
  end if;

  if v_id is null then
    insert into public.products (organization_id, category_id, brand_id, code, name, description, unit_id, hsn_code_id, tax_rate_id, is_active)
    values (v_org, (p_payload ->> 'category_id')::uuid, nullif(p_payload ->> 'brand_id', '')::uuid,
            btrim(p_payload ->> 'code'), btrim(p_payload ->> 'name'),
            nullif(btrim(p_payload ->> 'description'), ''), (p_payload ->> 'unit_id')::uuid,
            nullif(p_payload ->> 'hsn_code_id', '')::uuid, nullif(p_payload ->> 'tax_rate_id', '')::uuid,
            coalesce((p_payload ->> 'is_active')::boolean, true))
    returning id into v_id;
  else
    select * into v_existing from public.products where id = v_id and organization_id = v_org for update;
    if not found then raise exception 'Product not found' using errcode = 'P0002'; end if;
    if v_existing.unit_id <> (p_payload ->> 'unit_id')::uuid and exists (
      select 1 from public.stock_movements m join public.product_variants pv on pv.id = m.variant_id where pv.product_id = v_id
    ) then
      raise exception 'The unit cannot be changed after stock has been recorded' using errcode = 'P0001';
    end if;
    update public.products set
      category_id = (p_payload ->> 'category_id')::uuid,
      brand_id = nullif(p_payload ->> 'brand_id', '')::uuid,
      code = btrim(p_payload ->> 'code'),
      name = btrim(p_payload ->> 'name'),
      description = nullif(btrim(p_payload ->> 'description'), ''),
      unit_id = (p_payload ->> 'unit_id')::uuid,
      hsn_code_id = nullif(p_payload ->> 'hsn_code_id', '')::uuid,
      tax_rate_id = nullif(p_payload ->> 'tax_rate_id', '')::uuid,
      is_active = coalesce((p_payload ->> 'is_active')::boolean, true)
    where id = v_id;
  end if;

  for v_variant in select * from jsonb_array_elements(p_payload -> 'variants')
  loop
    v_variant_id := nullif(v_variant ->> 'id', '')::uuid;
    if v_variant_id is null then
      insert into public.product_variants (organization_id, product_id, sku, barcode, fabric_count_id, colour_id, width_id,
                                           design_id, quality_id, size_id, fabric_id, dimension_id, length_id, gsm_id, is_active)
      values (v_org, v_id, btrim(v_variant ->> 'sku'), nullif(btrim(v_variant ->> 'barcode'), ''),
              nullif(v_variant ->> 'fabric_count_id', '')::uuid, nullif(v_variant ->> 'colour_id', '')::uuid,
              nullif(v_variant ->> 'width_id', '')::uuid, nullif(v_variant ->> 'design_id', '')::uuid,
              nullif(v_variant ->> 'quality_id', '')::uuid, nullif(v_variant ->> 'size_id', '')::uuid,
              nullif(v_variant ->> 'fabric_id', '')::uuid, nullif(v_variant ->> 'dimension_id', '')::uuid,
              nullif(v_variant ->> 'length_id', '')::uuid, nullif(v_variant ->> 'gsm_id', '')::uuid,
              coalesce((v_variant ->> 'is_active')::boolean, true))
      returning id into v_variant_id;
    else
      update public.product_variants set
        sku = btrim(v_variant ->> 'sku'),
        barcode = nullif(btrim(v_variant ->> 'barcode'), ''),
        fabric_count_id = nullif(v_variant ->> 'fabric_count_id', '')::uuid,
        colour_id = nullif(v_variant ->> 'colour_id', '')::uuid,
        width_id = nullif(v_variant ->> 'width_id', '')::uuid,
        design_id = nullif(v_variant ->> 'design_id', '')::uuid,
        quality_id = nullif(v_variant ->> 'quality_id', '')::uuid,
        size_id = nullif(v_variant ->> 'size_id', '')::uuid,
        fabric_id = nullif(v_variant ->> 'fabric_id', '')::uuid,
        dimension_id = nullif(v_variant ->> 'dimension_id', '')::uuid,
        length_id = nullif(v_variant ->> 'length_id', '')::uuid,
        gsm_id = nullif(v_variant ->> 'gsm_id', '')::uuid,
        is_active = coalesce((v_variant ->> 'is_active')::boolean, true)
      where id = v_variant_id and product_id = v_id and organization_id = v_org;
      if not found then raise exception 'Variant does not belong to this product' using errcode = 'P0002'; end if;
    end if;

    if app.apply_variant_price(v_org, v_variant_id, 'retail',
         nullif(v_variant ->> 'retail_price', '')::numeric, nullif(v_variant ->> 'retail_min_price', '')::numeric) then
      v_price_changes := v_price_changes + 1;
    end if;
    if app.apply_variant_price(v_org, v_variant_id, 'wholesale',
         nullif(v_variant ->> 'wholesale_price', '')::numeric, nullif(v_variant ->> 'wholesale_min_price', '')::numeric) then
      v_price_changes := v_price_changes + 1;
    end if;
    -- Purchase cost: only touched when the key is present (callers without costs.view never send it).
    if v_variant ? 'purchase_cost' then
      if app.apply_variant_cost(v_org, v_variant_id, nullif(v_variant ->> 'purchase_cost', '')::numeric) then
        v_price_changes := v_price_changes + 1;
      end if;
    end if;
  end loop;

  if v_price_changes > 0 and not app.has_permission('pricing.manage') then
    raise exception 'Permission denied: pricing.manage is required to change prices or costs' using errcode = '42501';
  end if;
  return v_id;
end;
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.suggest_prices(jsonb)',
    'public.review_price_suggestion(uuid, boolean, numeric)',
    'public.set_reorder_level(uuid, uuid, numeric)'
  ]
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.brands enable row level security;
create policy "members read brands" on public.brands
  for select to authenticated using (organization_id = (select app.current_org_id()));
create policy "catalog managers insert brands" on public.brands
  for insert to authenticated
  with check (organization_id = (select app.current_org_id()) and (select app.has_permission('catalog.manage')));
create policy "catalog managers update brands" on public.brands
  for update to authenticated
  using (organization_id = (select app.current_org_id()) and (select app.has_permission('catalog.manage')))
  with check (organization_id = (select app.current_org_id()));
revoke delete on public.brands from anon, authenticated;

alter table public.brand_categories enable row level security;
create policy "members read brand categories" on public.brand_categories
  for select to authenticated using (organization_id = (select app.current_org_id()));
create policy "catalog managers insert brand categories" on public.brand_categories
  for insert to authenticated
  with check (organization_id = (select app.current_org_id()) and (select app.has_permission('catalog.manage')));
create policy "catalog managers delete brand categories" on public.brand_categories
  for delete to authenticated
  using (organization_id = (select app.current_org_id()) and (select app.has_permission('catalog.manage')));
revoke update on public.brand_categories from anon, authenticated;

alter table public.attribute_value_categories enable row level security;
create policy "members read attribute scopes" on public.attribute_value_categories
  for select to authenticated using (organization_id = (select app.current_org_id()));
create policy "catalog managers insert attribute scopes" on public.attribute_value_categories
  for insert to authenticated
  with check (organization_id = (select app.current_org_id()) and (select app.has_permission('catalog.manage')));
create policy "catalog managers delete attribute scopes" on public.attribute_value_categories
  for delete to authenticated
  using (organization_id = (select app.current_org_id()) and (select app.has_permission('catalog.manage')));
revoke update on public.attribute_value_categories from anon, authenticated;

alter table public.variant_costs enable row level security;
create policy "cost viewers read costs" on public.variant_costs
  for select to authenticated
  using (organization_id = (select app.current_org_id()) and (select app.has_permission('costs.view')));
revoke insert, update, delete on public.variant_costs from anon, authenticated;

alter table public.customer_prices enable row level security;
create policy "customer viewers read customer prices" on public.customer_prices
  for select to authenticated
  using (organization_id = (select app.current_org_id()) and (select app.has_permission('customers.view')));
create policy "pricing managers insert customer prices" on public.customer_prices
  for insert to authenticated
  with check (organization_id = (select app.current_org_id()) and (select app.has_permission('pricing.manage')));
create policy "pricing managers update customer prices" on public.customer_prices
  for update to authenticated
  using (organization_id = (select app.current_org_id()) and (select app.has_permission('pricing.manage')))
  with check (organization_id = (select app.current_org_id()));
create policy "pricing managers delete customer prices" on public.customer_prices
  for delete to authenticated
  using (organization_id = (select app.current_org_id()) and (select app.has_permission('pricing.manage')));

alter table public.price_suggestions enable row level security;
create policy "catalog managers read price suggestions" on public.price_suggestions
  for select to authenticated
  using (organization_id = (select app.current_org_id())
         and ((select app.has_permission('pricing.manage')) or (select app.has_permission('catalog.manage'))));
revoke insert, update, delete on public.price_suggestions from anon, authenticated;

alter table public.stock_reorder_levels enable row level security;
create policy "inventory viewers read reorder levels" on public.stock_reorder_levels
  for select to authenticated
  using (organization_id = (select app.current_org_id()) and (select app.has_permission('inventory.view'))
         and app.can_access_location(warehouse_id));
revoke insert, update, delete on public.stock_reorder_levels from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Views (security_invoker: RLS — incl. location access — applies)
-- ---------------------------------------------------------------------------
drop view public.variant_stock;
drop view public.variant_catalog;

create view public.variant_catalog
with (security_invoker = true)
as
select
  v.id as variant_id, v.organization_id, v.sku, v.barcode, v.is_active as variant_is_active,
  p.id as product_id, p.code as product_code, p.name as product_name, p.is_active as product_is_active,
  c.id as category_id, c.name as category_name, u.code as unit_code, u.kind as uom_kind,
  h.code as hsn_code, t.rate as gst_rate,
  fc.label as fabric_count, col.value as colour, wid.value as width, des.value as design, qual.value as quality,
  rp.price as retail_price, rp.min_price as retail_min_price, wp.price as wholesale_price, wp.min_price as wholesale_min_price,
  b.id as brand_id, b.name as brand_name,
  sz.value as size, fab.value as fabric, dim.value as dimension, len.value as length, gsm.value as gsm
from public.product_variants v
join public.products p on p.id = v.product_id
join public.product_categories c on c.id = p.category_id
join public.units u on u.id = p.unit_id
left join public.brands b on b.id = p.brand_id
left join public.hsn_codes h on h.id = p.hsn_code_id
left join public.tax_rates t on t.id = p.tax_rate_id
left join public.fabric_counts fc on fc.id = v.fabric_count_id
left join public.attribute_values col on col.id = v.colour_id
left join public.attribute_values wid on wid.id = v.width_id
left join public.attribute_values des on des.id = v.design_id
left join public.attribute_values qual on qual.id = v.quality_id
left join public.attribute_values sz on sz.id = v.size_id
left join public.attribute_values fab on fab.id = v.fabric_id
left join public.attribute_values dim on dim.id = v.dimension_id
left join public.attribute_values len on len.id = v.length_id
left join public.attribute_values gsm on gsm.id = v.gsm_id
left join public.product_prices rp on rp.variant_id = v.id and rp.tier = 'retail' and rp.effective_to is null
left join public.product_prices wp on wp.variant_id = v.id and wp.tier = 'wholesale' and wp.effective_to is null;

-- Stock per variant, split by channel. Only locations the caller may access are counted.
create view public.variant_stock
with (security_invoker = true)
as
select
  vc.*,
  coalesce(s.quantity, 0)::numeric(14, 3) as stock_quantity,
  coalesce(s.roll_count, 0)::integer as roll_count,
  coalesce(s.retail_quantity, 0)::numeric(14, 3) as retail_quantity,
  coalesce(s.warehouse_quantity, 0)::numeric(14, 3) as warehouse_quantity
from public.variant_catalog vc
left join (
  select sl.variant_id,
         sum(sl.quantity) as quantity,
         sum(coalesce(sl.roll_count, 0)) as roll_count,
         sum(sl.quantity) filter (where w.location_type = 'retail') as retail_quantity,
         sum(sl.quantity) filter (where w.location_type = 'warehouse') as warehouse_quantity
  from public.stock_levels sl
  join public.warehouses w on w.id = sl.warehouse_id
  group by sl.variant_id
) s on s.variant_id = vc.variant_id;

-- One row per variant × accessible location with stock (inventory reports).
create view public.inventory_position
with (security_invoker = true)
as
select
  sl.organization_id, sl.variant_id, sl.warehouse_id, w.name as location_name, w.location_type,
  sl.uom_kind, sl.quantity, sl.roll_count,
  vc.sku, vc.product_id, vc.product_name, vc.category_id, vc.category_name, vc.brand_id, vc.brand_name,
  vc.size, vc.colour, vc.design, vc.retail_price, vc.wholesale_price,
  cost.cost as unit_cost,
  case when cost.cost is null then null else round(sl.quantity * cost.cost, 2) end as stock_value
from public.stock_levels sl
join public.warehouses w on w.id = sl.warehouse_id
join public.variant_catalog vc on vc.variant_id = sl.variant_id
left join public.variant_costs cost on cost.variant_id = sl.variant_id and cost.effective_to is null;

-- Quantities dispatched but not yet received.
create view public.stock_in_transit
with (security_invoker = true)
as
select t.organization_id, t.id as transfer_id, t.transfer_number, t.from_warehouse_id, t.to_warehouse_id,
       i.variant_id, i.roll_id, i.quantity, t.dispatched_at
from public.stock_transfers t
join public.stock_transfer_items i on i.transfer_id = t.id
where t.status = 'dispatched';

-- Low stock: reorder level vs current stock (0 if none) per accessible location.
create view public.low_stock
with (security_invoker = true)
as
select r.organization_id, r.variant_id, r.warehouse_id, w.name as location_name, w.location_type,
       vc.sku, vc.product_name, vc.brand_name, vc.category_name, vc.size, vc.uom_kind,
       r.min_quantity, coalesce(sl.quantity, 0)::numeric(14, 3) as quantity
from public.stock_reorder_levels r
join public.warehouses w on w.id = r.warehouse_id
join public.variant_catalog vc on vc.variant_id = r.variant_id
left join public.stock_levels sl on sl.variant_id = r.variant_id and sl.warehouse_id = r.warehouse_id
where coalesce(sl.quantity, 0) < r.min_quantity;

-- Current purchase cost per variant (rows visible only with costs.view).
create view public.variant_cost_current
with (security_invoker = true)
as
select organization_id, variant_id, cost, effective_from from public.variant_costs where effective_to is null;
