// src/services/payments.service.ts — Vanessa Tourisme
// Paiements FedaPay via la function `tour-payments`. Le montant est décidé par le serveur.
import { FUNCTIONS } from '@/config/appwrite-ids'
import { executeFunction } from '@/lib/appwrite'

const pay = <T>(path: string, payload: unknown = {}) => executeFunction<T>(FUNCTIONS.payments, payload, { path })

export type OrderStatus = 'pending' | 'paid' | 'failed' | 'canceled'

export interface OrderSummary {
  $id: string
  reference: string
  kind: 'plan' | 'guide'
  planName: string | null
  amount: number
  currency: string
  status: OrderStatus
  paidAt: string | null
  $createdAt: string
  note: string | null
  userId?: string
}

type CheckoutInput = { kind: 'plan'; planId: string } | { kind: 'guide'; bookingId: string }

/** Ouvre la page de paiement FedaPay (la page quitte le site, puis revient sur /paiement/retour/:reference). */
export async function startCheckout(input: CheckoutInput): Promise<never> {
  const { url } = await pay<{ url: string; reference: string }>('/checkout', input)
  window.location.assign(url)
  // La page se ferme : on ne rend jamais la main (le bouton reste en chargement jusqu'au départ)
  return new Promise<never>(() => undefined)
}

export const verifyPayment = (reference: string) => pay<{ status: OrderStatus; kind: 'plan' | 'guide' }>('/verify', { reference })
export const listMyOrders = () => pay<{ orders: OrderSummary[] }>('/orders').then((r) => r.orders)
export const adminListOrders = () => pay<{ orders: OrderSummary[] }>('/admin/orders').then((r) => r.orders)
