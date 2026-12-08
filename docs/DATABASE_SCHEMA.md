# Database schema

Source of truth: `supabase/migrations/*.sql` (9 migrations). Types: `src/types/database.types.ts`.
Verification status: applied and exercised on PGlite (PostgreSQL in WebAssembly) with a Supabase emulation
layer (`supabase/tests/`). **Not yet applied to hosted Supabase.**

## Conventions

- Every business table has `organization_id` and RLS enabled. Foreign keys between tenant tables are
  **composite** `(organization_id, x_id) → (organization_id, id)`, so a row can never reference another
  organization's data even if an id is guessed.
- Money is `numeric(14,2)`; quantities (meters) are `numeric(12,3)`; rates are `numeric(5,2)` percent.
- Stock and money journals (`stock_movements`, `customer_ledger_entries`) are **append-only**: a trigger
  blocks UPDATE/DELETE.
- Users never write stock, invoices, payments or the ledger directly. All of those writes go through `SECURITY DEFINER`
  functions that check permissions, lock rows and recompute amounts.
- `app` schema = private helpers (not exposed through the Data API).

## Entity relationship diagram

```mermaid
erDiagram
  organizations ||--o{ stores : has
  organizations ||--|| business_settings : configures
  organizations ||--o{ profiles : employs
  profiles }o--|| app_role : "has role"
  role_permissions }o--|| permissions : grants
  organizations ||--o{ tax_rates : defines
  organizations ||--o{ invoice_series : numbers
  organizations ||--o{ role_discount_limits : limits

  organizations ||--o{ units : ""
  organizations ||--o{ product_categories : ""
  product_categories ||--o{ product_categories : parent
  organizations ||--o{ fabric_counts : ""
  organizations ||--o{ attribute_values : "colour/width/design/quality"
  hsn_codes }o--o| tax_rates : "default rate"
  product_categories ||--o{ products : contains
  units ||--o{ products : "sold by"
  tax_rates ||--o{ products : "GST"
  hsn_codes ||--o{ products : ""
  products ||--o{ product_variants : has
  fabric_counts ||--o{ product_variants : ""
  attribute_values ||--o{ product_variants : ""
  product_variants ||--o{ product_prices : "price history"
  organizations ||--o{ bulk_discount_rules : ""

  organizations ||--o{ customers : ""
  organizations ||--o{ suppliers : ""

  stores ||--o{ warehouses : ""
  warehouses ||--o{ warehouse_locations : ""
  product_variants ||--o{ rolls : "meter stock"
  warehouses ||--o{ rolls : stores
  suppliers ||--o{ rolls : supplied
  product_variants ||--o{ piece_stock : "piece stock"
  warehouses ||--o{ piece_stock : ""
  rolls ||--o{ stock_movements : journal
  product_variants ||--o{ stock_movements : journal
  stock_transfers ||--o{ stock_transfer_items : ""

  customers ||--o{ sales_invoices : buys
  sales_invoices ||--o{ sales_invoice_lines : ""
  rolls ||--o{ sales_invoice_lines : "cut from"
  customers ||--o{ payments : pays
  sales_invoices ||--o{ payments : ""
  payments ||--o{ payment_allocations : allocates
  sales_invoices ||--o{ payment_allocations : settles
  customers ||--o{ customer_ledger_entries : ledger
```

## Tables by migration

| Migration | Tables | Notes |
| --- | --- | --- |
| 0001 extensions_types | (enums) | `pg_trgm` in `extensions`; enums: app_role, uom_kind, price_tier, price_source, product_attribute, customer_type, roll_status, stock_movement_type, sale_channel, supply_type, invoice_status, payment_method, payment_status, payment_evidence, ledger_entry_type; helpers `app.set_updated_at`, `app.prevent_mutation` |
| 0002 organizations_roles | organizations, stores, permissions, role_permissions, profiles | 27 permissions seeded; role matrix identical to `src/domain/permissions.ts` (a test checks this). Helpers: `app.current_org_id()`, `app.current_app_role()`, `app.has_permission()`, `app.require_permission()`; RPC `my_permissions()` |
| 0003 business_settings | business_settings, tax_rates, invoice_series, role_discount_limits, document_counters | Defaults: credit 90 days, 18.00 % p.a., grace 0, FY April, prefix `INV`, padding 5. Check: invoice number always ≤ 16 chars. `app.next_invoice_number()` (row lock, gap-free), `app.next_counter()` |
| 0004 catalog | units, product_categories, fabric_counts, attribute_values, hsn_codes, products, product_variants, product_prices, bulk_discount_rules | Variant attribute-type trigger; unique variant attribute combination; one current price per (variant, tier); view `variant_catalog`; RPC `set_variant_price()` |
| 0005 customers_suppliers | customers, suppliers | Credit-terms guard trigger (needs `credit.manage`) |
| 0006 warehouses_inventory | warehouses, warehouse_locations, rolls, piece_stock, stock_movements, stock_transfers, stock_transfer_items | CHECKs: `remaining_length ≥ 0`, `≤ original`, status consistency; `piece_stock.quantity ≥ 0`. View `stock_levels`. RPCs: `receive_roll`, `receive_pieces`, `record_roll_damage`, `adjust_roll_length`, `adjust_piece_stock`, `transfer_stock` |
| 0007 sales_payments_credit | sales_invoices, sales_invoice_lines, payments, payment_allocations, customer_ledger_entries | Invoice total CHECK (`grand = taxable + taxes + round_off`), CGST/SGST vs IGST CHECKs, credit-sale CHECK; payment evidence CHECKs; allocation-limit constraint trigger. Views `invoice_balances`, `customer_balances`. RPCs: `create_sales_invoice`, `record_payment`, `verify_payment`, `reject_payment`, `confirm_gateway_payment` (service role only), `calculate_invoice_interest`, `post_invoice_interest`, `cancel_sales_invoice` |
| 0008 bootstrap_staff | — | RPCs: `bootstrap_organization` (only while no organization exists), `needs_bootstrap`, `add_staff_member`, `update_staff_member` (protects the last owner) |
| 0009 app_views_rpcs | — | Views: `variant_stock`, `roll_details`, `stock_level_details`, `stock_movement_details`, `payment_details`, `allocation_details`. RPCs: `list_staff`, `save_product` (atomic product + variants + prices) |

## Concurrency and integrity

| Risk | Protection |
| --- | --- |
| Two cashiers cutting the same roll | `create_sales_invoice` locks each roll `FOR UPDATE` (in id order), re-checks remaining length, then updates; CHECK `remaining_length ≥ 0` as a last line of defence |
| Two sales of the same piece stock | `piece_stock` row locked `FOR UPDATE`; CHECK `quantity ≥ 0` |
| Duplicate / skipped invoice numbers | `invoice_series` row upserted and incremented inside the same transaction as the invoice; a failed sale rolls back the increment |
| Credit limit raced by parallel sales | The customer row is locked `FOR UPDATE` before the limit check |
| Over-allocation of payments | Constraint trigger: Σ allocations ≤ payment amount and ≤ invoice total; only confirmed payments |
| Deadlocks | Rolls locked in id order, piece rows in (variant, warehouse) order |
| Tampering with history | Movements and ledger are append-only; invoices are cancelled (never deleted), and the number is kept |

## Key RPC contracts

- `create_sales_invoice(p_payload jsonb) → uuid`: payload `{channel, store_id?, customer_id?, customer_name?, place_of_supply_state_code?, is_credit_sale, bill_discount, notes?, lines: [{variant_id, warehouse_id, roll_id?, quantity, negotiated_price?, discount_percent?, discount_amount?}]}`. The server reads current prices, validates permissions/minimum prices/discount limits, computes GST, assigns the number, deducts stock and posts the ledger.
- `record_payment(p_method, p_amount, p_customer_id?, p_invoice_id?, p_reference?, p_notes?) → uuid`: cash is confirmed (cashier-attested); every other method is `pending_verification`.
- `verify_payment(p_payment_id, p_evidence, p_reference)`: needs `payments.verify`; evidence must be bank_statement, cheque_cleared or card_settlement.
- `confirm_gateway_payment(...)`: **service_role only** (future UPI webhook Edge Function), amount-checked and idempotent.
