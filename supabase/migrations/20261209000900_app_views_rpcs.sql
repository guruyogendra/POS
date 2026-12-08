-- =============================================================================
-- 0009: read views for the UI (all security_invoker → RLS applies) and an
--       atomic product + variants + prices save function.
-- =============================================================================

-- Variant catalogue + total sellable stock across warehouses.
create view public.variant_stock
with (security_invoker = true)
as
select
  vc.*,
  coalesce(s.quantity, 0)::numeric(14, 3) as stock_quantity,
  coalesce(s.roll_count, 0)::integer as roll_count
from public.variant_catalog vc
left join (
  select variant_id, sum(quantity) as quantity, sum(coalesce(roll_count, 0)) as roll_count
  from public.stock_levels group by variant_id
) s on s.variant_id = vc.variant_id;

create view public.roll_details
with (security_invoker = true)
as
select
  r.id,
  r.organization_id,
  r.roll_code,
  r.variant_id,
  v.sku,
  p.name as product_name,
  r.warehouse_id,
  w.name as warehouse_name,
  r.location_id,
  l.code as location_code,
  r.original_length,
  r.remaining_length,
  r.status,
  r.supplier_id,
  r.purchase_reference,
  r.received_at
from public.rolls r
join public.product_variants v on v.id = r.variant_id
join public.products p on p.id = v.product_id
join public.warehouses w on w.id = r.warehouse_id
left join public.warehouse_locations l on l.id = r.location_id;

create view public.stock_level_details
with (security_invoker = true)
as
select
  sl.organization_id,
  sl.variant_id,
  sl.warehouse_id,
  sl.uom_kind,
  sl.quantity,
  sl.roll_count,
  v.sku,
  p.name as product_name,
  w.name as warehouse_name
from public.stock_levels sl
join public.product_variants v on v.id = sl.variant_id
join public.products p on p.id = v.product_id
join public.warehouses w on w.id = sl.warehouse_id;

create view public.stock_movement_details
with (security_invoker = true)
as
select
  m.id,
  m.organization_id,
  m.movement_type,
  m.variant_id,
  v.sku,
  p.name as product_name,
  m.warehouse_id,
  w.name as warehouse_name,
  m.roll_id,
  r.roll_code,
  m.quantity_delta,
  m.balance_after,
  m.reference_type,
  m.reference_id,
  m.reason,
  m.created_at
from public.stock_movements m
join public.product_variants v on v.id = m.variant_id
join public.products p on p.id = v.product_id
join public.warehouses w on w.id = m.warehouse_id
left join public.rolls r on r.id = m.roll_id;

create view public.payment_details
with (security_invoker = true)
as
select
  pay.*,
  c.name as customer_name,
  i.invoice_number
from public.payments pay
left join public.customers c on c.id = pay.customer_id
left join public.sales_invoices i on i.id = pay.invoice_id;

-- Payment allocations with the payment date (needed for interest calculation).
create view public.allocation_details
with (security_invoker = true)
as
select a.id, a.organization_id, a.payment_id, a.invoice_id, a.amount, pay.payment_date, pay.method
from public.payment_allocations a
join public.payments pay on pay.id = a.payment_id;

-- Staff list with login e-mail (auth.users is not readable by clients).
create or replace function public.list_staff()
returns table (user_id uuid, email text, full_name text, phone text, role public.app_role, is_active boolean, created_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_permission('users.view');
begin
  return query
    select p.id, u.email::text, p.full_name, p.phone, p.role, p.is_active, p.created_at
      from public.profiles p
      join auth.users u on u.id = p.id
     where p.organization_id = v_org
     order by p.full_name;
end;
$$;
revoke all on function public.list_staff() from public, anon;
grant execute on function public.list_staff() to authenticated;

-- Internal price setter (no permission check — callers must check).
create or replace function app.apply_variant_price(p_org uuid, p_variant_id uuid, p_tier public.price_tier, p_price numeric, p_min_price numeric)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_current public.product_prices;
begin
  select * into v_current from public.product_prices
   where variant_id = p_variant_id and tier = p_tier and effective_to is null
   for update;
  if found and p_price is not null and v_current.price = round(p_price, 2)
     and v_current.min_price is not distinct from round(p_min_price, 2) then
    return false; -- unchanged
  end if;
  if not found and p_price is null then
    return false;
  end if;
  if p_price is not null and p_price < 0 then
    raise exception 'Price must be zero or more' using errcode = '22023';
  end if;
  update public.product_prices set effective_to = now()
   where variant_id = p_variant_id and tier = p_tier and effective_to is null;
  if p_price is not null then
    insert into public.product_prices (organization_id, variant_id, tier, price, min_price)
    values (p_org, p_variant_id, p_tier, round(p_price, 2), round(p_min_price, 2));
  end if;
  return true;
end;
$$;
revoke all on function app.apply_variant_price(uuid, uuid, public.price_tier, numeric, numeric) from public;

-- Creates or updates a product with its variants and prices in ONE transaction.
-- payload = { id?, code, name, description, category_id, unit_id, hsn_code_id, tax_rate_id, is_active,
--             variants: [{ id?, sku, barcode, fabric_count_id, colour_id, width_id, design_id, quality_id,
--                          is_active, retail_price, retail_min_price, wholesale_price, wholesale_min_price }] }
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
  v_changed boolean;
  v_price_changes integer := 0;
begin
  if jsonb_typeof(p_payload -> 'variants') <> 'array' or jsonb_array_length(p_payload -> 'variants') = 0 then
    raise exception 'A product needs at least one variant' using errcode = '22023';
  end if;

  if v_id is null then
    insert into public.products (organization_id, category_id, code, name, description, unit_id, hsn_code_id, tax_rate_id, is_active)
    values (v_org, (p_payload ->> 'category_id')::uuid, btrim(p_payload ->> 'code'), btrim(p_payload ->> 'name'),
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
                                           design_id, quality_id, is_active)
      values (v_org, v_id, btrim(v_variant ->> 'sku'), nullif(btrim(v_variant ->> 'barcode'), ''),
              nullif(v_variant ->> 'fabric_count_id', '')::uuid, nullif(v_variant ->> 'colour_id', '')::uuid,
              nullif(v_variant ->> 'width_id', '')::uuid, nullif(v_variant ->> 'design_id', '')::uuid,
              nullif(v_variant ->> 'quality_id', '')::uuid, coalesce((v_variant ->> 'is_active')::boolean, true))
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
        is_active = coalesce((v_variant ->> 'is_active')::boolean, true)
      where id = v_variant_id and product_id = v_id and organization_id = v_org;
      if not found then raise exception 'Variant does not belong to this product' using errcode = 'P0002'; end if;
    end if;

    v_changed := app.apply_variant_price(v_org, v_variant_id, 'retail',
                   nullif(v_variant ->> 'retail_price', '')::numeric, nullif(v_variant ->> 'retail_min_price', '')::numeric);
    if v_changed then v_price_changes := v_price_changes + 1; end if;
    v_changed := app.apply_variant_price(v_org, v_variant_id, 'wholesale',
                   nullif(v_variant ->> 'wholesale_price', '')::numeric, nullif(v_variant ->> 'wholesale_min_price', '')::numeric);
    if v_changed then v_price_changes := v_price_changes + 1; end if;
  end loop;

  if v_price_changes > 0 and not app.has_permission('pricing.manage') then
    raise exception 'Permission denied: pricing.manage is required to change prices' using errcode = '42501';
  end if;
  return v_id;
end;
$$;
revoke all on function public.save_product(jsonb) from public, anon;
grant execute on function public.save_product(jsonb) to authenticated;
