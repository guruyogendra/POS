# Retail POS workflow

**Where:** sidebar → **Retail POS** (`/pos/retail`). Cashiers opening `/pos` go straight here.
**Who:** anyone with `sales.create` (owner, manager, cashier).
**Colour:** green (emerald) banner "RETAIL BILLING".

## What makes it retail

| Rule | Enforced in |
|---|---|
| Uses the **retail** price of each variant | Database (re-reads `product_prices` tier `retail`) and screen |
| Prices are **GST-inclusive** by default: the customer pays the shelf price | Business setting `retail_prices_include_tax`; database |
| Stock only from **retail-shop** locations | Database trigger `guard_sale_line_channel` + RLS. Only an owner with `sales.alternative_source` may tick "Owner override". |
| Cashiers never see warehouse stock | RLS (`can_access_location`). Cashiers have `inventory.retail_locations` only. |

## Billing steps

1. **Find the product**:
   - scan the barcode, or type the SKU and press Enter (adds it directly; scanning the same piece item again adds +1);
   - or tap a category or brand chip and then a product card.
   - Products with several variants (size, colour, dimension…) open a variant chooser.
   - Cards show the retail price "incl. GST" and the stock **in the shop**. Out-of-stock items cannot be added. Low-stock items are marked.
2. **Adjust the cart**:
   - Use − / + for pieces. Metre items show the roll they are cut from; change metres under "Change metres / discount".
   - The stock location is picked automatically (retail-shop locations only).
   - Authorised discounts are under "Discount / special price". Role limits and minimum prices are enforced by the database.
3. **Customer** (optional):
   - Leave as "Walk-in customer" or type a name.
   - You can also attach an existing customer, e.g. for credit or a registered buyer who wants a B2B invoice.
4. **Payment**:
   - **Cash** (enter cash received to see change), **UPI**, **Card** or **Bank**.
   - Non-cash payments are recorded as **pending verification** until an accountant verifies them. No payment gateway is connected.
   - Credit appears only for a customer allowed credit.
5. **Complete sale**:
   - One click saves. The 👁 button previews the invoice first.
   - The database re-prices, recalculates GST, assigns the invoice number and deducts shop stock in one transaction, then the invoice opens for printing.

## What the customer sees (totals panel and printed invoice)

Price (incl. GST) × quantity, discount, GST rate, taxable value, GST included (CGST + SGST, or IGST), round-off and **Amount payable**. The amount payable equals the shelf price minus permitted discounts, ± round-off.

Example (illustrative 5% rate): 2 × ₹450 → taxable value ₹857.14 + CGST ₹21.43 + SGST ₹21.43 = **₹900.00 payable**.

## Safety

- **No double billing:** each bill carries a request key. If the network drops and "Complete sale" is pressed again for the same bill, the database returns the original invoice and does not bill or deduct stock twice. A payment is never recorded twice automatically for the same invoice.
- **No overselling:** stock rows are locked during the sale, and insufficient stock rolls back the whole bill.
- **Delivery to another state:** under "Bill discount, notes, delivery to another state…". Choosing another state switches to IGST and **flags the invoice for review**.
- **Returns / cancellations:** a whole invoice can be cancelled by a user with `sales.cancel` (owner, manager) with a reason. Stock is restored and the invoice remains in history marked CANCELLED. Partial returns (credit notes) are not built yet.

## When the screen refuses to bill

See GST_CALCULATION_RULES.md §5, e.g. no GST rate on the product, or the business state code not set.
