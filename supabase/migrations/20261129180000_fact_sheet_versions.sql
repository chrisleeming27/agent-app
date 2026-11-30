-- CHR-31: keep a frozen, numbered snapshot of the fact sheet at each sign-off.
--
-- * fact_sheet_versions holds one row per sign-off: the exact payload buyers
--   were shown (facts with sources, hazard note, agent, title, neighbourhood,
--   LINZ, published images) as JSON, plus the version number, time and agent.
-- * agent_sign_off writes the next version in the same transaction as the
--   publish, so a sign-off and its snapshot can't come apart.
-- * public_fact_sheet (the QR link) serves the latest version only. Older
--   versions are readable only by the listing's own agent, through RLS.
-- * Listings already published when this runs get a version 1 recorded from
--   what buyers see now (marked backfilled).
--
-- Rows are immutable: no insert/update/delete grants or policies for app roles.

create table if not exists public.fact_sheet_versions (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete cascade,
  version integer not null check (version > 0),
  snapshot jsonb not null,
  signed_off_at timestamptz not null,
  signed_off_by uuid references public.agents(id),
  backfilled boolean not null default false,
  created_at timestamptz not null default now(),
  unique (listing_id, version)
);

alter table public.fact_sheet_versions enable row level security;

drop policy if exists "agent reads own fact sheet versions" on public.fact_sheet_versions;
create policy "agent reads own fact sheet versions" on public.fact_sheet_versions
  for select to authenticated
  using (exists (select 1 from public.listings l where l.id = listing_id and l.agent_id = (select auth.uid())));

revoke all on table public.fact_sheet_versions from public, anon, authenticated;
grant select on table public.fact_sheet_versions to authenticated;

-- The fact sheet as buyers see it, built from the live tables. Used to take
-- the snapshot, and as the fallback for a published listing with no version.
-- Internal only: no app role can call it directly.
create or replace function public._fact_sheet_payload(p_listing_id uuid)
returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'address_line', l.address_line,
    'suburb', l.suburb,
    'city', l.city,
    'property_type', l.property_type,
    'linz_title_ref', l.linz_title_ref,
    'last_confirmed_at', l.last_confirmed_at,
    'has_pending_review', l.has_pending_review,
    'hazard_note', l.hazard_note,
    'agent_name', a.display_name,
    'agent_licence', a.license_number,
    'agency_name', a.agency_name,
    'facts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'field_key', f.field_key,
        'value', f.value,
        'not_sure', f.not_sure,
        'source', f.source,
        'confirmed_by_agent', f.confirmed_by_agent) order by f.field_key)
      from public.facts f where f.listing_id = l.id), '[]'::jsonb),
    'neighbourhood', (
      select jsonb_build_object('data', n.data, 'fetched_at', n.fetched_at, 'checked_at', n.checked_at,
                                'lat', n.lat, 'lng', n.lng)
      from public.listing_neighbourhood n
      where n.listing_id = l.id and n.checked_at is not null),
    'linz', (
      select jsonb_build_object('data', z.data, 'fetched_at', z.fetched_at)
      from public.listing_linz z where z.listing_id = l.id),
    'images', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', d.id, 'doc_type', d.doc_type, 'path', d.storage_path, 'thumb_path', d.thumb_path,
        'mime_type', d.mime_type, 'name', d.original_name) order by d.published_order nulls last, d.created_at)
      from public.listing_documents d
      where d.listing_id = l.id and d.published and d.removed_at is null and d.doc_type in ('photo', 'plans')), '[]'::jsonb)
  )
  from public.listings l
  join public.agents a on a.id = l.agent_id
  where l.id = p_listing_id;
$$;
revoke all on function public._fact_sheet_payload(uuid) from public, anon, authenticated;

-- Sign-off as before (CHR-22 amendments, documents), plus the snapshot.
create or replace function public.agent_sign_off(p_listing_id uuid, p_hazard_note text default null)
returns public.listings
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_row public.listings;
  v_m public.fact_amendments;
  v_fact public.facts;
begin
  -- Lock the listing so two sign-offs at once get consecutive version numbers.
  perform 1 from public.listings where id = p_listing_id and agent_id = v_uid for update;
  if not found then
    raise exception 'not_your_listing';
  end if;

  for v_m in select * from public.fact_amendments where listing_id = p_listing_id and status = 'pending' loop
    insert into public.facts (listing_id, field_key, value, not_sure, not_sure_confirmed, source, confirmed_by_agent)
    values (p_listing_id, v_m.field_key, v_m.value, v_m.not_sure, false, 'vendor', true)
    on conflict (listing_id, field_key) do update
      set value = excluded.value, not_sure = excluded.not_sure, source = 'vendor',
          confirmed_by_agent = true, agent_overwrite_reason = null, updated_at = now()
    returning * into v_fact;
    insert into public.fact_edits (fact_id, listing_id, field_key, old_value, new_value, changed_by_source, changed_by_agent_id, reason)
    values (v_fact.id, p_listing_id, v_m.field_key, v_m.old_value, v_m.value, 'vendor', v_uid, 'Vendor update after sign-off, approved by agent');
    update public.fact_amendments
      set status = 'approved', resolved_by = v_uid, resolved_at = now(), updated_at = now()
      where id = v_m.id;
  end loop;

  update public.listing_documents
    set removed_at = now(), show_publicly = false, published = false
    where listing_id = p_listing_id and removal_requested_at is not null and removed_at is null;
  update public.listing_documents
    set published = show_publicly, published_order = case when show_publicly then public_order end
    where listing_id = p_listing_id and removed_at is null;

  update public.listings
  set status = 'published',
      signed_off_at = now(),
      signed_off_by = v_uid,
      last_confirmed_at = now(),
      published_at = coalesce(published_at, now()),
      has_pending_review = false,
      hazard_note = nullif(trim(p_hazard_note), '')
  where id = p_listing_id and agent_id = v_uid
  returning * into v_row;

  insert into public.fact_sheet_versions (listing_id, version, snapshot, signed_off_at, signed_off_by)
  values (
    p_listing_id,
    coalesce((select max(version) from public.fact_sheet_versions where listing_id = p_listing_id), 0) + 1,
    public._fact_sheet_payload(p_listing_id),
    v_row.signed_off_at,
    v_uid
  );

  return v_row;
end;
$$;
revoke all on function public.agent_sign_off(uuid, text) from public, anon;
grant execute on function public.agent_sign_off(uuid, text) to authenticated;

-- The QR link: the latest signed-off version, plus whether a vendor update is
-- waiting (that note is live, not frozen). No way to ask for an older version.
create or replace function public.public_fact_sheet(p_qr_token text)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select v.snapshot || jsonb_build_object(
              'version', v.version,
              'version_confirmed_at', v.signed_off_at,
              'has_pending_review', l.has_pending_review)
       from public.fact_sheet_versions v
      where v.listing_id = l.id
      order by v.version desc
      limit 1),
    public._fact_sheet_payload(l.id))
  from public.listings l
  where l.qr_token = p_qr_token and l.status = 'published';
$$;
grant execute on function public.public_fact_sheet(text) to anon, authenticated;

-- Listings published before versioning: record what buyers see now as version 1.
insert into public.fact_sheet_versions (listing_id, version, snapshot, signed_off_at, signed_off_by, backfilled)
select l.id, 1, public._fact_sheet_payload(l.id),
       coalesce(l.last_confirmed_at, l.signed_off_at, l.published_at, now()), l.signed_off_by, true
from public.listings l
where l.status = 'published'
  and not exists (select 1 from public.fact_sheet_versions v where v.listing_id = l.id);
