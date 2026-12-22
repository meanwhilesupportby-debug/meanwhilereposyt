-- Выполни этот SQL в Supabase Dashboard → SQL Editor.
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  first_name text not null check (char_length(first_name) between 1 and 60),
  last_name text check (last_name is null or char_length(last_name) <= 60),
  username text check (username is null or username ~ '^[A-Za-z0-9_]{3,24}$'),
  bio text not null default '',
  avatar_url text,
  public_key text,
  private_key_backup jsonb,
  updated_at timestamptz not null default now()
);

alter table public.profiles add column if not exists username text;
alter table public.profiles add column if not exists bio text not null default '';
alter table public.profiles add column if not exists public_key text;
alter table public.profiles add column if not exists private_key_backup jsonb;
-- Lowercase comparison makes usernames unique even when users type different casing.
create unique index if not exists profiles_username_ci_unique_idx
  on public.profiles (lower(username)) where username is not null;

alter table public.profiles enable row level security;
drop policy if exists "Users can read profiles" on public.profiles;
drop policy if exists "Users can create own profile" on public.profiles;
drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can read profiles" on public.profiles for select to authenticated using (true);
create policy "Users can create own profile" on public.profiles for insert to authenticated with check ((select auth.uid()) = id);
create policy "Users can update own profile" on public.profiles for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
grant select, insert, update on public.profiles to authenticated;

-- Private one-to-one messages. The app uses this table for history and Realtime updates.
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 4000),
  ciphertext text,
  nonce text,
  encrypted_keys jsonb,
  created_at timestamptz not null default now(),
  check (sender_id <> recipient_id)
);

create index if not exists messages_pair_created_idx
  on public.messages (sender_id, recipient_id, created_at desc);
create index if not exists messages_recipient_created_idx
  on public.messages (recipient_id, created_at desc);

alter table public.messages enable row level security;
grant select, insert on public.messages to authenticated;
drop policy if exists "Chat members can read messages" on public.messages;
create policy "Chat members can read messages" on public.messages
  for select to authenticated
  using ((select auth.uid()) = sender_id or (select auth.uid()) = recipient_id);
drop policy if exists "Users can send as themselves" on public.messages;
create policy "Users can send as themselves" on public.messages
  for insert to authenticated
  with check ((select auth.uid()) = sender_id);

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages'
  ) then
    execute 'alter publication supabase_realtime add table public.messages';
  end if;
end $$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 3145728, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 3145728, allowed_mime_types = array['image/jpeg','image/png','image/webp'];

drop policy if exists "Users upload their own avatar" on storage.objects;
drop policy if exists "Users update their own avatar" on storage.objects;
create policy "Users upload their own avatar" on storage.objects for insert to authenticated
with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid()::text));
create policy "Users update their own avatar" on storage.objects for update to authenticated
using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid()::text));

-- Official developer announcements: everyone signed in can read; only the
-- verified Meanwhile developer account can publish.
create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index if not exists announcements_created_at_idx
  on public.announcements (created_at desc);
alter table public.announcements enable row level security;
grant select, insert on public.announcements to authenticated;
drop policy if exists "Signed-in users can read announcements" on public.announcements;
create policy "Signed-in users can read announcements" on public.announcements
  for select to authenticated using (true);
drop policy if exists "Only verified developer can publish announcements" on public.announcements;
create policy "Only verified developer can publish announcements" on public.announcements
  for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and (select auth.uid()) = '7b3d85ee-fdda-409f-88fc-9ccdca0bf889'::uuid
  );

-- Persist news reactions and follows across devices and browser reloads.
create table if not exists public.announcement_reactions (
  announcement_id uuid not null references public.announcements(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  reaction text not null check (reaction in ('like','dislike','heart')),
  created_at timestamptz not null default now(),
  primary key (announcement_id,user_id)
);
alter table public.announcement_reactions enable row level security;
grant select,insert,update,delete on public.announcement_reactions to authenticated;
drop policy if exists "Signed-in users can read announcement reactions" on public.announcement_reactions;
create policy "Signed-in users can read announcement reactions" on public.announcement_reactions for select to authenticated using (true);
drop policy if exists "Users can add own announcement reactions" on public.announcement_reactions;
create policy "Users can add own announcement reactions" on public.announcement_reactions for insert to authenticated with check ((select auth.uid())=user_id);
drop policy if exists "Users can update own announcement reactions" on public.announcement_reactions;
create policy "Users can update own announcement reactions" on public.announcement_reactions for update to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
drop policy if exists "Users can remove own announcement reactions" on public.announcement_reactions;
create policy "Users can remove own announcement reactions" on public.announcement_reactions for delete to authenticated using ((select auth.uid())=user_id);

create table if not exists public.follows (
  follower_id uuid not null references auth.users(id) on delete cascade,
  following_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id,following_id),
  check (follower_id <> following_id)
);
create index if not exists follows_following_idx on public.follows(following_id);
alter table public.follows enable row level security;
grant select,insert,delete on public.follows to authenticated;
drop policy if exists "Signed-in users can read follow totals" on public.follows;
create policy "Signed-in users can read follow totals" on public.follows for select to authenticated using (true);
drop policy if exists "Users can follow as themselves" on public.follows;
create policy "Users can follow as themselves" on public.follows for insert to authenticated with check ((select auth.uid())=follower_id);
drop policy if exists "Users can unfollow as themselves" on public.follows;
create policy "Users can unfollow as themselves" on public.follows for delete to authenticated using ((select auth.uid())=follower_id);

create table if not exists public.sponsor_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  granted_at timestamptz not null default now()
);
alter table public.sponsor_accounts enable row level security;
grant select on public.sponsor_accounts to authenticated;
drop policy if exists "Signed-in users can read sponsor badges" on public.sponsor_accounts;
create policy "Signed-in users can read sponsor badges" on public.sponsor_accounts for select to authenticated using (true);

-- Profiles are exposed through username search or existing message threads only.
drop policy if exists "Users can read profiles" on public.profiles;
drop policy if exists "Users can read own profile" on public.profiles;
create policy "Users can read own profile" on public.profiles for select to authenticated using ((select auth.uid())=id);
create or replace function public.search_profiles(search_username text)
returns table(id uuid, first_name text, last_name text, username text, bio text, avatar_url text, is_developer boolean, is_sponsor boolean)
language sql stable security definer set search_path = ''
as $$
  select p.id,p.first_name,p.last_name,p.username,p.bio,p.avatar_url,
    exists(select 1 from public.developer_accounts d where d.user_id=p.id),
    exists(select 1 from public.sponsor_accounts s where s.user_id=p.id)
  from public.profiles p
  where (select auth.uid()) is not null and p.id <> (select auth.uid())
    and pg_catalog.lower(p.username) like
      pg_catalog.lower(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(pg_catalog.btrim(search_username),'!','!!'),'%','!%'),'_','!_')) || '%'
      escape '!'
    and pg_catalog.char_length(pg_catalog.btrim(search_username)) >= 2
  order by p.username limit 20;
$$;
revoke all on function public.search_profiles(text) from public, anon;
grant execute on function public.search_profiles(text) to authenticated;

create or replace function public.get_chat_profiles()
returns table(id uuid, first_name text, last_name text, username text, bio text, avatar_url text, is_developer boolean, is_sponsor boolean)
language sql stable security definer set search_path = ''
as $$
  select distinct p.id,p.first_name,p.last_name,p.username,p.bio,p.avatar_url,
    exists(select 1 from public.developer_accounts d where d.user_id=p.id),
    exists(select 1 from public.sponsor_accounts s where s.user_id=p.id)
  from public.profiles p
  where (select auth.uid()) is not null and p.id <> (select auth.uid())
    and exists(select 1 from public.messages m where
      (m.sender_id=(select auth.uid()) and m.recipient_id=p.id) or
      (m.recipient_id=(select auth.uid()) and m.sender_id=p.id));
$$;
revoke all on function public.get_chat_profiles() from public, anon;
grant execute on function public.get_chat_profiles() to authenticated;

create or replace function public.get_profile_public_key(profile_id uuid)
returns text language sql stable security definer set search_path = ''
as $$ select p.public_key from public.profiles p where p.id=profile_id and (select auth.uid()) is not null; $$;
revoke all on function public.get_profile_public_key(uuid) from public, anon;
grant execute on function public.get_profile_public_key(uuid) to authenticated;

create or replace function public.grant_meanwhile_role(target_username text, target_role text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare target_id uuid;
begin
  if not exists(select 1 from public.developer_accounts where user_id=(select auth.uid())) then
    raise exception 'Only verified developers may grant badges';
  end if;
  select p.id into target_id from public.profiles p
    where pg_catalog.lower(p.username)=pg_catalog.lower(pg_catalog.replace(pg_catalog.btrim(target_username),'@','')) limit 1;
  if target_id is null then raise exception 'Username not found'; end if;
  if target_role='developer' then
    insert into public.developer_accounts(user_id) values(target_id) on conflict do nothing;
  elsif target_role='sponsor' then
    insert into public.sponsor_accounts(user_id) values(target_id) on conflict do nothing;
  else raise exception 'Unknown role'; end if;
  return true;
end;
$$;
revoke all on function public.grant_meanwhile_role(text,text) from public, anon;
grant execute on function public.grant_meanwhile_role(text,text) to authenticated;

drop policy if exists "Only verified developer can publish announcements" on public.announcements;
drop policy if exists "Verified staff can publish announcements" on public.announcements;
create policy "Verified staff can publish announcements" on public.announcements for insert to authenticated
with check (author_id=(select auth.uid()) and (
  exists(select 1 from public.developer_accounts d where d.user_id=(select auth.uid())) or
  exists(select 1 from public.sponsor_accounts s where s.user_id=(select auth.uid()))
));

-- One reaction per signed-in user and announcement; all signed-in users can
-- see reaction totals, but can change only their own choice.
create table if not exists public.announcement_reactions (
  announcement_id uuid not null references public.announcements(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  reaction text not null check (reaction in ('like', 'dislike', 'heart')),
  created_at timestamptz not null default now(),
  primary key (announcement_id, user_id)
);
create index if not exists announcement_reactions_user_idx
  on public.announcement_reactions (user_id, announcement_id);
alter table public.announcement_reactions enable row level security;
grant select, insert, update, delete on public.announcement_reactions to authenticated;
drop policy if exists "Signed-in users can read announcement reactions" on public.announcement_reactions;
create policy "Signed-in users can read announcement reactions" on public.announcement_reactions
  for select to authenticated using (true);
drop policy if exists "Users can add own announcement reactions" on public.announcement_reactions;
create policy "Users can add own announcement reactions" on public.announcement_reactions
  for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "Users can update own announcement reactions" on public.announcement_reactions;
create policy "Users can update own announcement reactions" on public.announcement_reactions
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "Users can remove own announcement reactions" on public.announcement_reactions;
create policy "Users can remove own announcement reactions" on public.announcement_reactions
  for delete to authenticated using ((select auth.uid()) = user_id);

-- Keep profile names and usernames complete at the database boundary too.
alter table public.profiles alter column username set not null;

-- Developer status is stored separately so users cannot grant it to themselves.
create table if not exists public.developer_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  granted_at timestamptz not null default now()
);
alter table public.developer_accounts enable row level security;
grant select on public.developer_accounts to authenticated;
drop policy if exists "Signed-in users can read developer badges" on public.developer_accounts;
create policy "Signed-in users can read developer badges" on public.developer_accounts
  for select to authenticated using (true);
insert into public.developer_accounts (user_id)
values ('7b3d85ee-fdda-409f-88fc-9ccdca0bf889'::uuid)
on conflict (user_id) do nothing;

-- The first two accounts created after pre1ent receive the developer role.
create schema if not exists private;
create or replace function private.assign_first_two_developers()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  granted_count integer;
begin
  if new.id = '7b3d85ee-fdda-409f-88fc-9ccdca0bf889'::uuid then
    return new;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('meanwhile-first-two-developers'));
  select count(*) into granted_count
  from public.developer_accounts
  where user_id <> '7b3d85ee-fdda-409f-88fc-9ccdca0bf889'::uuid;
  if granted_count < 2 then
    insert into public.developer_accounts (user_id) values (new.id)
    on conflict (user_id) do nothing;
  end if;
  return new;
end;
$$;
revoke all on function private.assign_first_two_developers() from public, anon, authenticated;
drop trigger if exists meanwhile_first_two_developers on auth.users;
create trigger meanwhile_first_two_developers
  after insert on auth.users
  for each row execute function private.assign_first_two_developers();

drop policy if exists "Only verified developer can publish announcements" on public.announcements;
create policy "Only verified developer can publish announcements" on public.announcements
  for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and exists (
      select 1 from public.developer_accounts developers
      where developers.user_id = (select auth.uid())
    )
  );
