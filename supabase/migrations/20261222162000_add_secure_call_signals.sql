create table if not exists public.call_signals (
 id uuid primary key default gen_random_uuid(),
 call_id uuid not null,
 sender_id uuid not null references auth.users(id) on delete cascade,
 recipient_id uuid not null references auth.users(id) on delete cascade,
 kind text not null check (kind in ('offer','answer','ice','hangup','reject')),
 payload jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now(),
 constraint call_signals_no_self check(sender_id <> recipient_id)
);
create index if not exists call_signals_recipient_created_idx on public.call_signals(recipient_id,created_at desc);
alter table public.call_signals enable row level security;
revoke all on public.call_signals from anon;
grant select,insert on public.call_signals to authenticated;
drop policy if exists "participants read call signals" on public.call_signals;
create policy "participants read call signals" on public.call_signals for select to authenticated using (auth.uid()=sender_id or auth.uid()=recipient_id);
drop policy if exists "caller sends call signals" on public.call_signals;
create policy "caller sends call signals" on public.call_signals for insert to authenticated with check (auth.uid()=sender_id and auth.uid()<>recipient_id and created_at > now()-interval '1 minute');
do $$
begin
 if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='call_signals') then
  alter publication supabase_realtime add table public.call_signals;
 end if;
end $$;
