// src/pages/account/BookGuidePage.tsx — Vanessa Tourisme
import { useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Minus, Plus } from 'lucide-react'

import { Button, buttonClasses } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/EmptyState'
import { Input } from '@/components/ui/Input'
import { Skeleton } from '@/components/ui/Skeleton'
import { Textarea } from '@/components/ui/Textarea'
import { ROUTES } from '@/config/constants'
import { useAsync } from '@/hooks/useAsync'
import { useAuth } from '@/hooks/useAuth'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { cn } from '@/lib/cn'
import { getErrorMessage } from '@/lib/appwrite'
import { formatPrice, formatVisitDate, toDateKey } from '@/lib/format'
import { isValidEmail, normalizePhone } from '@/lib/validators'
import {
  cancelGuideBooking,
  createGuideBooking,
  getBusyDays,
  payGuideBooking,
} from '@/services/guide-bookings.service'
import { getGuideById } from '@/services/guides.service'
import { getSitesByIds } from '@/services/sites.service'
import { toast } from '@/store/ui.store'
import type { GuideBooking } from '@/types'

const MAX_DAYS = 30
const HORIZON = 120

const addDays = (key: string, n: number) => {
  const d = new Date(`${key}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

export default function BookGuidePage() {
  const { guideId } = useParams<{ guideId: string }>()
  const navigate = useNavigate()
  const { user } = useAuth()
  const today = toDateKey(new Date())

  const guide = useAsync(() => getGuideById(guideId!), [guideId], { enabled: Boolean(guideId) })
  const sites = useAsync(() => getSitesByIds(guide.data!.siteIds), [guide.data?.siteIds.join(',')], {
    enabled: Boolean(guide.data) && (guide.data?.siteIds.length ?? 0) > 0,
  })
  const busy = useAsync(() => getBusyDays(guideId!, today, addDays(today, HORIZON)), [guideId, today], {
    enabled: Boolean(guideId),
  })

  useDocumentTitle(guide.data ? `Réserver ${guide.data.fullName}` : 'Réserver un agent')

  const [siteId, setSiteId] = useState('')
  const [startDate, setStartDate] = useState('')
  const [days, setDays] = useState(1)
  const [name, setName] = useState(user?.name ?? '')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState(user?.email ?? '')
  const [meetingPoint, setMeetingPoint] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [created, setCreated] = useState<GuideBooking | null>(null)
  const [paying, setPaying] = useState(false)

  const busySet = useMemo(() => new Set(busy.data ?? []), [busy.data])
  const range = useMemo(
    () => (startDate ? Array.from({ length: days }, (_, i) => addDays(startDate, i)) : []),
    [startDate, days],
  )
  const conflict = range.find((key) => busySet.has(key))
  const endDate = startDate ? addDays(startDate, days - 1) : ''
  const dailyPrice = guide.data?.dailyPrice ?? 0
  const total = dailyPrice * days

  if (guide.isLoading && !guide.data) {
    return (
      <div className="container-page max-w-3xl py-8" aria-hidden="true">
        <Skeleton className="h-96 rounded-3xl" />
      </div>
    )
  }

  if (!guide.data || guide.data.status !== 'active' || !(dailyPrice > 0)) {
    return (
      <div className="container-page py-16">
        <EmptyState
          title="Cet agent n’est pas réservable"
          description={guide.error ?? 'Il n’est pas disponible pour le moment. Consultez les autres agents.'}
          action={<Link to={ROUTES.guides} className={buttonClasses({ variant: 'outline' })}>Voir les agents</Link>}
        />
      </div>
    )
  }

  const g = guide.data
  const selectable = sites.data ?? []

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    if (!siteId) return setError('Choisissez le site de votre séjour.')
    if (!startDate || startDate < today) return setError('Choisissez une date de début.')
    if (conflict) return setError('L’agent n’est pas disponible sur toute cette période.')
    if (name.trim().length < 2) return setError('Indiquez votre nom complet.')
    if (!normalizePhone(phone)) return setError('Indiquez un numéro de téléphone valide (avec WhatsApp de préférence).')
    if (email.trim() && !isValidEmail(email)) return setError('Adresse email invalide.')

    setSaving(true)
    try {
      setCreated(
        await createGuideBooking({
          guideId: g.$id,
          siteId,
          startDate,
          days,
          contactName: name.trim(),
          contactPhone: phone.trim(),
          contactEmail: email.trim() || undefined,
          meetingPoint: meetingPoint.trim() || undefined,
          notes: notes.trim() || undefined,
        }),
      )
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  const handlePay = async () => {
    if (!created) return
    setPaying(true)
    try {
      await payGuideBooking(created.$id)
      toast.success('Réservation confirmée', `${g.fullName} vous attend.`)
      navigate(ROUTES.myGuides)
    } catch (err) {
      toast.error('Paiement impossible', getErrorMessage(err))
    } finally {
      setPaying(false)
    }
  }

  const handleAbandon = async () => {
    if (created) await cancelGuideBooking(created.$id).catch(() => undefined)
    setCreated(null)
  }

  /* ---------- Étape 2 : paiement ---------- */
  if (created) {
    return (
      <div className="container-page max-w-xl py-8 sm:py-12">
        <h1 className="text-3xl font-bold text-sable-900">Paiement</h1>
        <div className="mt-6 space-y-3 rounded-3xl border border-sable-200 bg-white p-6 shadow-card">
          <p className="font-semibold text-sable-900">{g.fullName}</p>
          <p className="text-sm text-sable-600">
            {created.siteName} · {created.days} jour{created.days > 1 ? 's' : ''}
            <br />
            {created.days === 1
              ? formatVisitDate(created.startDate)
              : `du ${formatVisitDate(created.startDate)} au ${formatVisitDate(created.endDate)}`}
          </p>
          <p className="border-t border-sable-100 pt-3 font-display text-2xl font-extrabold text-sable-900">
            {formatPrice(created.totalAmount, created.currency)}
          </p>
          <p className="rounded-xl bg-accent-50 px-4 py-3 text-sm text-accent-900">
            Mode test : aucun argent réel n’est prélevé. Le paiement par mobile money arrive prochainement.
          </p>
          <p className="text-xs text-sable-500">L’agent est réservé pour vous pendant 30 minutes.</p>
          <Button fullWidth size="lg" isLoading={paying} onClick={() => void handlePay()}>
            Payer {formatPrice(created.totalAmount, created.currency)}
          </Button>
          <Button fullWidth variant="ghost" onClick={() => void handleAbandon()} disabled={paying}>
            Modifier ma réservation
          </Button>
        </div>
      </div>
    )
  }

  /* ---------- Étape 1 : formulaire ---------- */
  return (
    <div className="container-page max-w-3xl py-8 sm:py-12">
      <h1 className="text-3xl font-bold text-sable-900">Réserver {g.fullName}</h1>
      <p className="mt-1 text-sable-600">
        Assistance à la journée · {formatPrice(dailyPrice)} par jour
      </p>

      <form onSubmit={handleSubmit} className="mt-8 grid gap-8 lg:grid-cols-[1fr_300px]" noValidate>
        <div className="space-y-5">
          <fieldset>
            <legend className="mb-2 text-sm font-medium text-sable-800">Site de votre séjour *</legend>
            <div className="flex flex-wrap gap-2">
              {selectable.map((site) => (
                <button
                  key={site.$id}
                  type="button"
                  onClick={() => setSiteId(site.$id)}
                  aria-pressed={siteId === site.$id}
                  className={cn(
                    'rounded-full border px-4 py-2 text-sm font-medium',
                    siteId === site.$id ? 'border-primary-600 bg-primary-600 text-white' : 'border-sable-300 bg-white text-sable-800 hover:bg-sable-100',
                  )}
                >
                  {site.name}
                </button>
              ))}
            </div>
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label="Premier jour *"
              type="date"
              min={today}
              max={addDays(today, 365)}
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              error={conflict ? `L’agent est pris le ${formatVisitDate(`${conflict}T00:00:00.000Z`)}.` : null}
            />
            <div>
              <span className="mb-1.5 block text-sm font-medium text-sable-800">Nombre de jours *</span>
              <div className="flex h-12 items-center gap-3">
                <Button type="button" variant="outline" size="sm" aria-label="Un jour de moins" disabled={days <= 1} onClick={() => setDays(days - 1)}>
                  <Minus className="h-4 w-4" aria-hidden="true" />
                </Button>
                <span className="w-10 text-center text-lg font-semibold" aria-live="polite">{days}</span>
                <Button type="button" variant="outline" size="sm" aria-label="Un jour de plus" disabled={days >= MAX_DAYS} onClick={() => setDays(days + 1)}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Nom complet *" value={name} onChange={(e) => setName(e.target.value)} maxLength={128} />
            <Input label="Téléphone / WhatsApp *" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+229 …" />
          </div>
          <Input label="Email (pour le reçu)" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <Input label="Lieu de rendez-vous" value={meetingPoint} onChange={(e) => setMeetingPoint(e.target.value)} maxLength={255} placeholder="Hôtel, adresse…" />
          <Textarea label="Vos besoins" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} showCounter rows={4} placeholder="Langue, rythme, centres d’intérêt…" />
        </div>

        <aside className="h-fit space-y-3 rounded-3xl border border-sable-200 bg-white p-5 shadow-card lg:sticky lg:top-24">
          <p className="text-sm text-sable-600">
            {days} × {formatPrice(dailyPrice)}
          </p>
          <p className="font-display text-3xl font-extrabold text-sable-900">{formatPrice(total)}</p>
          {startDate && (
            <p className="text-sm text-sable-600">
              {days === 1 ? formatVisitDate(`${startDate}T00:00:00.000Z`) : `Du ${formatVisitDate(`${startDate}T00:00:00.000Z`)} au ${formatVisitDate(`${endDate}T00:00:00.000Z`)}`}
            </p>
          )}
          {error && (
            <p role="alert" className="rounded-xl border border-danger-200 bg-danger-50 px-3 py-2 text-sm text-danger-700">{error}</p>
          )}
          <Button type="submit" fullWidth size="lg" isLoading={saving}>
            Continuer vers le paiement
          </Button>
        </aside>
      </form>
    </div>
  )
}
