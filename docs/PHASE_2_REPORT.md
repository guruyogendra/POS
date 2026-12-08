# Phase 2 report: authentication and user management

**Status:** implemented. It works fully in the dev preview (real SQL and RLS, simulated login). Real Supabase Auth
login is **not yet tested** because no project exists yet.

## Delivered

- **Login / logout / session:** `AuthProvider` is a state machine (`loading → signed_out | needs_bootstrap |
  no_profile | ready | error`), driven by the Supabase auth session. Profiles reload only when the user's
  identity changes (token refreshes are ignored). Query caches are cleared on sign-out.
- **Protected routes:** `RequireAuth` redirects to `/login`, sends the very first user to `/setup`, and
  shows "No access" to logins that have no staff profile.
- **First-run setup:** `/setup` calls `bootstrap_organization()`, which works only once.
- **User profile:** `/profile`, where users edit their own name and phone (column privileges) and can see their role and permissions.
- **Roles:** Owner, Manager, Cashier, Warehouse staff, Accountant, with 27 permissions. The matrix is in
  `src/domain/permissions.ts` and is identical to the database (a test checks this).
- **Role-based UI:** navigation filtered by permission (`config/navigation.ts`), `RequirePermission` on
  every page, and action buttons hidden or disabled per permission. The database enforces the same rules.
- **Staff management:** Settings → Staff & roles. The owner adds existing Supabase Auth users and changes roles and the
  active flag. The last active owner is protected.

## Verification (executed)

- Unit tests: permission matrix and separation of duties (`permissions.test.ts`).
- Database tests: anon denied, bootstrap once, staff add/update, cashier can't escalate their own role, last owner
  protected, outsiders see nothing.
- API tests: profile and permission loading, owner-only settings update, staff list owner-only.
- Browser (headless Edge, dev preview): all 14 routes render for Owner with no console errors. Menus differ
  per role as intended. The other agents confirmed hidden controls for Cashier and Warehouse staff on products, inventory
  and payments.

## Not done / pending

- Real email/password login against Supabase Auth (setup day, step 6).
- Password reset and invite e-mails (use the Supabase dashboard for now).
- MFA, session timeout policy, audit log of role changes.
