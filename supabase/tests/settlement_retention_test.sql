-- CHR-40: tests for agent_mark_settled and run_settlement_retention.
-- Runs in one transaction and rolls back. Prints ALL RETENTION TESTS PASSED, or
-- stops at the first failed assert.
--
-- On a Supabase branch or local stack (migrations already applied):
--   psql "$DB_URL" -f supabase/tests/settlement_retention_test.sql
-- On plain PostgreSQL 16 (no Docker):
--   createdb kmh && psql -d kmh -f supabase/tests/local_postgres_stub.sql
--   for f in supabase/migrations/*.sql; do psql -d kmh -v ON_ERROR_STOP=1 -f "$f"; done
--   psql -d kmh -f supabase/tests/settlement_retention_test.sql
--
-- Sets request.jwt.claim.sub to act as an agent, which is what auth.uid() reads
-- (on Supabase and in the stub).
\set ON_ERROR_STOP 1
begin;
insert into auth.users (id) values ('22222222-2222-2222-2222-222222222222'), ('33333333-3333-3333-3333-333333333333');
insert into agents (id, display_name) values ('22222222-2222-2222-2222-222222222222', 'Agent A'), ('33333333-3333-3333-3333-333333333333', 'Agent B');
-- a: settled 13 months ago; b: never settled; c: settled 6 months ago; d: settled exactly 12 months before "now"
insert into listings (id, agent_id, address_line, city, status, vendor_name, vendor_phone, settled_on) values
 ('aaaaaaaa-0000-0000-0000-000000000000', '22222222-2222-2222-2222-222222222222', '1 Old St', 'Wellington', 'published', 'Vera Vendor', '+64211111111', date '2025-11-01'),
 ('bbbbbbbb-0000-0000-0000-000000000000', '22222222-2222-2222-2222-222222222222', '2 New St', 'Wellington', 'published', 'Bob Vendor', '+64212222222', null),
 ('cccccccc-0000-0000-0000-000000000000', '22222222-2222-2222-2222-222222222222', '3 Mid St', 'Wellington', 'published', 'Cat Vendor', '+64213333333', date '2026-06-01'),
 ('dddddddd-0000-0000-0000-000000000000', '22222222-2222-2222-2222-222222222222', '4 Edge St', 'Wellington', 'published', 'Dee Vendor', '+64214444444', date '2025-12-02');
insert into listing_documents (listing_id, storage_path, thumb_path, doc_type, original_name, mime_type, size_bytes, status, published)
select l, l::text || '/' || n || '.jpg', case when n = 1 then l::text || '/' || n || '.thumb.jpg' end, 'photo', 'Vera kitchen ' || n || '.jpg', 'image/jpeg', 100, 'uploaded', n = 1
from (values ('aaaaaaaa-0000-0000-0000-000000000000'::uuid), ('bbbbbbbb-0000-0000-0000-000000000000'), ('cccccccc-0000-0000-0000-000000000000')) v(l), generate_series(1, 2) n;
insert into facts (listing_id, field_key, value, source) select id, 'year_built', '"1998"', 'vendor' from listings;
insert into fact_edits (fact_id, listing_id, field_key, old_value, new_value, changed_by_source, reason)
select f.id, f.listing_id, 'year_built', '"1997"', '"1998"', 'agent', 'checked council records' from facts f;
insert into vendor_links (listing_id) select id from listings;
insert into fact_sheet_versions (listing_id, version, snapshot, signed_off_at)
select id, 1, public._fact_sheet_payload(id), now() - interval '14 months' from listings;
insert into fact_sheet_versions (listing_id, version, snapshot, signed_off_at)
select id, 2, public._fact_sheet_payload(id) || jsonb_build_object('vendor_name', vendor_name), now() - interval '13 months' from listings;

do $$ begin
  assert jsonb_array_length((select snapshot->'images' from fact_sheet_versions where listing_id = 'aaaaaaaa-0000-0000-0000-000000000000' and version = 1)) = 1, 'setup: snapshot has 1 image';
end $$;

-- Run as at 2 Dec 2026 10:00 NZ (= 1 Dec 21:00 UTC)
create temp table t_run as select public.run_settlement_retention('2026-12-01 21:00:00+00') as n;
do $$ begin assert (select n from t_run) = 2, format('expected 2 listings processed (a and d), got %s', (select n from t_run)); end $$;

do $$
declare r record;
begin
  -- a: past retention
  select * into r from listings where id = 'aaaaaaaa-0000-0000-0000-000000000000';
  assert r.vendor_name is null and r.vendor_phone is null, 'a: contact details cleared';
  assert r.personal_data_deleted_at = '2026-12-01 21:00:00+00', 'a: deleted timestamp set';
  assert r.settled_on = date '2025-11-01', 'a: settlement date kept';
  assert (select count(*) from listing_documents where listing_id = r.id) = 0, 'a: document rows deleted';
  assert (select count(*) from retention_storage_deletions where listing_id = r.id and deleted_at is null) = 3, 'a: 2 files + 1 thumb queued';
  assert (select count(*) from fact_sheet_versions where listing_id = r.id) = 2, 'a: versions kept';
  assert not exists (select 1 from fact_sheet_versions where listing_id = r.id and (snapshot ? 'vendor_name' or snapshot ? 'vendor_phone')), 'a: no contact keys in versions';
  assert not exists (select 1 from fact_sheet_versions where listing_id = r.id and snapshot::text ~ 'Vera|\+6421'), 'a: no vendor name/phone/file name anywhere in versions';
  assert (select jsonb_array_length(snapshot->'images') from fact_sheet_versions where listing_id = r.id and version = 1) = 0, 'a: image paths stripped';
  assert (select snapshot->'images_deleted' from fact_sheet_versions where listing_id = r.id and version = 1) = '[{"doc_type": "photo"}]'::jsonb, 'a: published image kept as doc_type only';
  assert (select snapshot->'facts' from fact_sheet_versions where listing_id = r.id and version = 1) is not null, 'a: facts kept in version';
  assert (select count(*) from fact_edits where listing_id = r.id) = 1, 'a: audit trail kept';
  assert (select count(*) from facts where listing_id = r.id) = 1, 'a: facts kept';
  assert not exists (select 1 from vendor_links where listing_id = r.id and revoked_at is null), 'a: vendor links revoked';
  assert (select documents_deleted from retention_events where listing_id = r.id) = 2, 'a: retention event logged';
  -- d: exactly 12 months (settled 2 Dec 2025, NZ date is 2 Dec 2026)
  assert (select personal_data_deleted_at is not null and vendor_name is null from listings where id = 'dddddddd-0000-0000-0000-000000000000'), 'd: deleted on the 12-month boundary';
  -- b: never settled
  select * into r from listings where id = 'bbbbbbbb-0000-0000-0000-000000000000';
  assert r.vendor_name = 'Bob Vendor' and r.vendor_phone = '+64212222222' and r.personal_data_deleted_at is null, 'b: untouched';
  assert (select count(*) from listing_documents where listing_id = r.id) = 2, 'b: docs untouched';
  assert (select count(*) from retention_storage_deletions where listing_id = r.id) = 0, 'b: nothing queued';
  assert (select jsonb_array_length(snapshot->'images') from fact_sheet_versions where listing_id = r.id and version = 1) = 1, 'b: version untouched';
  assert exists (select 1 from vendor_links where listing_id = r.id and revoked_at is null), 'b: link still live';
  -- c: settled 6 months ago
  select * into r from listings where id = 'cccccccc-0000-0000-0000-000000000000';
  assert r.vendor_name = 'Cat Vendor' and r.personal_data_deleted_at is null, 'c: untouched';
  assert (select count(*) from listing_documents where listing_id = r.id) = 2, 'c: docs untouched';
end $$;

-- d not yet due one day earlier: checked via a fresh listing
insert into listings (id, agent_id, address_line, city, vendor_name, settled_on) values
 ('eeeeeeee-0000-0000-0000-000000000000', '22222222-2222-2222-2222-222222222222', '5 Soon St', 'Wellington', 'Eve Vendor', date '2025-12-03');
-- second run (same time): idempotent, e (due tomorrow NZ) untouched
truncate t_run; insert into t_run select public.run_settlement_retention('2026-12-01 21:00:00+00');
do $$ begin
  assert (select n from t_run) = 0, 'second run processes nothing';
  assert (select vendor_name from listings where id = 'eeeeeeee-0000-0000-0000-000000000000') = 'Eve Vendor', 'e: one day short, untouched';
  assert (select count(*) from retention_events) = 2, 'no duplicate events';
end $$;

-- ---- agent_mark_settled and the column guard, as the signed-in agent
grant all on t_run to authenticated;
set local role authenticated;
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', true);
do $$ begin assert (public.agent_mark_settled('bbbbbbbb-0000-0000-0000-000000000000', date '2026-11-20')).settled_on = date '2026-11-20', 'agent can mark settled'; end $$;
do $$ begin
  begin perform public.agent_mark_settled('bbbbbbbb-0000-0000-0000-000000000000', (now() at time zone 'Pacific/Auckland')::date + 2);
        raise exception 'future date accepted'; exception when others then assert sqlerrm = 'settlement_date_in_future', sqlerrm; end;
  begin perform public.agent_mark_settled('aaaaaaaa-0000-0000-0000-000000000000', date '2026-01-01');
        raise exception 'changed after deletion'; exception when others then assert sqlerrm = 'personal_data_already_deleted', sqlerrm; end;
  begin update listings set personal_data_deleted_at = null where id = 'aaaaaaaa-0000-0000-0000-000000000000';
        raise exception 'direct update allowed'; exception when others then assert sqlerrm = 'use_agent_mark_settled', sqlerrm; end;
  begin update listings set settled_on = date '2020-01-01' where id = 'bbbbbbbb-0000-0000-0000-000000000000';
        raise exception 'direct update allowed'; exception when others then assert sqlerrm = 'use_agent_mark_settled', sqlerrm; end;
  -- other columns still editable directly
  update listings set suburb = 'Te Aro' where id = 'bbbbbbbb-0000-0000-0000-000000000000';
  -- clearing a mistaken date
  assert (public.agent_mark_settled('bbbbbbbb-0000-0000-0000-000000000000', null)).settled_on is null, 'agent can clear';
  begin perform public.run_settlement_retention(now());
        raise exception 'agent could run the job'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub', '33333333-3333-3333-3333-333333333333', true);
do $$ begin
  begin perform public.agent_mark_settled('bbbbbbbb-0000-0000-0000-000000000000', date '2026-11-20');
        raise exception 'other agent allowed'; exception when others then assert sqlerrm = 'not_your_listing', sqlerrm; end;
  begin perform count(*) from retention_events; raise exception 'agent read retention_events';
  exception when insufficient_privilege then null; end;
  begin perform count(*) from retention_storage_deletions; raise exception 'agent read deletion queue';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'ALL RETENTION TESTS PASSED';
rollback;
