// scripts/fix-appwrite.mjs — Vanessa Tourisme, phase 1
// Corrige la configuration Appwrite. Ne touche QUE les collections `tour_*` et les functions `tour-*`.
// Sans option : affiche ce qui changerait. Avec --apply : applique.
//
//   APPWRITE_API_KEY=... node scripts/fix-appwrite.mjs [--apply]
const ENDPOINT = 'https://fra.cloud.appwrite.io/v1'
const PROJECT = '6aa82753000207bcf985'
const DB = '687f47880032f0fd275f'
const KEY = process.env.APPWRITE_API_KEY
const APPLY = process.argv.includes('--apply')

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
  if (!res.ok) throw new Error(`${res.status} ${data?.message || text}`)
  return data
}

const SUPER = 'team:6af717e7000b8708260e'
const AGENCY_TEAM = 'team:6af717d500156d551c74'

/* ---------- 1. Permissions des collections ---------- */
// documentSecurity = true : chaque document porte ses propres droits (posés par le site et les functions)
const COLLECTIONS = {
  '6af8bebe003a05a739ce': ['tour_conversations', []],
  '6af8c10b0002a83cd644': ['tour_messages', []],
  '6af7193000348695e341': ['tour_profiles', ['create("users")']],
  '6af8a17200257532398c': ['tour_bookings', []],
  '6af8bae50022e76248c2': ['tour_reviews', []],
  '6af8d5720023b6896136': ['tour_notifications', []],
  '6af8b88a0001c9f826df': ['tour_payments', [`read("${SUPER}")`, `read("${AGENCY_TEAM}")`]],
  '6af713dc001f1effb78f': [
    'tour_agencies',
    ['read("any")', `create("${SUPER}")`, `update("${SUPER}")`, `delete("${SUPER}")`],
  ],
}

/* ---------- 2. Droits des functions ---------- */
const BASE = ['users.read', 'documents.read', 'documents.write']
const WITH_TEAMS = [...BASE, 'teams.read']
const FUNCTIONS = {
  '6b05f350003b20cab0ac': ['tour-chat', BASE],
  '6b1f1a9a000e9d790517': ['tour-create-booking', BASE],
  '6b1f1ce8000dffe9a1a1': ['tour-booking-status', WITH_TEAMS],
  '6b1f1e9f0011b1b36049': ['tour-review', WITH_TEAMS],
  '6b1f21010028b3cd4e7d': ['tour-notify', WITH_TEAMS],
  '6b1f2a4b002fd05c2658': ['tour-reminders', BASE],
}

// tour-notify ne doit réagir qu'aux réservations, pas à toute la base partagée avec Ça Parle
const BOOKING_EVENT = `databases.${DB}.collections.6af8a17200257532398c.documents.*`
const EVENTS = { '6b1f21010028b3cd4e7d': [`${BOOKING_EVENT}.create`, `${BOOKING_EVENT}.update`] }

// Champs renvoyés tels quels : un oubli effacerait le réglage (dont le lien GitHub)
const KEEP = [
  'name', 'runtime', 'execute', 'events', 'schedule', 'timeout', 'enabled', 'logging', 'entrypoint',
  'commands', 'scopes', 'installationId', 'providerRepositoryId', 'providerBranch',
  'providerSilentMode', 'providerRootDirectory', 'providerBranches', 'providerPaths',
  'buildSpecification', 'runtimeSpecification', 'deploymentRetention',
]

const same = (a = [], b = []) => a.length === b.length && a.every((x) => b.includes(x))
let changes = 0
let failures = 0

async function change(label, run) {
  changes += 1
  if (!APPLY) return console.log(`  à faire : ${label}`)
  try {
    await run()
    console.log(`  fait    : ${label}`)
  } catch (e) {
    failures += 1
    console.log(`  ÉCHEC   : ${label} -> ${e.message}`)
  }
}

async function step(title, run) {
  console.log(`\n${title}`)
  try {
    await run()
  } catch (e) {
    failures += 1
    console.log(`  ÉCHEC   : ${e.message}`)
  }
}

for (const [id, [name, permissions]] of Object.entries(COLLECTIONS)) {
  await step(name, async () => {
    const path = `/databases/${DB}/collections/${id}`
    const c = await api('GET', path)
    if (same(c.$permissions, permissions) && c.documentSecurity === true) return console.log('  ok')
    await change(`permissions [${permissions.join(', ') || 'aucune'}], sécurité par document activée`, () =>
      api('PUT', path, { name: c.name, permissions, documentSecurity: true, enabled: c.enabled }),
    )
  })
}

await step('tour_places : liste des types de lieux', async () => {
  const path = `/databases/${DB}/collections/6af8c6020033072da776/attributes`
  const a = await api('GET', `${path}/type`)
  if (!a.elements.includes('bar_club, hotel')) return console.log('  ok')
  const elements = a.elements.flatMap((e) => e.split(',').map((x) => x.trim()))
  await change('séparer « bar_club » et « hotel »', () =>
    api('PATCH', `${path}/enum/type`, { elements, required: a.required, default: a.default ?? null }),
  )
})

for (const [id, [name, scopes]] of Object.entries(FUNCTIONS)) {
  await step(name, async () => {
    const f = await api('GET', `/functions/${id}`)
    const events = EVENTS[id] ?? f.events
    if (same(f.scopes, scopes) && same(f.events, events) && f.logging) return console.log('  ok')
    const body = Object.fromEntries(KEEP.filter((k) => f[k] !== undefined).map((k) => [k, f[k]]))
    await change(`scopes [${scopes.join(', ')}], journaux activés${EVENTS[id] ? ', événements limités aux réservations' : ''}`, () =>
      api('PUT', `/functions/${id}`, { ...body, scopes, events, logging: true }),
    )
  })
}

await step('tour-chat : adresse de vanessa-api', async () => {
  const path = '/functions/6b05f350003b20cab0ac/variables'
  const { variables } = await api('GET', path)
  const v = variables.find((x) => x.key === 'VANESSA_API_URL')
  const url = 'https://api.kinemaplus.com/v1'
  if (v?.value === url) return console.log('  ok')
  if (!v) throw new Error('variable VANESSA_API_URL introuvable')
  await change(`VANESSA_API_URL = ${url}`, () => api('PUT', `${path}/${v.$id}`, { key: v.key, value: url }))
})

console.log(`\n${changes} changement(s), ${failures} échec(s).`)
if (!APPLY && changes) console.log('Rien n’a été modifié. Relancez avec --apply pour appliquer.')
process.exit(failures ? 1 : 0)
