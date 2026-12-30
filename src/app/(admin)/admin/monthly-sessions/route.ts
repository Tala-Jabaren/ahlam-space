import 'server-only'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { sessionStart } from '@/lib/class-cards'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Create/update the (usually single) upcoming monthly_sessions row, always
// through the service-role client - never a direct browser
// supabase.from('monthly_sessions').insert()/.update() - because this is
// the one write path allowed to touch zoom_link (see the migration's
// column-level revoke on that column for anon/authenticated). Mirrors the
// auth/role-check shape of /admin/products/create/route.ts.
export async function POST(request: Request) {
  if (request.headers.get('origin') !== new URL(request.url).origin) {
    return Response.json({ error: 'طلب غير مسموح.' }, { status: 403 })
  }

  try {
    const client = await createClient()
    const {
      data: { user },
      error: authError,
    } = await client.auth.getUser()
    if (authError || !user) {
      return Response.json({ error: 'سجّلي الدخول مجددًا.' }, { status: 401 })
    }
    const { data: profile, error: profileError } = await client
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .maybeSingle()
    if (profileError) {
      return Response.json({ error: 'تعذر التحقق من صلاحيات الإدارة. حاولي مجددًا.' }, { status: 503 })
    }
    if (profile?.role !== 'admin') {
      return Response.json({ error: 'ليست لديك صلاحية تنفيذ هذا الإجراء.' }, { status: 403 })
    }

    let body: unknown
    try {
      body = await request.json()
    } catch {
      return Response.json({ error: 'بيانات غير صالحة.' }, { status: 400 })
    }
    if (typeof body !== 'object' || body === null) {
      return Response.json({ error: 'بيانات غير صالحة.' }, { status: 400 })
    }

    const input = body as Record<string, unknown>
    const id = typeof input.id === 'string' && UUID_RE.test(input.id) ? input.id : null
    // Set when the client pre-generated this id for a brand-new session (so
    // a cover image could be uploaded under it before this row exists) -
    // without this, a provided id would always be treated as "update".
    const isNew = Boolean(input.isNew)
    const title = typeof input.title === 'string' ? input.title.trim() : ''
    const description =
      typeof input.description === 'string' ? input.description.trim() : ''
    const startsAtDateStr =
      typeof input.startsAtDate === 'string' ? input.startsAtDate : ''
    const startsAtTimeStr =
      typeof input.startsAtTime === 'string' ? input.startsAtTime : ''
    const inPersonLocation =
      typeof input.inPersonLocation === 'string'
        ? input.inPersonLocation.trim()
        : ''
    const zoomLink =
      typeof input.zoomLink === 'string' ? input.zoomLink.trim() : ''
    const registrationDeadlineDateStr =
      typeof input.registrationDeadlineDate === 'string'
        ? input.registrationDeadlineDate
        : ''
    const registrationDeadlineTimeStr =
      typeof input.registrationDeadlineTime === 'string'
        ? input.registrationDeadlineTime
        : ''
    const isPublished = Boolean(input.isPublished)
    const imageUrl = typeof input.imageUrl === 'string' && input.imageUrl ? input.imageUrl : null
    const isRecurring = Boolean(input.isRecurring)

    const priceInPerson = toNullableNumber(input.priceInPerson)
    const priceZoom = toNullableNumber(input.priceZoom)
    const inPersonCapacity = toNullableInt(input.inPersonCapacity)
    const zoomCapacity = toNullableInt(input.zoomCapacity)

    // Times are entered as Asia/Hebron wall-clock (date + time), same zone
    // the Classes feature uses for its own session_date/start_time columns -
    // sessionStart() converts that to the real UTC instant we store,
    // accounting for DST the same way class_sessions already does.
    const startsAt = sessionStart(startsAtDateStr, `${startsAtTimeStr}:00`)
    if (!title || !startsAt) {
      return Response.json({ error: 'تحققي من العنوان والتاريخ والوقت.' }, { status: 400 })
    }
    let registrationDeadline: Date | null = null
    if (registrationDeadlineDateStr && registrationDeadlineTimeStr) {
      registrationDeadline = sessionStart(
        registrationDeadlineDateStr,
        `${registrationDeadlineTimeStr}:00`
      )
      if (!registrationDeadline) {
        return Response.json({ error: 'موعد انتهاء التسجيل غير صالح.' }, { status: 400 })
      }
    }

    const admin = createAdminClient()
    const row = {
      title,
      description: description || null,
      starts_at: startsAt.toISOString(),
      in_person_location: inPersonLocation || null,
      zoom_link: zoomLink || null,
      price_in_person: priceInPerson,
      price_zoom: priceZoom,
      in_person_capacity: inPersonCapacity,
      zoom_capacity: zoomCapacity,
      registration_deadline: registrationDeadline
        ? registrationDeadline.toISOString()
        : null,
      is_published: isPublished,
      image_url: imageUrl,
      is_recurring: isRecurring,
    }

    const result = id && !isNew
      ? await admin.from('monthly_sessions').update(row).eq('id', id).select('id').single()
      : await admin.from('monthly_sessions').insert({ ...row, id: id ?? undefined }).select('id').single()

    if (result.error || !result.data) {
      return Response.json({ error: 'تعذر حفظ الجلسة. حاولي مجددًا.' }, { status: 502 })
    }

    return Response.json({ id: result.data.id })
  } catch {
    return Response.json({ error: 'تعذر إكمال العملية. حاولي مجددًا.' }, { status: 500 })
  }
}

function toNullableNumber(value: unknown): number | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null
  if (value === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function toNullableInt(value: unknown): number | null {
  const parsed = toNullableNumber(value)
  return parsed === null ? null : Math.trunc(parsed)
}
