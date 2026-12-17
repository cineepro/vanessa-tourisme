// scripts/setup-sites-info.mjs — Vanessa Tourisme, étape E (Vanessa guide d'information)
// 1. Ajoute à la collection des sites les colonnes « possibilité de visite » :
//    visitAccess, guidedVisit, operatorName, operatorContact, visitNote.
// 2. Renseigne ces champs sur les 4 sites de démonstration (seulement s'ils sont encore vides).
// Sans option : affiche ce qui serait fait. Avec --apply : applique. Relançable sans risque.
//
//   APPWRITE_API_KEY=... node scripts/setup-sites-info.mjs [--apply]
import { COLLECTIONS } from './lib/schema.mjs'
import { DB, api, getOrNull, sleep } from './lib/rest.mjs'

const APPLY = process.argv.includes('--apply')
const IDS = ['tour_sites']
let def
let ID
let failures = 0
let changes = 0
const notFound = (e) => e.status === 404 || /not found|could not be found/i.test(e.message)
const noScope = (e) => /missing scope/i.test(e.message)

async function step(title, run) {
  console.log(`\n${title}`)
  try {
    await run()
  } catch (e) {
    failures += 1
    console.log(`  ÉCHEC   : ${e.message}`)
  }
}
async function change(label, run) {
  changes += 1
  if (!APPLY) return console.log(`  à faire : ${label}`)
  await run()
  console.log(`  fait    : ${label}`)
}

/* Deux API équivalentes (tables / collections), aux droits de clé différents : on prend celle qui répond. */
const API = {
  get tables() { return { base: `/tablesdb/${DB}/tables/${ID}`, list: 'columns', cols: 'columns', idxField: 'columns' } },
  get legacy() { return { base: `/databases/${DB}/collections/${ID}`, list: 'attributes', cols: 'attributes', idxField: 'attributes' } },
}
let mode = null

async function detect() {
  for (const m of ['tables', 'legacy']) {
    try {
      const c = await api('GET', API[m].base)
      return { mode: m, exists: Boolean(c) }
    } catch (e) {
      if (notFound(e)) return { mode: m, exists: false }
      if (!noScope(e)) throw e
    }
  }
  throw new Error('la clé API n’a ni les droits « tables » ni « collections ».')
}

function columnBody(a) {
  const body = { key: a.key, required: a.required === true }
  if (!body.required && a.default !== undefined) body.default = a.default
  if (a.type === 'string') body.size = a.size
  if (a.type === 'enum') body.elements = a.elements
  if (a.type === 'integer') {
    if (a.min !== undefined) body.min = a.min
    if (a.max !== undefined) body.max = a.max
  }
  return body
}

for (const cid of IDS) {
  def = COLLECTIONS.find((c) => c.id === cid)
  ID = process.env.VITE_APPWRITE_COLLECTION_TOUR_SITES || '6af71c47001fad5a4293' // collection réelle des sites
  mode = null
  await step(`collection ${ID}`, async () => {
    const found = await detect()
    mode = found.mode
    const { base } = API[mode]
    if (!found.exists) {
      await change('créer la collection', () =>
        mode === 'tables'
          ? api('POST', `/tablesdb/${DB}/tables`, { tableId: ID, name: def.name, permissions: def.permissions, rowSecurity: true })
          : api('POST', `/databases/${DB}/collections`, { collectionId: ID, name: def.name, permissions: def.permissions, documentSecurity: true }),
      )
    } else console.log('  ok (déjà créée)')

    const have = new Set()
    if (found.exists) {
      const list = await api('GET', `${base}/${API[mode].list}?queries[]=${encodeURIComponent('{"method":"limit","values":[100]}')}`)
      ;(list[API[mode].list] || []).forEach((c) => have.add(c.key))
    }
    const missing = def.attributes.filter((a) => !have.has(a.key))
    if (missing.length === 0) console.log('  colonnes : ok')
    for (const a of missing) {
      const type = a.type === 'integer' ? 'integer' : a.type
      await change(`colonne ${a.key} (${a.type})`, () => api('POST', `${base}/${API[mode].cols}/${type}`, columnBody(a)))
    }

    if (APPLY && missing.length > 0) {
      for (let i = 0; i < 60; i += 1) {
        const list = await api('GET', `${base}/${API[mode].list}?queries[]=${encodeURIComponent('{"method":"limit","values":[100]}')}`)
        if ((list[API[mode].list] || []).length >= def.attributes.length && list[API[mode].list].every((c) => c.status === 'available')) break
        await sleep(2000)
      }
    }

    const haveIdx = new Set()
    if (found.exists) {
      const list = await api('GET', `${base}/indexes`)
      ;(list.indexes || []).forEach((x) => haveIdx.add(x.key))
    }
    for (const x of def.indexes.filter((i) => !haveIdx.has(i.key))) {
      await change(`index ${x.key}`, () => api('POST', `${base}/indexes`, { key: x.key, type: x.type, [API[mode].idxField]: x.attributes }))
    }
  })
}


const DEMO = {
  demo_site_ouidah: { visitAccess: 'open', guidedVisit: 'available', operatorName: 'Gestionnaire local (démo)', operatorContact: '', visitNote: 'Des guides locaux accueillent les visiteurs sur place. Prévoir environ 3 h.' },
  demo_site_ganvie: { visitAccess: 'open', guidedVisit: 'none', operatorName: '', operatorContact: '', visitNote: 'La visite se fait en pirogue depuis l’embarcadère d’Abomey-Calavi. Négociez le tarif avant d’embarquer ; un agent de visite peut vous accompagner.' },
  demo_site_abomey: { visitAccess: 'open', guidedVisit: 'available', operatorName: 'Musée historique d’Abomey (démo)', operatorContact: '', visitNote: 'Visite guidée proposée à l’entrée du musée.' },
  demo_site_pendjari: { visitAccess: 'on_request', guidedVisit: 'none', operatorName: 'Gestion du parc de la Pendjari (démo)', operatorContact: '', visitNote: 'L’accès au parc se prépare à l’avance auprès du gestionnaire. Un agent de visite peut vous accompagner depuis Tanguiéta.' },
}
await step('sites de démonstration (infos de visite)', async () => {
  const docBase = mode === 'tables' ? `/tablesdb/${DB}/tables/${ID}/rows` : `/databases/${DB}/collections/${ID}/documents`
  for (const [id, values] of Object.entries(DEMO)) {
    const doc = await getOrNull(`${docBase}/${id}`)
    if (!doc) { console.log(`  ${id} : absent (ignoré)`); continue }
    if (doc.guidedVisit && doc.visitAccess && doc.visitNote) { console.log(`  ${id} : déjà renseigné`); continue }
    const data = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== ''))
    await change(`renseigner ${id}`, () => api('PATCH', `${docBase}/${id}`, mode === 'tables' ? { data } : { data }))
  }
})

console.log(`\n${changes} changement(s), ${failures} échec(s).`)
if (!APPLY && changes) console.log('Rien n’a été modifié. Relancez avec --apply pour appliquer.')
process.exit(failures ? 1 : 0)
