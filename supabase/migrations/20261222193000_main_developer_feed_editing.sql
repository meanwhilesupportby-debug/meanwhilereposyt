create table if not exists public.main_developer_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  granted_at timestamptz not null default now(),
  granted_by uuid not null references auth.users(id)
);
alter table public.main_developer_accounts enable row level security;
drop policy if exists "Main developer badges are visible to signed-in users" on public.main_developer_accounts;
create policy "Main developer badges are visible to signed-in users"
  on public.main_developer_accounts for select to authenticated using (true);
revoke insert, update, delete, truncate, references, trigger on public.main_developer_accounts from anon, authenticated;
grant select on public.main_developer_accounts to authenticated;
insert into public.main_developer_accounts(user_id,granted_by)
values ('7b3d85ee-fdda-409f-88fc-9ccdca0bf889','7b3d85ee-fdda-409f-88fc-9ccdca0bf889')
on conflict (user_id) do nothing;

drop function if exists public.admin_update_user(text,boolean,boolean,boolean,boolean);
create or replace function public.admin_update_user(
  target_username text, grant_developer boolean, grant_sponsor boolean,
  is_blocked boolean, grant_panel_access boolean default null,
  grant_main_developer boolean default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  target uuid;
  is_root boolean := (select auth.uid()) = '7b3d85ee-fdda-409f-88fc-9ccdca0bf889'::uuid;
begin
  if actor is null or not public.admin_is_panel_admin() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if grant_panel_access is not null and not is_root then
    raise exception 'root_only_panel_access' using errcode = '42501';
  end if;
  if grant_main_developer is not null and not is_root then
    raise exception 'root_only_main_developer' using errcode = '42501';
  end if;
  select p.id into target from public.profiles p
   where lower(p.username) = lower(trim(both '@' from btrim(target_username))) limit 1;
  if target is null then raise exception 'username_not_found' using errcode = 'P0002'; end if;
  if target = '7b3d85ee-fdda-409f-88fc-9ccdca0bf889'::uuid
     and (not grant_developer or is_blocked or grant_panel_access is false or grant_main_developer is false) then
    raise exception 'root_protected' using errcode = '42501';
  end if;
  if grant_developer then
    insert into public.developer_accounts(user_id) values(target) on conflict do nothing;
  else
    delete from public.developer_accounts where user_id=target;
  end if;
  if grant_sponsor then
    insert into public.sponsor_accounts(user_id) values(target) on conflict do nothing;
  else
    delete from public.sponsor_accounts where user_id=target;
  end if;
  if is_blocked then
    insert into public.blocked_users(user_id,blocked_by) values(target,actor)
    on conflict(user_id) do update set blocked_by=excluded.blocked_by,blocked_at=now();
  else
    delete from public.blocked_users where user_id=target;
  end if;
  if grant_main_developer is not null then
    if grant_main_developer then
      insert into public.main_developer_accounts(user_id,granted_by) values(target,actor)
      on conflict(user_id) do update set granted_by=excluded.granted_by,granted_at=now();
      insert into public.developer_accounts(user_id) values(target) on conflict do nothing;
    else
      delete from public.main_developer_accounts where user_id=target;
    end if;
  end if;
  if grant_panel_access is not null then
    if grant_panel_access then
      insert into public.panel_admins(user_id) values(target) on conflict do nothing;
    else
      if target=actor then raise exception 'cannot_remove_own_access' using errcode='42501'; end if;
      delete from public.panel_admins where user_id=target;
    end if;
  end if;
  return target;
end; $$;
revoke all on function public.admin_update_user(text,boolean,boolean,boolean,boolean,boolean) from public, anon;
grant execute on function public.admin_update_user(text,boolean,boolean,boolean,boolean,boolean) to authenticated;

drop function if exists public.admin_get_user_state(text);
create function public.admin_get_user_state(target_username text)
returns table(id uuid, username text, is_developer boolean, is_main_developer boolean,
  is_sponsor boolean, is_blocked boolean, has_panel_access boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.admin_is_panel_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
  return query select p.id,p.username,
    exists(select 1 from public.developer_accounts d where d.user_id=p.id),
    exists(select 1 from public.main_developer_accounts m where m.user_id=p.id),
    exists(select 1 from public.sponsor_accounts s where s.user_id=p.id),
    exists(select 1 from public.blocked_users b where b.user_id=p.id),
    exists(select 1 from public.panel_admins a where a.user_id=p.id)
  from public.profiles p
  where lower(p.username)=lower(trim(both '@' from btrim(target_username))) limit 1;
end; $$;
revoke all on function public.admin_get_user_state(text) from public, anon;
grant execute on function public.admin_get_user_state(text) to authenticated;

drop policy if exists "mw_announcement_owner_or_admin_update" on public.announcements;
create policy "mw_announcement_owner_or_admin_update" on public.announcements
  for update to authenticated
  using (author_id=(select auth.uid()) or public.admin_is_panel_admin())
  with check (author_id=(select auth.uid()) or public.admin_is_panel_admin());
drop policy if exists "mw_announcement_owner_or_admin_delete" on public.announcements;
create policy "mw_announcement_owner_or_admin_delete" on public.announcements
  for delete to authenticated
  using (author_id=(select auth.uid()) or public.admin_is_panel_admin());

notify pgrst,'reload schema';
