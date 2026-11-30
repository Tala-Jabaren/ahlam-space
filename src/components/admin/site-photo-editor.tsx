'use client'

import Image from 'next/image'
import { useRouter } from 'next/navigation'
import { useId, useState, type FormEvent } from 'react'
import { ImagePlus, Pencil, Trash2 } from 'lucide-react'
import { MAX_PRODUCT_IMAGE_BYTES, PRODUCT_IMAGE_TYPES } from '@/components/admin/product-input'
import { publicUrlFor, UploadError, uploadFileDirect } from '@/lib/admin-upload'
import type { SiteImage, SiteImagePlacement } from '@/lib/site-images'
import { createClient } from '@/lib/supabase/client'

const actionStyle = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 text-sm font-semibold disabled:opacity-50'
const primaryStyle = `${actionStyle} bg-[#53694a] text-white hover:bg-[#465d3d]`

export default function SitePhotoEditor({ placement, title, photos, fallback }: {
  placement: SiteImagePlacement
  title: string
  photos: SiteImage[]
  fallback?: string
}) {
  const router = useRouter()
  const titleId = useId()
  const gallery = placement === 'about_gallery' || placement === 'home_gallery'
  const [editingId, setEditingId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ error: boolean; text: string }>()
  const current = gallery ? photos.find(photo => photo.id === editingId) : photos[0]
  const preview = current?.photo_url ?? fallback

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    const files = fields.getAll('photos').filter((value): value is File => value instanceof File && value.size > 0)
    const caption = String(fields.get('caption') ?? '').trim() || null
    if (files.length === 0 && (!gallery || !current)) {
      setMessage({ error: true, text: 'اختاري صورة أولًا.' })
      return
    }
    if (files.some(file => file.size > MAX_PRODUCT_IMAGE_BYTES)) {
      setMessage({ error: true, text: 'حجم كل صورة يجب ألا يتجاوز 5 ميغابايت.' })
      return
    }

    setBusy(true)
    setMessage(undefined)
    try {
      const supabase = createClient()
      const links: string[] = []
      for (const file of files) {
        const upload = await uploadFileDirect('/admin/site-images/upload', { upload_id: crypto.randomUUID() }, file, 'site-image-upload')
        links.push(publicUrlFor(upload.bucket, upload.path))
      }
      if (current) {
        const { error } = await supabase.from('site_images')
          .update({ photo_url: links[0] ?? current.photo_url, caption })
          .eq('id', current.id)
          .select('id').single()
        if (error) throw error
      } else {
        const nextOrder = photos.reduce((max, photo) => Math.max(max, photo.display_order + 1), 0)
        const { error } = await supabase.from('site_images').insert(links.map((photo_url, index) => ({
          placement, photo_url, caption, display_order: nextOrder + index,
        })))
        if (error) throw error
      }
      form.reset()
      setEditingId(null)
      setMessage({ error: false, text: files.length > 1 ? 'تم حفظ الصور.' : 'تم حفظ الصورة.' })
      router.refresh()
    } catch (error) {
      setMessage({ error: true, text: (error instanceof UploadError && error.serverMessage) || 'تعذّر حفظ الصور. حاولي مجددًا.' })
    } finally {
      setBusy(false)
    }
  }

  async function remove(photo: SiteImage) {
    if (!window.confirm('هل تريدين حذف هذه الصورة من المعرض؟')) return
    setBusy(true)
    setMessage(undefined)
    try {
      const { error } = await createClient().from('site_images').delete().eq('id', photo.id).select('id').single()
      if (error) throw error
      if (photo.id === editingId) setEditingId(null)
      setMessage({ error: false, text: 'تم حذف الصورة من المعرض.' })
      router.refresh()
    } catch {
      setMessage({ error: true, text: 'تعذّر حذف الصورة. حاولي مجددًا.' })
    } finally {
      setBusy(false)
    }
  }

  return <section aria-labelledby={titleId} className="min-w-0 rounded-2xl border border-[#617A55]/20 bg-white p-4 sm:p-5">
    <h3 id={titleId} className="mb-4 font-semibold text-[#465d3d]">{title}</h3>
    {preview && <div className={`relative mb-4 aspect-[4/3] overflow-hidden rounded-xl bg-[#F6F5EE] ${gallery ? 'w-32' : ''}`}>
      <Image src={preview} alt="" fill sizes="(min-width: 768px) 340px, calc(100vw - 70px)" className="object-cover" />
    </div>}
    <form key={editingId ?? placement} onSubmit={save}>
      <fieldset disabled={busy} className="space-y-3">
        {gallery && current && <p className="font-semibold text-[#465d3d]">تعديل الصورة المختارة</p>}
        <label className="block text-sm font-medium text-[#465d3d]">
          {current || !gallery ? 'اختاري صورة بديلة' : 'اختاري صورًا من جهازك'}
          <input type="file" name="photos" accept={PRODUCT_IMAGE_TYPES.join(',')} multiple={gallery && !current} required={!gallery || !current}
            className="mt-1 block w-full min-w-0 rounded-xl border border-[#617A55]/25 p-2 text-sm file:me-2 file:rounded-lg file:border-0 file:bg-[#D6E2B6]/50 file:px-2 file:py-1 file:text-[#34472B]" />
        </label>
        <p className="text-xs text-[#465d3d]">JPG أو PNG أو WebP، حتى 5 ميغابايت للصورة.</p>
        {gallery && <label className="block text-sm font-medium text-[#465d3d]">
          وصف الصورة (اختياري)
          <input name="caption" defaultValue={current?.caption ?? ''} maxLength={200}
            className="mt-1 block w-full rounded-xl border border-[#617A55]/25 px-3 py-2" />
        </label>}
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={busy} className={primaryStyle}>
            <ImagePlus size={17} aria-hidden="true" />
            {busy ? 'جارٍ الحفظ…' : current || !gallery ? 'حفظ التغيير' : 'إضافة للمعرض'}
          </button>
          {gallery && current && <button type="button" className={`${actionStyle} text-[#465d3d]`} onClick={() => setEditingId(null)}>إلغاء</button>}
        </div>
      </fieldset>
    </form>
    {message && <p role={message.error ? 'alert' : 'status'} className={`mt-3 text-sm ${message.error ? 'text-red-700' : 'text-[#465d3d]'}`}>{message.text}</p>}
    {gallery && (photos.length ? <ul className="mt-5 grid grid-cols-1 gap-3 min-[390px]:grid-cols-2 lg:grid-cols-3">
      {photos.map((photo, index) => <li key={photo.id} className="min-w-0 overflow-hidden rounded-xl border border-[#617A55]/20">
        <div className="relative aspect-[4/3] bg-[#F6F5EE]">
          <Image src={photo.photo_url} alt="" fill sizes="(min-width: 1024px) 280px, (min-width: 390px) 45vw, 85vw" className="object-cover" />
        </div>
        {photo.caption && <p className="break-words px-3 pt-2 text-sm">{photo.caption}</p>}
        <div className="flex flex-wrap gap-1 p-1.5">
          <button type="button" disabled={busy} aria-label={`تعديل الصورة ${index + 1}`} aria-pressed={editingId === photo.id}
            className={`${actionStyle} text-[#465d3d] aria-pressed:bg-[#D6E2B6]/50`}
            onClick={() => { setEditingId(photo.id); setMessage(undefined); document.getElementById(titleId)?.scrollIntoView({ block: 'nearest' }) }}>
            <Pencil size={16} aria-hidden="true" /> تعديل
          </button>
          <button type="button" disabled={busy} aria-label={`حذف الصورة ${index + 1}`} className={`${actionStyle} text-red-700`} onClick={() => remove(photo)}>
            <Trash2 size={16} aria-hidden="true" /> حذف
          </button>
        </div>
      </li>)}
    </ul> : <p className="mt-5 text-sm text-[#465d3d]">لا توجد صور في هذا المعرض بعد.</p>)}
  </section>
}
