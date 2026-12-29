-- Adds the "الجلسة الشهرية" (Monthly Session) feature: a single recurring
-- event members book like a class (bank-transfer, admin confirms payment),
-- choosing in-person or Zoom attendance. Mirrors the existing Classes
-- booking system end to end (same status/column names, same capacity-race
-- guard, same 12h member-cancel rule, same reminder-claim shape) rather
-- than inventing new conventions - see each section's own comment for
-- exactly which existing object it's modeled on.
--
-- REVIEW AND RUN MANUALLY in the Supabase SQL editor as postgres. Written
-- to run once; re-running is safe (IF NOT EXISTS / CREATE OR REPLACE
-- throughout).
--
-- Timezone: Asia/Hebron, matching src/lib/class-cards.ts's ZONE constant
-- and this project's existing class-reminders.sql - NOT Asia/Jerusalem,
-- which the Classes page uses only for coarse week-grouping, not for any
-- DST-sensitive instant comparison. starts_at is stored as timestamptz
-- (a real instant), so no "at time zone" conversion is needed in any
-- comparison below - only the app code that builds/displays it needs to
-- know which zone the admin's input and the member's display are in.
--
-- =============================================================================
-- PRE-FLIGHT (read-only - run these first and review the output):
-- =============================================================================
--
-- (a) Confirm the reused objects already exist:
-- select proname from pg_proc
-- where proname in ('is_admin', 'generate_payment_reference', 'enqueue_admin_notification');
--
-- (b) Read the CURRENT admin_notification_queue.kind list before widening it:
-- select pg_get_constraintdef(oid) from pg_constraint
-- where conname = 'admin_notification_queue_kind_check';
--
-- (c) Confirm these table names don't already exist under a different
-- definition (should return no rows on a first run):
-- select table_name from information_schema.tables
-- where table_schema = 'public' and table_name in ('monthly_sessions', 'monthly_session_bookings');

begin;

-- =============================================================================
-- 1. monthly_sessions
-- =============================================================================
--
-- One row per scheduled monthly session (not recurring rows like
-- class_sessions - Ahlam creates next month's session by hand each time,
-- per the brief: "No code change should be needed to add next month's
-- session"). in_person_booked_count/zoom_booked_count mirror
-- class_sessions.booked_count exactly - not in the original brief's column
-- list, but required for the same atomic "booked_count < capacity" guard
-- book_class_session already uses, so a capacity race is impossible here
-- too. Either capacity column left null means "no cap" for that mode.

create table if not exists public.monthly_sessions (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  starts_at timestamptz not null,
  in_person_location text,
  -- Never selectable by anon/authenticated directly - see section 3's
  -- column-level revoke. Admin reads/writes it only through the
  -- service-role client (server-side, after getAdminSession()); a paid
  -- Zoom attendee reads it only through get_my_monthly_session_zoom_link()
  -- (section 6), which re-checks her own booking on every call.
  zoom_link text,
  price_in_person numeric,
  price_zoom numeric,
  in_person_capacity integer,
  zoom_capacity integer,
  in_person_booked_count integer not null default 0,
  zoom_booked_count integer not null default 0,
  registration_deadline timestamptz,
  is_published boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.monthly_sessions enable row level security;

-- Members only ever see published sessions, and never anonymously - the
-- page this powers requires login (src/app/(public)/classes/page.tsx's
-- own redirect), so there is no anon policy at all, matching that rule.
drop policy if exists "Members can view published monthly sessions" on public.monthly_sessions;
create policy "Members can view published monthly sessions" on public.monthly_sessions
  for select to authenticated using (is_published = true);

drop policy if exists "Admins can view all monthly sessions" on public.monthly_sessions;
create policy "Admins can view all monthly sessions" on public.monthly_sessions
  for select to authenticated using (public.is_admin());

drop policy if exists "Admins can manage monthly sessions" on public.monthly_sessions;
create policy "Admins can manage monthly sessions" on public.monthly_sessions
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Belt-and-suspenders alongside the policies above: even an admin's own
-- row-level access never includes zoom_link over PostgREST directly - the
-- admin screen's create/edit/read of this field goes through the
-- service-role client (which bypasses column grants, same as it bypasses
-- RLS), inside a server action gated by getAdminSession(), never a plain
-- supabase.from('monthly_sessions').select()/.update() from the browser.
revoke select (zoom_link), insert (zoom_link), update (zoom_link)
  on public.monthly_sessions from anon, authenticated;

-- =============================================================================
-- 2. monthly_session_bookings
-- =============================================================================
--
-- Column names/values deliberately match public.bookings: status
-- ('pending'|'confirmed'|'cancelled'), payment_status ('pending'|'paid'),
-- reference (same shared sequence as bookings/course_purchases - see
-- admin-payments.sql section 1), reminder_sent_at (same column-on-the-row
-- shape as bookings.reminder_sent_at, not a separate idempotency table -
-- see section 7), cancelled_at/admin_cancel_note (same shape as
-- admin-cancel-booking.sql's addition to bookings). amount is new here
-- (not on bookings): a snapshot of whichever of price_in_person/price_zoom
-- applied at booking time, so a later edit to a session's price can never
-- change what an existing booking is recorded as having cost.

create table if not exists public.monthly_session_bookings (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.monthly_sessions(id),
  user_id uuid not null references auth.users(id),
  attendance_mode text not null check (attendance_mode in ('in_person', 'zoom')),
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'cancelled')),
  payment_status text not null default 'pending' check (payment_status in ('pending', 'paid')),
  amount numeric not null,
  reference text,
  notes text,
  reminder_sent_at timestamptz,
  cancelled_at timestamptz,
  admin_cancel_note text,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);

alter table public.monthly_session_bookings
  alter column reference set default public.generate_payment_reference();

do $$ begin
  if not exists (
    select 1 from pg_constraint where conname = 'monthly_session_bookings_reference_unique'
  ) then
    alter table public.monthly_session_bookings
      add constraint monthly_session_bookings_reference_unique unique (reference);
  end if;
end $$;

-- "Unique (session_id, user_id) while not cancelled" from the brief - a
-- partial unique index, so a member can always re-book after a cancelled
-- attempt, but never holds two active bookings on the same session at once.
create unique index if not exists monthly_session_bookings_active_unique
  on public.monthly_session_bookings (session_id, user_id)
  where status <> 'cancelled';

alter table public.monthly_session_bookings enable row level security;

drop policy if exists "Members can view their own monthly session bookings" on public.monthly_session_bookings;
create policy "Members can view their own monthly session bookings" on public.monthly_session_bookings
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "Admins can view all monthly session bookings" on public.monthly_session_bookings;
create policy "Admins can view all monthly session bookings" on public.monthly_session_bookings
  for select to authenticated using (public.is_admin());

drop policy if exists "Admins can update monthly session bookings" on public.monthly_session_bookings;
create policy "Admins can update monthly session bookings" on public.monthly_session_bookings
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- No INSERT policy for members on purpose: every booking is created by
-- book_monthly_session() below (SECURITY DEFINER, bypasses RLS, checks
-- auth.uid() itself) - exactly how book_class_session already works, never
-- a direct client-side insert.

-- =============================================================================
-- 3. book_monthly_session(p_session_id, p_user_id, p_attendance_mode)
-- =============================================================================
--
-- Mirrors book_class_session's lock-then-check-then-atomic-capacity-update
-- shape (admin-payments.sql section 8) exactly, applied to whichever of
-- in_person_booked_count/zoom_booked_count the chosen mode uses. Price is
-- read and snapshotted into amount in the same statement that inserts the
-- booking, so there is no window where a concurrent price edit could apply
-- to a booking already in flight.

create or replace function public.book_monthly_session(
  p_session_id uuid,
  p_user_id uuid,
  p_attendance_mode text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_booking_id uuid;
  v_is_published boolean;
  v_starts_at timestamptz;
  v_deadline timestamptz;
  v_price_in_person numeric;
  v_price_zoom numeric;
  v_amount numeric;
begin
  if p_user_id is distinct from auth.uid() then
    raise exception 'FORBIDDEN';
  end if;

  if p_attendance_mode not in ('in_person', 'zoom') then
    raise exception 'INVALID_ATTENDANCE_MODE';
  end if;

  perform 1 from public.monthly_sessions where id = p_session_id for update;

  select is_published, starts_at, registration_deadline, price_in_person, price_zoom
    into v_is_published, v_starts_at, v_deadline, v_price_in_person, v_price_zoom
  from public.monthly_sessions
  where id = p_session_id;

  if not found or not v_is_published then
    raise exception 'SESSION_NOT_FOUND';
  end if;

  if v_starts_at <= now() then
    raise exception 'SESSION_STARTED';
  end if;

  if v_deadline is not null and v_deadline <= now() then
    raise exception 'REGISTRATION_CLOSED';
  end if;

  if exists (
    select 1 from public.monthly_session_bookings
    where session_id = p_session_id and user_id = p_user_id and status <> 'cancelled'
  ) then
    raise exception 'ALREADY_BOOKED';
  end if;

  if p_attendance_mode = 'in_person' then
    update public.monthly_sessions
      set in_person_booked_count = in_person_booked_count + 1
      where id = p_session_id
        and (in_person_capacity is null or in_person_booked_count < in_person_capacity);
    v_amount := v_price_in_person;
  else
    update public.monthly_sessions
      set zoom_booked_count = zoom_booked_count + 1
      where id = p_session_id
        and (zoom_capacity is null or zoom_booked_count < zoom_capacity);
    v_amount := v_price_zoom;
  end if;

  if not found then
    raise exception 'SESSION_FULL';
  end if;

  if v_amount is null then
    raise exception 'PRICE_NOT_SET';
  end if;

  insert into public.monthly_session_bookings (session_id, user_id, attendance_mode, amount)
  values (p_session_id, p_user_id, p_attendance_mode, v_amount)
  returning id into v_booking_id;

  return v_booking_id;
end;
$$;

revoke all on function public.book_monthly_session(uuid, uuid, text) from public, anon;
grant execute on function public.book_monthly_session(uuid, uuid, text) to authenticated;
-- Test (published session, far in the future, not full, caller not
--   already booked): expect success, booking 'pending'/'pending', amount =
--   the session's price for the chosen mode, that mode's booked_count +1.
-- Test (same session, same mode, already at its capacity): expect
--   SESSION_FULL, booked_count unchanged.
-- Test (same user, same session, already has an active booking - either
--   mode): expect ALREADY_BOOKED.
-- Test (session with registration_deadline in the past): expect
--   REGISTRATION_CLOSED.
-- Test (session is_published = false, or a nonexistent id): expect
--   SESSION_NOT_FOUND.
-- Test (session starts_at already passed): expect SESSION_STARTED.
-- Test (the chosen mode's price column is null): expect PRICE_NOT_SET,
--   booked_count rolled back to before this call (the whole function is
--   one transaction).

-- =============================================================================
-- 4. cancel_monthly_session_booking(p_booking_id, p_user_id) - member-facing
-- =============================================================================
--
-- Same 12h rule and "a paid booking can never self-cancel" rule as
-- cancel_booking (package-booking.sql) - starts_at is already a timestamptz
-- here, so the comparison needs no "at time zone" conversion at all.

create or replace function public.cancel_monthly_session_booking(
  p_booking_id uuid,
  p_user_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_session_id uuid;
  v_status text;
  v_payment_status text;
  v_attendance_mode text;
  v_starts_at timestamptz;
begin
  if p_user_id is distinct from auth.uid() then
    raise exception 'FORBIDDEN';
  end if;

  select b.session_id, b.status, b.payment_status, b.attendance_mode, s.starts_at
    into v_session_id, v_status, v_payment_status, v_attendance_mode, v_starts_at
  from public.monthly_session_bookings as b
  join public.monthly_sessions as s on s.id = b.session_id
  where b.id = p_booking_id and b.user_id = p_user_id
  for update of b;

  if not found then
    raise exception 'NOT_YOUR_BOOKING';
  end if;

  if v_status = 'cancelled' then
    return true;
  end if;

  if v_payment_status = 'paid' then
    raise exception 'PAID_BOOKING_CONTACT_ADMIN';
  end if;

  if v_starts_at <= now() + interval '12 hours' then
    raise exception 'CANCELLATION_WINDOW_PASSED';
  end if;

  update public.monthly_session_bookings
  set status = 'cancelled', cancelled_at = now()
  where id = p_booking_id;

  if v_attendance_mode = 'in_person' then
    update public.monthly_sessions
      set in_person_booked_count = greatest(in_person_booked_count - 1, 0)
      where id = v_session_id;
  else
    update public.monthly_sessions
      set zoom_booked_count = greatest(zoom_booked_count - 1, 0)
      where id = v_session_id;
  end if;

  return true;
end;
$$;

revoke all on function public.cancel_monthly_session_booking(uuid, uuid) from public, anon;
grant execute on function public.cancel_monthly_session_booking(uuid, uuid) to authenticated;
-- Test (an unpaid booking, session >12h away): expect true, status ->
--   'cancelled', that mode's booked_count -1.
-- Test (a paid booking, any time): expect PAID_BOOKING_CONTACT_ADMIN,
--   nothing changes.
-- Test (an unpaid booking, session <12h away): expect
--   CANCELLATION_WINDOW_PASSED.
-- Test (someone else's booking id): expect NOT_YOUR_BOOKING.
-- Test (already-cancelled booking): expect true again (idempotent),
--   booked_count not decremented a second time.

-- =============================================================================
-- 5. admin_cancel_monthly_session_booking(p_booking_id, p_note) - admin-facing
-- =============================================================================
--
-- Mirrors admin_cancel_booking exactly: any admin, any time, any status,
-- no payment-status restriction. Does not move money or mark anything
-- "refunded" - same as admin_cancel_booking, a refund stays a manual
-- conversation Ahlam has herself.

create or replace function public.admin_cancel_monthly_session_booking(
  p_booking_id uuid,
  p_note text default null
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_session_id uuid;
  v_status text;
  v_attendance_mode text;
begin
  if not coalesce(public.is_admin(), false) then
    raise exception 'FORBIDDEN';
  end if;

  select session_id, status, attendance_mode
    into v_session_id, v_status, v_attendance_mode
  from public.monthly_session_bookings
  where id = p_booking_id
  for update;

  if not found then
    raise exception 'BOOKING_NOT_FOUND';
  end if;

  if v_status = 'cancelled' then
    raise exception 'ALREADY_CANCELLED';
  end if;

  update public.monthly_session_bookings
  set status = 'cancelled', cancelled_at = now(), admin_cancel_note = left(p_note, 500)
  where id = p_booking_id;

  if v_attendance_mode = 'in_person' then
    update public.monthly_sessions
      set in_person_booked_count = greatest(in_person_booked_count - 1, 0)
      where id = v_session_id;
  else
    update public.monthly_sessions
      set zoom_booked_count = greatest(zoom_booked_count - 1, 0)
      where id = v_session_id;
  end if;

  return true;
end;
$$;

revoke all on function public.admin_cancel_monthly_session_booking(uuid, text) from public, anon;
grant execute on function public.admin_cancel_monthly_session_booking(uuid, text) to authenticated;

-- =============================================================================
-- 6. admin_confirm_monthly_session_payment / get_my_monthly_session_zoom_link
-- =============================================================================
--
-- admin_confirm_monthly_session_payment mirrors admin_confirm_payment's
-- booking branch (admin-payments.sql section 4), INCLUDING the
-- cancelled-but-never-paid revival capability PR #101 added for Classes
-- (re-reserving the seat under the same capacity guard, SESSION_FULL if
-- it's gone) - built in from the start here, rather than needing the same
-- follow-up fix later. paid_at is the one column checked regardless of the
-- current status column: a booking that was ever actually paid and later
-- cancelled stays blocked forever (a refund conversation, out of scope).

create or replace function public.admin_confirm_monthly_session_payment(p_booking_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_status text;
  v_session_id uuid;
  v_attendance_mode text;
  v_paid_at timestamptz;
  v_updated_count integer;
begin
  if not coalesce(public.is_admin(), false) then
    raise exception 'FORBIDDEN';
  end if;

  select status, session_id, attendance_mode, paid_at
    into v_status, v_session_id, v_attendance_mode, v_paid_at
  from public.monthly_session_bookings
  where id = p_booking_id
  for update;

  if not found or v_paid_at is not null then
    raise exception 'NOT_FOUND_OR_ALREADY_PROCESSED';
  end if;

  if v_status = 'cancelled' then
    if v_attendance_mode = 'in_person' then
      update public.monthly_sessions
        set in_person_booked_count = in_person_booked_count + 1
        where id = v_session_id
          and (in_person_capacity is null or in_person_booked_count < in_person_capacity);
    else
      update public.monthly_sessions
        set zoom_booked_count = zoom_booked_count + 1
        where id = v_session_id
          and (zoom_capacity is null or zoom_booked_count < zoom_capacity);
    end if;

    if not found then
      raise exception 'SESSION_FULL';
    end if;
  end if;

  update public.monthly_session_bookings
  set status = 'confirmed', payment_status = 'paid', paid_at = now()
  where id = p_booking_id and paid_at is null;
  get diagnostics v_updated_count = row_count;

  if v_updated_count = 0 then
    raise exception 'NOT_FOUND_OR_ALREADY_PROCESSED';
  end if;
end;
$$;

revoke all on function public.admin_confirm_monthly_session_payment(uuid) from public, anon;
grant execute on function public.admin_confirm_monthly_session_payment(uuid) to authenticated;

-- get_my_monthly_session_zoom_link: the ONLY way a member's own session can
-- ever read monthly_sessions.zoom_link (column select is revoked from her
-- directly - section 1). Re-checks her own booking, fully, on every call -
-- confirmed, paid, zoom, not cancelled - rather than trusting anything the
-- client claims. Returns null (not an error) for a valid caller whose
-- booking just isn't eligible yet, so the page can render "no link yet"
-- instead of a scary error for the completely normal pending/unpaid case.

create or replace function public.get_my_monthly_session_zoom_link(p_booking_id uuid)
returns text
language plpgsql
security definer
stable
set search_path = public, pg_temp
as $$
declare
  v_session_id uuid;
begin
  select session_id into v_session_id
  from public.monthly_session_bookings
  where id = p_booking_id
    and user_id = auth.uid()
    and status = 'confirmed'
    and payment_status = 'paid'
    and attendance_mode = 'zoom';

  if not found then
    return null;
  end if;

  return (select zoom_link from public.monthly_sessions where id = v_session_id);
end;
$$;

revoke all on function public.get_my_monthly_session_zoom_link(uuid) from public, anon;
grant execute on function public.get_my_monthly_session_zoom_link(uuid) to authenticated;
-- Test (your own booking, confirmed+paid+zoom, not cancelled): expect the
--   real link.
-- Test (your own booking, zoom but still pending/unpaid): expect null, not
--   an error.
-- Test (your own booking, in_person): expect null.
-- Test (your own booking, confirmed+paid+zoom, but cancelled since): expect
--   null.
-- Test (someone else's booking id, any state): expect null (never FORBIDDEN
--   - this never confirms or denies that a booking id even exists to a
--   caller who doesn't own it).
-- Test (anon, or a plain `select zoom_link from monthly_sessions` as any
--   authenticated user): expect a permission error - the column grant is
--   what blocks this, not this function.

-- =============================================================================
-- 7. claim_due_monthly_session_reminders / count / release
-- =============================================================================
--
-- Same shape as claim_due_class_reminders (class-reminders.sql section 2) -
-- reminder_sent_at directly on the booking row, FOR UPDATE SKIP LOCKED so
-- two overlapping cron runs can never double-send. starts_at is already a
-- timestamptz, so (unlike the class-reminders version) there is no
-- "session_date + start_time at time zone ..." expression needed here.
--
-- Includes zoom_link directly in its output - this is the one place
-- that's correct to do so from inside a SECURITY DEFINER function (which
-- bypasses the column-level revoke the same way it bypasses RLS), for
-- rows this SAME function has just verified are confirmed+paid and due.
-- get_my_monthly_session_zoom_link() (section 6) is NOT usable here: it
-- keys off auth.uid(), which is null for the service-role caller this
-- cron route runs as - there is no "run it as booking X's own user" from
-- a server context, so re-deriving the link per booking through that
-- function would just always return null. Only ever granted to
-- service_role, never anon/authenticated, same as the cron claim
-- functions it's modeled on.

create or replace function public.claim_due_monthly_session_reminders(p_hours integer default 24, p_limit integer default 50)
returns table (
  booking_id uuid,
  user_id uuid,
  reference text,
  attendance_mode text,
  session_title text,
  starts_at timestamptz,
  in_person_location text,
  zoom_link text
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  return query
  with due as (
    select b.id
    from public.monthly_session_bookings as b
    join public.monthly_sessions as s on s.id = b.session_id
    where b.status = 'confirmed'
      and b.payment_status = 'paid'
      and b.reminder_sent_at is null
      and s.starts_at > now()
      and s.starts_at <= now() + make_interval(hours => p_hours)
    order by s.starts_at
    limit p_limit
    for update of b skip locked
  ),
  upd as (
    update public.monthly_session_bookings as b
    set reminder_sent_at = now()
    from due as d
    where b.id = d.id
    returning b.id, b.user_id, b.reference, b.session_id, b.attendance_mode
  )
  select
    upd.id as booking_id,
    upd.user_id,
    upd.reference,
    upd.attendance_mode,
    s.title as session_title,
    s.starts_at,
    s.in_person_location,
    s.zoom_link
  from upd
  join public.monthly_sessions as s on s.id = upd.session_id;
end;
$$;

revoke all on function public.claim_due_monthly_session_reminders(integer, integer)
  from public, anon, authenticated;
grant execute on function public.claim_due_monthly_session_reminders(integer, integer) to service_role;

create or replace function public.count_due_monthly_session_reminders(p_hours integer default 24)
returns integer
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select count(*)::integer
  from public.monthly_session_bookings as b
  join public.monthly_sessions as s on s.id = b.session_id
  where b.status = 'confirmed'
    and b.payment_status = 'paid'
    and b.reminder_sent_at is null
    and s.starts_at > now()
    and s.starts_at <= now() + make_interval(hours => p_hours);
$$;

revoke all on function public.count_due_monthly_session_reminders(integer)
  from public, anon, authenticated;
grant execute on function public.count_due_monthly_session_reminders(integer) to service_role;

create or replace function public.release_monthly_session_reminder(p_booking_id uuid)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  update public.monthly_session_bookings
  set reminder_sent_at = null
  where id = p_booking_id;
$$;

revoke all on function public.release_monthly_session_reminder(uuid)
  from public, anon, authenticated;
grant execute on function public.release_monthly_session_reminder(uuid) to service_role;

-- =============================================================================
-- 8. Owner notification on every new booking (reuses the existing queue)
-- =============================================================================
--
-- Same generic after-insert trigger bookings/orders/course_purchases/
-- package_purchases already use (class-reminders.sql section 5,
-- package-notifications.sql section 2) - just widens the kind list and
-- adds one more trigger. The list below is every kind that exists as of
-- this writing (confirmed via the pre-flight query (b) above) plus
-- 'monthly_session_booking' - if that's changed by the time this runs,
-- union the lists, don't replace them.

alter table public.admin_notification_queue
  drop constraint if exists admin_notification_queue_kind_check;
alter table public.admin_notification_queue
  add constraint admin_notification_queue_kind_check
  check (kind in ('booking', 'session_request', 'order', 'course_purchase', 'trip_application', 'package_purchase', 'monthly_session_booking'));

drop trigger if exists enqueue_admin_notification on public.monthly_session_bookings;
create trigger enqueue_admin_notification
  after insert on public.monthly_session_bookings
  for each row execute function public.enqueue_admin_notification('monthly_session_booking');

-- Make all of the above visible to PostgREST immediately.
notify pgrst, 'reload schema';

commit;

-- =============================================================================
-- ROLLBACK (run manually if this needs to be undone):
-- =============================================================================
--
-- begin;
-- drop trigger if exists enqueue_admin_notification on public.monthly_session_bookings;
-- alter table public.admin_notification_queue drop constraint if exists admin_notification_queue_kind_check;
-- alter table public.admin_notification_queue add constraint admin_notification_queue_kind_check
--   check (kind in ('booking', 'session_request', 'order', 'course_purchase', 'trip_application', 'package_purchase'));
-- drop function if exists public.release_monthly_session_reminder(uuid);
-- drop function if exists public.count_due_monthly_session_reminders(integer);
-- drop function if exists public.claim_due_monthly_session_reminders(integer, integer);
-- drop function if exists public.get_my_monthly_session_zoom_link(uuid);
-- drop function if exists public.admin_confirm_monthly_session_payment(uuid);
-- drop function if exists public.admin_cancel_monthly_session_booking(uuid, text);
-- drop function if exists public.cancel_monthly_session_booking(uuid, uuid);
-- drop function if exists public.book_monthly_session(uuid, uuid, text);
-- drop table if exists public.monthly_session_bookings;
-- drop table if exists public.monthly_sessions;
-- notify pgrst, 'reload schema';
-- commit;

-- =============================================================================
-- Verification (read-only, after running the above):
-- =============================================================================
--
-- select * from public.monthly_sessions;
-- select * from public.monthly_session_bookings;
-- select conname, pg_get_constraintdef(oid) from pg_constraint
-- where conname = 'admin_notification_queue_kind_check';
