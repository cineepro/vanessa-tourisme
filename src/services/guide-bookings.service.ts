// src/services/guide-bookings.service.ts — Vanessa Tourisme
// Réservation d'agents de visite à la journée. Les écritures passent par la function
// `tour-create-booking` (action guide_*) : prix, disponibilité et statuts sont décidés côté serveur.
import { COLLECTIONS, FUNCTIONS } from '@/config/appwrite-ids'
import { executeFunction, listDocuments, Query } from '@/lib/appwrite'
import { startCheckout } from '@/services/payments.service'
import type { CreateGuideBookingInput, GuideBooking } from '@/types'

const run = async (payload: Record<string, unknown>): Promise<GuideBooking> =>
  (await executeFunction<{ booking: GuideBooking }>(FUNCTIONS.createBooking, payload)).booking

export const createGuideBooking = (input: CreateGuideBookingInput) => run({ action: 'guide_create', ...input })
/** Redirige vers FedaPay : la réservation est confirmée au retour, une fois le paiement vérifié. */
export const payGuideBooking = (bookingId: string) => startCheckout({ kind: 'guide', bookingId })
export const cancelGuideBooking = (bookingId: string, reason?: string) => run({ action: 'guide_cancel', bookingId, reason })
export const completeGuideBooking = (bookingId: string) => run({ action: 'guide_complete', bookingId })
export const markGuidePaidOut = (bookingId: string) => run({ action: 'guide_payout', bookingId })
export const markGuideRefunded = (bookingId: string) => run({ action: 'guide_refunded', bookingId })

/** Jours (YYYY-MM-DD) où l'agent est déjà pris. */
export async function getBusyDays(guideId: string, from: string, to: string): Promise<string[]> {
  const result = await executeFunction<{ busy: string[] }>(FUNCTIONS.createBooking, { action: 'guide_busy', guideId, from, to })
  return result.busy
}

export async function listMyGuideBookings(userId: string): Promise<GuideBooking[]> {
  const { documents } = await listDocuments<GuideBooking>(COLLECTIONS.guideBookings, [
    Query.equal('userId', userId),
    Query.orderDesc('$createdAt'),
    Query.limit(100),
  ])
  return documents
}

/** Réservé au superadmin (les droits de la collection l'imposent). */
export async function listAllGuideBookings(): Promise<GuideBooking[]> {
  const { documents } = await listDocuments<GuideBooking>(COLLECTIONS.guideBookings, [
    Query.orderDesc('$createdAt'),
    Query.limit(100),
  ])
  return documents
}
