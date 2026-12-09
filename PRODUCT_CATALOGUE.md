# Product catalogue

## Structure

```
Category (editable) ─┬─ Brand links (editable, advisory — not a hard restriction)
                     └─ Product (code, name, brand, unit meter|piece, HSN, GST rate)
                           └─ Variants (SKU, barcode, size, colour, design, fabric, width, length,
                                        dimension, GSM, quality, fabric count)
                                 ├─ Prices: retail & wholesale (+ minimum price) — history kept
                                 ├─ Purchase cost — history kept, visible with costs.view only
                                 ├─ Customer-specific prices
                                 └─ Bulk discount tiers (by quantity, tier, category/product)
```

## Seeded configuration (migration 0014, editable by the owner)

**Categories:** Bedsheets, Lungi, Dhotis, Towels, Bath towels, Hand towels, Trousers, Vests, Briefs, Cotton
fabrics, Linen fabrics, Silk products, Handloom products, Other textile products. (The earlier placeholder
categories Linen, Cotton, Silk, Handloom and Other were renamed to the matching names. Dhotis kept its id, so
Ramraj 2 in 1 is unaffected.)

**Brands:** Ramraj, Jansons, Poomex, Uthayam, Everyday, Uthsav, Bamboo, RoyalKing.

**Brand ↔ category links:**
- Dhotis and Lungi: Ramraj, Uthayam, Everyday, Uthsav.
- Towels (also Bath towels and Hand towels): Bamboo, RoyalKing.
- Bedsheets: Ramraj, Jansons, Poomex.

Links only order the brand list in the product form. Any brand can still be chosen for any category.

**Size systems:** these are scoped attribute values, and the owner can add more under Products → Catalogue masters → Attributes.

| Category | Values |
| --- | --- |
| Trousers, Vests, Briefs | S, M, L, XL, XXL, XXXL |
| Bedsheets | Single, Double, King size, Queen size (custom sizes as *Dimension* values) |
| Towels, Bath towels, Hand towels | Bath towel, Hand towel, Face towel (dimensions and GSM as separate attributes) |
| Dhotis, Lungi | Length, width, colour, border/design and fabric attributes; add values as needed |

## Prices

| Price | Where | Rules |
| --- | --- | --- |
| Retail | per variant | Live once saved by `pricing.manage` |
| Wholesale | per variant | Same |
| Minimum permitted price | per variant and tier | A negotiated price below it needs `sales.approve_below_minimum` |
| Purchase cost | per variant, with history | `costs.view` to see it, `pricing.manage` to change it; used for valuation; **never invented** |
| Bulk tiers | Catalogue masters → Bulk rules | Applied automatically in the POS unless the cashier enters a discount |
| Customer-specific | Product detail → Customer prices | Pre-filled in the POS as a negotiated price; minimum-price rules still apply |
| **Suggested prices** | `price_suggestions` | **Not live.** Listed under Products → Price approvals as "NEEDS OWNER CONFIRMATION"; the owner approves (optionally editing) or rejects |

Known confirmed product: **Ramraj 2 in 1** (code and SKU `5045000`, Dhotis, piece): retail ₹450, wholesale ₹400.
These prices were already in the database and are unchanged.

## CSV import / export

- Template: `INITIAL_PRODUCT_IMPORT_TEMPLATE.csv` (30 rows). Columns: Product Name, Product Code, Category, Brand, Unit, SKU,
  Barcode, Size, Colour, Design, Fabric, Width, Length, Dimension, GSM, HSN, Purchase Cost, Retail Price,
  Wholesale Price, Price Status, Warehouse Opening Quantity, Retail Opening Quantity, Notes.
- **Price Status:**
  - `CONFIRMED` sets live prices, but only if the importing user has `pricing.manage`.
  - `NEEDS_OWNER_CONFIRMATION` only creates suggestions; it never changes a live price.
- Products are matched by Product Code and variants by SKU, so there are no duplicates. Duplicate SKUs within a file are rejected.
- **Opening quantities are not posted by import.** Enter real counts via Inventory → Receive once they are known.
- Export: Products → Export CSV (the visible list).

## Draft suggestions requiring owner approval

Every row in the template except Ramraj 2 in 1 is a **draft** (`NEEDS_OWNER_CONFIRMATION`). The suggested prices
are indicative (₹60–₹400) and were **not** verified against market or purchase data. Rows likely to fall outside
that range (double and king bedsheets, trousers, silk) have **no** suggested price. Purchase costs are blank.
