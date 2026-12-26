grant delete,update(title,body) on public.announcements to authenticated;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('reels','reels',false,52428800,array['video/mp4','video/webm','video/quicktime']);
create table public.reels(
 id uuid primary key default gen_random_uuid(),
 author_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
 path text unique not null check(path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(mp4|webm|mov)$'),
 caption text not null default '' check(length(caption)<=1000),
 created_at timestamptz not null default now());
create index reels_latest on public.reels(created_at desc,id);
create index reels_profile on public.reels(author_id,created_at desc);
create table public.reel_actions(
 id uuid primary key default gen_random_uuid(),
 reel_id uuid not null references public.reels on delete cascade,
 user_id uuid not null default auth.uid() references public.profiles on delete cascade,
 kind text not null check(kind in ('like','save','comment','repost')),
 body text not null default '' check(length(body)<=500 and (kind!='comment' or trim(body)<>'')),
 created_at timestamptz not null default now());
create unique index reel_toggle on public.reel_actions(reel_id,user_id,kind) where kind!='comment';
create index reel_discussion on public.reel_actions(reel_id,created_at);
alter table public.reels enable row level security;
alter table public.reel_actions enable row level security;
revoke all on public.reels,public.reel_actions from public,anon,authenticated;
grant select,delete,insert(path,caption),update(caption) on public.reels to authenticated;
grant select,delete,insert(reel_id,kind,body) on public.reel_actions to authenticated;
create policy watch on public.reels for select to authenticated using ((select public.mw_session_ok()));
create policy publish on public.reels for insert to authenticated with check
(author_id=auth.uid() and split_part(path,'/',1)=auth.uid()::text and public.mw_session_ok() and mw_internal.can_contact(auth.uid())
and exists(select from storage.objects where bucket_id='reels' and name=path and owner_id=auth.uid()::text));
create policy revise on public.reels for update to authenticated using(author_id=auth.uid() and public.mw_session_ok() and mw_internal.can_contact(auth.uid()));
create policy discard on public.reels for delete to authenticated using(author_id=auth.uid() and public.mw_session_ok());
create policy reactions on public.reel_actions for select to authenticated using((select public.mw_session_ok()) and (kind!='save' or user_id=auth.uid()));
create policy react on public.reel_actions for insert to authenticated with check(user_id=auth.uid() and public.mw_session_ok() and mw_internal.can_contact(auth.uid()));
create policy undo on public.reel_actions for delete to authenticated using(user_id=auth.uid() and public.mw_session_ok());
create policy upload_clip on storage.objects for insert to authenticated with check(bucket_id='reels' and split_part(name,'/',1)=auth.uid()::text and public.mw_session_ok() and mw_internal.can_contact(auth.uid()));
create policy read_clip on storage.objects for select to authenticated using(bucket_id='reels' and (select public.mw_session_ok()) and (owner_id=auth.uid()::text or exists(select from public.reels where path=name)));
create policy remove_clip on storage.objects for delete to authenticated using(bucket_id='reels' and public.mw_session_ok() and owner_id=auth.uid()::text);
notify pgrst,'reload schema';
alter table public.reels add column poster text check(length(poster)<50000 and poster like 'data:image/jpeg;base64,%');
grant insert(poster) on public.reels to authenticated;
create function public.reel_counts(clip uuid) returns table(action text,total bigint,mine boolean)
language sql stable security invoker set search_path='' as $$
 select kind,count(*),bool_or(user_id=(select auth.uid())) from public.reel_actions where reel_id=clip group by kind
$$;
revoke all on function public.reel_counts(uuid) from public,anon;
grant execute on function public.reel_counts(uuid) to authenticated;
notify pgrst,'reload schema';