import Link from 'next/link'
import { getAdminSession } from '@/components/admin/admin-session'
import { createAdminClient } from '@/lib/supabase/admin'
import { getEmailsByIds } from '@/lib/admin-user-emails'
import MonthlySessionForm from '@/components/admin/monthly-session-form'
import NewMonthlySessionForm from '@/components/admin/new-monthly-session-form'
import MonthlySessionDetailsToggle from '@/components/admin/monthly-session-details-toggle'
import AdminConfirmMonthlySessionPaymentButton from '@/components/admin/admin-confirm-monthly-session-payment-button'
import AdminCancelMonthlySessionBookingButton from '@/components/admin/admin-cancel-monthly-session-booking-button'
import AdminDeleteButton from '@/components/admin/admin-delete-button'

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
  image_url: string | null
  is_recurring: boolean
}

type BookingRow = {
  id: string
  session_id: string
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
  sessionId,
}: {
  filter?: string
  sessionId?: string
}) {
  await getAdminSession()
  const activeFilter: BookingFilter =
    filter === 'paid' || filter === 'cancelled' || filter === 'all' ? filter : 'pending'

  const admin = createAdminClient()
  // The admin client bypasses both RLS and the column-level revoke on
  // zoom_link (see the migration) - this is the ONE place that column is
  // ever read for the admin screen, never a browser-side query.
  const { data: sessionRows, error: sessionsError } = await admin
    .from('monthly_sessions')
    .select('id, title, description, starts_at, in_person_location, zoom_link, price_in_person, price_zoom, in_person_capacity, zoom_capacity, in_person_booked_count, zoom_booked_count, registration_deadline, is_published, created_at, image_url, is_recurring')
    .order('starts_at', { ascending: false })
    .returns<SessionRow[]>()

  // There can be more than one session at a time (admin adds next month's
  // before the current one happens) - shown as one list, soonest upcoming
  // first, past sessions below. The soonest upcoming one opens expanded by
  // default; everything else starts collapsed, so this stays scannable
  // even once a year's worth of past sessions have piled up.
  const now = new Date()
  const upcoming = [...(sessionRows ?? [])]
    .filter((session) => new Date(session.starts_at) >= now)
    .sort((a, b) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime())
  const past = [...(sessionRows ?? [])]
    .filter((session) => new Date(session.starts_at) < now)
    .sort((a, b) => new Date(b.starts_at).getTime() - new Date(a.starts_at).getTime())
  const orderedSessions = [...upcoming, ...past]
  // Clicking a filter link inside an already-expanded (non-default) session
  // card reloads the page - carrying `session` along in that link's href
  // (below) means THIS session, not just the soonest upcoming one, stays
  // open after that reload.
  const requestedOpenId = sessionId && orderedSessions.some((session) => session.id === sessionId) ? sessionId : null
  const defaultOpenId = requestedOpenId ?? upcoming[0]?.id ?? orderedSessions[0]?.id ?? null

  const sessionIds = orderedSessions.map((session) => session.id)
  const { data: bookingRows, error: bookingsError } = sessionIds.length
    ? await admin
        .from('monthly_session_bookings')
        .select('id, session_id, user_id, status, payment_status, attendance_mode, amount, reference, created_at')
        .in('session_id', sessionIds)
        .order('created_at', { ascending: false })
        .returns<BookingRow[]>()
    : { data: [] as BookingRow[], error: null }

  const bookingsBySession = new Map<string, BookingRow[]>()
  for (const booking of bookingRows ?? []) {
    const list = bookingsBySession.get(booking.session_id) ?? []
    list.push(booking)
    bookingsBySession.set(booking.session_id, list)
  }

  const userIds = Array.from(new Set((bookingRows ?? []).map((row) => row.user_id)))
  const [profilesResult, emails] = await Promise.all([
    userIds.length
      ? admin.from('profiles').select('id, full_name, phone').in('id', userIds).returns<ProfileRow[]>()
      : Promise.resolve({ data: [] as ProfileRow[] }),
    getEmailsByIds(admin, userIds),
  ])
  const profiles = new Map((profilesResult.data ?? []).map((row) => [row.id, row]))

  const pageError = sessionsError || bookingsError

  return (
    <section>
      <header className="border-b border-[#617A55]/15 pb-5">
        <h2 className="font-serif text-xl text-[#617A55] sm:text-2xl">جلسات شهرية</h2>
        <p className="mt-3 max-w-2xl leading-7 text-[#617A55]/80">
          أنشئي جلسات شهرية جديدة، عدّلي أي جلسة قائمة، وتابعي حجوزاتها ودفعاتها - كل جلسة في بطاقتها الخاصة.
        </p>
      </header>

      {pageError && (
        <p className="mt-6 rounded-lg bg-[#C7D6E8]/55 p-5 text-center text-sm leading-7">
          تعذر تحميل بيانات الجلسات الشهرية.
        </p>
      )}

      <div className="mt-6">
        <NewMonthlySessionForm />
      </div>

      {!pageError && orderedSessions.length === 0 && (
        <p className="mt-6 rounded-lg bg-[#D6E2B6]/45 p-8 text-center text-lg text-[#617A55]">
          لا توجد جلسات شهرية بعد. أضيفي أول جلسة من الزر أعلاه.
        </p>
      )}

      {!pageError && orderedSessions.length > 0 && (
        <div className="mt-6 grid gap-4">
          {orderedSessions.map((session) => (
            <SessionCard
              key={session.id}
              session={session}
              bookings={bookingsBySession.get(session.id) ?? []}
              profiles={profiles}
              emails={emails}
              activeFilter={activeFilter}
              defaultOpen={session.id === defaultOpenId}
            />
          ))}
        </div>
      )}
    </section>
  )
}

function SessionCard({
  session, bookings, profiles, emails, activeFilter, defaultOpen,
}: {
  session: SessionRow
  bookings: BookingRow[]
  profiles: Map<string, ProfileRow>
  emails: Map<string, string>
  activeFilter: BookingFilter
  defaultOpen: boolean
}) {
  const isPast = new Date(session.starts_at) < new Date()
  const counts = {
    pending: bookings.filter((b) => b.status !== 'cancelled' && b.payment_status === 'pending').length,
    paid: bookings.filter((b) => b.status !== 'cancelled' && b.payment_status === 'paid').length,
    cancelled: bookings.filter((b) => b.status === 'cancelled').length,
    all: bookings.length,
  }
  const visibleBookings = bookings.filter((booking) => {
    if (activeFilter === 'all') return true
    if (activeFilter === 'cancelled') return booking.status === 'cancelled'
    if (activeFilter === 'paid') return booking.status !== 'cancelled' && booking.payment_status === 'paid'
    return booking.status !== 'cancelled' && booking.payment_status === 'pending'
  })

  const startsAt = hebronWallClock(session.starts_at)
  const deadline = hebronWallClock(session.registration_deadline)
  const editInitialValues = {
    id: session.id,
    title: session.title,
    description: session.description ?? '',
    startsAtDate: startsAt.date,
    startsAtTime: startsAt.time,
    inPersonLocation: session.in_person_location ?? '',
    zoomLink: session.zoom_link ?? '',
    priceInPerson: session.price_in_person?.toString() ?? '',
    priceZoom: session.price_zoom?.toString() ?? '',
    inPersonCapacity: session.in_person_capacity?.toString() ?? '',
    zoomCapacity: session.zoom_capacity?.toString() ?? '',
    registrationDeadlineDate: deadline.date,
    registrationDeadlineTime: deadline.time,
    isPublished: session.is_published,
    imageUrl: session.image_url ?? '',
    isRecurring: session.is_recurring,
  }

  return (
    <article
      id={`session-${session.id}`}
      className="min-w-0 scroll-mt-20 rounded-xl border border-[#617A55]/15 bg-white p-4 sm:p-5"
    >
      <header className="flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {session.image_url && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={session.image_url} alt="" className="h-12 w-16 shrink-0 rounded-lg object-cover" />
          )}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="break-words font-serif text-lg text-[#25311f] sm:text-xl">{session.title}</h3>
              <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${session.is_published ? 'bg-[#D6E2B6]' : 'bg-[#C7D6E8]/60'}`}>
                {session.is_published ? 'منشورة' : 'غير منشورة'}
              </span>
              {isPast && <span className="inline-flex rounded-full bg-[#C7D6E8]/45 px-2.5 py-0.5 text-xs font-medium">منتهية</span>}
              {session.is_recurring && <span className="inline-flex rounded-full bg-[#C7D6E8]/35 px-2.5 py-0.5 text-xs font-medium">تتكرر شهريًا</span>}
            </div>
            <p className="mt-1 text-sm text-[#617A55]/80">{formatDateTime(session.starts_at)}</p>
          </div>
        </div>
        <AdminDeleteButton kind="monthly_session" id={session.id} label={session.title} />
      </header>

      {session.description && (
        <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-7 text-[#4f5d49]">{session.description}</p>
      )}

      <dl className="mt-3 grid gap-x-6 gap-y-1 text-sm text-[#617A55]/85 sm:grid-cols-2">
        {session.in_person_location && <Info label="المكان (حضوري)" value={session.in_person_location} />}
        {session.price_in_person !== null && <Info label="سعر الحضور الحضوري" value={`${new Intl.NumberFormat('ar').format(session.price_in_person)} ₪`} />}
        {session.price_zoom !== null && <Info label="سعر الحضور عبر زوم" value={`${new Intl.NumberFormat('ar').format(session.price_zoom)} ₪`} />}
        {session.registration_deadline && <Info label="آخر موعد للتسجيل" value={formatDateTime(session.registration_deadline)} />}
      </dl>

      <p className="mt-3 text-xs text-[#617A55]/70">
        حضوري {session.in_person_capacity !== null ? `${session.in_person_booked_count}/${session.in_person_capacity}` : session.in_person_booked_count}
        {' · '}
        زوم {session.zoom_capacity !== null ? `${session.zoom_booked_count}/${session.zoom_capacity}` : session.zoom_booked_count}
        {bookings.length > 0 && ` · ${bookings.length} حجز`}
      </p>

      <MonthlySessionDetailsToggle defaultOpen={defaultOpen}>
        <div>
          <h4 className="font-serif text-base text-[#25311f]">تعديل الجلسة</h4>
          <div className="mt-3">
            <MonthlySessionForm initialValues={editInitialValues} />
          </div>
        </div>

        <div className="border-t border-[#617A55]/10 pt-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2" aria-label="تصفية الحجوزات">
              {filterOptions.map((option) => (
                <Link
                  key={option.value}
                  href={`/admin/classes?tab=monthly&filter=${option.value}&session=${session.id}#session-${session.id}`}
                  aria-current={activeFilter === option.value ? 'page' : undefined}
                  className={`inline-flex min-h-10 items-center rounded-lg px-3 py-1.5 text-sm font-medium transition ${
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
              href={`/admin/monthly-sessions/${session.id}/bookings/export`}
              className="inline-flex min-h-10 items-center rounded-lg border border-[#617A55]/30 px-3 text-sm font-semibold text-[#617A55] transition hover:bg-[#D6E2B6]/40"
            >
              تصدير CSV
            </a>
          </div>

          {visibleBookings.length === 0 && (
            <p className="mt-4 rounded-lg bg-[#D6E2B6]/45 p-6 text-center text-[#617A55]">
              لا توجد حجوزات ضمن هذا التصنيف.
            </p>
          )}

          {visibleBookings.length > 0 && (
            <div className="mt-4 grid gap-4">
              {visibleBookings.map((booking) => {
                const profile = profiles.get(booking.user_id)
                return (
                  <article key={booking.id} className="rounded-lg border border-[#617A55]/12 bg-[#F7F6F0]/60 p-4 sm:p-5">
                    <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-3">
                          <h5 className="font-serif text-lg text-[#25311f]">
                            {profile?.full_name?.trim() || 'عميلة مسجلة'}
                          </h5>
                          <span className={`rounded-full px-3 py-1 text-xs font-semibold ${booking.status === 'cancelled' ? 'bg-[#C7D6E8]' : booking.payment_status === 'paid' ? 'bg-[#D6E2B6]' : 'bg-[#C7D6E8]'}`}>
                            {booking.status === 'cancelled' ? STATUS_LABELS.cancelled : PAYMENT_LABELS[booking.payment_status]}
                          </span>
                        </div>
                        <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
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
        </div>
      </MonthlySessionDetailsToggle>
    </article>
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
