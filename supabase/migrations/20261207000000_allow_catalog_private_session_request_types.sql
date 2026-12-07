begin;

-- Requests retain the service title as it appeared at submission, even if an
-- admin later renames the service. Validate the title like the editable catalog.
alter table public.session_requests
  drop constraint if exists session_requests_session_type_check,
  add constraint session_requests_session_type_check
    check (session_type is not null and char_length(btrim(session_type)) between 1 and 120)
    not valid;

commit;
