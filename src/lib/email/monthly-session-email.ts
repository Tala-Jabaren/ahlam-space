import { escapeHtml, emailFooterHtml, emailFooterText, wrapEmailHtml } from './html'
import { BANK } from '@/content/site-contact'

// Asia/Hebron, matching src/lib/class-cards.ts's ZONE constant and this
// project's existing class-reminders.sql - the same zone the rest of the
// Monthly Session feature uses (see the migration file's own header note
// on why this isn't Asia/Jerusalem). starts_at is a real timestamptz, so
// formatting it is a plain Intl call - no "reinterpret a stored wall-clock
// literal" trick needed here, unlike class_sessions' separate date/time
// columns.
const ZONE = 'Asia/Hebron'

export function formatMonthlySessionDate(startsAt: string) {
  return new Intl.DateTimeFormat('ar', {
    weekday: 'long', day: 'numeric', month: 'long', timeZone: ZONE,
  }).format(new Date(startsAt))
}

export function formatMonthlySessionTime(startsAt: string) {
  return new Intl.DateTimeFormat('ar', {
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: ZONE,
  }).format(new Date(startsAt))
}

type AttendanceMode = 'in_person' | 'zoom'

export type MonthlySessionBookingReceivedData = {
  title: string
  startsAt: string
  attendanceMode: AttendanceMode
  amount: number
  reference: string | null
}

function paymentBlock(amount: number, reference: string | null) {
  const paymentRows: Array<[string, string]> = [
    ['وسيلة الدفع', 'حوالة بنكية'],
    ['المبلغ', `${new Intl.NumberFormat('ar').format(amount)} ₪`],
    ['اسم البنك', BANK.bankName],
    ['صاحب الحساب', BANK.accountHolder],
    ['رقم الحساب (IBAN)', BANK.iban],
  ]
  if (reference) paymentRows.push(['رقم المرجع', reference])

  const html = `
<div style="background-color:#ffffff;border:1px solid #D6E2B6;border-radius:12px;padding:16px;margin:0 0 20px;">
<h2 style="font-size:17px;color:#617A55;margin:0 0 8px;">طريقة الدفع</h2>
<table role="presentation" style="width:100%;border-collapse:collapse;margin:0 0 12px;font-size:15px;">
${paymentRows.map(([label, value]) => `<tr>
<td style="padding:6px 12px 6px 0;color:#617A55;vertical-align:top;white-space:nowrap;">${escapeHtml(label)}</td>
<td style="padding:6px 0;font-weight:700;"><span dir="auto">${escapeHtml(value)}</span></td>
</tr>`).join('\n')}
</table>
<p style="font-size:15px;line-height:1.8;margin:0;">الحجز بانتظار التأكيد لحد ما توصل الحوالة ويتأكد الدفع من إدارة الموقع.</p>
</div>`

  const text = ['طريقة الدفع', ...paymentRows.map(([label, value]) => `${label}: ${value}`), 'الحجز بانتظار التأكيد لحد ما توصل الحوالة ويتأكد الدفع.'].join('\n')

  return { html, text }
}

// Sent synchronously right after a successful book_monthly_session() call
// (POST /api/monthly-sessions/book) - mirrors buildTripApprovedEmail's own
// bank-details block (trip-application-email.ts) almost verbatim, since
// that's the one place in this codebase that already sends bank-transfer
// details by email rather than only showing them on screen.
export function buildMonthlySessionBookingReceivedEmail(data: MonthlySessionBookingReceivedData, siteUrl: string) {
  const dateLabel = formatMonthlySessionDate(data.startsAt)
  const timeLabel = formatMonthlySessionTime(data.startsAt)
  const modeLabel = data.attendanceMode === 'zoom' ? 'عبر زوم' : 'حضوري'
  const classesUrl = `${siteUrl}/classes`
  const subject = 'استلمنا طلب حجزك للجلسة الشهرية'

  const rows: Array<[string, string]> = [
    ['الجلسة', data.title],
    ['التاريخ', dateLabel],
    ['الوقت', timeLabel],
    ['طريقة الحضور', modeLabel],
  ]

  const payment = paymentBlock(data.amount, data.reference)

  const html = wrapEmailHtml(`
<p style="font-size:16px;line-height:1.8;margin:0 0 20px;">استلمنا طلب حجزك للجلسة الشهرية 🌿</p>
<table role="presentation" style="width:100%;border-collapse:collapse;margin:0 0 20px;font-size:15px;">
${rows.map(([label, value]) => `<tr>
<td style="padding:6px 12px 6px 0;color:#617A55;white-space:nowrap;">${escapeHtml(label)}</td>
<td style="padding:6px 0;font-weight:700;">${escapeHtml(value)}</td>
</tr>`).join('\n')}
</table>
${payment.html}
<p style="margin:0 0 24px;">
<a href="${classesUrl}" style="display:inline-block;background-color:#617A55;color:#ffffff;padding:12px 24px;border-radius:999px;text-decoration:none;font-weight:700;">عرض حجوزاتي</a>
</p>
${emailFooterHtml()}
`)

  const text = [
    'استلمنا طلب حجزك للجلسة الشهرية.',
    '',
    ...rows.map(([label, value]) => `${label}: ${value}`),
    '',
    payment.text,
    '',
    `عرض حجوزاتي: ${classesUrl}`,
    '',
    emailFooterText(),
  ].join('\n')

  return { subject, html, text }
}

export type MonthlySessionPaymentConfirmedData = {
  title: string
  startsAt: string
  attendanceMode: AttendanceMode
  inPersonLocation: string | null
  zoomLink: string | null
}

// Sent synchronously right after admin_confirm_monthly_session_payment()
// succeeds (the admin confirm-payment route) - the ONLY place the Zoom
// link is ever emailed, and only when attendanceMode is 'zoom' (the
// caller is responsible for only passing zoomLink when that's true and
// the booking is genuinely confirmed+paid - see that route's own comment).
export function buildMonthlySessionPaymentConfirmedEmail(data: MonthlySessionPaymentConfirmedData, siteUrl: string) {
  const dateLabel = formatMonthlySessionDate(data.startsAt)
  const timeLabel = formatMonthlySessionTime(data.startsAt)
  const classesUrl = `${siteUrl}/classes`
  const subject = 'تم تأكيد دفعك للجلسة الشهرية'

  const rows: Array<[string, string]> = [
    ['الجلسة', data.title],
    ['التاريخ', dateLabel],
    ['الوقت', timeLabel],
  ]
  if (data.attendanceMode === 'zoom' && data.zoomLink) {
    rows.push(['رابط زوم', data.zoomLink])
  } else if (data.attendanceMode === 'in_person') {
    rows.push(['الموقع', data.inPersonLocation ?? 'مركز أحلام'])
  }

  const html = wrapEmailHtml(`
<p style="font-size:16px;line-height:1.8;margin:0 0 20px;">تم تأكيد دفعك، نراكِ بالجلسة الشهرية! 🌿</p>
<table role="presentation" style="width:100%;border-collapse:collapse;margin:0 0 24px;font-size:15px;">
${rows.map(([label, value]) =>
  label === 'رابط زوم'
    ? `<tr><td style="padding:6px 12px 6px 0;color:#617A55;white-space:nowrap;vertical-align:top;">${escapeHtml(label)}</td><td style="padding:6px 0;font-weight:700;"><a href="${escapeHtml(value)}" style="color:#617A55;word-break:break-all;">${escapeHtml(value)}</a></td></tr>`
    : `<tr><td style="padding:6px 12px 6px 0;color:#617A55;white-space:nowrap;">${escapeHtml(label)}</td><td style="padding:6px 0;font-weight:700;">${escapeHtml(value)}</td></tr>`
).join('\n')}
</table>
<p style="margin:0 0 24px;">
<a href="${classesUrl}" style="display:inline-block;background-color:#617A55;color:#ffffff;padding:12px 24px;border-radius:999px;text-decoration:none;font-weight:700;">عرض حجوزاتي</a>
</p>
${emailFooterHtml()}
`)

  const text = [
    'تم تأكيد دفعك، نراكِ بالجلسة الشهرية!',
    '',
    ...rows.map(([label, value]) => `${label}: ${value}`),
    '',
    `عرض حجوزاتي: ${classesUrl}`,
    '',
    emailFooterText(),
  ].join('\n')

  return { subject, html, text }
}

export type MonthlySessionReminderData = {
  title: string
  startsAt: string
  attendanceMode: AttendanceMode
  inPersonLocation: string | null
  zoomLink: string | null
}

// Sent 24h before, only to confirmed+paid, non-cancelled bookings (the
// claim_due_monthly_session_reminders() guard already enforces this - see
// the cron route). Zoom attendees get the link again here; in-person
// attendees get location/time, same split as the confirmation email above.
export function buildMonthlySessionReminderEmail(data: MonthlySessionReminderData, siteUrl: string) {
  const dateLabel = formatMonthlySessionDate(data.startsAt)
  const timeLabel = formatMonthlySessionTime(data.startsAt)
  const classesUrl = `${siteUrl}/classes`
  const subject = 'تذكير بالجلسة الشهرية غدًا'

  const rows: Array<[string, string]> = [
    ['الجلسة', data.title],
    ['التاريخ', dateLabel],
    ['الوقت', timeLabel],
  ]
  if (data.attendanceMode === 'zoom' && data.zoomLink) {
    rows.push(['رابط زوم', data.zoomLink])
  } else {
    rows.push(['الموقع', data.inPersonLocation ?? 'مركز أحلام'])
  }

  const html = wrapEmailHtml(`
<p style="font-size:16px;line-height:1.8;margin:0 0 20px;">تذكير بالجلسة الشهرية القادمة، نراكِ قريبًا!</p>
<table role="presentation" style="width:100%;border-collapse:collapse;margin:0 0 24px;font-size:15px;">
${rows.map(([label, value]) =>
  label === 'رابط زوم'
    ? `<tr><td style="padding:6px 12px 6px 0;color:#617A55;white-space:nowrap;vertical-align:top;">${escapeHtml(label)}</td><td style="padding:6px 0;font-weight:700;"><a href="${escapeHtml(value)}" style="color:#617A55;word-break:break-all;">${escapeHtml(value)}</a></td></tr>`
    : `<tr><td style="padding:6px 12px 6px 0;color:#617A55;white-space:nowrap;">${escapeHtml(label)}</td><td style="padding:6px 0;font-weight:700;">${escapeHtml(value)}</td></tr>`
).join('\n')}
</table>
<p style="margin:0 0 24px;">
<a href="${classesUrl}" style="display:inline-block;background-color:#617A55;color:#ffffff;padding:12px 24px;border-radius:999px;text-decoration:none;font-weight:700;">عرض حجوزاتي</a>
</p>
${emailFooterHtml()}
`)

  const text = [
    'تذكير بالجلسة الشهرية القادمة، نراكِ قريبًا!',
    '',
    ...rows.map(([label, value]) => `${label}: ${value}`),
    '',
    `عرض حجوزاتي: ${classesUrl}`,
    '',
    emailFooterText(),
  ].join('\n')

  return { subject, html, text }
}
