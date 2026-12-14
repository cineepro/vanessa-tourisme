// src/components/chat/VanessaAvatar.tsx — Vanessa Tourisme
import { cn } from '@/lib/cn'

/** Portrait de Vanessa, en remplacement de l'initiale « V ». */
export function VanessaAvatar({ className }: { className?: string }) {
  return (
    <img
      src="/brand/vanessa-avatar.png"
      alt=""
      width={256}
      height={256}
      className={cn('h-10 w-10 shrink-0 rounded-full bg-primary-100 object-cover', className)}
    />
  )
}
