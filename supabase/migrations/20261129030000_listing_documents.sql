-- CHR-29 vendor uploads + CHR-47 photos and plans on the public fact sheet.
--
-- Uploads go to a private bucket. A vendor has no account, so an upload is a
-- two-step capability: vendor_begin_upload(token, ...) checks the vendor link
-- and reserves a random object path; the storage policy lets anon write only
-- to a reserved, still-pending path for 30 minutes; vendor_finish_upload marks
-- it uploaded once the object exists.
--
-- The agent chooses which photos and plans buyers see (show_publicly,
-- public_order). That choice goes live at sign-off (published,
-- published_order), the same way answer changes do.

create table public.listing_documents (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete cascade,
  storage_path text not null unique,
  thumb_path text unique,
  doc_type text not null check (doc_type in ('photo', 'plans', 'consent', 'builders_report', 'lim', 'warranty', 'other')),
  original_name text not null,
  mime_type text not null check (mime_type in ('image/jpeg', 'image/png', 'image/heic', 'image/heif', 'application/pdf')),
  size_bytes integer not null check (size_bytes > 0 and size_bytes <= 20971520),
  uploaded_by text not null default 'vendor' check (uploaded_by in ('vendor', 'agent')),
  status text not null default 'pending' check (status in ('pending', 'uploaded')),
  show_publicly boolean not null default false,
  public_order integer,
  published boolean not null default false,
  published_order integer,
  removal_requested_at timestamptz,
  removed_at timestamptz,
  created_at timestamptz not null default now()
);
create index listing_documents_listing_idx on public.listing_documents (listing_id);

alter table public.listing_documents enable row level security;
create policy "agent reads own listing documents" on public.listing_documents
  for select to authenticated
  using (exists (select 1 from public.listings l where l.id = listing_documents.listing_id and l.agent_id = (select auth.uid())));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('listing-documents', 'listing-documents', false, 20971520,
        array['image/jpeg', 'image/png', 'image/heic', 'image/heif', 'application/pdf'])
on conflict (id) do nothing;

-- Storage policies run as the caller, and anon can't read listing_documents,
-- so the checks go through security-definer helpers that answer yes/no only.
create or replace function public._upload_path_reserved(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.listing_documents d
    where (d.storage_path = p_name or d.thumb_path = p_name)
      and d.status = 'pending'
      and d.created_at > now() - interval '30 minutes'
  );
$$;

create or replace function public._document_path_public(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.listing_documents d
    join public.listings l on l.id = d.listing_id
    where (d.storage_path = p_name or d.thumb_path = p_name)
      and d.published and d.removed_at is null
      and d.doc_type in ('photo', 'plans')
      and l.status = 'published'
  );
$$;

-- Vendor (anon): may write only to a path reserved by vendor_begin_upload in the last 30 minutes.
create policy "vendor uploads to a reserved path" on storage.objects
  for insert to anon
  with check (bucket_id = 'listing-documents' and public._upload_path_reserved(name));

-- Agent: reads files on their own listings.
create policy "agent reads own listing files" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'listing-documents'
    and exists (
      select 1 from public.listing_documents d
      join public.listings l on l.id = d.listing_id
      where (d.storage_path = storage.objects.name or d.thumb_path = storage.objects.name)
        and l.agent_id = (select auth.uid())
    )
  );

-- Buyers (anon): only photos and plans the agent published, on a published listing.
create policy "anyone reads published photos and plans" on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'listing-documents' and public._document_path_public(name));

-- ---------------------------------------------------------------- vendor

create or replace function public.vendor_begin_upload(
  p_token text, p_doc_type text, p_name text, p_mime text, p_size integer, p_with_thumb boolean default false
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_listing uuid := public._vendor_link_listing(p_token);
  v_id uuid := gen_random_uuid();
  v_ext text;
  v_row public.listing_documents;
begin
  if p_mime not in ('image/jpeg', 'image/png', 'image/heic', 'image/heif', 'application/pdf') then
    raise exception 'file_type_not_allowed';
  end if;
  if p_size is null or p_size <= 0 or p_size > 20971520 then
    raise exception 'file_too_big';
  end if;
  v_ext := case p_mime when 'image/jpeg' then 'jpg' when 'image/png' then 'png' when 'application/pdf' then 'pdf' else 'heic' end;
  insert into public.listing_documents (id, listing_id, storage_path, thumb_path, doc_type, original_name, mime_type, size_bytes)
  values (
    v_id, v_listing,
    v_listing || '/' || v_id || '.' || v_ext,
    case when p_with_thumb then v_listing || '/' || v_id || '.thumb.jpg' end,
    p_doc_type, left(coalesce(nullif(trim(p_name), ''), 'Upload'), 200), p_mime, p_size
  )
  returning * into v_row;
  return jsonb_build_object('id', v_row.id, 'path', v_row.storage_path, 'thumb_path', v_row.thumb_path);
end;
$$;

create or replace function public.vendor_finish_upload(p_token text, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_listing uuid := public._vendor_link_listing(p_token);
  v_doc public.listing_documents;
begin
  select * into v_doc from public.listing_documents where id = p_id and listing_id = v_listing;
  if not found then raise exception 'upload_not_found'; end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'listing-documents' and o.name = v_doc.storage_path) then
    raise exception 'upload_missing';
  end if;
  -- A thumbnail that never arrived is dropped rather than left dangling.
  update public.listing_documents
    set status = 'uploaded',
        thumb_path = case when exists (select 1 from storage.objects o where o.bucket_id = 'listing-documents' and o.name = v_doc.thumb_path)
                          then v_doc.thumb_path end
    where id = p_id;
  -- After sign-off, a new upload is something for the agent to look at.
  update public.listings set has_pending_review = true where id = v_listing and status = 'published';
  return jsonb_build_object('id', p_id);
end;
$$;

create or replace function public.vendor_documents(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', d.id, 'doc_type', d.doc_type, 'original_name', d.original_name, 'mime_type', d.mime_type,
    'size_bytes', d.size_bytes, 'created_at', d.created_at,
    'removal_requested', d.removal_requested_at is not null
  ) order by d.created_at), '[]'::jsonb)
  from public.listing_documents d
  where d.listing_id = public._vendor_link_listing(p_token)
    and d.status = 'uploaded' and d.removed_at is null;
$$;

create or replace function public.vendor_remove_document(p_token text, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_listing uuid := public._vendor_link_listing(p_token);
  v_doc public.listing_documents;
begin
  select * into v_doc from public.listing_documents where id = p_id and listing_id = v_listing and removed_at is null;
  if not found then raise exception 'upload_not_found'; end if;
  if v_doc.published then
    -- Buyers keep seeing it until the agent signs off again.
    update public.listing_documents set removal_requested_at = now() where id = p_id;
    update public.listings set has_pending_review = true where id = v_listing;
    return jsonb_build_object('id', p_id, 'pending', true);
  end if;
  update public.listing_documents set removed_at = now(), show_publicly = false where id = p_id;
  return jsonb_build_object('id', p_id, 'pending', false);
end;
$$;

-- ---------------------------------------------------------------- agent

create or replace function public.agent_set_document_public(p_id uuid, p_show boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_doc public.listing_documents;
begin
  select d.* into v_doc from public.listing_documents d join public.listings l on l.id = d.listing_id
  where d.id = p_id and l.agent_id = auth.uid() and d.removed_at is null and d.status = 'uploaded';
  if not found then raise exception 'not_your_listing'; end if;
  if p_show and v_doc.doc_type not in ('photo', 'plans') then
    raise exception 'only_photos_and_plans_can_be_public';
  end if;
  if p_show and v_doc.mime_type not in ('image/jpeg', 'image/png', 'application/pdf') then
    raise exception 'format_not_viewable';
  end if;
  update public.listing_documents
    set show_publicly = p_show,
        public_order = case when p_show then coalesce(public_order,
          (select coalesce(max(public_order), 0) + 1 from public.listing_documents where listing_id = v_doc.listing_id)) end
    where id = p_id;
end;
$$;

create or replace function public.agent_order_documents(p_listing_id uuid, p_ids uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.listings where id = p_listing_id and agent_id = auth.uid()) then
    raise exception 'not_your_listing';
  end if;
  update public.listing_documents d set public_order = x.ord
  from unnest(p_ids) with ordinality as x(id, ord)
  where d.id = x.id and d.listing_id = p_listing_id;
end;
$$;

-- Sign-off now also publishes the photo/plan selection and applies removals.
create or replace function public.agent_sign_off(p_listing_id uuid, p_hazard_note text default null)
returns public.listings
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_row public.listings;
  v_m public.fact_amendments;
  v_fact public.facts;
begin
  if not exists (select 1 from public.listings where id = p_listing_id and agent_id = v_uid) then
    raise exception 'not_your_listing';
  end if;

  for v_m in select * from public.fact_amendments where listing_id = p_listing_id and status = 'pending' loop
    insert into public.facts (listing_id, field_key, value, not_sure, not_sure_confirmed, source, confirmed_by_agent)
    values (p_listing_id, v_m.field_key, v_m.value, v_m.not_sure, false, 'vendor', true)
    on conflict (listing_id, field_key) do update
      set value = excluded.value, not_sure = excluded.not_sure, source = 'vendor',
          confirmed_by_agent = true, agent_overwrite_reason = null, updated_at = now()
    returning * into v_fact;
    insert into public.fact_edits (fact_id, listing_id, field_key, old_value, new_value, changed_by_source, changed_by_agent_id, reason)
    values (v_fact.id, p_listing_id, v_m.field_key, v_m.old_value, v_m.value, 'vendor', v_uid, 'Vendor update after sign-off, approved by agent');
    update public.fact_amendments
      set status = 'approved', resolved_by = v_uid, resolved_at = now(), updated_at = now()
      where id = v_m.id;
  end loop;

  update public.listing_documents
    set removed_at = now(), show_publicly = false, published = false
    where listing_id = p_listing_id and removal_requested_at is not null and removed_at is null;
  update public.listing_documents
    set published = show_publicly, published_order = case when show_publicly then public_order end
    where listing_id = p_listing_id and removed_at is null;

  update public.listings
  set status = 'published',
      signed_off_at = now(),
      signed_off_by = v_uid,
      last_confirmed_at = now(),
      published_at = coalesce(published_at, now()),
      has_pending_review = false,
      hazard_note = nullif(trim(p_hazard_note), '')
  where id = p_listing_id and agent_id = v_uid
  returning * into v_row;
  return v_row;
end;
$$;

grant execute on function public.vendor_begin_upload(text, text, text, text, integer, boolean) to anon, authenticated;
grant execute on function public.vendor_finish_upload(text, uuid) to anon, authenticated;
grant execute on function public.vendor_documents(text) to anon, authenticated;
grant execute on function public.vendor_remove_document(text, uuid) to anon, authenticated;
grant execute on function public.agent_set_document_public(uuid, boolean) to authenticated;
grant execute on function public.agent_order_documents(uuid, uuid[]) to authenticated;
revoke execute on function public.agent_set_document_public(uuid, boolean) from anon;
revoke execute on function public.agent_order_documents(uuid, uuid[]) from anon;
