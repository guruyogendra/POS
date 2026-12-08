# Toolchain Compatibility: Windows Smart App Control

_Last verified: 2026-12-09 on Windows 11 Home (build 26300), Node.js 24.14.1, npm 11.11.0,
with Smart App Control **ON (enforcing)**._

## 1. Original problem

The project was scaffolded with the current `create-vite` template (Vite 8.4, oxlint 1.97, TypeScript 7.0).
On this PC:

| Command              | Result |
| -------------------- | ------ |
| `npm run type-check` | Passed |
| `npm run lint`       | Failed: `An Application Control policy has blocked this file … @oxlint\binding-win32-x64-msvc\oxlint.win32-x64-msvc.node` |
| `npm run build`      | Failed: same error for `@rolldown\binding-win32-x64-msvc\rolldown-binding.win32-x64-msvc.node` |
| `npm run dev`        | Would fail (it uses the same Rolldown binding) |

## 2. Root cause

Smart App Control (registry `VerifiedAndReputablePolicyState = 1`, i.e. enforce) only allows code that is
signed by a trusted publisher **or** that Microsoft's cloud reputation service considers safe.
The prebuilt native Node add-ons (`.node` DLLs) of **Rolldown** (Vite 8's bundler) and **oxlint** don't
meet either condition, so Windows refuses to load them.

This is a property of those particular binaries, not of the project code. The same project builds
unchanged on Linux (for example Netlify).

## 3. Investigation summary

| Option | Finding | Verdict |
| --- | --- | --- |
| **A. Vite 7 with Rollup** | Vite 7 still uses a native binary for Rollup (`@rollup/rollup-win32-x64-msvc`). Tested: **blocked** by Smart App Control. Switching to Vite 7 alone does **not** fix the problem. | Needs B as well |
| **B. WebAssembly bundler** | (1) Rolldown's WASI build (`@rolldown/binding-wasm32-wasi`) with Vite 8 **failed**: `UNRESOLVED_ENTRY … vite.config.ts`, because the WASI sandbox doesn't map Windows paths. (2) **`@rollup/wasm-node`**, Rollup's official pure-WebAssembly build, uses Node's normal `fs`, so Windows paths work. With an npm `overrides` entry it replaces native Rollup under Vite 7. **Works.** | **Adopted** (Vite 7 + `@rollup/wasm-node`) |
| **C. ESLint instead of oxlint** | ESLint and its plugins are pure JavaScript. However `typescript-eslint` 8.75 requires `typescript >=4.8.4 <6.1.0`, and TypeScript 7 (the native Go port) no longer ships the JavaScript compiler API that it uses. So TypeScript moves to **6.0.3**, the last JavaScript-based release, which is stable and fully supported. | **Adopted** (ESLint 10 + TypeScript 6.0) |
| **D. Remaining native binaries** | Every `.node`/`.exe` left in `node_modules` was tested, see §5. All load. | OK |
| **E. Other setups** | WSL2 and Docker aren't installed here. Netlify (Linux) builds are always available for validation. Not needed, because local development now works. | Fallback only |

Sources checked: npm registry metadata (`peerDependencies` and `engines`) for `vite@7.3.8`,
`@vitejs/plugin-react@5.2.0`, `@tailwindcss/vite@4.3.5`, `typescript-eslint@8.75.0`, `eslint@10.16.0`,
`eslint-plugin-react-hooks@7.1.1`, `eslint-plugin-react-refresh@0.5.8`, `@rollup/wasm-node@4.70.1`.

## 4. Toolchain changes

| Area | Before | After |
| --- | --- | --- |
| Bundler / dev server | Vite 8.4 (Rolldown, native) | **Vite 7.3.8** + Rollup **`@rollup/wasm-node` 4.70.1** (via `overrides`) |
| React plugin | `@vitejs/plugin-react` 6.3 (Vite 8 only) | `@vitejs/plugin-react` **5.2.0** (Babel, pure JS) |
| Linter | oxlint 1.97 (native) + `.oxlintrc.json` | **ESLint 10.16** + `typescript-eslint` 8.75 + `eslint-plugin-react-hooks` 7.1 + `eslint-plugin-react-refresh` 0.5 → `eslint.config.js` |
| TypeScript | 7.0.2 (native `tsc.exe`) | **6.0.3** (pure JavaScript) |

`package.json` additions:

```json
"overrides": { "rollup": "npm:@rollup/wasm-node@^4.70.1" },
"scripts": { "lint": "eslint .", "lint:fix": "eslint . --fix" }
```

Unchanged: React 19.3, Tailwind CSS 4.3, shadcn/ui, Supabase (`supabase-js`, CLI, `supabase/config.jsonc`),
all source files under `src/` and the folder structure. One message-wording fix was made in `src/config/env.ts`.

### Dependencies changed

- **Removed:** `oxlint`
- **Changed:** `vite` ^8.4.0 → ^7.3.8 · `@vitejs/plugin-react` ^6.3.0 → ^5.2.0 · `typescript` ~7.0.2 → ~6.0.3
- **Added (dev):** `eslint` ^10.16.0 · `@eslint/js` ^10.0.1 · `typescript-eslint` ^8.75.0 ·
  `eslint-plugin-react-hooks` ^7.1.1 · `eslint-plugin-react-refresh` ^0.5.8 · `globals` ^17.15.0
- **Override:** `rollup` → `@rollup/wasm-node` ^4.70.1
- **Files:** added `eslint.config.js`; removed `.oxlintrc.json` (oxlint is no longer installed)
- `npm audit`: 0 vulnerabilities

## 5. Windows compatibility findings

Native binaries remaining in `node_modules` after the change, tested one by one with Smart App Control on:

| Binary | Used by | Authenticode | Smart App Control result |
| --- | --- | --- | --- |
| `@esbuild/win32-x64/esbuild.exe` (0.28.2) | Vite 7 (TS/JSX transform, dependency pre-bundling) | Not signed | **Allowed** (runs) |
| `@tailwindcss/oxide-win32-x64-msvc/*.node` | Tailwind CSS 4 engine | Not signed | **Allowed** (loads) |
| `lightningcss-win32-x64-msvc/*.node` | Tailwind CSS 4 / CSS minify | Not signed | **Allowed** (loads) |
| `@supabase/cli-windows-x64/bin/supabase.exe` | Supabase CLI | Not signed | **Allowed** (runs) |
| `@typescript/typescript-win32-x64/tsc.exe` | TypeScript 7 | (removed) | was allowed |
| `@rolldown/binding-win32-x64-msvc/*.node` | Vite 8 | (removed) | **Blocked** |
| `@oxlint/binding-win32-x64-msvc/*.node` | oxlint | (removed) | **Blocked** |
| `@rollup/rollup-win32-x64-msvc/*.node` | native Rollup | (never installed in the project; tested separately) | **Blocked** |

Important nuance: the four remaining binaries are **not Authenticode-signed**. Smart App Control lets them run
because Microsoft's cloud reputation service classes them as reputable. Nothing was whitelisted, unblocked,
or bypassed, and no security setting was changed. All four were already part of the original install
(they're standard dependencies of Vite, Tailwind CSS 4 and the Supabase CLI).

Reputation is assessed per file hash. A **future version** of one of these packages could be judged
unknown, and Smart App Control would block it. See §7.

There is no fully binary-free path that keeps the required stack. `esbuild-wasm` could replace esbuild, but
Tailwind CSS 4 depends on the native `lightningcss` and its native Oxide engine (the Oxide WASI build has the
same path-mapping limits as the Rolldown WASI build).

## 6. Test results (executed 2026-12-09)

| # | Check | Result |
| - | --- | --- |
| 1 | `npm install` (clean, after deleting `node_modules`) | ✅ 450 packages, 0 vulnerabilities; `rollup` resolves to `@rollup/wasm-node@4.70.1` |
| 2 | `npm run type-check` | ✅ Passed (exit 0) |
| 3 | `npm run lint` | ✅ Passed (exit 0); 35 files linted, 0 errors, 0 warnings. A planted unused variable was correctly reported, so the linter is really running. |
| 4 | `npm run build` | ✅ Passed (exit 0), built in ~5.5 s. One harmless Rollup notice about a comment in `zod`. |
| 5 | `npm run dev` | ✅ Vite 7.3.8 ready in ~300 ms. **Port 5173 was taken by another local app**, so it was tested on port 5180. |
| 6 | App loads in a browser | ✅ Headless Microsoft Edge rendered the app (`<title>Guru Prasad Textiles ERP</title>`) |
| 7 | Supabase configuration screen (no `.env.local`) | ✅ Shows "Configuration required" and lists both missing variables |
| 8 | With Supabase env vars set (placeholder, non-secret values passed via process env, no file written) | ✅ `/` and `/products` redirect to the staff **Sign in** page |
| 9 | Application Control errors in any of the above | ✅ None |

Not tested: signing in against a real Supabase instance. The local Supabase stack needs Docker Desktop,
which isn't installed, and no hosted project is configured yet.

## 7. Remaining limitations

1. **Version pinning matters.** Don't upgrade to Vite 8 (Rolldown), oxlint, TypeScript 7, or remove the `rollup`
   override without re-testing. `typescript-eslint` doesn't support TypeScript ≥ 6.1 yet.
2. **Reputation-based allowance.** esbuild, Tailwind Oxide, lightningcss and the Supabase CLI are unsigned and run because
   Smart App Control trusts their reputation. An update could, in theory, be blocked until Microsoft builds reputation for it.
   If that happens, pin the previous version (keep `package-lock.json` committed), don't bypass the policy.
3. **Speed.** WebAssembly Rollup is slower than native. That's acceptable now (~5.5 s builds) and the dev server isn't affected,
   because Vite 7 only uses Rollup for production builds.
4. **Port 5173** is in use by another app on this PC. Auth redirect URLs in `supabase/config.jsonc` assume 5173.
5. **Local Supabase** (`npm run supabase:start`) needs Docker Desktop, which isn't installed. Whether Docker Desktop and its
   WSL2 backend are acceptable under Smart App Control hasn't been tested. A hosted Supabase dev project avoids the question.

## 8. Recommended next steps

1. `git init` and commit, including `package-lock.json`, so the known-good versions are locked.
2. Choose the database workflow for Phase 1:
   - **Hosted Supabase dev project** (no Docker needed): `npx supabase link`, then `npx supabase db push`; or
   - **Docker Desktop** for the local stack (re-check Smart App Control behaviour after installing).
3. Use **Netlify deploy previews** (Linux) as a second validation path. `netlify.toml` already runs `npm run build`.
4. When you upgrade dependencies, run `npm run type-check && npm run lint && npm run build && npm run dev` before committing.
   Revert the lockfile if Windows reports "An Application Control policy has blocked this file".
5. Revisit Vite 8 / oxlint / TypeScript 7 only once their Windows binaries are signed or reputable on this PC, and once typescript-eslint supports TypeScript 7.

## 9. Rollback

The previous Vite 8 configuration (`package.json`, `package-lock.json`, `.oxlintrc.json`, `vite.config.ts`) was backed up
outside the project before the change. `vite.config.ts` wasn't modified.

## 10. Additions on 2026-12-09 (overnight build)

| Added | Native binaries? | Smart App Control |
| --- | --- | --- |
| `vitest` 5.1.2 (test runner, runs on Vite 7) | none new | ✅ works |
| `@electric-sql/pglite` 0.6.3 (PostgreSQL compiled to WebAssembly; used for SQL tests, type generation and the dev preview) | none (WASM) | ✅ works |
| Headless Microsoft Edge via the DevTools Protocol (`scripts/ui-smoke/cdp.mjs`, Node built-in WebSocket) for UI smoke tests | uses the preinstalled, Microsoft-signed Edge | ✅ works |
| shadcn/ui components (dialog, select, table, tabs, …) | none | ✅ |

`find node_modules -name "*.node" -o -name "*.exe"` still lists only esbuild, Tailwind Oxide, lightningcss and
the Supabase CLI (all reputation-allowed, see §5). Docker is still not required: `supabase db push` and
`supabase gen types --linked` talk to the hosted project directly.
