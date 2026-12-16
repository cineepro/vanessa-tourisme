// src/pages/account/PaymentReturnPage.tsx — Vanessa Tourisme
// Retour de FedaPay : on demande au serveur de vérifier le paiement chez FedaPay (jamais crue sur parole).
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { CircleCheck, CircleX, Clock } from 'lucide-react'

import { buttonClasses } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Spinner'
import { ROUTES } from '@/config/constants'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { cn } from '@/lib/cn'
import { getErrorMessage } from '@/lib/appwrite'
import { verifyPayment, type OrderStatus } from '@/services/payments.service'

type View = { state: 'checking' } | { state: 'done'; status: OrderStatus; kind: 'plan' | 'guide' } | { state: 'error'; message: string }

export default function PaymentReturnPage() {
  useDocumentTitle('Paiement')
  const { reference = '' } = useParams()
  const [view, setView] = useState<View>({ state: 'checking' })

  useEffect(() => {
    let cancelled = false
    // Le paiement mobile peut mettre quelques secondes à être confirmé : on revérifie jusqu'à 8 fois
    const run = async () => {
      for (let attempt = 0; attempt < 8 && !cancelled; attempt += 1) {
        try {
          const r = await verifyPayment(reference)
          if (cancelled) return
          if (r.status !== 'pending' || attempt === 7) return setView({ state: 'done', status: r.status, kind: r.kind })
        } catch (err) {
          if (!cancelled) setView({ state: 'error', message: getErrorMessage(err) })
          return
        }
        await new Promise((resolve) => setTimeout(resolve, 3000))
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [reference])

  const done = view.state === 'done' ? view : null
  const next = done?.kind === 'guide' ? { to: ROUTES.myGuides, label: 'Voir mes agents' } : { to: ROUTES.chat, label: 'Retour à Vanessa' }

  return (
    <div className="container-page max-w-md py-16 text-center">
      {view.state === 'checking' && (
        <>
          <Spinner />
          <h1 className="mt-4 text-2xl font-bold text-sable-900">Vérification du paiement…</h1>
          <p className="mt-2 text-sable-600">Ne fermez pas cette page.</p>
        </>
      )}
      {done?.status === 'paid' && (
        <>
          <CircleCheck className="mx-auto h-14 w-14 text-primary-600" aria-hidden="true" />
          <h1 className="mt-4 text-2xl font-bold text-sable-900">Paiement confirmé</h1>
          <p className="mt-2 text-sable-600">{done.kind === 'guide' ? 'Votre agent est réservé.' : 'Vos crédits Vanessa ont été ajoutés.'}</p>
          <p className="mt-1 text-xs text-sable-500">Réf. {reference}</p>
        </>
      )}
      {done?.status === 'pending' && (
        <>
          <Clock className="mx-auto h-14 w-14 text-amber-500" aria-hidden="true" />
          <h1 className="mt-4 text-2xl font-bold text-sable-900">Paiement en attente</h1>
          <p className="mt-2 text-sable-600">Nous n’avons pas encore reçu la confirmation. Si vous avez bien payé, elle arrivera dans quelques minutes : vous serez prévenu, et vos crédits ou votre réservation apparaîtront automatiquement.</p>
          <p className="mt-1 text-xs text-sable-500">Réf. {reference}</p>
        </>
      )}
      {(done?.status === 'canceled' || done?.status === 'failed') && (
        <>
          <CircleX className="mx-auto h-14 w-14 text-danger-600" aria-hidden="true" />
          <h1 className="mt-4 text-2xl font-bold text-sable-900">Paiement non abouti</h1>
          <p className="mt-2 text-sable-600">Aucun montant n’a été pris en compte. Vous pouvez réessayer.</p>
        </>
      )}
      {view.state === 'error' && (
        <>
          <CircleX className="mx-auto h-14 w-14 text-danger-600" aria-hidden="true" />
          <h1 className="mt-4 text-2xl font-bold text-sable-900">Vérification impossible</h1>
          <p className="mt-2 text-sable-600">{view.message}</p>
        </>
      )}
      {view.state !== 'checking' && (
        <Link to={next.to} className={cn(buttonClasses(), 'mt-8')}>
          {view.state === 'done' ? next.label : 'Retour à l’accueil'}
        </Link>
      )}
    </div>
  )
}
