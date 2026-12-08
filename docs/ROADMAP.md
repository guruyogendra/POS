# Roadmap

| Phase | Scope | Status (2026-12-09) |
| --- | --- | --- |
| 0 | Foundation, Smart App Control–compatible toolchain | ✅ Done |
| 1 | Database: orgs, roles, settings, catalogue, parties, warehouses (+ inventory, sales and credit schema) | ✅ Built and tested on PGlite · ⏳ apply to Supabase |
| 2 | Auth, protected routes, profiles, 5 roles, role-based UI, staff management | ✅ Built · ⏳ real Supabase login |
| 3 | Business settings (profile, GST, FY, invoices, currency, credit rules, discount limits) | ✅ Built |
| 4 | Product catalogue (list/search/filter, add/edit/detail, masters, price history) | ✅ Built |
| 5 | Inventory and rolls (receive, cut, remnants, damage, adjustments, transfers, movements, Code 39 labels) | ✅ Built |
| 6 | POS and sales (retail/wholesale, pricing engine, bulk/negotiated discounts, GST invoice, payment methods, invoice preview/print, cancellation) | ✅ Built |
| 7 | Customer credit (90-day default, 18% simple Actual/365, partial payments, allocation, ledger, ageing, interest posting) | ✅ Built |
| 5b | UPI dynamic QR via payment gateway + webhook Edge Function | ⏳ Next (needs a gateway decision) |
| 8 | Purchases and supplier ledger | Planned |
| 9 | Analytics | Planned |
| 10 | Hardening: audit log, returns and credit notes, payment reversal, e-invoice, backups, E2E tests | Planned |
