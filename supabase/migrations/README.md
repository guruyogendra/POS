# Database migrations

SQL migrations applied in filename order by the Supabase CLI.

Create a new migration:

```bash
npx supabase migration new <descriptive_name>
```

Rules:
- Every table in `public` must have Row Level Security enabled with explicit policies.
- Money columns use `numeric(14,2)`; quantities (meters) use `numeric(12,3)`. Never `float`.
- Financial logic (invoice totals, GST, interest, ledger postings) lives in Postgres functions
  so it is atomic and cannot be tampered with from the browser.
- Never edit a migration that has been applied to the hosted project; add a new one.
- After changing the schema, regenerate types: `npm run db:types`.
