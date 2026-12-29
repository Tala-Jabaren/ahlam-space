'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { loginHref } from '@/lib/login-redirect'
import PaymentConfirmationBlock from '@/components/payment-confirmation-block'

export type MonthlySessionSummary = {
  id: string
  title: string
  description: string | null
  startsAt: string
  inPersonLocation: string | null
  priceInPerson: number | null
  priceZoom: number | null
  inPersonCapacity: number | null
  zoomCapacity: number | null
  inPersonBookedCount: number
  zoomBookedCount: number
  registrationDeadline: string | null
}

export type MonthlySessionBookingSummary = {
  id: string
  attendanceMode: 'in_person' | 'zoom'
  status: 'pending' | 'confirmed' | 'cancelled'
  paymentStatus: 'pending' | 'paid'
  amount: number
  reference: string | null
}

type Mode = 'in_person' | 'zoom'

const ERROR_MESSAGES: Record<string, string> = {
  FORBIDDEN: 'سجّلي الدخول مجددًا.',
  SESSION_NOT_FOUND: 'الجلسة غير متاحة حاليًا.',
  SESSION_STARTED: 'بدأت هذه الجلسة بالفعل.',
  REGISTRATION_CLOSED: 'انتهت مهلة التسجيل لهذه الجلسة.',
  ALREADY_BOOKED: 'عندك حجز لهذه الجلسة أصلًا.',
  SESSION_FULL: 'عذرًا، لا يوجد مقعد متاح لطريقة الحضور هذه.',
  PRICE_NOT_SET: 'السعر غير محدد لهذه الطريقة، تواصلي معنا.',
  NOT_YOUR_BOOKING: 'تعذّر العثور على حجزك.',
  PAID_BOOKING_CONTACT_ADMIN: 'هذا الحجز مدفوع، للإلغاء تواصلي معنا مباشرة.',
  CANCELLATION_WINDOW_PASSED: 'لا يمكن الإلغاء قبل أقل من 12 ساعة من الجلسة. للإلغاء تواصلي معنا مباشرة.',
}

function errorMessageFor(raw: string) {
  return ERROR_MESSAGES[raw] ?? 'حدث خطأ، حاولي مرة أخرى.'
}

function formatDateTime(iso: string) {
  return new Intl.DateTimeFormat('ar', {
    weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    timeZone: 'Asia/Hebron',
  }).format(new Date(iso))
}

function formatPrice(value: number | null) {
  if (value === null) return null
  return `${new Intl.NumberFormat('ar').format(value)} ₪`
}

export default function MonthlySessionView({
  session,
  booking: initialBooking,
  isAuthenticated,
}: {
  session: MonthlySessionSummary | null
  booking: MonthlySessionBookingSummary | null
  isAuthenticated: boolean
}) {
  const router = useRouter()
  const [booking, setBooking] = useState(initialBooking)
  const [mode, setMode] = useState<Mode>('in_person')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [zoomLink, setZoomLink] = useState<string | null>(null)
  const [zoomBusy, setZoomBusy] = useState(false)

  if (!session) {
    return (
      <div className="rounded-[1.75rem] bg-[#C7D6E8]/55 p-8 text-[#4f5d49]">
        لا توجد جلسة شهرية متاحة حاليًا.
      </div>
    )
  }

  const deadlinePassed = session.registrationDeadline ? new Date(session.registrationDeadline) <= new Date() : false
  const sessionStarted = new Date(session.startsAt) <= new Date()
  const inPersonFull = session.inPersonCapacity !== null && session.inPersonBookedCount >= session.inPersonCapacity
  const zoomFull = session.zoomCapacity !== null && session.zoomBookedCount >= session.zoomCapacity
  const canStillRegister = !sessionStarted && !deadlinePassed && !booking
  const sessionId = session.id

  async function handleBook() {
    if (!isAuthenticated) {
      router.push(loginHref(`/classes?view=monthly`))
      return
    }
    setBusy(true)
    setError(null)
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
      router.push(loginHref('/classes?view=monthly'))
      return
    }

    const { data: bookingId, error: rpcError } = await supabase.rpc('book_monthly_session', {
      p_session_id: sessionId,
      p_user_id: user.id,
      p_attendance_mode: mode,
    })

    if (rpcError || !bookingId) {
      setError(errorMessageFor(rpcError?.message ?? 'ERROR'))
      setBusy(false)
      return
    }

    // Best-effort - the booking itself already succeeded above regardless
    // of whether this email goes out.
    try {
      await fetch(`/api/monthly-sessions/bookings/${bookingId}/notify-received`, { method: 'POST' })
    } catch {
      // Ignored on purpose - see the route's own comment on this.
    }

    const { data: row } = await supabase
      .from('monthly_session_bookings')
      .select('id, attendance_mode, status, payment_status, amount, reference')
      .eq('id', bookingId)
      .maybeSingle()

    if (row) {
      setBooking({
        id: row.id,
        attendanceMode: row.attendance_mode as Mode,
        status: row.status as MonthlySessionBookingSummary['status'],
        paymentStatus: row.payment_status as MonthlySessionBookingSummary['paymentStatus'],
        amount: row.amount,
        reference: row.reference,
      })
    }
    setBusy(false)
    router.refresh()
  }

  async function handleCancel() {
    if (!booking) return
    setBusy(true)
    setError(null)
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
      setBusy(false)
      return
    }
    const { error: rpcError } = await supabase.rpc('cancel_monthly_session_booking', {
      p_booking_id: booking.id,
      p_user_id: user.id,
    })
    if (rpcError) {
      setError(errorMessageFor(rpcError.message))
      setBusy(false)
      return
    }
    setBooking(null)
    setBusy(false)
    router.refresh()
  }

  async function handleRevealZoomLink() {
    if (!booking) return
    setZoomBusy(true)
    const supabase = createClient()
    const { data } = await supabase.rpc('get_my_monthly_session_zoom_link', { p_booking_id: booking.id })
    setZoomLink(typeof data === 'string' ? data : null)
    setZoomBusy(false)
  }

  const canCancel = booking && booking.status !== 'cancelled' && booking.paymentStatus !== 'paid'
    && new Date(session.startsAt).getTime() - new Date().getTime() > 12 * 60 * 60 * 1000

  return (
    <div className="mx-auto max-w-2xl rounded-[1.75rem] bg-[#F7F6F0] p-6 sm:p-8">
      <h2 className="font-serif text-2xl text-[#25311f]">{session.title}</h2>
      {session.description && <p className="mt-2 text-[15px] leading-7 text-[#4f5d49]">{session.description}</p>}
      <dl className="mt-4 grid gap-2 text-sm text-[#4f5d49] sm:grid-cols-2">
        <div><dt className="font-semibold">الموعد</dt><dd>{formatDateTime(session.startsAt)}</dd></div>
        {session.inPersonLocation && <div><dt className="font-semibold">الموقع</dt><dd>{session.inPersonLocation}</dd></div>}
      </dl>

      {!booking && (
        <div className="mt-6 space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={`flex cursor-pointer flex-col gap-1 rounded-lg border p-4 ${mode === 'in_person' ? 'border-[#617A55] bg-[#D6E2B6]/40' : 'border-[#617A55]/25'}`}>
              <span className="flex items-center gap-2 font-semibold text-[#25311f]">
                <input type="radio" name="mode" checked={mode === 'in_person'} onChange={() => setMode('in_person')} disabled={inPersonFull} />
                حضوري
              </span>
              <span className="text-sm text-[#4f5d49]">{formatPrice(session.priceInPerson) ?? 'غير متوفر'}</span>
              {inPersonFull && <span className="text-xs text-red-700">لا يوجد مقعد متاح</span>}
            </label>
            <label className={`flex cursor-pointer flex-col gap-1 rounded-lg border p-4 ${mode === 'zoom' ? 'border-[#617A55] bg-[#D6E2B6]/40' : 'border-[#617A55]/25'}`}>
              <span className="flex items-center gap-2 font-semibold text-[#25311f]">
                <input type="radio" name="mode" checked={mode === 'zoom'} onChange={() => setMode('zoom')} disabled={zoomFull} />
                عبر زوم
              </span>
              <span className="text-sm text-[#4f5d49]">{formatPrice(session.priceZoom) ?? 'غير متوفر'}</span>
              {zoomFull && <span className="text-xs text-red-700">لا يوجد مقعد متاح</span>}
            </label>
          </div>
          <button
            type="button"
            onClick={handleBook}
            disabled={busy || !canStillRegister || (mode === 'in_person' ? inPersonFull : zoomFull)}
            className="inline-flex min-h-11 items-center justify-center rounded-full bg-[#617A55] px-6 text-sm font-semibold text-white transition hover:bg-[#4f6446] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? 'جارٍ الحجز...' : 'احجزي مكانك'}
          </button>
          {!canStillRegister && (
            <p className="text-sm text-red-700">{sessionStarted ? 'بدأت هذه الجلسة بالفعل.' : 'انتهت مهلة التسجيل لهذه الجلسة.'}</p>
          )}
        </div>
      )}

      {booking && booking.status !== 'cancelled' && booking.paymentStatus !== 'paid' && (
        <div className="mt-6">
          <PaymentConfirmationBlock amount={booking.amount} reference={booking.reference} />
        </div>
      )}

      {booking && booking.status === 'confirmed' && booking.paymentStatus === 'paid' && (
        <div className="mt-6 rounded-lg border border-[#617A55]/20 bg-[#D6E2B6]/35 p-5 text-sm leading-7 text-[#25311f]">
          <p className="font-semibold">تم تأكيد حجزك {booking.attendanceMode === 'zoom' ? 'عبر زوم' : 'الحضوري'}.</p>
          {booking.attendanceMode === 'zoom' ? (
            zoomLink ? (
              <p className="mt-2"><a href={zoomLink} className="text-[#617A55] underline break-all">{zoomLink}</a></p>
            ) : (
              <button type="button" onClick={handleRevealZoomLink} disabled={zoomBusy} className="mt-2 inline-flex min-h-10 items-center rounded-full border border-[#617A55]/30 px-4 text-sm font-medium text-[#617A55] hover:bg-[#617A55]/10 disabled:opacity-50">
                {zoomBusy ? 'جارٍ التحميل...' : 'إظهار رابط زوم'}
              </button>
            )
          ) : (
            session.inPersonLocation && <p className="mt-2">الموقع: {session.inPersonLocation}</p>
          )}
        </div>
      )}

      {canCancel && (
        <button type="button" onClick={handleCancel} disabled={busy} className="mt-4 inline-flex min-h-11 items-center justify-center rounded-full border border-[#617A55]/35 px-6 text-sm font-semibold text-[#617A55] transition hover:bg-[#D6E2B6]/70 disabled:opacity-50">
          إلغاء الحجز
        </button>
      )}

      {error && <p className="mt-4 text-sm text-red-700">{error}</p>}
    </div>
  )
}
