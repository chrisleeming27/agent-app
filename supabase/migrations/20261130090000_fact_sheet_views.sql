-- CHR-36: count how often each public fact sheet is viewed and its PDF printed.
--
-- * fact_sheet_events holds one row per counted view ('view') or Download PDF
--   tap ('pdf'). No IP address, user agent or device ID is stored. The only
--   visitor value is visitor_key: a random UUID the visitor's browser makes
--   and throws away after 30 minutes, used only to count repeat loads once.
-- * record_fact_sheet_event is the only way in (anon and authenticated, via
--   the web server route). It counts published listings only, skips a repeat
--   of the same kind from the same visitor_key within 30 minutes, and skips
--   the listing's own agent when called with their session.
-- * agent_fact_sheet_stats gives the listing's agent the totals: views,
--   PDF downloads and views in the last 7 days.
--
-- No app role can read or write the table directly.

create table if not exists public.fact_sheet_events (
  id bigint generated always as identity primary key,
  listing_id uuid not null references public.listings(id) on delete cascade,
  kind text not null check (kind in ('view', 'pdf')),
  visitor_key uuid,
  created_at timestamptz not null default now()
);

create index if not exists fact_sheet_events_listing_idx
  on public.fact_sheet_events (listing_id, kind, created_at desc);

alter table public.fact_sheet_events enable row level security;
revoke all on table public.fact_sheet_events from public, anon, authenticated;

create or replace function public.record_fact_sheet_event(p_qr_token text, p_kind text, p_visitor_key uuid default null)
returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_listing public.listings;
begin
  if p_kind is null or p_kind not in ('view', 'pdf') then
    raise exception 'bad_kind';
  end if;

  select * into v_listing from public.listings
   where qr_token = p_qr_token and status = 'published';
  if not found then
    return false;
  end if;

  -- The agent looking at their own fact sheet isn't a buyer.
  if v_listing.agent_id = (select auth.uid()) then
    return false;
  end if;

  -- Same browser, same kind, within 30 minutes: already counted.
  if p_visitor_key is not null and exists (
    select 1 from public.fact_sheet_events e
     where e.listing_id = v_listing.id
       and e.kind = p_kind
       and e.visitor_key = p_visitor_key
       and e.created_at > now() - interval '30 minutes'
  ) then
    return false;
  end if;

  insert into public.fact_sheet_events (listing_id, kind, visitor_key)
  values (v_listing.id, p_kind, p_visitor_key);
  return true;
end;
$$;
revoke all on function public.record_fact_sheet_event(text, text, uuid) from public;
grant execute on function public.record_fact_sheet_event(text, text, uuid) to anon, authenticated;

create or replace function public.agent_fact_sheet_stats(p_listing_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.listings l where l.id = p_listing_id and l.agent_id = (select auth.uid())) then
    raise exception 'not_your_listing';
  end if;

  return (
    select jsonb_build_object(
      'views', count(*) filter (where e.kind = 'view'),
      'pdf_downloads', count(*) filter (where e.kind = 'pdf'),
      'views_7d', count(*) filter (where e.kind = 'view' and e.created_at > now() - interval '7 days'))
    from public.fact_sheet_events e
    where e.listing_id = p_listing_id
  );
end;
$$;
revoke all on function public.agent_fact_sheet_stats(uuid) from public, anon;
grant execute on function public.agent_fact_sheet_stats(uuid) to authenticated;
