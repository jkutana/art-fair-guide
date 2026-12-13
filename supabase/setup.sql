-- Art Fair Guide: cloud sync setup. Paste into Supabase -> SQL Editor -> Run. Safe to run again.
-- Each signed-in person can only read and write their own lists, notes and files.
-- A list owner can turn on a read-only share link; get_shared_list() serves it.

create table if not exists public.lists (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id         text not null,
  fair       text not null,
  name       text not null,
  codes      text[] not null default '{}',
  notes      jsonb not null default '{}',
  done       jsonb not null default '{}',
  share_token text unique,
  deleted    boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table if not exists public.notes (
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id          text not null,
  fair        text not null,
  booth       text,
  body        text not null default '',
  created     bigint not null,
  attachments jsonb not null default '[]',   -- [{kind, type, path}] paths in the note-media bucket
  deleted     boolean not null default false,
  updated_at  timestamptz not null default now(),
  primary key (user_id, id)
);

create index if not exists lists_user_fair on public.lists (user_id, fair);
create index if not exists notes_user_fair on public.notes (user_id, fair);

-- Signed-in people can use the tables; the policies below limit them to their own rows.
grant select, insert, update, delete on public.lists, public.notes to authenticated;
revoke all on public.lists, public.notes from anon;

alter table public.lists enable row level security;
alter table public.notes enable row level security;

drop policy if exists "own lists" on public.lists;
create policy "own lists" on public.lists for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "own notes" on public.notes;
create policy "own notes" on public.notes for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Photos and recordings: private bucket, one folder per person: <user_id>/<note_id>/<file>
insert into storage.buckets (id, name, public, file_size_limit)
values ('note-media', 'note-media', false, 26214400)
on conflict (id) do nothing;

drop policy if exists "own media read" on storage.objects;
create policy "own media read" on storage.objects for select to authenticated
  using (bucket_id = 'note-media' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "own media write" on storage.objects;
create policy "own media write" on storage.objects for insert to authenticated
  with check (bucket_id = 'note-media' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "own media update" on storage.objects;
create policy "own media update" on storage.objects for update to authenticated
  using (bucket_id = 'note-media' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "own media delete" on storage.objects;
create policy "own media delete" on storage.objects for delete to authenticated
  using (bucket_id = 'note-media' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Media in a shared list can be read by anyone holding the share link.
-- The check: the file belongs to a live note about a booth on a list that has sharing turned on.
-- (A security definer function, because people opening a share link can't read the tables directly.)
create or replace function public.media_is_shared(object_name text)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.notes n
    join public.lists l on l.user_id = n.user_id and l.fair = n.fair and n.booth = any (l.codes)
    where l.share_token is not null and not l.deleted and not n.deleted
      and n.user_id::text = split_part(object_name, '/', 1)
      and n.id = split_part(object_name, '/', 2)
  )
$$;
revoke all on function public.media_is_shared(text) from public;
grant execute on function public.media_is_shared(text) to anon, authenticated;

drop policy if exists "shared media read" on storage.objects;
create policy "shared media read" on storage.objects for select to anon, authenticated
  using (bucket_id = 'note-media' and public.media_is_shared(name));

-- Read-only view of one shared list and the notes on its booths.
create or replace function public.get_shared_list(token text)
returns json
language sql
security definer
set search_path = public
stable
as $$
  select json_build_object(
    'fair', l.fair, 'name', l.name, 'codes', l.codes, 'notes', l.notes, 'done', l.done, 'updated_at', l.updated_at,
    'items', coalesce((
      select json_agg(json_build_object('id', n.id, 'booth', n.booth, 'body', n.body, 'created', n.created, 'attachments', n.attachments) order by n.created)
      from public.notes n
      where n.user_id = l.user_id and n.fair = l.fair and not n.deleted and n.booth = any (l.codes)
    ), '[]'::json)
  )
  from public.lists l
  where l.share_token = token and length(token) >= 20 and not l.deleted
$$;

revoke all on function public.get_shared_list(text) from public;
grant execute on function public.get_shared_list(text) to anon, authenticated;
