-- CHR-52: skip the body corporate questions when LINZ shows a plain freehold title.
--
-- vendor_open now also returns `linz_title`: just enough of the listing's LINZ
-- record for the questionnaire to work out the title kind with titleKind() /
-- listingTitleKind() in shared/linz.ts (title number, type, estate description,
-- shared extent, and each estate's title number and type). Null when the listing
-- isn't matched to LINZ, so the questions follow the property type as before.
-- Nothing else from LINZ reaches the vendor, and the page never shows it.
--
-- Same as the latest definition (20261129021756_vendor_amendments_after_sign_off)
-- apart from the `linz_title` key. The fact sheet already gets the full LINZ
-- data from _fact_sheet_payload, so public_fact_sheet is unchanged.

create or replace function public.vendor_open(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_listing_id uuid := public._vendor_link_listing(p_token);
  v_result jsonb;
begin
  select jsonb_build_object(
    'address_line', l.address_line,
    'suburb', l.suburb,
    'city', l.city,
    'property_type', l.property_type,
    'status', l.status,
    'vendor_name', l.vendor_name,
    'vendor_confirmed_at', l.vendor_confirmed_at,
    'agent_name', a.display_name,
    'agency_name', a.agency_name,
    'pending_count', (select count(*) from public.fact_amendments m where m.listing_id = l.id and m.status = 'pending'),
    -- The vendor sees their own answers, with any pending change laid over the top.
    'answers', coalesce((
      select jsonb_agg(x) from (
        select jsonb_build_object(
          'field_key', coalesce(m.field_key, f.field_key),
          'value', case when m.id is not null then m.value else f.value end,
          'not_sure', case when m.id is not null then m.not_sure else f.not_sure end,
          'not_sure_confirmed', coalesce(f.not_sure_confirmed, false)) as x
        from (select * from public.facts where listing_id = l.id) f
        full join (select * from public.fact_amendments where listing_id = l.id and status = 'pending') m
          on m.field_key = f.field_key
      ) s), '[]'::jsonb),
    -- CHR-52: the title fields that decide which questions apply. Null when not matched to LINZ.
    'linz_title', (
      select jsonb_build_object(
        'titles', coalesce((
          select jsonb_agg(jsonb_build_object(
            'title_no', t->'title_no',
            'type', t->'type',
            'estate_description', t->'estate_description',
            'shared_extent', coalesce(t->'shared_extent', 'false'::jsonb)))
          from jsonb_array_elements(case when jsonb_typeof(z.data->'titles') = 'array' then z.data->'titles' else '[]'::jsonb end) t
        ), '[]'::jsonb),
        'estates', coalesce((
          select jsonb_agg(jsonb_build_object('title_no', e->'title_no', 'type', e->'type'))
          from jsonb_array_elements(case when jsonb_typeof(z.data->'estates') = 'array' then z.data->'estates' else '[]'::jsonb end) e
        ), '[]'::jsonb))
      from public.listing_linz z where z.listing_id = l.id)
  ) into v_result
  from public.listings l
  join public.agents a on a.id = l.agent_id
  where l.id = v_listing_id;
  return v_result;
end;
$$;
