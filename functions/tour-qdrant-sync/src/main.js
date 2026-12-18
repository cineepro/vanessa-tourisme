// functions/tour-qdrant-sync/src/main.js — Vanessa Tourisme
// Tient l'index Qdrant (collection « vanessa_tourisme ») à jour avec les sites et les articles publiés.
//  - Déclenchée PAR ÉVÉNEMENT (création / modification / suppression d'un site ou d'un article) : met à jour ses passages.
//  - Déclenchée PAR PLANNING (cron, ex. « 0 3 * * * ») : resynchronise tout, filet de sécurité (et garde le cluster actif).
// Personne ne doit pouvoir l'appeler depuis l'application : laissez « Execute access » vide.
// Variables : QDRANT_URL, QDRANT_API_KEY (Secret), DATABASE_ID, COLLECTION_TOUR_SITES, COLLECTION_TOUR_ARTICLES
//             (+ APPWRITE_API_KEY seulement si la clé automatique de la function ne suffit pas).
import { COLLECTION, removeDoc, replaceDoc, indexedDocIds } from './chunks.js'

const env = process.env
const DB = env.DATABASE_ID
const SITES = env.COLLECTION_TOUR_SITES || 'tour_sites'
const ARTICLES = env.COLLECTION_TOUR_ARTICLES || 'tour_articles'

async function listPublished(col, key) {
  const endpoint = String(env.APPWRITE_FUNCTION_API_ENDPOINT || '').replace(/\/+$/, '')
  const docs = []
  let cursor = null
  for (;;) {
    const params = new URLSearchParams()
    for (const q of [{ method: 'equal', attribute: 'status', values: ['published'] }, { method: 'limit', values: [100] }, ...(cursor ? [{ method: 'cursorAfter', values: [cursor] }] : [])]) {
      params.append('queries[]', JSON.stringify(q))
    }
    const res = await fetch(`${endpoint}/databases/${DB}/collections/${col}/documents?${params}`, {
      headers: { 'X-Appwrite-Project': env.APPWRITE_FUNCTION_PROJECT_ID, 'X-Appwrite-Key': key },
      signal: AbortSignal.timeout(20000),
    })
    if (!res.ok) throw new Error(`Appwrite ${res.status} : ${(await res.text()).slice(0, 300)}`)
    const page = (await res.json()).documents || []
    docs.push(...page)
    if (page.length < 100) break
    cursor = page[page.length - 1].$id
  }
  return docs
}

export default async ({ req, res, log, error }) => {
  const event = String(req.headers['x-appwrite-event'] || '')
  try {
    if (event) {
      // Événement : databases.<db>.collections.<col>.documents.<id>.<create|update|delete> (ou tables / rows)
      const action = event.split('.').pop()
      // Appwrite peut annoncer le même événement en « collections/documents » ou en « tables/rows » : on accepte les deux.
      const inTable = (id) => event.includes(`.collections.${id}.`) || event.includes(`.tables.${id}.`)
      const kind = inTable(SITES) ? 'site' : inTable(ARTICLES) ? 'article' : null
      let doc = null
      try {
        doc = req.bodyJson ?? JSON.parse(req.body || '{}')
      } catch {
        /* corps illisible */
      }
      if (!kind || !doc?.$id || !['create', 'update', 'delete'].includes(action)) {
        log(`Événement ignoré : ${event}`)
        return res.json({ success: true, ignored: true })
      }
      if (action === 'delete') {
        await removeDoc(doc.$id)
        log(`${kind} ${doc.$id} retiré de l'index.`)
        return res.json({ success: true, action: 'deleted' })
      }
      const n = await replaceDoc(kind, doc)
      log(`${kind} ${doc.$id} : ${n} passage(s) indexé(s) (${doc.status}).`)
      return res.json({ success: true, action: 'indexed', passages: n })
    }

    // Planning : tout resynchroniser
    const key = req.headers['x-appwrite-key'] || env.APPWRITE_API_KEY
    if (!key) throw new Error('Aucune clé Appwrite disponible (cochez les scopes documents.read de la function).')
    const [sites, articles] = await Promise.all([listPublished(SITES, key), listPublished(ARTICLES, key)])
    let passages = 0
    for (const s of sites) passages += await replaceDoc('site', s)
    for (const a of articles) passages += await replaceDoc('article', a)
    const keep = new Set([...sites, ...articles].map((d) => d.$id))
    let removed = 0
    for (const id of await indexedDocIds()) {
      if (!keep.has(id)) {
        await removeDoc(id)
        removed += 1
      }
    }
    log(`Resynchronisation ${COLLECTION} : ${sites.length} site(s), ${articles.length} article(s), ${passages} passage(s), ${removed} document(s) retiré(s).`)
    return res.json({ success: true, sites: sites.length, articles: articles.length, passages, removed })
  } catch (e) {
    error(`Synchronisation Qdrant échouée : ${e.message}`)
    return res.json({ success: false, error: e.message }, 500)
  }
}
