# Wholesale POS workflow

**Where:** sidebar → **Wholesale POS** (`/pos/wholesale`).
**Who:** users with `sales.wholesale` (owner, manager). Cashiers cannot open it; the database also rejects wholesale bills from them.
**Colour:** indigo banner "WHOLESALE BILLING".

## What makes it wholesale

| Rule | Enforced in |
|---|---|
| Uses the **wholesale** price of each variant | Database |
| Prices are **GST-exclusive** by default: GST is added on top | Business setting `wholesale_prices_include_tax`; database |
| Stock only from **warehouse** locations the user is assigned to | Database trigger + RLS. "Owner override" requires `sales.alternative_source`. |
| A **customer record is required** (name, state, billing address) | Database: "Select the wholesale customer" |
| **Place of supply** must be known | Database: "Place of supply is missing" |
| B2B: valid buyer GSTIN, business GSTIN set, HSN on every line | Database |

## Billing steps

1. **Top of the screen**:
   - **Wholesale customer**: search by name, phone or GSTIN. The card shows:
     - the business name and contact;
     - the GSTIN, with a "format/checksum OK" mark (not verified with the GST portal); unregistered customers show "B2C invoice";
     - the state, billing address and phone;
     - whether credit is allowed and the credit limit.
   - "New customer" opens Customers.
   - **Place of supply**: defaults to the customer's state (or the GSTIN state). You can change it, e.g. for goods delivered to another state. The screen shows "Same state → CGST + SGST" or "Inter-state → IGST".
   - **Invoice type**: B2B tax invoice (buyer has a GSTIN) or B2C.
   - **Dispatch from (warehouse)**: preferred warehouse for new lines. Each line can still be changed.
2. **Products** (left):
   - search or scan, with category and brand filters;
   - prices show "excl. GST" and stock **in the warehouse**.
3. **Wholesale cart** (right). Each line shows:
   - warehouse or roll, quantity, negotiated price (if permitted) and discount % or ₹;
   - **taxable value, GST and line total**.
   "Apply agreed prices" fills in the customer's negotiated price list. Minimum prices and role limits still apply.
4. **Totals**:
   - gross and discount;
   - **taxable subtotal**;
   - GST per rate (CGST x% + SGST x%, or IGST);
   - round-off and **invoice total**;
   - amount paid now and **balance due**.
5. **Payment & credit**:
   - Cash, UPI, bank transfer, cheque or card. Leave "Amount paid now" blank for full payment, or enter a part payment: the rest goes on credit. Part payments are allowed only for customers with credit enabled; the credit limit and overdue rules are enforced by the database.
   - **Full credit** records no payment; the invoice is due after the customer's credit days.
   - Non-cash payments stay **pending verification** until an accountant verifies them.
6. **Preview & save**:
   - Check the B2B invoice, then save.
   - The database re-prices, recalculates GST and checks stock, credit and permissions. It assigns the number and deducts warehouse stock atomically.

## Wholesale invoice (printed)

Supplier details, buyer name, address, state and GSTIN, invoice number and date, and place of supply. Each line shows HSN, quantity, **rate (excl. GST)**, discount, taxable value, GST %, CGST/SGST or IGST, and total. Below the lines: an HSN/rate tax summary, total GST, round-off, invoice total, amount in words, and paid/balance.

Example (illustrative 5% rate): Ramraj-style dhoti at the wholesale price ₹400 → taxable ₹400.00 + CGST ₹10.00 + SGST ₹10.00 = **₹420.00**.

## Customer GST details (Customers → Add / Edit)

Fields:
- business name and contact name;
- GSTIN (optional; checked for format and checksum) and PAN (optional; must match GSTIN characters 3–12);
- state (filled from the GSTIN), billing address, phone and email;
- customer type, credit allowed, credit limit, credit days and interest rate.

A customer without a GSTIN always gets a B2C invoice. **Never enter a GSTIN you have not confirmed** — a B2B invoice must not carry invented or unverified GSTINs.

## Safety

- The same request key protects against double billing (see RETAIL_POS_WORKFLOW.md).
- Warehouse stock rows are locked during the sale. Overselling rolls back the whole invoice.
- A manager can sell only from warehouses assigned to them (Settings → Staff → locations).
