// scripts/setup-payments.mjs — Vanessa Tourisme, étape D (paiements FedaPay)
// 1. Crée la collection tour_orders (colonnes, index, droits : aucune pour les comptes).
// 2. Règle les variables NON secrètes de la function tour-payments (celle-ci se crée à la main, voir le guide)
//    et relance son déploiement.
// 3. Coupe le paiement simulé de tour-create-booking (PAYMENT_SIMULATION=off) et la redéploie.
// Les clés FedaPay (FEDAPAY_SECRET_KEY, FEDAPAY_WEBHOOK_SECRET) ne passent JAMAIS par ce script : vous les saisissez
// vous-même dans Appwrite, en cochant « Secret ».
// Sans option : affiche ce qui serait fait. Avec --apply : applique. Relançable sans risque.
//
//   APPWRITE_API_KEY=... node scripts/setup-payments.mjs [--apply]
import { COLLECTIONS } from './lib/schema.mjs'
import { DB, api, sleep } from './lib/rest.mjs'

const APPLY = process.argv.includes('--apply')
const IDS = ['tour_orders']
let def
let ID
const FN_PAY = process.env.FN_PAYMENTS_ID || '6b2308880031b4835f4d' // ID de la function tour-payments dans Appwrite
const FN_CREATE = '6b1f1a9a000e9d790517' // tour-create-booking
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

async function setVars(fnId, vars) {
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
          return api('PUT', `/functions/${fnId}/variables/${vid}`, { key, value })
        }
      })
  }
}
const redeploy = (fnId) =>
  change('relancer le déploiement (branche main)', () => api('POST', `/functions/${fnId}/deployments/vcs`, { type: 'branch', reference: 'main', activate: true }))

await step('function tour-payments', async () => {
  let f
  try {
    f = await api('GET', `/functions/${FN_PAY}`)
  } catch (e) {
    if (!notFound(e)) throw e
    console.log('  ABSENTE : créez d’abord la function dans Appwrite (voir le guide), avec l’ID exact « tour-payments », puis relancez ce script.')
    failures += 1
    return
  }
  const missing = ['users.read', 'documents.read', 'documents.write'].filter((x) => !(f.scopes || []).includes(x))
  if (missing.length) console.log(`  ATTENTION : cochez les scopes manquants dans Settings → Scopes : ${missing.join(', ')}`)
  if (!(f.execute || []).includes('any')) console.log('  ATTENTION : dans Settings → Execute access, ajoutez le rôle « Any » (nécessaire pour le webhook FedaPay).')
  await setVars(FN_PAY, { DATABASE_ID: DB, APP_URL: 'https://vanessa-tourisme.netlify.app', FEDAPAY_ENV: 'live' })
  await redeploy(FN_PAY)
})

await step('function tour-create-booking (coupe le paiement simulé)', async () => {
  await setVars(FN_CREATE, { PAYMENT_SIMULATION: 'off' })
  await redeploy(FN_CREATE)
})

console.log(`\n${changes} changement(s), ${failures} échec(s).`)
if (!APPLY && changes) console.log('Rien n’a été modifié. Relancez avec --apply pour appliquer.')
process.exit(failures ? 1 : 0)
