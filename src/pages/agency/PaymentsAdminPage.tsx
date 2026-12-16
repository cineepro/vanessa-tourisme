// src/pages/agency/PaymentsAdminPage.tsx — Vanessa Tourisme (superadmin)
import { AdminHeader } from '@/components/agency/AdminHeader'
import { Button } from '@/components/ui/Button'
import { Skeleton } from '@/components/ui/Skeleton'
import { useAsync } from '@/hooks/useAsync'
import { formatPrice } from '@/lib/format'
import { adminListOrders } from '@/services/payments.service'

const LABEL = { paid: 'Payé', pending: 'En attente', failed: 'Échoué', canceled: 'Annulé' } as const

export default function PaymentsAdminPage() {
  const list = useAsync(() => adminListOrders(), [])
  const total = (list.data ?? []).filter((o) => o.status === 'paid').reduce((s, o) => s + o.amount, 0)

  return (
    <div>
      <AdminHeader
        title="Paiements"
        description="Les 100 derniers paiements FedaPay. Un paiement « Échoué » avec un montant différent doit être vérifié dans FedaPay."
        action={<Button variant="outline" onClick={list.reload}>Actualiser</Button>}
      />
      <p className="mb-4 text-sm text-sable-600">Total encaissé sur cette liste : <strong>{formatPrice(total)}</strong></p>
      {list.isLoading && !list.data ? (
        <Skeleton className="h-40 rounded-2xl" />
      ) : list.error ? (
        <p className="text-sm text-danger-700">{list.error}</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-sable-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-sable-50 text-xs uppercase text-sable-500">
              <tr><th className="px-4 py-2">Date</th><th className="px-4 py-2">Référence</th><th className="px-4 py-2">Objet</th><th className="px-4 py-2 text-right">Montant</th><th className="px-4 py-2">Statut</th><th className="px-4 py-2">Note</th></tr>
            </thead>
            <tbody className="divide-y divide-sable-100">
              {(list.data ?? []).map((o) => (
                <tr key={o.$id}>
                  <td className="px-4 py-2 whitespace-nowrap">{new Date(o.paidAt ?? o.$createdAt).toLocaleString('fr-FR')}</td>
                  <td className="px-4 py-2 font-mono text-xs">{o.reference}</td>
                  <td className="px-4 py-2">{o.planName ?? o.kind}</td>
                  <td className="px-4 py-2 text-right font-semibold">{formatPrice(o.amount)}</td>
                  <td className="px-4 py-2">{LABEL[o.status]}</td>
                  <td className="px-4 py-2 text-xs text-sable-500">{o.note}</td>
                </tr>
              ))}
              {(list.data ?? []).length === 0 && <tr><td colSpan={6} className="px-4 py-6 text-center text-sable-500">Aucun paiement pour l’instant.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
