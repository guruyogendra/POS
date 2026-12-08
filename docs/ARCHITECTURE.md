# Architecture

## Overview

```
Browser (React SPA on Netlify)
   │  supabase-js (publishable key + user JWT)
   ▼
Supabase
   ├─ Auth      : staff login (email/password); roles are stored in the DB
   ├─ PostgREST : CRUD on tables, protected by Row Level Security
   ├─ RPC       : Postgres functions for atomic business operations (billing, stock, ledger)
   ├─ Realtime  : live stock and payment-status updates to the POS
   └─ Edge Fns  : anything needing secrets (UPI gateway, webhooks, PDFs)
```

**Principle:** the browser is untrusted. Totals, taxes, stock deductions, ledger postings,
interest and payment confirmation are computed and enforced in Postgres functions or
Edge Functions. The UI only displays them and submits intents.

## Folder structure

```
src/
  app/              App root, providers, router
  components/
    ui/             shadcn/ui primitives (generated; edit sparingly)
    layout/         App shell, sidebar, header
    common/         Shared app-level components (PageHeader, loaders, placeholders)
  config/           env validation, app constants, navigation, business-rule defaults
  features/<module> One folder per business module (components, hooks, api, schemas)
  hooks/            Cross-feature React hooks
  lib/              Supabase client, query client, formatting, utils
  pages/            Route-level pages that are not tied to a feature (404)
  types/            Generated database types and shared types
supabase/
  config.jsonc      Local Supabase stack configuration
  migrations/       SQL migrations (source of truth for the schema)
  functions/        Edge Functions (Deno)
docs/               Project documentation
```

### Feature module convention

```
features/products/
  api.ts            Supabase queries/mutations (typed with Database types)
  queries.ts        TanStack Query hooks (useProducts, useCreateProduct…)
  schemas.ts        Zod schemas for forms and validation
  components/       Feature-specific components
  ProductsPage.tsx  Route entry (lazy-loaded from router)
```

## Conventions

- Import alias `@/` maps to `src/`.
- Server state goes in TanStack Query. Avoid global client stores unless a real need appears (the POS cart may need one).
- Validate every form with Zod, and enforce the same constraints again in the database.
- Money: store as `numeric(14,2)` in Postgres and treat it as server-computed. Use JS numbers only for display.
- Quantities: meters as `numeric(12,3)`, pieces as integers.
- Dates: store `timestamptz`, display in `Asia/Kolkata`.
- Regenerate `src/types/database.types.ts` after every migration.

## Security model

- Only the **publishable (anon) key** is in the frontend. The service-role/secret key is used only
  in Edge Functions via Supabase secrets.
- **RLS is on for every table.** Policies check the user's role (planned: `owner`, `manager`,
  `cashier`, `storekeeper`, `accountant`) from a `profiles`/`user_roles` table.
- No public sign-up in production. Staff accounts are created or invited by an owner.
- UPI payments are confirmed only by a verified gateway webhook or a server-side status check.
  The app has no client-side or mocked confirmation.
- Never commit `.env*` files (they are already git-ignored, except `.env.example`).
