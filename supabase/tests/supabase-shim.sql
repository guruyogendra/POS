-- -----------------------------------------------------------------------------
-- Minimal emulation of the Supabase objects our migrations depend on, so the
-- migrations can be exercised in PGlite (PostgreSQL compiled to WebAssembly).
-- THIS IS NOT SUPABASE. It is only used by supabase/tests/*.test.ts.
-- On a real Supabase project these objects already exist and this file is
-- never applied.
-- -----------------------------------------------------------------------------
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;

create schema auth;
create table auth.users (
  id uuid primary key,
  email text unique,
  created_at timestamptz not null default now()
);

-- Same contract as Supabase: values come from the request JWT claims.
create function auth.uid() returns uuid
language sql stable
as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

create function auth.role() returns text
language sql stable
as $$ select nullif(current_setting('request.jwt.claim.role', true), '') $$;

grant usage on schema auth to anon, authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated, service_role;
grant select on auth.users to service_role;

-- Supabase's default grants: table privileges are broad, RLS is the gate.
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;

create schema if not exists extensions;
grant usage on schema extensions to anon, authenticated, service_role;
