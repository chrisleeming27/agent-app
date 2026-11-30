-- CHR-32: agency logo and one brand colour on the public fact sheet.
--
-- Branding lives on the agency row so multi-seat agencies (CHR-18) can share
-- it later. A solo agent has no agency yet, so the first time they save
-- branding we create one for them and make them its admin. Only an agency's
-- admin can change its branding or write to its logo folder.
--
-- This migration deliberately does NOT touch public_fact_sheet (PR #4 /
-- CHR-31 redefines it). The fact sheet page reads branding from the separate
-- public_fact_sheet_branding(qr_token) function below.

-- ---------------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------------
-- brand_logo_url and brand_color already exist (core schema) and were never
-- used. The logo is stored as an object path in the agency-logos bucket; the
-- web page turns it into a public URL. brand_logo_url stays unused.
alter table public.agencies add column if not exists brand_logo_path text;

alter table public.agencies drop constraint if exists agencies_brand_color_hex;
alter table public.agencies add constraint agencies_brand_color_hex
  check (brand_color is null or brand_color ~ '^#[0-9a-f]{6}$');

-- ---------------------------------------------------------------------------
-- Colour contrast (WCAG relative luminance), checked against the fact sheet's
-- page background token `surface` #edeee7. The app checks this too; this is
-- the backstop so a bad colour can't be saved by calling the API directly.
-- ---------------------------------------------------------------------------
create or replace function public._hex_luminance(p_hex text) returns numeric
language plpgsql immutable set search_path = '' as $$
declare
  v_c numeric;
  v_lin numeric[] := '{}';
  i int;
begin
  if p_hex is null or p_hex !~* '^#[0-9a-f]{6}$' then
    return null;
  end if;
  for i in 0..2 loop
    v_c := (('x' || lpad(substr(p_hex, 2 + i * 2, 2), 8, '0'))::bit(32)::int)::numeric / 255;
    v_lin := v_lin || case when v_c <= 0.04045 then v_c / 12.92 else power((v_c + 0.055) / 1.055, 2.4) end;
  end loop;
  return 0.2126 * v_lin[1] + 0.7152 * v_lin[2] + 0.0722 * v_lin[3];
end;
$$;

create or replace function public._brand_color_contrast(p_hex text) returns numeric
language sql immutable set search_path = '' as $$
  select (greatest(l, bg) + 0.05) / (least(l, bg) + 0.05)
  from (select public._hex_luminance(p_hex) as l, public._hex_luminance('#edeee7') as bg) x;
$$;

-- ---------------------------------------------------------------------------
-- Which agency's branding the signed-in agent may change (null = none).
-- ---------------------------------------------------------------------------
create or replace function public._my_branding_agency() returns uuid
language sql stable security definer set search_path = '' as $$
  select a.agency_id from public.agents a
  where a.id = auth.uid() and a.agency_id is not null and a.is_agency_admin;
$$;

-- ---------------------------------------------------------------------------
-- Storage: public-read bucket, PNG/JPG/SVG up to 2 MB, enforced by Storage.
-- Objects live at <agency_id>/<file>. Public reads go through the public
-- object URL (no policy needed); writes are limited to your own agency's
-- folder, and only if you're its admin.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('agency-logos', 'agency-logos', true, 2097152, array['image/png', 'image/jpeg', 'image/svg+xml'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "agency admin uploads own logo" on storage.objects;
drop policy if exists "agency admin updates own logo" on storage.objects;
drop policy if exists "agency admin deletes own logo" on storage.objects;
drop policy if exists "agency admin reads own logo objects" on storage.objects;

create policy "agency admin uploads own logo" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'agency-logos'
    and name ~ '^[0-9a-f-]{36}/[^/]+$'
    and split_part(name, '/', 1) = (select public._my_branding_agency())::text
  );

create policy "agency admin updates own logo" on storage.objects
  for update to authenticated
  using (bucket_id = 'agency-logos' and split_part(name, '/', 1) = (select public._my_branding_agency())::text)
  with check (
    bucket_id = 'agency-logos'
    and name ~ '^[0-9a-f-]{36}/[^/]+$'
    and split_part(name, '/', 1) = (select public._my_branding_agency())::text
  );

create policy "agency admin deletes own logo" on storage.objects
  for delete to authenticated
  using (bucket_id = 'agency-logos' and split_part(name, '/', 1) = (select public._my_branding_agency())::text);

-- Needed for upsert/remove to see the rows; anyone can already fetch the
-- public URL, so this exposes nothing new.
create policy "agency admin reads own logo objects" on storage.objects
  for select to authenticated
  using (bucket_id = 'agency-logos' and split_part(name, '/', 1) = (select public._my_branding_agency())::text);

-- ---------------------------------------------------------------------------
-- Agent-facing functions
-- ---------------------------------------------------------------------------

-- The signed-in agent's current branding. Never creates anything.
create or replace function public.agent_branding() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'agency_id', g.id,
    'can_edit', coalesce(a.agency_id is null or a.is_agency_admin, false),
    'logo_path', g.brand_logo_path,
    'color', g.brand_color)
  from public.agents a
  left join public.agencies g on g.id = a.agency_id
  where a.id = auth.uid();
$$;

-- Returns the agency whose logo folder the agent uploads into, creating a
-- one-agent agency (with them as admin) if they don't have one yet. An agent
-- can only ever create a new agency this way, never join an existing one.
create or replace function public.agent_prepare_branding() returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_agent public.agents;
  v_agency uuid;
begin
  select * into v_agent from public.agents where id = auth.uid() for update;
  if v_agent.id is null then
    raise exception 'not_signed_in';
  end if;
  if v_agent.agency_id is not null then
    if not v_agent.is_agency_admin then
      raise exception 'not_agency_admin';
    end if;
    return v_agent.agency_id;
  end if;
  insert into public.agencies (name)
  values (coalesce(nullif(trim(v_agent.agency_name), ''), v_agent.display_name))
  returning id into v_agency;
  update public.agents set agency_id = v_agency, is_agency_admin = true where id = v_agent.id;
  return v_agency;
end;
$$;

-- Saves the logo path (an object already uploaded to the agent's agency
-- folder, or null to remove the logo) and the brand colour (or null).
create or replace function public.agent_save_branding(p_logo_path text, p_color text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_agency uuid := public.agent_prepare_branding();
  v_color text := lower(nullif(trim(p_color), ''));
  v_path text := nullif(trim(p_logo_path), '');
begin
  if v_color is not null then
    if v_color !~ '^#[0-9a-f]{6}$' then
      raise exception 'brand_color_invalid';
    end if;
    if public._brand_color_contrast(v_color) < 3 then
      raise exception 'brand_color_low_contrast';
    end if;
  end if;
  if v_path is not null then
    if split_part(v_path, '/', 1) <> v_agency::text
       or not exists (select 1 from storage.objects o where o.bucket_id = 'agency-logos' and o.name = v_path) then
      raise exception 'brand_logo_invalid';
    end if;
  end if;
  update public.agencies set brand_logo_path = v_path, brand_color = v_color where id = v_agency;
  return jsonb_build_object('agency_id', v_agency, 'can_edit', true, 'logo_path', v_path, 'color', v_color);
end;
$$;

-- ---------------------------------------------------------------------------
-- Public: branding for a published fact sheet, by QR token. Kept separate
-- from public_fact_sheet so this migration doesn't redefine it.
-- ---------------------------------------------------------------------------
create or replace function public.public_fact_sheet_branding(p_qr_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('logo_path', g.brand_logo_path, 'color', g.brand_color)
  from public.listings l
  join public.agents a on a.id = l.agent_id
  join public.agencies g on g.id = a.agency_id
  where l.qr_token = p_qr_token and l.status = 'published';
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke all on function public._hex_luminance(text) from public, anon;
revoke all on function public._brand_color_contrast(text) from public, anon;
revoke all on function public._my_branding_agency() from public, anon;
grant execute on function public._hex_luminance(text) to authenticated;
grant execute on function public._brand_color_contrast(text) to authenticated;
grant execute on function public._my_branding_agency() to authenticated;

revoke all on function public.agent_branding() from public, anon;
revoke all on function public.agent_prepare_branding() from public, anon;
revoke all on function public.agent_save_branding(text, text) from public, anon;
grant execute on function public.agent_branding() to authenticated;
grant execute on function public.agent_prepare_branding() to authenticated;
grant execute on function public.agent_save_branding(text, text) to authenticated;

revoke all on function public.public_fact_sheet_branding(text) from public;
grant execute on function public.public_fact_sheet_branding(text) to anon, authenticated;
