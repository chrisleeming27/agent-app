-- Know My Home: furniture/chattels marketplace

create type item_status as enum ('included', 'for_sale', 'taking', 'sold', 'in_shared_marketplace');
create type swipe_decision as enum ('buy', 'pass', 'maybe');

create table marketplace_items (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references listings(id) on delete cascade,
  title text not null,
  description text,
  price_cents integer,
  photo_url text,
  status item_status not null default 'for_sale',
  -- optional per-listing toggle: does the agent see/manage this listing's items, or just the vendor
  agent_access_enabled boolean not null default false,
  created_at timestamptz not null default now()
);
create index marketplace_items_listing_id_idx on marketplace_items(listing_id);
create index marketplace_items_status_idx on marketplace_items(status);

-- The buyer-first swipe session on a single listing's items (before anything
-- goes to the shared marketplace). No buyer account required for this step.
create table item_swipes (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references marketplace_items(id) on delete cascade,
  buyer_session_id text not null,
  decision swipe_decision not null,
  created_at timestamptz not null default now()
);
create index item_swipes_item_id_idx on item_swipes(item_id);

-- A sale, whether bought by the listing's buyer first or later on the shared
-- marketplace. platform_fee_cents is a flat 3% of price_cents, collected via
-- Stripe Connect.
create table marketplace_sales (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references marketplace_items(id) on delete cascade,
  buyer_contact text,
  price_cents integer not null,
  platform_fee_cents integer not null,
  stripe_payment_intent_id text,
  sold_via text not null default 'buyer_first' check (sold_via in ('buyer_first', 'shared_marketplace')),
  created_at timestamptz not null default now()
);
create index marketplace_sales_item_id_idx on marketplace_sales(item_id);

alter table marketplace_items enable row level security;
alter table item_swipes enable row level security;
alter table marketplace_sales enable row level security;

create policy "agents manage items on their listings when access is enabled" on marketplace_items
  for all using (
    listing_id in (select id from listings where agent_id = auth.uid())
  );

create policy "agents read swipes on their listings' items" on item_swipes
  for select using (
    item_id in (
      select mi.id from marketplace_items mi
      join listings l on l.id = mi.listing_id
      where l.agent_id = auth.uid()
    )
  );

create policy "agents read sales on their listings' items" on marketplace_sales
  for select using (
    item_id in (
      select mi.id from marketplace_items mi
      join listings l on l.id = mi.listing_id
      where l.agent_id = auth.uid()
    )
  );
