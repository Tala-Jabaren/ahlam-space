import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { createMailer, sendBatchEmails, MAX_BATCH_SIZE, type BatchEmailMessage } from '@/lib/email/mailer'
import { buildClassDigestEmail, type DigestClassItem } from '@/lib/email/class-digest-email'
import { isAuthorizedCronRequest } from '@/lib/cron-auth'
import { SITE_URL } from '@/lib/seo'
import { CLASS_SCHEDULE_ZONE, getScheduleWindow, isUpcomingSession } from '@/lib/class-schedule-weeks'
import { getEmailsByIds } from '@/lib/admin-user-emails'

// Never cached, never statically rendered - same reasoning as the other
// two cron routes (src/app/api/cron/class-reminders/route.ts,
// src/app/api/cron/admin-notifications/route.ts).
export const dynamic = 'force-dynamic'
export const maxDuration = 60

type RawSessionRow = {
  session_date: string
  start_time: string
  end_time: string
  status: string
  classes: { name: string; is_active: boolean | null } | null
}

// Mirrors class-schedule-weeks.ts's own private addDays() exactly (same
// UTC-date-math technique, so it's DST-safe the same way) - not exported
// from there, and only needed here, so it's a few duplicate lines rather
// than widening that file's public surface for one caller.
function addDays(date: string, days: number) {
  const value = new Date(`${date}T00:00:00Z`)
  value.setUTCDate(value.getUTCDate() + days)
  return value.toISOString().slice(0, 10)
}

// "Upcoming, active classes only, from now until the end of the next 7
// days" - active means both the class itself (classes.is_active) and this
// specific occurrence (class_sessions.status = 'scheduled', folded into
// isUpcomingSession along with "hasn't already ended").
async function loadUpcomingClasses(
  admin: ReturnType<typeof createAdminClient>
): Promise<DigestClassItem[]> {
  const schedule = getScheduleWindow(new Date())
  const windowEnd = addDays(schedule.window.start, 7)

  const { data, error } = await admin
    .from('class_sessions')
    .select('session_date, start_time, end_time, status, classes(name, is_active)')
    .gte('session_date', schedule.window.start)
    .lt('session_date', windowEnd)
    .order('session_date', { ascending: true })
    .order('start_time', { ascending: true })
    .returns<RawSessionRow[]>()

  if (error) {
    throw new Error(`loadUpcomingClasses: ${error.message}`)
  }

  return (data ?? [])
    .filter((row) => row.classes?.is_active && isUpcomingSession(row, schedule.localNow))
    .map((row) => ({
      name: row.classes!.name,
      sessionDate: row.session_date,
      startTime: row.start_time,
    }))
}

type RecipientRow = {
  id: string
  full_name: string | null
  reminder_token: string
}

// Shared with the ?test= validation below - one definition of "looks like
// an email" for the whole route.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

async function loadOptedInMembers(admin: ReturnType<typeof createAdminClient>) {
  // Deliberately no join against bookings - a member who's already booked
  // every class this week still gets the digest, same as one who hasn't
  // booked anything.
  const { data, error } = await admin
    .from('profiles')
    .select('id, full_name, reminder_token')
    .eq('reminders_enabled', true)
    .neq('role', 'admin')
    .returns<RecipientRow[]>()

  if (error) {
    throw new Error(`loadOptedInMembers: ${error.message}`)
  }

  const rows = data ?? []
  if (rows.length === 0) return { members: [], skippedInvalidEmail: 0 }

  const emails = await getEmailsByIds(admin, rows.map((row) => row.id))

  // auth.users.email is not guaranteed to actually be an email address -
  // a handful of old accounts in this project have a non-email placeholder
  // there instead (no real address was ever captured for them). That's
  // harmless for every other email this app sends (each one goes out on
  // its own), but Resend's batch endpoint rejects the ENTIRE batch if even
  // one recipient address is malformed - a single bad account here would
  // otherwise silently block the digest for every real member in the same
  // run. Filtering them out up front, rather than letting Resend reject
  // the whole batch, is what actually fixes that.
  let skippedInvalidEmail = 0
  const members = rows.flatMap((row) => {
    const email = emails.get(row.id)
    if (!email || !EMAIL_RE.test(email)) {
      if (emails.has(row.id)) skippedInvalidEmail += 1
      return []
    }
    return [{ ...row, email }]
  })

  return { members, skippedInvalidEmail }
}

function buildRunKey(now: Date) {
  const dateFormatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: CLASS_SCHEDULE_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
  const weekdayFormatter = new Intl.DateTimeFormat('en-US', {
    timeZone: CLASS_SCHEDULE_ZONE,
    weekday: 'short',
  })
  return `${dateFormatter.format(now)}-${weekdayFormatter.format(now).toLowerCase()}`
}

function localHour(now: Date) {
  return Number(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: CLASS_SCHEDULE_ZONE,
      hour: '2-digit',
      hourCycle: 'h23',
    }).format(now)
  )
}

// vercel.json schedules this route TWICE (06:00 and 07:00 UTC, Mon/Thu) to
// cover both of Asia/Jerusalem's DST offsets (UTC+2 in winter, UTC+3 in
// summer) without a seasonal vercel.json edit - exactly one of the two
// invocations lands at the real local 9am on any given day, the other at
// 8am or 10am. This window (and the run_key idempotency check below) is
// what makes firing the route twice a day safe: whichever invocation is
// actually in-window claims the run, the other either isn't in-window
// (skipped here, before ever touching reminder_sends) or finds the run
// already claimed (skipped in the claim step itself). The range is wider
// than "exactly 9" to tolerate Vercel's own documented cron delay (up to
// an hour on the Hobby plan).
const DIGEST_HOUR_WINDOW = [8, 9, 10]

async function sendDigest(
  admin: ReturnType<typeof createAdminClient>,
  mailer: Awaited<ReturnType<typeof createMailer>>,
  runKey: string
) {
  // Claim the run before loading anything else - two concurrent
  // invocations (the two DST-offset schedule entries both landing in the
  // hour window on the same day, or a manual re-trigger) must never both
  // reach the send step, and on the routine case where today's run was
  // already sent (the far more common of the two outcomes, 182 days a
  // year), this skips the classes/members queries entirely. The unique
  // constraint on run_key is the only thing enforcing this; there's no
  // separate advisory lock.
  const { data: claimed, error: claimError } = await admin
    .from('reminder_sends')
    .insert({ run_key: runKey, recipients_count: 0 })
    .select('id')
    .single()

  if (claimError) {
    if (claimError.code === '23505') {
      return { sent: false, reason: 'already_sent' as const, runKey }
    }
    throw new Error(`sendDigest: claim failed: ${claimError.message}`)
  }

  const classes = await loadUpcomingClasses(admin)
  if (classes.length === 0) {
    // Row stays claimed (recipients_count 0) so a later same-day retry
    // doesn't re-check an empty schedule over and over - "send nothing"
    // is itself the completed outcome for this run.
    return { sent: false, reason: 'no_upcoming_classes' as const, runKey }
  }

  const { members, skippedInvalidEmail } = await loadOptedInMembers(admin)
  if (skippedInvalidEmail > 0) {
    // Count only, never the addresses themselves - see loadOptedInMembers.
    console.warn(`weekly-class-digest: skipped ${skippedInvalidEmail} opted-in profile(s) with no valid email.`)
  }
  if (members.length === 0) {
    await admin.from('reminder_sends').update({ recipients_count: 0 }).eq('id', claimed.id)
    return { sent: false, reason: 'no_recipients' as const, runKey, skippedInvalidEmail }
  }

  const classesUrl = `${SITE_URL}/classes`
  const messages: BatchEmailMessage[] = members.map((member) => {
    const unsubscribeUrl = `${SITE_URL}/reminders/unsubscribe?token=${member.reminder_token}`
    const { subject, html, text } = buildClassDigestEmail(member.full_name, classes, classesUrl, unsubscribeUrl)
    return {
      to: [member.email],
      subject,
      html,
      text,
      headers: {
        'List-Unsubscribe': `<${unsubscribeUrl}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      },
    }
  })

  let sentCount = 0
  let failedChunks = 0
  for (let start = 0; start < messages.length; start += MAX_BATCH_SIZE) {
    const chunk = messages.slice(start, start + MAX_BATCH_SIZE)
    try {
      const { error } = await sendBatchEmails(mailer, chunk)
      if (error) throw new Error('send_failed')
      sentCount += chunk.length
    } catch {
      // One chunk failing (e.g. a transient Resend error) never aborts the
      // rest of the run - the other chunks still go out.
      failedChunks += 1
    }
  }

  await admin.from('reminder_sends').update({ recipients_count: sentCount }).eq('id', claimed.id)

  return {
    sent: true as const,
    runKey,
    totalMembers: members.length,
    classesCount: classes.length,
    sentCount,
    failedChunks,
    skippedInvalidEmail,
  }
}

// GET /api/cron/weekly-class-digest[?dry=1 | ?test=<email>]
// Sends the Monday/Thursday "upcoming classes this week" digest to every
// member with reminders_enabled = true. See vercel.json for the two
// schedule entries and DIGEST_HOUR_WINDOW above for why there are two.
// Never logs a member name, phone number, or email address - only counts.
export async function GET(request: Request) {
  if (!isAuthorizedCronRequest(request)) {
    return new Response(null, { status: 401 })
  }

  const url = new URL(request.url)
  const dry = url.searchParams.get('dry') === '1'
  const testEmail = url.searchParams.get('test')
  const admin = createAdminClient()

  if (dry) {
    const [classes, { members, skippedInvalidEmail }] = await Promise.all([
      loadUpcomingClasses(admin),
      loadOptedInMembers(admin),
    ])
    return Response.json({
      dry: true,
      wouldSendTo: members.length,
      skippedInvalidEmail,
      classes: classes.map((item) => ({ name: item.name, sessionDate: item.sessionDate, startTime: item.startTime })),
    })
  }

  let mailer
  try {
    mailer = createMailer()
  } catch {
    console.error('weekly-class-digest: mailer not configured.')
    return Response.json({ error: 'mailer_not_configured' }, { status: 500 })
  }

  if (testEmail) {
    if (!EMAIL_RE.test(testEmail)) {
      return Response.json({ error: 'invalid_test_email' }, { status: 400 })
    }
    const classes = await loadUpcomingClasses(admin)
    const classesUrl = `${SITE_URL}/classes`
    const unsubscribeUrl = `${SITE_URL}/reminders/unsubscribe`
    const { subject, html, text } = buildClassDigestEmail(null, classes, classesUrl, unsubscribeUrl)
    const { error } = await sendBatchEmails(mailer, [
      {
        to: [testEmail],
        subject,
        html,
        text,
        headers: {
          'List-Unsubscribe': `<${unsubscribeUrl}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        },
      },
    ])
    if (error) {
      console.error('weekly-class-digest: test send failed.')
      return Response.json({ error: 'send_failed' }, { status: 500 })
    }
    return Response.json({ test: true, classesCount: classes.length })
  }

  const now = new Date()
  const hour = localHour(now)
  if (!DIGEST_HOUR_WINDOW.includes(hour)) {
    return Response.json({ skipped: 'outside_window', localHour: hour })
  }

  try {
    const result = await sendDigest(admin, mailer, buildRunKey(now))
    return Response.json(result)
  } catch (error) {
    console.error('weekly-class-digest: run failed.', error instanceof Error ? error.message : error)
    return Response.json({ error: 'run_failed' }, { status: 500 })
  }
}
