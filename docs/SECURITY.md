# Security

## Principles

1. **The browser is untrusted.** Every rule that matters (permissions, prices, discounts, GST, stock,
   credit limits, payment confirmation) is enforced in PostgreSQL through RLS policies and
   `SECURITY DEFINER` functions. UI permission checks only hide controls.
2. **Least privilege.** Five roles with a fixed permission matrix (`role_permissions`). Each user has one
   role in one organization.
3. **No secrets in the frontend.** Only the Supabase URL and the *publishable/anon* key are in the bundle.
   The service-role key is for Edge Functions only (Supabase secrets).
4. **No unverified money.** Non-cash payments stay `pending_verification` until verified against
   evidence. Gateway confirmation is reserved for the service role (a future webhook). There is no mocked or
   client-side confirmation.

## Roles

| Permission area | Owner | Manager | Cashier | Warehouse staff | Accountant |
| --- | :-: | :-: | :-: | :-: | :-: |
| Settings change / staff management | ✔ | – | – | – | – |
| Settings view | ✔ | ✔ | – | – | ✔ |
| Catalogue edit / prices | ✔ | ✔ | – | – | – |
| Billing (retail, wholesale, negotiate) | ✔ | ✔ | ✔ | – | – |
| Approve below-minimum price | ✔ | ✔ | – | – | – |
| Cancel invoices | ✔ | ✔ | – | – | – |
| Receive / adjust / transfer stock | ✔ | ✔ | – | ✔ | – |
| Record cash receipts | ✔ | ✔ | ✔ | – | ✔ |
| Verify non-cash payments | ✔ | ✔ | – | – | ✔ |
| Credit terms, post interest | ✔ | ✔ | – | – | ✔ |

Source of truth: migration 0002 and `src/domain/permissions.ts`. A test fails if the two differ.

## Database controls

- RLS is enabled on **every** `public` table (a test asserts this). Policies scope rows to
  `app.current_org_id()` and check `app.has_permission()`.
- `anon` has no access to business data (tested).
- Writes to stock, invoices, payments, allocations and the ledger are revoked from `authenticated`.
  Only the audited functions write them.
- Users can update only their own `full_name`/`phone` (column privileges). Roles change only through
  `update_staff_member` (owner), which protects the last active owner.
- `bootstrap_organization` works only while no organization exists.
- Credit-term changes on customers require `credit.manage` (trigger).
- All `SECURITY DEFINER` functions use `set search_path = ''` and fully-qualified names. EXECUTE is revoked from
  `public`/`anon`.
- Append-only journals; invoices are cancelled, not deleted.

## Frontend controls

- Environment is validated at startup (`src/config/env.ts`); the app refuses to start without config.
- The **development preview** (PGlite + sample data, no real authentication) loads only when
  `import.meta.env.DEV` is true **and** `VITE_DEV_PREVIEW=true`. In production builds `DEV` is the
  constant `false`, so the preview code is eliminated (verified by searching the build output). A banner is shown on every
  preview page.
- Netlify headers: `X-Frame-Options: DENY`, `nosniff`, strict referrer policy, restricted permissions
  policy. The page has `noindex`.

## Recommended Supabase settings (setup day)

- Disable public sign-ups after creating the owner.
- Enable leaked-password protection; minimum length ≥ 10; consider MFA for the owner.
- Run Supabase **Security Advisor** after `db push`.
- Enable Point-in-Time Recovery / backups before real data (paid plans). At minimum, schedule
  `supabase db dump` exports.

## Known gaps / to do

- No audit log of who changed master data (planned, Phase 8).
- Gateway webhook Edge Function not written yet; `confirm_gateway_payment` is ready for it.
- Payment reversal (refund / bounced cheque after confirmation) is not implemented yet. Cancelling an
  invoice that has allocated payments is refused.
- No rate limiting beyond Supabase defaults.
- No Content-Security-Policy header yet (needs the final Supabase URL; add it before production).
