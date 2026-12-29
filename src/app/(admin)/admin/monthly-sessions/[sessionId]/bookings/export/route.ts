import type { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { buildCsv, type ColumnDef } from '@/lib/customers-export'
import { getEmailsByIds } from '@/lib/admin-user-emails'

type BookingExportRow = {
  id: string
  user_id: string
  status: string
  payment_status: string
  attendance_mode: string
  amount: number
  reference: string | null
  created_at: string | null
}

type ProfileRow = { id: string; full_name: string | null; phone: string | null }

const STATUS_LABELS: Record<string, string> = {
  pending: 'قيد الانتظار', confirmed: 'مؤكد', cancelled: 'ملغى',
}
const PAYMENT_LABELS: Record<string, string> = { pending: 'بانتظار الدفع', paid: 'مدفوع' }
const MODE_LABELS: Record<string, string> = { in_person: 'حضوري', zoom: 'عبر زوم' }

function formatDateTime(iso: string | null) {
  if (!iso) return ''
  return new Intl.DateTimeFormat('ar', {
    timeZone: 'Asia/Hebron', dateStyle: 'medium', timeStyle: 'short',
  }).format(new Date(iso))
}

function columns(
  profiles: Map<string, ProfileRow>,
  emails: Map<string, string>
): ColumnDef<BookingExportRow>[] {
  return [
    { header: 'الاسم', value: (r) => profiles.get(r.user_id)?.full_name ?? '' },
    { header: 'الهاتف', value: (r) => profiles.get(r.user_id)?.phone ?? '' },
    { header: 'البريد الإلكتروني', value: (r) => emails.get(r.user_id) ?? '' },
    { header: 'طريقة الحضور', value: (r) => MODE_LABELS[r.attendance_mode] ?? r.attendance_mode },
    { header: 'الحالة', value: (r) => STATUS_LABELS[r.status] ?? r.status },
    { header: 'الدفع', value: (r) => PAYMENT_LABELS[r.payment_status] ?? r.payment_status },
    { header: 'المبلغ', value: (r) => new Intl.NumberFormat('ar').format(r.amount) },
    { header: 'رقم المرجع', value: (r) => r.reference ?? '' },
    { header: 'تاريخ الحجز', value: (r) => formatDateTime(r.created_at) },
  ]
}

// Same server-side admin check as
// admin/classes/[classId]/sessions/[sessionId]/attendees/export/route.ts -
// getAdminSession() redirects, which isn't right for a download endpoint.
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> }
) {
  const { sessionId } = await params
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return new Response(null, { status: 403 })

  const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).maybeSingle()
  if (profile?.role !== 'admin') return new Response(null, { status: 403 })

  try {
    const admin = createAdminClient()
    const { data: bookings, error } = await admin
      .from('monthly_session_bookings')
      .select('id, user_id, status, payment_status, attendance_mode, amount, reference, created_at')
      .eq('session_id', sessionId)
      .order('created_at', { ascending: false })
      .returns<BookingExportRow[]>()
    if (error) throw error

    const userIds = Array.from(new Set((bookings ?? []).map((row) => row.user_id)))
    const [profilesResult, emails] = await Promise.all([
      userIds.length
        ? admin.from('profiles').select('id, full_name, phone').in('id', userIds).returns<ProfileRow[]>()
        : Promise.resolve({ data: [] as ProfileRow[] }),
      getEmailsByIds(admin, userIds),
    ])
    const profiles = new Map((profilesResult.data ?? []).map((row) => [row.id, row]))

    const body = buildCsv(columns(profiles, emails), bookings ?? [])
    const filename = `monthly-session-bookings-${sessionId}.csv`

    return new Response(new Uint8Array(body), {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      },
    })
  } catch {
    console.error('Admin monthly session bookings export failed.')
    return new Response('Export failed', { status: 500 })
  }
}
