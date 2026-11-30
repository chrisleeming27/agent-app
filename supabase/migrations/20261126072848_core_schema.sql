-- Know My Home: core schema (agencies, agents, listings, facts, audit trail)

create extension if not exists "pgcrypto";

-- Agencies: optional. A solo agent has no agency_id.
create table agencies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  brand_logo_url text,
  brand_color text,
  plan text not null default 'premium_agency' check (plan in ('premium_agency')),
  created_at timestamptz not null default now()
);

-- Agents: one row per agent, linked 1:1 to a Supabase auth user.
create table agents (
  id uuid primary key references auth.users(id) on delete cascade,
  agency_id uuid references agencies(id) on delete set null,
  is_agency_admin boolean not null default false,
  display_name text not null,
  license_number text,
  phone text,
  plan text not null default 'solo' check (plan in ('solo', 'agency_seat')),
  created_at timestamptz not null default now()
);
create index agents_agency_id_idx on agents(agency_id);

create type property_type as enum ('house', 'apartment', 'townhouse', 'lifestyle_block', 'section');
create type listing_status as enum ('draft', 'sent_to_vendor', 'ready_to_review', 'published');

create table listings (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references agents(id) on delete cascade,
  agency_id uuid references agencies(id) on delete set null,
  property_type property_type,
  address_line text not null,
  suburb text,
  city text not null,
  linz_title_ref text,
  status listing_status not null default 'draft',
  pdf_url text,
  qr_token text unique default encode(gen_random_bytes(12), 'hex'),
  signed_off_at timestamptz,
  signed_off_by uuid references agents(id),
  has_pending_review boolean not null default false,
  last_confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  published_at timestamptz
);
create index listings_agent_id_idx on listings(agent_id);
create index listings_agency_id_idx on listings(agency_id);

-- Vendor links: single-use per listing, expire after 14 days, can be revoked,
-- and a fresh link can resume the same response set (resumed_from_id).
create table vendor_links (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references listings(id) on delete cascade,
  token text not null unique default encode(gen_random_bytes(16), 'hex'),
  expires_at timestamptz not null default (now() + interval '14 days'),
  revoked_at timestamptz,
  resumed_from_id uuid references vendor_links(id),
  created_at timestamptz not null default now()
);
create index vendor_links_listing_id_idx on vendor_links(listing_id);

-- Facts: current/published value for each questionnaire field, one row per field per listing.
create type fact_source as enum ('vendor', 'agent', 'linz', 'cotality', 'council');

create table facts (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references listings(id) on delete cascade,
  field_key text not null,
  value jsonb,
  not_sure boolean not null default false,
  not_sure_confirmed boolean not null default false,
  source fact_source not null,
  confirmed_by_agent boolean not null default false,
  agent_overwrite_reason text,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (listing_id, field_key)
);
create index facts_listing_id_idx on facts(listing_id);

-- Fact edits: full audit trail. Every change to a fact's value is logged here,
-- including the vendor's original answer even after an agent overwrites it,
-- and edits a vendor makes after the agent has already signed off.
create table fact_edits (
  id uuid primary key default gen_random_uuid(),
  fact_id uuid not null references facts(id) on delete cascade,
  listing_id uuid not null references listings(id) on delete cascade,
  field_key text not null,
  old_value jsonb,
  new_value jsonb,
  changed_by_source fact_source not null,
  changed_by_agent_id uuid references agents(id),
  reason text,
  created_at timestamptz not null default now()
);
create index fact_edits_fact_id_idx on fact_edits(fact_id);
create index fact_edits_listing_id_idx on fact_edits(listing_id);

-- Row-level security: an agent can read/write their own listings, or any
-- listing belonging to their agency if they're an agency admin.
alter table agencies enable row level security;
alter table agents enable row level security;
alter table listings enable row level security;
alter table vendor_links enable row level security;
alter table facts enable row level security;
alter table fact_edits enable row level security;

create policy "agents read own row" on agents
  for select using (id = auth.uid());

create policy "agents read own agency" on agencies
  for select using (id in (select agency_id from agents where id = auth.uid()));

create policy "agents manage own or agency listings" on listings
  for all using (
    agent_id = auth.uid()
    or (
      agency_id is not null
      and agency_id = (select agency_id from agents where id = auth.uid())
      and (select is_agency_admin from agents where id = auth.uid())
    )
  );

create policy "agents manage vendor links on their listings" on vendor_links
  for all using (
    listing_id in (select id from listings where agent_id = auth.uid())
  );

create policy "agents manage facts on their listings" on facts
  for all using (
    listing_id in (select id from listings where agent_id = auth.uid())
  );

create policy "agents read fact edits on their listings" on fact_edits
  for select using (
    listing_id in (select id from listings where agent_id = auth.uid())
  );
