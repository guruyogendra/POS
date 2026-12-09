# GST calculation rules — Guru Prasad Textiles ERP

This describes exactly how the application calculates GST on retail and wholesale bills. The calculation exists twice and both copies produce identical results (tested):

- **Database (authoritative):** `create_sales_invoice()` in `supabase/migrations/20261210000600_dual_pos_gst.sql`. It re-reads prices and GST rates and recalculates everything when an invoice is saved.
- **Browser (preview only):** `src/domain/gst.ts`, `src/domain/invoice.ts` and `src/domain/gst-treatment.ts`. These show the cashier the same numbers before saving.

> **Nothing here is tax advice.** GST rates, HSN codes, the price basis per channel and the treatment of special cases must be confirmed by the owner's accountant. The application never ships a GST rate, HSN code or GSTIN: all of them are entered by the business.

## 1. Price basis per selling channel

| Channel | Setting (Settings → GST/invoice) | Default | Meaning |
|---|---|---|---|
| Retail | `retail_prices_include_tax` | **On** | The shelf price is what the customer pays. GST is *extracted* from it. |
| Wholesale | `wholesale_prices_include_tax` | **Off** | The wholesale price is the taxable value. GST is *added* on top. |

The basis used is stored on every invoice (`prices_include_tax`) so later setting changes never alter issued invoices.

## 2. Formulas (all amounts in paise; each tax component rounded to the paisa)

**GST-inclusive (retail default)**

```
taxable value = round( inclusive amount × 100 / (100 + rate) )
GST           = inclusive amount − taxable value        (never added again)
intra-state:  CGST = round(GST / 2),  SGST = GST − CGST
inter-state:  IGST = GST
```

**GST-exclusive (wholesale default)**

```
taxable value = amount after discounts
intra-state:  CGST = round(taxable × rate / 200),  SGST = same
inter-state:  IGST = round(taxable × rate / 100)
line total    = taxable value + GST
```

Rounding is "half away from zero" to 2 decimals in both the database and TypeScript.

### Worked examples (rates are illustrations, not configured values)

| Case | Price | Rate | Taxable value | CGST | SGST | IGST | Customer pays |
|---|---|---|---|---|---|---|---|
| Retail, inclusive | ₹400.00 | 5% | ₹380.95 | ₹9.53 | ₹9.52 | — | **₹400.00** |
| Retail, inclusive | ₹400.00 | 12% | ₹357.14 | ₹21.43 | ₹21.43 | — | **₹400.00** |
| Retail, inclusive | ₹400.00 | 18% | ₹338.98 | ₹30.51 | ₹30.51 | — | **₹400.00** |
| Retail, inclusive (e.g. Ramraj 2 in 1 retail price) | ₹450.00 | 5% | ₹428.57 | ₹10.72 | ₹10.71 | — | **₹450.00** |
| Wholesale, exclusive (e.g. Ramraj 2 in 1 wholesale price) | ₹400.00 | 5% | ₹400.00 | ₹10.00 | ₹10.00 | — | **₹420.00** |
| Wholesale, exclusive | ₹400.00 | 12% | ₹400.00 | ₹24.00 | ₹24.00 | — | **₹448.00** |
| Wholesale, exclusive | ₹400.00 | 18% | ₹400.00 | ₹36.00 | ₹36.00 | — | **₹472.00** |
| Wholesale, other state | ₹350.00 × 2 | 18% | ₹700.00 | — | — | ₹126.00 | **₹826.00** |

The Ramraj 2 in 1 rows show the arithmetic only. **No GST rate or HSN code is set for that product**, and none will be set until the owner enters them. Until then it cannot be billed: the system stops with "no GST rate is configured".

## 3. Order of calculation (per invoice)

1. Line gross = quantity × unit price (the list price for the channel, or an authorised negotiated price).
2. Line discount (% and/or ₹), checked against minimum prices and role discount limits.
3. Bill discount: split across lines in proportion to their value (largest-remainder, to the paisa).
4. GST per line on the discounted amount (formulas above).
5. Totals = sums of the line values.
6. Round-off to the nearest rupee, if enabled (`round_off_invoice_total`). The difference is shown as "Round off".

A discount on a GST-inclusive retail bill reduces the amount the customer pays, and the GST inside it falls proportionally. On an exclusive wholesale bill, a discount reduces the taxable value before GST.

The database enforces `grand_total = taxable + CGST + SGST + IGST + round_off`.

## 4. CGST + SGST or IGST? (place of supply)

Supply type = **intra-state** (CGST + SGST) when the place of supply equals the seller's state, otherwise **inter-state** (IGST).

| Bill | Place of supply used |
|---|---|
| Retail, walk-in (no registered buyer) | The shop's state (over-the-counter sale), unless an explicit place of supply is chosen for delivery elsewhere. **An explicit other state is flagged for owner/accountant review.** |
| Retail or wholesale with a registered buyer (GSTIN) | Explicit choice, else the customer's state, else the GSTIN's first two digits. |
| Wholesale, unregistered buyer | Explicit choice, else the customer's state. **If neither is known, billing stops: "Place of supply is missing".** |

The seller's state is the store's state code if a store is used, else the business state code in Settings. Without it, billing stops.

## 5. When billing is stopped (cannot determine tax treatment)

| Situation | Message |
|---|---|
| Business state code not set | Set the business state code in Settings |
| Product has no GST rate | No GST rate is configured for this product |
| GST rate not yet in force on the invoice date | The GST rate is not in force yet |
| Wholesale bill without a customer | Select the wholesale customer |
| Wholesale bill with no place of supply | Place of supply is missing |
| Buyer GSTIN fails format/checksum | Customer GSTIN fails the format/checksum check |
| B2B bill and the business GSTIN is not set | A B2B tax invoice cannot be issued |
| B2B bill and a product has no HSN code | HSN code is required on a B2B tax invoice |

## 6. Invoice kind and labelling

- **B2B** = the buyer has a GSTIN. **B2C** = no buyer GSTIN (walk-in or unregistered business).
- The document is titled **"Tax Invoice"** only if the business GSTIN was on record when the invoice was issued. Otherwise it says **"Invoice"** and carries a red note, and the invoice is flagged `seller_gstin_missing` for review.
- Each invoice keeps a snapshot of the seller GSTIN, legal name, buyer GSTIN, buyer state, place of supply, tax basis and every line's rate and amounts. Later edits to settings, customers or products never change an issued invoice.

## 7. GSTIN validation — what it does and does not prove

- Checked: the 15-character structure, the PAN segment, `Z` in position 14, and the mod-36 check character. It also checks that the first two digits match the customer's state and that characters 3–12 match the PAN when both are entered.
- **Not checked:** whether the GSTIN is registered, active or belongs to that business on the GST portal. Verify new wholesale customers on the GST portal.

## 8. GST rate management (Settings → GST rates)

- Rates are created by the owner (`settings.manage`). There are no presets.
- A rate's value is changed only with **"Change rate"**: a new rate, an effective date of today or later (never backdated) and a mandatory reason. Every change is kept in an append-only history (who, when, why).
- Billing uses the version in force on the invoice date. A change scheduled for a future date does not affect today's bills.
- Changes to a product's HSN code or GST rate are recorded in `product_tax_history`.

## 9. Not implemented — needs owner/accountant decision

- **Cess:** no cess columns. Textiles normally attract no cess; add it only if the accountant requires it.
- **Credit notes / sales returns:** an invoice can be cancelled in full (stock is restored). Partial returns via GST credit notes are not built.
- **E-invoicing (IRN/QR) and e-way bills:** not integrated. Check whether turnover thresholds apply.
- **B2C large inter-state reporting (B2CL)** and GSTR-1 export: not built. The data needed (kind, place of supply, rate-wise totals) is stored per invoice.
- **HSN digits:** the system accepts 4, 6 or 8 digits. The accountant should confirm how many digits the business must print (turnover-based).
- **Rate-wise discounts and schemes**, tax-inclusive wholesale for specific customers, and composition scheme: not supported. The tax basis is per channel only.

## 10. Items requiring confirmation before go-live

1. GST rate for every product category, and its HSN code.
2. Retail = GST-inclusive and wholesale = GST-exclusive (the defaults), or something else.
3. Rounding of the invoice total to the nearest rupee (default on).
4. Business GSTIN, legal name, address and state code (Settings). Until entered, no invoice is labelled a tax invoice and B2B billing is blocked.
5. How deliveries to other states from the retail shop should be billed (currently allowed with a review flag).
