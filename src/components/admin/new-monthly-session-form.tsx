'use client'

import { useState } from 'react'
import MonthlySessionForm from './monthly-session-form'

// Lets Ahlam add next month's session with no code change: the content
// component above always edits the soonest upcoming (or most recent past)
// monthly_sessions row - this opens a second, blank form to create the next
// one without touching that row.
export default function NewMonthlySessionForm() {
  const [open, setOpen] = useState(false)

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex min-h-11 items-center justify-center rounded-full border border-[#617A55]/30 px-4 text-sm font-semibold text-[#617A55] transition hover:bg-[#D6E2B6]/40"
      >
        + أضيفي جلسة الشهر القادم
      </button>
    )
  }

  return (
    <div className="rounded-lg border border-[#617A55]/12 bg-white p-5 shadow-sm sm:p-6">
      <h3 className="font-serif text-lg text-[#25311f]">جلسة جديدة</h3>
      <div className="mt-4">
        <MonthlySessionForm onDone={() => setOpen(false)} />
      </div>
    </div>
  )
}
