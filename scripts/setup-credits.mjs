// scripts/setup-credits.mjs — Vanessa Tourisme, étape C (crédits Vanessa)
// 1. Crée les collections tour_wallets, tour_settings, tour_credit_log (colonnes, index, droits).
// 2. Crée les réglages par défaut (tarifs, quota offert) s'ils n'existent pas.
// 3. Règle le garde-fou journalier de tour-chat puis relance son déploiement (à lancer APRÈS « git push »).
// Sans option : affiche ce qui serait fait. Avec --apply : applique. Relançable sans risque.
//
//   APPWRITE_API_KEY=... node scripts/setup-credits.mjs [--apply]
import { COLLECTIONS } from './lib/schema.mjs'
import { DB, api, sleep } from './lib/rest.mjs'

const APPLY = process.argv.includes('--apply')
const IDS = ['tour_wallets', 'tour_settings', 'tour_credit_log']
let def
let ID
const FN_CHAT = '6b05f350003b20cab0ac' // tour-chat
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
  ID = cid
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

await step('réglages par défaut (tarifs, quota offert)', async () => {
  const { settings } = await import('./lib/credit-defaults.mjs')
  const found = await api('GET', `/databases/${DB}/collections/tour_settings/documents/billing`).catch((e) => {
    if (notFound(e) || APPLY === false) return null
    throw e
  })
  if (found) return console.log('  ok (déjà créés)')
  await change('créer les réglages par défaut', () =>
    api('POST', `/databases/${DB}/collections/tour_settings/documents`, { documentId: 'billing', data: { value: JSON.stringify(settings) }, permissions: [] }).catch((e) => {
      if (!noScope(e)) throw e
      return api('POST', `/tablesdb/${DB}/tables/tour_settings/rows`, { rowId: 'billing', data: { value: JSON.stringify(settings) }, permissions: [] })
    }),
  )
})

await step('function tour-chat', async () => {
  const vars = { CHAT_DAILY_LIMIT: '300' }
  const { variables } = await api('GET', `/functions/${FN_CHAT}/variables`)
  for (const [key, value] of Object.entries(vars)) {
    const vid = key.toLowerCase()
    const v = variables.find((x) => x.key === key || x.$id === vid)
    if (v?.value === value) console.log(`  variable ${key} : ok`)
    else if (v) await change(`variable ${key} = ${value}`, () => api('PUT', `/functions/${FN_CHAT}/variables/${v.$id}`, { key, value }))
    else await change(`variable ${key} = ${value}`, () => api('POST', `/functions/${FN_CHAT}/variables`, { variableId: vid, key, value, secret: false }))
  }
  await change('relancer le déploiement (branche main)', () =>
    api('POST', `/functions/${FN_CHAT}/deployments/vcs`, { type: 'branch', reference: 'main', activate: true }),
  )
})

console.log(`\n${changes} changement(s), ${failures} échec(s).`)
if (!APPLY && changes) console.log('Rien n’a été modifié. Relancez avec --apply pour appliquer.')
process.exit(failures ? 1 : 0)
