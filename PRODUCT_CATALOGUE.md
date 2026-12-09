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

**Categories:** Bedsheets, Lungi, Dhotis, Towels, Bath towels, Hand towels, Face towels, Trousers, Vests, Briefs,
Cotton fabrics, Linen fabrics, Silk products, Handloom products, Other textile products. (The earlier placeholder
categories Linen, Cotton, Silk, Handloom and Other were renamed to the matching names. Dhotis kept its id, so
Ramraj 2 in 1 is unaffected.) Add or rename categories under Products → Catalogue masters → Categories.

**Brands:** Ramraj, Jansons, Poomex, Uthayam, Everyday, Uthsav, Bamboo, RoyalKing.

**Brand ↔ category links:**
- Dhotis and Lungi: Ramraj, Uthayam, Everyday, Uthsav.
- Towels (also Bath towels, Hand towels and Face towels): Bamboo, RoyalKing.
- Bedsheets: Ramraj, Jansons, Poomex.

Links only order the brand list in the product form. Any brand can still be chosen for any category.

**Variant attributes per category.** The product form shows only the attributes that are normally used for the
category (a "Show all attributes" switch reveals the rest; an attribute that already has a value is always shown).
"Generate variants" offers the same attributes. Which *values* are offered (e.g. S–XXXL only for garments) comes from
the attribute scopes in Catalogue masters → Attributes, where the owner can add more.

| Category (matched by name) | Attributes shown | Seeded values |
| --- | --- | --- |
| Trousers, Vests, Briefs | Size, colour, design, fabric | Size: S, M, L, XL, XXL, XXXL |
| Bedsheets | Bed size, dimensions (W × L), colour, design, fabric | Bed size: Single, Double, Queen size, King size; custom sizes as *Dimensions* values |
| Towels, Bath towels, Hand towels, Face towels | Towel type, dimensions, GSM, colour, design, fabric | Towel type: Bath towel, Hand towel, Face towel |
| Dhotis, Lungi | Length, width, colour, border/design, fabric (no size selector) | Add values as needed |
| Cotton fabrics, Linen fabrics | Colour, design, fabric, width, quality | Add values as needed |
| Anything else (Silk products, Handloom products, Other …) | All attributes | — |

## Prices and GST basis

**Tax basis (business setting, Settings → GST, per channel — not per product):**
retail prices **include GST** by default (the shelf price is what the customer pays) and wholesale prices are
**before GST** by default (GST is added on the bill). Product screens label prices accordingly, e.g.
"Retail ₹450 · incl. GST" and "Wholesale ₹400 · + GST".

**GST rate and HSN are per product.** Products do not all have the same rate. The product list, detail and form
show each product's own GST rate and HSN, or the warnings **GST rate not set** (the product cannot be billed) and
**HSN not set** (B2B / GSTIN invoices need an HSN). The product detail page shows the HSN / GST-rate change history;
changes to a rate's percentage are effective-dated in Settings → GST.

| Price | Where | Rules |
| --- | --- | --- |
| Retail | per variant | Live once saved by `pricing.manage`; GST basis per the setting above |
| Wholesale | per variant | Same |
| Minimum permitted price | per variant and tier | A negotiated price below it needs `sales.approve_below_minimum` |
| Purchase cost | per variant, with history | `costs.view` to see it, `pricing.manage` to change it; used for valuation; **never invented** |
| Bulk tiers | Catalogue masters → Bulk rules | Applied automatically in the POS unless the cashier enters a discount |
| Customer-specific | Product detail → Customer prices | Pre-filled in the POS as a negotiated price; minimum-price rules still apply |
| **Suggested prices** | `price_suggestions` | **Not live.** Listed under Products → Price approvals; the owner approves (optionally editing) or rejects |

The product detail page also shows stock by location (retail shop vs warehouse, only the locations the user may
access) and the full price history per variant.

Known confirmed product: **Ramraj 2 in 1** (code and SKU `5045000`, Dhotis, piece): retail ₹450 (incl. GST),
wholesale ₹400 (+ GST). These prices were already in the database and are unchanged; the import matches this product
by code/SKU and never duplicates it.

## CSV import / export

Template: `INITIAL_PRODUCT_IMPORT_TEMPLATE.csv` (30 rows; also downloadable, header only, from Products → Import CSV).

| Column | Required | Notes |
| --- | --- | --- |
| Product Name | yes | A new product whose name matches an existing product under another code is rejected as a duplicate |
| Product Code | yes | Rows with the same code form one product; an existing code is matched (product details are never changed) |
| Category | yes | Must be an existing category (add it in Catalogue masters first) |
| Brand | no | Must be an existing brand, or blank |
| Variant Label | no | Informational (shown in the preview, added to draft-price notes) |
| Size, Dimension, Colour, Design, Fabric, Width, Length, GSM | no | Attribute values; new values are created for users with `catalog.manage`. A warning is shown when an attribute does not fit the category (e.g. Size on a dhoti) |
| Unit | yes | `meter` or `piece` |
| SKU | yes | Unique; an existing SKU is matched (its attributes and barcode are kept) |
| Barcode | no | Must not be used by another variant or appear twice in the file |
| Retail Price, Wholesale Price | no | Amounts > 0 with up to 2 decimals |
| Tax Basis | no | **Informational.** The basis is a business setting (default "retail incl. GST / wholesale + GST"); a value that differs from the setting is flagged |
| GST Rate | no | Must match the **name** of a GST rate configured in Settings → GST. Blank → the HSN's default rate if one is configured, else "GST rate not set" (flagged; cannot be billed) |
| HSN | no | 4, 6 or 8 digits, and must exist under Catalogue masters → HSN codes; blank → "HSN not set" (flagged) |
| Stock Location | no | **Informational only — no stock is created by import** |
| Price Status | when a price is given | `CONFIRMED` or `DRAFT — OWNER PRICE CONFIRMATION REQUIRED` (legacy `NEEDS_OWNER_CONFIRMATION` is read as draft) |
| Notes | no | Copied into draft price suggestions |

- **CONFIRMED** sets live prices, but only if the importing user has `pricing.manage`; otherwise it becomes a suggestion.
- **DRAFT** prices are **never** live: they become pending price suggestions for the owner in Products → Price approvals.
  A new variant with only draft prices has no live price and cannot be sold until a price is approved.
- An existing product's name, brand, HSN and GST rate are never changed by import (a differing value is shown as a warning).
- The preview validates duplicates (within the file and against existing SKUs, barcodes, product codes and names),
  missing required fields, invalid prices, invalid units, unknown categories/brands/GST rates, invalid HSN format and
  draft prices, and shows a summary (ready rows, errors, new products/variants, matched variants, live prices, draft
  suggestions, products without GST rate / HSN). Rows with errors are skipped. Nothing is saved until you confirm.
- Optional legacy columns still accepted (not in the template): Purchase Cost (`pricing.manage` only),
  Warehouse/Retail Opening Quantity (**shown, never posted**). Enter real counts via Inventory → Receive.
- Export: Products → Export CSV (the visible list).

## Draft suggestions requiring owner / accountant approval

- **Every price** in the template except Ramraj 2 in 1 is a **draft** (`DRAFT — OWNER PRICE CONFIRMATION REQUIRED`).
  The suggested prices are indicative (₹60–₹400) and were **not** verified against market or purchase data. Rows likely
  to fall outside that range (double and king bedsheets, trousers, silk) have **no** suggested price.
- **Every GST rate and HSN** is left blank in the template: the owner/accountant must assign them per product
  (Edit product → GST). Products without a GST rate cannot be billed; B2B invoices also need the HSN.
- Purchase costs, opening stock and stock locations are blank: nothing is invented.
