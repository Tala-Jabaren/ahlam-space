-- Lets Ahlam confirm payment on a booking that's already been cancelled
-- (by the old auto-expiry sweep, or by mistake) as long as it was never
-- actually paid - this is the other half of
-- 20261204000000_remove_booking_payment_deadline.sql, which stops NEW
-- bookings from being auto-cancelled on a timer. This migration covers
-- the ones that already got auto-cancelled before that fix shipped (e.g.
-- an attendee who paid at/after class, by which point the old 2-hour-
-- before-class hold had already lapsed and the hourly sweep had already
-- flipped the booking to 'cancelled').
--
-- admin_confirm_payment('booking', id) previously refused outright once
-- status = 'cancelled':
--   if not found or v_booking_status = 'cancelled' then
--     raise exception 'NOT_FOUND_OR_ALREADY_PROCESSED';
--   end if;
-- That's too broad: it also catches a booking that was cancelled while
-- genuinely unpaid, which is exactly the case Ahlam needs to fix by hand
-- in the admin payments list.
--
-- The real thing that must stay blocked forever is a booking that was
-- already paid (paid_at is not null) and then separately cancelled - that
-- is a refund situation, out of scope here and for this function
-- entirely (refunds are a case-by-case conversation with Ahlam, per
-- supabase/admin-payments.sql's own design and the cancellation legal
-- page). paid_at is the one column that's true either way regardless of
-- the current status column, so it's what this migration switches the
-- guard to.
--
-- Reviving a cancelled booking has to put its seat back the same way a
-- brand new booking takes one (cancelling it gave the seat back), so this
-- adds the same booked_count/capacity guard book_class_session itself
-- uses, with SESSION_FULL if the seat's no longer available (e.g. someone
-- else has since booked it) - Ahlam gets a clear error instead of silently
-- overselling the class.
--
-- ROLLBACK (run manually if this needs to be undone - restore the
-- pre-migration admin_confirm_payment by re-running admin-payments.sql's
-- own "4. admin_confirm_payment(p_kind, p_id)" block on its own).

begin;

create or replace function public.admin_confirm_payment(p_kind text, p_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_booking_status text;
  v_reserved_until timestamptz;
  v_session_id uuid;
  v_paid_at timestamptz;
  v_updated_count integer;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;

  if p_kind = 'booking' then
    select status, reserved_until, session_id, paid_at
      into v_booking_status, v_reserved_until, v_session_id, v_paid_at
    from public.bookings
    where id = p_id
    for update;

    if not found or v_paid_at is not null then
      raise exception 'NOT_FOUND_OR_ALREADY_PROCESSED';
    end if;

    if v_booking_status = 'cancelled' then
      -- Never paid, so this is a safe revival (e.g. the old expiry sweep,
      -- or a mistaken cancel) - the seat was given back on cancel, so it
      -- has to be re-reserved here under the same guard a new booking
      -- goes through.
      update public.class_sessions
        set booked_count = booked_count + 1
        where id = v_session_id
          and booked_count < capacity
          and status = 'scheduled';

      if not found then
        raise exception 'SESSION_FULL';
      end if;
    elsif v_reserved_until is not null and v_reserved_until < now() then
      -- Existing lapsed-but-still-pending case: the seat was never given
      -- back, just re-verify it isn't somehow oversold (e.g. an admin
      -- lowered capacity after this hold was placed) before honoring a
      -- late payment.
      perform 1 from public.class_sessions
        where id = v_session_id and booked_count > capacity
        for update;

      if found then
        raise exception 'SESSION_FULL';
      end if;
    end if;

    update public.bookings
      set status = 'confirmed', payment_status = 'paid', paid_at = now()
      where id = p_id and paid_at is null;
    get diagnostics v_updated_count = row_count;

    if v_updated_count = 0 then
      raise exception 'NOT_FOUND_OR_ALREADY_PROCESSED';
    end if;
  elsif p_kind = 'course' then
    update public.course_purchases
      set status = 'paid', paid_at = now()
      where id = p_id and paid_at is null;
    get diagnostics v_updated_count = row_count;

    if v_updated_count = 0 then
      raise exception 'NOT_FOUND_OR_ALREADY_PROCESSED';
    end if;
  elsif p_kind = 'order' then
    update public.orders
      set status = 'paid', paid_at = now()
      where id = p_id and paid_at is null and status <> 'cancelled';
    get diagnostics v_updated_count = row_count;

    if v_updated_count = 0 then
      raise exception 'NOT_FOUND_OR_ALREADY_PROCESSED';
    end if;
  else
    raise exception 'INVALID_KIND:%', p_kind;
  end if;
end;
$$;

grant execute on function public.admin_confirm_payment(text, uuid) to authenticated;

notify pgrst, 'reload schema';
commit;

-- Test (as admin, a booking that's 'cancelled' with paid_at null, session
--   has room): admin_confirm_payment('booking', '<id>') succeeds, status
--   -> 'confirmed', payment_status -> 'paid', class_sessions.booked_count
--   +1.
-- Test (same, but the session is now at capacity): expect SESSION_FULL,
--   booking stays 'cancelled', booked_count unchanged.
-- Test (a booking that was paid and later cancelled, i.e. paid_at is not
--   null): expect NOT_FOUND_OR_ALREADY_PROCESSED, nothing changes - this
--   stays a manual refund conversation, not something this button does.
-- Test (course/order 'cancelled' rows): behavior unchanged from before
--   this migration.
