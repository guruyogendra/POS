# Post-migration audit: hosted Supabase

- **Project:** guru-prasad-textiles-dev (ref `uuopskkxvygtxievogev`), PostgreSQL **17.12**
- **Date:** 2026-12-09
- **Method:** Supabase CLI against the linked project. Every SQL inspection used `supabase db query --remote --read-only`,
  and API behaviour was probed with the **publishable** key only. No database object or row was created, changed or
  deleted. No credentials are reproduced in this report.

## Summary

| # | Check | Result |
| - | --- | --- |
| 1–2 | `supabase migration list --remote`: all 9 migrations recorded | ✅ PASS: local = remote for `20261209000100` … `000900` |
| 3–4 | Expected objects exist | ✅ PASS: 33 tables, 10 views, 23 public functions (22 ours + 1 Supabase platform), 22 `app` helpers, 15 enums, 20 triggers |
| 5 | RLS enabled on protected tables | ✅ PASS: 33/33 tables have RLS enabled (0 without) |
| 6 | Policies / unsafe public access | ✅ PASS with **2 findings** (F1 sign-ups open, F2 anon default grants) |
| 7 | Foreign keys, constraints, indexes | ✅ PASS: 92 FKs, 126 CHECK, 34 UNIQUE, 96 indexes. ℹ️ performance note (F5) |
| 8 | Organization isolation | ✅ Structurally verified; ⚠️ live multi-user test **pending** (no users exist yet) |
| 9 | `npm run db:types` (official generator) | ✅ PASS (one small adapter type fix needed, see below) |
| 10 | type-check / lint / tests / build | ✅ PASS: 0 errors / 0 problems / **181/181** / built |

**Ready for the owner account?** Yes, **after fixing F1 (disable public sign-ups) first.** F2–F5 are
defence-in-depth or performance items.

## Details

### 1–2. Migration history

```
local 20261209000100 = remote 20261209000100   … through …   local 20261209000900 = remote 20261209000900
```

(The CLI notes it skips `supabase/migrations/README.md`, which is expected.)

### 3–4. Object inventory

| Object | Count | Expected |
| --- | --- | --- |
| Tables (public) | 33 | 33 ✅ |
| Views (public) | 10 | 10 ✅ (all `security_invoker=true`) |
| Functions (public) | 23 | 22 + `rls_auto_enable` (Supabase platform, see F3) |
| Functions (app) | 22 | ✅ |
| Enums | 15 | 15 ✅ |
| `permissions` rows | 27 | 27 ✅ |
| `role_permissions` rows | 80 | 27 owner + 25 manager + 10 cashier + 6 warehouse + 12 accountant = 80 ✅ |
| organizations / profiles / auth.users | 0 / 0 / 0 | Empty, as required ✅ |
| `pg_trgm` | 1.6 in schema `extensions` | ✅ |

### 5. RLS

All 33 public tables have `relrowsecurity = true`. `document_counters` has RLS and **no** policy, which means
deny-all by design: it is written only by `SECURITY DEFINER` functions. The advisor lists it as INFO.

### 6. Policies and access

- 63 policies. **All** apply `TO authenticated` and are PERMISSIVE. There are **no** policies for `anon` or `public`.
- Every org-scoped policy filters by `app.current_org_id()`. The only unscoped ones are the read-only global
  reference tables `permissions` and `role_permissions` (intentional).
- Every INSERT/UPDATE/DELETE policy calls `app.has_permission(...)`. Every UPDATE policy has a `WITH CHECK`
  that pins `organization_id`.
- Money and stock tables (`sales_invoices`, `sales_invoice_lines`, `payments`, `payment_allocations`,
  `customer_ledger_entries`, `rolls`, `piece_stock`, `stock_movements`, `stock_transfers*`, `product_prices`,
  `invoice_series`, `document_counters`) have **no** INSERT/UPDATE/DELETE privilege for `authenticated`.
  Writes happen only via audited functions.
- `profiles`: no table-level UPDATE privilege; column-level UPDATE on `full_name` and `phone` only.
- Functions: all 22 project `SECURITY DEFINER` functions have a fixed `search_path`. **None** is executable by
  `anon`. `confirm_gateway_payment` is executable by `service_role` only.

**Live API probes (publishable key, anonymous):**

| Probe | Result |
| --- | --- |
| `GET` on 14 tables/views (incl. `permissions` which has 27 rows) | `[]` for all. RLS hides existing rows ✅ |
| RPC `needs_bootstrap`, `my_permissions`, `list_staff`, `bootstrap_organization`, `create_sales_invoice`, `confirm_gateway_payment` | `42501 permission denied` ✅ |
| RPC `rls_auto_enable` | `0A000 cannot display a value of type event_trigger` (not callable) ✅ |
| Auth settings | ❌ **`disable_signup: false`** (see F1) |

### 7. Constraints and indexes

92 foreign keys (composite `(organization_id, id)` tenant keys as designed), 126 CHECK constraints,
34 UNIQUE constraints, 96 indexes, 20 triggers (updated_at, append-only guards, attribute and credit-term guards,
allocation limits).

### 8. Organization isolation

- **Structural (verified on the hosted catalogue):** every org-scoped policy compares `organization_id` with
  `app.current_org_id()`, which is derived only from the caller's own active profile. All cross-table FKs
  include `organization_id`. All write functions take the organization from `app.require_permission()`, never
  from client input.
- **Behavioural:** covered by the PGlite suite (an outsider sees no settings, rolls or staff; anon is denied).
  A live hosted simulation was attempted read-only, but the CLI login role may not `SET ROLE authenticated`
  ("permission denied to set role"). It was **not** worked around.
- **Pending:** a live check with real users after the owner and one staff account exist (guide below, step 6).
  The app runs a single organization (`bootstrap_organization` works only once), so cross-organization access
  can't arise through normal use.

### 9. Types

`npm run db:types` produced the official types (3,045 lines, adds Supabase metadata). One TypeScript adjustment was
needed. The official generator types no-argument functions as `Args: Record<PropertyKey, never>`, so
`RpcArgs` in `src/data/db-port.ts` now accepts both forms. The script now uses `--remote` (`--linked` is
deprecated). **Use `npm run db:types` from now on.** `db:types:local` remains for offline work only.

### 10. Checks (executed after regenerating types)

| Command | Result |
| --- | --- |
| `npm run type-check` | ✅ exit 0 |
| `npm run lint` | ✅ exit 0 |
| `npm test` | ✅ 14 files, **181 passed** (unit + PGlite DB + API; includes 2 new hardening tests) |
| `npm run build` | ✅ built |

## Findings

| ID | Severity | Finding | Action |
| --- | --- | --- | --- |
| **F1** | **High (before owner exists)** | Public e-mail sign-up is **enabled**. Until the organization is bootstrapped, *any* person who signs up could call first-time setup and become Owner. | **You:** Dashboard → Authentication → Sign In / Providers → turn **off** "Allow new users to sign up" **now**, then create the owner via *Add user* (guide step 1–2). |
| F2 | Medium (defence in depth) | `anon` keeps Supabase's default table grants (SELECT on all tables; INSERT/UPDATE/DELETE on master tables and views). RLS currently blocks everything (verified), but RLS is the only barrier. | Proposed migration `20261210000100_security_hardening.sql` revokes them. |
| F3 | Low | Security Advisor WARN: `public.rls_auto_enable()` (Supabase platform event-trigger function, owner `postgres`) is executable by `anon`. Not callable as RPC (verified). | Same migration revokes EXECUTE. Leave the `ensure_rls` event trigger itself in place: it auto-enables RLS on new tables. |
| F4 | Info (accepted) | Advisor WARN ×22: `SECURITY DEFINER` functions executable by `authenticated`. | By design: each checks permissions internally (tested). No action. |
| F5 | Info | Advisor: 67 FKs without a covering index; 25 unused indexes (empty DB); 2 tables with overlapping permissive SELECT policies. | Overlap fixed in the proposed migration. FK indexes: revisit with real data volumes (Phase 8). |
| F6 | Note | `package.json` / `package-lock.json` contain an uncommitted, unexplained dependency `@supabase/server`. | Left untouched. Confirm or `npm uninstall @supabase/server`. |

### Proposed migration (NOT applied)

`supabase/migrations/20261210000100_security_hardening.sql`:
1. revokes all table/sequence privileges (and default privileges) from `anon`;
2. revokes the unused DELETE privilege on `organizations`, `stores`, `tax_rates`;
3. revokes EXECUTE on `rls_auto_enable()` from `public`, `anon`, `authenticated`;
4. splits two `FOR ALL` policies into INSERT/UPDATE/DELETE (same behaviour).

Tested on PGlite: the full suite passes (181/181), including new tests that anon has no table privileges and
that discount-limit management stays owner-only. To apply after review:

```bash
npx supabase db push --dry-run   # should list only 20261210000100_security_hardening
npx supabase db push
npm run db:types
```
