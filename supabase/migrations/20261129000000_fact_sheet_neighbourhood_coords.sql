-- The public fact sheet's neighbourhood block gains the property's lat/lng,
-- for the "open in Google Maps / Apple Maps" links on the web version. The
-- address is already public on the sheet.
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
      select jsonb_build_object('data', n.data, 'fetched_at', n.fetched_at, 'checked_at', n.checked_at,
                                'lat', n.lat, 'lng', n.lng)
      from public.listing_neighbourhood n
      where n.listing_id = l.id and n.checked_at is not null)
  )
  from public.listings l
  join public.agents a on a.id = l.agent_id
  where l.qr_token = p_qr_token and l.status = 'published';
$$;
