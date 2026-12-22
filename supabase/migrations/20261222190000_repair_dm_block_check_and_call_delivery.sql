create schema if not exists mw_internal;
revoke create on schema mw_internal from public;
grant usage on schema mw_internal to authenticated;
create or replace function mw_internal.can_contact(peer uuid) returns boolean
language sql stable security definer set search_path = '' as $$
 select auth.uid() is not null and peer is not null and not exists
 (select 1 from public.blocked_users b where b.user_id in (auth.uid(),peer))
$$;
revoke all on function mw_internal.can_contact(uuid) from public,anon;
grant execute on function mw_internal.can_contact(uuid) to authenticated;
alter policy mw_no_message_to_blocked_users on public.messages
 with check (sender_id = (select auth.uid()) and mw_internal.can_contact(recipient_id));
alter table public.call_signals drop constraint call_signals_kind_check,
 add constraint call_signals_kind_check check(kind in ('offer','answer','ice','hangup','reject','ringing'));
alter policy "caller sends call signals" on public.call_signals with check
 (sender_id=(select auth.uid()) and mw_internal.can_contact(recipient_id)
 and (select public.mw_session_ok()) and created_at between now()-interval '1 minute' and now()+interval '1 second');
create index if not exists mw_call_lookup on public.call_signals(call_id,created_at);
create or replace function public.mw_recent_signals() returns setof public.call_signals
language sql stable security invoker set search_path='' as $$
 select s.* from public.call_signals s
 where s.recipient_id=(select auth.uid()) and s.created_at>now()-interval '45 seconds'
 and (s.kind<>'offer' or not exists (
 select 1 from public.call_signals x where x.call_id=s.call_id
 and ((x.sender_id=s.sender_id and x.recipient_id=s.recipient_id) or (x.recipient_id=s.sender_id and x.sender_id=s.recipient_id))
 and x.kind in ('answer','hangup','reject')))
 order by s.created_at
$$;
revoke all on function public.mw_recent_signals() from public,anon;
grant execute on function public.mw_recent_signals() to authenticated;
notify pgrst,'reload schema';