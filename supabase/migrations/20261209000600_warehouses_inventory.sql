-- =============================================================================
-- 0006: warehouses, locations, fabric rolls, piece stock, stock movement
--       journal, transfers, and stock functions.
-- Concurrency: every stock-changing function locks the affected rows with
-- SELECT … FOR UPDATE (in a deterministic order to avoid deadlocks), and
-- CHECK constraints make negative stock impossible even if a bug slips through.
-- =============================================================================

create table public.warehouses (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  store_id uuid,
  code text not null check (code ~ '^[A-Z0-9_-]{1,20}$'),
  name text not null check (length(btrim(name)) between 1 and 120),
  address text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, code),
  unique (organization_id, id),
  foreign key (organization_id, store_id) references public.stores (organization_id, id)
);
create trigger warehouses_updated_at before update on public.warehouses
  for each row execute function app.set_updated_at();

create table public.warehouse_locations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  warehouse_id uuid not null,
  code text not null check (code ~ '^[A-Z0-9_.-]{1,30}$'),
  description text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (warehouse_id, code),
  unique (organization_id, id),
  unique (warehouse_id, id),
  foreign key (organization_id, warehouse_id) references public.warehouses (organization_id, id)
);

create table public.rolls (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  variant_id uuid not null,
  warehouse_id uuid not null,
  location_id uuid,
  -- Barcode-ready identifier (Code 128 compatible: A-Z, 0-9, '-').
  roll_code text not null check (roll_code ~ '^[A-Z0-9-]{3,40}$'),
  original_length numeric(12, 3) not null check (original_length > 0),
  remaining_length numeric(12, 3) not null,
  status public.roll_status not null default 'available',
  supplier_id uuid,
  purchase_reference text,
  cost_per_meter numeric(14, 2) check (cost_per_meter >= 0),
  notes text,
  received_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, roll_code),
  unique (organization_id, id),
  foreign key (organization_id, variant_id) references public.product_variants (organization_id, id),
  foreign key (organization_id, warehouse_id) references public.warehouses (organization_id, id),
  foreign key (warehouse_id, location_id) references public.warehouse_locations (warehouse_id, id),
  foreign key (organization_id, supplier_id) references public.suppliers (organization_id, id),
  constraint rolls_remaining_non_negative check (remaining_length >= 0),
  constraint rolls_remaining_le_original check (remaining_length <= original_length),
  constraint rolls_status_consistent check (
    (status = 'depleted' and remaining_length = 0)
    or (status = 'damaged')
    or (status in ('available', 'remnant') and remaining_length > 0)
  )
);
create index rolls_variant_wh_idx on public.rolls (variant_id, warehouse_id) where status in ('available', 'remnant');
create index rolls_warehouse_idx on public.rolls (warehouse_id, status);
create trigger rolls_updated_at before update on public.rolls
  for each row execute function app.set_updated_at();

create table public.piece_stock (
  organization_id uuid not null references public.organizations (id) on delete restrict,
  variant_id uuid not null,
  warehouse_id uuid not null,
  quantity integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (variant_id, warehouse_id),
  foreign key (organization_id, variant_id) references public.product_variants (organization_id, id),
  foreign key (organization_id, warehouse_id) references public.warehouses (organization_id, id),
  constraint piece_stock_non_negative check (quantity >= 0)
);
create trigger piece_stock_updated_at before update on public.piece_stock
  for each row execute function app.set_updated_at();

-- Append-only journal of every stock change.
create table public.stock_movements (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations (id) on delete restrict,
  movement_type public.stock_movement_type not null,
  variant_id uuid not null,
  warehouse_id uuid not null,
  roll_id uuid,
  quantity_delta numeric(12, 3) not null check (quantity_delta <> 0),
  balance_after numeric(12, 3) not null check (balance_after >= 0),
  reference_type text check (reference_type in ('sales_invoice', 'stock_transfer', 'receipt', 'adjustment', 'damage')),
  reference_id uuid,
  reason text,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (organization_id, variant_id) references public.product_variants (organization_id, id),
  foreign key (organization_id, warehouse_id) references public.warehouses (organization_id, id),
  foreign key (organization_id, roll_id) references public.rolls (organization_id, id)
);
create index stock_movements_variant_idx on public.stock_movements (variant_id, warehouse_id, created_at desc);
create index stock_movements_roll_idx on public.stock_movements (roll_id) where roll_id is not null;
create index stock_movements_reference_idx on public.stock_movements (reference_type, reference_id);
create trigger stock_movements_append_only before update or delete on public.stock_movements
  for each row execute function app.prevent_mutation();

create table public.stock_transfers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  transfer_number text not null,
  from_warehouse_id uuid not null,
  to_warehouse_id uuid not null,
  notes text,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (organization_id, transfer_number),
  unique (organization_id, id),
  foreign key (organization_id, from_warehouse_id) references public.warehouses (organization_id, id),
  foreign key (organization_id, to_warehouse_id) references public.warehouses (organization_id, id),
  check (from_warehouse_id <> to_warehouse_id)
);

create table public.stock_transfer_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  transfer_id uuid not null,
  variant_id uuid not null,
  roll_id uuid,
  quantity numeric(12, 3) not null check (quantity > 0),
  foreign key (organization_id, transfer_id) references public.stock_transfers (organization_id, id),
  foreign key (organization_id, variant_id) references public.product_variants (organization_id, id),
  foreign key (organization_id, roll_id) references public.rolls (organization_id, id)
);
create index stock_transfer_items_transfer_idx on public.stock_transfer_items (transfer_id);

-- Per-variant stock summary (meters from rolls, pieces from piece_stock).
create view public.stock_levels
with (security_invoker = true)
as
select r.organization_id, r.variant_id, r.warehouse_id, 'meter'::public.uom_kind as uom_kind,
       sum(r.remaining_length) as quantity, count(*)::integer as roll_count
from public.rolls r
where r.status in ('available', 'remnant')
group by r.organization_id, r.variant_id, r.warehouse_id
union all
select ps.organization_id, ps.variant_id, ps.warehouse_id, 'piece'::public.uom_kind, ps.quantity::numeric, null::integer
from public.piece_stock ps;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function app.variant_uom(p_variant_id uuid)
returns public.uom_kind
language sql
stable
security definer
set search_path = ''
as $$
  select u.kind
  from public.product_variants v
  join public.products p on p.id = v.product_id
  join public.units u on u.id = p.unit_id
  where v.id = p_variant_id
$$;
revoke all on function app.variant_uom(uuid) from public;

create or replace function app.classify_roll(p_remaining numeric, p_threshold numeric, p_current public.roll_status)
returns public.roll_status
language sql
immutable
set search_path = ''
as $$
  select case
    when p_current = 'damaged' then 'damaged'::public.roll_status
    when p_remaining = 0 then 'depleted'::public.roll_status
    when p_threshold is not null and p_remaining < p_threshold then 'remnant'::public.roll_status
    else 'available'::public.roll_status
  end
$$;

create or replace function app.remnant_threshold(p_org uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$ select remnant_threshold_meters from public.business_settings where organization_id = p_org $$;
revoke all on function app.remnant_threshold(uuid) from public;

-- ---------------------------------------------------------------------------
-- Stock functions (all SECURITY DEFINER with explicit permission checks)
-- ---------------------------------------------------------------------------

-- Receive a new fabric roll.
create or replace function public.receive_roll(
  p_variant_id uuid,
  p_warehouse_id uuid,
  p_length numeric,
  p_roll_code text default null,
  p_location_id uuid default null,
  p_supplier_id uuid default null,
  p_purchase_reference text default null,
  p_cost_per_meter numeric default null,
  p_notes text default null
)
returns public.rolls
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_permission('inventory.receive');
  v_code text;
  v_roll public.rolls;
begin
  if p_length is null or p_length <= 0 then
    raise exception 'Roll length must be greater than zero' using errcode = '22023';
  end if;
  if not exists (select 1 from public.product_variants where id = p_variant_id and organization_id = v_org) then
    raise exception 'Variant not found' using errcode = 'P0002';
  end if;
  if app.variant_uom(p_variant_id) <> 'meter' then
    raise exception 'Rolls can only be received for meter-based products' using errcode = '22023';
  end if;
  if not exists (select 1 from public.warehouses where id = p_warehouse_id and organization_id = v_org and is_active) then
    raise exception 'Warehouse not found or inactive' using errcode = 'P0002';
  end if;

  v_code := coalesce(
    nullif(upper(btrim(p_roll_code)), ''),
    'R' || to_char(now() at time zone 'Asia/Kolkata', 'YYMM') || '-' || lpad(app.next_counter(v_org, 'roll')::text, 6, '0')
  );

  insert into public.rolls (
    organization_id, variant_id, warehouse_id, location_id, roll_code, original_length, remaining_length,
    status, supplier_id, purchase_reference, cost_per_meter, notes
  ) values (
    v_org, p_variant_id, p_warehouse_id, p_location_id, v_code, round(p_length, 3), round(p_length, 3),
    app.classify_roll(round(p_length, 3), app.remnant_threshold(v_org), 'available'),
    p_supplier_id, p_purchase_reference, p_cost_per_meter, p_notes
  )
  returning * into v_roll;

  insert into public.stock_movements (organization_id, movement_type, variant_id, warehouse_id, roll_id,
    quantity_delta, balance_after, reference_type, reason)
  values (v_org, 'receipt', p_variant_id, p_warehouse_id, v_roll.id, v_roll.original_length, v_roll.remaining_length,
    'receipt', p_purchase_reference);

  return v_roll;
end;
$$;

-- Receive piece-based stock.
create or replace function public.receive_pieces(
  p_variant_id uuid,
  p_warehouse_id uuid,
  p_quantity integer,
  p_reference text default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_permission('inventory.receive');
  v_new integer;
begin
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Quantity must be greater than zero' using errcode = '22023';
  end if;
  if not exists (select 1 from public.product_variants where id = p_variant_id and organization_id = v_org) then
    raise exception 'Variant not found' using errcode = 'P0002';
  end if;
  if app.variant_uom(p_variant_id) <> 'piece' then
    raise exception 'Use receive_roll for meter-based products' using errcode = '22023';
  end if;
  if not exists (select 1 from public.warehouses where id = p_warehouse_id and organization_id = v_org and is_active) then
    raise exception 'Warehouse not found or inactive' using errcode = 'P0002';
  end if;

  insert into public.piece_stock (organization_id, variant_id, warehouse_id, quantity)
  values (v_org, p_variant_id, p_warehouse_id, p_quantity)
  on conflict (variant_id, warehouse_id) do update set quantity = public.piece_stock.quantity + excluded.quantity
  returning quantity into v_new;

  insert into public.stock_movements (organization_id, movement_type, variant_id, warehouse_id,
    quantity_delta, balance_after, reference_type, reason)
  values (v_org, 'receipt', p_variant_id, p_warehouse_id, p_quantity, v_new, 'receipt', p_reference);
  return v_new;
end;
$$;

-- Records damage on a roll. p_length NULL = write off the whole remaining length.
create or replace function public.record_roll_damage(p_roll_id uuid, p_length numeric, p_reason text)
returns public.rolls
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_permission('inventory.adjust');
  v_roll public.rolls;
  v_qty numeric(12, 3);
begin
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'A reason is required' using errcode = '22023';
  end if;
  select * into v_roll from public.rolls where id = p_roll_id and organization_id = v_org for update;
  if not found then raise exception 'Roll not found' using errcode = 'P0002'; end if;
  if v_roll.status = 'damaged' then raise exception 'Roll is already written off' using errcode = 'P0001'; end if;

  v_qty := coalesce(round(p_length, 3), v_roll.remaining_length);
  if v_qty <= 0 then raise exception 'Length must be greater than zero' using errcode = '22023'; end if;
  if v_qty > v_roll.remaining_length then
    raise exception 'Damage (% m) exceeds remaining length (% m)', v_qty, v_roll.remaining_length using errcode = 'P0001';
  end if;

  update public.rolls
     set remaining_length = remaining_length - v_qty,
         status = case when p_length is null then 'damaged'::public.roll_status
                       else app.classify_roll(remaining_length - v_qty, app.remnant_threshold(v_org), status) end
   where id = p_roll_id
  returning * into v_roll;

  insert into public.stock_movements (organization_id, movement_type, variant_id, warehouse_id, roll_id,
    quantity_delta, balance_after, reference_type, reason)
  values (v_org, 'damage', v_roll.variant_id, v_roll.warehouse_id, v_roll.id, -v_qty, v_roll.remaining_length,
    'damage', btrim(p_reason));
  return v_roll;
end;
$$;

-- Corrects a roll's remaining length after a physical measurement.
create or replace function public.adjust_roll_length(p_roll_id uuid, p_new_remaining numeric, p_reason text)
returns public.rolls
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_permission('inventory.adjust');
  v_roll public.rolls;
  v_delta numeric(12, 3);
begin
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'A reason is required' using errcode = '22023';
  end if;
  select * into v_roll from public.rolls where id = p_roll_id and organization_id = v_org for update;
  if not found then raise exception 'Roll not found' using errcode = 'P0002'; end if;
  if v_roll.status = 'damaged' then raise exception 'Roll is written off' using errcode = 'P0001'; end if;
  if p_new_remaining is null or p_new_remaining < 0 or p_new_remaining > v_roll.original_length then
    raise exception 'Remaining length must be between 0 and the original length' using errcode = '22023';
  end if;
  v_delta := round(p_new_remaining, 3) - v_roll.remaining_length;
  if v_delta = 0 then raise exception 'No change' using errcode = '22023'; end if;

  update public.rolls
     set remaining_length = round(p_new_remaining, 3),
         status = app.classify_roll(round(p_new_remaining, 3), app.remnant_threshold(v_org), status)
   where id = p_roll_id
  returning * into v_roll;

  insert into public.stock_movements (organization_id, movement_type, variant_id, warehouse_id, roll_id,
    quantity_delta, balance_after, reference_type, reason)
  values (v_org,
    case when v_delta > 0 then 'adjustment_increase'::public.stock_movement_type else 'adjustment_decrease'::public.stock_movement_type end,
    v_roll.variant_id, v_roll.warehouse_id, v_roll.id, v_delta, v_roll.remaining_length, 'adjustment', btrim(p_reason));
  return v_roll;
end;
$$;

-- Sets piece stock to a counted quantity (stock take).
create or replace function public.adjust_piece_stock(p_variant_id uuid, p_warehouse_id uuid, p_counted integer, p_reason text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_permission('inventory.adjust');
  v_current integer;
  v_delta integer;
begin
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'A reason is required' using errcode = '22023';
  end if;
  if p_counted is null or p_counted < 0 then
    raise exception 'Counted quantity cannot be negative' using errcode = '22023';
  end if;
  if not exists (select 1 from public.product_variants where id = p_variant_id and organization_id = v_org) then
    raise exception 'Variant not found' using errcode = 'P0002';
  end if;
  if app.variant_uom(p_variant_id) <> 'piece' then
    raise exception 'Not a piece-based variant' using errcode = '22023';
  end if;
  if not exists (select 1 from public.warehouses where id = p_warehouse_id and organization_id = v_org) then
    raise exception 'Warehouse not found' using errcode = 'P0002';
  end if;

  insert into public.piece_stock (organization_id, variant_id, warehouse_id, quantity)
  values (v_org, p_variant_id, p_warehouse_id, 0)
  on conflict (variant_id, warehouse_id) do nothing;
  select quantity into v_current from public.piece_stock
   where variant_id = p_variant_id and warehouse_id = p_warehouse_id and organization_id = v_org
   for update;
  v_delta := p_counted - v_current;
  if v_delta = 0 then return v_current; end if;

  update public.piece_stock set quantity = p_counted where variant_id = p_variant_id and warehouse_id = p_warehouse_id;
  insert into public.stock_movements (organization_id, movement_type, variant_id, warehouse_id,
    quantity_delta, balance_after, reference_type, reason)
  values (v_org,
    case when v_delta > 0 then 'adjustment_increase'::public.stock_movement_type else 'adjustment_decrease'::public.stock_movement_type end,
    p_variant_id, p_warehouse_id, v_delta, p_counted, 'adjustment', btrim(p_reason));
  return p_counted;
end;
$$;

-- Transfers whole rolls and/or pieces between warehouses in one transaction.
-- p_piece_items: [{"variant_id": "...", "quantity": 5}, ...]
create or replace function public.transfer_stock(
  p_from_warehouse_id uuid,
  p_to_warehouse_id uuid,
  p_roll_ids uuid[] default '{}',
  p_piece_items jsonb default '[]',
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_permission('inventory.transfer');
  v_transfer_id uuid;
  v_roll public.rolls;
  v_item record;
  v_from_qty integer;
  v_to_qty integer;
  v_rolls_moved integer := 0;
begin
  if p_from_warehouse_id = p_to_warehouse_id then
    raise exception 'Source and destination warehouses must differ' using errcode = '22023';
  end if;
  if (select count(*) from public.warehouses
       where id in (p_from_warehouse_id, p_to_warehouse_id) and organization_id = v_org and is_active) <> 2 then
    raise exception 'Warehouse not found or inactive' using errcode = 'P0002';
  end if;
  if coalesce(array_length(p_roll_ids, 1), 0) = 0 and jsonb_array_length(coalesce(p_piece_items, '[]'::jsonb)) = 0 then
    raise exception 'Nothing to transfer' using errcode = '22023';
  end if;

  insert into public.stock_transfers (organization_id, transfer_number, from_warehouse_id, to_warehouse_id, notes)
  values (v_org, 'TR-' || lpad(app.next_counter(v_org, 'transfer')::text, 6, '0'), p_from_warehouse_id, p_to_warehouse_id, p_notes)
  returning id into v_transfer_id;

  -- Rolls: lock in id order (deadlock-safe), validate, move.
  for v_roll in
    select * from public.rolls
     where id = any (coalesce(p_roll_ids, '{}')) and organization_id = v_org
     order by id
     for update
  loop
    if v_roll.warehouse_id <> p_from_warehouse_id then
      raise exception 'Roll % is not in the source warehouse', v_roll.roll_code using errcode = 'P0001';
    end if;
    if v_roll.status not in ('available', 'remnant') then
      raise exception 'Roll % cannot be transferred (status %)', v_roll.roll_code, v_roll.status using errcode = 'P0001';
    end if;
    update public.rolls set warehouse_id = p_to_warehouse_id, location_id = null where id = v_roll.id;
    insert into public.stock_transfer_items (organization_id, transfer_id, variant_id, roll_id, quantity)
    values (v_org, v_transfer_id, v_roll.variant_id, v_roll.id, v_roll.remaining_length);
    insert into public.stock_movements (organization_id, movement_type, variant_id, warehouse_id, roll_id,
      quantity_delta, balance_after, reference_type, reference_id)
    values
      (v_org, 'transfer_out', v_roll.variant_id, p_from_warehouse_id, v_roll.id, -v_roll.remaining_length, 0, 'stock_transfer', v_transfer_id),
      (v_org, 'transfer_in', v_roll.variant_id, p_to_warehouse_id, v_roll.id, v_roll.remaining_length, v_roll.remaining_length, 'stock_transfer', v_transfer_id);
    v_rolls_moved := v_rolls_moved + 1;
  end loop;
  if v_rolls_moved <> coalesce(array_length(p_roll_ids, 1), 0) then
    raise exception 'One or more rolls were not found' using errcode = 'P0002';
  end if;

  -- Pieces: lock source rows in variant order.
  for v_item in
    select (e ->> 'variant_id')::uuid as variant_id, (e ->> 'quantity')::integer as quantity
      from jsonb_array_elements(coalesce(p_piece_items, '[]'::jsonb)) e
     order by 1
  loop
    if v_item.quantity is null or v_item.quantity <= 0 then
      raise exception 'Transfer quantities must be positive whole numbers' using errcode = '22023';
    end if;
    select quantity into v_from_qty from public.piece_stock
     where variant_id = v_item.variant_id and warehouse_id = p_from_warehouse_id and organization_id = v_org
     for update;
    if coalesce(v_from_qty, 0) < v_item.quantity then
      raise exception 'Insufficient stock to transfer (available %, requested %)', coalesce(v_from_qty, 0), v_item.quantity
        using errcode = 'P0001';
    end if;
    update public.piece_stock set quantity = quantity - v_item.quantity
     where variant_id = v_item.variant_id and warehouse_id = p_from_warehouse_id;
    insert into public.piece_stock (organization_id, variant_id, warehouse_id, quantity)
    values (v_org, v_item.variant_id, p_to_warehouse_id, v_item.quantity)
    on conflict (variant_id, warehouse_id) do update set quantity = public.piece_stock.quantity + excluded.quantity
    returning quantity into v_to_qty;
    insert into public.stock_transfer_items (organization_id, transfer_id, variant_id, quantity)
    values (v_org, v_transfer_id, v_item.variant_id, v_item.quantity);
    insert into public.stock_movements (organization_id, movement_type, variant_id, warehouse_id,
      quantity_delta, balance_after, reference_type, reference_id)
    values
      (v_org, 'transfer_out', v_item.variant_id, p_from_warehouse_id, -v_item.quantity, v_from_qty - v_item.quantity, 'stock_transfer', v_transfer_id),
      (v_org, 'transfer_in', v_item.variant_id, p_to_warehouse_id, v_item.quantity, v_to_qty, 'stock_transfer', v_transfer_id);
  end loop;

  return v_transfer_id;
end;
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.receive_roll(uuid, uuid, numeric, text, uuid, uuid, text, numeric, text)',
    'public.receive_pieces(uuid, uuid, integer, text)',
    'public.record_roll_damage(uuid, numeric, text)',
    'public.adjust_roll_length(uuid, numeric, text)',
    'public.adjust_piece_stock(uuid, uuid, integer, text)',
    'public.transfer_stock(uuid, uuid, uuid[], jsonb, text)'
  ]
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- RLS: reads by inventory.view; all stock writes go through the functions.
-- ---------------------------------------------------------------------------
alter table public.warehouses enable row level security;
alter table public.warehouse_locations enable row level security;
alter table public.rolls enable row level security;
alter table public.piece_stock enable row level security;
alter table public.stock_movements enable row level security;
alter table public.stock_transfers enable row level security;
alter table public.stock_transfer_items enable row level security;

create policy "members read warehouses" on public.warehouses
  for select to authenticated using (organization_id = (select app.current_org_id()));
create policy "warehouse managers insert warehouses" on public.warehouses
  for insert to authenticated
  with check (organization_id = (select app.current_org_id()) and (select app.has_permission('warehouses.manage')));
create policy "warehouse managers update warehouses" on public.warehouses
  for update to authenticated
  using (organization_id = (select app.current_org_id()) and (select app.has_permission('warehouses.manage')))
  with check (organization_id = (select app.current_org_id()));

create policy "members read locations" on public.warehouse_locations
  for select to authenticated using (organization_id = (select app.current_org_id()));
create policy "warehouse managers insert locations" on public.warehouse_locations
  for insert to authenticated
  with check (organization_id = (select app.current_org_id()) and (select app.has_permission('warehouses.manage')));
create policy "warehouse managers update locations" on public.warehouse_locations
  for update to authenticated
  using (organization_id = (select app.current_org_id()) and (select app.has_permission('warehouses.manage')))
  with check (organization_id = (select app.current_org_id()));

create policy "inventory viewers read rolls" on public.rolls
  for select to authenticated
  using (organization_id = (select app.current_org_id()) and (select app.has_permission('inventory.view')));
create policy "inventory viewers read piece stock" on public.piece_stock
  for select to authenticated
  using (organization_id = (select app.current_org_id()) and (select app.has_permission('inventory.view')));
create policy "inventory viewers read movements" on public.stock_movements
  for select to authenticated
  using (organization_id = (select app.current_org_id()) and (select app.has_permission('inventory.view')));
create policy "inventory viewers read transfers" on public.stock_transfers
  for select to authenticated
  using (organization_id = (select app.current_org_id()) and (select app.has_permission('inventory.view')));
create policy "inventory viewers read transfer items" on public.stock_transfer_items
  for select to authenticated
  using (organization_id = (select app.current_org_id()) and (select app.has_permission('inventory.view')));

revoke insert, update, delete on public.rolls, public.piece_stock, public.stock_movements,
  public.stock_transfers, public.stock_transfer_items from anon, authenticated;
revoke delete on public.warehouses, public.warehouse_locations from anon, authenticated;
