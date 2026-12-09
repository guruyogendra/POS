# Final Supabase deployment review

**Project:** guru-prasad-textiles-dev (`uuopskkxvygtxievogev`, PostgreSQL 17)
**Branch:** `overnight/phases-1-8`
**Reviewed:** 2026-12-10, updated after the final security correction (section C2)

> **Status: ready for your approval. Nothing has been pushed or deployed.**
> `npx supabase db push --remote` has **not** been run, and the frontend has not been deployed.
>
> **Seven migrations are pending, not six.** The seventh (`20261210000700_wholesale_financial_isolation.sql`) was added in this review to implement your decision that cashiers must not see wholesale financial information. It is enforced in the database.

## Summary

| Area | Result |
|---|---|
| A. Git safety | ✅ Correct branch; `47a3040` present; nothing reset, rebased or overwritten |
| B. Migration review | ✅ No table/column drops and no business-data deletion. Seven reviewed. Hosted schema matches every object they replace. |
| C. Cashier financial isolation | ✅ Enforced by RLS and function guards (migration 0016). Tested locally. |
| D. GST | ✅ Retail inclusive, wholesale exclusive, CGST/SGST/IGST and blocking on missing configuration — tested locally |
| C2. No wholesale inference through billing errors / RPCs | ✅ `create_sales_invoice` v4 in migration 0016; 7 regression tests; 3 mutation checks (section C2) |
| E. Tests | ✅ type-check, lint and build exit 0; **379 / 379** tests pass. Browser checks pass. **No hosted security test yet.** |
| F. Deployment preparation | ✅ `migration list --remote` and `db push --remote --dry-run` show exactly the 7 expected pending migrations |
| `@supabase/server` | ✅ Removed. It was not imported anywhere: source, scripts, tests, Edge Functions and config. |

---

## A. Git safety

- Current branch: `overnight/phases-1-8`.
- Commit `47a3040` (dual POS / GST) exists.
- Before this review, the working tree had only the uncommitted `package.json` / `package-lock.json` changes.
- No reset, rebase, checkout or force operation was used. This review's changes are committed as a new commit on top.

## B. Migration review

### Order and dependencies

| # | File | Depends on | What it does |
|---|---|---|---|
| 0010 | `20261210000100_security_hardening.sql` | 0001–0009 | Revokes all `anon` table and sequence privileges (and default privileges). Revokes unused DELETE on organizations, stores and tax_rates. Revokes EXECUTE on `rls_auto_enable` if it exists. Splits two FOR ALL policies into insert/update/delete policies with the same behaviour. |
| 0011 | `…000200_inventory_enums.sql` | — | New enums `location_type`, `transfer_status`, `suggestion_status`; new values for `roll_status` and `product_attribute`. It is a separate file because new enum values cannot be used in the same transaction that adds them. |
| 0012 | `…000300_locations_access_transfers.sql` | 0011 | Location types and staff location access. Location-filtered RLS, stock and sales-channel guards. The transfer workflow (request → approve → dispatch → receive). Recreates 3 stock views. |
| 0013 | `…000400_catalog_extensions.sql` | 0011, 0012 | Brands and brand↔category links, category-scoped attributes, new variant dimensions, cost history, customer prices, price suggestions, reorder levels. `save_product` v2, catalogue and stock views. |
| 0014 | `…000500_catalog_defaults.sql` | 0013 | Requested categories, brands, links and size values. Renames 5 default categories in place. `bootstrap_organization` now applies the same defaults. |
| 0015 | `…000600_dual_pos_gst.sql` | 0012, 0013 | Per-channel tax basis. Effective-dated GST rate versions with audit. GSTIN checksum and consistency checks. Customer PAN. Invoice snapshot, idempotency and B2B/B2C. `create_sales_invoice` v3. |
| 0016 | `…000700_wholesale_financial_isolation.sql` | 0015 (replaces its `create_sales_invoice`) | `finance.view_wholesale` permission. Cashiers lose `credit.view`. Channel-filtered RLS on invoices, payments, ledger, customers and customer prices. Guards in `record_payment` and on invoice insert. **`create_sales_invoice` v4** (section C2). Org-scoped helper functions. |

There are no duplicate files and no conflicting definitions. Where a later migration redefines an object, it does so on purpose with `create or replace` (`save_product`, `bootstrap_organization`, `create_sales_invoice`, `record_payment`). Every migration has a unique timestamp.

### Is anything destructive?

There are **no** `drop table`, `drop column`, `truncate` or deletes of business records. These statements replace or remove something:

| Migration | Statement | Effect on your data |
|---|---|---|
| 0010 | `revoke … from anon`; drop and recreate 2 policies | None. `anon` never had a legitimate use. |
| 0012 | `delete from role_permissions where role='cashier' and permission_code='sales.wholesale'` | Permission change you requested (cashiers bill retail only) |
| 0012 | Drop and recreate 7 RLS policies, the `rolls_status_consistent` constraint and 3 views | None. Replaced in the same transaction with location-aware versions. Hosted has 0 rolls. |
| 0013 | Drop the 6-column variant uniqueness constraint; add an 11-column one | None. It is a superset rule. |
| 0013 | Drop and recreate views `variant_catalog` and `variant_stock` | None |
| 0014 | Rename categories Linen → Linen fabrics, Cotton → Cotton fabrics, Silk → Silk products, Handloom → Handloom products, Other → Other textile products | **Names change; ids and products are kept.** Dhotis (where Ramraj 2 in 1 is) is unchanged. |
| 0015 | Replace `create_sales_invoice` | None. Hosted has 0 invoices. |
| 0016 | `delete … cashier … credit.view`; drop and recreate 7 policies; replace `record_payment` | Permission change you requested |

### RLS, grants and organisation isolation

- Every new table enables RLS:
  - `staff_location_access`, `brands`, `brand_categories`, `attribute_value_categories`;
  - `variant_costs`, `customer_prices`, `price_suggestions`, `stock_reorder_levels`;
  - `tax_rate_versions`, `product_tax_history`.
- An upgrade test also asserts that **no public table is left without RLS**.
- Every policy keeps `organization_id = app.current_org_id()`.
- Tenant foreign keys are composite (`organization_id`, `id`), so a row cannot reference another organisation's data.
- Writes to journals and to sensitive tables go only through SECURITY DEFINER functions with `set search_path = ''` and `app.require_permission(...)`. Direct INSERT/UPDATE/DELETE is revoked from `authenticated` on:
  - stock tables, transfers, costs, price suggestions, reorder levels;
  - tax rate versions, product tax history, invoices and payments.
- New public functions revoke EXECUTE from `public` and `anon` and grant only `authenticated`.
- Append-only triggers protect `tax_rate_versions` and `product_tax_history`.
- All views are `security_invoker`, so the caller's RLS applies to them.

### Compatibility with the hosted database (read-only checks, 2026-12-10)

A read-only query (`supabase db query --remote --read-only`) confirmed the following on hosted:

| Checked on hosted | Found |
|---|---|
| The 9 policies the migrations drop by name | All 9 exist with the expected names |
| `rolls_status_consistent`, 6-column variant unique constraint | Both exist |
| Views recreated by 0012/0013 | All 5 exist |
| New tables already present? | None (no clash) |
| Rows that new constraints/columns could break | 0 warehouses, 0 rolls, 0 invoices, 0 transfers, 0 tax rates, 0 GSTINs (business, customers, suppliers) |
| Categories | Cotton, Dhotis, Handloom, Linen, Other, Silk (the 0008 defaults) |
| Products | 1: **Ramraj 2 in 1**, code/SKU 5045000, retail ₹450.00, wholesale ₹400.00 |
| Cashier permissions | Still include `sales.wholesale` and `credit.view`. Both are removed by 0012 and 0016. |

**Upgrade-path test** (`supabase/tests/upgrade-path.test.ts`, local):
- It rebuilds the hosted state: 0001–0009, bootstrap, and Ramraj 2 in 1 at 450/400 with no GST rate or HSN.
- It then applies the 7 pending migrations and verifies:
  - every migration applies without error;
  - Ramraj 2 in 1 keeps the same product id and price rows (₹450 / ₹400), with no duplicate, no GST rate, HSN or brand invented;
  - categories are renamed in place, all original ids are kept, and the 15 requested categories exist;
  - no stock, locations, GST rates, HSN codes or GSTINs are created;
  - defaults are retail inclusive and wholesale exclusive;
  - the cashier role loses `sales.wholesale` and `credit.view`;
  - RLS is on everywhere, the owner still works, and `anon` is denied.
- All 7 checks pass.

**Not verifiable without applying:** `PGlite` runs PostgreSQL in WebAssembly with a Supabase auth shim. Hosted Supabase may differ in extension versions, the connection pooler and platform roles. Hosted also has Supabase-managed objects (e.g. `rls_auto_enable`, handled with an existence check).

## C. Cashier security — wholesale financial information

**Problem found:**
- The `cashier` role held `credit.view`.
- The invoice, payment, ledger and customer tables did not filter by channel.
- So a cashier's dashboard showed total credit outstanding, including wholesale credit (₹5,985 in the preview), and the API returned wholesale invoices.

**Fix (migration 0016), enforced in PostgreSQL:**

New permission `finance.view_wholesale` is granted to **owner, manager and accountant**. The manager keeps it because managers bill wholesale; remove it from them if you prefer.

For anyone without it (cashier), RLS returns:

| Data | Visible to cashier |
|---|---|
| `sales_invoices`, `sales_invoice_lines` | Retail-channel invoices only |
| `payments`, `payment_allocations` | Only for retail invoices / retail customers |
| `customer_ledger_entries` | None (`credit.view` removed); also retail-only by policy |
| `customers` | `customer_type = 'retail'` only; cannot create or edit wholesale customers |
| `customer_prices` | Retail customers only |
| Views `invoice_balances`, `customer_balances`, `payment_details`, `allocation_details` | Follow the above (security_invoker) |

SECURITY DEFINER functions are guarded too:
- `record_payment` refuses wholesale invoices and customers.
- A trigger refuses a cashier billing a wholesale customer.
- `calculate_invoice_interest` needs `credit.view`.

The UI matches: Credit & Dues is hidden and the route is blocked. There are no dashboard credit cards, and cashiers cannot pick "Wholesale" as a customer type.

**Tests (local):**
- 5 new database tests:
  - the cashier sees only retail invoices, lines, payments and balances, with zero credit outstanding and no ledger;
  - wholesale customers and their agreed prices are hidden, and creating or editing them is refused;
  - wholesale payments and bills are refused via the API;
  - the owner and accountant keep full visibility;
  - organisations stay isolated.
- Mutation check: removing the invoice channel filter makes the isolation test fail.
- Browser: 13 / 13 checks (cashier dashboard, invoices, customers, payments, the Credit & Dues block; owner and accountant see ₹5,985 credit and the wholesale invoice).

**The residual risk reported in the first review is now closed — see C2.**

## C2. Final security correction: no inference through billing errors or RPCs

### The issue
In v3, `create_sales_invoice` (SECURITY DEFINER, so RLS does not apply inside it) loaded the customer, then ran the credit checks. A cashier calling the RPC directly with a wholesale customer's id could:
- read that customer's outstanding balance in "Credit limit exceeded (outstanding …)";
- tell a wholesale customer from a non-existent one by the different errors;
- learn whether that customer had overdue invoices;
- learn whether an idempotency key belonged to a wholesale invoice ("already used for a wholesale invoice").

### Every RPC a cashier can call, reviewed
Cashier permissions: `catalog.view`, `customers.view`/`manage` (retail customers only), `inventory.view`, `inventory.retail_locations`, `sales.view`, `sales.create`, `sales.negotiate_price`, `payments.record`.

| RPC | Reachable by cashier | Result |
|---|---|---|
| `create_sales_invoice` | yes | **Hardened (v4)** — below |
| `record_payment` | yes | A wholesale invoice gives the same "Invoice not found" as a missing one, and a wholesale customer the same "Customer not found" (tested), before any other check |
| `my_permissions`, `my_locations`, `needs_bootstrap`, `bootstrap_organization` | yes | Return only the caller's own permissions and permitted locations. Bootstrap refuses once the organisation exists. No financial data. |
| `calculate_invoice_interest` | no — `credit.view` checked first | Denied before any read (tested) |
| `cancel_sales_invoice`, `post_invoice_interest`, `verify_payment`, `reject_payment`, all stock, transfer, catalogue, pricing, staff and tax RPCs | no | The permission check (`app.require_permission`) is the first statement, before any data is read |
| `confirm_gateway_payment` | no | Service role only |
| `app.invoice_is_retail`, `app.customer_is_retail` (used by RLS) | Only via SQL. The `app` schema is not exposed by the API: Supabase's default is `public` + `graphql_public`, and hosted has no `pgrst.db_schemas` override on `authenticator`. | Return **true only for the caller's own organisation's retail rows**. They return false for wholesale, missing and other-organisation ids alike, so they cannot be used as an oracle (tested). |

### Exact changes (all inside the not-yet-applied migration 0016; no new file)
`create_sales_invoice` v4 is identical to v3 except for these spots. The diff was reviewed line by line.

1. `v_fin := app.has_permission('finance.view_wholesale')` is computed once.
2. **Customer check, before any credit, GSTIN or place-of-supply logic:** `if not found or (customer_type <> 'retail' and not v_fin)` gives the same `P0002 "Customer not found or inactive"` as a missing customer. Wholesale ids and non-existent ids are indistinguishable.
3. **Credit-limit error:** finance staff see the detailed message with amounts. Everyone else gets `"Credit is not available for this customer; ask the owner or accountant"`, with no numbers. This matters even for retail-type customers, whose outstanding can include wholesale invoices.
4. **Overdue error:** the same neutral message for non-finance staff.
5. **Idempotency:** a key returns the existing invoice only to **the user who created it** (and the same channel). Anyone else gets `"This bill reference has already been used; start a new bill"`, with no channel, customer or amount, and no stock change. A retry by the same cashier still returns their own invoice, so no duplicate bill.
6. The helper functions are scoped to `app.current_org_id()`.

**Unchanged:**
- GST calculation, tax basis and place-of-supply rules;
- B2B checks, pricing, discounts and stock locking;
- the single-transaction behaviour;
- owner, manager and accountant results, which keep the detailed messages.

### Regression tests (`database.test.ts`, describe "cashiers cannot infer wholesale financial information")
1. A wholesale customer id and a random id give **identical** error message and code for a cashier, in 3 payload variants (plain, credit sale, credit sale over the limit). The owner still gets the detailed credit message.
2. A retail customer with ₹3,780 of wholesale debt: the cashier's credit sale fails with the neutral message, **containing no digits**, and cannot see the wholesale invoice. The owner sees "outstanding 3780.00 …". A credit sale within the limit still works for the cashier.
3. Overdue wholesale invoices are not revealed to the cashier (neutral message); the owner sees "overdue".
4. Idempotency:
   - a key belonging to a manager's wholesale bill, or to the owner's retail bill, is never handed back to the cashier;
   - the response is identical whatever else is sent;
   - stock is unchanged.
5. The helper functions return false for wholesale, missing and other-organisation ids.
6. `record_payment` gives identical answers for wholesale and non-existent invoices and customers.
7. Owner, manager and accountant still see the wholesale invoice.

**Mutation checks:** each protection was removed in turn (customer check, hidden amounts, creator-only replay), and a test failed each time. The first version of test 4 did **not** catch the replay mutation; it was strengthened until it did.

## D. GST verification (local)

| Check | Evidence |
|---|---|
| Retail GST-inclusive | DB: ₹450 at 5% → taxable ₹428.57, CGST ₹10.72, SGST ₹10.71, total ₹450.00. ₹400 at 12% and 18% also tested. Unit tests: ₹400 at 5% → ₹380.95 + ₹19.05. |
| Wholesale GST-exclusive | DB: ₹400 at 5% → ₹420.00; ₹350 at 12% → ₹392.00; ₹350 at 18% → ₹413.00 |
| CGST/SGST vs IGST | Same state → CGST + SGST. Buyer GSTIN state 33 vs seller 29 → IGST. A retail sale to another state → IGST and flagged for review. |
| Missing configuration blocks finalisation | DB tests:<br>• no GST rate on the product → "no GST rate is configured" (no stock deducted)<br>• business state code missing → blocked<br>• wholesale without a customer or place of supply → blocked<br>• B2B without the business GSTIN, with an invalid buyer GSTIN, or without HSN → blocked |
| Rates are never invented | No migration inserts tax rates or HSN codes (the upgrade test asserts 0). Rate changes need `settings.manage`, an effective date of today or later, and a reason, and are append-only audited. |

**On hosted today:**
- No GST rates and no business GSTIN or state code exist.
- After the push, **no product can be billed** until you enter the state code and a confirmed GST rate per product. This is intentional.

## E. Testing

### Local (all passing, 2026-12-10)

| Check | Result |
|---|---|
| `npm run type-check` | exit 0 |
| `npm run lint` | exit 0 |
| `npm test` | **379 / 379** tests, 30 files |
| `npm run build` | exit 0; no preview/PGlite code in `dist` |
| Database tests (PGlite, real migrations) | `database.test.ts` (incl. GST, isolation, inference regression, missing-config) and `upgrade-path.test.ts` (7 pending migrations on top of the hosted state) |
| Browser (dev preview, headless Edge) | POS flows 25/25; role × page 43/43; financial isolation 13/13; 0 console errors |

### Hosted Supabase

| Check | Result |
|---|---|
| Migration history matches local for 0001–0009 | ✅ (`migration list --remote`) |
| Read-only schema/data compatibility query | ✅ (see B) |
| Dry-run push | ✅ exactly 7 pending |
| RLS / security behaviour on hosted | ❌ **Not tested.** The migrations are not applied and there are no cashier or warehouse test logins. |

**Browser-testing note (dev preview only):**
- Repeated full-page reloads can occasionally stall the preview's in-browser database for over 60 s.
- My working explanation is that the preview reopens its IndexedDB database on every reload. It is not proven.
- The browser tests now navigate in-app, as users do. The production build does not contain this code.

## F. Deployment preparation

`npx supabase migration list --remote`: remote has 20261209000100 … 20261209000900. Local additionally has:

```
20261210000100  20261210000200  20261210000300  20261210000400
20261210000500  20261210000600  20261210000700
```

`npx supabase db push --remote --dry-run`:

```
Would push these migrations:
 • 20261210000100_security_hardening.sql
 • 20261210000200_inventory_enums.sql
 • 20261210000300_locations_access_transfers.sql
 • 20261210000400_catalog_extensions.sql
 • 20261210000500_catalog_defaults.sql
 • 20261210000600_dual_pos_gst.sql
 • 20261210000700_wholesale_financial_isolation.sql
```

## Final migration count

**7 pending migrations** (unchanged by the correction, which lives inside 0016):

```
20261210000100_security_hardening.sql
20261210000200_inventory_enums.sql
20261210000300_locations_access_transfers.sql
20261210000400_catalog_extensions.sql
20261210000500_catalog_defaults.sql
20261210000600_dual_pos_gst.sql
20261210000700_wholesale_financial_isolation.sql
```

**Ordering:** 0016 must follow 0015, because it replaces 0015's `create_sales_invoice` and uses its columns. The timestamps guarantee this. Inside 0016, the `finance.view_wholesale` permission is created before any policy or function uses it.

**If 0016 failed** (each migration runs in its own transaction): 0015 would stay applied, with the earlier `create_sales_invoice` v3 and cashiers still holding `credit.view`. **Do not use the app with cashiers until all 7 are applied.**

No migration requires a destructive change (see the table in B). Nothing in this correction deletes records or changes product ids or prices.

## After you approve — exact steps

1. Optional but recommended: check that a recent backup exists in the Supabase dashboard (Database → Backups). These migrations have no automatic rollback.
2. `npx supabase db push --remote`. Each migration runs in its own transaction; a failure stops at that file.
3. `npx supabase migration list --remote` to confirm all 16 are applied.
4. `npm run db:types` to regenerate the official types, then `npm run type-check`, `npm test` and `npm run build`.
5. Read-only post-checks: RLS enabled on all tables, the cashier role's permissions, Ramraj 2 in 1 unchanged.
6. In the app as owner:
   - set the business state code (and GSTIN when available);
   - create the retail shop and warehouse locations;
   - assign staff locations;
   - add GST rates and HSN codes confirmed by your accountant.
7. Create cashier and warehouse-staff **test** logins and put them in `.env.test.local` (git-ignored). Then run `npm run test:supabase-rls` for the first **hosted** security test.

**Frontend deployment:** not part of this step. The deployed frontend, if any, must not be updated before the migrations are applied, because the new UI calls the new functions.

## Approval checklist (owner)

- [ ] I have read sections B, C and C2. No migration deletes business records or changes product ids/prices.
- [ ] The 5 default category renames are acceptable (Linen → Linen fabrics, Cotton → Cotton fabrics, Silk → Silk products, Handloom → Handloom products, Other → Other textile products).
- [ ] Cashiers losing `sales.wholesale` and `credit.view`, and wholesale data hidden from them, is what I want.
- [ ] Managers keep `finance.view_wholesale` (or tell Claude to remove it before pushing).
- [ ] A recent backup exists in the Supabase dashboard (Database → Backups).
- [ ] Nobody is using the app as a cashier while the push runs.
- [ ] I approve running `npx supabase db push --remote` for exactly the 7 migrations listed above.

## Decisions still open

1. Approve `npx supabase db push --remote` for the 7 migrations.
2. Should managers keep `finance.view_wholesale`? Currently yes, because they bill wholesale.
3. GST rates, HSN codes, the business GSTIN and state code, and the 29 draft prices: all still needed from you or your accountant.
