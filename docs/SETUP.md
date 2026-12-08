# Setup & Deployment

## 1. Local development

1. Install Node.js 22 LTS and Docker Desktop (Docker is needed for the local Supabase stack).
2. `npm install`
3. `npm run supabase:start` prints the local **API URL** and **Publishable/anon key**.
   Studio runs at http://127.0.0.1:54323.
4. `cp .env.example .env.local` and paste the URL and publishable key.
5. Create a staff user: Studio → Authentication → Users → *Add user* (email + password,
   tick "Auto confirm").
6. `npm run dev` → http://localhost:5173 and sign in.

### Development preview (no Supabase needed)

`npm run dev:preview` runs the app against the **real migrations** inside the browser (PGlite, stored in
IndexedDB) with clearly labelled sample data. You pick a role on the login page instead of entering a password.
It exists only on the dev server: production builds never include it. Use "Reset preview data" in the
yellow banner to start over. Nothing in the preview is real business data.

For the real hosted setup, follow [TOMORROW_SUPABASE_SETUP.md](../TOMORROW_SUPABASE_SETUP.md).

### Windows note: Smart App Control

The toolchain is chosen to work with Windows **Smart App Control kept ON**: Vite 7 with
`@rollup/wasm-node`, ESLint and TypeScript 6. Details are in [TOOLCHAIN_COMPATIBILITY.md](../TOOLCHAIN_COMPATIBILITY.md).
Do **not** upgrade to Vite 8, oxlint or TypeScript 7 without re-checking that document.

If another app already uses port 5173, Vite moves to the next free port. Auth redirect URLs in
`supabase/config.jsonc` assume port 5173, so stop the other app first or add the new port there.

## 2. Hosted Supabase project

1. Create a project at https://supabase.com/dashboard (choose the Mumbai/ap-south-1 region for India).
2. `npx supabase login` then `npx supabase link --project-ref <project-ref>`
3. Apply migrations: `npx supabase db push`
4. Auth → URL Configuration: set Site URL to the Netlify URL; add it to the redirect URLs.
5. Auth → Providers → Email: **disable sign-ups** (staff are invited/created by the owner).
6. Edge Function secrets (later phases): `npx supabase secrets set KEY=value`.

## 3. Netlify (frontend)

`netlify.toml` already defines the build command, the `dist` publish dir, the SPA redirect and
security headers.

1. Push the repo to GitHub, then go to Netlify → *Add new site* → *Import from Git*.
2. Site settings → Environment variables:
   - `VITE_SUPABASE_URL` = `https://<project-ref>.supabase.co`
   - `VITE_SUPABASE_PUBLISHABLE_KEY` = the project's publishable (anon) key
3. Deploy.

Never set the service-role/secret key in Netlify. The frontend must not have it.
