-- Removes the bank-transfer booking deadline, per Ahlam's own confirmation
-- of how she actually works: she doesn't check and confirm payments until
-- sometime after the class, not before or during it. The previous design
-- (book_class_session, supabase/admin-payments.sql section 8) gave every
-- booking a hold ("reserved_until") capped at "class start minus 2 hours"
-- and blocked booking at all once a class was under 2 hours away
-- (TOO_LATE_FOR_BANK_TRANSFER) - so by the time a class ended, that hold
-- had already lapsed, an hourly sweep (expire_unpaid_bookings /
-- expire_stale_bookings_for_session) auto-cancelled the booking within the
-- hour, and admin_confirm_payment explicitly refuses to confirm a booking
-- that's already 'cancelled' - leaving Ahlam with no way to confirm a real
-- payment she only gets around to checking after the class.
--
-- New behavior:
--   - A member can book right up until the class actually starts (same
--     cutoff book_class_session_with_package already uses for package
--     bookings - SESSION_STARTED), not 2 hours before it.
--   - A bank-transfer booking's reserved_until is now always null: there is
--     no timer, so nothing ever auto-expires it. Ahlam confirms (or
--     cancels) it herself, whenever she gets to it - minutes, hours, or
--     days after the class.
--
-- expire_stale_bookings_for_session / expire_unpaid_bookings are left
-- exactly as they are: their WHERE clause requires reserved_until < now(),
-- which a null reserved_until never satisfies, so they simply have nothing
-- to do for any booking made from this point on. They still work exactly
-- as before for whatever pending bookings already exist with a non-null
-- reserved_until from before this migration. The 'expire-unpaid-bookings-
-- hourly' pg_cron job (if it's been scheduled per
-- supabase/enable-expiry-crons.sql) can be left running - it is now a
-- no-op for every new booking and only continues cleaning up any already-
-- stale pre-migration ones. The member-cancellation 12-hour rule
-- (cancel_booking, supabase/package-booking.sql) is untouched - it never
-- depended on reserved_until.
--
-- ROLLBACK (run manually if this needs to be undone - restore the
-- pre-migration version of book_class_session by re-running
-- supabase/admin-payments.sql's own "8. book_class_session" block on its
-- own):
--   begin;
--   -- paste admin-payments.sql's original book_class_session definition here
--   notify pgrst, 'reload schema';
--   commit;

begin;

create or replace function public.book_class_session(p_session_id uuid, p_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_booking_id uuid;
  v_session_date date;
  v_start_time time;
  v_class_start timestamptz;
begin
  if p_user_id is distinct from auth.uid() then
    raise exception 'FORBIDDEN';
  end if;

  perform 1 from class_sessions
    where id = p_session_id
    for update;

  -- Release any pending holds on this session whose window has already
  -- passed, so they stop occupying a seat before capacity is checked
  -- below. New bookings below never get a hold (reserved_until is null),
  -- so this only ever has something to do for a booking made before this
  -- migration.
  perform public.expire_stale_bookings_for_session(p_session_id);

  select session_date, start_time into v_session_date, v_start_time
  from class_sessions
  where id = p_session_id;

  if not found then
    raise exception 'SESSION_FULL_OR_UNAVAILABLE';
  end if;

  v_class_start := (v_session_date + v_start_time) at time zone 'Asia/Jerusalem';

  -- Same cutoff book_class_session_with_package already uses: booking is
  -- only blocked once the class has actually started, not some fixed
  -- buffer before it.
  if v_class_start <= now() then
    raise exception 'SESSION_STARTED';
  end if;

  update class_sessions
    set booked_count = booked_count + 1
    where id = p_session_id
      and booked_count < capacity
      and status = 'scheduled';

  if not found then
    raise exception 'SESSION_FULL_OR_UNAVAILABLE';
  end if;

  -- reserved_until stays null on purpose - see the file header. There is
  -- no deadline racing Ahlam's own confirm-payment timing.
  insert into bookings (session_id, user_id, status, reserved_until, payment_method)
  values (p_session_id, p_user_id, 'pending', null, 'bank_transfer')
  returning id into v_booking_id;

  return v_booking_id;
end;
$$;

grant execute on function public.book_class_session(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
commit;

-- Test (book a session any time before it starts, including minutes
--   before): expect success, reserved_until null in the new row.
-- Test (book a session that has already started, or already passed):
--   expect SESSION_STARTED.
-- Test (as admin, hours or days after a class, on a booking from this
--   function with reserved_until null): admin_confirm_payment('booking',
--   '<that booking id>') must succeed - it is still 'pending' and was
--   never auto-cancelled.
