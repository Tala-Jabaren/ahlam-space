'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'

export type BookingState = 'paid' | 'unpaid' | 'cancelled'

type Props = {
  bookingId: string
  currentState: BookingState
  itemLabel: string
}

const STATE_OPTIONS: Array<{ value: BookingState; label: string }> = [
  { value: 'paid', label: 'مدفوع' },
  { value: 'unpaid', label: 'غير مدفوع' },
  { value: 'cancelled', label: 'ملغي' },
]

// Moving into 'paid' or 'unpaid' from 'cancelled' re-reserves the seat
// (same capacity guard a brand new booking goes through) - worth saying up
// front rather than surprising her with a SESSION_FULL error after the
// fact.
const CONFIRM_MESSAGES: Record<BookingState, (item: string) => string> = {
  paid: (item) => `هل أنتِ متأكدة من تحويل ${item} إلى مدفوع؟ إذا كان الحجز ملغيًا سيُحجز المقعد من جديد.`,
  unpaid: (item) => `هل أنتِ متأكدة من تحويل ${item} إلى غير مدفوع؟ إذا كان الحجز ملغيًا سيُحجز المقعد من جديد.`,
  cancelled: (item) => `هل أنتِ متأكدة من إلغاء ${item}؟`,
}

const ERROR_MESSAGES: Record<string, string> = {
  FORBIDDEN: 'ليست لديك صلاحية لتنفيذ هذا الإجراء.',
  NOT_FOUND_OR_ALREADY_PROCESSED: 'لم يتم العثور على العنصر أو تمت معالجته مسبقاً.',
  SESSION_FULL: 'لا يوجد مقعد متاح في هذه الحصة.',
  BOOKING_NOT_FOUND: 'لم يتم العثور على الحجز.',
  ALREADY_CANCELLED: 'هذا الحجز ملغى بالفعل.',
  PACKAGE_BOOKING_NOT_SUPPORTED: 'هذا الإجراء غير متاح لحجوزات الباقات.',
}

function errorMessageFor(rawMessage: string): string {
  return ERROR_MESSAGES[rawMessage] ?? 'تعذر تنفيذ العملية. تأكدي من الصلاحيات وحاولي مرة أخرى.'
}

// Replaces the old pair of buttons ("تأكيد الدفع" + "إلغاء الحجز") for a
// non-package booking with one control that can move it to any of the
// three states it can actually be in. Each target calls the function
// that already owns that transition - this component is just the picker,
// not a fourth place the booking/cancel logic lives:
//   paid      -> admin_confirm_payment('booking', id)
//   unpaid    -> admin_mark_booking_unpaid(id)
//   cancelled -> admin_cancel_booking(id)
export default function BookingStatusSelect({ bookingId, currentState, itemLabel }: Props) {
  const router = useRouter()
  const [value, setValue] = useState<BookingState>(currentState)
  const [isPending, setIsPending] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [isError, setIsError] = useState(false)

  async function handleChange(next: BookingState) {
    if (next === value || isPending) return
    if (!window.confirm(CONFIRM_MESSAGES[next](itemLabel))) return

    setIsPending(true)
    setMessage(null)
    setIsError(false)

    const supabase = createClient()
    const { error } =
      next === 'paid'
        ? await supabase.rpc('admin_confirm_payment', { p_kind: 'booking', p_id: bookingId })
        : next === 'cancelled'
          ? await supabase.rpc('admin_cancel_booking', { p_booking_id: bookingId })
          : await supabase.rpc('admin_mark_booking_unpaid', { p_booking_id: bookingId })

    if (error) {
      console.error('booking status change failed:', error.message)
      setIsError(true)
      setMessage(errorMessageFor(error.message))
      setIsPending(false)
      return
    }

    setValue(next)
    setMessage('تم تحديث حالة الحجز.')
    setIsPending(false)
    router.refresh()
  }

  return (
    <div className="min-w-0">
      <select
        value={value}
        disabled={isPending}
        onChange={(event) => handleChange(event.target.value as BookingState)}
        className="min-h-11 w-full rounded-lg border border-[#617A55]/30 bg-white px-3 py-2 text-sm font-semibold text-[#617A55] transition hover:bg-[#617A55]/10 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
      >
        {STATE_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {message && (
        <p
          role="status"
          className={`mt-2 max-w-sm text-sm leading-6 ${isError ? 'text-[#25311f]' : 'text-[#617A55]'}`}
        >
          {message}
        </p>
      )}
    </div>
  )
}
