# Phase 1 report: database design and implementation

**Status:** complete as SQL and tested on PGlite. **Not yet applied to Supabase** (setup is scheduled for the
next session; see `TOMORROW_SUPABASE_SETUP.md`).

## Delivered

- 9 migrations (`supabase/migrations/20261209000100` … `000900`): 33 tables, 10 views, 22 public RPC
  functions, private `app` helpers, 15 enum types.
- The requested scope: organizations, stores, user profiles, roles & permissions, business settings,
  product categories, textile products, fabric counts, variants (colour/width/design/quality), units, pricing
  (retail/wholesale with history and minimum prices), customers, suppliers and warehouses. It also covers the
  inventory, sales, payments, credit and ledger schema needed by later phases.
- Primary keys, composite tenant-safe foreign keys, CHECK constraints (formats for GSTIN, PAN, PIN code,
  phone, HSN and SKU; non-negative stock; invoice arithmetic; payment evidence), unique and partial-unique indexes,
  trigram search indexes.
- RLS on every table, permission helpers, security-definer business functions with row locking.
- `src/types/database.types.ts` generated from the migrations (`scripts/gen-db-types.ts`, interim until
  `supabase gen types` can run against the hosted project).
- ERD and table reference: `docs/DATABASE_SCHEMA.md`.

## Verification (executed)

| Check | Result |
| --- | --- |
| All 9 migrations apply on a fresh database (PGlite 0.6.3, PostgreSQL 19 core) with a Supabase shim | ✅ |
| `supabase/tests/database.test.ts`: 40 tests (RLS on every table, anon denied, role matrix parity, bootstrap once, staff management, last-owner protection, settings permissions, GSTIN check, catalogue, price history, attribute-type trigger, roll receipt, no direct stock writes, negative-stock constraints, append-only journals, sale 100 m → 87.5 m, **SQL invoice totals = TypeScript totals**, rollback on oversell, negotiated/minimum price, discount limits, credit sale 90-day due date, pending UPI not credited, verification, gateway confirmation service-role-only + amount check + idempotency, cash allocation, **SQL interest = TypeScript interest**, credit limit, cancellation restores stock, transfers, damage, remnants, journal reconciliation, save_product, views) | ✅ 40/40 |
| `supabase/tests/api.test.ts`: 9 tests of the ERP API layer over the same SQL | ✅ 9/9 |

## Bugs found and fixed by these tests

1. `app.next_invoice_number`: an output-column name clashed with a table column ("ambiguous column").
2. The default invoice format `INV/2026-27/00001` was **17 characters**, over the GST limit of 16. Invoice numbers now use the
   short FY label (`INV/26-27/00001`), and a CHECK constraint prevents formats that can't fit.

## Not verified (needs hosted Supabase)

- Real Supabase Auth JWTs, the PostgREST request path, Supabase's own role grants and default privileges,
  PostgreSQL 15/17 server behaviour (PGlite uses a newer core), Supabase Security Advisor output.
- True multi-connection concurrency (PGlite is single-connection). Locking is designed in and
  CHECK constraints are the backstop, but parallel-transaction tests need a real server.
