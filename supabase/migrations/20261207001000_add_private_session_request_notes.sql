begin;

create table public.private_session_request_notes (
  request_id uuid primary key references public.session_requests(id) on delete cascade,
  note text not null check (char_length(note) <= 5000)
);

alter table public.private_session_request_notes enable row level security;
revoke all on public.private_session_request_notes from public, anon, authenticated, service_role;
grant select, insert, update on public.private_session_request_notes to authenticated;

create policy "Primary admin manages private session request notes"
  on public.private_session_request_notes for all to authenticated
  using ((select public.is_primary_admin()))
  with check ((select public.is_primary_admin()));

notify pgrst, 'reload schema';
commit;
