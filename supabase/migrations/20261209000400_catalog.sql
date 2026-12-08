-- =============================================================================
-- 0004: textile catalogue — units, categories, fabric counts, attributes
--       (colour / width / design / quality), HSN codes, products, variants,
--       tiered prices with history, bulk discount rules
-- =============================================================================

create table public.units (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  code text not null check (code ~ '^[a-z_]{1,20}$'),
  name text not null check (length(btrim(name)) between 1 and 40),
  kind public.uom_kind not null,
  created_at timestamptz not null default now(),
  unique (organization_id, code),
  unique (organization_id, id)
);

create table public.product_categories (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  parent_id uuid,
  name text not null check (length(btrim(name)) between 1 and 80),
  description text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, parent_id) references public.product_categories (organization_id, id),
  check (parent_id is distinct from id)
);
create unique index product_categories_name_uq
  on public.product_categories (organization_id, coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name));
create trigger product_categories_updated_at before update on public.product_categories
  for each row execute function app.set_updated_at();

-- Yarn / fabric counts, e.g. labels the business defines ("60s", "80s x 80s"…).
create table public.fabric_counts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  label text not null check (length(btrim(label)) between 1 and 40),
  description text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (organization_id, id)
);
create unique index fabric_counts_label_uq on public.fabric_counts (organization_id, lower(label));

-- Configurable attribute values: colours, widths, designs, qualities.
create table public.attribute_values (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  attribute public.product_attribute not null,
  value text not null check (length(btrim(value)) between 1 and 60),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (organization_id, id)
);
create unique index attribute_values_uq on public.attribute_values (organization_id, attribute, lower(value));

create table public.hsn_codes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  code text not null check (code ~ '^([0-9]{4}|[0-9]{6}|[0-9]{8})$'),
  description text,
  default_tax_rate_id uuid,
  created_at timestamptz not null default now(),
  unique (organization_id, code),
  unique (organization_id, id),
  foreign key (organization_id, default_tax_rate_id) references public.tax_rates (organization_id, id)
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  category_id uuid not null,
  code text not null check (code ~ '^[A-Za-z0-9._/-]{1,30}$'),
  name text not null check (length(btrim(name)) between 1 and 160),
  description text check (length(description) <= 4000),
  unit_id uuid not null,
  hsn_code_id uuid,
  tax_rate_id uuid,
  is_active boolean not null default true,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, code),
  unique (organization_id, id),
  foreign key (organization_id, category_id) references public.product_categories (organization_id, id),
  foreign key (organization_id, unit_id) references public.units (organization_id, id),
  foreign key (organization_id, hsn_code_id) references public.hsn_codes (organization_id, id),
  foreign key (organization_id, tax_rate_id) references public.tax_rates (organization_id, id)
);
create index products_category_idx on public.products (organization_id, category_id);
create index products_name_trgm_idx on public.products using gin (name extensions.gin_trgm_ops);
create trigger products_updated_at before update on public.products
  for each row execute function app.set_updated_at();

create table public.product_variants (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  product_id uuid not null,
  sku text not null check (sku ~ '^[A-Za-z0-9._/-]{1,40}$'),
  barcode text check (barcode ~ '^[A-Za-z0-9-]{4,48}$'),
  fabric_count_id uuid,
  colour_id uuid,
  width_id uuid,
  design_id uuid,
  quality_id uuid,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, sku),
  unique (organization_id, barcode),
  unique (organization_id, id),
  unique nulls not distinct (product_id, fabric_count_id, colour_id, width_id, design_id, quality_id),
  foreign key (organization_id, product_id) references public.products (organization_id, id),
  foreign key (organization_id, fabric_count_id) references public.fabric_counts (organization_id, id),
  foreign key (organization_id, colour_id) references public.attribute_values (organization_id, id),
  foreign key (organization_id, width_id) references public.attribute_values (organization_id, id),
  foreign key (organization_id, design_id) references public.attribute_values (organization_id, id),
  foreign key (organization_id, quality_id) references public.attribute_values (organization_id, id)
);
create index product_variants_product_idx on public.product_variants (product_id);
create trigger product_variants_updated_at before update on public.product_variants
  for each row execute function app.set_updated_at();

-- Ensures each attribute column references a value of the right attribute type.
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
    array['quality', coalesce(new.quality_id::text, '')]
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
create trigger product_variants_check_attributes before insert or update on public.product_variants
  for each row execute function app.check_variant_attributes();

-- Price history. The current price per (variant, tier) has effective_to IS NULL.
create table public.product_prices (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  variant_id uuid not null,
  tier public.price_tier not null,
  price numeric(14, 2) not null check (price >= 0),
  min_price numeric(14, 2) check (min_price >= 0),
  effective_from timestamptz not null default now(),
  effective_to timestamptz,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (organization_id, variant_id) references public.product_variants (organization_id, id),
  check (effective_to is null or effective_to >= effective_from),
  check (min_price is null or min_price <= price)
);
create unique index product_prices_current_uq on public.product_prices (variant_id, tier) where effective_to is null;
create index product_prices_variant_idx on public.product_prices (variant_id, tier, effective_from desc);

create table public.bulk_discount_rules (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  name text not null check (length(btrim(name)) between 1 and 80),
  tier public.price_tier,
  category_id uuid,
  product_id uuid,
  min_quantity numeric(12, 3) not null check (min_quantity > 0),
  discount_percent numeric(5, 2) not null check (discount_percent > 0 and discount_percent <= 100),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organization_id, category_id) references public.product_categories (organization_id, id),
  foreign key (organization_id, product_id) references public.products (organization_id, id)
);
create trigger bulk_discount_rules_updated_at before update on public.bulk_discount_rules
  for each row execute function app.set_updated_at();

-- Sets a new current price, closing the previous one (keeps history).
create or replace function public.set_variant_price(
  p_variant_id uuid,
  p_tier public.price_tier,
  p_price numeric,
  p_min_price numeric default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_permission('pricing.manage');
  v_id uuid;
begin
  if not exists (select 1 from public.product_variants where id = p_variant_id and organization_id = v_org) then
    raise exception 'Variant not found' using errcode = 'P0002';
  end if;
  if p_price is null or p_price < 0 then
    raise exception 'Price must be zero or more' using errcode = '22023';
  end if;
  -- Serialize concurrent price changes for the same variant/tier.
  perform 1 from public.product_variants where id = p_variant_id for update;
  update public.product_prices
     set effective_to = now()
   where variant_id = p_variant_id and tier = p_tier and effective_to is null;
  insert into public.product_prices (organization_id, variant_id, tier, price, min_price)
  values (v_org, p_variant_id, p_tier, round(p_price, 2), round(p_min_price, 2))
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.set_variant_price(uuid, public.price_tier, numeric, numeric) from public, anon;
grant execute on function public.set_variant_price(uuid, public.price_tier, numeric, numeric) to authenticated;

-- Flattened, RLS-respecting view used by catalogue lists and POS search.
create view public.variant_catalog
with (security_invoker = true)
as
select
  v.id as variant_id,
  v.organization_id,
  v.sku,
  v.barcode,
  v.is_active as variant_is_active,
  p.id as product_id,
  p.code as product_code,
  p.name as product_name,
  p.is_active as product_is_active,
  c.id as category_id,
  c.name as category_name,
  u.code as unit_code,
  u.kind as uom_kind,
  h.code as hsn_code,
  t.rate as gst_rate,
  fc.label as fabric_count,
  col.value as colour,
  wid.value as width,
  des.value as design,
  qual.value as quality,
  rp.price as retail_price,
  rp.min_price as retail_min_price,
  wp.price as wholesale_price,
  wp.min_price as wholesale_min_price
from public.product_variants v
join public.products p on p.id = v.product_id
join public.product_categories c on c.id = p.category_id
join public.units u on u.id = p.unit_id
left join public.hsn_codes h on h.id = p.hsn_code_id
left join public.tax_rates t on t.id = p.tax_rate_id
left join public.fabric_counts fc on fc.id = v.fabric_count_id
left join public.attribute_values col on col.id = v.colour_id
left join public.attribute_values wid on wid.id = v.width_id
left join public.attribute_values des on des.id = v.design_id
left join public.attribute_values qual on qual.id = v.quality_id
left join public.product_prices rp on rp.variant_id = v.id and rp.tier = 'retail' and rp.effective_to is null
left join public.product_prices wp on wp.variant_id = v.id and wp.tier = 'wholesale' and wp.effective_to is null;

-- ---------------------------------------------------------------------------
-- RLS: members read; catalog.manage writes master data; pricing via function.
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['units', 'product_categories', 'fabric_counts', 'attribute_values', 'hsn_codes', 'products', 'product_variants']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'create policy "members read %1$s" on public.%1$I for select to authenticated using (organization_id = (select app.current_org_id()))', t);
    execute format(
      'create policy "catalog managers insert %1$s" on public.%1$I for insert to authenticated with check (organization_id = (select app.current_org_id()) and (select app.has_permission(''catalog.manage'')))', t);
    execute format(
      'create policy "catalog managers update %1$s" on public.%1$I for update to authenticated using (organization_id = (select app.current_org_id()) and (select app.has_permission(''catalog.manage''))) with check (organization_id = (select app.current_org_id()))', t);
    execute format('revoke delete on public.%I from anon, authenticated', t);
  end loop;
end;
$$;

alter table public.product_prices enable row level security;
create policy "members read prices" on public.product_prices
  for select to authenticated using (organization_id = (select app.current_org_id()));
revoke insert, update, delete on public.product_prices from anon, authenticated;

alter table public.bulk_discount_rules enable row level security;
create policy "members read bulk discount rules" on public.bulk_discount_rules
  for select to authenticated using (organization_id = (select app.current_org_id()));
create policy "pricing managers manage bulk discount rules" on public.bulk_discount_rules
  for all to authenticated
  using (organization_id = (select app.current_org_id()) and (select app.has_permission('pricing.manage')))
  with check (organization_id = (select app.current_org_id()) and (select app.has_permission('pricing.manage')));
