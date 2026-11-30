-- CHR-37 LINZ address match + CHR-46 LINZ title data, and the public fact
-- sheet's new photo/plan and public-record sections (CHR-47, CHR-46).

alter table public.listings
  add column if not exists linz_address_id bigint,
  add column if not exists lat double precision,
  add column if not exists lng double precision;

-- What LINZ returned for the listing's address: title, estate, parcel,
-- building footprint and (where the council is covered) rating valuation
-- facts. Written by the web server's LINZ route on the agent's behalf.
-- Owner names are never fetched.
create table if not exists public.listing_linz (
  listing_id uuid primary key references public.listings(id) on delete cascade,
  address_id bigint not null,
  data jsonb not null,
  fetched_at timestamptz not null default now()
);
alter table public.listing_linz enable row level security;
create policy "agent reads own listing linz" on public.listing_linz
  for select to authenticated
  using (exists (select 1 from public.listings l where l.id = listing_linz.listing_id and l.agent_id = (select auth.uid())));

create or replace function public.agent_save_linz(p_listing_id uuid, p_address_id bigint, p_data jsonb, p_title_ref text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.listings where id = p_listing_id and agent_id = auth.uid()) then
    raise exception 'not_your_listing';
  end if;
  insert into public.listing_linz (listing_id, address_id, data, fetched_at)
  values (p_listing_id, p_address_id, p_data, now())
  on conflict (listing_id) do update set address_id = excluded.address_id, data = excluded.data, fetched_at = now();
  update public.listings
    set linz_title_ref = nullif(trim(p_title_ref), ''),
        lat = coalesce(nullif(p_data->'location'->>'lat', '')::double precision, lat),
        lng = coalesce(nullif(p_data->'location'->>'lng', '')::double precision, lng)
    where id = p_listing_id;
end;
$$;
grant execute on function public.agent_save_linz(uuid, bigint, jsonb, text) to authenticated;
revoke execute on function public.agent_save_linz(uuid, bigint, jsonb, text) from anon;

create or replace function public.public_fact_sheet(p_qr_token text)
returns jsonb
language sql stable security definer set search_path = '' as $$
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
        'confirmed_by_agent', f.confirmed_by_agent))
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
  where l.qr_token = p_qr_token and l.status = 'published';
$$;
