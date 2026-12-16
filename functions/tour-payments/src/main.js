// functions/tour-payments/src/main.js — Vanessa Tourisme
//
// Paiements FedaPay. Routes (le site appelle cette function avec un chemin) :
//   POST /checkout   { kind: "plan", planId } | { kind: "guide", bookingId }  -> { url, reference }
//   POST /verify     { reference }                                            -> { status, kind }
//   POST /webhook    (appelé par FedaPay, exécution publique)                 -> { received: true }
//   POST /orders     {}                                                       -> { orders }       (mes paiements)
//   POST /admin/orders {}                                                     -> { orders }       (superadmin)
//
// Règles d'or :
//   1. Le montant vient TOUJOURS du serveur (prix de l'offre ou total de la réservation), jamais du navigateur.
//   2. Rien n'est crédité sur la foi du navigateur ni du webhook : on relit la transaction chez FedaPay
//      (statut, montant, identifiant) avant d'agir.
//   3. Un paiement n'est traité qu'une seule fois (verrou à identifiant fixe), même si le navigateur et le
//      webhook arrivent en même temps.
import { createHmac } from 'node:crypto'
import {
  COL,
  HttpError,
  Q,
  assertConfig,
  cleanText,
  createApi,
  fail,
  handleError,
  isConflict,
  isId,
  isNotFound,
  isoToKey,
  newToken,
  ok,
  readBody,
  requireUser,
  stableId,
} from './utils.js'
import { creditPlan, loadSettings } from './credits.js'
import { createPayment, fetchTransaction } from './fedapay.js'

const HOLD_MS = 30 * 60 * 1000
const PAID_STATUSES = ['approved', 'transferred']
const DEAD_STATUSES = ['canceled', 'declined', 'refunded']
const bad = (m) => new HttpError(400, 'INVALID_INPUT', m)
const isSuperadmin = (u) => Array.isArray(u.labels) && u.labels.includes('superadmin')

const getOrNull = async (api, col, id) => {
  try {
    return await api.getDoc(col, id)
  } catch (e) {
    if (isNotFound(e)) return null
    throw e
  }
}

const makeRef = () => `VT${newToken().slice(0, 10).toUpperCase()}`
const appUrl = () => (process.env.APP_URL || '').replace(/\/$/, '')

/* ---------------------------------------------------------------- checkout */
async function checkoutRoute({ api, user, body }) {
  if (!appUrl()) throw new HttpError(500, 'CONFIG', 'APP_URL manquante.')

  // Garde-fou : pas plus de 10 paiements en attente par heure et par personne
  const recent = await api.listDocs(COL.orders, [Q.equal('userId', user.$id), Q.orderDesc('$createdAt'), Q.limit(15)])
  const pendingRecent = recent.documents.filter((o) => o.status === 'pending' && Date.now() - new Date(o.$createdAt).getTime() < 3_600_000)
  if (pendingRecent.length >= 10) throw new HttpError(429, 'TOO_MANY', 'Trop de tentatives de paiement. Réessayez dans une heure.')

  let order
  if (body.kind === 'plan') {
    if (!isId(body.planId)) throw bad('Offre invalide.')
    const settings = await loadSettings(api)
    const plan = settings.plans.find((p) => p.id === body.planId && p.active && p.tokens > 0 && p.price > 0)
    if (!plan) throw new HttpError(404, 'NOT_FOUND', 'Cette offre n’est plus disponible.')
    order = {
      kind: 'plan', planId: plan.id, planName: plan.name, planType: plan.type, planDays: plan.days, tokens: plan.tokens,
      amount: plan.price, description: `Vanessa Tourisme — ${plan.name}`,
    }
  } else if (body.kind === 'guide') {
    if (!isId(body.bookingId)) throw bad('Réservation invalide.')
    const booking = await getOrNull(api, COL.guideBookings, body.bookingId)
    if (!booking) throw new HttpError(404, 'NOT_FOUND', 'Réservation introuvable.')
    if (booking.userId !== user.$id) throw new HttpError(403, 'FORBIDDEN', 'Cette réservation n’est pas la vôtre.')
    if (booking.status !== 'pending_payment') throw new HttpError(409, 'WRONG_STATE', 'Cette réservation ne peut plus être payée.')
    if (Date.now() - new Date(booking.$createdAt).getTime() > HOLD_MS) {
      throw new HttpError(409, 'EXPIRED', 'Le délai de 30 minutes est dépassé. Refaites votre réservation.')
    }
    // Un paiement déjà ouvert pour cette réservation est réutilisé
    const same = recent.documents.find((o) => o.kind === 'guide' && o.guideBookingId === booking.$id && o.status === 'pending' && o.payUrl)
    if (same) return { url: same.payUrl, reference: same.reference }
    order = {
      kind: 'guide', guideBookingId: booking.$id, planName: `Agent ${booking.guideName}`,
      amount: booking.totalAmount, description: `Vanessa Tourisme — ${booking.guideName}, ${booking.days} jour${booking.days > 1 ? 's' : ''}`,
    }
  } else {
    throw bad('Type de paiement invalide.')
  }

  const reference = makeRef()
  const doc = await api.createDoc(
    COL.orders,
    {
      reference, userId: user.$id, kind: order.kind, planId: order.planId || null, planName: order.planName || null,
      planType: order.planType || null, planDays: order.planDays || 0, tokens: order.tokens || 0,
      guideBookingId: order.guideBookingId || null, amount: order.amount, currency: 'XOF', status: 'pending',
    },
    { permissions: [] },
  )

  const [first = '', ...rest] = String(user.name || 'Client').trim().split(/\s+/)
  const payment = await createPayment({
    amount: order.amount,
    description: order.description.slice(0, 200),
    reference,
    callbackUrl: `${appUrl()}/paiement/retour/${reference}`,
    customer: { firstname: first.slice(0, 60), lastname: (rest.join(' ') || first).slice(0, 60), email: user.email },
  }).catch(async (e) => {
    await api.updateDoc(COL.orders, doc.$id, { status: 'failed', note: cleanText(e.message, 300) }).catch(() => undefined)
    throw e
  })
  await api.updateDoc(COL.orders, doc.$id, { fedapayId: payment.id, payUrl: payment.url.slice(0, 600) })
  return { url: payment.url, reference }
}

/* ------------------------------------------------------------------ règlement */
async function findByReference(api, reference) {
  const found = await api.listDocs(COL.orders, [Q.equal('reference', reference), Q.limit(1)])
  return found.documents[0] || null
}

/** Applique l'effet d'un paiement confirmé : crédits ou réservation d'agent. */
async function applyEffect(api, order) {
  if (order.kind === 'plan') {
    const settings = await loadSettings(api)
    const plan = { id: order.planId, type: order.planType === 'monthly' ? 'monthly' : 'pack', days: order.planDays || 30, tokens: order.tokens, price: order.amount }
    await creditPlan(api, order.userId, settings, plan, { note: `Achat ${order.reference}` })
    return 'Crédits ajoutés'
  }

  const booking = await getOrNull(api, COL.guideBookings, order.guideBookingId)
  if (!booking) return 'Réservation introuvable'
  if (booking.status === 'paid' || booking.paymentStatus === 'paid') return 'Déjà payée'
  const nowIso = new Date().toISOString()

  // Réservation annulée entre-temps, ou agent pris par quelqu'un d'autre : l'argent est reçu mais pas l'agent -> remboursement
  let conflict = booking.status !== 'pending_payment'
  if (!conflict) {
    const { documents = [] } = await api.listDocs(COL.guideBookings, [
      Q.equal('guideId', booking.guideId), Q.equal('status', ['pending_payment', 'paid']),
      Q.greaterThanEqual('endDate', booking.startDate), Q.limit(100),
    ])
    conflict = documents.some(
      (b) => b.$id !== booking.$id && isoToKey(b.startDate) <= isoToKey(booking.endDate) && isoToKey(b.endDate) >= isoToKey(booking.startDate) &&
        (b.status === 'paid' || b.$createdAt < booking.$createdAt),
    )
  }
  if (conflict) {
    await api.updateDoc(COL.guideBookings, booking.$id, {
      status: 'cancelled_by_admin', cancelledAt: nowIso, cancelReason: 'Agent indisponible au moment du paiement',
      paymentStatus: 'refund_due', paymentMode: 'fedapay', paidAt: nowIso, payoutStatus: 'none',
    })
    return 'Agent indisponible : remboursement à faire'
  }
  await api.updateDoc(COL.guideBookings, booking.$id, { status: 'paid', paymentStatus: 'paid', paymentMode: 'fedapay', paidAt: nowIso, payoutStatus: 'due' })
  return 'Réservation confirmée'
}

/**
 * Relit FedaPay, puis règle la commande une seule fois.
 * Renvoie le statut de la commande : pending | paid | canceled | failed.
 */
export async function settle(api, order, error = console.error) {
  if (order.status === 'paid' || order.status === 'canceled' || order.status === 'failed') return order.status
  if (!order.fedapayId) return order.status

  const tx = await fetchTransaction(order.fedapayId)
  if (tx.reference && tx.reference !== order.reference) {
    error(`[tour-payments] référence inattendue ${tx.reference} / ${order.reference}`)
    return order.status
  }
  if (DEAD_STATUSES.includes(tx.status)) {
    await api.updateDoc(COL.orders, order.$id, { status: 'canceled', fedapayStatus: tx.status.slice(0, 20) })
    return 'canceled'
  }
  if (!PAID_STATUSES.includes(tx.status)) {
    await api.updateDoc(COL.orders, order.$id, { fedapayStatus: tx.status.slice(0, 20) }).catch(() => undefined)
    return 'pending'
  }
  if (tx.amount !== order.amount) {
    // Montant différent de celui que nous avons demandé : on ne crédite rien et on le signale
    error(`[tour-payments] MONTANT DIFFÉRENT ${order.reference} : payé ${tx.amount}, attendu ${order.amount}`)
    await api.updateDoc(COL.orders, order.$id, { status: 'failed', fedapayStatus: tx.status.slice(0, 20), note: `Montant payé ${tx.amount} différent de ${order.amount}` })
    return 'failed'
  }

  // Verrou : un seul traitement, même si navigateur et webhook arrivent ensemble
  const lockId = stableId('settle', order.reference)
  try {
    await api.createDoc(COL.orders, { reference: `LOCK-${order.reference}`, userId: order.userId, kind: 'lock', amount: 0, status: 'paid' }, { id: lockId, permissions: [] })
  } catch (e) {
    if (!isConflict(e)) throw e
    const fresh = await api.getDoc(COL.orders, order.$id)
    return fresh.status
  }
  try {
    const note = await applyEffect(api, order)
    await api.updateDoc(COL.orders, order.$id, { status: 'paid', paidAt: new Date().toISOString(), fedapayStatus: tx.status.slice(0, 20), note })
    return 'paid'
  } catch (e) {
    await api.deleteDoc(COL.orders, lockId).catch(() => undefined) // on pourra réessayer
    throw e
  }
}

async function verifyRoute({ api, user, body, error }) {
  if (typeof body.reference !== 'string' || !/^VT[0-9A-F]{10}$/.test(body.reference)) throw bad('Référence invalide.')
  const order = await findByReference(api, body.reference)
  if (!order) throw new HttpError(404, 'NOT_FOUND', 'Paiement introuvable.')
  if (order.userId !== user.$id && !isSuperadmin(user)) throw new HttpError(403, 'FORBIDDEN', 'Ce paiement n’est pas le vôtre.')
  const status = await settle(api, order, error)
  return { status, kind: order.kind }
}

/* -------------------------------------------------------------------- webhook */
/** Le webhook n'est qu'un signal : on retrouve la commande, puis on relit FedaPay. Un faux webhook ne peut rien créditer. */
async function webhookRoute({ api, req, body, error }) {
  const entity = body?.entity || body?.data || {}
  const fedapayId = String(entity.id ?? body?.id ?? '')
  const secret = process.env.FEDAPAY_WEBHOOK_SECRET
  const header = (req.headers && (req.headers['x-fedapay-signature'] || req.headers['X-FEDAPAY-SIGNATURE'])) || ''
  if (secret && header) {
    // Contrôle indicatif (format « t=...,v1=... » ou « t=...,s=... ») : consigné, jamais bloquant, la relecture chez FedaPay fait foi
    const t = /t=(\d+)/.exec(header)?.[1]
    const sig = createHmac('sha256', secret).update(`${t}.${req.bodyText ?? req.body ?? ''}`).digest('hex')
    if (!header.includes(sig)) console.log('[tour-payments] signature webhook non reconnue (la transaction est relue chez FedaPay)')
  }
  if (!fedapayId) return { received: true }
  const found = await api.listDocs(COL.orders, [Q.equal('fedapayId', fedapayId), Q.limit(1)])
  const order = found.documents[0]
  if (order) await settle(api, order, error)
  return { received: true }
}

/* --------------------------------------------------------------------- listes */
const publicOrder = (o) => ({
  $id: o.$id, reference: o.reference, kind: o.kind, planName: o.planName, amount: o.amount, currency: o.currency,
  status: o.status, paidAt: o.paidAt, $createdAt: o.$createdAt, note: o.note,
})

async function ordersRoute({ api, user }) {
  const { documents } = await api.listDocs(COL.orders, [Q.equal('userId', user.$id), Q.orderDesc('$createdAt'), Q.limit(50)])
  return { orders: documents.filter((o) => o.kind !== 'lock').map(publicOrder) }
}

async function adminOrdersRoute({ api, user }) {
  if (!isSuperadmin(user)) throw new HttpError(403, 'FORBIDDEN', 'Réservé au superadmin.')
  const { documents } = await api.listDocs(COL.orders, [Q.orderDesc('$createdAt'), Q.limit(100)])
  return { orders: documents.filter((o) => o.kind !== 'lock').map((o) => ({ ...publicOrder(o), userId: o.userId, fedapayId: o.fedapayId })) }
}

/* ============================================================ */
export default async ({ req, res, error }) => {
  try {
    if (req.method !== 'POST') return fail(res, 405, 'METHOD_NOT_ALLOWED', 'Méthode non autorisée.')
    assertConfig()
    const api = createApi(req)
    const body = readBody(req)
    const path = (req.path || '/').replace(/\/+$/, '') || '/'

    if (path === '/webhook') return ok(res, await webhookRoute({ api, req, body, error }))

    const user = await requireUser(api, req)
    if (path === '/checkout') return ok(res, await checkoutRoute({ api, user, body }), 201)
    if (path === '/verify') return ok(res, await verifyRoute({ api, user, body, error }))
    if (path === '/orders') return ok(res, await ordersRoute({ api, user }))
    if (path === '/admin/orders') return ok(res, await adminOrdersRoute({ api, user }))
    return fail(res, 404, 'NOT_FOUND', 'Route inconnue.')
  } catch (err) {
    return handleError(res, err, error)
  }
}
