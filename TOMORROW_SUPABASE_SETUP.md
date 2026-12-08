# Supabase setup: step-by-step

These steps connect the app to a **hosted Supabase development project**. They need no Docker and
no changes to Windows security. Allow 30–45 minutes.

> Nothing in this repository has been run against Supabase yet. The migrations were verified on
> PGlite (PostgreSQL in WebAssembly) with a small Supabase emulation layer. Steps 5–7 below are the first real
> Supabase verification. Report any error message verbatim and we will fix it with a new migration.

---

## 0. Before you start

```bash
cd guru-prasad-textiles-erp
git status                 # should be clean
npm install                # only if node_modules is missing
npm run type-check && npm run lint && npm test && npm run build   # should all pass
```

## 1. Create the Supabase project (browser)

1. Go to <https://supabase.com/dashboard> → **New project**.
2. Organization: yours. Name: `gp-textiles-erp-dev` (any name).
3. **Database password**: generate a strong one and store it in your password manager. You need it in step 3.
4. **Region**: *South Asia (Mumbai) — ap-south-1*.
5. Plan: Free is fine for development. Do **not** buy anything.
6. Wait until the project shows "Healthy".

## 2. Configure the frontend environment

1. Dashboard → **Project Settings → API Keys** (or **Connect** → App frameworks).
2. Copy the **Project URL** (`https://<project-ref>.supabase.co`) and the **Publishable key**
   (`sb_publishable_…`; older projects call it the **anon public** key).
3. In the project folder:

   ```bash
   cp .env.example .env.local
   ```

   Edit `.env.local`:

   ```env
   VITE_SUPABASE_URL=https://<project-ref>.supabase.co
   VITE_SUPABASE_PUBLISHABLE_KEY=<publishable or anon key>
   ```

   **Never** put the `service_role` / secret key in this file or anywhere in the frontend.
   `.env.local` is git-ignored.

## 3. Apply the database migrations

The Supabase CLI is already a dev dependency. `db push` connects directly to the hosted database (no Docker needed).

```bash
npx supabase login                                   # opens the browser once
npx supabase link --project-ref <project-ref>        # asks for the database password from step 1
npx supabase db push --dry-run                       # lists the 9 migrations it will apply
npx supabase db push                                 # applies them
```

Expected: 9 migrations, `20261209000100_extensions_types` … `20261209000900_app_views_rpcs`.

**If the CLI cannot connect** (corporate network or IPv6 issue): open Dashboard → **SQL Editor** and run
each file from `supabase/migrations/` **in filename order**, one at a time, each as a new query. Stop at
the first error and note it.

## 4. Regenerate the database types from the real project

```bash
npm run db:types          # = supabase gen types typescript --linked --schema public > src/types/database.types.ts
git diff --stat src/types/database.types.ts
npm run type-check
```

The committed types were generated from the same migrations (via PGlite), so the diff should be
small: mainly formatting and Supabase's extra helper types. If `type-check` fails afterwards,
report the errors.

## 5. Configure authentication

Dashboard → **Authentication**:

1. **URL Configuration** → Site URL: `http://localhost:5173`. Add `http://127.0.0.1:5173` to Redirect URLs.
2. **Users → Add user → Create new user**: your owner email + a strong password, tick
   **Auto Confirm User**.
3. **Sign In / Providers → Email**: keep Email enabled. **Turn OFF "Allow new users to sign up"** after
   creating your user. Staff accounts are created by the owner (step 7), not by public sign-up.
4. Recommended: enable **leaked password protection** and set a minimum password length of 10 or more.

## 6. First login and organization setup

> Port 5173 was in use by another app on this PC. Stop that app first, or Vite will pick another
> port and the auth redirect URLs above won't match it.

```bash
npm run dev               # http://localhost:5173
```

1. Sign in with the owner email and password.
2. You will be redirected to **First-time setup**. Enter the business name and your name, then **Create business**.
   This runs `bootstrap_organization()`: it creates the organization, makes you **Owner**, and seeds
   only units (meter, piece) and the categories Linen, Cotton, Silk, Handloom, Dhotis and Other. It
   works only once, while no organization exists.
3. **Settings → Business profile**: enter the real legal/trade name, address and **GST state code**.
   Billing is blocked until the state code is set.
4. **Settings → GST**: enter your GSTIN (format and check digit are validated) and add the **GST rates**
   you use (confirm them with your tax adviser; the app ships with none).
5. **Settings → Invoices / Credit rules**: check the defaults (credit 90 days, interest 18% p.a.,
   invoice format `INV/26-27/00001`).

## 7. Test authentication and roles (RLS)

1. In Supabase **Authentication → Users**, create a second user (for example a cashier test address), with Auto Confirm.
2. In the app, as Owner: **Settings → Staff & roles → Add staff**: that email, a name, role **Cashier**.
3. Sign out and sign in as the cashier. Expected:
   - The sidebar shows Billing/POS, Invoices, Products, Inventory, Customers, Credit, Payments. It does **not** show Settings.
   - Products: no Add/Edit buttons. Inventory: no Receive/Adjust/Transfer.
   - Payments: can record receipts. UPI/bank receipts stay **Pending verification** and there is no Verify button.
4. Optional: repeat with **Warehouse staff** and **Accountant** roles.
5. SQL check (Dashboard → SQL Editor). Every table must have RLS enabled:

   ```sql
   select c.relname as table_without_rls
   from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;
   -- expected: 0 rows
   ```

6. Dashboard → **Advisors → Security Advisor**: run it and note any warnings.
7. Negative test (SQL Editor runs as an admin, so use the app instead): as the cashier, try opening
   Settings directly at `/settings`. The page must say you lack permission, and saving is impossible
   (the database rejects it).

## 8. Business smoke test (real database)

As Owner (or Manager):
1. **Warehouses**: add one warehouse.
2. **Products → Catalogue masters**: add fabric counts, colours and widths you actually use. Add an HSN code
   linked to a GST rate.
3. **Products → Add product**: one meter-based fabric (with a variant and real retail/wholesale prices)
   and one piece item.
4. **Inventory → Receive roll**: 100 m. **Receive pieces**: some quantity.
5. **Billing / POS** (as Cashier): sell 12 m from that roll + pieces, pay **Cash** → invoice opens.
   Check: the roll now shows **88 m** remaining; the invoice number, totals and GST look right.
6. **Customers**: create a wholesale customer; as Owner/Accountant enable credit. Make a **Credit**
   sale and check that the due date is invoice date + 90 days.
7. **Payments** (as Accountant): record a UPI receipt, then verify it with a bank reference, and check the
   customer ledger.

If any step fails, copy the exact error text (toast or browser console) into the next session.

## 9. Still NOT to do

- Do not deploy to Netlify until the steps above pass. When you do: set the same two `VITE_` variables
  in Netlify and update the Supabase Site URL/redirects to the Netlify URL.
- Do not add the service-role key to Netlify or `.env.local`.
- Do not connect a payment gateway until its webhook Edge Function is implemented and reviewed.

## Troubleshooting

| Symptom | Likely cause / fix |
| --- | --- |
| "Configuration required" screen | `.env.local` missing or wrong variable names; restart `npm run dev` |
| Login works but "No access … not linked to a staff profile" | The user exists in Auth but was never added under Settings → Staff (or setup was already done by someone else) |
| `/setup` says "already been set up" | An organization already exists; sign in as its owner and add yourself as staff |
| Billing error "Set the business state code" | Settings → Business profile → GST state code |
| Billing error "no GST rate is configured" | Products → edit → choose a GST rate (create rates in Settings → GST first) |
| `db push` error on a migration | Copy the full error; do not edit applied migrations, we add a fix migration |
