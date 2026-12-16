// functions/tour-chat/src/credits.js — Vanessa Tourisme
//
// Crédits Vanessa. Un « crédit » interne = 1 jeton consommé par l'IA (entrée + sortie).
// Le client ne voit jamais de nombre : seulement un pourcentage restant.
//
// Portefeuille (collection tour_wallets, un document par utilisateur, ID = ID utilisateur) :
//   freeTokens  quota offert au premier usage
//   paidTokens  packs achetés (sans date d'expiration)
//   subTokens   jetons de l'abonnement mensuel (valables jusqu'à subEndsAt)
//   baseline    niveau de référence du pourcentage (solde juste après la dernière recharge)
// Ordre de consommation : abonnement (il expire), puis offert, puis packs.
//
// Les réglages (prix, jetons par pack, quota offert, coûts API) sont dans tour_settings/billing
// et se modifient depuis la console superadmin.
import { COL, HttpError, isConflict, isNotFound } from './utils.js'

export const SETTINGS_ID = 'billing'

export const DEFAULT_SETTINGS = {
  freeTokens: 30000,
  minTokensPerMessage: 800,
  apiCostPer1kIn: 0,
  apiCostPer1kOut: 0,
  plans: [
    { id: 'pack-decouverte', type: 'pack', name: 'Pack Découverte', description: 'Pour quelques jours de voyage.', price: 1000, tokens: 60000, days: 0, active: true },
    { id: 'pack-voyage', type: 'pack', name: 'Pack Voyage', description: 'Pour un séjour complet.', price: 2500, tokens: 180000, days: 0, active: true },
    { id: 'abonnement-mensuel', type: 'monthly', name: 'Abonnement mensuel', description: 'Vanessa avec vous tout le mois.', price: 5000, tokens: 500000, days: 30, active: true },
  ],
}

const int = (v, min, max, fallback) => {
  const n = Math.round(Number(v))
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}
const num = (v, min, max, fallback) => {
  const n = Number(v)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}
const text = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max)

/** Nettoie des réglages venant du navigateur ou de la base. */
export function normalizeSettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {}
  const plansIn = Array.isArray(src.plans) ? src.plans : DEFAULT_SETTINGS.plans
  const seen = new Set()
  const plans = []
  for (const p of plansIn.slice(0, 12)) {
    const id = text(p?.id, 40).toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/^-+|-+$/g, '')
    if (!id || seen.has(id)) continue
    seen.add(id)
    const type = p.type === 'monthly' ? 'monthly' : 'pack'
    plans.push({
      id,
      type,
      name: text(p.name, 60) || id,
      description: text(p.description, 140),
      price: int(p.price, 0, 10_000_000, 0),
      tokens: int(p.tokens, 0, 100_000_000, 0),
      days: type === 'monthly' ? int(p.days, 1, 366, 30) : 0,
      active: p.active !== false,
    })
  }
  return {
    freeTokens: int(src.freeTokens, 0, 10_000_000, DEFAULT_SETTINGS.freeTokens),
    minTokensPerMessage: int(src.minTokensPerMessage, 1, 100_000, DEFAULT_SETTINGS.minTokensPerMessage),
    apiCostPer1kIn: num(src.apiCostPer1kIn, 0, 100_000, 0),
    apiCostPer1kOut: num(src.apiCostPer1kOut, 0, 100_000, 0),
    plans,
  }
}

export async function loadSettings(api) {
  try {
    const doc = await api.getDoc(COL.settings, SETTINGS_ID)
    return normalizeSettings(JSON.parse(doc.value))
  } catch (e) {
    if (isNotFound(e) || e instanceof SyntaxError) return normalizeSettings(DEFAULT_SETTINGS)
    throw e
  }
}

export async function saveSettings(api, settings) {
  const value = JSON.stringify(settings)
  try {
    await api.updateDoc(COL.settings, SETTINGS_ID, { value })
  } catch (e) {
    if (!isNotFound(e)) throw e
    await api.createDoc(COL.settings, { value }, { id: SETTINGS_ID, permissions: [] })
  }
  return settings
}

/* ------------------------------------------------------------ portefeuille */
const emptyWallet = (userId, free) => ({
  userId,
  freeTokens: free,
  paidTokens: 0,
  subTokens: 0,
  subPlanId: null,
  subEndsAt: null,
  baseline: free,
  tokensInTotal: 0,
  tokensOutTotal: 0,
  messageCount: 0,
})

export const subscriptionActive = (w, now = Date.now()) => Boolean(w.subEndsAt) && new Date(w.subEndsAt).getTime() > now

export function balanceOf(w, now = Date.now()) {
  return (w.freeTokens || 0) + (w.paidTokens || 0) + (subscriptionActive(w, now) ? w.subTokens || 0 : 0)
}

/** Lit le portefeuille ; au premier usage, il est créé avec le quota offert. */
export async function getWallet(api, userId, settings) {
  try {
    return await api.getDoc(COL.wallets, userId)
  } catch (e) {
    if (!isNotFound(e)) throw e
  }
  const data = emptyWallet(userId, settings.freeTokens)
  try {
    const doc = await api.createDoc(COL.wallets, data, { id: userId, permissions: [] })
    await logCredit(api, { userId, kind: 'free', tokens: settings.freeTokens, note: 'Quota offert au premier usage' })
    return doc
  } catch (e) {
    if (!isConflict(e)) throw e
    return api.getDoc(COL.wallets, userId) // créé en parallèle
  }
}

async function logCredit(api, { userId, kind, tokens, planId = null, amount = 0, note = '', by = null }) {
  try {
    await api.createDoc(COL.creditLog, { userId, kind, tokens, planId, amount, note: text(note, 200), by }, { permissions: [] })
  } catch {
    /* le journal est un confort : il ne doit jamais bloquer */
  }
}

/** Ce que voit le client : un pourcentage, jamais un nombre de jetons. */
export function walletView(w, settings) {
  const now = Date.now()
  const balance = balanceOf(w, now)
  const percent = w.baseline > 0 ? Math.min(100, Math.max(0, Math.round((balance / w.baseline) * 100))) : 0
  const empty = balance < settings.minTokensPerMessage
  const active = subscriptionActive(w, now)
  const plan = active ? settings.plans.find((p) => p.id === w.subPlanId) : null
  return {
    percent: empty ? 0 : Math.max(1, percent),
    empty,
    low: !empty && percent <= 15,
    subscription: active ? { planName: plan?.name || 'Abonnement', endsAt: w.subEndsAt } : null,
  }
}

export function assertCanChat(w, settings) {
  if (balanceOf(w) < settings.minTokensPerMessage) {
    throw new HttpError(402, 'NO_CREDITS', 'Vos crédits Vanessa sont épuisés. Rechargez pour continuer la discussion.')
  }
}

/** Retire les jetons consommés (abonnement, puis offert, puis packs). Ne descend jamais sous zéro. */
export async function debit(api, wallet, { tokensIn, tokensOut }) {
  const now = Date.now()
  let rest = Math.max(0, tokensIn + tokensOut)
  let sub = wallet.subTokens || 0
  let free = wallet.freeTokens || 0
  let paid = wallet.paidTokens || 0
  const active = subscriptionActive(wallet, now)
  const take = (have) => {
    const n = Math.min(have, rest)
    rest -= n
    return have - n
  }
  if (active) sub = take(sub)
  free = take(free)
  paid = take(paid)
  return api.updateDoc(COL.wallets, wallet.$id, {
    subTokens: sub,
    freeTokens: free,
    paidTokens: paid,
    tokensInTotal: (wallet.tokensInTotal || 0) + tokensIn,
    tokensOutTotal: (wallet.tokensOutTotal || 0) + tokensOut,
    messageCount: (wallet.messageCount || 0) + 1,
  })
}

/**
 * Ajoute des crédits (achat confirmé, don de l'admin...). Utilisé par la console, et par le
 * paiement FedaPay à l'étape D : `creditPlan` est l'unique porte d'entrée pour un achat.
 */
export async function creditTokens(api, userId, settings, { tokens, kind, plan = null, amount = 0, note = '', by = null }) {
  const wallet = await getWallet(api, userId, settings)
  const now = Date.now()
  const next = {}
  if (plan?.type === 'monthly') {
    const stillActive = subscriptionActive(wallet, now)
    const start = stillActive ? new Date(wallet.subEndsAt).getTime() : now
    next.subTokens = (stillActive ? wallet.subTokens || 0 : 0) + tokens
    next.subPlanId = plan.id
    next.subEndsAt = new Date(start + plan.days * 86_400_000).toISOString()
  } else {
    next.paidTokens = (wallet.paidTokens || 0) + tokens
  }
  const after = { ...wallet, ...next }
  next.baseline = Math.max(balanceOf(after, now), 1)
  const saved = await api.updateDoc(COL.wallets, wallet.$id, next)
  await logCredit(api, { userId, kind, tokens, planId: plan?.id || null, amount, note, by })
  return saved
}

export const creditPlan = (api, userId, settings, plan, extra = {}) =>
  creditTokens(api, userId, settings, { tokens: plan.tokens, kind: plan.type === 'monthly' ? 'subscription' : 'pack', plan, amount: plan.price, ...extra })

/** Offres visibles par le client : nom, prix, description. Aucun nombre de jetons. */
export const publicPlans = (settings) =>
  settings.plans.filter((p) => p.active && p.tokens > 0).map(({ id, type, name, description, price }) => ({ id, type, name, description, price }))

/** Jetons facturés pour un échange : valeurs de l'API, sinon estimation à partir du texte. */
export function chargedTokens(answer, { system, history, message }) {
  const inChars = String(system || '').length + String(message || '').length + history.reduce((n, m) => n + String(m.content).length, 0)
  const tokensIn = Number.isInteger(answer.tokensIn) ? answer.tokensIn : Math.ceil(inChars / 3.5)
  const tokensOut = Number.isInteger(answer.tokensOut) ? answer.tokensOut : Math.ceil(String(answer.reply).length / 3.5)
  return { tokensIn, tokensOut }
}
