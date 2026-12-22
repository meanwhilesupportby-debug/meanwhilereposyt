create table if not exists public.panel_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  granted_at timestamptz not null default now()
);
create table if not exists public.blocked_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  blocked_at timestamptz not null default now(),
  blocked_by uuid not null references auth.users(id)
);
alter table public.panel_admins enable row level security;
alter table public.blocked_users enable row level security;
drop policy if exists "Admins can read their own panel access" on public.panel_admins;
create policy "Admins can read their own panel access" on public.panel_admins for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "mw_session_gate" on public.developer_accounts;
drop policy if exists "mw_session_gate" on public.sponsor_accounts;
revoke insert, update, delete, truncate, references, trigger on public.developer_accounts from anon, authenticated;
revoke insert, update, delete, truncate, references, trigger on public.sponsor_accounts from anon, authenticated;
insert into public.panel_admins(user_id) values ('7b3d85ee-fdda-409f-88fc-9ccdca0bf889') on conflict (user_id) do nothing;

create or replace function public.admin_is_panel_admin()
returns boolean language sql stable security definer set search_path = ''
as $$ select exists(select 1 from public.panel_admins a where a.user_id = (select auth.uid())) and public.mw_session_ok() is true; $$;
revoke all on function public.admin_is_panel_admin() from public, anon;
grant execute on function public.admin_is_panel_admin() to authenticated;

create or replace function public.admin_update_user(target_username text, grant_developer boolean, grant_sponsor boolean, is_blocked boolean, grant_panel_access boolean default null)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare actor uuid := (select auth.uid()); target uuid; is_root boolean := (select auth.uid()) = '7b3d85ee-fdda-409f-88fc-9ccdca0bf889'::uuid;
begin
  if actor is null or not public.admin_is_panel_admin() then raise exception 'not_authorized' using errcode = '42501'; end if;
  if grant_panel_access is not null and not is_root then raise exception 'root_only_panel_access' using errcode = '42501'; end if;
  select p.id into target from public.profiles p where lower(p.username) = lower(trim(both '@' from btrim(target_username))) limit 1;
  if target is null then raise exception 'username_not_found' using errcode = 'P0002'; end if;
  if target = '7b3d85ee-fdda-409f-88fc-9ccdca0bf889'::uuid and (not grant_developer or is_blocked or grant_panel_access is false) then raise exception 'root_protected' using errcode = '42501'; end if;
  if grant_developer then insert into public.developer_accounts(user_id) values(target) on conflict do nothing; else delete from public.developer_accounts where user_id=target; end if;
  if grant_sponsor then insert into public.sponsor_accounts(user_id) values(target) on conflict do nothing; else delete from public.sponsor_accounts where user_id=target; end if;
  if is_blocked then insert into public.blocked_users(user_id,blocked_by) values(target,actor) on conflict(user_id) do update set blocked_by=excluded.blocked_by,blocked_at=now(); else delete from public.blocked_users where user_id=target; end if;
  if grant_panel_access is not null then
    if grant_panel_access then insert into public.panel_admins(user_id) values(target) on conflict do nothing;
    else if target=actor then raise exception 'cannot_remove_own_access' using errcode='42501'; end if; delete from public.panel_admins where user_id=target; end if;
  end if;
  return target;
end; $$;
revoke all on function public.admin_update_user(text,boolean,boolean,boolean,boolean) from public, anon;
grant execute on function public.admin_update_user(text,boolean,boolean,boolean,boolean) to authenticated;

create or replace function public.admin_get_user_state(target_username text)
returns table(id uuid, username text, is_developer boolean, is_sponsor boolean, is_blocked boolean, has_panel_access boolean)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.admin_is_panel_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
  return query select p.id,p.username,exists(select 1 from public.developer_accounts d where d.user_id=p.id),exists(select 1 from public.sponsor_accounts s where s.user_id=p.id),exists(select 1 from public.blocked_users b where b.user_id=p.id),exists(select 1 from public.panel_admins a where a.user_id=p.id)
  from public.profiles p where lower(p.username)=lower(trim(both '@' from btrim(target_username))) limit 1;
end; $$;
revoke all on function public.admin_get_user_state(text) from public, anon;
grant execute on function public.admin_get_user_state(text) to authenticated;

create or replace function public.admin_can_delete(target_user_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select public.admin_is_panel_admin() and target_user_id <> '7b3d85ee-fdda-409f-88fc-9ccdca0bf889'::uuid and target_user_id <> (select auth.uid()); $$;
revoke all on function public.admin_can_delete(uuid) from public, anon;
grant execute on function public.admin_can_delete(uuid) to authenticated;

drop policy if exists "mw_no_message_to_blocked_users" on public.messages;
create policy "mw_no_message_to_blocked_users" on public.messages as restrictive for insert to authenticated
with check (not exists(select 1 from public.blocked_users b where b.user_id=messages.sender_id) and not exists(select 1 from public.blocked_users b where b.user_id=messages.recipient_id));
