-- =============================================================================
-- 0012: retail vs warehouse locations, per-staff location access, location-
--       restricted RLS, stock-write guards, and the transfer workflow
--       (request → approve → dispatch → receive).
--
-- Access rule (app.can_access_location):
--   * inventory.all_locations      → every location (owner; accountant read-only by role)
--   * inventory.retail_locations   → every RETAIL location (cashier)
--   * staff_location_access row    → that location (manager, warehouse staff, …);
--                                    a cashier's assignment counts only for retail locations
-- Enforcement:
--   * RLS on rolls / piece_stock / stock_movements / transfers filters reads.
--   * A BEFORE INSERT trigger on the (immutable) stock_movements journal rejects
--     any stock change at a location the caller cannot access — this covers every
--     stock function (receive, damage, adjust, transfer, sale, cancel).
--   * A BEFORE INSERT trigger on sales_invoice_lines enforces:
--       retail sale ⇒ retail location; wholesale sale ⇒ warehouse location,
--     unless the caller has sales.alternative_source (owner).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Locations
-- ---------------------------------------------------------------------------
alter table public.warehouses add column location_type public.location_type not null default 'warehouse';
comment on column public.warehouses.location_type is 'warehouse = wholesale stock; retail = shop stock used by the retail POS';

alter table public.business_settings
  add column replenishment_day_of_month smallint check (replenishment_day_of_month between 1 and 28);
comment on column public.business_settings.replenishment_day_of_month is
  'Optional reminder day for the monthly warehouse → retail replenishment. NULL = no reminder. Never automatic.';

-- ---------------------------------------------------------------------------
-- Permissions
-- ---------------------------------------------------------------------------
insert into public.permissions (code, description) values
  ('inventory.all_locations', 'See stock at every location'),
  ('inventory.retail_locations', 'See and sell retail shop stock (all retail locations)'),
  ('transfers.approve', 'Approve or reject stock transfers and make direct transfers'),
  ('sales.alternative_source', 'Explicitly sell from the other channel''s stock (e.g. wholesale from retail)'),
  ('costs.view', 'View purchase costs and inventory valuation');

insert into public.role_permissions (role, permission_code) values
  ('owner', 'inventory.all_locations'), ('owner', 'inventory.retail_locations'), ('owner', 'transfers.approve'),
  ('owner', 'sales.alternative_source'), ('owner', 'costs.view'),
  ('manager', 'transfers.approve'), ('manager', 'costs.view'),
  ('cashier', 'inventory.retail_locations'),
  ('accountant', 'inventory.all_locations'), ('accountant', 'costs.view');

-- Cashiers bill retail only (wholesale needs warehouse stock).
delete from public.role_permissions where role = 'cashier' and permission_code = 'sales.wholesale';

-- ---------------------------------------------------------------------------
-- Staff ↔ location assignments
-- ---------------------------------------------------------------------------
create table public.staff_location_access (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  warehouse_id uuid not null,
  granted_by uuid default auth.uid() references auth.users (id) on delete set null,
  granted_at timestamptz not null default now(),
  primary key (user_id, warehouse_id),
  foreign key (organization_id, warehouse_id) references public.warehouses (organization_id, id) on delete cascade
);
create index staff_location_access_warehouse_idx on public.staff_location_access (warehouse_id);

create or replace function app.can_access_location(p_location uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.warehouses w
    join public.profiles p on p.id = auth.uid() and p.is_active and p.organization_id = w.organization_id
    where w.id = p_location
      and (
        app.has_permission('inventory.all_locations')
        or (w.location_type = 'retail' and app.has_permission('inventory.retail_locations'))
        or exists (
          select 1 from public.staff_location_access a
          where a.user_id = p.id and a.warehouse_id = w.id
            and (p.role <> 'cashier' or w.location_type = 'retail')
        )
      )
  )
$$;
revoke all on function app.can_access_location(uuid) from public;
grant execute on function app.can_access_location(uuid) to authenticated, service_role;

alter table public.staff_location_access enable row level security;
create policy "staff read location access" on public.staff_location_access
  for select to authenticated
  using (organization_id = (select app.current_org_id())
         and (user_id = (select auth.uid()) or (select app.has_permission('users.view'))));
revoke insert, update, delete on public.staff_location_access from anon, authenticated;

-- Replaces a staff member's location assignments (owner).
create or replace function public.set_staff_locations(p_user_id uuid, p_warehouse_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_permission('users.manage');
  v_role public.app_role;
begin
  select role into v_role from public.profiles where id = p_user_id and organization_id = v_org;
  if not found then raise exception 'Staff member not found' using errcode = 'P0002'; end if;
  if exists (
    select 1 from public.warehouses w
    where w.id = any (coalesce(p_warehouse_ids, '{}')) and (w.organization_id <> v_org)
  ) or (select count(*) from public.warehouses w where w.id = any (coalesce(p_warehouse_ids, '{}')) and w.organization_id = v_org)
       <> coalesce(array_length(p_warehouse_ids, 1), 0) then
    raise exception 'Unknown location' using errcode = 'P0002';
  end if;
  if v_role = 'cashier' and exists (
    select 1 from public.warehouses w where w.id = any (p_warehouse_ids) and w.location_type = 'warehouse'
  ) then
    raise exception 'Cashiers can only be assigned to retail locations' using errcode = 'P0001';
  end if;
  delete from public.staff_location_access where user_id = p_user_id;
  insert into public.staff_location_access (organization_id, user_id, warehouse_id)
  select v_org, p_user_id, unnest(coalesce(p_warehouse_ids, '{}'));
end;
$$;
revoke all on function public.set_staff_locations(uuid, uuid[]) from public, anon;
grant execute on function public.set_staff_locations(uuid, uuid[]) to authenticated;

-- Locations the caller may access (for UI pickers).
create or replace function public.my_locations()
returns table (id uuid, code text, name text, location_type public.location_type, is_active boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select w.id, w.code, w.name, w.location_type, w.is_active
  from public.warehouses w
  where w.organization_id = app.current_org_id() and app.can_access_location(w.id)
  order by w.location_type desc, w.code
$$;
revoke all on function public.my_locations() from public, anon;
grant execute on function public.my_locations() to authenticated;

-- ---------------------------------------------------------------------------
-- Location-restricted RLS
-- ---------------------------------------------------------------------------
drop policy "members read warehouses" on public.warehouses;
create policy "permitted staff read warehouses" on public.warehouses
  for select to authenticated
  using (organization_id = (select app.current_org_id())
         and (app.can_access_location(id)
              or (select app.has_permission('warehouses.manage'))
              or (select app.has_permission('inventory.transfer'))));

drop policy "members read locations" on public.warehouse_locations;
create policy "permitted staff read locations" on public.warehouse_locations
  for select to authenticated
  using (organization_id = (select app.current_org_id())
         and (app.can_access_location(warehouse_id) or (select app.has_permission('warehouses.manage'))));

drop policy "inventory viewers read rolls" on public.rolls;
create policy "inventory viewers read rolls at permitted locations" on public.rolls
  for select to authenticated
  using (organization_id = (select app.current_org_id()) and (select app.has_permission('inventory.view'))
         and app.can_access_location(warehouse_id));

drop policy "inventory viewers read piece stock" on public.piece_stock;
create policy "inventory viewers read piece stock at permitted locations" on public.piece_stock
  for select to authenticated
  using (organization_id = (select app.current_org_id()) and (select app.has_permission('inventory.view'))
         and app.can_access_location(warehouse_id));

drop policy "inventory viewers read movements" on public.stock_movements;
create policy "inventory viewers read movements at permitted locations" on public.stock_movements
  for select to authenticated
  using (organization_id = (select app.current_org_id()) and (select app.has_permission('inventory.view'))
         and app.can_access_location(warehouse_id));

drop policy "inventory viewers read transfers" on public.stock_transfers;
create policy "inventory viewers read transfers at permitted locations" on public.stock_transfers
  for select to authenticated
  using (organization_id = (select app.current_org_id()) and (select app.has_permission('inventory.view'))
         and (app.can_access_location(from_warehouse_id) or app.can_access_location(to_warehouse_id)));

drop policy "inventory viewers read transfer items" on public.stock_transfer_items;
create policy "inventory viewers read transfer items at permitted locations" on public.stock_transfer_items
  for select to authenticated
  using (organization_id = (select app.current_org_id()) and exists (
    select 1 from public.stock_transfers t
    where t.id = stock_transfer_items.transfer_id
      and (app.can_access_location(t.from_warehouse_id) or app.can_access_location(t.to_warehouse_id))));

-- ---------------------------------------------------------------------------
-- Guards
-- ---------------------------------------------------------------------------
-- Every stock change is journalled; reject journal entries at inaccessible locations.
create or replace function app.guard_stock_movement_location()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is not null and not app.can_access_location(new.warehouse_id) then
    raise exception 'You do not have access to this stock location' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger stock_movements_location_guard before insert on public.stock_movements
  for each row execute function app.guard_stock_movement_location();

-- Retail sales from retail stock; wholesale sales from warehouse stock.
create or replace function app.guard_sale_line_channel()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_channel public.sale_channel;
  v_type public.location_type;
begin
  select channel into v_channel from public.sales_invoices where id = new.invoice_id;
  select location_type into v_type from public.warehouses where id = new.warehouse_id;
  if (v_channel = 'retail' and v_type <> 'retail') or (v_channel = 'wholesale' and v_type <> 'warehouse') then
    if auth.uid() is null or not app.has_permission('sales.alternative_source') then
      raise exception 'Line %: % sales must use % stock', new.line_no, v_channel,
        case when v_channel = 'retail' then 'retail shop' else 'warehouse' end
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
create trigger sales_invoice_lines_channel_guard before insert on public.sales_invoice_lines
  for each row execute function app.guard_sale_line_channel();

-- ---------------------------------------------------------------------------
-- Transfer workflow
-- ---------------------------------------------------------------------------
alter table public.stock_transfers
  add column status public.transfer_status not null default 'received',
  add column transfer_date date not null default ((now() at time zone 'Asia/Kolkata')::date),
  add column request_key text check (length(request_key) between 8 and 100),
  add column requested_by uuid references auth.users (id) on delete set null,
  add column requested_at timestamptz,
  add column approved_by uuid references auth.users (id) on delete set null,
  add column approved_at timestamptz,
  add column dispatched_by uuid references auth.users (id) on delete set null,
  add column dispatched_at timestamptz,
  add column received_by uuid references auth.users (id) on delete set null,
  add column received_at timestamptz,
  add column closed_by uuid references auth.users (id) on delete set null,
  add column closed_at timestamptz,
  add column close_reason text;
alter table public.stock_transfers add constraint stock_transfers_request_key_uq unique (organization_id, request_key);
create index stock_transfers_status_idx on public.stock_transfers (organization_id, status, transfer_date desc);

-- Rolls may now be in transit (dispatched, not yet received).
alter table public.rolls drop constraint rolls_status_consistent;
alter table public.rolls add constraint rolls_status_consistent check (
  (status = 'depleted' and remaining_length = 0)
  or (status = 'damaged')
  or (status in ('available', 'remnant', 'in_transit') and remaining_length > 0)
);

-- Direct (single-step) transfers require approval rights.
create or replace function app.guard_direct_transfer()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'received' and auth.uid() is not null and not app.has_permission('transfers.approve') then
    raise exception 'Direct transfers need transfer approval rights; create a transfer request instead' using errcode = '42501';
  end if;
  if new.status = 'received' then
    new.requested_by := coalesce(new.requested_by, auth.uid());
    new.requested_at := coalesce(new.requested_at, now());
    new.approved_by := coalesce(new.approved_by, auth.uid());
    new.approved_at := coalesce(new.approved_at, now());
    new.dispatched_by := coalesce(new.dispatched_by, auth.uid());
    new.dispatched_at := coalesce(new.dispatched_at, now());
    new.received_by := coalesce(new.received_by, auth.uid());
    new.received_at := coalesce(new.received_at, now());
  end if;
  return new;
end;
$$;
create trigger stock_transfers_direct_guard before insert on public.stock_transfers
  for each row execute function app.guard_direct_transfer();

-- 1. Request. p_items: [{"variant_id": uuid, "roll_id": uuid?, "quantity": number?}, …]
--    Rolls move whole; pieces move by whole quantity. Idempotent per p_request_key.
create or replace function public.request_stock_transfer(
  p_from_warehouse_id uuid,
  p_to_warehouse_id uuid,
  p_items jsonb,
  p_transfer_date date default null,
  p_notes text default null,
  p_request_key text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_permission('inventory.transfer');
  v_id uuid;
  v_item jsonb;
  v_variant uuid;
  v_roll public.rolls;
  v_qty numeric;
  v_uom public.uom_kind;
begin
  if p_request_key is not null then
    select id into v_id from public.stock_transfers where organization_id = v_org and request_key = p_request_key;
    if found then return v_id; end if; -- duplicate submission: return the existing transfer
  end if;
  if p_from_warehouse_id = p_to_warehouse_id then
    raise exception 'Source and destination must differ' using errcode = '22023';
  end if;
  if (select count(*) from public.warehouses where id in (p_from_warehouse_id, p_to_warehouse_id) and organization_id = v_org and is_active) <> 2 then
    raise exception 'Location not found or inactive' using errcode = 'P0002';
  end if;
  if not (app.can_access_location(p_from_warehouse_id) or app.can_access_location(p_to_warehouse_id)) then
    raise exception 'You do not have access to these locations' using errcode = '42501';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Add at least one item' using errcode = '22023';
  end if;

  insert into public.stock_transfers (organization_id, transfer_number, from_warehouse_id, to_warehouse_id, notes,
    status, transfer_date, request_key, requested_by, requested_at)
  values (v_org, 'TR-' || lpad(app.next_counter(v_org, 'transfer')::text, 6, '0'), p_from_warehouse_id, p_to_warehouse_id,
    nullif(btrim(p_notes), ''), 'requested', coalesce(p_transfer_date, app.today_ist()), p_request_key, auth.uid(), now())
  returning id into v_id;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_variant := (v_item ->> 'variant_id')::uuid;
    v_uom := app.variant_uom(v_variant);
    if v_uom is null or not exists (select 1 from public.product_variants where id = v_variant and organization_id = v_org) then
      raise exception 'Product variant not found' using errcode = 'P0002';
    end if;
    if nullif(v_item ->> 'roll_id', '') is not null then
      select * into v_roll from public.rolls where id = (v_item ->> 'roll_id')::uuid and organization_id = v_org;
      if not found or v_roll.variant_id <> v_variant then raise exception 'Roll not found for this product' using errcode = 'P0002'; end if;
      if v_roll.warehouse_id <> p_from_warehouse_id then
        raise exception 'Roll % is not at the source location', v_roll.roll_code using errcode = 'P0001';
      end if;
      if v_roll.status not in ('available', 'remnant') then
        raise exception 'Roll % cannot be transferred (status %)', v_roll.roll_code, v_roll.status using errcode = 'P0001';
      end if;
      if exists (select 1 from public.stock_transfer_items i join public.stock_transfers t on t.id = i.transfer_id
                 where i.roll_id = v_roll.id and t.status in ('requested', 'approved', 'dispatched') and t.id <> v_id) then
        raise exception 'Roll % is already part of an open transfer', v_roll.roll_code using errcode = 'P0001';
      end if;
      if exists (select 1 from public.stock_transfer_items where transfer_id = v_id and roll_id = v_roll.id) then
        raise exception 'Roll % is listed twice', v_roll.roll_code using errcode = '22023';
      end if;
      insert into public.stock_transfer_items (organization_id, transfer_id, variant_id, roll_id, quantity)
      values (v_org, v_id, v_variant, v_roll.id, v_roll.remaining_length);
    else
      if v_uom <> 'piece' then
        raise exception 'Meter-based items are transferred as whole rolls; choose the rolls' using errcode = '22023';
      end if;
      v_qty := (v_item ->> 'quantity')::numeric;
      if v_qty is null or v_qty <= 0 or v_qty <> trunc(v_qty) then
        raise exception 'Piece quantities must be positive whole numbers' using errcode = '22023';
      end if;
      if exists (select 1 from public.stock_transfer_items where transfer_id = v_id and variant_id = v_variant and roll_id is null) then
        raise exception 'A product is listed twice' using errcode = '22023';
      end if;
      insert into public.stock_transfer_items (organization_id, transfer_id, variant_id, quantity)
      values (v_org, v_id, v_variant, v_qty);
    end if;
  end loop;
  return v_id;
end;
$$;

-- 2. Approve / reject (transfers.approve, needs access to both locations).
create or replace function public.approve_stock_transfer(p_transfer_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_permission('transfers.approve');
  v_t public.stock_transfers;
begin
  select * into v_t from public.stock_transfers where id = p_transfer_id and organization_id = v_org for update;
  if not found then raise exception 'Transfer not found' using errcode = 'P0002'; end if;
  if not (app.can_access_location(v_t.from_warehouse_id) and app.can_access_location(v_t.to_warehouse_id)) then
    raise exception 'You do not have access to both locations' using errcode = '42501';
  end if;
  if v_t.status <> 'requested' then
    raise exception 'Only requested transfers can be approved (current: %)', v_t.status using errcode = 'P0001';
  end if;
  update public.stock_transfers set status = 'approved', approved_by = auth.uid(), approved_at = now() where id = p_transfer_id;
end;
$$;

create or replace function public.reject_stock_transfer(p_transfer_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_permission('transfers.approve');
  v_t public.stock_transfers;
begin
  if coalesce(btrim(p_reason), '') = '' then raise exception 'A reason is required' using errcode = '22023'; end if;
  select * into v_t from public.stock_transfers where id = p_transfer_id and organization_id = v_org for update;
  if not found then raise exception 'Transfer not found' using errcode = 'P0002'; end if;
  if v_t.status not in ('requested', 'approved') then
    raise exception 'Only requested or approved transfers can be rejected (current: %)', v_t.status using errcode = 'P0001';
  end if;
  update public.stock_transfers set status = 'rejected', closed_by = auth.uid(), closed_at = now(), close_reason = btrim(p_reason)
   where id = p_transfer_id;
end;
$$;

-- Cancel by the requester (or an approver) before dispatch.
create or replace function public.cancel_stock_transfer(p_transfer_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_permission('inventory.transfer');
  v_t public.stock_transfers;
begin
  if coalesce(btrim(p_reason), '') = '' then raise exception 'A reason is required' using errcode = '22023'; end if;
  select * into v_t from public.stock_transfers where id = p_transfer_id and organization_id = v_org for update;
  if not found then raise exception 'Transfer not found' using errcode = 'P0002'; end if;
  if v_t.requested_by is distinct from auth.uid() and not app.has_permission('transfers.approve') then
    raise exception 'Only the requester or an approver can cancel' using errcode = '42501';
  end if;
  if v_t.status not in ('requested', 'approved') then
    raise exception 'Only transfers not yet dispatched can be cancelled (current: %)', v_t.status using errcode = 'P0001';
  end if;
  update public.stock_transfers set status = 'cancelled', closed_by = auth.uid(), closed_at = now(), close_reason = btrim(p_reason)
   where id = p_transfer_id;
end;
$$;

-- 3. Dispatch: removes stock from the source (needs access to the source).
create or replace function public.dispatch_stock_transfer(p_transfer_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_permission('inventory.transfer');
  v_t public.stock_transfers;
  v_item record;
  v_roll public.rolls;
  v_qty integer;
begin
  select * into v_t from public.stock_transfers where id = p_transfer_id and organization_id = v_org for update;
  if not found then raise exception 'Transfer not found' using errcode = 'P0002'; end if;
  if not app.can_access_location(v_t.from_warehouse_id) then
    raise exception 'You do not have access to the source location' using errcode = '42501';
  end if;
  if v_t.status <> 'approved' then
    raise exception 'Only approved transfers can be dispatched (current: %)', v_t.status using errcode = 'P0001';
  end if;

  -- Rolls (locked in id order)
  for v_item in
    select i.id as item_id, i.roll_id from public.stock_transfer_items i
     where i.transfer_id = p_transfer_id and i.roll_id is not null order by i.roll_id
  loop
    select * into v_roll from public.rolls where id = v_item.roll_id for update;
    if v_roll.warehouse_id <> v_t.from_warehouse_id or v_roll.status not in ('available', 'remnant') then
      raise exception 'Roll % is no longer available at the source (status %)', v_roll.roll_code, v_roll.status using errcode = 'P0001';
    end if;
    update public.rolls set status = 'in_transit' where id = v_roll.id;
    update public.stock_transfer_items set quantity = v_roll.remaining_length where id = v_item.item_id;
    insert into public.stock_movements (organization_id, movement_type, variant_id, warehouse_id, roll_id,
      quantity_delta, balance_after, reference_type, reference_id, reason)
    values (v_org, 'transfer_out', v_roll.variant_id, v_t.from_warehouse_id, v_roll.id, -v_roll.remaining_length, 0,
      'stock_transfer', p_transfer_id, v_t.transfer_number);
  end loop;

  -- Pieces (locked in variant order)
  for v_item in
    select i.variant_id, i.quantity::integer as qty from public.stock_transfer_items i
     where i.transfer_id = p_transfer_id and i.roll_id is null order by i.variant_id
  loop
    select quantity into v_qty from public.piece_stock
     where variant_id = v_item.variant_id and warehouse_id = v_t.from_warehouse_id for update;
    if coalesce(v_qty, 0) < v_item.qty then
      raise exception 'Insufficient stock to dispatch (available %, requested %)', coalesce(v_qty, 0), v_item.qty using errcode = 'P0001';
    end if;
    update public.piece_stock set quantity = quantity - v_item.qty
     where variant_id = v_item.variant_id and warehouse_id = v_t.from_warehouse_id;
    insert into public.stock_movements (organization_id, movement_type, variant_id, warehouse_id,
      quantity_delta, balance_after, reference_type, reference_id, reason)
    values (v_org, 'transfer_out', v_item.variant_id, v_t.from_warehouse_id, -v_item.qty, v_qty - v_item.qty,
      'stock_transfer', p_transfer_id, v_t.transfer_number);
  end loop;

  update public.stock_transfers set status = 'dispatched', dispatched_by = auth.uid(), dispatched_at = now() where id = p_transfer_id;
end;
$$;

-- 4. Receive: adds the dispatched stock at the destination (needs access to the destination).
create or replace function public.receive_stock_transfer(p_transfer_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_permission('inventory.transfer');
  v_t public.stock_transfers;
  v_item record;
  v_roll public.rolls;
  v_qty integer;
  v_threshold numeric := app.remnant_threshold(v_org);
begin
  select * into v_t from public.stock_transfers where id = p_transfer_id and organization_id = v_org for update;
  if not found then raise exception 'Transfer not found' using errcode = 'P0002'; end if;
  if not app.can_access_location(v_t.to_warehouse_id) then
    raise exception 'You do not have access to the destination location' using errcode = '42501';
  end if;
  if v_t.status <> 'dispatched' then
    raise exception 'Only dispatched transfers can be received (current: %)', v_t.status using errcode = 'P0001';
  end if;

  for v_item in
    select i.roll_id from public.stock_transfer_items i
     where i.transfer_id = p_transfer_id and i.roll_id is not null order by i.roll_id
  loop
    select * into v_roll from public.rolls where id = v_item.roll_id for update;
    update public.rolls
       set warehouse_id = v_t.to_warehouse_id, location_id = null,
           status = app.classify_roll(remaining_length, v_threshold, 'available')
     where id = v_roll.id
    returning * into v_roll;
    insert into public.stock_movements (organization_id, movement_type, variant_id, warehouse_id, roll_id,
      quantity_delta, balance_after, reference_type, reference_id, reason)
    values (v_org, 'transfer_in', v_roll.variant_id, v_t.to_warehouse_id, v_roll.id, v_roll.remaining_length, v_roll.remaining_length,
      'stock_transfer', p_transfer_id, v_t.transfer_number);
  end loop;

  for v_item in
    select i.variant_id, i.quantity::integer as qty from public.stock_transfer_items i
     where i.transfer_id = p_transfer_id and i.roll_id is null order by i.variant_id
  loop
    insert into public.piece_stock (organization_id, variant_id, warehouse_id, quantity)
    values (v_org, v_item.variant_id, v_t.to_warehouse_id, v_item.qty)
    on conflict (variant_id, warehouse_id) do update set quantity = public.piece_stock.quantity + excluded.quantity
    returning quantity into v_qty;
    insert into public.stock_movements (organization_id, movement_type, variant_id, warehouse_id,
      quantity_delta, balance_after, reference_type, reference_id, reason)
    values (v_org, 'transfer_in', v_item.variant_id, v_t.to_warehouse_id, v_item.qty, v_qty,
      'stock_transfer', p_transfer_id, v_t.transfer_number);
  end loop;

  update public.stock_transfers set status = 'received', received_by = auth.uid(), received_at = now() where id = p_transfer_id;
end;
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.request_stock_transfer(uuid, uuid, jsonb, date, text, text)',
    'public.approve_stock_transfer(uuid)',
    'public.reject_stock_transfer(uuid, text)',
    'public.cancel_stock_transfer(uuid, text)',
    'public.dispatch_stock_transfer(uuid)',
    'public.receive_stock_transfer(uuid)'
  ]
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Views
-- ---------------------------------------------------------------------------
create view public.stock_transfer_details
with (security_invoker = true)
as
select
  t.id, t.organization_id, t.transfer_number, t.status, t.transfer_date, t.notes,
  t.from_warehouse_id, fw.name as from_name, fw.location_type as from_type,
  t.to_warehouse_id, tw.name as to_name, tw.location_type as to_type,
  t.requested_by, rp.full_name as requested_by_name, t.requested_at,
  t.approved_by, ap.full_name as approved_by_name, t.approved_at,
  t.dispatched_by, dp.full_name as dispatched_by_name, t.dispatched_at,
  t.received_by, vp.full_name as received_by_name, t.received_at,
  t.closed_by, t.closed_at, t.close_reason, t.created_at,
  (select count(*) from public.stock_transfer_items i where i.transfer_id = t.id)::integer as item_count,
  (select coalesce(sum(i.quantity), 0) from public.stock_transfer_items i where i.transfer_id = t.id and i.roll_id is not null)::numeric(14, 3) as total_meters,
  (select coalesce(sum(i.quantity), 0) from public.stock_transfer_items i where i.transfer_id = t.id and i.roll_id is null)::numeric(14, 3) as total_pieces
from public.stock_transfers t
left join public.warehouses fw on fw.id = t.from_warehouse_id
left join public.warehouses tw on tw.id = t.to_warehouse_id
left join public.profiles rp on rp.id = t.requested_by
left join public.profiles ap on ap.id = t.approved_by
left join public.profiles dp on dp.id = t.dispatched_by
left join public.profiles vp on vp.id = t.received_by;

create view public.stock_transfer_item_details
with (security_invoker = true)
as
select i.id, i.organization_id, i.transfer_id, i.variant_id, v.sku, p.name as product_name, u.kind as uom_kind,
       i.roll_id, r.roll_code, i.quantity
from public.stock_transfer_items i
join public.product_variants v on v.id = i.variant_id
join public.products p on p.id = v.product_id
join public.units u on u.id = p.unit_id
left join public.rolls r on r.id = i.roll_id;

-- Location type on the existing stock views (recreated with an extra column).
drop view public.stock_level_details;
create view public.stock_level_details
with (security_invoker = true)
as
select sl.organization_id, sl.variant_id, sl.warehouse_id, sl.uom_kind, sl.quantity, sl.roll_count,
       v.sku, p.name as product_name, w.name as warehouse_name, w.location_type
from public.stock_levels sl
join public.product_variants v on v.id = sl.variant_id
join public.products p on p.id = v.product_id
join public.warehouses w on w.id = sl.warehouse_id;

drop view public.roll_details;
create view public.roll_details
with (security_invoker = true)
as
select r.id, r.organization_id, r.roll_code, r.variant_id, v.sku, p.name as product_name,
       r.warehouse_id, w.name as warehouse_name, r.location_id, l.code as location_code,
       r.original_length, r.remaining_length, r.status, r.supplier_id, r.purchase_reference, r.received_at,
       w.location_type
from public.rolls r
join public.product_variants v on v.id = r.variant_id
join public.products p on p.id = v.product_id
join public.warehouses w on w.id = r.warehouse_id
left join public.warehouse_locations l on l.id = r.location_id;

drop view public.stock_movement_details;
create view public.stock_movement_details
with (security_invoker = true)
as
select m.id, m.organization_id, m.movement_type, m.variant_id, v.sku, p.name as product_name,
       m.warehouse_id, w.name as warehouse_name, m.roll_id, r.roll_code, m.quantity_delta, m.balance_after,
       m.reference_type, m.reference_id, m.reason, m.created_at, w.location_type, u.kind as uom_kind, m.created_by
from public.stock_movements m
join public.product_variants v on v.id = m.variant_id
join public.products p on p.id = v.product_id
join public.units u on u.id = p.unit_id
join public.warehouses w on w.id = m.warehouse_id
left join public.rolls r on r.id = m.roll_id;
