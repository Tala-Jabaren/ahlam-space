import AdminSectionPage from '@/components/admin/sections/section-page'
import ClassesContent from '@/components/admin/sections/classes-content'
import DomainPayments from '@/components/admin/sections/domain-payments'
import PackagesContent from '@/components/admin/sections/packages-content'
import PackagePayments from '@/components/admin/sections/package-payments'
import MonthlySessionsContent from '@/components/admin/sections/monthly-sessions-content'
import { PACKAGES_ENABLED } from '@/lib/feature-flags'

export default async function AdminClassesPage({ searchParams }: {
  searchParams: Promise<{ tab?: string; classId?: string; new?: string; filter?: string; pfilter?: string; item?: string; date?: string; status?: string; session?: string }>
}) {
  const params = await searchParams
  const tab =
    params.tab === 'payments' || params.tab === 'types' || params.tab === 'monthly'
      ? params.tab
      : params.tab === 'packages' && PACKAGES_ENABLED
        ? 'packages'
        : 'sessions'
  return <AdminSectionPage section="classes" activeTab={tab} itemOpen={Boolean(params.item)}>
    {tab === 'payments' ? (
      <DomainPayments
        kind="booking"
        filter={params.filter}
        selectedId={params.item}
        includePackageInfo={PACKAGES_ENABLED}
      />
    ) : tab === 'packages' ? (
      <div className="grid gap-8">
        <PackagesContent />
        <PackagePayments filter={params.pfilter} selectedId={params.item} />
      </div>
    ) : tab === 'monthly' ? (
      <MonthlySessionsContent filter={params.filter} sessionId={params.session} />
    ) : (
      <ClassesContent searchParams={Promise.resolve(params)} />
    )}
  </AdminSectionPage>
}
