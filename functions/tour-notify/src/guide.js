// functions/tour-notify/src/guide.js — Vanessa Tourisme
// Notifications des réservations d'agents de visite (collection `tour_guide_bookings`).
import { COL, Q, createNotification, emailTemplate, formatMoney, formatVisitDate, isNotFound, sendEmail } from './utils.js'

export const isGuideBooking = (doc) => doc && doc.guideId && doc.days !== undefined && doc.days !== null

const period = (b) =>
  b.days === 1 ? formatVisitDate(b.startDate) : `du ${formatVisitDate(b.startDate)} au ${formatVisitDate(b.endDate)}`

/** Message pour le client, selon le statut. */
export function userMessage(b) {
  const what = `${b.guideName}, ${b.siteName}, ${period(b)}`
  switch (b.status) {
    case 'paid':
      return {
        type: 'booking_confirmed',
        title: 'Agent réservé',
        body: `${what}. ${formatMoney(b.totalAmount, b.currency)} payés. Référence ${b.reference}.`,
        mail: { subject: `Agent réservé : ${b.guideName} (${b.reference})`, button: 'Voir ma réservation' },
      }
    case 'cancelled_by_user':
    case 'cancelled_by_admin':
      if (b.paymentStatus === 'unpaid') return null
      return {
        type: 'booking_cancelled',
        title: 'Réservation annulée',
        body: `${what}. ${b.paymentStatus === 'refund_due' ? 'Votre remboursement est en cours de traitement.' : ''}`.trim(),
        mail: { subject: `Réservation annulée (${b.reference})`, button: 'Voir les détails' },
      }
    case 'completed':
      return {
        type: 'system',
        title: 'Mission terminée',
        body: `Merci d’avoir fait appel à ${b.guideName}. Bon séjour au Bénin !`,
        mail: null,
      }
    default:
      return null
  }
}

/** Message pour l'équipe de la plateforme. */
export function adminMessage(b) {
  const who = `${b.contactName} · ${b.guideName} · ${b.siteName}, ${period(b)} · ${formatMoney(b.totalAmount, b.currency)}`
  if (b.status === 'paid') return { type: 'booking_confirmed', title: 'Nouvel agent réservé', body: who }
  if (b.status === 'cancelled_by_user' && b.paymentStatus === 'refund_due') {
    return { type: 'booking_cancelled', title: 'Annulation à rembourser', body: who }
  }
  return null
}

export async function notifyGuideBooking(api, booking, logError) {
  const out = { user: false, admin: 0 }

  const msg = userMessage(booking)
  if (msg) {
    let email = booking.contactEmail || null
    if (!email) {
      try {
        email = (await api.getUser(booking.userId)).email || null
      } catch (e) {
        if (!isNotFound(e)) throw e
      }
    }
    const created = await createNotification(api, {
      userId: booking.userId, type: msg.type, title: msg.title, body: msg.body, link: '/mes-agents', bookingId: booking.$id,
    })
    if (created && email && msg.mail) {
      await sendEmail(
        {
          to: email,
          subject: msg.mail.subject,
          html: emailTemplate({ title: msg.title, lines: [msg.body], buttonLabel: msg.mail.button, link: '/mes-agents' }),
        },
        logError,
      )
    }
    out.user = created
  }

  const admin = adminMessage(booking)
  if (admin) {
    try {
      const platform = await api.getDoc(COL.agencies, 'platform')
      const { memberships = [] } = await api.listMemberships(platform.teamId, [Q.limit(100)])
      for (const m of memberships) {
        if (!m.userId || m.userId === booking.userId) continue
        const created = await createNotification(api, {
          userId: m.userId, type: admin.type, title: admin.title, body: admin.body, link: '/admin/agents-reservations', bookingId: booking.$id,
        })
        if (created) out.admin += 1
      }
    } catch (e) {
      if (!isNotFound(e)) throw e
    }
  }
  return out
}
