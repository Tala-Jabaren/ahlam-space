import 'server-only'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { createMailer, sendEmail } from '@/lib/email/mailer'
import { buildMonthlySessionPaymentConfirmedEmail } from '@/lib/email/monthly-session-email'
import { SITE_URL } from '@/lib/seo'

// Wraps admin_confirm_monthly_session_payment() so this server route, not
// the browser, is the one that sends the payment-confirmed email right
// after a successful confirm - the only place a Zoom link is ever emailed,
// and only because this reads it with the service role (which bypasses
// the zoom_link column's revoke the same way it bypasses RLS), never from
// anything the browser sent. Same origin/session/role-check shape as
// src/app/(admin)/admin/trip-applications/[id]/review/route.ts. The RPC
// itself runs on the admin's own session client (its own is_admin() check
// is the real trust boundary, matching that same precedent), not the
// service role.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (request.headers.get('origin') !== new URL(request.url).origin) {
    return Response.json({ error: 'طلب غير مسموح.' }, { status: 403 })
  }

  const { id } = await params

  try {
    const client = await createClient()
    const {
      data: { user },
      error: authError,
    } = await client.auth.getUser()
    if (authError || !user) {
      return Response.json({ error: 'سجّلي الدخول مجددًا.' }, { status: 401 })
    }
    const { data: profile, error: profileError } = await client
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .maybeSingle()
    if (profileError) {
      return Response.json({ error: 'تعذر التحقق من صلاحيات الإدارة. حاولي مجددًا.' }, { status: 503 })
    }
    if (profile?.role !== 'admin') {
      return Response.json({ error: 'ليست لديك صلاحية تنفيذ هذا الإجراء.' }, { status: 403 })
    }

    const { error: confirmError } = await client.rpc('admin_confirm_monthly_session_payment', {
      p_booking_id: id,
    })
    if (confirmError) {
      const message =
        confirmError.message === 'FORBIDDEN'
          ? 'ليست لديك صلاحية تنفيذ هذا الإجراء.'
          : confirmError.message === 'SESSION_FULL'
            ? 'لا يوجد مقعد متاح لهذه الجلسة.'
            : confirmError.message === 'NOT_FOUND_OR_ALREADY_PROCESSED'
              ? 'لم يتم العثور على الحجز أو تمت معالجته مسبقًا.'
              : 'تعذر تأكيد الدفع. حاولي مجددًا.'
      return Response.json({ error: message }, { status: confirmError.message === 'FORBIDDEN' ? 403 : 400 })
    }

    try {
      await sendPaymentConfirmedEmail(id)
    } catch {
      // A failed email never undoes the payment confirmation itself - that
      // already committed by the time we try to send anything.
      console.error('monthly-sessions/confirm-payment: failed to send email.')
    }

    return Response.json({ ok: true })
  } catch {
    return Response.json({ error: 'تعذر تنفيذ هذا الإجراء. حاولي مجددًا.' }, { status: 500 })
  }
}

async function sendPaymentConfirmedEmail(bookingId: string) {
  const admin = createAdminClient()
  const { data: booking } = await admin
    .from('monthly_session_bookings')
    .select('user_id, session_id, attendance_mode')
    .eq('id', bookingId)
    .maybeSingle()
  if (!booking) return

  const { data: session } = await admin
    .from('monthly_sessions')
    .select('title, starts_at, in_person_location, zoom_link')
    .eq('id', booking.session_id)
    .maybeSingle()
  if (!session) return

  const { data: userData } = await admin.auth.admin.getUserById(booking.user_id)
  const email = userData?.user?.email
  if (!email) return

  const mailer = createMailer()
  const { subject, html, text } = buildMonthlySessionPaymentConfirmedEmail(
    {
      title: session.title,
      startsAt: session.starts_at,
      attendanceMode: booking.attendance_mode as 'in_person' | 'zoom',
      inPersonLocation: session.in_person_location,
      // Only ever passed through when the mode is genuinely zoom - never
      // attach the link to an in-person confirmation by accident.
      zoomLink: booking.attendance_mode === 'zoom' ? session.zoom_link : null,
    },
    SITE_URL
  )

  const { error } = await sendEmail(mailer, { to: [email], subject, html, text })
  if (error) throw error
}
