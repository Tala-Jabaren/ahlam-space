import Link from 'next/link'
import { ArrowUpRight } from 'lucide-react'
import { getAdminSession } from '@/components/admin/admin-session'
import SitePhotoEditor from '@/components/admin/site-photo-editor'
import { aboutImageSlots, loadSiteImages } from '@/lib/site-images'

const tabs = [
  { label: 'صور من نحن', href: '/admin/site-images' },
  { label: 'الشريط المتحرّك بالرئيسية', href: '/admin/site-images?view=home' },
] as const

export default async function AdminSiteImagesPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const [{ view }, supabase] = await Promise.all([searchParams, getAdminSession()])
  const home = view === 'home'
  const { data: photos, error } = await loadSiteImages(
    supabase, home ? ['home_gallery'] : [...aboutImageSlots.map(slot => slot.placement), 'about_gallery'],
  )

  return <main dir="rtl" lang="ar" className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
    <header className="border-b border-[#617A55]/20 pb-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-serif text-3xl text-[#465d3d]">صور الموقع</h1>
        <Link href={home ? '/' : '/about'} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[#465d3d] underline underline-offset-4">
          {home ? 'عرض الصفحة الرئيسية' : 'عرض صفحة من نحن'} <ArrowUpRight size={16} aria-hidden="true" />
        </Link>
      </div>
      <nav aria-label="أقسام صور الموقع" className="mt-4 flex flex-wrap gap-2">
        {tabs.map((tab, index) => {
          const active = home === (index === 1)
          return <Link key={tab.href} href={tab.href} aria-current={active ? 'page' : undefined} className={`inline-flex min-h-11 items-center rounded-full px-4 text-sm font-semibold ${active ? 'bg-[#53694a] text-white' : 'bg-[#D6E2B6]/40 text-[#465d3d]'}`}>
            {tab.label}
          </Link>
        })}
      </nav>
    </header>

    {error || !photos ? <p role="alert" className="mt-5 rounded-lg bg-[#C7D6E8]/50 p-4">تعذّر تحميل الصور. حدّثي الصفحة للمحاولة مجددًا.</p> : home ? (
      <div className="mt-6">
        <SitePhotoEditor key="home_gallery" placement="home_gallery" title="صور الشريط المتحرّك" photos={photos} />
      </div>
    ) : <div className="mt-6 space-y-6">
      <section aria-labelledby="about-slots" className="space-y-3">
        <h2 id="about-slots" className="text-lg font-semibold text-[#465d3d]">الصور الموجودة في الصفحة</h2>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {aboutImageSlots.map(slot => <SitePhotoEditor key={slot.placement} placement={slot.placement} title={slot.label} fallback={slot.fallback} photos={photos.filter(photo => photo.placement === slot.placement)} />)}
        </div>
      </section>
      <SitePhotoEditor key="about_gallery" placement="about_gallery" title="صور إضافية في صفحة من نحن" photos={photos.filter(photo => photo.placement === 'about_gallery')} />
    </div>}
  </main>
}
