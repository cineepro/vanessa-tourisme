// scripts/create-agency-function.mjs — Vanessa Tourisme, phase 4
// Crée la function `tour-agency-admin` (reliée au même dépôt GitHub que les autres) et la déploie.
// À lancer APRÈS avoir poussé le code sur GitHub. Relançable sans risque.
//
//   APPWRITE_API_KEY=... node scripts/create-agency-function.mjs
const ENDPOINT = 'https://fra.cloud.appwrite.io/v1'
const PROJECT = '6aa82753000207bcf985'
const KEY = process.env.APPWRITE_API_KEY
const ID = 'tour-agency-admin'
const MODEL = '6b1f1ce8000dffe9a1a1' // tour-booking-status : on reprend sa connexion GitHub
const VARIABLES = { DATABASE_ID: '687f47880032f0fd275f', COLLECTION_TOUR_AGENCIES: '6af713dc001f1effb78f' }

if (!KEY) {
  console.error('APPWRITE_API_KEY manquante.')
  process.exit(1)
}

async function api(method, path, body) {
  const res = await fetch(ENDPOINT + path, {
    method,
    headers: { 'content-type': 'application/json', 'x-appwrite-project': PROJECT, 'x-appwrite-key': KEY },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  const data = text ? JSON.parse(text) : null
  if (!res.ok) throw Object.assign(new Error(`${res.status} ${data?.message || text}`), { status: res.status })
  return data
}

try {
  const existing = await api('GET', `/functions/${ID}`).catch((e) => {
    if (e.status === 404) return null
    throw e
  })

  if (existing) console.log('function déjà créée')
  else {
    const m = await api('GET', `/functions/${MODEL}`)
    await api('POST', '/functions', {
      functionId: ID,
      name: ID,
      runtime: m.runtime,
      execute: ['users'],
      timeout: 30,
      enabled: true,
      logging: true,
      entrypoint: 'src/main.js',
      commands: 'npm install',
      scopes: ['users.read', 'users.write', 'teams.read', 'teams.write', 'documents.read', 'documents.write'],
      installationId: m.installationId,
      providerRepositoryId: m.providerRepositoryId,
      providerBranch: m.providerBranch,
      providerRootDirectory: `./functions/${ID}`,
      providerSilentMode: false,
    })
    console.log('function créée')
  }

  const { variables } = await api('GET', `/functions/${ID}/variables`)
  for (const [key, value] of Object.entries(VARIABLES)) {
    if (variables.some((v) => v.key === key)) continue
    await api('POST', `/functions/${ID}/variables`, { variableId: key.toLowerCase(), key, value, secret: false })
    console.log(`variable ${key} ajoutée`)
  }

  await api('POST', `/functions/${ID}/deployments/vcs`, { type: 'branch', reference: 'main', activate: true })
  console.log('déploiement lancé : il est prêt en 1 à 3 minutes (console Appwrite > Functions).')
} catch (e) {
  console.error(`ÉCHEC : ${e.message}`)
  process.exit(1)
}
