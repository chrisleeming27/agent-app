-- Pilot loop: agent creates a listing, sends the vendor a link, the vendor
-- answers on the web, the agent reviews and signs off, buyers read the
-- published fact sheet. Vendors and buyers have no accounts, so every
-- anonymous action goes through a security-definer function keyed by an
-- unguessable token, never through direct table access.

alter table public.listings
  add column if not exists vendor_name text,
  add column if not exists vendor_phone text,
  add column if not exists vendor_confirmed_at timestamptz,
  add column if not exists hazard_note text;

-- ---------------------------------------------------------------- vendor side

-- Resolves a vendor link to its listing, or raises if it's unusable.
create or replace function public._vendor_link_listing(p_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_link public.vendor_links;
begin
  select * into v_link from public.vendor_links where token = p_token;
  if not found then
    raise exception 'link_invalid';
  end if;
  if v_link.revoked_at is not null or v_link.expires_at < now() then
    raise exception 'link_expired';
  end if;
  return v_link.listing_id;
end;
$$;
revoke all on function public._vendor_link_listing(text) from public, anon, authenticated;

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
    'answers', coalesce((
      select jsonb_agg(jsonb_build_object(
        'field_key', f.field_key,
        'value', f.value,
        'not_sure', f.not_sure,
        'not_sure_confirmed', f.not_sure_confirmed))
      from public.facts f
      where f.listing_id = l.id and f.source = 'vendor'), '[]'::jsonb)
  ) into v_result
  from public.listings l
  join public.agents a on a.id = l.agent_id
  where l.id = v_listing_id;
  return v_result;
end;
$$;

-- p_answers: [{field_key, value, not_sure, not_sure_confirmed}, ...]
create or replace function public.vendor_save(p_token text, p_answers jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_listing_id uuid := public._vendor_link_listing(p_token);
  v_status public.listing_status;
  v_answer jsonb;
  v_key text;
  v_old public.facts;
begin
  select status into v_status from public.listings where id = v_listing_id;
  -- Prototype simplification: once signed off, answers are locked. (The
  -- spec's edit-after-sign-off flow, with the approved version staying live
  -- while the edit is reviewed, comes after the pilot.)
  if v_status = 'published' then
    raise exception 'already_signed_off';
  end if;
  if jsonb_typeof(p_answers) <> 'array' or jsonb_array_length(p_answers) > 200 then
    raise exception 'bad_answers';
  end if;

  for v_answer in select * from jsonb_array_elements(p_answers) loop
    v_key := v_answer->>'field_key';
    if v_key is null or v_key !~ '^[a-z][a-z0-9_]{0,63}$' then
      raise exception 'bad_field_key';
    end if;
    if length(coalesce(v_answer->>'value', '')) > 4000 then
      raise exception 'answer_too_long';
    end if;

    select * into v_old from public.facts where listing_id = v_listing_id and field_key = v_key;

    -- Never overwrite a fact an agent has edited or that came from a record.
    if found and v_old.source <> 'vendor' then
      continue;
    end if;

    insert into public.facts (listing_id, field_key, value, not_sure, not_sure_confirmed, source)
    values (v_listing_id, v_key, v_answer->'value',
            coalesce((v_answer->>'not_sure')::boolean, false),
            coalesce((v_answer->>'not_sure_confirmed')::boolean, false),
            'vendor')
    on conflict (listing_id, field_key) do update
      set value = excluded.value,
          not_sure = excluded.not_sure,
          not_sure_confirmed = excluded.not_sure_confirmed,
          confirmed_by_agent = false,
          updated_at = now();
  end loop;

  update public.listings set status = 'sent_to_vendor'
  where id = v_listing_id and status = 'draft';
end;
$$;

-- The vendor's "true to the best of my knowledge" confirmation, timestamped.
create or replace function public.vendor_submit(p_token text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_listing_id uuid := public._vendor_link_listing(p_token);
begin
  update public.listings
  set vendor_confirmed_at = now(),
      status = case when status = 'published' then status else 'ready_to_review' end
  where id = v_listing_id;
end;
$$;

grant execute on function public.vendor_open(text) to anon, authenticated;
grant execute on function public.vendor_save(text, jsonb) to anon, authenticated;
grant execute on function public.vendor_submit(text) to anon, authenticated;

-- ---------------------------------------------------------------- agent side

-- Agent edits a fact. The vendor's original stays in fact_edits (the audit
-- trail), a reason is required, and the result is tagged confirmed by agent.
create or replace function public.agent_update_fact(
  p_listing_id uuid, p_field_key text, p_value jsonb, p_not_sure boolean, p_reason text
) returns public.facts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_old public.facts;
  v_new public.facts;
begin
  if not exists (select 1 from public.listings where id = p_listing_id and agent_id = v_uid) then
    raise exception 'not_your_listing';
  end if;
  if coalesce(trim(p_reason), '') = '' then
    raise exception 'reason_required';
  end if;

  select * into v_old from public.facts where listing_id = p_listing_id and field_key = p_field_key;

  insert into public.facts (listing_id, field_key, value, not_sure, source, confirmed_by_agent, agent_overwrite_reason)
  values (p_listing_id, p_field_key, p_value, coalesce(p_not_sure, false), 'agent', true, trim(p_reason))
  on conflict (listing_id, field_key) do update
    set value = excluded.value,
        not_sure = excluded.not_sure,
        source = 'agent',
        confirmed_by_agent = true,
        agent_overwrite_reason = excluded.agent_overwrite_reason,
        updated_at = now()
  returning * into v_new;

  insert into public.fact_edits (fact_id, listing_id, field_key, old_value, new_value,
                                 changed_by_source, changed_by_agent_id, reason)
  values (v_new.id, p_listing_id, p_field_key, v_old.value, p_value, 'agent', v_uid, trim(p_reason));

  return v_new;
end;
$$;

-- Agent confirms a vendor's answer as it stands (checked against a document, say).
create or replace function public.agent_confirm_fact(p_listing_id uuid, p_field_key text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.listings where id = p_listing_id and agent_id = auth.uid()) then
    raise exception 'not_your_listing';
  end if;
  update public.facts set confirmed_by_agent = true, updated_at = now()
  where listing_id = p_listing_id and field_key = p_field_key;
end;
$$;

-- Sign off and publish. A hazard note is passed when the review screen
-- raised a Rule 10.7 prompt; it prints on the fact sheet.
create or replace function public.agent_sign_off(p_listing_id uuid, p_hazard_note text default null)
returns public.listings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.listings;
begin
  update public.listings
  set status = 'published',
      signed_off_at = now(),
      signed_off_by = auth.uid(),
      last_confirmed_at = now(),
      published_at = coalesce(published_at, now()),
      has_pending_review = false,
      hazard_note = nullif(trim(p_hazard_note), '')
  where id = p_listing_id and agent_id = auth.uid()
  returning * into v_row;
  if not found then
    raise exception 'not_your_listing';
  end if;
  return v_row;
end;
$$;

revoke all on function public.agent_update_fact(uuid, text, jsonb, boolean, text) from public, anon;
revoke all on function public.agent_confirm_fact(uuid, text) from public, anon;
revoke all on function public.agent_sign_off(uuid, text) from public, anon;
grant execute on function public.agent_update_fact(uuid, text, jsonb, boolean, text) to authenticated;
grant execute on function public.agent_confirm_fact(uuid, text) to authenticated;
grant execute on function public.agent_sign_off(uuid, text) to authenticated;

-- ---------------------------------------------------------------- buyer side

-- The published fact sheet behind a QR code. Only approved content:
-- no vendor name or phone, no owner names, nothing before sign-off.
create or replace function public.public_fact_sheet(p_qr_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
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
      from public.facts f where f.listing_id = l.id), '[]'::jsonb)
  )
  from public.listings l
  join public.agents a on a.id = l.agent_id
  where l.qr_token = p_qr_token and l.status = 'published';
$$;
grant execute on function public.public_fact_sheet(text) to anon, authenticated;
