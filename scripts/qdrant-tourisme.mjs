// scripts/qdrant-tourisme.mjs — Vanessa Tourisme
// 1. Crée la collection Qdrant « vanessa_tourisme » (même cluster que Ça Parle, collection à part) et ses index.
// 2. (Ré)indexe tous les sites et articles PUBLIÉS : chacun est découpé en passages cherchables.
// Sans option : affiche ce qui serait fait. Avec --apply : applique. --recreate : repart de zéro. Relançable sans risque.
//
//   QDRANT_URL=... QDRANT_API_KEY=... APPWRITE_API_KEY=... node scripts/qdrant-tourisme.mjs [--apply] [--recreate]
import { COLLECTION, DENSE_SIZE, DENSE_VECTOR, INDEXES, docToPoints, qdrant, replaceDoc } from '../functions/tour-qdrant-sync/src/chunks.js'
import { DB, api } from './lib/rest.mjs'

const APPLY = process.argv.includes('--apply')
const RECREATE = process.argv.includes('--recreate')
const SITES = process.env.VITE_APPWRITE_COLLECTION_TOUR_SITES || '6af71c47001fad5a4293'
const ARTICLES = process.env.VITE_APPWRITE_COLLECTION_TOUR_ARTICLES || '6af8d1e40033374f2409'

for (const v of ['QDRANT_URL', 'QDRANT_API_KEY']) {
  if (!process.env[v]) {
    console.error(`Variable manquante : ${v}`)
    process.exit(1)
  }
}

const info = await qdrant('GET', '/')
console.log(`Connecté à Qdrant ${info.version}`)

let exists = true
try {
  await qdrant('GET', `/collections/${COLLECTION}`)
} catch (e) {
  if (e.status === 404) exists = false
  else throw e
}

if (exists && RECREATE) {
  if (APPLY) await qdrant('DELETE', `/collections/${COLLECTION}?wait=true`)
  console.log(`${APPLY ? 'fait    ' : 'à faire '}: supprimer la collection ${COLLECTION}`)
  exists = false
}
if (!exists) {
  if (APPLY) {
    await qdrant('PUT', `/collections/${COLLECTION}?wait=true`, { vectors: { [DENSE_VECTOR]: { size: DENSE_SIZE, distance: 'Cosine' } } })
    for (const idx of INDEXES) await qdrant('PUT', `/collections/${COLLECTION}/index?wait=true`, idx)
  }
  console.log(`${APPLY ? 'fait    ' : 'à faire '}: créer la collection ${COLLECTION} et ${INDEXES.length} index`)
} else console.log(`ok      : collection ${COLLECTION} déjà créée`)

async function published(col) {
  const out = []
  let cursor = null
  for (;;) {
    const q = [`queries[]=${encodeURIComponent('{"method":"equal","attribute":"status","values":["published"]}')}`, `queries[]=${encodeURIComponent('{"method":"limit","values":[100]}')}`]
    if (cursor) q.push(`queries[]=${encodeURIComponent(JSON.stringify({ method: 'cursorAfter', values: [cursor] }))}`)
    const r = await api('GET', `/databases/${DB}/collections/${col}/documents?${q.join('&')}`)
    out.push(...r.documents)
    if (r.documents.length < 100) break
    cursor = r.documents[r.documents.length - 1].$id
  }
  return out
}

const sites = await published(SITES)
const articles = await published(ARTICLES)
let passages = 0
for (const [kind, docs] of [['site', sites], ['article', articles]]) {
  for (const doc of docs) {
    const n = docToPoints(kind, doc).length
    passages += n
    if (APPLY) await replaceDoc(kind, doc)
    console.log(`${APPLY ? 'fait    ' : 'à faire '}: ${kind} « ${doc.name || doc.title} » → ${n} passage(s)`)
  }
}
console.log(`\n${sites.length} site(s), ${articles.length} article(s), ${passages} passage(s).`)
if (!APPLY) console.log('Rien n’a été modifié. Relancez avec --apply pour appliquer.')
