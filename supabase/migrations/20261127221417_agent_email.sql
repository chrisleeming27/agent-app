alter table public.agents add column if not exists email text;

create or replace function public.complete_agent_profile(p_display_name text, p_license_number text default null, p_agency_name text default null)
returns public.agents
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_phone text;
  v_email text;
  v_row public.agents;
begin
  if v_uid is null then raise exception 'Not signed in'; end if;
  if coalesce(trim(p_display_name), '') = '' then raise exception 'Name is required'; end if;
  select nullif(u.phone,''), nullif(u.email,'') into v_phone, v_email from auth.users u where u.id = v_uid;
  insert into public.agents (id, display_name, license_number, agency_name, phone, email)
  values (v_uid, trim(p_display_name), nullif(trim(p_license_number), ''), nullif(trim(p_agency_name), ''), v_phone, v_email)
  on conflict (id) do update
    set display_name = excluded.display_name,
        license_number = excluded.license_number,
        agency_name = excluded.agency_name,
        email = coalesce(excluded.email, public.agents.email);
  select * into v_row from public.agents where id = v_uid;
  return v_row;
end;
$$;
