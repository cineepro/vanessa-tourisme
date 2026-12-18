// functions/tour-chat/src/qdrant.js — Vanessa Tourisme
// Recherche des passages utiles (sites, articles) dans Qdrant : le SENS (embeddings multilingues) et les MOTS (BM25 français)
// sont cherchés en parallèle puis fusionnés (RRF). Seuls quelques passages partent vers Claude, pas tout le catalogue.
// Variables : QDRANT_URL, QDRANT_API_KEY (Secret), TOUR_QDRANT_COLLECTION (défaut : vanessa_tourisme).
// Lève une erreur si Qdrant ne répond pas : l'appelant se rabat alors sur l'ancienne sélection (context.js).
const DENSE_VECTOR = 'dense'
const DENSE_MODEL = 'intfloat/multilingual-e5-small'
const TEXT_FIELD = 'search_text'
const RRF_K = 60

export const qdrantEnabled = () => Boolean(process.env.QDRANT_URL && process.env.QDRANT_API_KEY)

async function query(body, timeoutMs) {
  const url = String(process.env.QDRANT_URL).replace(/\/+$/, '')
  const collection = process.env.TOUR_QDRANT_COLLECTION || 'vanessa_tourisme'
  const res = await fetch(`${url}/collections/${collection}/points/query`, {
    method: 'POST',
    headers: { 'api-key': process.env.QDRANT_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!res.ok) throw new Error(`Qdrant a répondu ${res.status} : ${(await res.text()).slice(0, 200)}`)
  return (await res.json()).result.points
}

/** Texte cherché : la question ; si elle est très courte (« et le prix ? »), on y ajoute le message précédent. */
export function searchText(message, history = []) {
  const q = String(message || '').trim()
  if (q.length >= 25) return q
  const previous = [...history].reverse().find((m) => m.role === 'user')
  return previous ? `${String(previous.content).slice(0, 200)} ${q}` : q
}

async function hybrid(text, filter, limit, timeoutMs) {
  const withFilter = filter ? { filter } : {}
  const [dense, bm25] = await Promise.all([
    query({ query: { text, model: DENSE_MODEL }, using: DENSE_VECTOR, ...withFilter, limit: 20, with_payload: true }, timeoutMs),
    query({ query: { text }, using: TEXT_FIELD, ...withFilter, limit: 20, with_payload: true }, timeoutMs),
  ])
  const byId = new Map()
  const add = (points) =>
    points.forEach((p, i) => {
      const e = byId.get(p.id) || { id: p.id, ...p.payload, fused: 0 }
      e.fused += 1 / (RRF_K + i + 1)
      byId.set(p.id, e)
    })
  add(dense)
  add(bm25)
  return [...byId.values()].sort((a, b) => b.fused - a.fused).slice(0, limit)
}

/**
 * Passages les plus utiles. `siteId` : fiche ouverte par le touriste (ses passages passent en priorité).
 * Renvoie [{ docId, kind, siteIds, title, label, text }], du plus utile au moins utile (au plus `limit`).
 */
export async function searchTourism(text, { siteId = null, limit = 5, timeoutMs = 4000 } = {}) {
  const q = String(text || '').trim()
  if (!q) return []
  const general = await hybrid(q, null, limit, timeoutMs)
  if (!siteId) return general
  const own = await hybrid(q, { must: [{ key: 'docId', match: { value: siteId } }] }, 3, timeoutMs)
  const seen = new Set()
  return [...own, ...general].filter((h) => (seen.has(h.id) ? false : seen.add(h.id))).slice(0, limit)
}
