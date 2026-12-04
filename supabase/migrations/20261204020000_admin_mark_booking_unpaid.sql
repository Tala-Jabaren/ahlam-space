-- Third and final piece of the "تأكيد الدفع" -> three-way status picker
-- Ahlam asked for (مدفوع / غير مدفوع / ملغي): the admin payments list now
-- offers all three as one <select> per (non-package) booking instead of a
-- single confirm button plus a separate cancel button. Two of the three
-- target states already have a function:
--   مدفوع (paid)      -> public.admin_confirm_payment('booking', id)
--                         (supabase/migrations/20261204010000_...)
--   ملغي (cancelled)  -> public.admin_cancel_booking(id)
--                         (supabase/admin-cancel-booking.sql)
-- This adds the missing third one.
--
-- admin_mark_booking_unpaid(p_booking_id): moves a booking back to
-- 'pending'/unpaid, from either 'confirmed' (she marked it paid by
-- mistake) or 'cancelled' (same re-reservation guard as the 'paid' path -
-- the seat has to be re-reserved under the same booked_count/capacity
-- check a brand-new booking goes through, SESSION_FULL if it's no longer
-- available). Clears paid_at and any cancellation bookkeeping
-- (cancelled_at/admin_cancel_note) so the row doesn't keep describing a
-- cancellation that no longer applies.
--
-- Package bookings are explicitly out of scope (PACKAGE_BOOKING_NOT_
-- SUPPORTED) - they're inserted already 'confirmed'/'paid' with a credit
-- already spent (book_class_session_with_package, supabase/package-
-- booking.sql), so "unpaid" doesn't correspond to a real state for them,
-- and reversing one here would need to also reverse the package credit
-- spend, which is a separate, not-yet-built piece of work. The admin UI
-- keeps package bookings on their existing cancel-only button.
--
-- ROLLBACK (run manually if this needs to be undone):
--   begin;
--   revoke execute on function public.admin_mark_booking_unpaid(uuid) from authenticated;
--   drop function if exists public.admin_mark_booking_unpaid(uuid);
--   notify pgrst, 'reload schema';
--   commit;

begin;

create or replace function public.admin_mark_booking_unpaid(p_booking_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_status text;
  v_session_id uuid;
  v_package_purchase_id uuid;
begin
  if not coalesce(public.is_admin(), false) then
    raise exception 'FORBIDDEN';
  end if;

  select status, session_id, package_purchase_id
    into v_status, v_session_id, v_package_purchase_id
  from public.bookings
  where id = p_booking_id
  for update;

  if not found then
    raise exception 'BOOKING_NOT_FOUND';
  end if;

  if v_package_purchase_id is not null then
    raise exception 'PACKAGE_BOOKING_NOT_SUPPORTED';
  end if;

  if v_status = 'cancelled' then
    update public.class_sessions
      set booked_count = booked_count + 1
      where id = v_session_id
        and booked_count < capacity
        and status = 'scheduled';

    if not found then
      raise exception 'SESSION_FULL';
    end if;
  end if;

  update public.bookings
    set status = 'pending',
        payment_status = 'pending',
        paid_at = null,
        cancelled_at = null,
        admin_cancel_note = null
    where id = p_booking_id;
end;
$$;

revoke all on function public.admin_mark_booking_unpaid(uuid) from public, anon;
grant execute on function public.admin_mark_booking_unpaid(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;

-- Test (as admin, a 'confirmed'/paid regular booking): expect success,
--   status -> 'pending', payment_status -> 'pending', paid_at -> null,
--   class_sessions.booked_count unchanged (seat was already reserved).
-- Test (as admin, a 'cancelled' regular booking, session has room): expect
--   success, status -> 'pending', booked_count +1.
-- Test (same, but session is now full): expect SESSION_FULL, nothing
--   changes.
-- Test (a package booking, any status): expect
--   PACKAGE_BOOKING_NOT_SUPPORTED.
-- Test (as non-admin authenticated user): expect FORBIDDEN.
