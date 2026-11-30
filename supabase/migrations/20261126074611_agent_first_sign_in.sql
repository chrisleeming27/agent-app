-- The agency a solo agent works under (e.g. their brokerage), shown on their fact sheets.
-- Multi-seat agency accounts (public.agencies) are phase 2.
alter table public.agents add column if not exists agency_name text;

-- Called once, right after an agent's first SMS sign-in, to create their profile.
-- Security definer so the client never needs insert rights on agents, and so
-- is_agency_admin / plan / agency_id can't be self-assigned.
create or replace function public.complete_agent_profile(
  p_display_name text,
  p_license_number text default null,
  p_agency_name text default null
) returns public.agents
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_phone text;
  v_row public.agents;
begin
  if v_uid is null then
    raise exception 'Not signed in';
  end if;
  if coalesce(trim(p_display_name), '') = '' then
    raise exception 'Name is required';
  end if;

  select u.phone into v_phone from auth.users u where u.id = v_uid;

  insert into public.agents (id, display_name, license_number, agency_name, phone)
  values (v_uid, trim(p_display_name), nullif(trim(p_license_number), ''),
          nullif(trim(p_agency_name), ''), v_phone)
  on conflict (id) do update
    set display_name = excluded.display_name,
        license_number = excluded.license_number,
        agency_name = excluded.agency_name
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.complete_agent_profile(text, text, text) from public, anon;
grant execute on function public.complete_agent_profile(text, text, text) to authenticated;
