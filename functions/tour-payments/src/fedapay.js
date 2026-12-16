// functions/tour-payments/src/fedapay.js — Vanessa Tourisme
// Client minimal de l'API FedaPay. La clé secrète vient de la variable FEDAPAY_SECRET_KEY (secrète).
//   FEDAPAY_ENV   "live" (défaut) ou "sandbox"
import { HttpError } from './utils.js'

const base = () => (process.env.FEDAPAY_ENV === 'sandbox' ? 'https://sandbox-api.fedapay.com/v1' : 'https://api.fedapay.com/v1')

async function call(method, path, body) {
  const key = process.env.FEDAPAY_SECRET_KEY
  if (!key) throw new HttpError(503, 'PAYMENT_UNAVAILABLE', 'Le paiement en ligne n’est pas encore configuré.')

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 20_000)
  let res
  try {
    res = await fetch(`${base()}${path}`, {
      method,
      headers: { 'content-type': 'application/json', accept: 'application/json', authorization: `Bearer ${key}` },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    })
  } catch {
    throw new HttpError(504, 'PAYMENT_UNREACHABLE', 'Le service de paiement ne répond pas. Réessayez dans un instant.')
  } finally {
    clearTimeout(timer)
  }
  const text = await res.text()
  let data = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = null
  }
  if (!res.ok) {
    console.error(`[fedapay] ${method} ${path} -> HTTP ${res.status} ${text.slice(0, 300)}`)
    throw new HttpError(502, 'PAYMENT_ERROR', 'Le service de paiement a refusé la demande. Réessayez ou contactez-nous.')
  }
  return data
}

/** FedaPay enveloppe souvent l'objet : { "v1/transaction": {...} }. */
const unwrap = (data) => data?.['v1/transaction'] ?? data?.transaction ?? data

/** Crée la transaction puis son lien de paiement. Renvoie { id, url }. */
export async function createPayment({ amount, description, callbackUrl, reference, customer }) {
  const created = unwrap(
    await call('POST', '/transactions', {
      description,
      amount,
      currency: { iso: 'XOF' },
      callback_url: callbackUrl,
      custom_metadata: { reference },
      customer,
    }),
  )
  const id = created?.id
  if (!id) throw new HttpError(502, 'PAYMENT_ERROR', 'Réponse inattendue du service de paiement.')
  const token = await call('POST', `/transactions/${encodeURIComponent(id)}/token`)
  if (!token?.url) throw new HttpError(502, 'PAYMENT_ERROR', 'Lien de paiement indisponible.')
  return { id: String(id), url: token.url }
}

/** Relit la transaction chez FedaPay : seule source de vérité (on ne croit jamais le navigateur ni le webhook). */
export async function fetchTransaction(id) {
  const t = unwrap(await call('GET', `/transactions/${encodeURIComponent(id)}`))
  return { id: String(t?.id ?? id), status: String(t?.status || ''), amount: Number(t?.amount), reference: t?.custom_metadata?.reference || null }
}
