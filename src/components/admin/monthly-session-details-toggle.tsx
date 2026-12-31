'use client'

import { useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'

// Same "card always shows its summary, a button reveals the rest" shape as
// the مشاوير admin cards (trip-editor.tsx's own 'تعديل' button toggling its
// form) - unlike a <details>/<summary>, the session's own basic info in
// SessionCard above this stays visible regardless of this toggle's state;
// only the edit form and bookings list are behind it. defaultOpen (computed
// server-side from the ?session= query param - see monthly-sessions-
// content.tsx) still decides which card re-opens after a filter-pill link
// reloads the page.
export default function MonthlySessionDetailsToggle({ defaultOpen, children }: { defaultOpen: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen)

  return (
    <div className="mt-4 border-t border-[#617A55]/10 pt-4">
      <button
        type="button"
        onClick={() => setOpen((previous) => !previous)}
        aria-expanded={open}
        className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[#617A55] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#617A55]"
      >
        {open ? 'إخفاء' : 'تعديل / عرض الحجوزات'}
        <ChevronDown size={18} aria-hidden="true" className={`transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && <div className="mt-4 min-w-0 space-y-6">{children}</div>}
    </div>
  )
}
