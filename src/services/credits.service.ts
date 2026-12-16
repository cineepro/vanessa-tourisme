// src/services/credits.service.ts — Vanessa Tourisme
import { FUNCTIONS } from '@/config/appwrite-ids'
import { executeFunction } from '@/lib/appwrite'
import type { BillingSettings, CreditStats, WalletResult } from '@/types'

const chat = <T>(path: string, payload: unknown = {}) => executeFunction<T>(FUNCTIONS.chat, payload, { path })

/** Crédits du client connecté (pourcentage) et offres affichables. */
export const getWallet = () => chat<WalletResult>('/wallet')

/* Superadmin */
export const adminGetSettings = () => chat<{ settings: BillingSettings }>('/admin/settings').then((r) => r.settings)
export const adminSaveSettings = (settings: BillingSettings) =>
  chat<{ settings: BillingSettings }>('/admin/settings/save', { settings }).then((r) => r.settings)
export const adminGetStats = () => chat<CreditStats>('/admin/stats')
export const adminGrant = (input: { email: string; tokens: number; note?: string }) =>
  chat<{ userId: string; email: string }>('/admin/grant', input)
