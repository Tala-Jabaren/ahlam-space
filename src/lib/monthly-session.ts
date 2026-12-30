import 'server-only'
import type { createClient } from '@/lib/supabase/server'
import type { MonthlySessionBookingSummary, MonthlySessionSummary } from '@/components/classes/monthly-session-view'

type BookingRow = {
  id: string
  session_id: string
  attendance_mode: 'in_person' | 'zoom'
  status: 'pending' | 'confirmed' | 'cancelled'
  payment_status: 'pending' | 'paid'
  amount: number
  reference: string | null
}

// Shared by both places a member can see the "جلسات شهرية" tab -
// /classes (the public marketing page, usable while logged in too) and
// /member-schedule (the logged-in member area's own "الحصص" page, which
// the member sidebar nav actually links to) - so the two never drift.
// Loads every published upcoming session (there can be more than one at a
// time - admin creates next month's before the current one happens) plus
// the caller's own non-cancelled booking for each, keyed by session id -
// a member can hold an active booking on more than one of these at once.
export async function loadMonthlySessionsView(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string | undefined
): Promise<{ sessions: MonthlySessionSummary[]; bookings: Map<string, MonthlySessionBookingSummary> }> {
  const { data: sessionRows } = await supabase
    .from('monthly_sessions')
    .select('id, title, description, starts_at, in_person_location, price_in_person, price_zoom, in_person_capacity, zoom_capacity, in_person_booked_count, zoom_booked_count, registration_deadline, image_url')
    .eq('is_published', true)
    .gt('starts_at', new Date().toISOString())
    .order('starts_at', { ascending: true })

  const sessions: MonthlySessionSummary[] = (sessionRows ?? []).map((session) => ({
    id: session.id,
    title: session.title,
    description: session.description,
    startsAt: session.starts_at,
    inPersonLocation: session.in_person_location,
    priceInPerson: session.price_in_person,
    priceZoom: session.price_zoom,
    inPersonCapacity: session.in_person_capacity,
    zoomCapacity: session.zoom_capacity,
    inPersonBookedCount: session.in_person_booked_count,
    zoomBookedCount: session.zoom_booked_count,
    registrationDeadline: session.registration_deadline,
    imageUrl: session.image_url,
  }))

  if (!userId || sessions.length === 0) return { sessions, bookings: new Map() }

  const { data: bookingRows } = await supabase
    .from('monthly_session_bookings')
    .select('id, session_id, attendance_mode, status, payment_status, amount, reference')
    .in('session_id', sessions.map((session) => session.id))
    .eq('user_id', userId)
    .neq('status', 'cancelled')
    .returns<BookingRow[]>()

  const bookings = new Map<string, MonthlySessionBookingSummary>(
    (bookingRows ?? []).map((row) => [
      row.session_id,
      {
        id: row.id,
        attendanceMode: row.attendance_mode,
        status: row.status,
        paymentStatus: row.payment_status,
        amount: row.amount,
        reference: row.reference,
      },
    ])
  )

  return { sessions, bookings }
}
