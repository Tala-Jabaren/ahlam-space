'use client'

import { LockKeyhole } from 'lucide-react'
import { useId, useState, type FormEvent } from 'react'
import { createClient } from '@/lib/supabase/client'

type Status = 'idle' | 'loading' | 'load-error' | 'saving' | 'saved' | 'save-error'

export default function PrivateSessionRequestNote({ requestId }: { requestId: string }) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')
  const [savedNote, setSavedNote] = useState<string | null>(null)
  const [status, setStatus] = useState<Status>('idle')

  async function load() {
    setStatus('loading')
    try {
      const { data, error } = await createClient()
        .from('private_session_request_notes')
        .select('note')
        .eq('request_id', requestId)
        .maybeSingle()
      if (error) throw error
      const value = data?.note ?? ''
      setSavedNote(value)
      setNote(value)
      setStatus('idle')
    } catch {
      setStatus('load-error')
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const value = note.trim()
    if (savedNote === null || status === 'saving' || value === savedNote) return
    setStatus('saving')
    try {
      const { data, error } = await createClient()
        .from('private_session_request_notes')
        .upsert({ request_id: requestId, note: value }, { onConflict: 'request_id' })
        .select('note')
        .single()
      if (error || !data) throw new Error('Note save rejected')
      setSavedNote(data.note)
      setNote(data.note)
      setStatus('saved')
    } catch {
      setStatus('save-error')
    }
  }

  return (
    <section className="mt-4 min-w-0 border-t border-[#617A55]/15 pt-4">
      <button
        type="button"
        className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-[#617A55]/25 px-3 text-sm font-semibold text-[#465d3d] hover:bg-[#D6E2B6]/40 focus-visible:outline-2"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          setOpen(!open)
          if (!open && savedNote === null && status === 'idle') void load()
        }}
      >
        <LockKeyhole size={17} aria-hidden="true" /> ملاحظات الإدارة
      </button>
      <div id={id} hidden={!open} className="mt-3">
        {status === 'loading' && <p role="status" className="text-sm text-[#465d3d]">جارٍ تحميل الملاحظات…</p>}
        {status === 'load-error' && (
          <>
            <p role="alert" className="text-sm text-red-700">تعذّر تحميل الملاحظات.</p>
            <button type="button" onClick={() => void load()} className="min-h-11 text-sm font-semibold text-[#465d3d] underline">إعادة المحاولة</button>
          </>
        )}
        {savedNote !== null && (
          <form onSubmit={save} className="space-y-3">
            <label htmlFor={`${id}-note`} className="block text-sm font-semibold text-[#465d3d]">الملاحظات الخاصة بهذا الطلب</label>
            <textarea
              id={`${id}-note`}
              dir="auto"
              rows={4}
              maxLength={5000}
              value={note}
              disabled={status === 'saving'}
              onChange={event => { setNote(event.target.value); setStatus('idle') }}
              className="block w-full rounded-lg border border-[#617A55]/25 bg-[#F7F6F0] px-3 py-2 text-sm text-[#25311f] focus-visible:outline-2 focus-visible:outline-[#617A55]"
            />
            <button type="submit" disabled={status === 'saving' || note.trim() === savedNote} className="min-h-11 rounded-lg bg-[#53694a] px-4 text-sm font-semibold text-white disabled:opacity-50">
              {status === 'saving' ? 'جارٍ الحفظ…' : 'حفظ الملاحظات'}
            </button>
            {status === 'saved' && <p role="status" className="text-sm text-[#465d3d]">تم حفظ الملاحظات.</p>}
            {status === 'save-error' && <p role="alert" className="text-sm text-red-700">تعذّر حفظ الملاحظات. حاولي مرة أخرى.</p>}
          </form>
        )}
      </div>
    </section>
  )
}
