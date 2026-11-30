-- CHR-36: count views of the public fact sheet (/f/<qr token>) and PDF
-- downloads, and show the totals to the listing's agent.
--
-- Privacy (NZ Privacy Act): no IP address, user agent, device ID or account
-- is stored. The browser makes a random ID that it keeps for 30 minutes and
-- sends with each event. The database stores only a hash of it, salted with
-- the listing ID (so the same browser can't be linked across listings), uses
-- it to count repeat loads once, and wipes it once it's older than 30 minutes.
--
-- Access:
-- * fact_sheet_events has RLS on and no policies, and no table grants to
--   anon/authenticated: nobody reads or writes it directly.
-- * Buyers (anon) record events only through record_fact_sheet_event, keyed
--   by QR token. It returns nothing, so it can't be used to read counts or to
--   test whether a token exists.
-- * Agents read totals through agent_fact_sheet_stats, for their own
--   listings only.
--
-- Doesn't redefine public_fact_sheet or any other existing function.

create table public.fact_sheet_events (
  id bigint generated always as identity primary key,
  listing_id uuid not null references public.listings(id) on delete cascade,
  kind text not null check (kind in ('view', 'pdf')),
  -- sha256(listing_id || ':' || browser's random ID). Null after 30 minutes.
  visitor_hash text check (visitor_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);
create index fact_sheet_events_listing_idx on public.fact_sheet_events (listing_id, kind, created_at desc);
create index fact_sheet_events_hash_idx on public.fact_sheet_events (created_at) where visitor_hash is not null;

alter table public.fact_sheet_events enable row level security;
revoke all on table public.fact_sheet_events from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Public: record one view or PDF download. Silently ignores anything it
-- won't count (unknown/unpublished token, bad input, repeat, owner, flood).
-- ---------------------------------------------------------------------------
create or replace function public.record_fact_sheet_event(p_qr_token text, p_kind text, p_visitor text default null)
returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_listing uuid;
  v_agent uuid;
  v_hash text;
begin
  if p_kind is null or p_kind not in ('view', 'pdf') then return; end if;
  if p_qr_token is null or length(p_qr_token) > 64 then return; end if;
  -- The browser's ID is a random UUID; anything else is ignored.
  if p_visitor is not null and p_visitor !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return;
  end if;

  select l.id, l.agent_id into v_listing, v_agent
  from public.listings l
  where l.qr_token = p_qr_token and l.status = 'published';
  if v_listing is null then return; end if;

  -- The listing's own agent, if signed in, doesn't count. (The web page
  -- also skips recording when the agent app opened it; see FactSheetEvents.)
  if auth.uid() is not null and auth.uid() = v_agent then return; end if;

  -- One writer per listing at a time, so the repeat and flood checks hold.
  perform pg_advisory_xact_lock(hashtextextended('fact_sheet_events:' || v_listing::text, 0));

  -- Flood guard: at most 60 events a minute per listing.
  if (select count(*) from public.fact_sheet_events
      where listing_id = v_listing and created_at > now() - interval '1 minute') >= 60 then
    return;
  end if;

  if p_visitor is not null then
    v_hash := encode(sha256(convert_to(v_listing::text || ':' || p_visitor, 'UTF8')), 'hex');
    -- Repeat loads within 30 minutes count once; a double tap on Download
    -- PDF (within 10 seconds) counts once.
    if exists (
      select 1 from public.fact_sheet_events
      where listing_id = v_listing and kind = p_kind and visitor_hash = v_hash
        and created_at > now() - case when p_kind = 'view' then interval '30 minutes' else interval '10 seconds' end
    ) then
      return;
    end if;
  end if;

  insert into public.fact_sheet_events (listing_id, kind, visitor_hash) values (v_listing, p_kind, v_hash);

  -- Hashes are only needed for 30 minutes; drop older ones.
  update public.fact_sheet_events set visitor_hash = null
  where visitor_hash is not null and created_at < now() - interval '30 minutes';
end;
$$;

-- ---------------------------------------------------------------------------
-- Agent: totals for one of their own listings.
-- ---------------------------------------------------------------------------
create or replace function public.agent_fact_sheet_stats(p_listing_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_out jsonb;
begin
  if not exists (select 1 from public.listings where id = p_listing_id and agent_id = auth.uid()) then
    raise exception 'not_your_listing';
  end if;
  select jsonb_build_object(
    'views', count(*) filter (where kind = 'view'),
    'pdf_downloads', count(*) filter (where kind = 'pdf'),
    'views_7d', count(*) filter (where kind = 'view' and created_at > now() - interval '7 days'),
    'last_viewed_at', max(created_at) filter (where kind = 'view')
  ) into v_out
  from public.fact_sheet_events
  where listing_id = p_listing_id;
  return v_out;
end;
$$;

revoke all on function public.record_fact_sheet_event(text, text, text) from public;
grant execute on function public.record_fact_sheet_event(text, text, text) to anon, authenticated;
revoke all on function public.agent_fact_sheet_stats(uuid) from public, anon;
grant execute on function public.agent_fact_sheet_stats(uuid) to authenticated;
