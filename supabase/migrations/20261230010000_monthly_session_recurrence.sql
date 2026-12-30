-- Lets a monthly session repeat automatically every month, same spirit as
-- classes.is_recurring - so Ahlam creates the rule once (or just leaves the
-- default on) instead of adding next month's session herself every time.
--
-- is_recurring defaults to true (per the admin form's own default) -
-- unchecking it in the admin form marks a session "one-time only" and
-- stops its own chain once it passes. recurrence_generated tracks whether
-- THIS row's successor has already been created, so the hourly cron below
-- can never create the same next-month session twice even if it runs
-- more than once before the generated row is itself far enough in the
-- past to no longer match its own "starts_at < now()" check.
alter table public.monthly_sessions
  add column if not exists is_recurring boolean not null default true,
  add column if not exists recurrence_generated boolean not null default false;

-- Called every hour from /api/cron/class-reminders (same "extend the
-- existing hourly cron rather than add a new vercel.json entry" choice the
-- Monthly Session reminder email already made) - never pg_cron/SQL-side,
-- unlike classes' own weekly generator, since this project's monthly
-- session cron logic already lives in that one Next.js route.
--
-- For every recurring session whose own date has passed and whose
-- successor hasn't been generated yet: creates next month's session (same
-- day-of-month and time, one calendar month later - date_trunc/interval
-- handles end-of-month clamping, e.g. Jan 31 -> Feb 28), copying every
-- other field verbatim (title, description, image, location, zoom link,
-- prices, capacities, is_recurring - so the chain continues on its own),
-- fresh booked counts, published immediately (no draft/review step - full
-- automation, same as classes' weekly recurrence), and marks the
-- generated-from row's own recurrence_generated so it's never reprocessed.
-- Locks the source rows first so two overlapping cron runs can't both pass
-- the recurrence_generated = false check and create two successors.
create or replace function public.generate_due_monthly_session_recurrences()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_session record;
  v_total integer := 0;
begin
  for v_session in
    select *
    from public.monthly_sessions
    where is_recurring = true
      and recurrence_generated = false
      and starts_at < now()
    order by id
    for update
  loop
    insert into public.monthly_sessions (
      title, description, starts_at, in_person_location, zoom_link,
      price_in_person, price_zoom, in_person_capacity, zoom_capacity,
      in_person_booked_count, zoom_booked_count, registration_deadline,
      is_published, image_url, is_recurring, recurrence_generated
    ) values (
      v_session.title, v_session.description, v_session.starts_at + interval '1 month',
      v_session.in_person_location, v_session.zoom_link,
      v_session.price_in_person, v_session.price_zoom,
      v_session.in_person_capacity, v_session.zoom_capacity,
      0, 0,
      case when v_session.registration_deadline is not null
        then v_session.registration_deadline + interval '1 month' else null end,
      true, v_session.image_url, true, false
    );

    update public.monthly_sessions set recurrence_generated = true where id = v_session.id;
    v_total := v_total + 1;
  end loop;

  return v_total;
end;
$$;

-- Dry-run count, same shape as count_due_class_reminders/count_due_trip_
-- reminders/count_due_monthly_session_reminders - lets /api/cron/class-
-- reminders?dry=1 report this without actually generating anything.
create or replace function public.count_due_monthly_session_recurrences()
returns integer
language sql
security definer
set search_path = public, pg_temp
as $$
  select count(*)::integer
  from public.monthly_sessions
  where is_recurring = true
    and recurrence_generated = false
    and starts_at < now();
$$;

revoke all on function public.generate_due_monthly_session_recurrences() from public, anon, authenticated;
revoke all on function public.count_due_monthly_session_recurrences() from public, anon, authenticated;
-- Called only from the service-role client in the cron route, never from
-- the browser - service_role only, unlike admin_delete_record().
grant execute on function public.generate_due_monthly_session_recurrences() to service_role;
grant execute on function public.count_due_monthly_session_recurrences() to service_role;
