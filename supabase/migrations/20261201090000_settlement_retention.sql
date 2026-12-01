-- CHR-40: delete the vendor's personal data 12 months after settlement
-- (Privacy Act 2020, principle 9: keep personal information no longer than
-- needed). Decision (Chris, 30 Nov 2026): 12 months after the settlement date
-- the agent records, delete the vendor's contact details and uploads; keep the
-- published fact sheet versions and the audit trail, without contact details.
-- To be checked with a lawyer before launch.
--
-- * listings.settled_on: the settlement date, set by the agent through
--   agent_mark_settled (no future dates; can be changed or cleared until the
--   data is deleted).
-- * run_settlement_retention(): run daily by pg_cron. For each listing settled
--   12 months or more ago (NZ date) that still has personal data, it
--     - clears vendor_name and vendor_phone,
--     - revokes every vendor link (the questionnaire can't be reopened),
--     - deletes the listing_documents rows (vendor and agent uploads) and
--       queues their Storage objects in retention_storage_deletions,
--     - strips file paths and names from the images in every fact sheet
--       version, keeping one {doc_type} entry per image so the record still
--       shows what was published and when,
--     - records personal_data_deleted_at and a retention_events row.
--   Listings with no settlement date, or settled less than 12 months ago, are
--   never touched.
-- * Storage objects can't be removed properly with SQL (deleting from
--   storage.objects leaves the files in the underlying store). The
--   retention-storage edge function deletes the queued objects with the
--   Storage API and marks them done. Once the document rows are gone no app
--   role can read those objects anyway (the storage policies join through
--   listing_documents), so the files are unreachable from the moment the SQL
--   job runs, and gone once the function has run.
-- * fact_edits, fact_amendments, facts and fact_sheet_versions are kept: they
--   hold property facts and sources, not vendor contact details.

alter table public.listings
  add column if not exists settled_on date,
  add column if not exists settlement_recorded_at timestamptz,
  add column if not exists settlement_recorded_by uuid references public.agents(id),
  add column if not exists personal_data_deleted_at timestamptz;

create index if not exists listings_retention_due_idx
  on public.listings (settled_on)
  where settled_on is not null and personal_data_deleted_at is null;

-- Agents can update their own listings directly (RLS "for all"), so guard the
-- retention columns: only the functions below (running as their owner) may
-- change them.
create or replace function public._guard_retention_columns() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated')
     and (new.settled_on is distinct from old.settled_on
          or new.settlement_recorded_at is distinct from old.settlement_recorded_at
          or new.settlement_recorded_by is distinct from old.settlement_recorded_by
          or new.personal_data_deleted_at is distinct from old.personal_data_deleted_at) then
    raise exception 'use_agent_mark_settled';
  end if;
  return new;
end;
$$;

drop trigger if exists listings_guard_retention on public.listings;
create trigger listings_guard_retention
  before update on public.listings
  for each row execute function public._guard_retention_columns();

-- Storage objects waiting for the retention-storage edge function.
create table if not exists public.retention_storage_deletions (
  id bigint generated always as identity primary key,
  listing_id uuid references public.listings(id) on delete set null,
  bucket_id text not null,
  object_path text not null,
  queued_at timestamptz not null default now(),
  deleted_at timestamptz,
  attempts integer not null default 0,
  last_error text,
  unique (bucket_id, object_path)
);
create index if not exists retention_storage_deletions_pending_idx
  on public.retention_storage_deletions (queued_at) where deleted_at is null;

-- Anonymised record of each deletion: which listing, when, and counts only.
create table if not exists public.retention_events (
  id bigint generated always as identity primary key,
  listing_id uuid references public.listings(id) on delete set null,
  settled_on date not null,
  deleted_at timestamptz not null,
  documents_deleted integer not null,
  objects_queued integer not null,
  versions_scrubbed integer not null
);

alter table public.retention_storage_deletions enable row level security;
alter table public.retention_events enable row level security;
revoke all on table public.retention_storage_deletions from public, anon, authenticated;
revoke all on table public.retention_events from public, anon, authenticated;
grant select, update on table public.retention_storage_deletions to service_role;
grant select on table public.retention_events to service_role;

-- ------------------------------------------------------------ agent action

-- Record (or correct, or clear with null) the settlement date. Not allowed
-- once the personal data has been deleted, so the record can't be reset.
create or replace function public.agent_mark_settled(p_listing_id uuid, p_settled_on date)
returns public.listings
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_row public.listings;
  v_today date := (now() at time zone 'Pacific/Auckland')::date;
begin
  select * into v_row from public.listings where id = p_listing_id and agent_id = v_uid for update;
  if not found then
    raise exception 'not_your_listing';
  end if;
  if v_row.personal_data_deleted_at is not null then
    raise exception 'personal_data_already_deleted';
  end if;
  if p_settled_on is not null and p_settled_on > v_today then
    raise exception 'settlement_date_in_future';
  end if;
  if p_settled_on is not null and p_settled_on < date '2000-01-01' then
    raise exception 'settlement_date_too_early';
  end if;

  update public.listings
  set settled_on = p_settled_on,
      settlement_recorded_at = case when p_settled_on is null then null else now() end,
      settlement_recorded_by = case when p_settled_on is null then null else v_uid end
  where id = p_listing_id
  returning * into v_row;
  return v_row;
end;
$$;
revoke all on function public.agent_mark_settled(uuid, date) from public, anon;
grant execute on function public.agent_mark_settled(uuid, date) to authenticated;

-- ------------------------------------------------------------ retention job

-- Returns the number of listings whose personal data was deleted.
-- p_now is for tests; the cron job calls it with no arguments.
create or replace function public.run_settlement_retention(p_now timestamptz default now())
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_today date := (p_now at time zone 'Pacific/Auckland')::date;
  v_listing public.listings;
  v_docs integer;
  v_objects integer;
  v_versions integer;
  v_done integer := 0;
begin
  for v_listing in
    select * from public.listings
    where settled_on is not null
      and personal_data_deleted_at is null
      and (settled_on + interval '12 months')::date <= v_today
    order by settled_on
    for update skip locked
  loop
    -- Queue the files first, then delete the rows that pointed at them.
    with paths as (
      select d.storage_path as p from public.listing_documents d where d.listing_id = v_listing.id
      union
      select d.thumb_path from public.listing_documents d where d.listing_id = v_listing.id and d.thumb_path is not null
    ), queued as (
      insert into public.retention_storage_deletions (listing_id, bucket_id, object_path, queued_at)
      select v_listing.id, 'listing-documents', p, p_now from paths
      on conflict (bucket_id, object_path) do nothing
      returning 1
    )
    select count(*) into v_objects from queued;

    delete from public.listing_documents where listing_id = v_listing.id;
    get diagnostics v_docs = row_count;

    -- Fact sheet versions: keep everything except file paths and names.
    update public.fact_sheet_versions v
    set snapshot = (v.snapshot - 'vendor_name' - 'vendor_phone')
      || jsonb_build_object(
           'images', '[]'::jsonb,
           'images_deleted', coalesce((
             select jsonb_agg(jsonb_build_object('doc_type', i->>'doc_type'))
             from jsonb_array_elements(case when jsonb_typeof(v.snapshot->'images') = 'array'
                                            then v.snapshot->'images' else '[]'::jsonb end) i), '[]'::jsonb),
           'personal_data_deleted_at', p_now)
    where v.listing_id = v_listing.id;
    get diagnostics v_versions = row_count;

    update public.vendor_links
    set revoked_at = coalesce(revoked_at, p_now)
    where listing_id = v_listing.id;

    update public.listings
    set vendor_name = null,
        vendor_phone = null,
        personal_data_deleted_at = p_now
    where id = v_listing.id;

    insert into public.retention_events (listing_id, settled_on, deleted_at, documents_deleted, objects_queued, versions_scrubbed)
    values (v_listing.id, v_listing.settled_on, p_now, v_docs, v_objects, v_versions);

    v_done := v_done + 1;
  end loop;
  return v_done;
end;
$$;
revoke all on function public.run_settlement_retention(timestamptz) from public, anon, authenticated;

-- ------------------------------------------------------------ schedule

-- Daily at 02:17 NZ standard time (14:17 UTC). pg_cron must be enabled on the
-- project (Dashboard > Database > Extensions > pg_cron, or the create
-- extension below). If it can't be enabled here, the migration still applies
-- and prints a notice; schedule the job by hand afterwards with the same
-- cron.schedule call.
do $do$
begin
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise notice 'pg_cron not available (%). Schedule run_settlement_retention by hand.', sqlerrm;
    return;
  end;
  perform cron.schedule('settlement-retention-daily', '17 14 * * *', 'select public.run_settlement_retention()');
end;
$do$;

-- The retention-storage edge function also needs a schedule. It isn't set up
-- here because the call has to carry a secret (see
-- supabase/functions/retention-storage/index.ts). After deploying it:
--
--   select vault.create_secret('<RETENTION_CRON_SECRET>', 'retention_cron_secret');
--   select cron.schedule('retention-storage-daily', '47 14 * * *', $$
--     select net.http_post(
--       url := 'https://<project-ref>.supabase.co/functions/v1/retention-storage',
--       headers := jsonb_build_object('x-retention-secret',
--         (select decrypted_secret from vault.decrypted_secrets where name = 'retention_cron_secret'))
--     );
--   $$);
--
-- (needs the pg_net extension.)
