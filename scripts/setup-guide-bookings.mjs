// scripts/setup-guide-bookings.mjs — Vanessa Tourisme, étape B (agents réservables à la journée)
// 1. Crée la collection `tour_guide_bookings` (colonnes, index, droits) d'après scripts/lib/schema.mjs.
// 2. Ajoute les variables et événements des functions tour-create-booking et tour-notify.
// 3. Relance leur déploiement depuis GitHub (à lancer APRÈS « git push »).
// Sans option : affiche ce qui serait fait. Avec --apply : applique. Relançable sans risque.
//
//   APPWRITE_API_KEY=... node scripts/setup-guide-bookings.mjs [--apply]
import { COLLECTIONS } from './lib/schema.mjs'
import { DB, api, sleep } from './lib/rest.mjs'

const APPLY = process.argv.includes('--apply')
const def = COLLECTIONS.find((c) => c.id === 'tour_guide_bookings')
const ID = def.id
const FN_CREATE = '6b1f1a9a000e9d790517' // tour-create-booking
const FN_NOTIFY = '6b1f21010028b3cd4e7d' // tour-notify
const KEEP = [
  'name', 'runtime', 'execute', 'events', 'schedule', 'timeout', 'enabled', 'logging', 'entrypoint',
  'commands', 'scopes', 'installationId', 'providerRepositoryId', 'providerBranch',
  'providerSilentMode', 'providerRootDirectory', 'providerBranches', 'providerPaths',
  'buildSpecification', 'runtimeSpecification', 'deploymentRetention',
]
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
  tables: { base: `/tablesdb/${DB}/tables/${ID}`, list: 'columns', cols: 'columns', idxField: 'columns' },
  legacy: { base: `/databases/${DB}/collections/${ID}`, list: 'attributes', cols: 'attributes', idxField: 'attributes' },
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

for (const [fnId, name, vars, extraEvents] of [
  [FN_CREATE, 'tour-create-booking', { COLLECTION_TOUR_GUIDE_BOOKINGS: ID, PAYMENT_SIMULATION: 'on' }, []],
  [FN_NOTIFY, 'tour-notify', { COLLECTION_TOUR_GUIDE_BOOKINGS: ID }, [`databases.${DB}.collections.${ID}.documents.*.create`, `databases.${DB}.collections.${ID}.documents.*.update`]],
]) {
  await step(`function ${name}`, async () => {
    const f = await api('GET', `/functions/${fnId}`)
    const { variables } = await api('GET', `/functions/${fnId}/variables`)
    for (const [key, value] of Object.entries(vars)) {
      const vid = key.toLowerCase()
      const v = variables.find((x) => x.key === key || x.$id === vid)
      if (v?.value === value) console.log(`  variable ${key} : ok`)
      else if (v) await change(`variable ${key} = ${value}`, () => api('PUT', `/functions/${fnId}/variables/${v.$id}`, { key, value }))
      else
        await change(`variable ${key} = ${value}`, async () => {
          try {
            return await api('POST', `/functions/${fnId}/variables`, { variableId: vid, key, value, secret: false })
          } catch (e) {
            if (e.status !== 409) throw e
            // elle existe déjà (coupure réseau précédente) : on la met à jour
            return api('PUT', `/functions/${fnId}/variables/${vid}`, { key, value })
          }
        })
    }
    const missingEvents = extraEvents.filter((e) => !(f.events || []).includes(e))
    if (missingEvents.length > 0) {
      const body = Object.fromEntries(KEEP.filter((k) => f[k] !== undefined).map((k) => [k, f[k]]))
      await change(`événements des réservations d’agents`, () => api('PUT', `/functions/${fnId}`, { ...body, events: [...(f.events || []), ...missingEvents] }))
    } else if (extraEvents.length) console.log('  événements : ok')
    if (changes > 0 || process.argv.includes('--redeploy')) {
      await change('relancer le déploiement (branche main)', () =>
        api('POST', `/functions/${fnId}/deployments/vcs`, { type: 'branch', reference: 'main', activate: true }),
      )
    }
  })
}

console.log(`\n${changes} changement(s), ${failures} échec(s).`)
if (!APPLY && changes) console.log('Rien n’a été modifié. Relancez avec --apply pour appliquer.')
process.exit(failures ? 1 : 0)
