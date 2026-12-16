// src/pages/account/CreditsPage.tsx — Vanessa Tourisme
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Sparkles } from 'lucide-react'

import { Button, buttonClasses } from '@/components/ui/Button'
import { Skeleton } from '@/components/ui/Skeleton'
import { ROUTES } from '@/config/constants'
import { useAsync } from '@/hooks/useAsync'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { cn } from '@/lib/cn'
import { formatPrice } from '@/lib/format'
import { getErrorMessage } from '@/lib/appwrite'
import { getWallet } from '@/services/credits.service'
import { listMyOrders, startCheckout } from '@/services/payments.service'
import { toast } from '@/store/ui.store'

export default function CreditsPage() {
  useDocumentTitle('Mes crédits Vanessa')
  const data = useAsync(() => getWallet(), [])
  const wallet = data.data?.wallet
  const plans = data.data?.plans ?? []
  const orders = useAsync(() => listMyOrders(), [])
  const [buying, setBuying] = useState<string | null>(null)

  const buy = async (planId: string) => {
    setBuying(planId)
    try {
      await startCheckout({ kind: 'plan', planId }) // quitte le site pour FedaPay
    } catch (err) {
      toast.error('Paiement impossible', getErrorMessage(err))
      setBuying(null)
    }
  }

  return (
    <div className="container-page max-w-3xl py-8 sm:py-12">
      <h1 className="text-3xl font-bold text-sable-900 sm:text-4xl">Mes crédits Vanessa</h1>
      <p className="mt-2 text-sable-600">Vanessa vous guide avant et pendant votre séjour. Chaque échange consomme une petite partie de vos crédits.</p>

      <section className="mt-6 rounded-3xl border border-sable-200 bg-white p-6 shadow-card">
        {data.isLoading && !wallet ? (
          <Skeleton className="h-16 rounded-2xl" />
        ) : data.error ? (
          <div>
            <p className="text-sm text-danger-700">{data.error}</p>
            <Button className="mt-3" variant="outline" onClick={data.reload}>Réessayer</Button>
          </div>
        ) : wallet ? (
          <>
            <div className="flex items-end justify-between">
              <p className="text-sm font-medium text-sable-700">Crédits restants</p>
              <p className="font-display text-3xl font-bold text-sable-900">{wallet.percent} %</p>
            </div>
            <div className="mt-3 h-3 overflow-hidden rounded-full bg-sable-200" role="progressbar" aria-valuenow={wallet.percent} aria-valuemin={0} aria-valuemax={100}>
              <div className={cn('h-full rounded-full', wallet.empty ? 'bg-danger-600' : wallet.low ? 'bg-amber-500' : 'bg-primary-600')} style={{ width: `${wallet.percent}%` }} />
            </div>
            {wallet.empty && <p className="mt-3 text-sm text-danger-700">Vos crédits sont épuisés. Choisissez une offre pour continuer avec Vanessa.</p>}
            {wallet.low && <p className="mt-3 text-sm text-amber-800">Il vous reste peu de crédits.</p>}
            {wallet.subscription && (
              <p className="mt-3 text-sm text-sable-600">
                {wallet.subscription.planName} actif jusqu’au {new Date(wallet.subscription.endsAt).toLocaleDateString('fr-FR')}.
              </p>
            )}
          </>
        ) : null}
      </section>

      <h2 className="mt-8 font-display text-xl font-bold text-sable-900">Recharger</h2>
      <div className="mt-3 grid gap-4 sm:grid-cols-2">
        {plans.map((p) => (
          <article key={p.id} className="flex flex-col rounded-3xl border border-sable-200 bg-white p-5 shadow-card">
            <p className="text-xs font-semibold uppercase tracking-wide text-primary-700">{p.type === 'monthly' ? 'Abonnement mensuel' : 'Pack'}</p>
            <h3 className="mt-1 font-display text-lg font-bold text-sable-900">{p.name}</h3>
            {p.description && <p className="mt-1 flex-1 text-sm text-sable-600">{p.description}</p>}
            <p className="mt-3 text-2xl font-bold text-sable-900">
              {formatPrice(p.price)}
              {p.type === 'monthly' && <span className="text-sm font-medium text-sable-500"> / mois</span>}
            </p>
            <Button className="mt-3" isLoading={buying === p.id} disabled={buying !== null} onClick={() => void buy(p.id)}>
              {p.type === 'monthly' ? 'S’abonner' : 'Acheter'}
            </Button>
          </article>
        ))}
      </div>

      {orders.data && orders.data.length > 0 && (
        <section className="mt-10">
          <h2 className="font-display text-xl font-bold text-sable-900">Mes paiements</h2>
          <ul className="mt-3 divide-y divide-sable-100 rounded-3xl border border-sable-200 bg-white">
            {orders.data.map((o) => (
              <li key={o.$id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-sm">
                <span>
                  <span className="font-medium text-sable-900">{o.planName ?? 'Paiement'}</span>
                  <span className="block text-xs text-sable-500">Réf. {o.reference} · {new Date(o.paidAt ?? o.$createdAt).toLocaleDateString('fr-FR')}</span>
                </span>
                <span className="text-right">
                  <span className="font-semibold text-sable-900">{formatPrice(o.amount)}</span>
                  <span className={cn('block text-xs', o.status === 'paid' ? 'text-primary-700' : o.status === 'pending' ? 'text-sable-500' : 'text-danger-700')}>
                    {{ paid: 'Payé', pending: 'En attente', failed: 'Échoué', canceled: 'Annulé' }[o.status]}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Link to={ROUTES.chat} className={cn(buttonClasses({ variant: 'outline' }), 'mt-8')}>
        <Sparkles className="h-4 w-4" aria-hidden="true" /> Retour à Vanessa
      </Link>
    </div>
  )
}
