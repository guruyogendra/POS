-- =============================================================================
-- 0017: POS payments — UPI configuration, dynamic UPI QR payment requests, cash
--       tendered / change, duplicate-safe references, no over-payment.
--
-- Payment truth model (unchanged): a payment counts towards an invoice only when
-- CONFIRMED. Cash is confirmed when recorded (cashier-attested). UPI is PENDING until
-- an authorised user verifies it with the bank UTR (payments.verify) or a verified
-- payment-gateway webhook confirms it (service role only). A QR code is only a
-- request: generating it, or a cashier noting "customer says paid", never confirms it.
--
--  * business_settings: upi_enabled, upi_vpa, upi_payee_name,
--    upi_merchant_business_name, upi_merchant_phone (owner-editable via the existing
--    settings.manage update policy; readable by members — a UPI ID is printed on QRs).
--  * payment_requests: one row per QR attempt (exact server-computed amount, unique
--    transaction reference "tr"). Refreshing supersedes the active attempt.
--  * payments: cash_tendered / change_returned (change is not revenue), payment_request_id,
--    client_request_id (idempotent POS payments); a UPI UTR / gateway transaction id can
--    be used only once.
--  * Functions: record_cash_payment, create_upi_payment_request, cancel_upi_payment_request,
--    record_upi_payment (pending), verify_payment (UTR rules + no over-allocation),
--    record_payment (no payment above the invoice balance).
-- No business data is inserted; no UPI ID is stored by this migration.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- UPI configuration
-- ---------------------------------------------------------------------------
alter table public.business_settings
  add column upi_enabled boolean not null default false,
  add column upi_vpa text check (upi_vpa ~ '^[A-Za-z0-9][A-Za-z0-9._-]{1,255}@[A-Za-z][A-Za-z0-9.-]{1,63}$'),
  add column upi_payee_name text check (upi_payee_name ~ '^[A-Za-z0-9 .&''-]{1,50}$' and length(btrim(upi_payee_name)) > 0),
  add column upi_merchant_business_name text check (length(btrim(upi_merchant_business_name)) between 1 and 120),
  add column upi_merchant_phone text check (upi_merchant_phone ~ '^[0-9+() -]{6,20}$');
alter table public.business_settings
  add constraint business_settings_upi_complete check (not upi_enabled or (upi_vpa is not null and upi_payee_name is not null));
comment on column public.business_settings.upi_vpa is
  'Merchant UPI ID (VPA) for dynamic QR codes. Format-checked only; this does not prove the account belongs to the business.';

-- ---------------------------------------------------------------------------
-- Helpers: URL encoding, UPI link, amount still open for new payments
-- ---------------------------------------------------------------------------
create or replace function app.url_encode(p text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  b bytea := convert_to(coalesce(p, ''), 'UTF8');
  r text := '';
  c integer;
  i integer;
begin
  for i in 0 .. length(b) - 1 loop
    c := get_byte(b, i);
    if (c between 48 and 57) or (c between 65 and 90) or (c between 97 and 122) or c in (45, 46, 95, 126) then
      r := r || chr(c);
    else
      r := r || '%' || upper(lpad(to_hex(c), 2, '0'));
    end if;
  end loop;
  return r;
end;
$$;

-- Same output as buildUpiUri in src/domain/upi.ts (tested for byte equality).
create or replace function app.upi_uri(p_vpa text, p_payee text, p_amount numeric, p_note text, p_ref text)
returns text
language sql
immutable
set search_path = ''
as $$
  select 'upi://pay?pa=' || btrim(p_vpa)
      || '&pn=' || app.url_encode(btrim(p_payee))
      || '&am=' || to_char(p_amount, 'FM9999999990.00')
      || '&cu=INR'
      || '&tn=' || app.url_encode(left(btrim(p_note), 80))
      || '&tr=' || p_ref
$$;

-- Amount still open for NEW payments: grand total − confirmed allocations − pending payments.
create or replace function app.invoice_open_amount(p_invoice_id uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(app.invoice_outstanding(p_invoice_id)
         - coalesce((select sum(p.amount) from public.payments p
                      where p.invoice_id = p_invoice_id and p.status = 'pending_verification'), 0), 0)::numeric(14, 2)
$$;
-- Used only inside SECURITY DEFINER functions: no direct execution (it would reveal any invoice's balance).
revoke all on function app.invoice_open_amount(uuid) from public, anon, authenticated;

-- Loads an invoice the caller may take payments for (same visibility rule as RLS: a
-- wholesale invoice is "not found" for callers without finance.view_wholesale).
create or replace function app.payable_invoice(p_org uuid, p_invoice_id uuid)
returns public.sales_invoices
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inv public.sales_invoices;
begin
  select * into v_inv from public.sales_invoices where id = p_invoice_id and organization_id = p_org for update;
  if not found or (v_inv.channel = 'wholesale' and not app.has_permission('finance.view_wholesale')) then
    raise exception 'Invoice not found' using errcode = 'P0002';
  end if;
  if v_inv.status <> 'issued' then
    raise exception 'Invoice is cancelled' using errcode = 'P0001';
  end if;
  return v_inv;
end;
$$;
revoke all on function app.payable_invoice(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Payment requests (one per dynamic QR attempt)
-- ---------------------------------------------------------------------------
create table public.payment_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  invoice_id uuid not null,
  method public.payment_method not null default 'upi' check (method = 'upi'),
  amount numeric(14, 2) not null check (amount > 0),
  currency text not null default 'INR' check (currency = 'INR'),
  transaction_ref text not null check (transaction_ref ~ '^[A-Z0-9]{8,35}$'),
  payee_vpa text not null,
  payee_name text not null,
  note text not null,
  upi_uri text not null,
  status text not null default 'active' check (status in ('active', 'superseded', 'cancelled', 'payment_recorded')),
  payment_id uuid,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  unique (organization_id, transaction_ref),
  unique (organization_id, id),
  foreign key (organization_id, invoice_id) references public.sales_invoices (organization_id, id),
  foreign key (organization_id, payment_id) references public.payments (organization_id, id),
  check ((status = 'payment_recorded') = (payment_id is not null)),
  check ((status = 'active') = (closed_at is null))
);
create unique index payment_requests_one_active_uq on public.payment_requests (invoice_id) where status = 'active';
create index payment_requests_invoice_idx on public.payment_requests (invoice_id, created_at desc);

alter table public.payment_requests enable row level security;
create policy "payment staff read payment requests" on public.payment_requests
  for select to authenticated
  using (organization_id = (select app.current_org_id())
         and ((select app.has_permission('payments.record')) or (select app.has_permission('payments.verify'))
              or (select app.has_permission('credit.view')))
         and ((select app.has_permission('finance.view_wholesale')) or app.invoice_is_retail(invoice_id)));
revoke insert, update, delete, truncate on public.payment_requests from anon, authenticated;
revoke all on public.payment_requests from anon;

-- ---------------------------------------------------------------------------
-- Payments: cash tendered / change, request link, idempotency, unique references
-- ---------------------------------------------------------------------------
alter table public.payments
  add column cash_tendered numeric(14, 2),
  add column change_returned numeric(14, 2) generated always as (cash_tendered - amount) stored,
  add column payment_request_id uuid,
  add column client_request_id text check (client_request_id ~ '^[A-Za-z0-9_-]{8,100}$');
alter table public.payments
  add constraint payments_cash_tendered_valid check (cash_tendered is null or (method = 'cash' and cash_tendered >= amount)),
  add constraint payments_request_fk foreign key (organization_id, payment_request_id) references public.payment_requests (organization_id, id),
  add constraint payments_client_request_uq unique (organization_id, client_request_id);
comment on column public.payments.change_returned is 'Change handed back to the customer (cash only). Not revenue: only amount is applied to invoices.';
-- A UPI UTR / RRN or a gateway transaction id may back only one live payment.
create unique index payments_upi_reference_uq on public.payments (organization_id, upper(reference))
  where method = 'upi' and status <> 'rejected' and reference is not null;
create unique index payments_gateway_reference_uq on public.payments (organization_id, reference)
  where evidence = 'gateway_webhook';
create unique index payments_request_uq on public.payments (payment_request_id) where payment_request_id is not null;

-- ---------------------------------------------------------------------------
-- Cash at the POS (confirmed immediately; idempotent; never above the amount due)
-- ---------------------------------------------------------------------------
create or replace function public.record_cash_payment(p_invoice_id uuid, p_amount numeric, p_cash_tendered numeric, p_client_request_id text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_permission('payments.record');
  v_inv public.sales_invoices;
  v_existing public.payments;
  v_open numeric(14, 2);
  v_id uuid;
begin
  if p_client_request_id is null or p_client_request_id !~ '^[A-Za-z0-9_-]{8,100}$' then
    raise exception 'A payment reference key is required' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_org::text || ':pay:' || p_client_request_id, 0));
  select * into v_existing from public.payments where organization_id = v_org and client_request_id = p_client_request_id;
  if found then
    if v_existing.recorded_by is distinct from auth.uid() or v_existing.invoice_id is distinct from p_invoice_id then
      raise exception 'This payment reference has already been used' using errcode = '22023';
    end if;
    return v_existing.id; -- same request replayed: no second payment
  end if;

  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    raise exception 'Amount must be greater than zero with at most 2 decimals' using errcode = '22023';
  end if;
  if p_cash_tendered is null or p_cash_tendered <> round(p_cash_tendered, 2) then
    raise exception 'Cash received must be an amount with at most 2 decimals' using errcode = '22023';
  end if;
  if p_cash_tendered < p_amount then
    raise exception 'Cash received is less than the amount being paid' using errcode = '22023';
  end if;
  v_inv := app.payable_invoice(v_org, p_invoice_id);
  v_open := app.invoice_open_amount(v_inv.id);
  if p_amount > v_open then
    raise exception 'Amount exceeds the balance due (%)', v_open using errcode = 'P0001';
  end if;

  insert into public.payments (organization_id, customer_id, invoice_id, method, amount, payment_date, status, evidence,
    verified_by, verified_at, cash_tendered, client_request_id)
  values (v_org, v_inv.customer_id, v_inv.id, 'cash', p_amount, app.today_ist(), 'confirmed', 'cashier_attested',
    auth.uid(), now(), p_cash_tendered, p_client_request_id)
  returning id into v_id;
  perform app.apply_confirmed_payment(v_id);
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Dynamic UPI QR: create (or reuse) the attempt for the exact open amount
-- ---------------------------------------------------------------------------
create or replace function public.create_upi_payment_request(p_invoice_id uuid, p_replace boolean default false)
returns public.payment_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_permission('payments.record');
  s public.business_settings;
  v_inv public.sales_invoices;
  v_open numeric(14, 2);
  v_req public.payment_requests;
  v_ref text;
  v_note text;
begin
  select * into s from public.business_settings where organization_id = v_org;
  if not coalesce(s.upi_enabled, false) or s.upi_vpa is null or s.upi_payee_name is null then
    raise exception 'UPI payments are not set up: the owner must enter and enable the UPI ID in Settings' using errcode = 'P0001';
  end if;
  v_inv := app.payable_invoice(v_org, p_invoice_id); -- row lock serialises attempts per invoice
  v_open := app.invoice_open_amount(v_inv.id);

  select * into v_req from public.payment_requests where invoice_id = v_inv.id and status = 'active';
  if found then
    if not coalesce(p_replace, false) and v_req.amount = v_open and v_req.payee_vpa = s.upi_vpa and v_req.payee_name = s.upi_payee_name then
      return v_req; -- the same QR is still valid: no duplicate attempt
    end if;
    update public.payment_requests set status = 'superseded', closed_at = now() where id = v_req.id;
  end if;
  if v_open <= 0 then
    raise exception 'Nothing is due on this invoice (pending payments are awaiting verification)' using errcode = 'P0001';
  end if;

  v_ref := 'GP' || to_char(app.today_ist(), 'YYMMDD') || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 14));
  v_note := 'Invoice ' || v_inv.invoice_number;
  insert into public.payment_requests (organization_id, invoice_id, amount, transaction_ref, payee_vpa, payee_name, note, upi_uri)
  values (v_org, v_inv.id, v_open, v_ref, s.upi_vpa, s.upi_payee_name, v_note,
          app.upi_uri(s.upi_vpa, s.upi_payee_name, v_open, v_note, v_ref))
  returning * into v_req;
  return v_req;
end;
$$;

create or replace function public.cancel_upi_payment_request(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_permission('payments.record');
  v_req public.payment_requests;
begin
  select * into v_req from public.payment_requests where id = p_request_id and organization_id = v_org for update;
  if not found or (not app.has_permission('finance.view_wholesale') and not app.invoice_is_retail(v_req.invoice_id)) then
    raise exception 'Payment request not found' using errcode = 'P0002';
  end if;
  if v_req.status = 'active' then
    update public.payment_requests set status = 'cancelled', closed_at = now() where id = p_request_id;
  end if;
end;
$$;

-- "Customer says they paid": records a PENDING UPI payment for the attempt's exact amount.
-- It does not count as paid until verified (UTR) or gateway-confirmed. Idempotent per attempt.
create or replace function public.record_upi_payment(p_request_id uuid, p_utr text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_permission('payments.record');
  v_req public.payment_requests;
  v_inv public.sales_invoices;
  v_utr text := nullif(upper(btrim(p_utr)), '');
  v_id uuid;
begin
  select * into v_req from public.payment_requests where id = p_request_id and organization_id = v_org for update;
  if not found or (not app.has_permission('finance.view_wholesale') and not app.invoice_is_retail(v_req.invoice_id)) then
    raise exception 'Payment request not found' using errcode = 'P0002';
  end if;
  if v_req.status = 'payment_recorded' then
    return v_req.payment_id;
  end if;
  if v_req.status <> 'active' then
    raise exception 'This QR is no longer active; use the current QR' using errcode = 'P0001';
  end if;
  if v_utr is not null and v_utr !~ '^[A-Z0-9]{12,35}$' then
    raise exception 'UTR / UPI reference must be 12–35 letters or digits' using errcode = '22023';
  end if;
  if v_utr is not null and exists (select 1 from public.payments where organization_id = v_org and method = 'upi'
                                    and status <> 'rejected' and upper(reference) = v_utr) then
    raise exception 'This UTR is already recorded for another payment' using errcode = 'P0001';
  end if;
  v_inv := app.payable_invoice(v_org, v_req.invoice_id);
  if v_req.amount > app.invoice_open_amount(v_inv.id) then
    raise exception 'The amount due has changed; generate a new QR' using errcode = 'P0001';
  end if;

  insert into public.payments (organization_id, customer_id, invoice_id, method, amount, payment_date, status, reference,
    payment_request_id, notes)
  values (v_org, v_inv.customer_id, v_inv.id, 'upi', v_req.amount, app.today_ist(), 'pending_verification', v_utr,
    v_req.id, 'UPI QR ' || v_req.transaction_ref)
  returning id into v_id;
  update public.payment_requests set status = 'payment_recorded', payment_id = v_id, closed_at = now() where id = v_req.id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- verify_payment: same as 0007 plus UPI UTR rules and no over-allocation
-- ---------------------------------------------------------------------------
create or replace function public.verify_payment(p_payment_id uuid, p_evidence public.payment_evidence, p_reference text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_permission('payments.verify');
  v_pay public.payments;
  v_ref text := btrim(coalesce(p_reference, ''));
begin
  if p_evidence in ('cashier_attested', 'gateway_webhook') then
    raise exception 'Evidence type % cannot be used for manual verification', p_evidence using errcode = '22023';
  end if;
  if v_ref = '' then
    raise exception 'An evidence reference (bank/UTR/cheque number) is required' using errcode = '22023';
  end if;
  select * into v_pay from public.payments where id = p_payment_id and organization_id = v_org for update;
  if not found or (v_pay.invoice_id is not null and not app.has_permission('finance.view_wholesale')
                   and not app.invoice_is_retail(v_pay.invoice_id)) then
    raise exception 'Payment not found' using errcode = 'P0002';
  end if;
  if v_pay.status <> 'pending_verification' then
    raise exception 'Payment is already %', v_pay.status using errcode = 'P0001';
  end if;
  if v_pay.method = 'upi' then
    v_ref := upper(v_ref);
    if v_ref !~ '^[A-Z0-9]{12,35}$' then
      raise exception 'Enter the UPI transaction reference (UTR/RRN, 12–35 letters or digits) from the bank statement' using errcode = '22023';
    end if;
    if exists (select 1 from public.payments where organization_id = v_org and id <> v_pay.id and method = 'upi'
                and status <> 'rejected' and upper(reference) = v_ref) then
      raise exception 'This UTR is already recorded for another payment' using errcode = 'P0001';
    end if;
  end if;
  if v_pay.invoice_id is not null and v_pay.amount > app.invoice_outstanding(v_pay.invoice_id) then
    raise exception 'This payment is more than the balance due on the invoice; reject it and record the correct amount'
      using errcode = 'P0001';
  end if;
  update public.payments
     set status = 'confirmed', evidence = p_evidence, reference = v_ref,
         verified_by = auth.uid(), verified_at = now()
   where id = p_payment_id;
  perform app.apply_confirmed_payment(p_payment_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- record_payment: same as 0016 plus "not above the invoice balance" for invoice payments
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
    select * into v_inv from public.sales_invoices where id = p_invoice_id and organization_id = v_org for update;
    if not found or (v_inv.channel = 'wholesale' and not app.has_permission('finance.view_wholesale')) then
      raise exception 'Invoice not found' using errcode = 'P0002';
    end if;
    if v_inv.status <> 'issued' then raise exception 'Invoice is cancelled' using errcode = 'P0001'; end if;
    if v_customer is not null and v_inv.customer_id is distinct from v_customer then
      raise exception 'Invoice belongs to a different customer' using errcode = 'P0001';
    end if;
    if round(p_amount, 2) > app.invoice_open_amount(v_inv.id) then
      raise exception 'Amount exceeds the balance due (%)', app.invoice_open_amount(v_inv.id) using errcode = 'P0001';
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
  if p_method = 'upi' and nullif(btrim(p_reference), '') is not null and exists (
       select 1 from public.payments where organization_id = v_org and method = 'upi' and status <> 'rejected'
          and upper(reference) = upper(btrim(p_reference))) then
    raise exception 'This UTR is already recorded for another payment' using errcode = 'P0001';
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

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.record_cash_payment(uuid, numeric, numeric, text)',
    'public.create_upi_payment_request(uuid, boolean)',
    'public.cancel_upi_payment_request(uuid)',
    'public.record_upi_payment(uuid, text)'
  ]
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- payment_details: + new columns and the QR transaction reference
-- ---------------------------------------------------------------------------
drop view public.payment_details;
create view public.payment_details
with (security_invoker = true)
as
select
  pay.*,
  c.name as customer_name,
  i.invoice_number,
  r.transaction_ref as upi_transaction_ref
from public.payments pay
left join public.customers c on c.id = pay.customer_id
left join public.sales_invoices i on i.id = pay.invoice_id
left join public.payment_requests r on r.id = pay.payment_request_id;
