-- =============================================================================
-- 0008: organization bootstrap and staff management
-- =============================================================================

-- Creates the (single) organization and makes the caller its owner.
-- Allowed only while NO organization exists, so it cannot be abused later.
-- Seeds only structural defaults: units (meter, piece) and the category names
-- the business owner listed. No prices, GST rates or business details.
create or replace function public.bootstrap_organization(p_organization_name text, p_owner_full_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_org uuid;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;
  -- Serialise concurrent bootstrap attempts.
  lock table public.organizations in exclusive mode;
  if exists (select 1 from public.organizations) then
    raise exception 'The organization has already been set up' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.profiles where id = v_uid) then
    raise exception 'User already has a profile' using errcode = 'P0001';
  end if;
  if coalesce(btrim(p_organization_name), '') = '' or coalesce(btrim(p_owner_full_name), '') = '' then
    raise exception 'Organization name and owner name are required' using errcode = '22023';
  end if;

  insert into public.organizations (name) values (btrim(p_organization_name)) returning id into v_org;
  insert into public.profiles (id, organization_id, full_name, role) values (v_uid, v_org, btrim(p_owner_full_name), 'owner');
  insert into public.business_settings (organization_id, updated_by) values (v_org, v_uid);

  insert into public.units (organization_id, code, name, kind) values
    (v_org, 'meter', 'Meter', 'meter'),
    (v_org, 'piece', 'Piece', 'piece');

  insert into public.product_categories (organization_id, name, sort_order) values
    (v_org, 'Linen', 10),
    (v_org, 'Cotton', 20),
    (v_org, 'Silk', 30),
    (v_org, 'Handloom', 40),
    (v_org, 'Dhotis', 50),
    (v_org, 'Other', 90);

  return v_org;
end;
$$;
revoke all on function public.bootstrap_organization(text, text) from public, anon;
grant execute on function public.bootstrap_organization(text, text) to authenticated;

-- Whether the app still needs first-time setup (safe to expose: returns a boolean only).
create or replace function public.needs_bootstrap()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select not exists (select 1 from public.organizations) $$;
revoke all on function public.needs_bootstrap() from public, anon;
grant execute on function public.needs_bootstrap() to authenticated;

-- Adds an existing Supabase Auth user (created/invited in the dashboard) to the organization.
create or replace function public.add_staff_member(p_email text, p_full_name text, p_role public.app_role)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_permission('users.manage');
  v_user uuid;
begin
  if coalesce(btrim(p_full_name), '') = '' then
    raise exception 'Full name is required' using errcode = '22023';
  end if;
  select id into v_user from auth.users where lower(email) = lower(btrim(p_email));
  if v_user is null then
    raise exception 'No login exists for %; invite the user in Supabase Auth first', p_email using errcode = 'P0002';
  end if;
  if exists (select 1 from public.profiles where id = v_user) then
    raise exception 'This user already has a profile' using errcode = 'P0001';
  end if;
  insert into public.profiles (id, organization_id, full_name, role) values (v_user, v_org, btrim(p_full_name), p_role);
  return v_user;
end;
$$;

-- Changes a staff member's role / active flag. Protects the last active owner.
create or replace function public.update_staff_member(p_user_id uuid, p_role public.app_role, p_is_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_permission('users.manage');
  v_target public.profiles;
begin
  select * into v_target from public.profiles where id = p_user_id and organization_id = v_org for update;
  if not found then raise exception 'Staff member not found' using errcode = 'P0002'; end if;
  if v_target.role = 'owner' and v_target.is_active and (p_role <> 'owner' or not p_is_active) then
    perform 1 from public.profiles where organization_id = v_org and role = 'owner' and is_active for update;
    if (select count(*) from public.profiles where organization_id = v_org and role = 'owner' and is_active) <= 1 then
      raise exception 'Cannot remove or deactivate the last active owner' using errcode = 'P0001';
    end if;
  end if;
  update public.profiles set role = p_role, is_active = p_is_active where id = p_user_id;
end;
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.add_staff_member(text, text, public.app_role)',
    'public.update_staff_member(uuid, public.app_role, boolean)'
  ]
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
