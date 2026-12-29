import Link from 'next/link'
import { getAdminSession } from '@/components/admin/admin-session'
import { createAdminClient } from '@/lib/supabase/admin'
import { getEmailsByIds } from '@/lib/admin-user-emails'
import MonthlySessionForm from '@/components/admin/monthly-session-form'
import NewMonthlySessionForm from '@/components/admin/new-monthly-session-form'
import AdminConfirmMonthlySessionPaymentButton from '@/components/admin/admin-confirm-monthly-session-payment-button'
import AdminCancelMonthlySessionBookingButton from '@/components/admin/admin-cancel-monthly-session-booking-button'

type SessionRow = {
  id: string
  title: string
  description: string | null
  starts_at: string
  in_person_location: string | null
  zoom_link: string | null
  price_in_person: number | null
  price_zoom: number | null
  in_person_capacity: number | null
  zoom_capacity: number | null
  in_person_booked_count: number
  zoom_booked_count: number
  registration_deadline: string | null
  is_published: boolean
  created_at: string
}

type BookingRow = {
  id: string
  user_id: string
  status: string
  payment_status: string
  attendance_mode: string
  amount: number
  reference: string | null
  created_at: string | null
}

type ProfileRow = { id: string; full_name: string | null; phone: string | null }

type BookingFilter = 'all' | 'pending' | 'paid' | 'cancelled'

const STATUS_LABELS: Record<string, string> = {
  pending: 'قيد الانتظار', confirmed: 'مؤكد', cancelled: 'ملغى',
}
const PAYMENT_LABELS: Record<string, string> = { pending: 'بانتظار الدفع', paid: 'مدفوع' }
const MODE_LABELS: Record<string, string> = { in_person: 'حضوري', zoom: 'عبر زوم' }

function formatDateTime(iso: string | null) {
  if (!iso) return '-'
  return new Intl.DateTimeFormat('ar', {
    timeZone: 'Asia/Hebron', dateStyle: 'medium', timeStyle: 'short',
  }).format(new Date(iso))
}

function hebronWallClock(iso: string | null) {
  if (!iso) return { date: '', time: '' }
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Hebron', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  })
  const parts = formatter.formatToParts(new Date(iso))
  const value = (key: string) => parts.find((part) => part.type === key)?.value ?? ''
  return {
    date: `${value('year')}-${value('month')}-${value('day')}`,
    time: `${value('hour')}:${value('minute')}`,
  }
}

const filterOptions: Array<{ value: BookingFilter; label: string }> = [
  { value: 'pending', label: 'بانتظار الدفع' },
  { value: 'paid', label: 'مدفوع' },
  { value: 'cancelled', label: 'ملغى' },
  { value: 'all', label: 'الكل' },
]

export default async function MonthlySessionsContent({
  filter,
}: {
  filter?: string
}) {
  await getAdminSession()
  const activeFilter: BookingFilter =
    filter === 'paid' || filter === 'cancelled' || filter === 'all' ? filter : 'pending'

  const admin = createAdminClient()
  // The admin client bypasses both RLS and the column-level revoke on
  // zoom_link (see the migration) - this is the ONE place that column is
  // ever read for the admin screen, never a browser-side query.
  const { data: sessions, error: sessionsError } = await admin
    .from('monthly_sessions')
    .select('id, title, description, starts_at, in_person_location, zoom_link, price_in_person, price_zoom, in_person_capacity, zoom_capacity, in_person_booked_count, zoom_booked_count, registration_deadline, is_published, created_at')
    .order('starts_at', { ascending: false })
    .returns<SessionRow[]>()

  // Usually a single row - the soonest upcoming one, published or not, is
  // what the edit form opens on by default so "today" always has an obvious
  // thing to edit; falls back to the most recent past one if none upcoming.
  const now = new Date()
  const upcoming = (sessions ?? [])
    .filter((session) => new Date(session.starts_at) >= now)
    .sort((a, b) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime())
  const activeSession = upcoming[0] ?? sessions?.[0] ?? null

  const { data: bookings, error: bookingsError } = activeSession
    ? await admin
        .from('monthly_session_bookings')
        .select('id, user_id, status, payment_status, attendance_mode, amount, reference, created_at')
        .eq('session_id', activeSession.id)
        .order('created_at', { ascending: false })
        .returns<BookingRow[]>()
    : { data: [] as BookingRow[], error: null }

  const userIds = Array.from(new Set((bookings ?? []).map((row) => row.user_id)))
  const [profilesResult, emails] = await Promise.all([
    userIds.length
      ? admin.from('profiles').select('id, full_name, phone').in('id', userIds).returns<ProfileRow[]>()
      : Promise.resolve({ data: [] as ProfileRow[] }),
    getEmailsByIds(admin, userIds),
  ])
  const profiles = new Map((profilesResult.data ?? []).map((row) => [row.id, row]))

  const allBookings = bookings ?? []
  const counts = {
    pending: allBookings.filter((b) => b.status !== 'cancelled' && b.payment_status === 'pending').length,
    paid: allBookings.filter((b) => b.status !== 'cancelled' && b.payment_status === 'paid').length,
    cancelled: allBookings.filter((b) => b.status === 'cancelled').length,
    all: allBookings.length,
  }
  const visibleBookings = allBookings.filter((booking) => {
    if (activeFilter === 'all') return true
    if (activeFilter === 'cancelled') return booking.status === 'cancelled'
    if (activeFilter === 'paid') return booking.status !== 'cancelled' && booking.payment_status === 'paid'
    return booking.status !== 'cancelled' && booking.payment_status === 'pending'
  })

  const pageError = sessionsError || bookingsError

  const editInitialValues = activeSession
    ? (() => {
        const startsAt = hebronWallClock(activeSession.starts_at)
        const deadline = hebronWallClock(activeSession.registration_deadline)
        return {
          id: activeSession.id,
          title: activeSession.title,
          description: activeSession.description ?? '',
          startsAtDate: startsAt.date,
          startsAtTime: startsAt.time,
          inPersonLocation: activeSession.in_person_location ?? '',
          zoomLink: activeSession.zoom_link ?? '',
          priceInPerson: activeSession.price_in_person?.toString() ?? '',
          priceZoom: activeSession.price_zoom?.toString() ?? '',
          inPersonCapacity: activeSession.in_person_capacity?.toString() ?? '',
          zoomCapacity: activeSession.zoom_capacity?.toString() ?? '',
          registrationDeadlineDate: deadline.date,
          registrationDeadlineTime: deadline.time,
          isPublished: activeSession.is_published,
        }
      })()
    : null

  return (
    <section>
      <header className="border-b border-[#617A55]/15 pb-5">
        <h2 className="font-serif text-xl text-[#617A55] sm:text-2xl">الجلسة الشهرية</h2>
        <p className="mt-3 max-w-2xl leading-7 text-[#617A55]/80">
          أنشئي الجلسة الشهرية القادمة أو عدّليها، وتابعي حجوزاتها ودفعاتها.
        </p>
      </header>

      {pageError && (
        <p className="mt-6 rounded-lg bg-[#C7D6E8]/55 p-5 text-center text-sm leading-7">
          تعذر تحميل بيانات الجلسة الشهرية.
        </p>
      )}

      <div className="mt-6 rounded-lg border border-[#617A55]/12 bg-white p-5 shadow-sm sm:p-6">
        <h3 className="font-serif text-lg text-[#25311f]">
          {activeSession ? 'تعديل الجلسة القادمة' : 'إنشاء جلسة شهرية'}
        </h3>
        <div className="mt-4">
          <MonthlySessionForm initialValues={editInitialValues ?? undefined} />
        </div>
      </div>

      {activeSession && (
        <div className="mt-4">
          <NewMonthlySessionForm />
        </div>
      )}

      {activeSession && (
        <>
          <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2" aria-label="تصفية الحجوزات">
              {filterOptions.map((option) => (
                <Link
                  key={option.value}
                  href={`/admin/classes?tab=monthly&filter=${option.value}`}
                  aria-current={activeFilter === option.value ? 'page' : undefined}
                  className={`inline-flex min-h-11 items-center rounded-lg px-4 py-2 text-sm font-medium transition ${
                    activeFilter === option.value
                      ? 'bg-[#D6E2B6] text-[#25311f]'
                      : 'text-[#617A55] hover:bg-[#C7D6E8]/35'
                  }`}
                >
                  {option.label} ({counts[option.value]})
                </Link>
              ))}
            </div>
            <a
              href={`/admin/monthly-sessions/${activeSession.id}/bookings/export`}
              className="inline-flex min-h-11 items-center rounded-lg border border-[#617A55]/30 px-4 text-sm font-semibold text-[#617A55] transition hover:bg-[#D6E2B6]/40"
            >
              تصدير CSV
            </a>
          </div>

          <p className="mt-3 text-sm text-[#617A55]/80">
            المقاعد: حضوري{' '}
            {activeSession.in_person_capacity !== null
              ? `${activeSession.in_person_booked_count}/${activeSession.in_person_capacity}`
              : activeSession.in_person_booked_count}
            {' · '}
            زوم{' '}
            {activeSession.zoom_capacity !== null
              ? `${activeSession.zoom_booked_count}/${activeSession.zoom_capacity}`
              : activeSession.zoom_booked_count}
          </p>

          {!pageError && visibleBookings.length === 0 && (
            <p className="mt-6 rounded-lg bg-[#D6E2B6]/45 p-8 text-center text-lg text-[#617A55]">
              لا توجد حجوزات ضمن هذا التصنيف.
            </p>
          )}

          {!pageError && visibleBookings.length > 0 && (
            <div className="mt-6 grid gap-4">
              {visibleBookings.map((booking) => {
                const profile = profiles.get(booking.user_id)
                return (
                  <article key={booking.id} className="rounded-lg border border-[#617A55]/12 bg-white p-5 shadow-sm sm:p-6">
                    <div className="flex flex-col gap-5 xl:flex-row xl:items-start xl:justify-between">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-3">
                          <h4 className="font-serif text-xl text-[#25311f]">
                            {profile?.full_name?.trim() || 'عميلة مسجلة'}
                          </h4>
                          <span className={`rounded-full px-3 py-1 text-xs font-semibold ${booking.status === 'cancelled' ? 'bg-[#C7D6E8]' : booking.payment_status === 'paid' ? 'bg-[#D6E2B6]' : 'bg-[#C7D6E8]'}`}>
                            {booking.status === 'cancelled' ? STATUS_LABELS.cancelled : PAYMENT_LABELS[booking.payment_status]}
                          </span>
                        </div>
                        <dl className="mt-4 grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
                          <Info label="الهاتف" value={profile?.phone || '-'} ltr />
                          <Info label="البريد الإلكتروني" value={emails.get(booking.user_id) || '-'} ltr />
                          <Info label="طريقة الحضور" value={MODE_LABELS[booking.attendance_mode] ?? booking.attendance_mode} />
                          <Info label="المبلغ" value={`${new Intl.NumberFormat('ar').format(booking.amount)} ₪`} />
                          <Info label="تاريخ الحجز" value={formatDateTime(booking.created_at)} />
                          <Info label="المرجع" value={booking.reference ?? '-'} ltr />
                        </dl>
                      </div>
                      {booking.status !== 'cancelled' && (
                        <div className="flex flex-wrap items-start gap-3">
                          <AdminConfirmMonthlySessionPaymentButton
                            bookingId={booking.id}
                            disabled={booking.payment_status === 'paid'}
                          />
                          <AdminCancelMonthlySessionBookingButton
                            bookingId={booking.id}
                            isPaid={booking.payment_status === 'paid'}
                          />
                        </div>
                      )}
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </>
      )}
    </section>
  )
}

function Info({ label, value, ltr = false }: { label: string; value: string; ltr?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-semibold text-[#617A55]/65">{label}</dt>
      <dd className="mt-1 break-words text-[#25311f]" dir={ltr ? 'ltr' : undefined}>{value}</dd>
    </div>
  )
}
