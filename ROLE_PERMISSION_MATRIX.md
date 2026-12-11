# Role & permission matrix

Source of truth: the `role_permissions` table (migrations 0002 and 0012) mirrored in
`src/domain/permissions.ts`. A database test fails if the two ever differ. **Every rule below is enforced in
PostgreSQL** (RLS policies, `SECURITY DEFINER` functions and triggers). Hiding a menu item in the UI is only
for convenience.

## Location access (who can see and change which stock)

| Role | Locations | How |
| --- | --- | --- |
| Owner | All warehouses + retail shop | `inventory.all_locations` |
| Manager | Only locations the owner assigns | `staff_location_access` (Settings → Staff & roles → Locations) |
| Warehouse staff | Only assigned locations | `staff_location_access` |
| Cashier | All **retail** locations, never warehouses | `inventory.retail_locations`. Assigning a cashier to a warehouse is rejected, and existing assignments to warehouse-type locations are ignored |
| Accountant | All locations, **read-only** (for valuation and reports) | `inventory.all_locations`, without any stock-changing permission |

Enforcement points:
- **Reads:** RLS on `rolls`, `piece_stock`, `stock_movements`, `stock_transfers`, `stock_transfer_items`,
  `stock_reorder_levels`, `warehouses` and `warehouse_locations` uses `app.can_access_location(warehouse_id)`. Every
  view (`variant_stock`, `inventory_position`, `low_stock`, `roll_details`, …) is `security_invoker`, so the same filter applies.
- **Writes:** a trigger on the immutable movement journal (`stock_movements`) rejects any stock change at a
  location the caller can't access. That covers receiving, damage, adjustments, transfers, sales and cancellations.
- **Sales channel:** a trigger on `sales_invoice_lines` blocks retail sales from warehouse stock and
  wholesale sales from retail stock, unless the caller has `sales.alternative_source` (owner only).

## Permission matrix

| Permission | Owner | Manager | Cashier | Warehouse staff | Accountant |
| --- | :-: | :-: | :-: | :-: | :-: |
| settings.view | ✔ | ✔ | | | ✔ |
| settings.manage | ✔ | | | | |
| users.view | ✔ | ✔ | | | |
| users.manage (staff, roles, **location assignments**) | ✔ | | | | |
| catalog.view | ✔ | ✔ | ✔ | ✔ | ✔ |
| catalog.manage (products, brands, attributes, import) | ✔ | ✔ | | | |
| pricing.manage (prices, approve suggestions, customer prices, costs) | ✔ | ✔ | | | |
| costs.view (purchase cost, valuation) | ✔ | ✔ | | | ✔ |
| customers.view / customers.manage | ✔ / ✔ | ✔ / ✔ | ✔ / ✔ | | ✔ / – |
| suppliers.view / suppliers.manage | ✔ / ✔ | ✔ / ✔ | | ✔ / – | ✔ / ✔ |
| warehouses.manage (create locations, set type) | ✔ | ✔ | | | |
| inventory.view | ✔ | ✔ | ✔ (retail only) | ✔ (assigned) | ✔ (read-only) |
| inventory.receive | ✔ | ✔ | | ✔ | |
| inventory.adjust (damage, counts, reorder levels) | ✔ | ✔ | | ✔ | |
| inventory.transfer (request, dispatch, receive) | ✔ | ✔ | | ✔ | |
| **transfers.approve** (approve/reject, direct transfer) | ✔ | ✔ | | | |
| inventory.all_locations | ✔ | | | | ✔ |
| inventory.retail_locations | ✔ | | ✔ | | |
| sales.view / sales.create | ✔ / ✔ | ✔ / ✔ | ✔ / ✔ | | ✔ / – |
| sales.wholesale | ✔ | ✔ | **–** (removed: retail bills only) | | |
| sales.negotiate_price | ✔ | ✔ | ✔ | | |
| sales.approve_below_minimum | ✔ | ✔ | | | |
| **sales.alternative_source** (sell from the other channel's stock) | ✔ | | | | |
| sales.cancel | ✔ | ✔ | | | |
| payments.record | ✔ | ✔ | ✔ | | ✔ |
| payments.verify | ✔ | ✔ | | | ✔ |
| **payments.verify_upi** (verify / reject UPI payments; migration 0018) | ✔ | **–** | | | ✔ |
| credit.view / credit.manage | ✔ / ✔ | ✔ / ✔ | **– / –** (removed, migration 0016) | | ✔ / ✔ |
| **finance.view_wholesale** (wholesale invoices, payments, customers, balances, agreed prices) | ✔ | ✔ | **–** | | ✔ |
| reports.view | ✔ | ✔ | | | ✔ |

## Typical duties

| Task | Who |
| --- | --- |
| Retail bill at the shop | Cashier (retail stock only) |
| Wholesale order from the warehouse | Owner, or a Manager assigned to that warehouse |
| Receive goods into a warehouse | Warehouse staff / Manager (assigned), Owner |
| Monthly replenishment | Request: Warehouse staff, Manager or Owner → Approve: Manager (with access to both locations) or Owner → Dispatch: Warehouse staff at the source → Receive: staff with access to the retail shop (Manager / Owner) |
| Approve suggested prices | Owner / Manager (`pricing.manage`) |
| Inventory valuation | Owner, Manager, Accountant (`costs.view`) |

## Screens by role (sidebar and route guards — the database enforces the same rules)

| Screen | Needs | Owner | Manager | Cashier | Warehouse staff | Accountant |
| --- | --- | :-: | :-: | :-: | :-: | :-: |
| Retail POS (`/pos/retail`) | sales.create | ✔ | ✔ | ✔ | | |
| Wholesale POS (`/pos/wholesale`) | sales.wholesale | ✔ | ✔ | | | |
| Retail Inventory | inventory.view | ✔ | ✔ | ✔ (retail shop) | ✔ (assigned) | ✔ (read) |
| Warehouse Inventory | inventory.all_locations / receive / transfer / transfers.approve | ✔ | ✔ (assigned) | | ✔ (assigned) | ✔ (read) |
| Stock Transfers | inventory.transfer / transfers.approve / inventory.all_locations | ✔ | ✔ | | ✔ | ✔ (read) |
| GST rate changes (Settings → GST rates) | settings.manage | ✔ | view | | | view |
| Tax basis per channel (Settings → GST) | settings.manage | ✔ | view | | | view |

GST rules enforced in the database for every role (see GST_CALCULATION_RULES.md):
- a wholesale bill needs a customer and a place of supply;
- a B2B bill needs a valid buyer GSTIN, the business GSTIN and HSN codes;
- GST rate changes need `settings.manage`, an effective date (today or later) and a reason;
- the GST rate history is append-only.

Browser-tested in the development preview on 2026-12-09: 43/43 role/page checks passed.

## Wholesale financial isolation (migration 0016)

Cashiers do not hold `finance.view_wholesale`, so RLS shows them:
- retail-channel invoices, invoice lines, payments and allocations only;
- retail customers and their agreed prices only (they also cannot create or edit wholesale customers);
- no customer ledgers, dues or interest, because `credit.view` was removed.

The security-definer functions follow the same rule:
- `record_payment` refuses wholesale invoices and wholesale customers;
- a trigger stops a cashier billing a wholesale customer.

Owner, manager and accountant keep complete financial visibility.
