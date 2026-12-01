'use client'

import { useRouter } from 'next/navigation'
import { LogOut } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { useCart } from '@/lib/cart/cart-context'

const buttonStyles = {
  default: 'inline-flex min-h-11 items-center justify-center rounded-full border border-[#617A55]/30 px-7 py-3 text-sm font-semibold text-[#617A55] transition hover:bg-[#D6E2B6]/70',
  sidebar: 'flex min-h-12 w-full items-center gap-4 rounded-lg px-4 text-right font-medium text-[#617A55] transition hover:bg-[#C7D6E8]/60',
  mobile: 'inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-full border border-[#617A55]/25 px-2.5 text-xs font-semibold text-[#465d3d] hover:bg-[#D6E2B6]/50 focus-visible:outline-2 focus-visible:outline-offset-2 sm:px-3 md:hidden',
}

export default function LogoutButton({
  variant = 'default',
}: {
  variant?: keyof typeof buttonStyles
}) {
  const router = useRouter()
  const { clearCart } = useCart()

  async function handleLogout() {
    const supabase = createClient()
    clearCart()
    await supabase.auth.signOut()
    router.push('/login')
    router.refresh()
  }

  return (
    <button
      className={buttonStyles[variant]}
      aria-label={variant === 'mobile' ? 'تسجيل الخروج' : undefined}
      type="button"
      onClick={handleLogout}
    >
      {variant === 'sidebar' && (
        <span aria-hidden="true" className="grid size-7 place-items-center">
          <LogOut className="size-6" strokeWidth={1.5} />
        </span>
      )}
      {variant === 'mobile' && <LogOut aria-hidden="true" size={16} />}
      {{ default: 'Log out', sidebar: 'تسجيل الخروج', mobile: 'خروج' }[variant]}
    </button>
  )
}
