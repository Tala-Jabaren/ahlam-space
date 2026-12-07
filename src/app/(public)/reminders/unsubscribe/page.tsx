import type { Metadata } from 'next'
import Link from 'next/link'
import { createAdminClient } from '@/lib/supabase/admin'
import { SUPPORT_EMAIL } from '@/content/site-contact'

export const metadata: Metadata = {
  title: 'إيقاف التذكيرات | مساحة أحلام',
  robots: { index: false, follow: false },
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function disableReminders(token: string | undefined) {
  if (!token || !UUID_RE.test(token)) return false
  const admin = createAdminClient()
  const { data, error } = await admin
    .from('profiles')
    .update({ reminders_enabled: false })
    .eq('reminder_token', token)
    .select('id')
    .maybeSingle()
  return !error && Boolean(data)
}

export default async function UnsubscribeFromRemindersPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>
}) {
  const { token } = await searchParams
  const success = await disableReminders(token)

  return (
    <div className="mx-auto max-w-lg px-5 py-16 text-center" dir="rtl">
      <p className="text-sm font-medium text-[#617A55]">مساحة أحلام</p>
      {success ? (
        <>
          <h1 className="mt-3 text-2xl font-semibold text-[#617A55] sm:text-3xl">تم إيقاف التذكيرات</h1>
          <p className="mt-4 text-base leading-7 text-[#617A55]">
            لن تصلك رسائل تذكير بالحصص الأسبوعية بعد الآن.
          </p>
          <Link
            href={`/reminders/resubscribe?token=${encodeURIComponent(token ?? '')}`}
            className="mt-6 inline-block text-sm font-semibold text-[#617A55] underline underline-offset-4"
          >
            تفعيل التذكيرات من جديد
          </Link>
        </>
      ) : (
        <>
          <h1 className="mt-3 text-2xl font-semibold text-[#617A55] sm:text-3xl">تعذّر تنفيذ الطلب</h1>
          <p className="mt-4 text-base leading-7 text-[#617A55]">
            الرابط غير صالح أو منتهي. للمساعدة تواصلي معنا على{' '}
            <a href={`mailto:${SUPPORT_EMAIL}`} dir="ltr" className="underline underline-offset-4">
              {SUPPORT_EMAIL}
            </a>
            .
          </p>
        </>
      )}
    </div>
  )
}
