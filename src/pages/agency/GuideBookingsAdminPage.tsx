// src/pages/agency/GuideBookingsAdminPage.tsx — Vanessa Tourisme
import { useMemo, useState } from 'react'

import { AdminHeader } from '@/components/agency/AdminHeader'
import { Button } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/EmptyState'
import { Skeleton } from '@/components/ui/Skeleton'
import { GUIDE_BOOKING_STATUS_META } from '@/config/constants'
import { useAsync } from '@/hooks/useAsync'
import { cn } from '@/lib/cn'
import { getErrorMessage } from '@/lib/appwrite'
import { formatPrice, formatVisitDate, toDateKey, whatsappUrl } from '@/lib/format'
import {
  cancelGuideBooking,
  completeGuideBooking,
  listAllGuideBookings,
  markGuidePaidOut,
  markGuideRefunded,
} from '@/services/guide-bookings.service'
import { toast } from '@/store/ui.store'
import type { GuideBooking } from '@/types'

export default function GuideBookingsAdminPage() {
  const list = useAsync(() => listAllGuideBookings(), [])
  const [busyId, setBusyId] = useState<string | null>(null)
  const today = toDateKey(new Date())

  const run = async (booking: GuideBooking, action: () => Promise<GuideBooking>, done: string) => {
    setBusyId(booking.$id)
    try {
      await action()
      toast.success(done)
      list.reload()
    } catch (err) {
      toast.error('Action impossible', getErrorMessage(err))
    } finally {
      setBusyId(null)
    }
  }

  // Ce que la plateforme doit : aux agents (missions terminées) et aux clients (annulations payées)
  const totals = useMemo(() => {
    const rows = list.data ?? []
    return {
      toAgents: rows.filter((b) => b.payoutStatus === 'due' && b.status === 'completed').reduce((s, b) => s + b.totalAmount, 0),
      toClients: rows.filter((b) => b.paymentStatus === 'refund_due').reduce((s, b) => s + b.totalAmount, 0),
      collected: rows.filter((b) => b.paymentStatus === 'paid').reduce((s, b) => s + b.totalAmount, 0),
    }
  }, [list.data])

  return (
    <div>
      <AdminHeader title="Agents réservés" description="Réservations d’agents à la journée, missions et sommes à reverser." />

      <dl className="mb-6 grid gap-3 sm:grid-cols-3">
        {[
          ['Encaissé (en cours)', totals.collected],
          ['À reverser aux agents', totals.toAgents],
          ['À rembourser aux clients', totals.toClients],
        ].map(([label, value]) => (
          <div key={label as string} className="rounded-3xl border border-sable-200 bg-white p-4 shadow-card">
            <dt className="text-xs font-semibold uppercase tracking-wide text-sable-500">{label}</dt>
            <dd className="mt-1 font-display text-2xl font-extrabold text-sable-900">{formatPrice(value as number)}</dd>
          </div>
        ))}
      </dl>

      {list.isLoading && !list.data ? (
        [0, 1, 2].map((i) => <Skeleton key={i} className="mb-3 h-28 rounded-3xl" />)
      ) : list.error ? (
        <EmptyState title="Impossible de charger les réservations" description={list.error} action={<Button variant="outline" onClick={list.reload}>Réessayer</Button>} />
      ) : !list.data || list.data.length === 0 ? (
        <EmptyState title="Aucune réservation d’agent" description="Elles apparaîtront ici dès qu’un client réservera un agent." />
      ) : (
        <ul className="space-y-3">
          {list.data.map((b) => {
            const meta = GUIDE_BOOKING_STATUS_META[b.status]
            const started = b.startDate.slice(0, 10) <= today
            const busy = busyId === b.$id
            return (
              <li key={b.$id} className="rounded-3xl border border-sable-200 bg-white p-4 shadow-card">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold text-sable-900">
                      {b.guideName} · {b.siteName}
                    </p>
                    <p className="text-sm text-sable-600">
                      {b.days} j · {b.days === 1 ? formatVisitDate(b.startDate) : `${formatVisitDate(b.startDate)} → ${formatVisitDate(b.endDate)}`}
                    </p>
                    <p className="text-sm text-sable-500">
                      {b.reference} · {formatPrice(b.totalAmount, b.currency)} · client : {b.contactName}{' '}
                      <a className="text-primary-700 underline" href={whatsappUrl(b.contactPhone)} target="_blank" rel="noopener noreferrer">
                        {b.contactPhone}
                      </a>
                    </p>
                    {(b.meetingPoint || b.notes) && (
                      <p className="mt-1 text-sm text-sable-600">{[b.meetingPoint, b.notes].filter(Boolean).join(' · ')}</p>
                    )}
                  </div>
                  <span className={cn('rounded-full px-3 py-1 text-xs font-semibold', meta.className)}>{meta.label}</span>
                </div>

                <div className="mt-3 flex flex-wrap gap-2">
                  {b.status === 'paid' && started && (
                    <Button size="sm" isLoading={busy} onClick={() => void run(b, () => completeGuideBooking(b.$id), 'Mission terminée')}>
                      Marquer terminée
                    </Button>
                  )}
                  {b.status === 'completed' && b.payoutStatus === 'due' && (
                    <Button size="sm" isLoading={busy} onClick={() => void run(b, () => markGuidePaidOut(b.$id), 'Agent payé')}>
                      Agent payé
                    </Button>
                  )}
                  {b.paymentStatus === 'refund_due' && (
                    <Button size="sm" variant="accent" isLoading={busy} onClick={() => void run(b, () => markGuideRefunded(b.$id), 'Remboursement noté')}>
                      Client remboursé
                    </Button>
                  )}
                  {(b.status === 'paid' || b.status === 'pending_payment') && (
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(b, () => cancelGuideBooking(b.$id, 'Annulée par la plateforme'), 'Réservation annulée')}>
                      Annuler
                    </Button>
                  )}
                  {b.payoutStatus === 'paid' && <span className="text-sm text-primary-700">Agent payé ✓</span>}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
