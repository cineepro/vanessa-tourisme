// functions/tour-create-booking/src/guide.js — Vanessa Tourisme
//
// Réservation d'un agent de visite à la journée. Appelée par main.js quand `action` commence par `guide_`.
// Le navigateur n'écrit jamais dans `tour_guide_bookings` : prix, disponibilité et statuts sont décidés ici.
//
//   guide_busy      { guideId, from, to }                       -> { busy: ["YYYY-MM-DD", ...] }
//   guide_create    { guideId, siteId, startDate, days, contactName, contactPhone, ... } -> { booking }
//   guide_pay       { bookingId }                               -> { booking }   (paiement simulé, voir PAYMENT_SIMULATION)
//   guide_cancel    { bookingId, reason? }                      -> { booking }   (le client, ou le superadmin)
//   guide_complete  { bookingId }                               -> { booking }   (superadmin)
//   guide_payout    { bookingId }                               -> { booking }   (superadmin : agent payé)
//   guide_refunded  { bookingId }                               -> { booking }   (superadmin : client remboursé)
import {
  COL,
  HttpError,
  P,
  Q,
  R,
  addDaysKey,
  cleanText,
  isConflict,
  isEmail,
  isId,
  isNotFound,
  isoToKey,
  isValidDateKey,
  keyToIso,
  makeReference,
  newToken,
  normalizePhone,
  ok,
  todayKey,
  toInt,
} from './utils.js'

const MAX_DAYS = 30
const MAX_DAYS_AHEAD = 365
const MAX_RANGE = 120
/** Un paiement non terminé réserve l'agent pendant ce délai. */
const HOLD_MS = 30 * 60 * 1000
const BLOCKING = ['pending_payment', 'paid']

const bad = (message) => new HttpError(400, 'INVALID_INPUT', message)
const forbidden = () => new HttpError(403, 'FORBIDDEN', 'Vous n’avez pas le droit de faire cette action.')
const isSuperadmin = (user) => Array.isArray(user.labels) && user.labels.includes('superadmin')

async function mustGet(api, col, id, message) {
  try {
    return await api.getDoc(col, id)
  } catch (e) {
    if (isNotFound(e)) throw new HttpError(404, 'NOT_FOUND', message)
    throw e
  }
}

/** Réservations qui occupent l'agent entre deux dates (hors `exceptId`). */
async function blockingBookings(api, guideId, fromKey, toKey, exceptId = null) {
  const { documents = [] } = await api.listDocs(COL.guideBookings, [
    Q.equal('guideId', guideId),
    Q.equal('status', BLOCKING),
    Q.greaterThanEqual('endDate', keyToIso(fromKey)),
    Q.limit(100),
  ])
  const now = Date.now()
  return documents.filter(
    (b) =>
      b.$id !== exceptId &&
      isoToKey(b.startDate) <= toKey &&
      isoToKey(b.endDate) >= fromKey &&
      (b.status === 'paid' || now - new Date(b.$createdAt).getTime() < HOLD_MS),
  )
}

const endKeyOf = (startKey, days) => addDaysKey(startKey, days - 1)

function parseCreate(body) {
  if (!isId(body.guideId)) throw bad('Agent invalide.')
  if (!isId(body.siteId)) throw bad('Choisissez un site.')
  if (!isValidDateKey(body.startDate)) throw bad('Date de début invalide.')
  const days = toInt(body.days, { min: 1, max: MAX_DAYS })
  if (days === null) throw bad(`Choisissez entre 1 et ${MAX_DAYS} jours.`)

  const contactName = cleanText(body.contactName, 128)
  if (contactName.length < 2) throw bad('Indiquez votre nom complet.')
  const contactPhone = normalizePhone(body.contactPhone)
  if (!contactPhone) throw bad('Numéro de téléphone invalide.')
  const contactEmail = body.contactEmail ? String(body.contactEmail).trim() : null
  if (contactEmail && !isEmail(contactEmail)) throw bad('Adresse email invalide.')

  return {
    guideId: body.guideId,
    siteId: body.siteId,
    startDate: body.startDate,
    days,
    contactName,
    contactPhone,
    contactEmail,
    meetingPoint: cleanText(body.meetingPoint, 255) || null,
    notes: cleanText(body.notes, 1000) || null,
  }
}

async function createBooking(api, user, body, error) {
  const input = parseCreate(body)

  const guide = await mustGet(api, COL.guides, input.guideId, 'Cet agent est introuvable.')
  if (guide.status !== 'active' || !(guide.dailyPrice > 0)) {
    throw new HttpError(409, 'GUIDE_UNAVAILABLE', 'Cet agent n’est pas réservable pour le moment.')
  }
  if (!(guide.siteIds || []).includes(input.siteId)) {
    throw new HttpError(409, 'SITE_MISMATCH', 'Cet agent ne couvre pas ce site.')
  }
  const site = await mustGet(api, COL.sites, input.siteId, 'Ce site est introuvable.')
  if (site.status !== 'published') throw new HttpError(409, 'SITE_UNAVAILABLE', 'Ce site n’est pas disponible.')

  const today = todayKey()
  if (input.startDate < today) throw new HttpError(409, 'DATE_PAST', 'Cette date est passée.')
  if (input.startDate > addDaysKey(today, MAX_DAYS_AHEAD)) {
    throw new HttpError(409, 'DATE_TOO_FAR', 'Cette date est trop lointaine.')
  }
  const endKey = endKeyOf(input.startDate, input.days)

  if ((await blockingBookings(api, guide.$id, input.startDate, endKey)).length > 0) {
    throw new HttpError(409, 'GUIDE_BUSY', 'Cet agent n’est pas disponible sur toute cette période. Choisissez d’autres dates.')
  }

  const data = {
    userId: user.$id,
    guideId: guide.$id,
    siteId: site.$id,
    guideName: guide.fullName,
    siteName: site.name,
    startDate: keyToIso(input.startDate),
    endDate: keyToIso(endKey),
    days: input.days,
    dailyPrice: guide.dailyPrice,
    totalAmount: guide.dailyPrice * input.days,
    currency: 'XOF',
    status: 'pending_payment',
    paymentStatus: 'unpaid',
    paymentMode: null,
    payoutStatus: 'none',
    contactName: input.contactName,
    contactPhone: input.contactPhone,
    contactEmail: input.contactEmail,
    meetingPoint: input.meetingPoint,
    notes: input.notes,
    qrToken: newToken(),
  }
  const permissions = [
    P.read(R.user(user.$id)),
    P.read(R.label('superadmin')),
    P.update(R.label('superadmin')),
  ]

  let booking = null
  for (let attempt = 0; attempt < 6 && !booking; attempt += 1) {
    try {
      booking = await api.createDoc(COL.guideBookings, { ...data, reference: makeReference() }, { permissions })
    } catch (e) {
      if (!(isConflict(e) && attempt < 5)) throw e
    }
  }

  // Deux demandes simultanées : la plus récente cède
  const rivals = await blockingBookings(api, guide.$id, input.startDate, endKey, booking.$id)
  if (rivals.some((b) => b.$createdAt <= booking.$createdAt)) {
    await api.updateDoc(COL.guideBookings, booking.$id, { status: 'cancelled_by_user', cancelReason: 'Agent déjà réservé' }).catch((e) => error(String(e)))
    throw new HttpError(409, 'GUIDE_BUSY', 'Cet agent vient d’être réservé par quelqu’un d’autre. Choisissez d’autres dates.')
  }
  return booking
}

async function ownBooking(api, user, bookingId) {
  if (!isId(bookingId)) throw bad('Réservation invalide.')
  const booking = await mustGet(api, COL.guideBookings, bookingId, 'Réservation introuvable.')
  if (booking.userId !== user.$id && !isSuperadmin(user)) throw forbidden()
  return booking
}

const wrongState = () => new HttpError(409, 'INVALID_STATE', 'Cette action n’est plus possible pour cette réservation.')
const requireSuperadmin = (user) => {
  if (!isSuperadmin(user)) throw forbidden()
}

export async function handleGuideAction({ api, user, body, res, error }) {
  const nowIso = new Date().toISOString()
  const update = async (booking, patch) => ok(res, { booking: await api.updateDoc(COL.guideBookings, booking.$id, patch) })

  switch (body.action) {
    case 'guide_busy': {
      if (!isId(body.guideId) || !isValidDateKey(body.from) || !isValidDateKey(body.to) || body.to < body.from) {
        throw bad('Période invalide.')
      }
      if (body.to > addDaysKey(body.from, MAX_RANGE)) throw bad('Période trop longue.')
      const busy = new Set()
      for (const b of await blockingBookings(api, body.guideId, body.from, body.to)) {
        for (let d = isoToKey(b.startDate); d <= isoToKey(b.endDate); d = addDaysKey(d, 1)) busy.add(d)
      }
      return ok(res, { busy: [...busy].sort() })
    }

    case 'guide_create':
      return ok(res, { booking: await createBooking(api, user, body, error) }, 201)

    case 'guide_pay': {
      // Paiement SIMULÉ : réservé aux tests. Remplacé par FedaPay à l'étape D.
      if (process.env.PAYMENT_SIMULATION !== 'on') {
        throw new HttpError(503, 'PAYMENT_UNAVAILABLE', 'Le paiement en ligne n’est pas encore disponible.')
      }
      const booking = await ownBooking(api, user, body.bookingId)
      if (booking.userId !== user.$id) throw forbidden()
      if (booking.status !== 'pending_payment') throw wrongState()
      const rivals = await blockingBookings(api, booking.guideId, isoToKey(booking.startDate), isoToKey(booking.endDate), booking.$id)
      if (rivals.some((b) => b.status === 'paid' || b.$createdAt < booking.$createdAt)) {
        throw new HttpError(409, 'GUIDE_BUSY', 'Cet agent n’est plus disponible sur ces dates.')
      }
      return update(booking, { status: 'paid', paymentStatus: 'paid', paymentMode: 'simulated', paidAt: nowIso, payoutStatus: 'due' })
    }

    case 'guide_cancel': {
      const booking = await ownBooking(api, user, body.bookingId)
      const asAdmin = isSuperadmin(user)
      if (!BLOCKING.includes(booking.status)) throw wrongState()
      if (!asAdmin && booking.status === 'paid' && isoToKey(booking.startDate) <= todayKey()) {
        throw new HttpError(409, 'ALREADY_STARTED', 'La mission a déjà commencé : contactez-nous pour toute annulation.')
      }
      const wasPaid = booking.paymentStatus === 'paid'
      return update(booking, {
        status: asAdmin && booking.userId !== user.$id ? 'cancelled_by_admin' : 'cancelled_by_user',
        cancelledAt: nowIso,
        cancelReason: cleanText(body.reason, 500) || null,
        paymentStatus: wasPaid ? 'refund_due' : booking.paymentStatus,
        payoutStatus: 'none',
      })
    }

    case 'guide_complete': {
      requireSuperadmin(user)
      const booking = await ownBooking(api, user, body.bookingId)
      if (booking.status !== 'paid') throw wrongState()
      if (isoToKey(booking.startDate) > todayKey()) throw new HttpError(409, 'VISIT_FUTURE', 'La mission n’a pas encore commencé.')
      return update(booking, { status: 'completed', completedAt: nowIso })
    }

    case 'guide_payout': {
      requireSuperadmin(user)
      const booking = await ownBooking(api, user, body.bookingId)
      if (booking.status !== 'completed' || booking.payoutStatus !== 'due') throw wrongState()
      return update(booking, { payoutStatus: 'paid' })
    }

    case 'guide_refunded': {
      requireSuperadmin(user)
      const booking = await ownBooking(api, user, body.bookingId)
      if (booking.paymentStatus !== 'refund_due') throw wrongState()
      return update(booking, { paymentStatus: 'refunded' })
    }

    default:
      throw bad('Action inconnue.')
  }
}
