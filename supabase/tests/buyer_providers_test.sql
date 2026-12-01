-- CHR-54: RLS and functions for agent_providers / "Next steps for buyers".
-- Runs in one transaction and rolls back. Prints ALL PROVIDER TESTS PASSED,
-- or stops at the first failed check.
--
-- On a Supabase branch or local stack (migrations already applied):
--   psql "$DB_URL" -f supabase/tests/buyer_providers_test.sql
-- On plain PostgreSQL 16 (no Docker):
--   createdb kmh && psql -d kmh -f supabase/tests/local_postgres_stub.sql
--   for f in supabase/migrations/*.sql; do psql -d kmh -v ON_ERROR_STOP=1 -f "$f"; done
--   psql -d kmh -f supabase/tests/buyer_providers_test.sql
--
-- request.jwt.claim.sub is what auth.uid() reads (on Supabase and in the stub).
\set ON_ERROR_STOP 1
begin;
insert into auth.users (id) values ('a0000000-0000-0000-0000-00000000000a'), ('b0000000-0000-0000-0000-00000000000b');
insert into agents (id, display_name) values
  ('a0000000-0000-0000-0000-00000000000a', 'Agent A'), ('b0000000-0000-0000-0000-00000000000b', 'Agent B');
insert into listings (id, agent_id, address_line, city, status, qr_token) values
  ('aaaaaaaa-1111-0000-0000-000000000000', 'a0000000-0000-0000-0000-00000000000a', '1 A St', 'Wellington', 'published', 'qr-a'),
  ('aaaaaaaa-2222-0000-0000-000000000000', 'a0000000-0000-0000-0000-00000000000a', '2 A St', 'Wellington', 'draft', 'qr-a-draft'),
  ('bbbbbbbb-1111-0000-0000-000000000000', 'b0000000-0000-0000-0000-00000000000b', '1 B St', 'Wellington', 'published', 'qr-b');

-- ---- Agent A adds providers --------------------------------------------
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-00000000000a', true);

insert into agent_providers (kind, name, details, phone, website, referral_benefit, benefit_details) values
  ('inspector', 'Harbour Inspections', 'NZIBI member', '04 555 0101', 'https://harbour.example.nz', true, '$100 referral fee'),
  ('lawyer', 'Aro Law', null, '+64 4 555 0102', null, false, null);

do $$ begin
  assert (select count(*) from agent_providers) = 2, 'A sees own 2 providers';
  assert (select bool_and(agent_id = 'a0000000-0000-0000-0000-00000000000a') from agent_providers), 'agent_id defaults to auth.uid()';
end $$;

-- Validation: contact required, http(s) only, benefit must be described.
do $$ begin
  begin
    insert into agent_providers (kind, name) values ('lawyer', 'No Contact');
    assert false, 'a provider with no phone or website was accepted';
  exception when check_violation then null; end;
  begin
    insert into agent_providers (kind, name, website) values ('lawyer', 'Bad', 'javascript:alert(1)');
    assert false, 'javascript: website was accepted';
  exception when check_violation then null; end;
  begin
    insert into agent_providers (kind, name, phone, referral_benefit) values ('lawyer', 'Fee', '045550000', true);
    assert false, 'referral benefit with no description was accepted';
  exception when check_violation then null; end;
  begin
    insert into agent_providers (kind, name, phone) values ('plumber', 'Pipes', '045550000');
    assert false, 'unknown kind accepted';
  exception when check_violation then null; end;
  begin
    insert into agent_providers (agent_id, kind, name, phone) values ('b0000000-0000-0000-0000-00000000000b', 'lawyer', 'Sneaky', '045550000');
    assert false, 'A inserted a provider for B';
  exception when insufficient_privilege then null; end;
end $$;

-- ---- Agent B: can't see or change A's rows -------------------------------
select set_config('request.jwt.claim.sub', 'b0000000-0000-0000-0000-00000000000b', true);
insert into agent_providers (kind, name, website) values ('inspector', 'B Checks', 'https://b.example.nz');
do $$
declare n int;
begin
  assert (select count(*) from agent_providers) = 1, 'B sees only own provider';
  update agent_providers set name = 'Hijacked' where name = 'Harbour Inspections';
  get diagnostics n = row_count;
  assert n = 0, 'B updated A''s provider';
  delete from agent_providers where name = 'Aro Law';
  get diagnostics n = row_count;
  assert n = 0, 'B deleted A''s provider';
  -- B can't move own row to A
  begin
    update agent_providers set agent_id = 'a0000000-0000-0000-0000-00000000000a' where name = 'B Checks';
    assert false, 'B reassigned a provider to A';
  exception when insufficient_privilege then null; end;
  -- B can't flip A's listing switch
  begin
    perform agent_set_buyer_providers('aaaaaaaa-1111-0000-0000-000000000000', false);
    assert false, 'B switched off A''s listing';
  exception when raise_exception then null; end;
end $$;

-- ---- Agent A edits and deletes own ---------------------------------------
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-00000000000a', true);
do $$
declare n int;
begin
  update agent_providers set details = 'NZIBI member, Wellington' where name = 'Harbour Inspections';
  get diagnostics n = row_count;
  assert n = 1, 'A edits own provider';
end $$;

-- ---- Anon: no table access; public function shows published only --------
reset role;
set local role anon;
select set_config('request.jwt.claim.sub', '', true);
do $$
declare j jsonb;
begin
  begin
    perform 1 from agent_providers;
    assert false, 'anon read agent_providers';
  exception when insufficient_privilege then null; end;
  begin
    perform agent_set_buyer_providers('aaaaaaaa-1111-0000-0000-000000000000', false);
    assert false, 'anon called agent_set_buyer_providers';
  exception when insufficient_privilege then null; end;

  j := public_fact_sheet_providers('qr-a');
  assert (j->>'show')::boolean, 'shown by default';
  assert jsonb_array_length(j->'providers') = 2, 'A''s listing shows A''s 2 providers, not B''s';
  assert j->'providers'->0->>'kind' = 'inspector', 'inspectors first';
  assert j->'providers'->0->>'benefit_details' = '$100 referral fee', 'benefit disclosed';
  assert (j->'providers'->0) ? 'referral_benefit', 'referral flag present';
  assert not ((j->'providers'->0) ? 'agent_id') and not ((j->'providers'->0) ? 'id'), 'no ids exposed';
  assert public_fact_sheet_providers('qr-a-draft') is null, 'draft listing returns nothing';
  assert public_fact_sheet_providers('nope') is null, 'unknown token returns nothing';
  assert jsonb_array_length(public_fact_sheet_providers('qr-b')->'providers') = 1, 'B''s listing shows B''s provider';
end $$;

-- ---- Switch off per listing ----------------------------------------------
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-00000000000a', true);
select agent_set_buyer_providers('aaaaaaaa-1111-0000-0000-000000000000', false);
reset role;
set local role anon;
do $$
declare j jsonb := public_fact_sheet_providers('qr-a');
begin
  assert not (j->>'show')::boolean, 'switched off';
  assert jsonb_array_length(j->'providers') = 0, 'no providers when off';
end $$;

-- ---- No providers: shown, empty list -------------------------------------
reset role;
delete from agent_providers where agent_id = 'b0000000-0000-0000-0000-00000000000b';
set local role anon;
do $$
declare j jsonb := public_fact_sheet_providers('qr-b');
begin
  assert (j->>'show')::boolean and jsonb_array_length(j->'providers') = 0, 'empty list for agent with none';
end $$;

reset role;
\echo ALL PROVIDER TESTS PASSED
rollback;
