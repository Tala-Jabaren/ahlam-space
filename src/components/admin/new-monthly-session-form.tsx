'use client'

import { useId, useRef, useState } from 'react'
import MonthlySessionForm from './monthly-session-form'

// Lets Ahlam add a new monthly session with no code change - sessions are
// listed as their own cards (monthly-sessions-content.tsx), so this is just
// a blank form in a popup, independent of any existing session. Native
// <dialog>, same pattern as admin-cancel-booking-button.tsx's confirmation
// popup, rather than an inline expanding form - keeps the session list
// above it from jumping around while creating a new one.
export default function NewMonthlySessionForm() {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  // Bumped on every open and used as MonthlySessionForm's key - without
  // this, the form (mounted once, never unmounted while the dialog is
  // merely closed) would keep showing whatever was last typed, including
  // the id of a session just saved - submitting again would silently
  // update that same session instead of creating a new one.
  const [openCount, setOpenCount] = useState(0)

  return (
    <>
      <button
        type="button"
        onClick={() => { setOpenCount((count) => count + 1); dialog.current?.showModal() }}
        className="inline-flex min-h-11 items-center justify-center rounded-full border border-[#617A55]/30 px-4 text-sm font-semibold text-[#617A55] transition hover:bg-[#D6E2B6]/40"
      >
        + أضيفي جلسة شهرية جديدة
      </button>

      <dialog
        ref={dialog}
        dir="rtl"
        aria-labelledby={titleId}
        className="m-auto max-h-[calc(100%-2rem)] w-[min(40rem,calc(100%-2rem))] overflow-y-auto rounded-2xl border border-[#617A55]/15 bg-[#F7F6F0] p-6 text-[#25311f] backdrop:bg-[#25311f]/40"
      >
        <h3 id={titleId} className="font-serif text-xl">جلسة شهرية جديدة</h3>
        <div className="mt-4">
          <MonthlySessionForm key={openCount} onDone={() => dialog.current?.close()} />
        </div>
      </dialog>
    </>
  )
}
