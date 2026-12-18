// functions/tour-qdrant-sync/src/chunks.js — Vanessa Tourisme
// Transforme un site ou un article en « passages » courts, cherchables dans Qdrant.
// ⚠️ Ce fichier est aussi utilisé par scripts/qdrant-tourisme.mjs (mêmes règles d'indexation).
import { createHash } from 'node:crypto'

export const COLLECTION = process.env.TOUR_QDRANT_COLLECTION || 'vanessa_tourisme'
export const DENSE_VECTOR = 'dense'
export const DENSE_MODEL = 'intfloat/multilingual-e5-small' // gratuit, 384 dimensions (même modèle que Ça Parle)
export const DENSE_SIZE = 384
export const TEXT_FIELD = 'search_text'
const MAX_CHUNK = 700

const ACCESS = { open: 'ouvert au public', on_request: 'visite sur demande, à organiser à l’avance', closed: 'fermé au public pour le moment' }
const GUIDED = { none: 'pas de visite guidée sur place', available: 'visite guidée proposée sur place' }
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()

/** Découpe un long texte en paragraphes de 700 caractères au plus. */
export function splitText(text, max = MAX_CHUNK) {
  const out = []
  let current = ''
  const push = () => {
    if (current.trim()) out.push(current.trim())
    current = ''
  }
  for (const para of String(text ?? '').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)) {
    if (para.length > max) {
      push()
      for (const sentence of para.split(/(?<=[.!?])\s+/)) {
        if ((current + ' ' + sentence).length > max) push()
        current = current ? `${current} ${sentence}` : sentence
        if (current.length > max) {
          out.push(current.slice(0, max))
          current = current.slice(max)
        }
      }
      push()
    } else if ((current + '\n' + para).length > max) {
      push()
      current = para
    } else {
      current = current ? `${current}\n${para}` : para
    }
  }
  push()
  return out
}

function parseVisit(raw) {
  try {
    const v = JSON.parse(raw || '{}')
    return { operatorName: clean(v.operatorName), operatorContact: clean(v.operatorContact), visitNote: clean(v.visitNote) }
  } catch {
    return { operatorName: '', operatorContact: '', visitNote: '' }
  }
}

/** Passages d'un site : présentation, description, histoire, comment visiter, conseils. */
export function siteChunks(site) {
  const name = clean(site.name)
  const place = [site.city, site.department].map(clean).filter(Boolean).join(', ')
  const chunks = []
  const add = (label, body) => {
    const text = String(body ?? '').trim()
    if (text) chunks.push({ label, text: `${name} (${place}) — ${label} : ${text}` })
  }

  add('Présentation', [clean(site.tagline), clean(site.summary), (site.highlights || []).map(clean).filter(Boolean).join(' ; ')].filter(Boolean).join('. '))
  splitText(site.description).forEach((p, i) => add(i === 0 ? 'Description' : `Description (suite ${i})`, p))
  splitText(site.history).forEach((p, i) => add(i === 0 ? 'Histoire' : `Histoire (suite ${i})`, p))

  const visit = parseVisit(site.visitInfo)
  add(
    'Comment visiter',
    [
      `accès : ${ACCESS[site.visitAccess] || ACCESS.open}`,
      GUIDED[site.guidedVisit] || GUIDED.none,
      visit.operatorName ? `gestionnaire : ${visit.operatorName}${visit.operatorContact ? ` (${visit.operatorContact})` : ''}` : '',
      visit.visitNote,
      site.openingHours ? `horaires : ${clean(site.openingHours)}` : '',
      `entrée : ${site.entranceFee > 0 ? `${site.entranceFee} F CFA` : 'libre'}`,
      site.practicalInfo ? clean(site.practicalInfo) : '',
    ].filter(Boolean).join('. '),
  )
  add(
    'Conseils',
    [
      site.bestMonths?.length ? `meilleurs mois : ${site.bestMonths.map((m) => MONTHS[m - 1]).filter(Boolean).join(', ')}` : '',
      clean(site.bestSeasonNote),
      site.activities?.length ? `activités : ${site.activities.map(clean).join(', ')}` : '',
      site.difficulty ? `difficulté : ${site.difficulty}` : '',
      site.avgVisitMinutes ? `durée moyenne : ${Math.round(site.avgVisitMinutes / 6) / 10} h` : '',
      site.familyFriendly ? 'adapté aux familles' : '',
      site.accessibleMobility ? 'accessible aux personnes à mobilité réduite' : '',
      clean(site.aiContext),
    ].filter(Boolean).join('. '),
  )
  return chunks
}

export function articleChunks(article) {
  const title = clean(article.title)
  return splitText(article.content).map((p, i) => ({ label: i === 0 ? 'Article' : `Article (suite ${i})`, text: `${title} — ${p}` }))
}

export function pointId(kind, docId, index) {
  const bytes = Buffer.from(createHash('sha1').update(`tourisme:${kind}:${docId}:${index}`).digest().subarray(0, 16))
  bytes[6] = (bytes[6] & 0x0f) | 0x50
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const h = bytes.toString('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

/** Points Qdrant d'un document. Un document non publié n'a aucun point. */
export function docToPoints(kind, doc) {
  if (!doc || doc.status !== 'published') return []
  const chunks = kind === 'site' ? siteChunks(doc) : articleChunks(doc)
  const siteIds = kind === 'site' ? [doc.$id] : (doc.relatedSiteIds || []).filter(Boolean)
  return chunks.map((c, i) => ({
    id: pointId(kind, doc.$id, i),
    payload: { docId: doc.$id, kind, siteIds, label: c.label, title: clean(kind === 'site' ? doc.name : doc.title), text: c.text, [TEXT_FIELD]: c.text },
    vector: { [DENSE_VECTOR]: { text: c.text, model: DENSE_MODEL } },
  }))
}

/** Appel REST à Qdrant, avec une nouvelle tentative sur les erreurs temporaires (429 / 5xx). */
export async function qdrant(method, path, body, timeoutMs = 30000) {
  const url = String(process.env.QDRANT_URL || '').replace(/\/+$/, '')
  const apiKey = process.env.QDRANT_API_KEY
  if (!url || !apiKey) throw new Error('QDRANT_URL ou QDRANT_API_KEY manquant.')
  let lastError
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const res = await fetch(`${url}${path}`, {
      method,
      headers: { 'api-key': apiKey, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    })
    const text = await res.text()
    if (res.ok) {
      try {
        return text ? JSON.parse(text) : {}
      } catch {
        return { raw: text }
      }
    }
    lastError = Object.assign(new Error(`Qdrant ${method} ${path} → ${res.status} : ${text.slice(0, 400)}`), { status: res.status })
    if (res.status !== 429 && res.status < 500) break
    await new Promise((r) => setTimeout(r, 1000))
  }
  throw lastError
}

const byDoc = (docId) => ({ filter: { must: [{ key: 'docId', match: { value: docId } }] } })

/** Remplace tous les points d'un document (supprime les anciens, ajoute les nouveaux). */
export async function replaceDoc(kind, doc) {
  await qdrant('POST', `/collections/${COLLECTION}/points/delete?wait=true`, byDoc(doc.$id))
  const points = docToPoints(kind, doc)
  for (let i = 0; i < points.length; i += 16) {
    await qdrant('PUT', `/collections/${COLLECTION}/points?wait=true`, { points: points.slice(i, i + 16) }, 45000)
  }
  return points.length
}

export const removeDoc = (docId) => qdrant('POST', `/collections/${COLLECTION}/points/delete?wait=true`, byDoc(docId))

/** Identifiants de documents présents dans Qdrant. */
export async function indexedDocIds() {
  const ids = new Set()
  let offset
  for (;;) {
    const r = await qdrant('POST', `/collections/${COLLECTION}/points/scroll`, {
      limit: 250, with_vector: false, with_payload: { include: ['docId'] }, ...(offset ? { offset } : {}),
    })
    for (const p of r.result.points) if (p.payload?.docId) ids.add(p.payload.docId)
    offset = r.result.next_page_offset
    if (!offset) break
  }
  return ids
}

export const INDEXES = [
  { field_name: 'docId', field_schema: 'keyword' },
  { field_name: 'kind', field_schema: 'keyword' },
  { field_name: 'siteIds', field_schema: 'keyword' },
  {
    field_name: TEXT_FIELD,
    field_schema: {
      type: 'text', tokenizer: 'word', lowercase: true, ascii_folding: true, min_token_len: 2,
      stemmer: { type: 'snowball', language: 'french' }, stopwords: 'french', scoring: { type: 'bm25' },
    },
  },
]
