import { escapeHtml, wrapEmailHtml } from './html'
import { formatSessionDate, formatSessionTime } from './class-reminder-email'

export type DigestClassItem = {
  name: string
  sessionDate: string // 'YYYY-MM-DD', Asia/Jerusalem wall-clock
  startTime: string // 'HH:MM:SS', Asia/Jerusalem wall-clock
}

// Wording and subject are fixed by the business - keep these exact rather
// than rephrasing.
const SUBJECT = 'موعدك مع نفسك هالأسبوع… لحّقي احجزي مكانك 🌿'

function classLineLabel(item: DigestClassItem) {
  return `${item.name} · ${formatSessionDate(item.sessionDate)} · ${formatSessionTime(item.startTime)}`
}

export function buildClassDigestEmail(
  memberName: string | null,
  classes: DigestClassItem[],
  classesUrl: string,
  unsubscribeUrl: string
) {
  const greeting = memberName ? `أهلًا ${memberName}، 💚` : 'أهلًا، 💚'
  const classLines = classes.map(classLineLabel)

  const html = wrapEmailHtml(`
<p style="font-size:16px;line-height:1.9;margin:0 0 16px;">${escapeHtml(greeting)}</p>
<p style="font-size:15px;line-height:1.9;margin:0 0 16px;">بين كل مشاغل الأسبوع، لا تنسي تخصصي وقت إلك، تتحركي، تتنفسي وترجعي تتواصلي مع حالك.</p>
<p style="font-size:15px;line-height:1.9;margin:0 0 12px;">جهّزنالك حصص هالأسبوع في Ahlam Space:</p>
<ul style="margin:0 0 20px;padding:0 20px 0 0;font-size:15px;line-height:2;">
${classLines.map((line) => `<li>${escapeHtml(line)}</li>`).join('\n')}
</ul>
<p style="font-size:15px;line-height:1.9;margin:0 0 24px;">الأماكن عم تتعبّى بسرعة، فاختاري الوقت اللي بناسبك واحجزي مكانك قبل ما تكتمل الحجوزات، وخلي موعدك مع نفسك جزء من أسبوعك.</p>
<p style="margin:0 0 28px;">
<a href="${classesUrl}" style="display:inline-block;background-color:#617A55;color:#ffffff;padding:12px 24px;border-radius:999px;text-decoration:none;font-weight:700;">احجزي حصتك 💚</a>
</p>
<p style="font-size:15px;line-height:1.9;margin:0 0 4px;">بنستناكي بكل حب،</p>
<p style="font-size:15px;line-height:1.9;margin:0 0 24px;">فريق Ahlam Space</p>
<hr style="border:none;border-top:1px solid #617A5533;margin:0 0 16px;" />
<p style="font-size:12px;line-height:1.8;margin:0;"><a href="${unsubscribeUrl}" style="color:#617A55;">إيقاف التذكيرات</a></p>
`)

  const text = [
    greeting,
    '',
    'بين كل مشاغل الأسبوع، لا تنسي تخصصي وقت إلك، تتحركي، تتنفسي وترجعي تتواصلي مع حالك.',
    '',
    'جهّزنالك حصص هالأسبوع في Ahlam Space:',
    ...classLines.map((line) => `- ${line}`),
    '',
    'الأماكن عم تتعبّى بسرعة، فاختاري الوقت اللي بناسبك واحجزي مكانك قبل ما تكتمل الحجوزات، وخلي موعدك مع نفسك جزء من أسبوعك.',
    '',
    `احجزي حصتك: ${classesUrl}`,
    '',
    'بنستناكي بكل حب،',
    'فريق Ahlam Space',
    '',
    `إيقاف التذكيرات: ${unsubscribeUrl}`,
  ].join('\n')

  return { subject: SUBJECT, html, text }
}
