-- =============================================================================
-- 0014: catalogue configuration defaults requested by the owner (categories,
--       brands, brand↔category links, size systems). Idempotent; creates NO
--       products, prices or stock. Everything stays editable in the app.
-- =============================================================================

create or replace function app.seed_catalog_defaults(p_org uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_renames constant text[][] := array[
    array['Linen', 'Linen fabrics'], array['Cotton', 'Cotton fabrics'], array['Silk', 'Silk products'],
    array['Handloom', 'Handloom products'], array['Other', 'Other textile products']
  ];
  v_categories constant text[] := array[
    'Bedsheets', 'Lungi', 'Dhotis', 'Towels', 'Bath towels', 'Hand towels', 'Face towels', 'Trousers', 'Vests', 'Briefs',
    'Cotton fabrics', 'Linen fabrics', 'Silk products', 'Handloom products', 'Other textile products'
  ];
  v_brands constant text[] := array['Ramraj', 'Jansons', 'Poomex', 'Uthayam', 'Everyday', 'Uthsav', 'Bamboo', 'RoyalKing'];
  v_links constant text[][] := array[
    array['Dhotis', 'Ramraj'], array['Dhotis', 'Uthayam'], array['Dhotis', 'Everyday'], array['Dhotis', 'Uthsav'],
    array['Lungi', 'Ramraj'], array['Lungi', 'Uthayam'], array['Lungi', 'Everyday'], array['Lungi', 'Uthsav'],
    array['Towels', 'Bamboo'], array['Towels', 'RoyalKing'],
    array['Bath towels', 'Bamboo'], array['Bath towels', 'RoyalKing'],
    array['Hand towels', 'Bamboo'], array['Hand towels', 'RoyalKing'],
    array['Face towels', 'Bamboo'], array['Face towels', 'RoyalKing'],
    array['Bedsheets', 'Ramraj'], array['Bedsheets', 'Jansons'], array['Bedsheets', 'Poomex']
  ];
  -- [attribute, value, comma-separated categories ('' = all)]
  v_attrs constant text[][] := array[
    array['size', 'S', 'Trousers,Vests,Briefs'], array['size', 'M', 'Trousers,Vests,Briefs'],
    array['size', 'L', 'Trousers,Vests,Briefs'], array['size', 'XL', 'Trousers,Vests,Briefs'],
    array['size', 'XXL', 'Trousers,Vests,Briefs'], array['size', 'XXXL', 'Trousers,Vests,Briefs'],
    array['size', 'Single', 'Bedsheets'], array['size', 'Double', 'Bedsheets'],
    array['size', 'King size', 'Bedsheets'], array['size', 'Queen size', 'Bedsheets'],
    array['size', 'Bath towel', 'Towels,Bath towels,Hand towels,Face towels'], array['size', 'Hand towel', 'Towels,Bath towels,Hand towels,Face towels'],
    array['size', 'Face towel', 'Towels,Bath towels,Hand towels,Face towels']
  ];
  i integer;
  v_av uuid;
  v_cat text;
begin
  for i in 1 .. array_length(v_renames, 1) loop
    if not exists (select 1 from public.product_categories where organization_id = p_org and lower(name) = lower(v_renames[i][2])) then
      update public.product_categories set name = v_renames[i][2]
       where organization_id = p_org and lower(name) = lower(v_renames[i][1]) and parent_id is null;
    end if;
  end loop;

  for i in 1 .. array_length(v_categories, 1) loop
    if not exists (select 1 from public.product_categories where organization_id = p_org and lower(name) = lower(v_categories[i])) then
      insert into public.product_categories (organization_id, name, sort_order) values (p_org, v_categories[i], i * 10);
    else
      update public.product_categories set sort_order = i * 10
       where organization_id = p_org and lower(name) = lower(v_categories[i]) and sort_order <> i * 10 and sort_order in (0, 10, 20, 30, 40, 50, 90);
    end if;
  end loop;

  for i in 1 .. array_length(v_brands, 1) loop
    insert into public.brands (organization_id, name, sort_order) values (p_org, v_brands[i], i * 10)
    on conflict (organization_id, lower(name)) do nothing;
  end loop;

  for i in 1 .. array_length(v_links, 1) loop
    insert into public.brand_categories (organization_id, brand_id, category_id)
    select p_org, b.id, c.id
      from public.brands b, public.product_categories c
     where b.organization_id = p_org and lower(b.name) = lower(v_links[i][2])
       and c.organization_id = p_org and lower(c.name) = lower(v_links[i][1])
    on conflict do nothing;
  end loop;

  for i in 1 .. array_length(v_attrs, 1) loop
    select id into v_av from public.attribute_values
     where organization_id = p_org and attribute = v_attrs[i][1]::public.product_attribute and lower(value) = lower(v_attrs[i][2]);
    if v_av is null then
      insert into public.attribute_values (organization_id, attribute, value, sort_order)
      values (p_org, v_attrs[i][1]::public.product_attribute, v_attrs[i][2], i * 10)
      returning id into v_av;
      foreach v_cat in array string_to_array(v_attrs[i][3], ',') loop
        insert into public.attribute_value_categories (organization_id, attribute_value_id, category_id)
        select p_org, v_av, c.id from public.product_categories c where c.organization_id = p_org and lower(c.name) = lower(v_cat)
        on conflict do nothing;
      end loop;
    end if;
  end loop;
end;
$$;
revoke all on function app.seed_catalog_defaults(uuid) from public;

-- Apply to existing organizations.
do $$
declare
  v_org uuid;
begin
  for v_org in select id from public.organizations loop
    perform app.seed_catalog_defaults(v_org);
  end loop;
end;
$$;

-- New organizations get the same defaults at first-time setup.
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
  perform app.seed_catalog_defaults(v_org);
  return v_org;
end;
$$;
