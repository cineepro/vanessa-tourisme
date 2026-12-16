// src/pages/account/MyGuideBookingsPage.tsx — Vanessa Tourisme
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { UserRound } from 'lucide-react'

import { Button, buttonClasses } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { EmptyState } from '@/components/ui/EmptyState'
import { Skeleton } from '@/components/ui/Skeleton'
import { GUIDE_BOOKING_STATUS_META, ROUTES } from '@/config/constants'
import { useAsync } from '@/hooks/useAsync'
import { useAuth } from '@/hooks/useAuth'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { cn } from '@/lib/cn'
import { getErrorMessage } from '@/lib/appwrite'
import { formatPrice, formatVisitDate, toDateKey } from '@/lib/format'
import { cancelGuideBooking, listMyGuideBookings, payGuideBooking } from '@/services/guide-bookings.service'
import { toast } from '@/store/ui.store'
import type { GuideBooking } from '@/types'

const HOLD_MS = 30 * 60 * 1000

export default function MyGuideBookingsPage() {
  useDocumentTitle('Mes agents')
  const { user } = useAuth()
  const list = useAsync(() => listMyGuideBookings(user!.id), [user?.id], { enabled: Boolean(user) })

  const [target, setTarget] = useState<GuideBooking | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const today = toDateKey(new Date())

  const pay = async (booking: GuideBooking) => {
    setBusyId(booking.$id)
    try {
      await payGuideBooking(booking.$id)
      toast.success('Réservation confirmée')
      list.reload()
    } catch (err) {
      toast.error('Paiement impossible', getErrorMessage(err))
    } finally {
      setBusyId(null)
    }
  }

  const cancel = async () => {
    if (!target) return
    setBusyId(target.$id)
    try {
      await cancelGuideBooking(target.$id)
      toast.success('Réservation annulée')
      setTarget(null)
      list.reload()
    } catch (err) {
      toast.error('Annulation impossible', getErrorMessage(err))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="container-page max-w-3xl py-8 sm:py-12">
      <h1 className="text-3xl font-bold text-sable-900 sm:text-4xl">Mes agents</h1>

      <div className="mt-6 space-y-4">
        {list.isLoading && !list.data ? (
          [0, 1].map((i) => <Skeleton key={i} className="h-36 rounded-3xl" />)
        ) : list.error ? (
          <EmptyState title="Impossible de charger vos réservations" description={list.error} action={<Button variant="outline" onClick={list.reload}>Réessayer</Button>} />
        ) : !list.data || list.data.length === 0 ? (
          <EmptyState
            icon={<UserRound className="h-6 w-6" aria-hidden="true" />}
            title="Aucun agent réservé"
            description="Un agent vous accompagne à la journée pendant votre séjour."
            action={<Link to={ROUTES.guides} className={buttonClasses()}>Voir les agents</Link>}
          />
        ) : (
          list.data.map((b) => {
            const meta = GUIDE_BOOKING_STATUS_META[b.status]
            const holdActive = b.status === 'pending_payment' && Date.now() - new Date(b.$createdAt).getTime() < HOLD_MS
            const canCancel = b.status === 'pending_payment' || (b.status === 'paid' && b.startDate.slice(0, 10) > today)
            return (
              <article key={b.$id} className="rounded-3xl border border-sable-200 bg-white p-5 shadow-card">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="font-display text-lg font-bold text-sable-900">{b.guideName}</h2>
                    <p className="text-sm text-sable-600">{b.siteName}</p>
                  </div>
                  <span className={cn('rounded-full px-3 py-1 text-xs font-semibold', meta.className)}>{meta.label}</span>
                </div>
                <p className="mt-3 text-sm text-sable-700">
                  {b.days} jour{b.days > 1 ? 's' : ''} ·{' '}
                  {b.days === 1 ? formatVisitDate(b.startDate) : `du ${formatVisitDate(b.startDate)} au ${formatVisitDate(b.endDate)}`}
                </p>
                <p className="mt-1 text-sm text-sable-500">Réf. {b.reference} · {formatPrice(b.totalAmount, b.currency)}</p>
                {b.paymentStatus === 'refund_due' && <p className="mt-2 text-sm text-accent-800">Remboursement en cours de traitement.</p>}
                {b.paymentStatus === 'refunded' && <p className="mt-2 text-sm text-sable-600">Remboursée.</p>}

                <div className="mt-4 flex flex-wrap gap-2">
                  {holdActive && (
                    <Button size="sm" isLoading={busyId === b.$id} onClick={() => void pay(b)}>
                      Payer {formatPrice(b.totalAmount, b.currency)}
                    </Button>
                  )}
                  {canCancel && (
                    <Button size="sm" variant="ghost" onClick={() => setTarget(b)}>
                      Annuler
                    </Button>
                  )}
                </div>
              </article>
            )
          })
        )}
      </div>

      <ConfirmDialog
        open={target !== null}
        title="Annuler cette réservation ?"
        description={target?.paymentStatus === 'paid' ? 'Vous serez remboursé.' : undefined}
        confirmLabel="Annuler la réservation"
        danger
        isLoading={busyId !== null}
        onConfirm={() => void cancel()}
        onClose={() => setTarget(null)}
      />
    </div>
  )
}
