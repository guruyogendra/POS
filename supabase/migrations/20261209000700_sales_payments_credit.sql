-- =============================================================================
-- 0007: sales invoices, payments (evidence-based confirmation), payment
--       allocations, customer ledger, overdue interest.
--
-- Security model:
--  * The browser never writes these tables directly. All writes go through
--    SECURITY DEFINER functions that check permissions and RE-COMPUTE every
--    amount server-side (same rounding rules as src/domain/*.ts).
--  * A payment is only "confirmed" with evidence:
--      cash          → cashier_attested (cashier counted the cash)
--      upi / card    → gateway_webhook (service role only, from an Edge Function
--                      after verifying the gateway signature) or bank evidence
--                      verified by a user with payments.verify
--      bank / cheque → bank_statement / cheque_cleared, verified by payments.verify
--    There is no client-side or mocked confirmation path.
-- =============================================================================

create table public.sales_invoices (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  store_id uuid,
  invoice_number text not null,
  invoice_date date not null,
  financial_year text not null,
  channel public.sale_channel not null,
  status public.invoice_status not null default 'issued',
  customer_id uuid,
  -- Snapshot of buyer details at the time of sale (invoices must not change later)
  customer_name text not null,
  customer_gstin text,
  customer_phone text,
  billing_address text,
  seller_state_code text not null check (seller_state_code ~ '^[0-9]{2}$'),
  place_of_supply_state_code text not null check (place_of_supply_state_code ~ '^[0-9]{2}$'),
  supply_type public.supply_type not null,
  prices_include_tax boolean not null,
  gross_amount numeric(14, 2) not null check (gross_amount >= 0),
  discount_amount numeric(14, 2) not null check (discount_amount >= 0),
  taxable_amount numeric(14, 2) not null check (taxable_amount >= 0),
  cgst_amount numeric(14, 2) not null default 0 check (cgst_amount >= 0),
  sgst_amount numeric(14, 2) not null default 0 check (sgst_amount >= 0),
  igst_amount numeric(14, 2) not null default 0 check (igst_amount >= 0),
  round_off numeric(14, 2) not null default 0 check (round_off > -1 and round_off < 1),
  grand_total numeric(14, 2) not null check (grand_total >= 0),
  -- Credit terms (captured at sale time)
  is_credit_sale boolean not null default false,
  credit_days integer check (credit_days >= 0),
  due_date date,
  interest_rate numeric(5, 2) check (interest_rate between 0 and 100),
  notes text check (length(notes) <= 2000),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  cancelled_at timestamptz,
  cancelled_by uuid references auth.users (id) on delete set null,
  cancel_reason text,
  unique (organization_id, invoice_number),
  unique (organization_id, id),
  foreign key (organization_id, store_id) references public.stores (organization_id, id),
  foreign key (organization_id, customer_id) references public.customers (organization_id, id),
  check (grand_total = taxable_amount + cgst_amount + sgst_amount + igst_amount + round_off),
  check (supply_type = 'intra_state' or (cgst_amount = 0 and sgst_amount = 0)),
  check (supply_type = 'inter_state' or igst_amount = 0),
  check (not is_credit_sale or (customer_id is not null and due_date is not null and interest_rate is not null)),
  check ((status = 'cancelled') = (cancelled_at is not null))
);
create index sales_invoices_customer_idx on public.sales_invoices (customer_id, invoice_date);
create index sales_invoices_date_idx on public.sales_invoices (organization_id, invoice_date desc);
create index sales_invoices_due_idx on public.sales_invoices (organization_id, due_date) where is_credit_sale and status = 'issued';

create table public.sales_invoice_lines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  invoice_id uuid not null,
  line_no smallint not null check (line_no > 0),
  variant_id uuid not null,
  warehouse_id uuid not null,
  roll_id uuid,
  description text not null,
  hsn_code text,
  uom_kind public.uom_kind not null,
  quantity numeric(12, 3) not null check (quantity > 0),
  list_price numeric(14, 2) not null check (list_price >= 0),
  unit_price numeric(14, 2) not null check (unit_price >= 0),
  price_source public.price_source not null,
  discount_percent numeric(5, 2) not null default 0 check (discount_percent between 0 and 100),
  discount_amount numeric(14, 2) not null default 0 check (discount_amount >= 0),
  gross_amount numeric(14, 2) not null check (gross_amount >= 0),
  line_discount numeric(14, 2) not null check (line_discount >= 0),
  bill_discount_share numeric(14, 2) not null default 0 check (bill_discount_share >= 0),
  taxable_value numeric(14, 2) not null check (taxable_value >= 0),
  gst_rate numeric(5, 2) not null check (gst_rate between 0 and 100),
  cgst_amount numeric(14, 2) not null default 0,
  sgst_amount numeric(14, 2) not null default 0,
  igst_amount numeric(14, 2) not null default 0,
  line_total numeric(14, 2) not null,
  below_minimum_approved_by uuid references auth.users (id) on delete set null,
  unique (invoice_id, line_no),
  foreign key (organization_id, invoice_id) references public.sales_invoices (organization_id, id),
  foreign key (organization_id, variant_id) references public.product_variants (organization_id, id),
  foreign key (organization_id, warehouse_id) references public.warehouses (organization_id, id),
  foreign key (organization_id, roll_id) references public.rolls (organization_id, id),
  check (uom_kind = 'piece' or roll_id is not null),
  check (uom_kind = 'meter' or (roll_id is null and quantity = trunc(quantity)))
);
create index sales_invoice_lines_invoice_idx on public.sales_invoice_lines (invoice_id);
create index sales_invoice_lines_variant_idx on public.sales_invoice_lines (variant_id);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  customer_id uuid,
  invoice_id uuid,
  method public.payment_method not null,
  amount numeric(14, 2) not null check (amount > 0),
  payment_date date not null,
  status public.payment_status not null default 'pending_verification',
  reference text check (length(reference) <= 120),
  evidence public.payment_evidence,
  gateway_payload jsonb,
  notes text check (length(notes) <= 1000),
  recorded_by uuid default auth.uid() references auth.users (id) on delete set null,
  recorded_at timestamptz not null default now(),
  verified_by uuid references auth.users (id) on delete set null,
  verified_at timestamptz,
  rejection_reason text,
  unique (organization_id, id),
  foreign key (organization_id, customer_id) references public.customers (organization_id, id),
  foreign key (organization_id, invoice_id) references public.sales_invoices (organization_id, id),
  check (customer_id is not null or invoice_id is not null),
  check (status <> 'confirmed' or (evidence is not null and verified_at is not null)),
  check (evidence is distinct from 'cashier_attested' or method = 'cash'),
  check (evidence is distinct from 'gateway_webhook' or method in ('upi', 'card'))
);
create index payments_customer_idx on public.payments (customer_id, payment_date);
create index payments_invoice_idx on public.payments (invoice_id);
create index payments_pending_idx on public.payments (organization_id) where status = 'pending_verification';

create table public.payment_allocations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  payment_id uuid not null,
  invoice_id uuid not null,
  amount numeric(14, 2) not null check (amount > 0),
  allocated_by uuid default auth.uid() references auth.users (id) on delete set null,
  allocated_at timestamptz not null default now(),
  unique (payment_id, invoice_id),
  foreign key (organization_id, payment_id) references public.payments (organization_id, id),
  foreign key (organization_id, invoice_id) references public.sales_invoices (organization_id, id)
);
create index payment_allocations_invoice_idx on public.payment_allocations (invoice_id);

-- Customer ledger: append-only. Balance = Σ debit − Σ credit (positive = customer owes).
create table public.customer_ledger_entries (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations (id) on delete restrict,
  customer_id uuid not null,
  entry_date date not null,
  entry_type public.ledger_entry_type not null,
  debit numeric(14, 2) not null default 0 check (debit >= 0),
  credit numeric(14, 2) not null default 0 check (credit >= 0),
  invoice_id uuid,
  payment_id uuid,
  description text not null,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (organization_id, customer_id) references public.customers (organization_id, id),
  foreign key (organization_id, invoice_id) references public.sales_invoices (organization_id, id),
  foreign key (organization_id, payment_id) references public.payments (organization_id, id),
  check ((debit > 0 and credit = 0) or (credit > 0 and debit = 0))
);
create index customer_ledger_customer_idx on public.customer_ledger_entries (customer_id, entry_date, id);
create index customer_ledger_invoice_idx on public.customer_ledger_entries (invoice_id) where invoice_id is not null;
create trigger customer_ledger_append_only before update or delete on public.customer_ledger_entries
  for each row execute function app.prevent_mutation();

-- Allocations must never exceed the payment or the invoice total.
create or replace function app.check_allocation_limits()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select coalesce(sum(amount), 0) from public.payment_allocations where payment_id = new.payment_id)
     > (select amount from public.payments where id = new.payment_id) then
    raise exception 'Allocations exceed the payment amount' using errcode = '23514';
  end if;
  if (select coalesce(sum(amount), 0) from public.payment_allocations where invoice_id = new.invoice_id)
     > (select grand_total from public.sales_invoices where id = new.invoice_id) then
    raise exception 'Allocations exceed the invoice total' using errcode = '23514';
  end if;
  if (select status from public.payments where id = new.payment_id) <> 'confirmed' then
    raise exception 'Only confirmed payments can be allocated' using errcode = '23514';
  end if;
  return new;
end;
$$;
create constraint trigger payment_allocations_limits after insert or update on public.payment_allocations
  deferrable initially immediate
  for each row execute function app.check_allocation_limits();

-- ---------------------------------------------------------------------------
-- Views (RLS of the underlying tables applies: security_invoker)
-- ---------------------------------------------------------------------------
create view public.invoice_balances
with (security_invoker = true)
as
select
  i.id as invoice_id,
  i.organization_id,
  i.customer_id,
  i.invoice_number,
  i.invoice_date,
  i.due_date,
  i.is_credit_sale,
  i.status,
  i.grand_total,
  coalesce(a.paid, 0)::numeric(14, 2) as amount_paid,
  (case when i.status = 'cancelled' then 0 else i.grand_total - coalesce(a.paid, 0) end)::numeric(14, 2) as outstanding
from public.sales_invoices i
left join (
  select invoice_id, sum(amount) as paid from public.payment_allocations group by invoice_id
) a on a.invoice_id = i.id;

create view public.customer_balances
with (security_invoker = true)
as
select
  c.id as customer_id,
  c.organization_id,
  c.name,
  coalesce(sum(l.debit), 0)::numeric(14, 2) as total_debit,
  coalesce(sum(l.credit), 0)::numeric(14, 2) as total_credit,
  (coalesce(sum(l.debit), 0) - coalesce(sum(l.credit), 0))::numeric(14, 2) as balance
from public.customers c
left join public.customer_ledger_entries l on l.customer_id = c.id
group by c.id, c.organization_id, c.name;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function app.today_ist()
returns date
language sql
stable
set search_path = ''
as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

create or replace function app.invoice_outstanding(p_invoice_id uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select case when i.status = 'cancelled' then 0
              else i.grand_total - coalesce((select sum(a.amount) from public.payment_allocations a where a.invoice_id = i.id), 0) end
  from public.sales_invoices i where i.id = p_invoice_id
$$;
revoke all on function app.invoice_outstanding(uuid) from public;

-- Allocates the unallocated part of a CONFIRMED payment: first to its own
-- invoice (if any), then to the customer's open credit invoices, oldest due first.
-- Also posts the ledger credit. Called only from other SECURITY DEFINER functions.
create or replace function app.apply_confirmed_payment(p_payment_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pay public.payments;
  v_remaining numeric(14, 2);
  v_inv record;
  v_out numeric(14, 2);
  v_amt numeric(14, 2);
begin
  select * into v_pay from public.payments where id = p_payment_id for update;
  if v_pay.status <> 'confirmed' then
    raise exception 'Payment is not confirmed' using errcode = 'P0001';
  end if;
  v_remaining := v_pay.amount - coalesce((select sum(amount) from public.payment_allocations where payment_id = p_payment_id), 0);

  for v_inv in
    select i.id
      from public.sales_invoices i
     where i.organization_id = v_pay.organization_id
       and i.status = 'issued'
       and (i.id = v_pay.invoice_id or (v_pay.customer_id is not null and i.customer_id = v_pay.customer_id))
     order by (i.id = v_pay.invoice_id) desc nulls last, i.due_date nulls first, i.invoice_date, i.id
     for update
  loop
    exit when v_remaining <= 0;
    v_out := app.invoice_outstanding(v_inv.id);
    continue when v_out <= 0;
    v_amt := least(v_out, v_remaining);
    insert into public.payment_allocations (organization_id, payment_id, invoice_id, amount)
    values (v_pay.organization_id, v_pay.id, v_inv.id, v_amt)
    on conflict (payment_id, invoice_id) do update set amount = public.payment_allocations.amount + excluded.amount;
    v_remaining := v_remaining - v_amt;
  end loop;

  if v_pay.customer_id is not null
     and not exists (select 1 from public.customer_ledger_entries where payment_id = v_pay.id and entry_type = 'payment') then
    insert into public.customer_ledger_entries (organization_id, customer_id, entry_date, entry_type, credit, payment_id, invoice_id, description)
    values (v_pay.organization_id, v_pay.customer_id, v_pay.payment_date, 'payment', v_pay.amount, v_pay.id, v_pay.invoice_id,
            'Payment received (' || v_pay.method::text || coalesce(', ref ' || v_pay.reference, '') || ')');
  end if;
end;
$$;
revoke all on function app.apply_confirmed_payment(uuid) from public;

-- ---------------------------------------------------------------------------
-- create_sales_invoice(payload)
-- payload = {
--   "channel": "retail" | "wholesale",
--   "store_id": uuid | null,
--   "customer_id": uuid | null,
--   "customer_name": text (walk-in only),
--   "place_of_supply_state_code": "NN" | null  (defaults to customer, then seller state),
--   "is_credit_sale": bool,
--   "bill_discount": numeric,
--   "notes": text,
--   "lines": [{ "variant_id", "warehouse_id", "roll_id"?, "quantity",
--               "negotiated_price"?, "discount_percent"?, "discount_amount"? }]
-- }
-- Returns the new invoice id. Everything happens in one transaction.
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
  v_seller_state text;
  v_pos text;
  v_supply public.supply_type;
  v_line jsonb;
  v_no integer := 0;
  v_info record;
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

  select * into s from public.business_settings where organization_id = v_org;
  if not found then
    raise exception 'Business settings are missing' using errcode = 'P0001';
  end if;
  v_threshold := s.remnant_threshold_meters;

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
  if v_is_credit and not v_has_customer then
    raise exception 'A customer is required for credit sales' using errcode = '22023';
  end if;
  if v_is_credit and not v_customer.credit_allowed then
    raise exception 'Credit is not enabled for this customer' using errcode = 'P0001';
  end if;

  v_pos := coalesce(nullif(p_payload ->> 'place_of_supply_state_code', ''), case when v_has_customer then v_customer.state_code end, v_seller_state);
  if v_pos !~ '^[0-9]{2}$' then
    raise exception 'Invalid place of supply state code' using errcode = '22023';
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
           h.code as hsn, t.rate as gst_rate, p.tax_rate_id
      into v_info
      from public.product_variants v
      join public.products p on p.id = v.product_id
      join public.units u on u.id = p.unit_id
      left join public.hsn_codes h on h.id = p.hsn_code_id
      left join public.tax_rates t on t.id = p.tax_rate_id
     where v.id = (v_line ->> 'variant_id')::uuid and v.organization_id = v_org;
    if not found then raise exception 'Line %: product variant not found', v_no using errcode = 'P0002'; end if;
    if not v_info.active then raise exception 'Line %: % is inactive', v_no, v_info.sku using errcode = 'P0001'; end if;
    if v_info.tax_rate_id is null then
      raise exception 'Line %: no GST rate is configured for %', v_no, v_info.product_name using errcode = 'P0001';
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
      v_list, v_unit, v_source, v_pct, v_amt, v_gross, v_ldisc, v_gross - v_ldisc, v_info.gst_rate, v_approved);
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

  -- GST per line ---------------------------------------------------------------
  if s.prices_include_tax then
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
    customer_name, customer_gstin, customer_phone, billing_address,
    seller_state_code, place_of_supply_state_code, supply_type, prices_include_tax,
    gross_amount, discount_amount, taxable_amount, cgst_amount, sgst_amount, igst_amount, round_off, grand_total,
    is_credit_sale, credit_days, due_date, interest_rate, notes
  )
  select v_org, v_store, v_number, v_today, v_fy, v_channel, case when v_has_customer then v_customer.id end,
    case when v_has_customer then v_customer.name else coalesce(nullif(btrim(p_payload ->> 'customer_name'), ''), 'Walk-in customer') end,
    case when v_has_customer then v_customer.gstin end,
    case when v_has_customer then v_customer.phone end,
    case when v_has_customer then concat_ws(', ', v_customer.address_line1, v_customer.address_line2, v_customer.city, v_customer.state_name, v_customer.pincode) end,
    v_seller_state, v_pos, v_supply, s.prices_include_tax,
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

-- ---------------------------------------------------------------------------
-- Payments
-- ---------------------------------------------------------------------------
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
    if not found then raise exception 'Invoice not found' using errcode = 'P0002'; end if;
    if v_inv.status <> 'issued' then raise exception 'Invoice is cancelled' using errcode = 'P0001'; end if;
    if v_customer is not null and v_inv.customer_id is distinct from v_customer then
      raise exception 'Invoice belongs to a different customer' using errcode = 'P0001';
    end if;
    v_customer := v_inv.customer_id;
  end if;
  if v_customer is not null and not exists (select 1 from public.customers where id = v_customer and organization_id = v_org) then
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

-- Manual verification of a non-cash payment against bank/cheque/card evidence.
create or replace function public.verify_payment(p_payment_id uuid, p_evidence public.payment_evidence, p_reference text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_permission('payments.verify');
  v_pay public.payments;
begin
  if p_evidence in ('cashier_attested', 'gateway_webhook') then
    raise exception 'Evidence type % cannot be used for manual verification', p_evidence using errcode = '22023';
  end if;
  if coalesce(btrim(p_reference), '') = '' then
    raise exception 'An evidence reference (bank/UTR/cheque number) is required' using errcode = '22023';
  end if;
  select * into v_pay from public.payments where id = p_payment_id and organization_id = v_org for update;
  if not found then raise exception 'Payment not found' using errcode = 'P0002'; end if;
  if v_pay.status <> 'pending_verification' then
    raise exception 'Payment is already %', v_pay.status using errcode = 'P0001';
  end if;
  update public.payments
     set status = 'confirmed', evidence = p_evidence, reference = btrim(p_reference),
         verified_by = auth.uid(), verified_at = now()
   where id = p_payment_id;
  perform app.apply_confirmed_payment(p_payment_id);
end;
$$;

create or replace function public.reject_payment(p_payment_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_permission('payments.verify');
begin
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'A reason is required' using errcode = '22023';
  end if;
  update public.payments
     set status = 'rejected', rejection_reason = btrim(p_reason), verified_by = auth.uid(), verified_at = now()
   where id = p_payment_id and organization_id = v_org and status = 'pending_verification';
  if not found then raise exception 'Pending payment not found' using errcode = 'P0002'; end if;
end;
$$;

-- Called ONLY by a server-side Edge Function (service role) after it has
-- verified the payment gateway's signature / status. Not executable by users.
create or replace function public.confirm_gateway_payment(p_payment_id uuid, p_gateway_reference text, p_amount numeric, p_payload jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pay public.payments;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only the payment webhook may confirm gateway payments' using errcode = '42501';
  end if;
  select * into v_pay from public.payments where id = p_payment_id for update;
  if not found then raise exception 'Payment not found' using errcode = 'P0002'; end if;
  if v_pay.status <> 'pending_verification' then
    return; -- idempotent: webhooks may be delivered more than once
  end if;
  if v_pay.method not in ('upi', 'card') then
    raise exception 'Not a gateway payment' using errcode = 'P0001';
  end if;
  if round(p_amount, 2) <> v_pay.amount then
    raise exception 'Gateway amount % does not match expected %', p_amount, v_pay.amount using errcode = 'P0001';
  end if;
  update public.payments
     set status = 'confirmed', evidence = 'gateway_webhook', reference = p_gateway_reference,
         gateway_payload = p_payload, verified_at = now()
   where id = p_payment_id;
  perform app.apply_confirmed_payment(p_payment_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Overdue interest (mirrors computeOverdueInterest in src/domain/credit.ts)
-- Simple interest, Actual/365, from due date + grace days, on unpaid principal;
-- payments reduce principal from their payment date.
-- ---------------------------------------------------------------------------
create or replace function app.invoice_interest(p_invoice_id uuid, p_as_of date)
returns numeric
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_inv public.sales_invoices;
  v_grace integer;
  v_start date;
  v_principal numeric(14, 2);
  v_cursor date;
  v_weighted numeric := 0;
  p record;
begin
  select * into v_inv from public.sales_invoices where id = p_invoice_id;
  if not found or not v_inv.is_credit_sale or v_inv.status <> 'issued' or v_inv.interest_rate = 0 then
    return 0;
  end if;
  select interest_grace_days into v_grace from public.business_settings where organization_id = v_inv.organization_id;
  v_start := v_inv.due_date + coalesce(v_grace, 0);
  if p_as_of <= v_start then return 0; end if;

  v_principal := v_inv.grand_total - coalesce((
    select sum(a.amount) from public.payment_allocations a join public.payments pay on pay.id = a.payment_id
     where a.invoice_id = p_invoice_id and pay.payment_date <= v_start), 0);
  v_principal := greatest(v_principal, 0);
  v_cursor := v_start;

  for p in
    select pay.payment_date as d, sum(a.amount) as amt
      from public.payment_allocations a join public.payments pay on pay.id = a.payment_id
     where a.invoice_id = p_invoice_id and pay.payment_date > v_start and pay.payment_date <= p_as_of
     group by pay.payment_date
     order by pay.payment_date
  loop
    if p.d > v_cursor and v_principal > 0 then
      v_weighted := v_weighted + v_principal * (p.d - v_cursor);
    end if;
    v_cursor := greatest(v_cursor, p.d);
    v_principal := greatest(0, v_principal - p.amt);
  end loop;
  if p_as_of > v_cursor and v_principal > 0 then
    v_weighted := v_weighted + v_principal * (p_as_of - v_cursor);
  end if;

  return round(v_weighted * v_inv.interest_rate / 100 / 365, 2);
end;
$$;
revoke all on function app.invoice_interest(uuid, date) from public;

create or replace function public.calculate_invoice_interest(p_invoice_id uuid, p_as_of date default null)
returns table (invoice_id uuid, as_of date, interest_accrued numeric, interest_posted numeric, interest_unposted numeric,
               outstanding numeric, days_overdue integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_permission('credit.view');
  v_inv public.sales_invoices;
  v_as_of date := coalesce(p_as_of, app.today_ist());
begin
  select * into v_inv from public.sales_invoices i where i.id = p_invoice_id and i.organization_id = v_org;
  if not found then raise exception 'Invoice not found' using errcode = 'P0002'; end if;
  invoice_id := v_inv.id;
  as_of := v_as_of;
  interest_accrued := app.invoice_interest(v_inv.id, v_as_of);
  interest_posted := coalesce((select sum(l.debit) - sum(l.credit) from public.customer_ledger_entries l
                               where l.invoice_id = v_inv.id and l.entry_type = 'interest'), 0);
  interest_unposted := greatest(interest_accrued - interest_posted, 0);
  outstanding := app.invoice_outstanding(v_inv.id);
  days_overdue := case when v_inv.due_date is null then 0 else greatest(v_as_of - v_inv.due_date, 0) end;
  return next;
end;
$$;

-- Posts accrued-but-unposted interest to the customer ledger (idempotent per date).
create or replace function public.post_invoice_interest(p_invoice_id uuid, p_as_of date default null)
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_permission('credit.manage');
  v_inv public.sales_invoices;
  v_as_of date := coalesce(p_as_of, app.today_ist());
  v_accrued numeric(14, 2);
  v_posted numeric(14, 2);
  v_delta numeric(14, 2);
begin
  if v_as_of > app.today_ist() then
    raise exception 'Cannot post interest for a future date' using errcode = '22023';
  end if;
  select * into v_inv from public.sales_invoices where id = p_invoice_id and organization_id = v_org for update;
  if not found then raise exception 'Invoice not found' using errcode = 'P0002'; end if;
  v_accrued := app.invoice_interest(p_invoice_id, v_as_of);
  v_posted := coalesce((select sum(debit) - sum(credit) from public.customer_ledger_entries
                        where invoice_id = p_invoice_id and entry_type = 'interest'), 0);
  v_delta := v_accrued - v_posted;
  if v_delta <= 0 then return 0; end if;
  insert into public.customer_ledger_entries (organization_id, customer_id, entry_date, entry_type, debit, invoice_id, description)
  values (v_org, v_inv.customer_id, v_as_of, 'interest', v_delta, p_invoice_id,
          'Overdue interest on ' || v_inv.invoice_number || ' to ' || to_char(v_as_of, 'DD-Mon-YYYY')
          || ' @ ' || v_inv.interest_rate || '% p.a.');
  return v_delta;
end;
$$;

-- ---------------------------------------------------------------------------
-- Cancellation: restores stock and reverses the ledger. Not allowed once
-- payments have been allocated (reverse those first).
-- ---------------------------------------------------------------------------
create or replace function public.cancel_sales_invoice(p_invoice_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_permission('sales.cancel');
  v_inv public.sales_invoices;
  v_threshold numeric;
  r record;
  v_roll public.rolls;
  v_qty integer;
  v_net_ledger numeric(14, 2);
begin
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'A reason is required' using errcode = '22023';
  end if;
  select * into v_inv from public.sales_invoices where id = p_invoice_id and organization_id = v_org for update;
  if not found then raise exception 'Invoice not found' using errcode = 'P0002'; end if;
  if v_inv.status = 'cancelled' then raise exception 'Invoice is already cancelled' using errcode = 'P0001'; end if;
  if exists (select 1 from public.payment_allocations where invoice_id = p_invoice_id) then
    raise exception 'Invoice has payments allocated; reverse them before cancelling' using errcode = 'P0001';
  end if;
  v_threshold := app.remnant_threshold(v_org);

  for r in
    select roll_id, variant_id, warehouse_id, sum(quantity) as qty from public.sales_invoice_lines
     where invoice_id = p_invoice_id and roll_id is not null
     group by roll_id, variant_id, warehouse_id order by roll_id
  loop
    select * into v_roll from public.rolls where id = r.roll_id for update;
    update public.rolls
       set remaining_length = remaining_length + r.qty,
           status = app.classify_roll(remaining_length + r.qty, v_threshold, case when status = 'depleted' then 'available'::public.roll_status else status end)
     where id = r.roll_id
    returning * into v_roll;
    insert into public.stock_movements (organization_id, movement_type, variant_id, warehouse_id, roll_id,
      quantity_delta, balance_after, reference_type, reference_id, reason)
    values (v_org, 'sale_cancel', r.variant_id, v_roll.warehouse_id, r.roll_id, r.qty, v_roll.remaining_length,
      'sales_invoice', p_invoice_id, btrim(p_reason));
  end loop;

  for r in
    select variant_id, warehouse_id, sum(quantity)::integer as qty from public.sales_invoice_lines
     where invoice_id = p_invoice_id and roll_id is null
     group by variant_id, warehouse_id order by variant_id, warehouse_id
  loop
    insert into public.piece_stock (organization_id, variant_id, warehouse_id, quantity)
    values (v_org, r.variant_id, r.warehouse_id, r.qty)
    on conflict (variant_id, warehouse_id) do update set quantity = public.piece_stock.quantity + excluded.quantity
    returning quantity into v_qty;
    insert into public.stock_movements (organization_id, movement_type, variant_id, warehouse_id,
      quantity_delta, balance_after, reference_type, reference_id, reason)
    values (v_org, 'sale_cancel', r.variant_id, r.warehouse_id, r.qty, v_qty, 'sales_invoice', p_invoice_id, btrim(p_reason));
  end loop;

  if v_inv.customer_id is not null then
    select coalesce(sum(debit) - sum(credit), 0) into v_net_ledger
      from public.customer_ledger_entries where invoice_id = p_invoice_id and entry_type in ('invoice', 'interest');
    if v_net_ledger > 0 then
      insert into public.customer_ledger_entries (organization_id, customer_id, entry_date, entry_type, credit, invoice_id, description)
      values (v_org, v_inv.customer_id, app.today_ist(), 'adjustment', v_net_ledger, p_invoice_id,
              'Invoice ' || v_inv.invoice_number || ' cancelled: ' || btrim(p_reason));
    end if;
  end if;

  update public.sales_invoices
     set status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = btrim(p_reason)
   where id = p_invoice_id;
end;
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.create_sales_invoice(jsonb)',
    'public.record_payment(public.payment_method, numeric, uuid, uuid, text, text)',
    'public.verify_payment(uuid, public.payment_evidence, text)',
    'public.reject_payment(uuid, text)',
    'public.calculate_invoice_interest(uuid, date)',
    'public.post_invoice_interest(uuid, date)',
    'public.cancel_sales_invoice(uuid, text)'
  ]
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
revoke all on function public.confirm_gateway_payment(uuid, text, numeric, jsonb) from public, anon, authenticated;
grant execute on function public.confirm_gateway_payment(uuid, text, numeric, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- RLS: read-only to permitted members; all writes through functions above.
-- ---------------------------------------------------------------------------
alter table public.sales_invoices enable row level security;
alter table public.sales_invoice_lines enable row level security;
alter table public.payments enable row level security;
alter table public.payment_allocations enable row level security;
alter table public.customer_ledger_entries enable row level security;

create policy "sales viewers read invoices" on public.sales_invoices
  for select to authenticated
  using (organization_id = (select app.current_org_id())
         and ((select app.has_permission('sales.view')) or (select app.has_permission('credit.view'))));
create policy "sales viewers read invoice lines" on public.sales_invoice_lines
  for select to authenticated
  using (organization_id = (select app.current_org_id())
         and ((select app.has_permission('sales.view')) or (select app.has_permission('credit.view'))));
create policy "payment viewers read payments" on public.payments
  for select to authenticated
  using (organization_id = (select app.current_org_id())
         and ((select app.has_permission('payments.record')) or (select app.has_permission('credit.view'))));
create policy "payment viewers read allocations" on public.payment_allocations
  for select to authenticated
  using (organization_id = (select app.current_org_id())
         and ((select app.has_permission('payments.record')) or (select app.has_permission('credit.view'))));
create policy "credit viewers read ledger" on public.customer_ledger_entries
  for select to authenticated
  using (organization_id = (select app.current_org_id()) and (select app.has_permission('credit.view')));

revoke insert, update, delete on public.sales_invoices, public.sales_invoice_lines, public.payments,
  public.payment_allocations, public.customer_ledger_entries from anon, authenticated;
