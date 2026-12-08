# Guru Prasad Textiles ERP

A textile ERP and POS for retail and wholesale fabric trading. It covers the catalogue with fabric counts and variants,
roll-level meter inventory and piece stock across warehouses, GST billing, customer credit with overdue interest,
evidence-based payment verification, and customer ledgers.

> **Status (2026-12-09):** the application is built and tested locally. The database runs on PGlite in tests and
> in the dev preview. **Not yet connected to Supabase.** Start with [TOMORROW_SUPABASE_SETUP.md](TOMORROW_SUPABASE_SETUP.md).

## Tech stack

| Layer | Technology |
| --- | --- |
| Frontend | React 19, TypeScript 6, Vite 7 (Rollup WASM), Tailwind CSS v4, shadcn/ui |
| Data | TanStack Query, `@supabase/supabase-js`, typed `ErpApi` |
| Forms | React Hook Form + Zod v4 |
| Backend | Supabase: PostgreSQL (RLS + SQL functions), Auth, Realtime/Edge Functions (planned) |
| Tests | Vitest, PGlite (PostgreSQL in WebAssembly) for SQL tests, headless Edge (CDP) smoke tests |
| Hosting | Netlify (frontend), Supabase (backend) |

## Run it

```bash
npm install
npm run dev:preview     # DEVELOPMENT PREVIEW: real migrations in-browser, labelled sample data, pick a role
npm run dev             # real app; needs .env.local with Supabase URL + publishable key
```

## Scripts

| Script | Description |
| --- | --- |
| `npm run dev` / `dev:preview` | Dev server (Supabase) / dev server with the in-browser preview database |
| `npm run build` / `preview` | Type-check and production build / serve the build |
| `npm run type-check` / `lint` | TypeScript / ESLint |
| `npm test` | All tests: unit + PGlite database + API integration |
| `npm run test:db` | Database and API integration tests only |
| `npm run db:push` | Apply migrations to the linked Supabase project |
| `npm run db:types` | Generate types from the linked Supabase project |
| `npm run db:types:local` | Generate types from the migrations (PGlite, no Supabase needed) |

## Documentation

- [TOMORROW_SUPABASE_SETUP.md](TOMORROW_SUPABASE_SETUP.md): exact setup steps
- [NEXT_STEPS.md](NEXT_STEPS.md): what comes next
- [TOOLCHAIN_COMPATIBILITY.md](TOOLCHAIN_COMPATIBILITY.md): Windows Smart App Control findings
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): layers, flows, conventions
- [docs/DATABASE_SCHEMA.md](docs/DATABASE_SCHEMA.md): ERD, tables, functions, concurrency
- [docs/SECURITY.md](docs/SECURITY.md): roles, RLS, payment rules
- [docs/BUSINESS_ASSUMPTIONS.md](docs/BUSINESS_ASSUMPTIONS.md): credit, interest, GST, pricing rules (with items to confirm)
- [docs/PHASE_1_REPORT.md](docs/PHASE_1_REPORT.md), [docs/PHASE_2_REPORT.md](docs/PHASE_2_REPORT.md)
- [docs/ROADMAP.md](docs/ROADMAP.md), [docs/SETUP.md](docs/SETUP.md), [docs/DOMAIN.md](docs/DOMAIN.md)
