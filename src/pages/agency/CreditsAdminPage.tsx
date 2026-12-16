// src/pages/agency/CreditsAdminPage.tsx — Vanessa Tourisme (superadmin)
import { useEffect, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'

import { AdminHeader } from '@/components/agency/AdminHeader'
import { Button } from '@/components/ui/Button'
import { Skeleton } from '@/components/ui/Skeleton'
import { useAsync } from '@/hooks/useAsync'
import { getErrorMessage } from '@/lib/appwrite'
import { formatPrice } from '@/lib/format'
import { adminGetSettings, adminGetStats, adminGrant, adminSaveSettings } from '@/services/credits.service'
import { toast } from '@/store/ui.store'
import type { BillingPlan, BillingSettings } from '@/types'

const field = 'w-full rounded-xl border border-sable-300 bg-white px-3 py-2 text-sm focus:border-primary-600 focus:outline-none focus:ring-2 focus:ring-primary-600/20'
const nf = new Intl.NumberFormat('fr-FR')

function Num({ label, hint, value, onChange, step }: { label: string; hint?: string; value: number; onChange: (n: number) => void; step?: number }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-medium text-sable-800">{label}</span>
      <input type="number" min={0} step={step ?? 1} className={field} value={Number.isFinite(value) ? value : 0} onChange={(e) => onChange(Number(e.target.value))} />
      {hint && <span className="mt-1 block text-xs text-sable-500">{hint}</span>}
    </label>
  )
}

export default function CreditsAdminPage() {
  const loaded = useAsync(() => adminGetSettings(), [])
  const stats = useAsync(() => adminGetStats(), [])
  const [form, setForm] = useState<BillingSettings | null>(null)
  const [saving, setSaving] = useState(false)
  const [grant, setGrant] = useState({ email: '', tokens: 50000, note: '' })
  const [granting, setGranting] = useState(false)

  useEffect(() => {
    if (loaded.data) setForm(loaded.data)
  }, [loaded.data])

  const avg = stats.data?.avgTokensPerMessage || 2500
  const messagesOf = (tokens: number) => Math.floor(tokens / avg)
  const apiCostOf = (tokens: number) => {
    if (!form) return 0
    // On suppose la même répartition entrée/sortie que celle observée (ou 80/20 par défaut)
    const inShare = stats.data && stats.data.tokensIn + stats.data.tokensOut > 0 ? stats.data.tokensIn / (stats.data.tokensIn + stats.data.tokensOut) : 0.8
    return (tokens / 1000) * (inShare * form.apiCostPer1kIn + (1 - inShare) * form.apiCostPer1kOut)
  }

  const patch = (changes: Partial<BillingSettings>) => setForm((f) => (f ? { ...f, ...changes } : f))
  const patchPlan = (i: number, changes: Partial<BillingPlan>) =>
    setForm((f) => (f ? { ...f, plans: f.plans.map((p, k) => (k === i ? { ...p, ...changes } : p)) } : f))
  const addPlan = () =>
    setForm((f) =>
      f ? { ...f, plans: [...f.plans, { id: `offre-${f.plans.length + 1}`, type: 'pack', name: 'Nouvelle offre', description: '', price: 1000, tokens: 50000, days: 0, active: false }] } : f,
    )

  const save = async () => {
    if (!form) return
    setSaving(true)
    try {
      setForm(await adminSaveSettings(form))
      toast.success('Réglages enregistrés')
      stats.reload()
    } catch (err) {
      toast.error('Enregistrement impossible', getErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  const give = async () => {
    setGranting(true)
    try {
      const r = await adminGrant(grant)
      toast.success('Crédits offerts', r.email)
      setGrant((g) => ({ ...g, email: '', note: '' }))
      stats.reload()
    } catch (err) {
      toast.error('Don impossible', getErrorMessage(err))
    } finally {
      setGranting(false)
    }
  }

  return (
    <div className="space-y-8">
      <AdminHeader title="Crédits Vanessa" description="Tarifs, quota offert et coûts. Le client ne voit jamais de nombre de jetons, seulement un pourcentage." />

      <section>
        <h3 className="mb-3 font-display text-lg font-bold text-sable-900">Consommation réelle</h3>
        {stats.isLoading && !stats.data ? (
          <Skeleton className="h-24 rounded-2xl" />
        ) : stats.error ? (
          <p className="text-sm text-danger-700">{stats.error}</p>
        ) : stats.data ? (
          <dl className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {[
              ['Utilisateurs', nf.format(stats.data.users)],
              ['Messages', nf.format(stats.data.messages)],
              ['Jetons / message', nf.format(stats.data.avgTokensPerMessage)],
              ['Coût API total', formatPrice(stats.data.apiCost)],
              ['Coût réel / message', formatPrice(stats.data.costPerMessage, 'XOF')],
              ['Portefeuilles vides', nf.format(stats.data.emptyWallets)],
            ].map(([label, value]) => (
              <div key={label} className="rounded-2xl border border-sable-200 bg-white p-4">
                <dt className="text-xs text-sable-500">{label}</dt>
                <dd className="mt-1 font-display text-xl font-bold text-sable-900">{value}</dd>
              </div>
            ))}
          </dl>
        ) : null}
        <p className="mt-2 text-xs text-sable-500">Le coût est calculé avec les prix API ci-dessous (renseignez-les pour obtenir un chiffre).</p>
      </section>

      {!form ? (
        <Skeleton className="h-64 rounded-2xl" />
      ) : (
        <>
          <section className="rounded-3xl border border-sable-200 bg-white p-5">
            <h3 className="mb-4 font-display text-lg font-bold text-sable-900">Règles générales</h3>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Num label="Quota offert au premier usage (jetons)" value={form.freeTokens} onChange={(n) => patch({ freeTokens: n })} hint={`≈ ${messagesOf(form.freeTokens)} messages`} />
              <Num label="Minimum pour envoyer un message (jetons)" value={form.minTokensPerMessage} onChange={(n) => patch({ minTokensPerMessage: n })} />
              <Num label="Coût API entrée (FCFA / 1000 jetons)" step={0.01} value={form.apiCostPer1kIn} onChange={(n) => patch({ apiCostPer1kIn: n })} />
              <Num label="Coût API sortie (FCFA / 1000 jetons)" step={0.01} value={form.apiCostPer1kOut} onChange={(n) => patch({ apiCostPer1kOut: n })} />
            </div>
          </section>

          <section className="rounded-3xl border border-sable-200 bg-white p-5">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-sable-900">Offres (packs et abonnement)</h3>
              <Button size="sm" variant="outline" onClick={addPlan} disabled={form.plans.length >= 12}>
                <Plus className="h-4 w-4" aria-hidden="true" /> Ajouter
              </Button>
            </div>
            <div className="space-y-4">
              {form.plans.map((p, i) => {
                const cost = apiCostOf(p.tokens)
                const margin = p.price - cost
                return (
                  <div key={i} className="rounded-2xl border border-sable-200 p-4">
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
                      <label className="block text-sm lg:col-span-2">
                        <span className="mb-1 block font-medium text-sable-800">Nom</span>
                        <input className={field} value={p.name} maxLength={60} onChange={(e) => patchPlan(i, { name: e.target.value })} />
                      </label>
                      <label className="block text-sm">
                        <span className="mb-1 block font-medium text-sable-800">Type</span>
                        <select className={field} value={p.type} onChange={(e) => patchPlan(i, { type: e.target.value as BillingPlan['type'], days: e.target.value === 'monthly' ? 30 : 0 })}>
                          <option value="pack">Pack</option>
                          <option value="monthly">Abonnement</option>
                        </select>
                      </label>
                      <Num label="Prix (FCFA)" value={p.price} onChange={(n) => patchPlan(i, { price: n })} />
                      <Num label="Jetons" value={p.tokens} onChange={(n) => patchPlan(i, { tokens: n })} hint={`≈ ${messagesOf(p.tokens)} messages`} />
                      {p.type === 'monthly' ? <Num label="Durée (jours)" value={p.days} onChange={(n) => patchPlan(i, { days: n })} /> : <div />}
                    </div>
                    <label className="mt-3 block text-sm">
                      <span className="mb-1 block font-medium text-sable-800">Description (visible par le client)</span>
                      <input className={field} value={p.description} maxLength={140} onChange={(e) => patchPlan(i, { description: e.target.value })} />
                    </label>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-sm">
                      <p className="text-sable-600">
                        Coût API estimé : <strong>{formatPrice(Math.round(cost))}</strong> · Marge : <strong className={margin < 0 ? 'text-danger-700' : 'text-primary-700'}>{formatPrice(Math.round(margin))}</strong>
                      </p>
                      <div className="flex items-center gap-4">
                        <label className="flex items-center gap-2">
                          <input type="checkbox" checked={p.active} onChange={(e) => patchPlan(i, { active: e.target.checked })} /> Visible
                        </label>
                        <button type="button" aria-label="Supprimer l’offre" className="text-danger-700 hover:text-danger-800" onClick={() => setForm((f) => (f ? { ...f, plans: f.plans.filter((_, k) => k !== i) } : f))}>
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
            <Button className="mt-5" isLoading={saving} onClick={() => void save()}>Enregistrer les réglages</Button>
          </section>
        </>
      )}

      <section className="rounded-3xl border border-sable-200 bg-white p-5">
        <h3 className="mb-1 font-display text-lg font-bold text-sable-900">Offrir des crédits</h3>
        <p className="mb-4 text-sm text-sable-600">Pour un geste commercial, un partenaire ou un test. Le compte doit exister.</p>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-sable-800">E-mail du compte</span>
            <input type="email" className={field} value={grant.email} onChange={(e) => setGrant({ ...grant, email: e.target.value })} />
          </label>
          <Num label="Jetons offerts" value={grant.tokens} onChange={(n) => setGrant({ ...grant, tokens: n })} hint={`≈ ${messagesOf(grant.tokens)} messages`} />
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-sable-800">Note (facultatif)</span>
            <input className={field} value={grant.note} maxLength={200} onChange={(e) => setGrant({ ...grant, note: e.target.value })} />
          </label>
        </div>
        <Button className="mt-4" isLoading={granting} disabled={!grant.email.includes('@') || grant.tokens < 1} onClick={() => void give()}>Offrir</Button>
      </section>
    </div>
  )
}
