import Link from 'next/link'
import { getMemberSession } from '@/lib/member-session'
import type { Tables } from '@/types/database'
import { getT } from '@/i18n/get-t'
import { I18nProvider } from '@/i18n/i18n-context'
import ClassWeekSections from '@/components/classes/class-week-sections'
import ClassWeekRefresh from '@/components/classes/class-week-refresh'
import MonthlySessionsGrid from '@/components/classes/monthly-session-view'
import type { ClassSession } from '@/components/classes/types'
import { classCardData, loadClassBookings, sessionStart } from '@/lib/class-cards'
import { CLASS_SCHEDULE_ZONE, getScheduleWindow, groupClassWeeks, resolveScheduleWeek, sessionsInWindow } from '@/lib/class-schedule-weeks'
import { PACKAGES_ENABLED } from '@/lib/feature-flags'
import { loadMonthlySessionsView } from '@/lib/monthly-session'
import { loadPackagePurchases, type PackagePurchaseSummary } from '@/lib/package-purchases'
import PackagesGrid from './packages-grid'
import type { PackageCardData } from './package-card'
import ActivePackageCard from './active-package-card'
import MyPackagesPanel from './my-packages-panel'

type ScheduleRow = ClassSession
type ScheduleView = 'sessions' | 'packages' | 'monthly'

export default async function MemberSchedulePage({ searchParams }: {
  searchParams: Promise<{ book?: string; view?: string }>
}) {
  const { book: requestedSessionId, view } = await searchParams
  const activeView: ScheduleView =
    view === 'monthly' ? 'monthly' : PACKAGES_ENABLED && view === 'packages' ? 'packages' : 'sessions'
  const showPackagesView = activeView === 'packages'
  const { t, locale, dir } = await getT()
  const { supabase, user } = await getMemberSession()

  // The Monthly Session tab needs none of the heavy classes/packages data
  // loaded below - same early-return shape as /classes' own view=monthly
  // branch (src/app/(public)/classes/page.tsx), so this stays a single,
  // cheap query pair instead of being tangled into the schedule/packages
  // fetch below.
  if (activeView === 'monthly') {
    const { sessions: monthlySessions, bookings: monthlyBookings } = await loadMonthlySessionsView(supabase, user.id)
    return <I18nProvider locale={locale} dictionary={t}>
      <div dir={dir}>
        <main className="px-4 pb-8 pt-3 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-7xl">
            <ScheduleTabs active="monthly" viewToggleLabel={t.classes.viewToggleLabel} singleSessionLabel={t.classes.singleSessionView} packagesLabel={t.classes.packagesView} />
            <MonthlySessionsGrid sessions={monthlySessions} bookings={monthlyBookings} isAuthenticated={Boolean(user)} />
          </div>
        </main>
      </div>
    </I18nProvider>
  }

  const now = new Date()
  const schedule = getScheduleWindow(now)
  const [
    { data: classes, error: classesError },
    { data: sessions, error: sessionsError },
  ] = await Promise.all([
    // Only needed for package_eligible (and image_url as a bonus) - the
    // session query below already embeds name/category/price for the
    // plain schedule view. Same "select('*') tolerates a column that
    // might not exist yet" reasoning as /classes used before this moved.
    supabase.from('classes').select('*').eq('is_active', true).returns<Tables<'classes'>[]>(),
    supabase.from('class_sessions')
      .select('id, session_date, start_time, end_time, capacity, booked_count, status, location, classes(id, name, description, category, price, image_url)')
      .gte('session_date', schedule.window.start).lt('session_date', schedule.fetchEnd)
      .order('session_date', { ascending: true }).order('start_time', { ascending: true })
      .returns<ScheduleRow[]>(),
  ])
  if (classesError) console.error('Failed to load classes:', classesError.message)
  if (sessionsError) console.error('Failed to load schedule:', sessionsError.message)

  const classesById = new Map((classes ?? []).map(classItem => [classItem.id, classItem]))
  const displayWeek = resolveScheduleWeek(sessions ?? [], schedule)
  const [refreshDate, refreshTime] = displayWeek.refreshAt.split('T')
  const refreshAt = sessionStart(refreshDate, refreshTime, CLASS_SCHEDULE_ZONE)?.toISOString()
  const upcomingSessions = sessionsInWindow(sessions ?? [], displayWeek.window, schedule.localNow)
  const current = await loadClassBookings(supabase, user?.id ?? null, upcomingSessions.map(session => session.id), now, { includePackageInfo: PACKAGES_ENABLED })

  // Computed before `weeks` below (not just the balance bar/packages tab
  // further down) so each session card can also offer "book with package"
  // when she has credit.
  const packageSummary: PackagePurchaseSummary | null =
    PACKAGES_ENABLED && user ? await loadPackagePurchases(supabase, user.id) : null
  const packageCredit = packageSummary?.active
    ? { purchaseId: packageSummary.active.id, remaining: packageSummary.active.sessions_remaining, total: packageSummary.active.sessions_total }
    : null

  const weeks = groupClassWeeks(upcomingSessions, displayWeek.groupingBoundary, session => session.session_date).map(({ kind, sessions }) => ({
    kind,
    sessions: sessions.map(session => {
      const classInfo = session.classes?.id ? classesById.get(session.classes.id) : undefined
      return classCardData(session, locale, {
        now,
        classInfo: classInfo ? { ...classInfo, package_eligible: PACKAGES_ENABLED ? classInfo.package_eligible : undefined } : undefined,
        booking: current.bookings.get(session.id), known: current.known,
        authenticated: Boolean(user), requested: requestedSessionId === session.id,
        packageCredit,
      })
    }),
  }))

  // Packages are only ever fetched when both the flag is on AND this exact
  // view is requested - never on the default/single-session view, and
  // never at all while the flag is off.
  let packages: PackageCardData[] = []
  if (showPackagesView) {
    const { data: packageRows, error: packagesError } = await supabase
      .from('class_packages')
      .select('id, name, description, sessions_count, price, validity_days')
      .eq('is_active', true)
      .order('sort_order', { ascending: true })
    if (packagesError) console.error('Failed to load class packages:', packagesError.message)
    packages = (packageRows ?? []).map(row => ({
      id: row.id,
      name: row.name,
      description: row.description,
      sessionsCount: row.sessions_count,
      price: row.price,
      validityDays: row.validity_days,
    }))
  }

  return <I18nProvider locale={locale} dictionary={t}>
    <div dir={dir}>
      <main className="px-4 pb-8 pt-3 [--class-card-action:#617A55] sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl">
          {packageSummary?.active && (
            <div className="mb-4 flex justify-center">
              <ActivePackageCard purchase={packageSummary.active} locale={locale} t={t} />
            </div>
          )}
          <ScheduleTabs active={activeView} viewToggleLabel={t.classes.viewToggleLabel} singleSessionLabel={t.classes.singleSessionView} packagesLabel={t.classes.packagesView} />

          {showPackagesView ? (
            <>
              {packageSummary && <MyPackagesPanel summary={packageSummary} locale={locale} t={t} />}
              <p className="mb-6 text-[15px] leading-7 text-[#5C574F]">{t.classes.packages.introLine}</p>
              <PackagesGrid
                packages={packages}
                locale={locale}
                emptyLabel={t.classes.packages.empty}
                copy={{
                  sessionsLabel: t.classes.packages.sessionsLabel,
                  perSessionLabel: t.classes.packages.perSessionLabel,
                  savings: t.classes.packages.savings,
                  validity: t.classes.packages.validity,
                  buy: t.classes.packages.buy,
                  perSessionPriceLine: t.classes.packages.perSessionPriceLine,
                  sessionsFreelyChosen: t.classes.packages.sessionsFreelyChosen,
                  validMonthFromConfirm: t.classes.packages.validMonthFromConfirm,
                }}
              />
              <p className="mt-6 text-[14px] leading-6 text-[#5C574F]">{t.classes.packages.footerNote}</p>
            </>
          ) : (
            <div id="sessions-list" className="scroll-mt-20">
              {refreshAt && !sessionsError && <ClassWeekRefresh at={refreshAt} />}
              {sessionsError ? (
                <div className="rounded-lg bg-[#C7D6E8]/55 p-6">{t.memberSchedule.loadError}</div>
              ) : (
                <ClassWeekSections weeks={weeks} labels={t.classes.weekGroups} />
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  </I18nProvider>
}

// Always includes the Monthly Session tab now (unlike the packages tab,
// which stays gated behind PACKAGES_ENABLED) - hardcoded Arabic label, same
// deliberate scope choice as /classes' own MonthlySessionTabs
// (src/app/(public)/classes/page.tsx), not threaded through the i18n
// dictionary.
function ScheduleTabs({
  active, viewToggleLabel, singleSessionLabel, packagesLabel,
}: {
  active: ScheduleView
  viewToggleLabel: string
  singleSessionLabel: string
  packagesLabel: string
}) {
  const tabClass = (isActive: boolean) =>
    `flex min-h-12 items-center justify-center rounded-lg px-4 text-sm font-semibold transition motion-reduce:transition-none ${isActive ? 'bg-[#617A55] text-[#F7F6F0] shadow-sm' : 'hover:bg-[#D6E2B6]/60'}`

  return (
    <nav
      className={`mx-auto mb-5 grid gap-2 rounded-lg bg-[#C7D6E8]/25 p-1.5 sm:max-w-xl ${PACKAGES_ENABLED ? 'grid-cols-3' : 'grid-cols-2'}`}
      aria-label={viewToggleLabel}
    >
      <Link href="/member-schedule" aria-current={active === 'sessions' ? 'page' : undefined} className={tabClass(active === 'sessions')}>
        {singleSessionLabel}
      </Link>
      {PACKAGES_ENABLED && (
        <Link href="/member-schedule?view=packages" aria-current={active === 'packages' ? 'page' : undefined} className={tabClass(active === 'packages')}>
          {packagesLabel}
        </Link>
      )}
      <Link href="/member-schedule?view=monthly" aria-current={active === 'monthly' ? 'page' : undefined} className={tabClass(active === 'monthly')}>
        جلسات شهرية
      </Link>
    </nav>
  )
}
