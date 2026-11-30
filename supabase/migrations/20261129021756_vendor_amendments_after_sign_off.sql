-- CHR-22 / CHR-9: a vendor can change an answer after sign-off. The change is
-- held as a pending amendment; the published fact sheet keeps showing the
-- agent-approved version (with a "pending review" line) until the agent
-- approves the updates and re-signs, or declines them with a reason.

create table if not exists public.fact_amendments (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete cascade,
  field_key text not null,
  old_value jsonb,
  old_not_sure boolean,
  value jsonb,
  not_sure boolean not null default false,
  status text not null default 'pending' check (status in ('pending','approved','declined')),
  decline_reason text,
  resolved_by uuid references public.agents(id),
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists fact_amendments_one_pending
  on public.fact_amendments (listing_id, field_key) where status = 'pending';
create index if not exists fact_amendments_listing on public.fact_amendments (listing_id);

alter table public.fact_amendments enable row level security;
drop policy if exists "agent reads own amendments" on public.fact_amendments;
create policy "agent reads own amendments" on public.fact_amendments
  for select to authenticated
  using (exists (select 1 from public.listings l where l.id = listing_id and l.agent_id = (select auth.uid())));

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
  v_value jsonb;
  v_not_sure boolean;
begin
  select status into v_status from public.listings where id = v_listing_id;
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
    v_value := v_answer->'value';
    if v_value = 'null'::jsonb then v_value := null; end if;
    v_not_sure := coalesce((v_answer->>'not_sure')::boolean, false);

    select * into v_old from public.facts where listing_id = v_listing_id and field_key = v_key;

    if v_status = 'published' then
      -- After sign-off: hold the change for the agent, never touch the live fact.
      if found and v_old.value is not distinct from v_value and v_old.not_sure = v_not_sure then
        delete from public.fact_amendments
          where listing_id = v_listing_id and field_key = v_key and status = 'pending';
        continue;
      end if;
      if not found and v_value is null and not v_not_sure then
        continue;
      end if;
      insert into public.fact_amendments (listing_id, field_key, old_value, old_not_sure, value, not_sure)
      values (v_listing_id, v_key, v_old.value, v_old.not_sure, v_value, v_not_sure)
      on conflict (listing_id, field_key) where status = 'pending' do update
        set value = excluded.value, not_sure = excluded.not_sure, updated_at = now();
      continue;
    end if;

    -- Before sign-off: never overwrite a fact an agent has edited or that came from a record.
    if found and v_old.source <> 'vendor' then
      continue;
    end if;

    insert into public.facts (listing_id, field_key, value, not_sure, not_sure_confirmed, source)
    values (v_listing_id, v_key, v_value, v_not_sure,
            coalesce((v_answer->>'not_sure_confirmed')::boolean, false), 'vendor')
    on conflict (listing_id, field_key) do update
      set value = excluded.value,
          not_sure = excluded.not_sure,
          not_sure_confirmed = excluded.not_sure_confirmed,
          confirmed_by_agent = false,
          updated_at = now();
  end loop;

  if v_status = 'published' then
    update public.listings
      set has_pending_review = exists (
        select 1 from public.fact_amendments a where a.listing_id = v_listing_id and a.status = 'pending')
      where id = v_listing_id;
  else
    update public.listings set status = 'sent_to_vendor'
    where id = v_listing_id and status = 'draft';
  end if;
end;
$$;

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
      ) s), '[]'::jsonb)
  ) into v_result
  from public.listings l
  join public.agents a on a.id = l.agent_id
  where l.id = v_listing_id;
  return v_result;
end;
$$;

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
      status = case when status = 'published' then status else 'ready_to_review' end,
      has_pending_review = case when status = 'published'
        then exists (select 1 from public.fact_amendments a where a.listing_id = v_listing_id and a.status = 'pending')
        else has_pending_review end
  where id = v_listing_id;
end;
$$;

create or replace function public.agent_decline_amendment(p_amendment_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_listing_id uuid;
begin
  if coalesce(trim(p_reason), '') = '' then raise exception 'reason_required'; end if;
  select m.listing_id into v_listing_id
    from public.fact_amendments m join public.listings l on l.id = m.listing_id
    where m.id = p_amendment_id and m.status = 'pending' and l.agent_id = v_uid;
  if not found then raise exception 'not_your_listing'; end if;
  update public.fact_amendments
    set status = 'declined', decline_reason = trim(p_reason), resolved_by = v_uid, resolved_at = now(), updated_at = now()
    where id = p_amendment_id;
  update public.listings
    set has_pending_review = exists (select 1 from public.fact_amendments a where a.listing_id = v_listing_id and a.status = 'pending')
    where id = v_listing_id;
end;
$$;

-- Signing off now also approves any pending vendor updates: they become the
-- live facts, and each change is written to the audit trail.
create or replace function public.agent_sign_off(p_listing_id uuid, p_hazard_note text default null)
returns public.listings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.listings;
  v_m public.fact_amendments;
  v_fact public.facts;
begin
  if not exists (select 1 from public.listings where id = p_listing_id and agent_id = v_uid) then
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
  return v_row;
end;
$$;

-- Buyers see the approved facts plus a plain note when an update is pending.
create or replace function public.public_fact_sheet(p_qr_token text)
returns jsonb
language sql
stable security definer
set search_path = ''
as $$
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
      select jsonb_build_object('data', n.data, 'fetched_at', n.fetched_at, 'checked_at', n.checked_at)
      from public.listing_neighbourhood n
      where n.listing_id = l.id and n.checked_at is not null)
  )
  from public.listings l
  join public.agents a on a.id = l.agent_id
  where l.qr_token = p_qr_token and l.status = 'published';
$$;

revoke all on function public.agent_decline_amendment(uuid, text) from public, anon;
grant execute on function public.agent_decline_amendment(uuid, text) to authenticated;
