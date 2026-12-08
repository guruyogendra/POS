-- =============================================================================
-- Guru Prasad Textiles ERP — 0001: extensions, enum types, shared helpers
-- Target: Supabase (PostgreSQL 15+). Apply with `npx supabase db push`.
-- =============================================================================

create schema if not exists extensions;
create extension if not exists pg_trgm with schema extensions;

-- Private schema for helper functions (NOT exposed through the Data API).
create schema if not exists app;
revoke all on schema app from public;
grant usage on schema app to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Enum types
-- ---------------------------------------------------------------------------
create type public.app_role as enum ('owner', 'manager', 'cashier', 'warehouse_staff', 'accountant');
create type public.uom_kind as enum ('meter', 'piece');
create type public.price_tier as enum ('retail', 'wholesale');
create type public.price_source as enum ('retail', 'wholesale', 'negotiated');
create type public.product_attribute as enum ('colour', 'width', 'design', 'quality');
create type public.customer_type as enum ('retail', 'wholesale');
create type public.roll_status as enum ('available', 'remnant', 'depleted', 'damaged');
create type public.stock_movement_type as enum (
  'receipt', 'sale', 'sale_cancel', 'transfer_out', 'transfer_in',
  'adjustment_increase', 'adjustment_decrease', 'damage'
);
create type public.sale_channel as enum ('retail', 'wholesale');
create type public.supply_type as enum ('intra_state', 'inter_state');
create type public.invoice_status as enum ('issued', 'cancelled');
create type public.payment_method as enum ('cash', 'upi', 'bank_transfer', 'cheque', 'card');
create type public.payment_status as enum ('pending_verification', 'confirmed', 'rejected');
create type public.payment_evidence as enum (
  'cashier_attested',   -- cash counted by the cashier
  'gateway_webhook',    -- signed webhook / server-to-server status check (service role only)
  'bank_statement',     -- accountant matched the bank statement
  'cheque_cleared',
  'card_settlement'
);
create type public.ledger_entry_type as enum ('opening_balance', 'invoice', 'payment', 'interest', 'credit_note', 'adjustment');

-- ---------------------------------------------------------------------------
-- updated_at trigger
-- ---------------------------------------------------------------------------
create or replace function app.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Blocks UPDATE/DELETE on append-only journals (stock movements, ledger).
create or replace function app.prevent_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception '% is append-only; record a correcting entry instead', tg_table_name
    using errcode = '55000';
end;
$$;

-- Round half away from zero to 2 dp (Postgres numeric round() already does this;
-- wrapped so the intent is explicit and matches src/domain/decimal.ts).
create or replace function app.round2(v numeric)
returns numeric
language sql
immutable
set search_path = ''
as $$ select round(v, 2) $$;
