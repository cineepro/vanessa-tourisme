// src/components/layout/Logo.tsx — Vanessa Tourisme
import { Link } from 'react-router-dom'

import { ROUTES, APP_NAME } from '@/config/constants'
import { cn } from '@/lib/cn'

export function Logo({ className, light = false }: { className?: string; light?: boolean }) {
  return (
    <Link
      to={ROUTES.home}
      aria-label={`${APP_NAME} - accueil`}
      className={cn('inline-flex items-center gap-2.5', className)}
    >
      {/* Sur fond sombre, la silhouette noire a besoin d'une pastille blanche */}
      <img
        src="/brand/vanessa-mark.png"
        alt=""
        width={171}
        height={192}
        className={cn('h-12 w-auto', light && 'h-14 rounded-xl bg-white p-1.5')}
      />
      <span className="flex flex-col gap-1">
        <img
          src={light ? '/brand/vanessa-wordmark-white.png' : '/brand/vanessa-wordmark.png'}
          alt=""
          className="h-4 w-auto self-start"
        />
        <span
          className={cn(
            'font-display text-[0.7rem] font-bold uppercase leading-none tracking-[0.3em]',
            light ? 'text-accent-300' : 'text-primary-700',
          )}
        >
          Tourisme
        </span>
      </span>
    </Link>
  )
}