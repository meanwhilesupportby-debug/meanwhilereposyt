create index if not exists mw_dm_sent_preview on public.messages(sender_id,recipient_id,created_at desc);
create index if not exists mw_dm_received_preview on public.messages(recipient_id,sender_id,created_at desc);
create or replace function public.mw_chat_previews()
returns table(sender_id uuid,recipient_id uuid,body text,ciphertext text,nonce text,encrypted_keys jsonb,created_at timestamptz)
language sql stable security invoker set search_path='' as $$
 select distinct on (case when m.sender_id=(select auth.uid()) then m.recipient_id else m.sender_id end)
 m.sender_id,m.recipient_id,m.body,m.ciphertext,m.nonce,m.encrypted_keys,m.created_at
 from public.messages m where (m.sender_id=(select auth.uid()) or m.recipient_id=(select auth.uid())) and (select public.mw_session_ok())
 order by case when m.sender_id=(select auth.uid()) then m.recipient_id else m.sender_id end, m.created_at desc
$$;
revoke all on function public.mw_chat_previews() from public,anon;
grant execute on function public.mw_chat_previews() to authenticated;
notify pgrst,'reload schema';