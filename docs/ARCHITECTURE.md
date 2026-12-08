# Architecture

## Overview

```
Browser (React SPA, Netlify)
  │  ErpApi (src/data/erp-api.ts) ── written once against a typed DbPort
  │        ├─ supabase-adapter.ts   → supabase-js (PostgREST + RLS)        [production]
  │        └─ src/preview/*         → PGlite in the browser (same SQL)     [dev preview only]
  ▼
Supabase
  ├─ Auth      : staff email/password login; profile + role in public.profiles
  ├─ PostgREST : reads of tables/views, guarded by RLS
  ├─ RPC       : SECURITY DEFINER functions for every money/stock change
  ├─ Realtime  : (planned) live stock / payment status in POS
  └─ Edge Fns  : (planned) UPI gateway intent + signed webhook → confirm_gateway_payment()
```

**Principle:** the browser is untrusted. The UI previews calculations with the pure domain layer;
the database recalculates and enforces everything (prices, GST, discounts, stock, credit, payments).

## Layers

| Layer | Location | Responsibility | Tests |
| --- | --- | --- | --- |
| Domain | `src/domain/` | Pure TypeScript: exact integer money (paise), quantities (milli-units), rolls, piece stock, pricing, GST, invoices, credit/interest (Actual/365), allocation, ledger, FY/invoice numbering, permissions, amount in words | unit tests (`*.test.ts`) |
| Data | `src/data/` | `DbPort` (typed by generated DB types), Supabase adapter, `ErpApi` (row ↔ model mapping, RPC calls), error normalisation | API integration tests on PGlite (`supabase/tests/api.test.ts`) |
| Database | `supabase/migrations/` | Schema, RLS, SQL functions; mirrors domain rounding exactly | SQL integration tests on PGlite (`supabase/tests/database.test.ts`), incl. parity checks vs. the domain layer |
| Features | `src/features/<module>/` | Pages, dialogs, TanStack Query hooks per module | pure helpers unit-tested; UI smoke-tested in headless Edge |
| App shell | `src/app`, `src/components` | Router, providers, layout, shared UI | — |
| Preview | `src/preview/` | DEV ONLY: PGlite + migrations + labelled sample data; never in production builds | seed exercised by API tests |

## Folder structure

```
src/
  app/                App.tsx (providers), router.tsx
  components/ui/      shadcn/ui primitives
  components/common/  PageHeader, QueryState/EmptyState, FormField, NativeSelect, loaders
  components/layout/  AppShell (permission-filtered nav), PreviewBanner
  config/             env (zod), app constants, navigation (+permissions), business-rule defaults
  data/               db-port, supabase-adapter, erp-api, models, errors, api-context
  domain/             pure business logic + unit tests
  features/
    auth/             AuthProvider (status machine), Login, Setup (bootstrap), guards
    dashboard/        role-aware KPIs
    products/         catalogue list/detail/form, masters (categories, counts, attributes, HSN, bulk rules)
    inventory/        rolls, stock levels, movements, receive/damage/adjust/transfer, Code 39 labels, warehouses, suppliers
    sales/            POS (pos-logic.ts + UI), invoice document, invoices list/detail
    customers/        customers, ledger, credit overview, payments (record/verify/reject)
    settings/         business profile, GST & rates, invoices, FY/currency, credit rules, inventory, discount limits, staff
    profile/          own profile
  preview/            dev-only PGlite preview
  types/              database.types.ts (generated)
supabase/
  migrations/         9 SQL migrations (source of truth)
  tests/              PGlite harness + Supabase shim + DB/API integration tests
scripts/
  gen-db-types.ts     interim type generator (PGlite introspection)
  ui-smoke/cdp.mjs    headless-Edge driver for UI smoke tests
```

## Key flows

**Sale (POS):** cart → `evaluateCart()` (domain) previews totals → `create_sales_invoice(payload)` locks
customer + rolls/pieces, re-reads prices, validates permissions/minimums/limits/credit, computes GST,
numbers the invoice, deducts stock, writes movements + ledger — all in one transaction → POS records the
payment with the **server** total (cash confirmed, others pending verification).

**Payment verification:** pending payment → accountant `verify_payment(evidence, reference)` →
`app.apply_confirmed_payment()` allocates (own invoice, then oldest due) and credits the ledger.

**Interest:** computed on demand (`calculate_invoice_interest` / domain `computeOverdueInterest` — identical
results, tested) and posted to the ledger explicitly (`post_invoice_interest`, idempotent).

## Conventions

- Import alias `@/` → `src/`. Server state in TanStack Query (keys prefixed by module).
- Money in the UI models is rupees (2 dp numbers); convert with `rupeesToPaise()` before arithmetic.
- Forms: react-hook-form + zod v4; database CHECKs duplicate the important rules.
- Every page declares its permissions (`RequirePermission`); nav items too (`config/navigation.ts`).
- Native `<select>` (`NativeSelect`) for form selects: accessible and automatable.
- After changing SQL: `npm run test:db`, `npm run db:types:local` (or `npm run db:types` once linked).

## Toolchain

Vite 7 + `@rollup/wasm-node`, TypeScript 6, ESLint, Vitest 5, PGlite (tests/preview). Chosen to work with
Windows Smart App Control enabled — see `TOOLCHAIN_COMPATIBILITY.md`.
