begin;

-- Earlier requests have no verified account owner. Keep those rows and leave
-- their owner null. New requests use the authenticated caller as their owner.
alter table public.session_requests
  add column user_id uuid references auth.users(id) on delete set null;
alter table public.session_requests
  alter column user_id set default auth.uid(),
  add constraint session_requests_member_preferred_slots_check
    check (user_id is null or cardinality(preferred_slots) between 1 and 8);

create index session_requests_member_history_idx
  on public.session_requests (user_id, created_at desc, id desc)
  where user_id is not null;

grant select (id, user_id, session_type, status, created_at, preferred_slots)
  on public.session_requests to authenticated;

create policy "Members can view their private session requests"
  on public.session_requests for select to authenticated
  using (user_id = (select auth.uid()));

create policy "New private session requests use the caller account"
  on public.session_requests as restrictive for insert to anon, authenticated
  with check (user_id = (select auth.uid()));

notify pgrst, 'reload schema';
commit;
