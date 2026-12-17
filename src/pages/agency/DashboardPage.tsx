// src/pages/agency/DashboardPage.tsx — Vanessa Tourisme (console superadmin)
import { Link } from 'react-router-dom'
import { CalendarCheck, Compass, MessageSquareQuote, Users, Wallet, type LucideIcon } from 'lucide-react'

import { AdminHeader } from '@/components/agency/AdminHeader'
import { EmptyState } from '@/components/ui/EmptyState'
import { Skeleton } from '@/components/ui/Skeleton'
import { GUIDE_BOOKING_STATUS_META, ROUTES } from '@/config/constants'
import { COLLECTIONS } from '@/config/appwrite-ids'
import { useAsync } from '@/hooks/useAsync'
import { Query, listDocuments } from '@/lib/appwrite'
import { cn } from '@/lib/cn'
import { formatPrice, formatVisitDate, toDateKey } from '@/lib/format'
import { listAgencyReviews } from '@/services/reviews.service'
import { listAllGuideBookings } from '@/services/guide-bookings.service'
import type { BaseDoc } from '@/types'
import { useAgency } from './AgencyContext'

interface StatCardProps {
  icon: LucideIcon
  label: string
  value: string | number
  to?: string
  highlight?: boolean
}

function StatCard({ icon: Icon, label, value, to, highlight }: StatCardProps) {
  const content = (
    <div className={cn('h-full rounded-3xl border p-5 shadow-card transition-shadow', to && 'hover:shadow-lift', highlight ? 'border-accent-300 bg-accent-50' : 'border-sable-200 bg-white')}>
      <span className={cn('flex h-10 w-10 items-center justify-center rounded-2xl', highlight ? 'bg-accent-400 text-sable-900' : 'bg-primary-100 text-primary-700')}>
        <Icon className="h-5 w-5" aria-hidden="true" />
      </span>
      <p className="mt-3 font-display text-3xl font-extrabold text-sable-900">{value}</p>
      <p className="text-sm text-sable-600">{label}</p>
    </div>
  )
  return to ? <Link to={to}>{content}</Link> : content
}

export default function DashboardPage() {
  const { agency } = useAgency()
  const stats = useAsync(async () => {
    const today = toDateKey(new Date())
    const in14 = toDateKey(new Date(Date.now() + 14 * 86_400_000))
    const monthStart = today.slice(0, 8) + '01'
    const [bookings, reviews, sites, guides] = await Promise.all([
      listAllGuideBookings(),
      listAgencyReviews(agency.$id, 'pending', 1),
      listDocuments<BaseDoc>(COLLECTIONS.sites, [Query.limit(1)]),
      listDocuments<BaseDoc>(COLLECTIONS.guides, [Query.limit(1)]),
    ])
    const paid = bookings.filter((b) => b.status === 'paid')
    return {
      upcoming: paid.filter((b) => b.startDate.slice(0, 10) <= in14 && b.endDate.slice(0, 10) >= today).sort((a, b) => a.startDate.localeCompare(b.startDate)).slice(0, 6),
      toPayAgents: bookings.filter((b) => b.status === 'completed' && b.payoutStatus === 'due').reduce((s, b) => s + b.totalAmount, 0),
      toRefund: bookings.filter((b) => b.paymentStatus === 'refund_due').reduce((s, b) => s + b.totalAmount, 0),
      monthRevenue: bookings.filter((b) => b.paymentStatus === 'paid' && (b.paidAt ?? '').slice(0, 10) >= monthStart).reduce((s, b) => s + b.totalAmount, 0),
      pendingReviews: reviews.total,
      sites: sites.total,
      guides: guides.total,
    }
  }, [agency.$id])
  const data = stats.data

  return (
    <div>
      <AdminHeader title="Tableau de bord" description="L’essentiel de l’activité de la plateforme." />

      {stats.isLoading && !data ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-hidden="true">
          {Array.from({ length: 6 }, (_, index) => (
            <Skeleton key={index} className="h-32 rounded-3xl" />
          ))}
        </div>
      ) : stats.error || !data ? (
        <EmptyState title="Impossible de charger les statistiques" description={stats.error ?? undefined} />
      ) : (
        <div className="space-y-8">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard icon={Wallet} label="Encaissé ce mois (agents)" value={formatPrice(data.monthRevenue)} to={`${ROUTES.agency}/paiements`} />
            <StatCard icon={Wallet} label="À reverser aux agents" value={formatPrice(data.toPayAgents)} to={`${ROUTES.agency}/agents-reservations`} highlight={data.toPayAgents > 0} />
            <StatCard icon={Wallet} label="À rembourser" value={formatPrice(data.toRefund)} to={`${ROUTES.agency}/agents-reservations`} highlight={data.toRefund > 0} />
            <StatCard icon={MessageSquareQuote} label="Avis à modérer" value={data.pendingReviews} to={`${ROUTES.agency}/avis`} highlight={data.pendingReviews > 0} />
            <StatCard icon={Compass} label="Sites" value={data.sites} to={`${ROUTES.agency}/sites`} />
            <StatCard icon={Users} label="Agents de visite" value={data.guides} to={`${ROUTES.agency}/guides`} />
          </div>

          <section aria-labelledby="upcoming-title">
            <h3 id="upcoming-title" className="mb-3 font-display text-lg font-bold text-sable-900">
              Missions d’agents des 14 prochains jours
            </h3>
            {data.upcoming.length === 0 ? (
              <p className="rounded-2xl bg-sable-100 px-4 py-4 text-sm text-sable-600">Aucune mission confirmée dans les 14 prochains jours.</p>
            ) : (
              <ul className="divide-y divide-sable-200 overflow-hidden rounded-3xl border border-sable-200 bg-white">
                {data.upcoming.map((b) => (
                  <li key={b.$id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                    <div className="min-w-0">
                      <p className="font-semibold text-sable-900">{b.guideName} · {b.siteName}</p>
                      <p className="text-sm text-sable-600">
                        <CalendarCheck className="mr-1 inline h-4 w-4" aria-hidden="true" />
                        {formatVisitDate(b.startDate, 'full')} · {b.days} jour{b.days > 1 ? 's' : ''} · {b.contactName}
                      </p>
                    </div>
                    <span className={cn('rounded-full px-3 py-1 text-xs font-semibold', GUIDE_BOOKING_STATUS_META[b.status].className)}>
                      {GUIDE_BOOKING_STATUS_META[b.status].label}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
