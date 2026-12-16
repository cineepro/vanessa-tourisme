import type { BaseDoc } from './index'

export type GuideBookingStatus = 'pending_payment' | 'paid' | 'completed' | 'cancelled_by_user' | 'cancelled_by_admin'
export type GuidePaymentStatus = 'unpaid' | 'paid' | 'refund_due' | 'refunded'
export type GuidePayoutStatus = 'none' | 'due' | 'paid'

/** Collection `tour_guide_bookings` : un agent réservé pour N journées. */
export interface GuideBooking extends BaseDoc {
  reference: string
  userId: string
  guideId: string
  siteId: string
  guideName: string | null
  siteName: string | null
  /** Premier et dernier jour (ISO, minuit UTC) */
  startDate: string
  endDate: string
  days: number
  dailyPrice: number
  totalAmount: number
  currency: 'XOF' | 'EUR' | 'USD'
  status: GuideBookingStatus
  paymentStatus: GuidePaymentStatus
  paymentMode: string | null
  payoutStatus: GuidePayoutStatus
  paidAt: string | null
  completedAt: string | null
  cancelledAt: string | null
  cancelReason: string | null
  contactName: string
  contactPhone: string
  contactEmail: string | null
  meetingPoint: string | null
  notes: string | null
}

export interface CreateGuideBookingInput {
  guideId: string
  siteId: string
  startDate: string
  days: number
  contactName: string
  contactPhone: string
  contactEmail?: string
  meetingPoint?: string
  notes?: string
}
