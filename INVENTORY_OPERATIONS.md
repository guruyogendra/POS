# Inventory operations: daily guide

## One-time setup (owner)

1. **Locations:** Warehouses → add each warehouse (type *Warehouse*) and the shop (type *Retail shop*).
2. **Staff access:** Settings → Staff & roles → *Locations* for each manager and warehouse-staff member.
   Cashiers automatically get the retail shop and can never be given warehouses.
3. **Catalogue:** check categories, brands and sizes under Products → Catalogue masters, then create products or
   import `INITIAL_PRODUCT_IMPORT_TEMPLATE.csv` and approve prices under Products → Price approvals.
4. **Reorder levels** (optional): Inventory → Low stock → set minimum quantities per product and location.
5. **Replenishment reminder** (optional): Settings → Inventory → day of month.

## Opening stock

Opening stock is entered **only from actual counts**:
- Fabric: Inventory → *Receive roll* (one entry per physical roll, with its measured length). The system prints
  a Code 39 roll label.
- Packaged goods: Inventory → *Receive pieces* (whole numbers) at the right location.

Use a reference such as `OPENING-2026-12` so opening entries can be found in the movement history.

## Daily work

| Task | Where | Notes |
| --- | --- | --- |
| Retail sale | Billing / POS → *Retail* | Only retail-shop stock is offered; meters are cut from a chosen shop roll |
| Wholesale sale | Billing / POS → *Wholesale* | Only warehouse stock; select the wholesale customer; credit allowed |
| Receive purchase | Inventory → Receive roll / Receive pieces | Into a location you are assigned to |
| Damaged goods | Inventory → Rolls → *Record damage* (partial or whole roll) | Reason required |
| Stock count | Inventory → Stock levels → *Adjust count*; rolls → *Adjust length* | Reason required |
| Low stock | Dashboard card, Inventory → Low stock, POS search markers | Based on reorder levels |

## Monthly replenishment

1. Inventory → Transfers → *New transfer request* (or *Create replenishment request* from Low stock): source = warehouse,
   destination = retail shop, items (pieces or whole rolls), transfer date.
2. Manager/owner **approves**.
3. Warehouse staff **dispatch**. Stock leaves the warehouse and shows as *in transit*.
4. The shop side **receives**. Stock appears in the retail shop.

All four steps are timestamped with the responsible person. See `WAREHOUSE_RETAIL_FLOW.md`.

## Reports (Reports page)

Total business stock, warehouse vs retail, by product / brand / category / size, low stock, monthly transfers,
adjustment history, damaged stock, inventory valuation (cost × quantity; items without a cost are listed as "cost
not set" and never estimated). Every figure comes from live database records and only covers the locations you
may access. Meters and pieces are always shown separately.

## Things the system prevents

- Selling or transferring more than is available (negative stock).
- A cashier seeing or selling warehouse stock, even through direct API calls.
- Staff touching stock at locations they aren't assigned to.
- Editing or deleting history: movements are append-only. Mistakes are fixed with a correcting adjustment.

## Screens (updated 2026-12-09)

- **Retail Inventory** (`/inventory/retail`) shows only retail-shop locations: stock levels, rolls, movements, low stock, receiving and adjustments.
- **Warehouse Inventory** (`/inventory/warehouse`) does the same for warehouse locations. It is hidden from cashiers, and the database refuses them anyway.
- **Stock Transfers** (`/inventory/transfers`) is the request → approve → dispatch → receive workflow, on its own page. `?open=<id>` opens one transfer.
- `/inventory` remains as a combined view of every location you can access.
- Stock only increases through a documented receipt, a transfer receipt or an approved adjustment. The product catalogue and CSV import never create stock.
