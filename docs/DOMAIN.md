# Domain & Business Rules

This document records requirements. **It contains no real prices, GST rates or business data.**
Those are entered by the business through the app and stored in the database.

## Confirmed requirements (from the business owner)

| Rule                     | Value                                   | Where it lives (planned)      |
| ------------------------ | --------------------------------------- | ----------------------------- |
| Default credit period    | 90 days                                  | `settings` table, per-customer override |
| Overdue interest         | 18% per annum                            | `settings` table, per-customer override |
| Price lists              | Separate retail and wholesale prices     | per product variant           |
| Discounts                | Line and bill discounts, negotiated prices | per invoice line, permission-controlled |
| Invoices                 | GST-compliant tax invoices               | Postgres + PDF Edge Function  |
| Payments                 | Cash, UPI dynamic QR, credit             | `payments` table + gateway    |

## Core concepts

- **Product → Variant:** a fabric product (e.g. a quality or design) has variants by
  attributes such as count, width, color or design. Price, HSN code and tax rate attach at the level the business decides.
- **Fabric count:** a yarn count attribute of the fabric. It is a variant attribute, not free text.
- **Unit of measure:** each variant is sold either by **meter** (decimal) or by **piece** (integer).
- **Roll:** a physical roll of a meter-based variant, with a unique ID or barcode, original length,
  remaining length, warehouse and status. A cut sale deducts meters from one specific roll.
- **Warehouse:** stock is always held in a warehouse. Transfers move rolls or pieces between warehouses.
- **Stock movement:** an append-only record of every change (purchase, sale, return, transfer,
  adjustment). Current stock is derived from or reconciled against movements.
- **Customer ledger:** an append-only list of debits (invoices, interest) and credits (payments,
  returns). The balance is derived from it.
- **Supplier ledger:** the same structure for purchases and payments to suppliers.

## Open questions (to confirm before the relevant phase)

1. GST: GSTIN details, the HSN codes and rates used (entered by the business), intra- vs
   inter-state (CGST+SGST vs IGST), and whether e-invoicing or e-way bill is required.
2. Interest: simple or compound; day-count basis (365 days?); whether interest accrues from the due date;
   whether it is posted automatically to the ledger or applied on demand; and rounding.
3. Credit: per-customer credit limits? Block billing when a customer is over the limit or overdue?
4. Pricing: who may negotiate prices or give discounts, and the maximum discount per role.
5. Rolls: barcode/label format and printer; minimum cut length; handling of short leftover pieces.
6. UPI: which payment gateway or bank (it must provide dynamic QR + webhooks).
7. Invoice numbering: series per financial year or per counter/warehouse.
8. Returns and credit notes policy.
