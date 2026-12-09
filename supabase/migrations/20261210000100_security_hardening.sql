-- =============================================================================
-- 0010: security hardening after the post-migration audit (POST_MIGRATION_AUDIT.md)
-- PROPOSED — review before `supabase db push`. Defence in depth only: RLS
-- already blocks all of these paths; this removes privileges that RLS was the
-- sole barrier for.
-- =============================================================================

-- 1. The anonymous role never needs table access in this app (all data
--    requires a signed-in staff member). Remove Supabase's default grants.
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke execute on functions from anon;

-- 2. DELETE is never allowed on these tables (no delete policy exists);
--    remove the unused privilege as well.
revoke delete on public.organizations, public.stores, public.tax_rates from authenticated;

-- 3. Supabase's platform event-trigger function is reported by the Security
--    Advisor as executable by anon. It can only run as an event trigger, but
--    there is no reason for API roles to hold EXECUTE on it.
do $$
begin
  if exists (select 1 from pg_proc where proname = 'rls_auto_enable' and pronamespace = 'public'::regnamespace) then
    execute 'revoke execute on function public.rls_auto_enable() from public, anon, authenticated';
  end if;
end;
$$;

-- 4. Replace FOR ALL policies (which overlap the members' SELECT policy and
--    trigger the "multiple permissive policies" advisor) with explicit
--    INSERT / UPDATE / DELETE policies. Behaviour is unchanged.
drop policy "pricing managers manage bulk discount rules" on public.bulk_discount_rules;
create policy "pricing managers insert bulk discount rules" on public.bulk_discount_rules
  for insert to authenticated
  with check (organization_id = (select app.current_org_id()) and (select app.has_permission('pricing.manage')));
create policy "pricing managers update bulk discount rules" on public.bulk_discount_rules
  for update to authenticated
  using (organization_id = (select app.current_org_id()) and (select app.has_permission('pricing.manage')))
  with check (organization_id = (select app.current_org_id()));
create policy "pricing managers delete bulk discount rules" on public.bulk_discount_rules
  for delete to authenticated
  using (organization_id = (select app.current_org_id()) and (select app.has_permission('pricing.manage')));

drop policy "owners manage discount limits" on public.role_discount_limits;
create policy "owners insert discount limits" on public.role_discount_limits
  for insert to authenticated
  with check (organization_id = (select app.current_org_id()) and (select app.has_permission('settings.manage')));
create policy "owners update discount limits" on public.role_discount_limits
  for update to authenticated
  using (organization_id = (select app.current_org_id()) and (select app.has_permission('settings.manage')))
  with check (organization_id = (select app.current_org_id()));
create policy "owners delete discount limits" on public.role_discount_limits
  for delete to authenticated
  using (organization_id = (select app.current_org_id()) and (select app.has_permission('settings.manage')));
