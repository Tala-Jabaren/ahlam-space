begin;

drop policy if exists "Primary admin manages private session request notes"
  on public.private_session_request_notes;
drop policy if exists "Admins manage private session request notes"
  on public.private_session_request_notes;
create policy "Admins manage private session request notes"
  on public.private_session_request_notes for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

commit;
