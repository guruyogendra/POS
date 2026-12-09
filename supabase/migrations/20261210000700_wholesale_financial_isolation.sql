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
--  * record_payment refuses wholesale invoices / customers for such callers, and a
--    trigger stops them billing a wholesale customer through the API.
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
  select exists (select 1 from public.sales_invoices where id = p_invoice_id and channel = 'retail')
$$;

create or replace function app.customer_is_retail(p_customer_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.customers where id = p_customer_id and customer_type = 'retail')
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
