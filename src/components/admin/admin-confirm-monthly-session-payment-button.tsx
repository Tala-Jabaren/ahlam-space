'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

type Props = {
  bookingId: string
  disabled?: boolean
}

// Unlike AdminRpcButton (used for admin_confirm_payment on regular class
// bookings, which sends no email), this calls the API route at
// /admin/monthly-sessions/bookings/[id]/confirm-payment/route.ts because
// confirming a monthly session payment must also email the member - with
// the Zoom link, for zoom bookings - which only that server route can do.
export default function AdminConfirmMonthlySessionPaymentButton({ bookingId, disabled = false }: Props) {
  const router = useRouter()
  const [message, setMessage] = useState<string | null>(null)
  const [isError, setIsError] = useState(false)
  const [isPending, setIsPending] = useState(false)

  async function handleClick() {
    if (!window.confirm('هل أنتِ متأكدة من تأكيد دفع هذا الحجز؟')) return

    setIsPending(true)
    setMessage(null)
    setIsError(false)

    try {
      const response = await fetch(
        `/admin/monthly-sessions/bookings/${bookingId}/confirm-payment`,
        { method: 'POST' }
      )
      const body = await response.json().catch(() => ({}))
      if (!response.ok) {
        setIsError(true)
        setMessage(body?.error ?? 'تعذر تأكيد الدفع. حاولي مرة أخرى.')
        return
      }
      setMessage('تم تأكيد الدفع بنجاح.')
      router.refresh()
    } catch {
      setIsError(true)
      setMessage('تعذر تأكيد الدفع. حاولي مرة أخرى.')
    } finally {
      setIsPending(false)
    }
  }

  return (
    <div className="min-w-0">
      <button
        type="button"
        onClick={handleClick}
        disabled={disabled || isPending}
        className="inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-[#617A55] px-5 py-2.5 text-sm font-semibold text-[#F7F6F0] transition hover:bg-[#526849] disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
      >
        {isPending ? 'جارٍ التنفيذ...' : 'تأكيد الدفع'}
      </button>
      {message && (
        <p
          role="status"
          className={`mt-2 max-w-sm text-sm leading-6 ${
            isError ? 'text-[#25311f]' : 'text-[#617A55]'
          }`}
        >
          {message}
        </p>
      )}
    </div>
  )
}
