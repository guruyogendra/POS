# Guru Prasad Textiles ERP

A textile ERP and POS for retail and wholesale fabric trading. It covers the catalog, roll-level
inventory across warehouses, GST billing, customer credit, UPI payments, purchases and analytics.

> **Status:** Phase 0, the project foundation. Business modules are not built yet. See [docs/ROADMAP.md](docs/ROADMAP.md).

## Tech stack

| Layer     | Technology                                                          |
| --------- | ------------------------------------------------------------------- |
| Frontend  | React 19, TypeScript 6, Vite 7 (Rollup WASM), Tailwind CSS v4, shadcn/ui (Radix) |
| Routing   | React Router                                                        |
| Data      | TanStack Query + `@supabase/supabase-js`                            |
| Forms     | React Hook Form + Zod                                               |
| Backend   | Supabase: PostgreSQL, Auth, Realtime, Edge Functions                |
| Hosting   | Netlify (frontend), Supabase (backend)                              |

## Getting started

Prerequisites: Node.js 22.13+ or 24 (Node 20.19+ also works), and Docker Desktop for the local Supabase stack.

```bash
npm install
cp .env.example .env.local          # then fill in the values
npm run supabase:start              # local Postgres/Auth/Studio (needs Docker)
npm run dev                         # http://localhost:5173
```

Full instructions: [docs/SETUP.md](docs/SETUP.md).

## Scripts

| Script                 | Description                                         |
| ---------------------- | --------------------------------------------------- |
| `npm run dev`          | Start the Vite dev server                           |
| `npm run build`        | Type-check and build for production into `dist/`    |
| `npm run preview`      | Preview the production build                        |
| `npm run type-check`   | TypeScript project check                            |
| `npm run lint`         | Lint with ESLint (`lint:fix` to auto-fix)           |
| `npm run supabase:start` / `supabase:stop` / `supabase:status` | Local Supabase stack |
| `npm run db:reset`     | Recreate the local DB from migrations                |
| `npm run db:types`     | Regenerate `src/types/database.types.ts` from the local DB |

## Documentation

- [Architecture](docs/ARCHITECTURE.md): structure, conventions, security model
- [Domain & business rules](docs/DOMAIN.md): textile concepts, pricing, credit, GST
- [Roadmap](docs/ROADMAP.md): phased delivery plan
- [Setup & deployment](docs/SETUP.md): local dev, Supabase, Netlify
- [Toolchain compatibility](TOOLCHAIN_COMPATIBILITY.md): why the toolchain is set up to work with Windows Smart App Control
