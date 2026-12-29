import 'server-only'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { createMailer, sendEmail } from '@/lib/email/mailer'
import { buildMonthlySessionBookingReceivedEmail } from '@/lib/email/monthly-session-email'
import { SITE_URL } from '@/lib/seo'

type BookingRow = {
  session_id: string
  attendance_mode: 'in_person' | 'zoom'
  amount: number
  reference: string | null
}

// The ONLY member-facing (non-admin, non-cron) API route in this app -
// every other member action goes through a direct client-side
// supabase.rpc() call (book_monthly_session included). That's not an
// option for this one request specifically: RESEND_API_KEY must stay
// server-only, and book_monthly_session() itself can't send an email -
// a Postgres function has no way to reach Resend. The booking itself is
// still created by book_monthly_session() exactly like every other
// booking in this app; this route's only job, called right after that
// RPC succeeds, is sending the "we received your booking" email for the
// booking the caller just created and owns - it changes no state at all.
//
// Same origin/session shape as src/app/(admin)/admin/trip-applications/
// [id]/review/route.ts, minus the admin role check (any logged-in member
// may call this for her own booking, never anyone else's).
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

    // The user's own session client, not the service role - RLS is the
    // real check here: "Members can view their own monthly session
    // bookings" (the migration's own policy) means this simply returns no
    // row for a booking id that isn't hers, same as it would for anyone
    // else's row, with no way to distinguish "wrong id" from "not yours".
    const { data: booking, error: bookingError } = await client
      .from('monthly_session_bookings')
      .select('session_id, attendance_mode, amount, reference')
      .eq('id', id)
      .maybeSingle()
      .returns<BookingRow>()
    if (bookingError || !booking) {
      return Response.json({ error: 'الحجز غير موجود.' }, { status: 404 })
    }

    const admin = createAdminClient()
    const { data: session } = await admin
      .from('monthly_sessions')
      .select('title, starts_at')
      .eq('id', booking.session_id)
      .maybeSingle()
    if (!session) {
      return Response.json({ error: 'الجلسة غير موجودة.' }, { status: 404 })
    }

    try {
      if (!user.email) throw new Error('no_email')
      const mailer = createMailer()
      const { subject, html, text } = buildMonthlySessionBookingReceivedEmail(
        {
          title: session.title,
          startsAt: session.starts_at,
          attendanceMode: booking.attendance_mode,
          amount: booking.amount,
          reference: booking.reference,
        },
        SITE_URL
      )
      const { error: sendError } = await sendEmail(mailer, { to: [user.email], subject, html, text })
      if (sendError) throw sendError
    } catch {
      // A failed email never fails the booking itself - it was already
      // created by book_monthly_session() before this route was ever
      // called. Logged with no PII, same discipline as every cron route.
      console.error('monthly-sessions/notify-received: failed to send email.')
    }

    return Response.json({ ok: true })
  } catch {
    return Response.json({ error: 'تعذر تنفيذ هذا الإجراء. حاولي مجددًا.' }, { status: 500 })
  }
}
