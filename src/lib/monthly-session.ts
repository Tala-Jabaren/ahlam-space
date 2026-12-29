import 'server-only'
import type { createClient } from '@/lib/supabase/server'
import type { MonthlySessionBookingSummary, MonthlySessionSummary } from '@/components/classes/monthly-session-view'

// Shared by both places a member can see the Monthly Session tab -
// /classes (the public marketing page, usable while logged in too) and
// /member-schedule (the logged-in member area's own "الحصص" page, which
// the member sidebar nav actually links to) - so the two never drift.
export async function loadMonthlySessionView(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string | undefined
) {
  const { data: session } = await supabase
    .from('monthly_sessions')
    .select('id, title, description, starts_at, in_person_location, price_in_person, price_zoom, in_person_capacity, zoom_capacity, in_person_booked_count, zoom_booked_count, registration_deadline')
    .eq('is_published', true)
    .gt('starts_at', new Date().toISOString())
    .order('starts_at', { ascending: true })
    .limit(1)
    .maybeSingle()

  if (!session) return { session: null, booking: null }

  const summary: MonthlySessionSummary = {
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
  }

  if (!userId) return { session: summary, booking: null }

  const { data: bookingRow } = await supabase
    .from('monthly_session_bookings')
    .select('id, attendance_mode, status, payment_status, amount, reference')
    .eq('session_id', session.id)
    .eq('user_id', userId)
    .neq('status', 'cancelled')
    .maybeSingle()
    .returns<{
      id: string
      attendance_mode: 'in_person' | 'zoom'
      status: 'pending' | 'confirmed' | 'cancelled'
      payment_status: 'pending' | 'paid'
      amount: number
      reference: string | null
    }>()

  const booking: MonthlySessionBookingSummary | null = bookingRow
    ? {
        id: bookingRow.id,
        attendanceMode: bookingRow.attendance_mode,
        status: bookingRow.status,
        paymentStatus: bookingRow.payment_status,
        amount: bookingRow.amount,
        reference: bookingRow.reference,
      }
    : null

  return { session: summary, booking }
}
