# Implementation report

Latest phase: **separate Retail and Wholesale POS, GST engine, GST rate management, catalogue/import and inventory screens** (2026-12-09).
The previous phase (inventory, transfers, catalogue) is kept below.

> **Nothing has been deployed, and no migration has been applied to hosted Supabase.** Six migrations are pending (`npx supabase db push --remote --dry-run` lists 20261210000100 … 20261210000600). Every security test below ran **locally**: PGlite (PostgreSQL in WebAssembly) for the database, and the browser dev preview. None ran against hosted Supabase.

## A. Who did what in this phase

| Area | Built by | Main files |
|---|---|---|
| Migration 0015 (GST treatment, rate versions, idempotent billing), GST engine, both POS screens, invoice layouts, invoices list, docs | Lead | `supabase/migrations/20261210000600_dual_pos_gst.sql`, `src/domain/gst-treatment.ts`, `src/domain/indian-states.ts`, `src/features/sales/*` |
| Sidebar, dashboard, Retail / Warehouse Inventory and Stock Transfers pages | Agent 1 | `src/config/navigation.ts`, `src/features/dashboard/*`, `src/features/inventory/{ChannelInventoryPage,TransfersPage,use-inventory-actions}.tsx` |
| Settings tax-basis switches, GST rate management with history, business and customer GSTIN/PAN/state validation | Agent 2 | `src/features/settings/{TaxRatesCard,gst-identity,tax-rate-schema}.ts(x)`, `src/features/customers/*` |
| Price labels with tax basis, per-product GST/HSN warnings, stock-by-location and HSN/GST history on the product page, per-category attributes, new import template and validations | Agent 3 | `src/features/products/*`, `INITIAL_PRODUCT_IMPORT_TEMPLATE.csv`, `PRODUCT_CATALOGUE.md` |

**Integration review:**
- No edits overlapped between agents.
- Every import resolves (type-check clean).
- No screen talks to Supabase directly; everything goes through the API layer.
- The old combined POS page was replaced by the two screens. Its features carry over: bulk discounts, customer prices, owner override, low-stock markers, pending-verification payments and minimum-price checks.
- **Fixes I made during integration:** the Stock Transfers route now needs the same permissions as its sidebar item (a cashier could open it by typing the URL). The retail location badge is now emerald, consistent with the rest of the app.
- **Agent 3 rule breach:** it ran `npx prettier`, which downloaded Prettier into the npm cache (not the project or `package.json`) and reflowed three product files to the repo style. No executable was installed in the project.

## B. Database: migration `20261210000600_dual_pos_gst.sql` (not applied)

**Tax basis**
- Per-channel tax basis: `retail_prices_include_tax` (default true) and `wholesale_prices_include_tax` (default false). The old `prices_include_tax` is no longer read by billing.

**GST rates**
- GST rates now have effective-dated versions (`tax_rate_versions`, append-only, audited).
- `set_tax_rate` needs `settings.manage`, an effective date of today or later, and a reason. Direct edits of the rate value are refused.
- Billing uses the rate in force on the invoice date.
- New views: `tax_rate_schedule` and `tax_rate_version_details`.
- Changes to a product's HSN or GST rate are recorded in `product_tax_history`.

**GSTIN and customer checks**
- GSTIN checksum in SQL (`app.gstin_is_valid`).
- New constraints check GSTIN↔state and GSTIN↔PAN for the business and customers, plus the GSTIN checksum for suppliers. They are created `NOT VALID`, so existing rows are not re-checked; only new and changed rows are.
- `customers.pan` added. A customer's state is filled from the GSTIN when left blank.

**Sales invoices**
- New columns: `client_request_id` (idempotency, unique per organisation), the seller GSTIN and legal-name snapshot, buyer state, `invoice_kind` (b2b/b2c) and `tax_review_reasons`.

**`create_sales_invoice` v3 rules**
- A wholesale bill needs a customer.
- Place of supply: retail uses the shop state, and a different state is flagged for review. Wholesale uses the explicit choice or the customer's state; if neither is known, billing stops.
- A B2B bill needs a valid buyer GSTIN, the business GSTIN and HSN codes.
- A replayed request key returns the original invoice.
- Stock row locking and atomic stock deduction are unchanged.

**Safety for your existing data**
- Nothing is deleted, and no rates, HSN codes or GSTINs are inserted.
- Migration 0500 (also unpushed) gained the "Face towels" category and its brand and size links.

## C. Test results (actual runs, 2026-12-09)

| Check | Result |
|---|---|
| `npm run type-check` | ✅ 0 errors |
| `npm run lint` | ✅ 0 problems |
| `npm test` | ✅ **359 / 359** tests, 29 files |
| `npm run build` | ✅ built; no preview/PGlite code in `dist` (large-chunk warning only) |
| Database tests (PGlite, real migrations) | ✅ 63 in `database.test.ts`, incl. 10 new GST tests; a deliberately broken tax basis made 5 tests fail (the tests catch it) |
| Browser: POS flows (dev preview, headless Edge) | ✅ 25 / 25, three runs. The first run failed 2 checks (the wholesale item was not added in time, right after the dev server reloaded); the next two runs passed 25/25. |
| Browser: role × page sweep | ✅ 43 / 43, 0 console errors |
| Hosted Supabase security test | ❌ **not run.** The migrations are not applied and there are no test accounts. |

**New database tests**
- Retail inclusive at 5/12/18%: the customer pays exactly the price.
- Wholesale exclusive: the wholesale price plus GST, with CGST/SGST.
- IGST for another state.
- Billing stops without a wholesale customer or place of supply.
- B2B checks: invalid GSTIN checksum, state or PAN mismatch, missing HSN, missing business GSTIN.
- Retail with another state is flagged for review.
- The same request key bills once, and stock is deducted once.
- Configurable per-channel basis.
- Effective-dated, append-only rate history.
- Product tax history.

**New unit tests**
- `gst-calculations.test.ts` (19): inclusive and exclusive at 5/12/18%, CGST/SGST/IGST, rounding reconciliation over many prices, discounts, round-off, missing place of supply, invalid GSTIN, B2B blockers.
- POS logic (+5): retail and wholesale prices, the tax-basis Ramraj-style example, a wholesale bill without a customer, B2B without HSN, idempotency key format.
- Settings, customers, products, dashboard and navigation tests from the agents.

**Browser-tested pages**
- Retail POS: cashier scan and quantity stepper. The bill shows "Customer pays ₹900.00", taxable value ₹857.14 and GST included ₹42.86. It saves, and the invoice is labelled Retail · B2C and not "Tax Invoice" while the business GSTIN is missing.
- Wholesale POS: manager. A customer is required. 10 × ₹150 gives taxable ₹1,500 and CGST/SGST 2.5% each; place of supply 33 switches to IGST 5%. Total ₹1,575, preview, save, and a B2C wholesale invoice with IGST and "Rate (excl. GST)".
- `/pos` landing page.
- Dashboard for each role.
- Retail Inventory, Warehouse Inventory and Stock Transfers.
- Settings GST switches and rate management (Agent 2: no backdating, reason required, history).
- Customers GSTIN, PAN and state.
- Product list, detail and import preview of the template (Agent 3: 30 rows, 0 errors, 29 drafts).

## D. Still required from the owner / accountant

1. **Business GSTIN, legal name and state** (Settings). Until entered, invoices are titled "Invoice", not "Tax Invoice", and B2B billing is blocked.
2. **GST rates and HSN codes.** None exist on hosted Supabase. A product without a GST rate cannot be billed, including Ramraj 2 in 1.
3. **Confirm the defaults:** retail GST-inclusive, wholesale GST-exclusive, invoice total rounded to the rupee.
4. **29 draft prices** in `INITIAL_PRODUCT_IMPORT_TEMPLATE.csv`, marked DRAFT — OWNER PRICE CONFIRMATION REQUIRED. Ramraj 2 in 1 (₹450 / ₹400) is the only confirmed one and is unchanged.
5. **Actual opening stock counts** per product and location. Nothing creates stock automatically.
6. Approval to push the 6 migrations, then `npm run db:types`, then the live RLS check (`npm run test:supabase-rls`) with test logins in `.env.test.local`.

## E. Remaining incomplete features / known issues

- Partial returns (GST credit notes), e-invoice/IRN and e-way bill, GSTR-1 export, and cess: not built. A full invoice can still be cancelled.
- Purchases (purchase orders and receipts), partial transfer receipt and racks: not built.
- Dashboard totals are computed in the browser from the latest 500 invoices and up to 1,000 open credit invoices; a busy shop will need a server-side summary.
- Cashiers have `credit.view` (existing role design), so the cashier dashboard shows total credit outstanding, including wholesale credit. Decide whether cashiers should keep this.
- Transfers list: Cancel is shown to all transfer staff (the database decides who may actually cancel). The "closed by" name is not shown.
- `@supabase/server` is still uncommitted in `package.json` (your decision pending).

---

# Previous phase: retail/warehouse inventory, catalogue and transfers

- **Branch:** `overnight/phases-1-8` (commits `df2e955` → `0f99769` plus this report)
- **Date:** 2026-12-09
- **Deployment:** none
- **Hosted database:** **not yet changed.** The five new migrations are written and tested on PGlite, and await your approval to push.

## 1. Existing features preserved

- POS, invoices, customers, credit, payments, settings and the dev preview all still work. **All** pre-existing
  tests pass, adapted only where the business rules deliberately changed:
  - Cashiers no longer bill wholesale.
  - Direct transfers need approval rights.
  - The categories were renamed.
- **Ramraj 2 in 1** (SKU `5045000`, ₹450 retail / ₹400 wholesale) is untouched. Its category Dhotis kept its id. The
  catalogue form now preserves its brand and attributes on edit, and the import never changes a live price without
  `CONFIRMED` status and `pricing.manage`.
- No products, prices or stock were created in the hosted database. The hosted database was only *read* (read-only queries).

## 2. New features

| Area | Delivered |
| --- | --- |
| Channels | Location type `warehouse` / `retail` on the existing `warehouses` table; per-staff location assignments; one inventory system |
| Security | Location-filtered RLS on all stock data; stock-write guard on the immutable movement journal; sales-channel guard on invoice lines; owner-only alternative-source override |
| Transfers | Request → approve → dispatch → receive (+ reject / cancel); in-transit tracking; idempotent requests; full audit trail with names and times; monthly reminder (optional, never automatic) |
| Catalogue | Brands with editable category links; 14 categories; size systems per category; new variant dimensions (size, fabric, dimension, length, GSM); purchase-cost history; customer-specific prices; price suggestions with owner approval; bulk variant generator; CSV import/export; brand, size and low-stock filters; stock by location |
| POS | Retail mode uses shop stock only, wholesale uses warehouse stock only; owner override; customer prices pre-filled; out-of-stock and low-stock markers |
| Inventory UI | Channel filter, Transfers tab and detail timeline, Low stock tab with reorder levels and replenishment requests, location badges, in-transit rolls |
| Reports | Stock summary (total / warehouse / retail / in transit), by product / brand / category / size, low stock, monthly transfers, adjustments, damaged stock, valuation (cost × quantity; missing costs never estimated); CSV export |
| Settings / Dashboard | Staff location assignments; replenishment reminder day; Low stock, Transfers-awaiting-action and Replenishment-due cards; stock split by channel |

## 3. Database changes (5 migrations, NOT yet applied)

| Migration | Contents |
| --- | --- |
| `20261210000100_security_hardening` | (from the audit) revoke anon table grants, unused DELETE, `rls_auto_enable` EXECUTE; split two `FOR ALL` policies |
| `20261210000200_inventory_enums` | `location_type`, `transfer_status`, `suggestion_status`; `roll_status += in_transit`; attributes `size, fabric, dimension, length, gsm` |
| `20261210000300_locations_access_transfers` | `warehouses.location_type`, `staff_location_access`, `app.can_access_location`, 5 permissions (cashier loses `sales.wholesale`), location RLS, movement and sales-channel guards, transfer columns and 6 workflow functions, `my_locations`, `set_staff_locations`, detail views |
| `20261210000400_catalog_extensions` | `brands`, `brand_categories`, `attribute_value_categories`, variant dimensions, `variant_costs`, `customer_prices`, `price_suggestions`, `stock_reorder_levels`, `save_product` v2, `suggest_prices`, `review_price_suggestion`, `set_reorder_level`, views `variant_catalog` / `variant_stock` (retail vs warehouse qty), `inventory_position`, `stock_in_transit`, `low_stock`, `variant_cost_current` |
| `20261210000500_catalog_defaults` | Idempotent seed of the requested categories, brands, brand links and size systems (no products, prices or stock); `bootstrap_organization` uses it |

## 4. Tests actually performed

| Check | Result |
| --- | --- |
| `npm run type-check` | ✅ exit 0 |
| `npm run lint` | ✅ exit 0 |
| `npm test` | ✅ **280 / 280** (23 files): unit, PGlite database (64), API (9) |
| `npm run build` | ✅ built; production bundle contains no preview or PGlite code |
| Browser, integrated (headless Edge, dev preview, fresh DB) | ✅ 29 / 29 checks, 0 console errors: owner renders all 10 affected pages and every inventory and report tab; cashier sees **no** warehouse data on 6 pages and 5 inventory tabs, is blocked from price approvals and import, has no transfer or receive buttons; warehouse staff can request but not make direct transfers and are blocked from POS; accountant sees valuation and read-only inventory; replenishment setting saves and the dashboard reminder appears |
| Browser, per agent | Catalogue flows, the transfer workflow end to end (double-click → one transfer; 190 → 170 at the godown, 50 → 70 at the shop; four-step history), reports and staff-location assignment, POS channel restrictions |

New database tests cover:
- **Locations:**
  - Cashier RLS isolation, including views and RPCs.
  - Warehouse-staff assignment limits.
  - Manager access only after assignment.
  - Owner and accountant see everything.
- **Sales:**
  - Retail sales cannot deduct warehouse stock.
  - Wholesale sales use warehouse stock only.
- **Transfers:**
  - The workflow and its permissions.
  - Duplicate prevention by idempotency key and by status.
  - Total stock preserved through the in-transit state.
  - Negative stock refused, and roll double-booking refused.
- **Isolation:** a second organization cannot see or touch this one's data.
- **Catalogue:**
  - Size-specific stock per variant.
  - Brand seeding and links.
  - Suggestions are not live until approved.
  - Costs are hidden from cashiers.
- **Low stock** per location.

## 5. Security verification

| Requirement | Verified on | Status |
| --- | --- | --- |
| Cashier cannot read warehouse inventory (tables, views, RPCs) | PGlite (real migrations + Supabase auth shim) and browser preview | ✅ (simulated, not hosted) |
| Warehouse staff limited to assigned locations | PGlite | ✅ (simulated) |
| Managers only at permitted locations | PGlite + browser | ✅ (simulated) |
| Owner sees all locations | PGlite + browser | ✅ (simulated) |
| Retail sales cannot deduct warehouse stock | PGlite + browser | ✅ (simulated) |
| Transfers preserve total stock | PGlite | ✅ (simulated) |
| Organization isolation | PGlite | ✅ (simulated) |
| **Hosted Supabase, real JWTs** | `npm run test:supabase-rls` (read-only script, written) | ⏳ **Not run:** the migrations aren't pushed and no test accounts exist |

**No security test was run against hosted Supabase in this phase.**

## 6. Integration review (this step)

| Agent | Contribution | Review findings |
| --- | --- | --- |
| Catalogue | Brands tab, scoped attributes, variant generator, CSV import/export, price approvals, customer prices, filters, stock by location; 5 test files | Fixed a latent bug: editing a product would have cleared its brand and attributes. CSV export lacked formula-injection protection, which I fixed by moving to a shared `src/lib/csv.ts` |
| Inventory | Location types, channel filter, transfer workflow UI, Low stock tab and reorder levels, location pickers via `my_locations`; 2 test files | Duplicate `LocationTypeBadge` consolidated into `src/components/common` |
| Reports / settings / dashboard | Reports page (10 tabs), staff location access, dashboard cards, nav and router entries; 1 test file | Duplicate CSV writer consolidated. Its "replenishment day not in Settings" gap was already resolved (I added the field) and is verified in the browser |
| Lead (POS, DB, API, docs) | Migrations, API, POS channel separation, documents, template, live check script | — |

- **Conflicts:** none. Every agent stayed in its folders, `src/features/sales` was untouched by agents, and no file
  outside the agreed areas changed. No component accesses Supabase directly; everything goes through the API layer.
- **Imports:** type-check passes, so every imported file exists.
- **Housekeeping:** 212 files with Windows CRLF line endings were normalised to LF (matching `.gitattributes`), with no content diff.
- **Naming:** the "Warehouses" menu item was renamed "Locations".

## 7. Prices requiring your approval

- **Confirmed:** Ramraj 2 in 1 only (₹450 / ₹400).
- **Drafts:** 29 rows in `INITIAL_PRODUCT_IMPORT_TEMPLATE.csv` are marked `NEEDS_OWNER_CONFIRMATION`.
  - Indicative prices of ₹60–₹400 have **not** been verified.
  - Double/king bedsheets, trousers and silk have no suggested price.
  - All purchase costs are blank.
- **After import:** draft prices appear under Products → Price approvals, and none goes live until you approve it.

## 8. Actual stock quantities still required

Every opening quantity (warehouse and retail) for every product. Import does **not** create stock. Enter counts via
Inventory → Receive roll (one entry per measured roll) and Receive pieces, per location, using a reference such as `OPENING-2026-12`.

## 9. Remaining work and known issues

1. **Push the 5 migrations** (`npx supabase db push --remote`, after review). Then run `npm run db:types` and re-run all checks.
2. **Run the live RLS check** with real test accounts (`.env.test.local`), using cashier and warehouse test users assigned in Settings.
3. **Small gaps:**
   - The transfer list doesn't expose the requester's id, so Cancel is offered to all transfer staff (the server enforces who may cancel).
   - Rejected or cancelled transfers show the reason but not who closed them.
   - Movement reports don't show the user, although the view has `created_by` and only the mapping is missing.
   - "All retail" / "all warehouses" filters and month ends are applied in the browser after row limits (500 rolls / 200 movements / 300 transfers).
4. **Not built:**
   - Purchase orders and the supplier ledger.
   - Partial transfer receipt (discrepancy handling).
   - Warehouse sub-locations (racks).
5. **Your `package.json`:** it still holds the uncommitted, unexplained `@supabase/server` dependency next to my
   `test:supabase-rls` script. It is left uncommitted until you confirm.
6. **Test flakiness:** while several agents ran vitest at once, runs occasionally failed before any test executed
   ("reading 'config'"). The final solo runs are clean.
