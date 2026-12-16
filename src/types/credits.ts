// src/types/credits.ts — Vanessa Tourisme
/** Ce que voit le client : un pourcentage, jamais un nombre de jetons. */
export interface WalletView {
  percent: number
  empty: boolean
  low: boolean
  subscription: { planName: string; endsAt: string } | null
}

export interface PublicPlan {
  id: string
  type: 'pack' | 'monthly'
  name: string
  description: string
  price: number
}

export interface WalletResult {
  wallet: WalletView
  plans: PublicPlan[]
}

/** Réglages complets (superadmin uniquement). */
export interface BillingPlan {
  id: string
  type: 'pack' | 'monthly'
  name: string
  description: string
  price: number
  tokens: number
  days: number
  active: boolean
}

export interface BillingSettings {
  freeTokens: number
  minTokensPerMessage: number
  apiCostPer1kIn: number
  apiCostPer1kOut: number
  plans: BillingPlan[]
}

export interface CreditStats {
  users: number
  messages: number
  tokensIn: number
  tokensOut: number
  avgTokensPerMessage: number
  apiCost: number
  costPerMessage: number
  outstandingTokens: number
  emptyWallets: number
}
