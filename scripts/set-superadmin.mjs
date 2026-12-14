// scripts/set-superadmin.mjs — Vanessa Tourisme, phase 2
// 1. Donne le label `superadmin` au compte ci-dessous (les autres labels sont conservés).
// 2. Ouvre les collections et buckets `tour_*` à ce label (au lieu des teams vides).
// Sans option : affiche ce qui changerait. Avec --apply : applique.
//
//   APPWRITE_API_KEY=... node scripts/set-superadmin.mjs [--apply]
const ENDPOINT = 'https://fra.cloud.appwrite.io/v1'
const PROJECT = '6aa82753000207bcf985'
const DB = '687f47880032f0fd275f'
const USER_ID = '69f9985e612229e475f7'
const EMAIL = 'seriquicinee@gmail.com'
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

const ANY = 'read("any")'
const SUPER = ['create("label:superadmin")', 'update("label:superadmin")', 'delete("label:superadmin")']
const AGENCY = 'create("label:agency")'

const COLLECTIONS = {
  '6af713dc001f1effb78f': ['tour_agencies', [ANY, ...SUPER]],
  '6af71c47001fad5a4293': ['tour_sites', [ANY, AGENCY, ...SUPER]],
  '6af7293c0010df9044ee': ['tour_guides', [ANY, AGENCY, ...SUPER]],
  '6af89b8e001ab8384ace': ['tour_offers', [ANY, AGENCY, ...SUPER]],
  '6af89fe1000cc402870d': ['tour_availabilities', [ANY, AGENCY, ...SUPER]],
  '6af8c6020033072da776': ['tour_places', [ANY, ...SUPER]],
  '6af8d1e40033374f2409': ['tour_articles', [ANY, ...SUPER]],
  '6af8b88a0001c9f826df': ['tour_payments', ['read("label:superadmin")']],
}

// Sans droit « create » sur ces buckets, aucun envoi de photo n'est possible
const BUCKETS = {
  '6af8d76b003765f1cf4b': ['photos des sites', [ANY, AGENCY, 'create("label:superadmin")']],
  '6af8d84a00198f9e6938': ['photos des guides', [ANY, AGENCY, 'create("label:superadmin")']],
  '6af8d87e0028ca47a7d3': ['photos des articles', [ANY, 'create("label:superadmin")']],
  '6af8d8a90010cd48765d': ['logos et bannières', [ANY, AGENCY, 'create("label:superadmin")']],
  '6af8d8f00003aa32cc92': ['photos des avis', [ANY, 'create("users")']],
}

// Réglages de bucket renvoyés tels quels pour ne pas les réinitialiser
const BUCKET_KEEP = [
  'name', 'fileSecurity', 'enabled', 'maximumFileSize', 'allowedFileExtensions',
  'compression', 'encryption', 'antivirus', 'transformations',
]

const same = (a = [], b = []) => a.length === b.length && a.every((x) => b.includes(x))
let changes = 0
let failures = 0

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

await step(`compte ${EMAIL}`, async () => {
  const user = await api('GET', `/users/${USER_ID}`)
  if (user.email !== EMAIL) throw new Error(`le compte ${USER_ID} a une autre adresse : rien modifié`)
  if (user.labels.includes('superadmin')) return console.log('  ok (déjà superadmin)')
  await change('ajouter le label « superadmin »', () =>
    api('PUT', `/users/${USER_ID}/labels`, { labels: [...user.labels, 'superadmin'] }),
  )
})

// Ne pas ouvrir les droits si le compte n'a pas pu être vérifié (mauvaise clé, etc.)
if (failures) {
  console.log('\nArrêt : corrigez l’erreur ci-dessus puis relancez.')
  process.exit(1)
}

// Appwrite expose les mêmes données via deux API, avec des droits de clé différents :
// « tables » (tables.read/write) et l’ancienne « collections » (collections.read/write).
const TABLE_APIS = [
  { path: (id) => `/tablesdb/${DB}/tables/${id}`, security: 'rowSecurity' },
  { path: (id) => `/databases/${DB}/collections/${id}`, security: 'documentSecurity' },
]

async function readTable(id) {
  const errors = []
  for (const source of TABLE_APIS) {
    try {
      return { ...source, table: await api('GET', source.path(id)) }
    } catch (e) {
      errors.push(e.message)
    }
  }
  throw new Error(errors.join('\n            '))
}

for (const [id, [name, permissions]] of Object.entries(COLLECTIONS)) {
  await step(name, async () => {
    const { path, security, table } = await readTable(id)
    if (same(table.$permissions, permissions)) return console.log('  ok')
    await change(`permissions [${permissions.join(', ')}]`, () =>
      api('PUT', path(id), { name: table.name, permissions, [security]: table[security], enabled: table.enabled }),
    )
  })
}

for (const [id, [name, permissions]] of Object.entries(BUCKETS)) {
  await step(`bucket ${name}`, async () => {
    const path = `/storage/buckets/${id}`
    const b = await api('GET', path)
    if (same(b.$permissions, permissions)) return console.log('  ok')
    const body = Object.fromEntries(BUCKET_KEEP.filter((k) => b[k] !== undefined).map((k) => [k, b[k]]))
    await change(`permissions [${permissions.join(', ')}]`, () => api('PUT', path, { ...body, permissions }))
  })
}

console.log(`\n${changes} changement(s), ${failures} échec(s).`)
if (!APPLY && changes) console.log('Rien n’a été modifié. Relancez avec --apply pour appliquer.')
process.exit(failures ? 1 : 0)
