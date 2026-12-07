import { getT } from '@/i18n/get-t'
import { formatPreferredSlot } from '@/lib/private-session-preferences'

export type MemberSessionRequest = {
  id: string
  session_type: string
  status: string
  created_at: string
  preferred_slots: string[]
}

export default async function PrivateSessionHistory({ requests, failed }: { requests: MemberSessionRequest[]; failed: boolean }) {
  const { t, dir, locale } = await getT()
  const copy = t.privateSessions.history
  const statuses: Readonly<Record<string, string>> = copy.status
  const submittedDate = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'Asia/Jerusalem' })

  return <section id="session-history" aria-labelledby="session-history-heading" dir={dir} className="mx-auto max-w-7xl scroll-mt-24 px-5 pb-16 sm:px-8 lg:px-10">
    <h2 id="session-history-heading" className="border-t border-[#617A55]/20 pt-8 font-serif text-3xl text-[#25311f]">{copy.heading}</h2>
    {failed ? (
      <p role="alert" className="mt-4 rounded-xl border border-[#617A55]/15 bg-white px-4 py-5 text-sm">{copy.error}</p>
    ) : requests.length === 0 ? (
      <p className="mt-4 rounded-xl border border-[#617A55]/15 bg-white px-4 py-5 text-sm">{copy.empty}</p>
    ) : (
      <ul className="mt-4 grid gap-4 lg:grid-cols-2">
        {requests.map(request => <li key={request.id} className="min-w-0 rounded-2xl border border-[#617A55]/15 bg-white p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h3 className="min-w-0 break-words text-lg font-semibold text-[#25311f]">{request.session_type}</h3>
            <span className="rounded-full bg-[#D6E2B6]/60 px-3 py-1 text-xs font-semibold text-[#465d3d]">{statuses[request.status] ?? copy.unknownStatus}</span>
          </div>
          <p className="mt-2 text-sm text-[#465d3d]">{copy.sentOn} <time dateTime={request.created_at}>{submittedDate.format(new Date(request.created_at))}</time></p>
          {request.preferred_slots.length > 0 && <div className="mt-4 rounded-xl bg-[#F7F6F0] p-3 text-sm text-[#465d3d]">
            <p className="font-semibold">{copy.proposedTimes}</p>
            <ul className="mt-1 grid gap-1">
              {request.preferred_slots.map((slot, index) => {
                const label = formatPreferredSlot(slot, locale)
                return label && <li key={`${slot}-${index}`}><time dateTime={slot}>{label}</time></li>
              })}
            </ul>
          </div>}
        </li>)}
      </ul>
    )}
  </section>
}
