import type { SupabaseClient } from '@supabase/supabase-js'

export const aboutImageSlots = [
  { placement: 'about_portrait', label: 'الصورة الرئيسية لأحلام', fallback: '/images/mainaboutpic.png' },
  { placement: 'about_studio', label: 'صورة قسم أسلوبي', fallback: '/images/secondabourpage.png' },
  { placement: 'about_story', label: 'صورة كارد قصتي', fallback: '/images/story-waterfall.png' },
] as const

export type SiteGallery = 'about_gallery' | 'home_gallery'
export type SiteImagePlacement = (typeof aboutImageSlots)[number]['placement'] | SiteGallery
export type SiteImage = {
  id: string
  placement: SiteImagePlacement
  photo_url: string
  caption: string | null
  display_order: number
}

export function loadSiteImages(supabase: SupabaseClient, placements: readonly SiteImagePlacement[]) {
  return supabase.from('site_images')
    .select('id, placement, photo_url, caption, display_order')
    .in('placement', placements)
    .order('display_order')
    .order('id')
    .returns<SiteImage[]>()
}
