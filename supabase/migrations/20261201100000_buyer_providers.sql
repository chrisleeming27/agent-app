-- CHR-54: "Next steps for buyers" on the public fact sheet, from the agent's
-- own list of building inspectors and property lawyers.
--
-- * agent_providers: each agent's recommended providers, entered once in the
--   agent app and reused on every listing. Only the agent can read or change
--   their own rows (RLS); anon has no table access at all.
-- * Each provider says whether the agent (or their agency) gets a benefit for
--   the referral, and what it is. The fact sheet discloses it next to the
--   entry (REAA Code of Conduct: referral benefits must be disclosed).
-- * listings.show_buyer_providers: per-listing switch on the review screen.
--   Off hides the whole "Next steps for buyers" section.
-- * agent_set_buyer_providers: the only way to flip that switch.
-- * public_fact_sheet_providers: what the QR link needs, by QR token, for
--   published listings only. Kept separate from public_fact_sheet (as
--   public_fact_sheet_branding is) so this migration doesn't redefine it.
--   Read live, not from the sign-off snapshot: providers aren't facts about
--   the property, a contact change or a new provider should reach every
--   listing without re-signing each, and switching the section off must
--   take effect straight away.

create table if not exists public.agent_providers (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null default auth.uid() references public.agents(id) on delete cascade,
  kind text not null check (kind in ('inspector', 'lawyer')),
  name text not null check (length(btrim(name)) between 1 and 120),
  details text check (details is null or length(details) <= 200),
  phone text check (phone is null or phone ~ '^\+?[0-9][0-9 ()-]{5,19}$'),
  -- http(s) only, so a javascript: or data: URL can never reach the fact sheet.
  website text check (website is null or (website ~* '^https?://[a-z0-9]' and website !~ '\s' and length(website) <= 300)),
  referral_benefit boolean not null default false,
  benefit_details text check (benefit_details is null or length(benefit_details) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint agent_providers_contact check (phone is not null or website is not null),
  -- A benefit must say what it is, so the disclosure is explicit.
  constraint agent_providers_benefit_described check (
    not referral_benefit or length(btrim(coalesce(benefit_details, ''))) > 0)
);

create index if not exists agent_providers_agent_id_idx on public.agent_providers(agent_id);

alter table public.agent_providers enable row level security;

drop policy if exists "agent reads own providers" on public.agent_providers;
create policy "agent reads own providers" on public.agent_providers
  for select to authenticated using (agent_id = (select auth.uid()));
drop policy if exists "agent adds own providers" on public.agent_providers;
create policy "agent adds own providers" on public.agent_providers
  for insert to authenticated with check (agent_id = (select auth.uid()));
drop policy if exists "agent edits own providers" on public.agent_providers;
create policy "agent edits own providers" on public.agent_providers
  for update to authenticated using (agent_id = (select auth.uid())) with check (agent_id = (select auth.uid()));
drop policy if exists "agent removes own providers" on public.agent_providers;
create policy "agent removes own providers" on public.agent_providers
  for delete to authenticated using (agent_id = (select auth.uid()));

revoke all on table public.agent_providers from public, anon, authenticated;
grant select, insert, update, delete on table public.agent_providers to authenticated;

create or replace function public._agent_providers_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public._agent_providers_touch() from public, anon, authenticated;

drop trigger if exists agent_providers_touch on public.agent_providers;
create trigger agent_providers_touch before update on public.agent_providers
  for each row execute function public._agent_providers_touch();

-- Per-listing switch. On by default: an agent with no providers still gets
-- the general advice, and one with providers gets them on every listing.
alter table public.listings add column if not exists show_buyer_providers boolean not null default true;

create or replace function public.agent_set_buyer_providers(p_listing_id uuid, p_show boolean)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_show is null then
    raise exception 'show_required';
  end if;
  update public.listings set show_buyer_providers = p_show
  where id = p_listing_id and agent_id = (select auth.uid());
  if not found then
    raise exception 'not_your_listing';
  end if;
  return p_show;
end;
$$;
revoke all on function public.agent_set_buyer_providers(uuid, boolean) from public, anon;
grant execute on function public.agent_set_buyer_providers(uuid, boolean) to authenticated;

-- The QR link: whether to show the section and, if so, the listing agent's
-- providers. Only the columns buyers need; no ids, no agent_id.
create or replace function public.public_fact_sheet_providers(p_qr_token text)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'show', l.show_buyer_providers,
    'providers', case when l.show_buyer_providers then coalesce((
      select jsonb_agg(jsonb_build_object(
        'kind', p.kind,
        'name', p.name,
        'details', p.details,
        'phone', p.phone,
        'website', p.website,
        'referral_benefit', p.referral_benefit,
        'benefit_details', case when p.referral_benefit then p.benefit_details end)
        order by p.kind, p.created_at, p.id)
      from public.agent_providers p
      where p.agent_id = l.agent_id), '[]'::jsonb) else '[]'::jsonb end)
  from public.listings l
  where l.qr_token = p_qr_token and l.status = 'published';
$$;
revoke all on function public.public_fact_sheet_providers(text) from public;
grant execute on function public.public_fact_sheet_providers(text) to anon, authenticated;
