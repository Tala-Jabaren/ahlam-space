import { escapeHtml, emailFooterHtml, emailFooterText, wrapEmailHtml } from './html'
import { formatTripDate } from '@/components/trips/trip-card'
import { BANK } from '@/content/site-contact'
import { formatMeetingTimeForEmail } from './trip-reminder-email'

export type TripApplicationApprovedData = {
  title: string
  startsOn: string // 'YYYY-MM-DD'
  location: string
  meetingTime: string | null // 'HH:MM:SS' - trip may not have one set yet
  meetingPoint: string | null
}

export function buildTripApprovedEmail(data: TripApplicationApprovedData, siteUrl: string) {
  const dateLabel = formatTripDate(data.startsOn)
  const tripsUrl = `${siteUrl}/trips`
  const subject = 'تم تأكيد طلبك، تقدري تيجي معنا'

  const rows: Array<[string, string]> = [
    ['المشوار', data.title],
    ['التاريخ', dateLabel],
    ['الموقع', data.location],
  ]
  if (data.meetingTime) {
    rows.push(['ساعة التجمع', formatMeetingTimeForEmail(data.meetingTime)])
    if (data.meetingPoint) rows.push(['مكان التجمع', data.meetingPoint])
  }

  const meetingNote = data.meetingTime
    ? ''
    : '<p style="margin:0 0 20px;">سنرسل لك ساعة ومكان التجمع بمجرد تحديدهما.</p>'
  const meetingNoteText = data.meetingTime ? '' : 'سنرسل لك ساعة ومكان التجمع بمجرد تحديدهما.\n'

  const paymentRows = [
    ['وسيلة الدفع', 'حوالة بنكية'],
    ['اسم البنك', BANK.bankName],
    ['صاحب الحساب', BANK.accountHolder],
    ['رقم الحساب (IBAN)', BANK.iban],
  ]
  const paymentHeading = 'طريقة الدفع'
  const paymentNote = 'الدفع عن طريق حوالة بنكية. يرجى التواصل مع أحلام بخصوص التحويل.'

  const html = wrapEmailHtml(`
<p style="font-size:16px;line-height:1.8;margin:0 0 20px;">تم تأكيد طلب مشاركتك، تقدري تيجي معنا! 🌿</p>
<table role="presentation" style="width:100%;border-collapse:collapse;margin:0 0 20px;font-size:15px;">
${rows
  .map(
    ([label, value]) => `<tr>
<td style="padding:6px 12px 6px 0;color:#617A55;white-space:nowrap;vertical-align:top;">${escapeHtml(label)}</td>
<td style="padding:6px 0;font-weight:700;">${escapeHtml(value)}</td>
</tr>`
  )
  .join('\n')}
</table>
${meetingNote}
<div style="background-color:#ffffff;border:1px solid #D6E2B6;border-radius:12px;padding:16px;margin:0 0 20px;">
<h2 style="font-size:17px;color:#617A55;margin:0 0 8px;">${paymentHeading}</h2>
<table role="presentation" style="width:100%;border-collapse:collapse;margin:0 0 12px;font-size:15px;">
${paymentRows.map(([label, value]) => `<tr>
<td style="padding:6px 12px 6px 0;color:#617A55;vertical-align:top;">${escapeHtml(label)}</td>
<td style="padding:6px 0;font-weight:700;"><span dir="auto">${escapeHtml(value)}</span></td>
</tr>`).join('\n')}
</table>
<p style="font-size:15px;line-height:1.8;margin:0;">${paymentNote}</p>
</div>
<p style="margin:0 0 24px;">
<a href="${tripsUrl}" style="display:inline-block;background-color:#617A55;color:#ffffff;padding:12px 24px;border-radius:999px;text-decoration:none;font-weight:700;">عرض مشاويري</a>
</p>
${emailFooterHtml()}
`)

  const text = [
    'تم تأكيد طلب مشاركتك، تقدري تيجي معنا!',
    '',
    ...rows.map(([label, value]) => `${label}: ${value}`),
    '',
    meetingNoteText.trim(),
    ['', paymentHeading, ...paymentRows.map(([label, value]) => `${label}: ${value}`), paymentNote, ''].join('\n'),
    `عرض مشاويري: ${tripsUrl}`,
    '',
    emailFooterText(),
  ]
    .filter(Boolean)
    .join('\n')

  return { subject, html, text }
}

export function buildTripDeclinedEmail(tripTitle: string, siteUrl: string) {
  const tripsUrl = `${siteUrl}/trips`
  const subject = 'بخصوص طلب المشاركة بمشوار ' + tripTitle

  const html = wrapEmailHtml(`
<p style="font-size:16px;line-height:1.8;margin:0 0 20px;">
شكرًا إلك على اهتمامك بمشوار "${escapeHtml(tripTitle)}". للأسف ما قدرنا نضمّك لهذا المشوار بالذات،
بس بنتمنى نشوفك بمشوار قادم. 🌿
</p>
<p style="margin:0 0 24px;">
<a href="${tripsUrl}" style="display:inline-block;background-color:#617A55;color:#ffffff;padding:12px 24px;border-radius:999px;text-decoration:none;font-weight:700;">تصفّحي المشاوير</a>
</p>
${emailFooterHtml()}
`)

  const text = [
    `شكرًا إلك على اهتمامك بمشوار "${tripTitle}". للأسف ما قدرنا نضمّك لهذا المشوار بالذات، بس بنتمنى نشوفك بمشوار قادم.`,
    '',
    `تصفّحي المشاوير: ${tripsUrl}`,
    '',
    emailFooterText(),
  ].join('\n')

  return { subject, html, text }
}
