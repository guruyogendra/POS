# POS payments, UPI QR, cash and receipts

Status (2026-12-11):
- Implemented and tested **locally**.
- Migrations `20261211000100_upi_cash_payments.sql` and `20261211000200_exact_paise_upi_verifiers.sql` are **not applied** to hosted Supabase.
- Nothing has been deployed.

## How payment status works (the rule that never changes)

A payment counts towards an invoice **only when it is CONFIRMED**:

| Method | Becomes confirmed when |
|---|---|
| Cash | It is recorded at the counter (cashier-attested) |
| UPI (QR) | The **owner or the accountant** verifies the **bank UTR/RRN**, or a verified payment-gateway webhook confirms it (service role only; no gateway is connected yet) |
| Card / bank / cheque | It is verified against the statement or settlement |

None of these confirm a payment:
- a QR code being generated;
- the cashier pressing "Customer has paid";
- the customer saying so or showing a screenshot;
- the browser returning from a UPI app.

These only record a **pending** payment, which is never shown as paid.

## UPI setup (owner)

Settings → **UPI payments**:
- UPI ID (VPA): only the format `name@bank` is checked. That does **not** prove the account is yours.
- Merchant display name: shown in the payer's app.
- Optional business name and phone.
- An **enable** switch. Currency is always INR.

**Show test QR (₹1.00)** builds a QR locally with a "TEST QR - not an invoice" note. Nothing is recorded. Scan it with your own phone to check that the name and UPI ID shown are yours; you don't need to pay.

- The UPI ID is stored in `business_settings`, never in the source code. All staff can read it, because it's printed on every QR.
- Only the owner can change it (database policy `settings.manage`).
- The database re-checks the format, and refuses "enabled" without an ID and name.

## Dynamic UPI QR

1. In Retail or Wholesale POS, choose **UPI QR** (or **Cash + UPI**) and save the bill.
2. The invoice page opens with **Collect payment → UPI QR**. The **server** builds the link:
   - `pa` — configured UPI ID;
   - `pn` — display name;
   - `am` — exact amount still due, two decimals, never rounded to rupees (e.g. `450.75`);
   - `cu=INR`;
   - `tn` — "Invoice <number>";
   - `tr` — a new unique reference per attempt, e.g. `GP261210…`.
3. The QR, exact amount, UPI ID (with Copy), invoice number and QR reference are shown.
4. **New QR** replaces the attempt with a new reference; the old one stops being valid. Asking again without "New QR" returns the same QR, so no duplicate is created.
5. **Customer has paid — record for verification** records a **pending** UPI payment for that exact amount. You can optionally note the UTR from the customer's app; the same UTR can never be used twice.
6. The **accountant or the owner** opens **Payments → Pending verification**. Managers, cashiers and warehouse staff cannot verify or reject UPI payments; the database refuses even a direct call. They match the amount and QR reference with the bank statement, enter the **UTR/RRN** (12–35 letters or digits; a screenshot alone is refused), and confirm. Only then is the invoice paid. Who verified it, and when, is stored.

The amount comes from the server: invoice total − verified payments − pending payments. The browser cannot change it.

## Cash

- Enter the **cash received**, or use the quick buttons: Exact, ₹500, ₹1,000, ₹2,000 and round amounts above the bill. Each button sets the cash received to that amount; it never changes the bill.
- **Change** is calculated in exact paise: ₹500 against ₹450 gives ₹50.00, and ₹500 against ₹450.75 gives ₹49.25.
- Less cash than the amount due blocks a full payment and shows the shortfall.
- Non-numeric or negative values, and more than 2 decimals, are refused.
- The payment stores **cash received** and **change returned**. Only the invoice amount is applied as payment; change is not revenue.
- Replaying the same request (double click or network retry) never records a second payment.

**Part payments**
- **Cash + UPI:** the cash part is recorded now, and a QR is shown for the rest.
- **Wholesale:** "Amount paid now" can be less than the total. The rest goes on credit, but only for customers allowed credit.
- **Never above the balance due:** this is enforced by the database for every payment path.

## Receipts

The invoice page offers **A4 invoice** (the existing GST layout) and **POS receipt** (80 mm). **Print / PDF** uses the browser's printer, or *Save as PDF*.

The receipt shows:
- the business details from Settings, and the GSTIN only if entered;
- invoice number, date and time;
- customer and place of supply;
- each item with quantity, unit price, discount, HSN, GST rate and taxable value;
- the GST breakup and the total.

It also shows each payment, with cash received and change for cash. The UTR is printed **only after verification**.

The status line reads **PAID** only when the verified balance is zero. Otherwise it reads **PAYMENT PENDING VERIFICATION**, **BALANCE DUE** or **CREDIT — BALANCE DUE**. Credit receipts also show the due date. Without a business GSTIN, the document reads "INVOICE / RECEIPT", not "TAX INVOICE".

## Payment gateway (not connected)

`confirm_gateway_payment` already exists:
- service role only;
- the amount must match;
- repeated webhooks are ignored;
- one gateway transaction id can confirm only one payment (unique index in migration 0017).

There is **no provider, no webhook endpoint and no credentials** yet, so there is **no automatic confirmation**. Connecting a provider needs:
- a server-side Edge Function that verifies the provider's signature, amount, currency and reference, then calls `confirm_gateway_payment`;
- the provider secrets stored in Supabase secrets, never in the app.

## Exact paise (owner decision, 2026-12-11)

Invoice round-off is **OFF**: the default is false (migration 0018), and the existing business is switched off. So ₹450.75 stays ₹450.75 on the invoice, the UPI QR (`am=450.75`), the cash payment (₹500 → ₹49.25 change), the receipt and the balance.

GST is still calculated per line and rounded to the paisa, exactly as before. The server's invoice total is the amount every payment function uses.

The setting remains visible in Settings → Invoices, labelled OFF with an explanation. If someone switches it on, totals are rounded and a round-off line is shown.

## Who can do what (enforced in the database)

| Action | Owner | Manager | Cashier | Warehouse | Accountant |
|---|:-:|:-:|:-:|:-:|:-:|
| Change UPI settings | ✔ | | | | |
| Record cash / show UPI QR / note "customer has paid" | ✔ | ✔ | ✔ (retail invoices only) | | ✔ |
| Verify or reject **UPI** payments (UTR) — `payments.verify_upi` | ✔ | | | | ✔ |
| Verify or reject cheque / bank / card payments — `payments.verify` | ✔ | ✔ | | | ✔ |
| See wholesale invoices, payments and QR requests | ✔ | ✔ | | | ✔ |

UPI verification is limited to the owner and accountant (owner decision, 2026-12-11; enforced in `verify_payment` and `reject_payment`). Managers keep every other permission they had.
