-- =============================================================================
-- 0016: wholesale financial information is hidden from cashiers (owner decision,
--       2026-12-09). Enforced in PostgreSQL (RLS + function guards), not the UI.
--
--  * New permission finance.view_wholesale — see wholesale invoices, their lines,
--    payments and allocations, wholesale customers, their agreed prices, ledgers
--    and balances. Granted to owner, manager (bills wholesale) and accountant.
--  * Cashiers lose credit.view (customer ledgers, dues, interest).
--  * Row filters for callers WITHOUT finance.view_wholesale:
--      sales_invoices / lines        → retail-channel invoices only
--      payments / allocations        → only those for retail invoices / retail customers
--      customer_ledger_entries       → retail customers only
--      customers (read and write)    → customer_type = 'retail' only
--      customer_prices               → retail customers only
--    Views (invoice_balances, customer_balances, payment_details,
--    allocation_details) are security_invoker, so the same filters apply.
--  * record_payment refuses wholesale invoices / customers for such callers.
--  * create_sales_invoice v4 rejects a wholesale customer id for such callers before
--    any check that could disclose credit, outstanding or GST details, hides amounts in
--    credit errors from them, and lets only the creator replay an idempotency key.
--    A trigger on sales_invoices repeats the customer check (defence in depth).
--  * Helper functions return true only for the caller's own organisation's retail rows,
--    so they cannot be used to probe other rows or organisations.
--
-- Organization isolation is unchanged (every policy keeps organization_id =
-- app.current_org_id()). Nothing is deleted except the cashier's credit.view grant.
-- =============================================================================

insert into public.permissions (code, description) values
  ('finance.view_wholesale', 'See wholesale invoices, payments, customer balances, credit and agreed prices')
on conflict (code) do nothing;

insert into public.role_permissions (role, permission_code) values
  ('owner', 'finance.view_wholesale'), ('manager', 'finance.view_wholesale'), ('accountant', 'finance.view_wholesale')
on conflict do nothing;

delete from public.role_permissions where role = 'cashier' and permission_code = 'credit.view';

-- Helpers (SECURITY DEFINER so they can classify rows the caller may not see).
create or replace function app.invoice_is_retail(p_invoice_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.sales_invoices
                 where id = p_invoice_id and organization_id = app.current_org_id() and channel = 'retail')
$$;

create or replace function app.customer_is_retail(p_customer_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.customers
                 where id = p_customer_id and organization_id = app.current_org_id() and customer_type = 'retail')
$$;
revoke all on function app.invoice_is_retail(uuid) from public;
revoke all on function app.customer_is_retail(uuid) from public;
grant execute on function app.invoice_is_retail(uuid) to authenticated, service_role;
grant execute on function app.customer_is_retail(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Invoices and lines
-- ---------------------------------------------------------------------------
drop policy "sales viewers read invoices" on public.sales_invoices;
create policy "sales viewers read invoices" on public.sales_invoices
  for select to authenticated
  using (organization_id = (select app.current_org_id())
         and ((select app.has_permission('sales.view')) or (select app.has_permission('credit.view')))
         and (channel = 'retail' or (select app.has_permission('finance.view_wholesale'))));

drop policy "sales viewers read invoice lines" on public.sales_invoice_lines;
create policy "sales viewers read invoice lines" on public.sales_invoice_lines
  for select to authenticated
  using (organization_id = (select app.current_org_id())
         and ((select app.has_permission('sales.view')) or (select app.has_permission('credit.view')))
         and ((select app.has_permission('finance.view_wholesale')) or app.invoice_is_retail(invoice_id)));

-- ---------------------------------------------------------------------------
-- Payments and allocations
-- ---------------------------------------------------------------------------
drop policy "payment viewers read payments" on public.payments;
create policy "payment viewers read payments" on public.payments
  for select to authenticated
  using (organization_id = (select app.current_org_id())
         and ((select app.has_permission('payments.record')) or (select app.has_permission('credit.view')))
         and ((select app.has_permission('finance.view_wholesale'))
              or (invoice_id is not null and app.invoice_is_retail(invoice_id))
              or (invoice_id is null and customer_id is not null and app.customer_is_retail(customer_id))));

drop policy "payment viewers read allocations" on public.payment_allocations;
create policy "payment viewers read allocations" on public.payment_allocations
  for select to authenticated
  using (organization_id = (select app.current_org_id())
         and ((select app.has_permission('payments.record')) or (select app.has_permission('credit.view')))
         and ((select app.has_permission('finance.view_wholesale')) or app.invoice_is_retail(invoice_id)));

drop policy "credit viewers read ledger" on public.customer_ledger_entries;
create policy "credit viewers read ledger" on public.customer_ledger_entries
  for select to authenticated
  using (organization_id = (select app.current_org_id()) and (select app.has_permission('credit.view'))
         and ((select app.has_permission('finance.view_wholesale')) or app.customer_is_retail(customer_id)));

-- ---------------------------------------------------------------------------
-- Customers and their agreed prices
-- ---------------------------------------------------------------------------
drop policy "customer viewers read customers" on public.customers;
create policy "customer viewers read customers" on public.customers
  for select to authenticated
  using (organization_id = (select app.current_org_id()) and (select app.has_permission('customers.view'))
         and (customer_type = 'retail' or (select app.has_permission('finance.view_wholesale'))));

drop policy "customer managers insert customers" on public.customers;
create policy "customer managers insert customers" on public.customers
  for insert to authenticated
  with check (organization_id = (select app.current_org_id()) and (select app.has_permission('customers.manage'))
              and (customer_type = 'retail' or (select app.has_permission('finance.view_wholesale'))));

drop policy "customer managers update customers" on public.customers;
create policy "customer managers update customers" on public.customers
  for update to authenticated
  using (organization_id = (select app.current_org_id()) and (select app.has_permission('customers.manage'))
         and (customer_type = 'retail' or (select app.has_permission('finance.view_wholesale'))))
  with check (organization_id = (select app.current_org_id())
              and (customer_type = 'retail' or (select app.has_permission('finance.view_wholesale'))));

drop policy "customer viewers read customer prices" on public.customer_prices;
create policy "customer viewers read customer prices" on public.customer_prices
  for select to authenticated
  using (organization_id = (select app.current_org_id()) and (select app.has_permission('customers.view'))
         and ((select app.has_permission('finance.view_wholesale')) or app.customer_is_retail(customer_id)));

-- ---------------------------------------------------------------------------
-- Function guards (SECURITY DEFINER functions bypass RLS, so check explicitly)
-- ---------------------------------------------------------------------------
-- Billing a wholesale customer needs finance.view_wholesale (cashiers bill retail customers / walk-ins).
create or replace function app.guard_invoice_customer_visibility()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.customer_id is not null and auth.uid() is not null
     and not app.customer_is_retail(new.customer_id) and not app.has_permission('finance.view_wholesale') then
    raise exception 'Customer not found or inactive' using errcode = 'P0002';
  end if;
  return new;
end;
$$;
create trigger sales_invoices_customer_visibility before insert on public.sales_invoices
  for each row execute function app.guard_invoice_customer_visibility();

-- record_payment: same as migration 0007, plus the wholesale guard.
create or replace function public.record_payment(
  p_method public.payment_method,
  p_amount numeric,
  p_customer_id uuid default null,
  p_invoice_id uuid default null,
  p_reference text default null,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_permission('payments.record');
  v_customer uuid := p_customer_id;
  v_inv public.sales_invoices;
  v_id uuid;
begin
  if p_amount is null or p_amount <= 0 then
    raise exception 'Amount must be greater than zero' using errcode = '22023';
  end if;
  if p_invoice_id is not null then
    select * into v_inv from public.sales_invoices where id = p_invoice_id and organization_id = v_org;
    if not found or (v_inv.channel = 'wholesale' and not app.has_permission('finance.view_wholesale')) then
      raise exception 'Invoice not found' using errcode = 'P0002';
    end if;
    if v_inv.status <> 'issued' then raise exception 'Invoice is cancelled' using errcode = 'P0001'; end if;
    if v_customer is not null and v_inv.customer_id is distinct from v_customer then
      raise exception 'Invoice belongs to a different customer' using errcode = 'P0001';
    end if;
    v_customer := v_inv.customer_id;
  end if;
  if v_customer is not null and (
       not exists (select 1 from public.customers where id = v_customer and organization_id = v_org)
       or (not app.customer_is_retail(v_customer) and not app.has_permission('finance.view_wholesale'))) then
    raise exception 'Customer not found' using errcode = 'P0002';
  end if;
  if v_customer is null and p_invoice_id is null then
    raise exception 'A customer or invoice is required' using errcode = '22023';
  end if;

  insert into public.payments (organization_id, customer_id, invoice_id, method, amount, payment_date, status, reference, evidence,
    notes, verified_by, verified_at)
  values (v_org, v_customer, p_invoice_id, p_method, round(p_amount, 2), app.today_ist(),
    case when p_method = 'cash' then 'confirmed'::public.payment_status else 'pending_verification'::public.payment_status end,
    nullif(btrim(p_reference), ''),
    case when p_method = 'cash' then 'cashier_attested'::public.payment_evidence end,
    nullif(btrim(p_notes), ''),
    case when p_method = 'cash' then auth.uid() end,
    case when p_method = 'cash' then now() end)
  returning id into v_id;

  if p_method = 'cash' then
    perform app.apply_confirmed_payment(v_id);
  end if;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- create_sales_invoice v4 — identical to v3 (migration 0015) except:
--   * a wholesale customer id is rejected for callers without finance.view_wholesale
--     with the same message as a non-existent customer, before any credit / GSTIN /
--     place-of-supply check could reveal anything about it;
--   * credit-limit and overdue errors show amounts only to finance staff (the
--     outstanding total can include wholesale invoices);
--   * an idempotency key can only be replayed by the user who created that invoice;
--     other callers get a neutral message (no channel, customer or amount).
-- GST, pricing, stock locking, atomicity and idempotency are otherwise unchanged.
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
  -- Callers without finance.view_wholesale (cashiers) must not learn anything about wholesale customers.
  v_fin boolean := app.has_permission('finance.view_wholesale');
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
      -- Only the user who created that invoice may replay its key. The message never reveals
      -- anything about someone else's invoice (channel, customer or amounts).
      if v_existing.created_by is distinct from v_uid or v_existing.channel <> v_channel then
        raise exception 'This bill reference has already been used; start a new bill' using errcode = '22023';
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
    -- A wholesale customer is reported exactly like a missing one to callers without
    -- finance.view_wholesale, BEFORE any credit, GSTIN or place-of-supply check can reveal details.
    if not found or (v_customer.customer_type <> 'retail' and not v_fin) then
      raise exception 'Customer not found or inactive' using errcode = 'P0002';
    end if;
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
      if v_fin then
        raise exception 'Credit limit exceeded (outstanding %, this bill %, limit %)', v_outstanding, v_grand, v_customer.credit_limit
          using errcode = 'P0001';
      end if;
      -- The outstanding total may include wholesale invoices: never show amounts to non-finance staff.
      raise exception 'Credit is not available for this customer; ask the owner or accountant' using errcode = 'P0001';
    end if;
    if s.block_credit_when_overdue and exists (
      select 1 from public.sales_invoices i
       where i.customer_id = v_customer.id and i.status = 'issued' and i.is_credit_sale
         and i.due_date < v_today and app.invoice_outstanding(i.id) > 0
    ) then
      if v_fin then
        raise exception 'Customer has overdue invoices; credit is blocked' using errcode = 'P0001';
      end if;
      raise exception 'Credit is not available for this customer; ask the owner or accountant' using errcode = 'P0001';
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
