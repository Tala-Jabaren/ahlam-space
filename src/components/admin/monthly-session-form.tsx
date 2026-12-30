'use client'

import { useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import { UploadError, publicUrlFor, uploadFileDirect } from '@/lib/admin-upload'

const fieldStyle = 'mt-2 w-full min-w-0 rounded-lg border border-[#617A55]/25 bg-[#F7F6F0] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#617A55]'
const buttonStyle = 'inline-flex items-center justify-center gap-2 rounded-lg bg-[#617A55] px-4 py-2 text-sm text-white disabled:opacity-50'

export type MonthlySessionFormValues = {
  id: string
  title: string
  description: string
  // Hebron wall-clock, already split - see the server component for how
  // these are derived from starts_at/registration_deadline.
  startsAtDate: string
  startsAtTime: string
  inPersonLocation: string
  zoomLink: string
  priceInPerson: string
  priceZoom: string
  inPersonCapacity: string
  zoomCapacity: string
  registrationDeadlineDate: string
  registrationDeadlineTime: string
  isPublished: boolean
  imageUrl: string
  // Defaults to true (recurring) for a brand-new session, per how Ahlam
  // asked for this: every monthly session repeats automatically unless she
  // explicitly marks it one-time-only.
  isRecurring: boolean
}

const emptyValues: MonthlySessionFormValues = {
  id: '', title: '', description: '', startsAtDate: '', startsAtTime: '',
  inPersonLocation: '', zoomLink: '', priceInPerson: '', priceZoom: '',
  inPersonCapacity: '', zoomCapacity: '', registrationDeadlineDate: '',
  registrationDeadlineTime: '', isPublished: false, imageUrl: '', isRecurring: true,
}

export default function MonthlySessionForm({
  initialValues, onDone,
}: {
  initialValues?: MonthlySessionFormValues
  onDone?: () => void
}) {
  const router = useRouter()
  const [values, setValues] = useState<MonthlySessionFormValues>(initialValues ?? emptyValues)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [failed, setFailed] = useState(false)

  function set<K extends keyof MonthlySessionFormValues>(key: K, value: MonthlySessionFormValues[K]) {
    setValues((previous) => ({ ...previous, [key]: value }))
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!values.title.trim() || !values.startsAtDate || !values.startsAtTime) {
      setFailed(true)
      setMessage('تحققي من العنوان والتاريخ والوقت.')
      return
    }
    setBusy(true)
    setMessage('')
    try {
      // Generated up front (for a brand-new session only) so the image
      // upload - which needs a session_id before the monthly_sessions row
      // exists yet - and the row's own insert below share the same id,
      // same pattern class/course/product creation use.
      const isNew = !values.id
      const sessionId = values.id || crypto.randomUUID()

      let imageUrl = values.imageUrl
      const form = new FormData(event.currentTarget)
      const imageFile = form.get('image')
      if (imageFile instanceof File && imageFile.size > 0) {
        const uploaded = await uploadFileDirect('/admin/monthly-sessions/upload-cover', { session_id: sessionId }, imageFile, 'MONTHLY_SESSION_IMAGE_UPLOAD')
        imageUrl = publicUrlFor(uploaded.bucket, uploaded.path)
      }

      const response = await fetch('/admin/monthly-sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: sessionId,
          isNew,
          title: values.title.trim(),
          description: values.description.trim(),
          startsAtDate: values.startsAtDate,
          startsAtTime: values.startsAtTime,
          inPersonLocation: values.inPersonLocation.trim(),
          zoomLink: values.zoomLink.trim(),
          priceInPerson: values.priceInPerson,
          priceZoom: values.priceZoom,
          inPersonCapacity: values.inPersonCapacity,
          zoomCapacity: values.zoomCapacity,
          registrationDeadlineDate: values.registrationDeadlineDate,
          registrationDeadlineTime: values.registrationDeadlineTime,
          isPublished: values.isPublished,
          imageUrl,
          isRecurring: values.isRecurring,
        }),
      })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(result?.error || 'تعذر الحفظ.')
      setFailed(false)
      setMessage('تم حفظ الجلسة.')
      set('id', sessionId)
      set('imageUrl', imageUrl)
      router.refresh()
      onDone?.()
    } catch (error) {
      setFailed(true)
      const serverMessage = error instanceof UploadError ? error.serverMessage : undefined
      setMessage(serverMessage ?? (error instanceof Error ? error.message : 'تعذر حفظ الجلسة. حاولي مجددًا.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
      <label className="text-sm sm:col-span-2">العنوان
        <input required value={values.title} onChange={(e) => set('title', e.target.value)} maxLength={200} className={fieldStyle} />
      </label>
      <label className="text-sm sm:col-span-2">الوصف (اختياري)
        <textarea value={values.description} onChange={(e) => set('description', e.target.value)} rows={3} maxLength={2000} className={fieldStyle} />
      </label>
      <label className="text-sm sm:col-span-2">صورة الجلسة (تظهر في بطاقتها للعضوة)
        <input name="image" type="file" accept="image/png,image/jpeg,image/webp" className={fieldStyle} />
        <span className="mt-1 block text-xs text-[#617A55]/70">JPG أو PNG أو WebP، حتى 5 ميغابايت. اختيار صورة جديدة يستبدل الحالية.</span>
      </label>
      {values.imageUrl && (
        <div className="sm:col-span-2 flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={values.imageUrl} alt="" className="h-20 w-28 rounded-lg object-cover" />
          <button type="button" onClick={() => set('imageUrl', '')} className="rounded-lg border border-[#617A55]/25 px-3 py-1.5 text-xs">إزالة الصورة الحالية</button>
        </div>
      )}
      <label className="text-sm">تاريخ الجلسة
        <input required type="date" value={values.startsAtDate} onChange={(e) => set('startsAtDate', e.target.value)} className={fieldStyle} />
      </label>
      <label className="text-sm">وقت الجلسة
        <input required type="time" value={values.startsAtTime} onChange={(e) => set('startsAtTime', e.target.value)} className={fieldStyle} />
      </label>
      <p className="self-center text-xs text-[#617A55]/70 sm:col-span-2">التوقيت المحلي لفلسطين (Asia/Hebron).</p>

      <label className="text-sm">المكان (حضوري)
        <input value={values.inPersonLocation} onChange={(e) => set('inPersonLocation', e.target.value)} maxLength={500} className={fieldStyle} />
      </label>
      <label className="text-sm">رابط زوم (سري - لا يظهر إلا بعد تأكيد الدفع)
        <input value={values.zoomLink} onChange={(e) => set('zoomLink', e.target.value)} maxLength={1000} dir="ltr" className={fieldStyle} />
      </label>

      <label className="text-sm">سعر الحضور الحضوري
        <input type="number" min="0" step="0.01" value={values.priceInPerson} onChange={(e) => set('priceInPerson', e.target.value)} className={fieldStyle} />
      </label>
      <label className="text-sm">سعر الحضور عبر زوم
        <input type="number" min="0" step="0.01" value={values.priceZoom} onChange={(e) => set('priceZoom', e.target.value)} className={fieldStyle} />
      </label>

      <label className="text-sm">سعة الحضور الحضوري (اختياري)
        <input type="number" min="0" step="1" value={values.inPersonCapacity} onChange={(e) => set('inPersonCapacity', e.target.value)} className={fieldStyle} />
      </label>
      <label className="text-sm">سعة الحضور عبر زوم (اختياري)
        <input type="number" min="0" step="1" value={values.zoomCapacity} onChange={(e) => set('zoomCapacity', e.target.value)} className={fieldStyle} />
      </label>

      <label className="text-sm">تاريخ انتهاء التسجيل (اختياري)
        <input type="date" value={values.registrationDeadlineDate} onChange={(e) => set('registrationDeadlineDate', e.target.value)} className={fieldStyle} />
      </label>
      <label className="text-sm">وقت انتهاء التسجيل (اختياري)
        <input type="time" value={values.registrationDeadlineTime} onChange={(e) => set('registrationDeadlineTime', e.target.value)} className={fieldStyle} />
      </label>

      <label className="flex items-center gap-2 text-sm sm:col-span-2">
        <input type="checkbox" checked={values.isPublished} onChange={(e) => set('isPublished', e.target.checked)} />
        منشورة (تظهر للعضوات)
      </label>
      <label className="flex items-center gap-2 text-sm sm:col-span-2">
        <input type="checkbox" checked={values.isRecurring} onChange={(e) => set('isRecurring', e.target.checked)} />
        تتكرر تلقائيًا كل شهر (بعد ما تنتهي، بتتولد جلسة الشهر الجاي بنفس التفاصيل) - ألغي التحديد لجلسة لمرة وحدة فقط
      </label>

      <div className="flex gap-2 sm:col-span-2">
        <button disabled={busy} className={buttonStyle}>{busy ? 'جارٍ الحفظ…' : 'حفظ الجلسة'}</button>
        {onDone && <button type="button" disabled={busy} onClick={onDone} className="rounded-lg border border-[#617A55]/25 px-4 py-2 text-sm">إلغاء</button>}
      </div>

      {message && (
        <p role={failed ? 'alert' : 'status'} className={`sm:col-span-2 mt-1 rounded-lg p-3 text-sm ${failed ? 'bg-[#C7D6E8]/50' : 'bg-[#D6E2B6]/50'}`}>
          {message}
        </p>
      )}
    </form>
  )
}
