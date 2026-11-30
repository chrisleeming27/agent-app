-- Neighbourhood data pulled from public sources (school zones, bus stops,
-- nearby places). One row per listing. The lookup runs in the
-- `neighbourhood` edge function; it prints on the fact sheet only after the
-- agent has checked the matched location (checked_at).

create table public.listing_neighbourhood (
  listing_id uuid primary key references public.listings(id) on delete cascade,
  lat double precision,
  lng double precision,
  matched_address text,
  query text,
  data jsonb not null default '{}'::jsonb,
  fetched_at timestamptz not null default now(),
  checked_at timestamptz,
  checked_by uuid references public.agents(id)
);

alter table public.listing_neighbourhood enable row level security;

create policy "agent reads own listing neighbourhood"
  on public.listing_neighbourhood for select to authenticated
  using (exists (select 1 from public.listings l where l.id = listing_id and l.agent_id = (select auth.uid())));

-- Called by the edge function with the agent's own token. A fresh lookup
-- clears checked_at, so new data never prints before the agent looks at it.
create or replace function public.agent_save_neighbourhood(
  p_listing_id uuid, p_lat double precision, p_lng double precision,
  p_matched_address text, p_query text, p_data jsonb)
returns public.listing_neighbourhood
language plpgsql security definer set search_path to ''
as $$
declare v_row public.listing_neighbourhood;
begin
  if not exists (select 1 from public.listings where id = p_listing_id and agent_id = auth.uid()) then
    raise exception 'not_your_listing';
  end if;
  insert into public.listing_neighbourhood (listing_id, lat, lng, matched_address, query, data, fetched_at, checked_at, checked_by)
  values (p_listing_id, p_lat, p_lng, p_matched_address, p_query, coalesce(p_data, '{}'::jsonb), now(), null, null)
  on conflict (listing_id) do update
    set lat = excluded.lat, lng = excluded.lng, matched_address = excluded.matched_address,
        query = excluded.query, data = excluded.data, fetched_at = now(), checked_at = null, checked_by = null
  returning * into v_row;
  return v_row;
end;
$$;

create or replace function public.agent_check_neighbourhood(p_listing_id uuid)
returns void
language plpgsql security definer set search_path to ''
as $$
begin
  if not exists (select 1 from public.listings where id = p_listing_id and agent_id = auth.uid()) then
    raise exception 'not_your_listing';
  end if;
  update public.listing_neighbourhood set checked_at = now(), checked_by = auth.uid()
  where listing_id = p_listing_id;
end;
$$;

revoke all on function public.agent_save_neighbourhood(uuid, double precision, double precision, text, text, jsonb) from public, anon;
revoke all on function public.agent_check_neighbourhood(uuid) from public, anon;
grant execute on function public.agent_save_neighbourhood(uuid, double precision, double precision, text, text, jsonb) to authenticated;
grant execute on function public.agent_check_neighbourhood(uuid) to authenticated;

-- The public fact sheet gains a `neighbourhood` key: only checked data.
create or replace function public.public_fact_sheet(p_qr_token text)
returns jsonb
language sql stable security definer set search_path to ''
as $$
  select jsonb_build_object(
    'address_line', l.address_line,
    'suburb', l.suburb,
    'city', l.city,
    'property_type', l.property_type,
    'linz_title_ref', l.linz_title_ref,
    'last_confirmed_at', l.last_confirmed_at,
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
      select jsonb_build_object('data', n.data, 'fetched_at', n.fetched_at, 'checked_at', n.checked_at)
      from public.listing_neighbourhood n
      where n.listing_id = l.id and n.checked_at is not null)
  )
  from public.listings l
  join public.agents a on a.id = l.agent_id
  where l.qr_token = p_qr_token and l.status = 'published';
$$;
