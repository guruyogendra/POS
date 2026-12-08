# Roadmap

Built incrementally. Each phase ends with type-check, lint and build passing, plus migrations
applied locally.

| Phase | Scope | Status |
| ----- | ----- | ------ |
| 0 | **Foundation:** Vite/React/TS, Tailwind + shadcn/ui, Supabase client, auth, app shell, docs, Netlify config | ✅ Done |
| 1 | Users and roles (`profiles`, RLS helpers), business settings (credit days, interest, GSTIN, tax rates), product catalog (products, variants, counts, retail/wholesale prices, HSN) | Planned |
| 2 | Warehouses, rolls, stock movements, meter/piece inventory, transfers, barcode labels | Planned |
| 3 | Billing/POS: retail and wholesale invoices, discounts, negotiated prices, GST calculation in Postgres, invoice numbering, PDF | Planned |
| 4 | Customers, customer ledger, credit sales, due dates, overdue interest, statements | Planned |
| 5 | Payments: cash/UPI receipts, UPI dynamic QR through a gateway with webhook verification (Edge Functions), Realtime status in the POS | Planned |
| 6 | Suppliers, purchase orders, goods receipt into rolls, purchase bills, supplier ledger | Planned |
| 7 | Analytics: sales, stock aging, receivables aging, margins | Planned |
| 8 | Hardening: tests, audit log, backups, performance, production deployment | Planned |
