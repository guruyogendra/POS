-- =============================================================================
-- 0018: owner decisions of 2026-12-11
--
--  1. Exact paise billing: invoice round-off is OFF by default, and OFF for the
--     existing business. Invoice totals keep their paise (₹450.75 stays ₹450.75);
--     the UPI QR and every payment use that exact total. GST is still calculated
--     per line and rounded to the paisa exactly as before (no tax rule changes).
--     The owner can still see the setting in Settings → Invoices.
--
--  2. Only the OWNER and the ACCOUNTANT can manually verify or reject UPI payments.
--     New permission payments.verify_upi (owner, accountant). verify_payment and
--     reject_payment require it for UPI payments, in addition to payments.verify.
--     Managers keep payments.verify for cheque / bank / card payments and all their
--     other permissions; nothing else is removed. Gateway confirmation (service role
--     only) is unchanged. Verifier and time are recorded as before; a UTR can still
--     be used only once (migration 0017).
--
-- No payment, invoice or product rows are changed.
-- =============================================================================

-- 1. Exact paise -------------------------------------------------------------------
alter table public.business_settings alter column round_off_invoice_total set default false;
update public.business_settings set round_off_invoice_total = false where round_off_invoice_total;
comment on column public.business_settings.round_off_invoice_total is
  'Round the invoice total to the nearest rupee. OFF by owner decision (2026-12-11): totals, UPI QR and payments keep exact paise.';

-- 2. UPI verification: owner and accountant only ------------------------------------
insert into public.permissions (code, description) values
  ('payments.verify_upi', 'Manually verify or reject UPI payments (bank UTR) — owner and accountant only')
on conflict (code) do nothing;
insert into public.role_permissions (role, permission_code) values
  ('owner', 'payments.verify_upi'), ('accountant', 'payments.verify_upi')
on conflict do nothing;

-- verify_payment: identical to migration 0017 plus the UPI verifier check.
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
  if v_pay.method = 'upi' and not app.has_permission('payments.verify_upi') then
    raise exception 'Permission denied: only the owner or the accountant can verify UPI payments' using errcode = '42501';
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

-- reject_payment: as in migration 0007, plus wholesale visibility and the UPI verifier check.
create or replace function public.reject_payment(p_payment_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_permission('payments.verify');
  v_pay public.payments;
begin
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'A reason is required' using errcode = '22023';
  end if;
  select * into v_pay from public.payments
   where id = p_payment_id and organization_id = v_org and status = 'pending_verification' for update;
  if not found or (v_pay.invoice_id is not null and not app.has_permission('finance.view_wholesale')
                   and not app.invoice_is_retail(v_pay.invoice_id)) then
    raise exception 'Pending payment not found' using errcode = 'P0002';
  end if;
  if v_pay.method = 'upi' and not app.has_permission('payments.verify_upi') then
    raise exception 'Permission denied: only the owner or the accountant can reject UPI payments' using errcode = '42501';
  end if;
  update public.payments
     set status = 'rejected', rejection_reason = btrim(p_reason), verified_by = auth.uid(), verified_at = now()
   where id = p_payment_id;
end;
$$;
