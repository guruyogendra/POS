-- =============================================================================
-- 0011: enum additions for retail/warehouse inventory and the extended catalogue.
-- Kept in its own migration: new enum values cannot be used in the same
-- transaction that adds them.
-- =============================================================================

-- Location type: wholesale warehouses vs the retail shop.
create type public.location_type as enum ('warehouse', 'retail');

-- Transfer workflow states (direct transfers are recorded as 'received').
create type public.transfer_status as enum ('requested', 'approved', 'dispatched', 'received', 'rejected', 'cancelled');

-- Price suggestion review states.
create type public.suggestion_status as enum ('pending', 'approved', 'rejected');

-- Rolls dispatched to another location but not yet received.
alter type public.roll_status add value if not exists 'in_transit';

-- Additional configurable variant attributes.
alter type public.product_attribute add value if not exists 'size';
alter type public.product_attribute add value if not exists 'fabric';
alter type public.product_attribute add value if not exists 'dimension';
alter type public.product_attribute add value if not exists 'length';
alter type public.product_attribute add value if not exists 'gsm';
