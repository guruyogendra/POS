# Business assumptions

Every rule below is configurable or easy to change. Items marked **(confirm)** were chosen as sensible
defaults overnight and need the business owner's confirmation. Nothing here is real business data:
no GST rates, HSN codes, prices or GSTIN are built in.

## Given by the owner

- Default credit period **90 days**; overdue interest **18 % per annum**.
- Retail and wholesale prices differ; discounts and negotiated prices are allowed.
- Categories: Linen, Cotton, Silk, Handloom, Dhotis, plus Other (seeded at setup, editable).

## Credit & interest

| Rule | Implementation |
| --- | --- |
| Due date | invoice date + credit days (customer override, else the settings default) |
| Interest type | **Simple** interest, no compounding **(confirm)** |
| Day count | **Actual/365 fixed**: actual days ÷ 365, also in leap years |
| Interest start | the day after *due date + grace days*; grace defaults to 0 **(confirm)** |
| Partial payments | reduce the interest-bearing principal from the **payment date** |
| Rounding | interest is computed exactly and rounded **once** to the paisa |
| Posting | interest is a calculation until a user with `credit.manage` posts it to the ledger (idempotent: only the unposted difference is posted) **(confirm: automatic monthly posting?)** |
| Interest rate on an invoice | captured at sale time (customer override or default), so later setting changes don't alter old invoices |
| Credit limit | blank = unlimited; outstanding (all open invoices) + the new bill must fit |
| Overdue block | optional setting "block new credit while overdue" (off by default) |

## Payments

| Rule | Implementation |
| --- | --- |
| Cash | confirmed immediately ("cashier-attested") |
| UPI / card / bank / cheque | **pending verification** until an accountant/owner verifies with evidence (UTR, statement, cheque clearance) or a future payment-gateway webhook confirms it |
| Allocation order | the payment's own invoice first, then the customer's open invoices with the **oldest due date first** (bills without a due date, e.g. unpaid cash bills, before credit bills) **(confirm)** |
| Excess payment | stays as a credit balance (advance) in the ledger |
| Interest vs principal | payments are allocated to invoice principal; posted interest is settled through the ledger balance **(confirm)** |
| POS payment amount | taken from the **server-computed** invoice total, not the browser preview |

## Pricing & discounts

- The price tier follows the sale type (retail/wholesale). A missing price for that tier blocks the sale (no fallback).
- **Minimum price** per variant and tier: a negotiated price below it needs `sales.approve_below_minimum`.
- **Bulk discount rules** (min quantity → %, optional tier/category/product scope) apply automatically to a
  line unless the cashier enters a discount manually; they are not applied to negotiated prices **(confirm)**.
- Line discount = % then flat ₹; a bill discount is spread across lines in proportion to their value (exact
  largest-remainder split) **before** GST.
- **Role discount limit**: maximum effective discount vs list price (line + bill + negotiation). No limit
  until one is configured; roles with approval permission are exempt **(confirm the limits)**.

## GST

- GST rates are entered by the business and linked to products. A product without a rate cannot be billed.
- Supply type: seller state code (settings or store) vs place of supply (customer's state, overridable)
  → intra-state CGST + SGST (half the rate each) or inter-state IGST.
- Rounding: each tax component per line is rounded to the paisa (half away from zero).
- Tax-inclusive pricing is optional (setting); taxable value is back-calculated.
- The grand total is optionally rounded to the nearest rupee, with a round-off line.
- Invoice number: `PREFIX/26-27/00001` (short FY label), always ≤ 16 characters (GST rule). There is a separate series per
  financial year (and per store if stores are used). Gap-free; cancelled invoices keep their number.
- GSTIN is validated for format and check character only; it is not verified online.
- Not yet covered: e-invoicing (IRN/QR), e-way bills, reverse charge, credit/debit notes, exports.

## Inventory

- Meter-based items are stocked as **individual rolls** (barcode-ready code `RYYMM-000001`); every sale cuts
  from one chosen roll. The system suggests the smallest roll that fits the cut.
- Piece items are stocked per warehouse as whole numbers.
- A **remnant** is a roll shorter than the configured threshold (blank = disabled); remnants can still be sold.
- Damage can be partial (length) or a whole-roll write-off; every adjustment needs a reason.
- Negative stock is impossible (function checks + database CHECK constraints).
- Transfers move whole rolls or piece quantities between warehouses in one transaction.
- Cancelling an invoice returns the meters to the same roll and the pieces to the same warehouse.

## Organisation & users

- One business (organization) per deployment; stores are optional.
- One role per staff member. Staff are invited in Supabase Auth, then added in Settings.
- Financial year starts in April (configurable); currency INR.
