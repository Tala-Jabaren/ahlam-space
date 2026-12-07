import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { loginHref } from '@/lib/login-redirect'
import { defaultPrivateSessionServices, type PrivateSessionService } from '@/lib/private-session-services'
import PrivateSessionsClient from './private-sessions-client'
import PrivateSessionHistory, { type MemberSessionRequest } from './private-session-history'

// Shared by the public /private-sessions route and the member
// /member/private-sessions one (bookingInDialog distinguishes them) -
// requires an account either way; on the member route the layout above
// already guarantees a user, so this never actually fires there.
export default async function PrivateSessionsContent({ bookingInDialog = false }: { bookingInDialog?: boolean }) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect(loginHref('/private-sessions'))
  const [{ data, error }, history] = await Promise.all([
    supabase.from('private_session_services').select('*').order('id').returns<PrivateSessionService[]>(),
    bookingInDialog
      ? supabase.from('session_requests')
        .select('id, session_type, status, created_at, preferred_slots')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .returns<MemberSessionRequest[]>()
      : null,
  ])

  return <>
    <PrivateSessionsClient catalog={error ? defaultPrivateSessionServices : data ?? []} bookingInDialog={bookingInDialog} />
    {history && <PrivateSessionHistory requests={history.data ?? []} failed={Boolean(history.error)} />}
  </>
}
