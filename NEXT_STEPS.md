# Next steps

## 1. Connect Supabase (next session)

Follow `TOMORROW_SUPABASE_SETUP.md` exactly. Expected outcome: migrations applied, types regenerated,
owner bootstrapped, roles and RLS verified, one real sale end-to-end. Report any error verbatim.

## 2. Hardening right after setup

- [ ] Run Supabase Security Advisor and Performance Advisor; fix findings with a new migration.
- [ ] Concurrency test against the real database: two sessions cutting the same roll at the same time (expect one
      success and one "only X m remaining" error).
- [ ] Decide the open business questions in `docs/BUSINESS_ASSUMPTIONS.md` (items marked **confirm**).
- [ ] Configure real GST rates, HSN codes, discount limits and remnant threshold.
- [ ] Add a Content-Security-Policy header in `netlify.toml` once the Supabase URL is known.

## 3. Next development phases

| Phase | Scope |
| --- | --- |
| 5b UPI dynamic QR | Choose a gateway that offers dynamic QR plus signed webhooks. Edge Functions: `upi-create-intent` (server creates the order and returns the QR payload), `upi-webhook` (verifies the signature, then `confirm_gateway_payment`). Realtime subscription in the POS to show "paid" only after the webhook. |
| 6 Purchases | Purchase orders, goods receipt into rolls (`receive_roll` with supplier and PO reference), purchase bills, supplier ledger and payments. |
| 7 Analytics | Sales by day/category/channel, stock ageing, remnants, receivables ageing, margin (needs costs from purchases). |
| 8 Hardening | Audit log, credit/debit notes and returns, payment reversal (bounced cheque), e-invoice readiness, backups, performance (route code-splitting: the App chunk is 640 kB), Playwright-style E2E against a staging project. |

## 4. Known small gaps (from tonight's build)

- Warehouse locations: in the schema but no UI or API to create them yet.
- No "fetch single roll" API, so the roll label is a dialog rather than a URL.
- Invoice summaries don't include the interest rate, so the credit pages call `getInvoice` per open credit invoice.
- Unique-constraint errors say "duplicate" without naming the field.
- HSN codes cannot be deactivated (no active flag).
- Bulk discount rules can't be linked to a specific product from the UI (category or tier only).
- The POS records the payment in a second call after the invoice. If that call fails, the invoice stays unpaid
  and the cashier is told to record the payment from Payments (safe, but two steps).
