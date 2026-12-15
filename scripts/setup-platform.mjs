// scripts/setup-platform.mjs — Vanessa Tourisme, nouveau modèle (plus d'agences)
// 1. Ajoute la colonne `dailyPrice` (prix par jour) aux agents de visite.
// 2. Crée la structure interne « plateforme » (équipe + fiche `platform`) dont dépend la console.
// 3. Rattache à la plateforme tout le contenu existant (sites, agents, offres, créneaux, réservations).
// 4. Donne un prix par jour de démonstration aux agents qui n'en ont pas.
// Sans option : affiche ce qui serait fait. Avec --apply : applique. Relançable sans risque.
//
//   APPWRITE_API_KEY=... node scripts/setup-platform.mjs [--apply]
import { DB, api } from './lib/rest.mjs'

const APPLY = process.argv.includes('--apply')
const OWNER_ID = '69f9985e612229e475f7' // seriquicinee@gmail.com
const TEAM = 'platform'
const AGENCY = 'platform'
const C = {
  agencies: '6af713dc001f1effb78f', sites: '6af71c47001fad5a4293', guides: '6af7293c0010df9044ee',
  offers: '6af89b8e001ab8384ace', availabilities: '6af89fe1000cc402870d', bookings: '6af8a17200257532398c',
}
const docs = (c, id = '') => `/databases/${DB}/collections/${c}/documents${id ? `/${id}` : ''}`
let failures = 0
const notFound = (e) => /404|not found|could not be found/i.test(e.message)

async function step(title, run) {
  console.log(`\n${title}`)
  try {
    await run()
  } catch (e) {
    failures += 1
    console.log(`  ÉCHEC   : ${e.message}`)
  }
}
const todo = async (label, run) => {
  if (!APPLY) return console.log(`  à faire : ${label}`)
  await run()
  console.log(`  fait    : ${label}`)
}

await step('colonne guides.dailyPrice', async () => {
  const paths = [`/tablesdb/${DB}/tables/${C.guides}/columns/dailyPrice`, `/databases/${DB}/collections/${C.guides}/attributes/dailyPrice`]
  for (const path of paths) {
    try {
      await api('GET', path)
      return console.log('  ok')
    } catch (e) {
      if (!notFound(e) && !/missing scope/i.test(e.message)) throw e
    }
  }
  await todo('créer la colonne dailyPrice (entier, facultatif)', async () => {
    try {
      await api('POST', `/tablesdb/${DB}/tables/${C.guides}/columns/integer`, { key: 'dailyPrice', required: false, min: 0 })
    } catch (e) {
      if (!/missing scope/i.test(e.message)) throw e
      await api('POST', `/databases/${DB}/collections/${C.guides}/attributes/integer`, { key: 'dailyPrice', required: false, min: 0 })
    }
    await new Promise((r) => setTimeout(r, 4000)) // le temps qu'Appwrite la rende disponible
  })
})

await step('équipe « plateforme »', async () => {
  try {
    await api('GET', `/teams/${TEAM}`)
    console.log('  ok')
  } catch (e) {
    if (!notFound(e)) throw e
    await todo('créer l’équipe', () => api('POST', '/teams', { teamId: TEAM, name: 'Vanessa Tourisme', roles: ['owner', 'admin', 'staff', 'guide'] }))
  }
  try {
    const { memberships } = await api('GET', `/teams/${TEAM}/memberships`)
    if (memberships.some((m) => m.userId === OWNER_ID)) return console.log('  ok (propriétaire déjà membre)')
  } catch (e) {
    if (!notFound(e)) throw e
  }
  await todo('ajouter le superadmin comme propriétaire', () => api('POST', `/teams/${TEAM}/memberships`, { userId: OWNER_ID, roles: ['owner'] }))
})

await step('fiche plateforme', async () => {
  try {
    await api('GET', docs(C.agencies, AGENCY))
    return console.log('  ok')
  } catch (e) {
    if (!notFound(e)) throw e
  }
  await todo('créer la fiche « Vanessa Tourisme »', () =>
    api('POST', docs(C.agencies), {
      documentId: AGENCY,
      data: {
        name: 'Vanessa Tourisme', slug: 'plateforme', teamId: TEAM, primaryColor: '#008751', currency: 'XOF',
        commissionRate: 0, licenseStatus: 'active', isActive: true, licenseStartsAt: new Date().toISOString(),
      },
      permissions: ['read("any")', 'update("label:superadmin")', 'delete("label:superadmin")'],
    }),
  )
})

for (const key of ['sites', 'guides', 'offers', 'availabilities', 'bookings']) {
  await step(`rattachement : ${key}`, async () => {
    const stray = []
    for (let offset = 0; ; offset += 100) {
      const page = await api('GET', `${docs(C[key])}?queries[]=${encodeURIComponent(JSON.stringify({ method: 'limit', values: [100] }))}&queries[]=${encodeURIComponent(JSON.stringify({ method: 'offset', values: [offset] }))}`)
      const list = page.documents ?? []
      stray.push(...list.filter((d) => d.agencyId !== AGENCY))
      if (list.length < 100) break
    }
    if (stray.length === 0) return console.log('  ok')
    await todo(`${stray.length} élément(s) à rattacher`, async () => {
      for (const d of stray) await api('PATCH', docs(C[key], d.$id), { data: { agencyId: AGENCY } })
    })
  })
}

await step('prix par jour de démonstration', async () => {
  const { documents } = await api('GET', docs(C.guides))
  const missing = documents.filter((g) => g.dailyPrice == null)
  if (missing.length === 0) return console.log('  ok')
  const prices = [25000, 30000]
  await todo(`${missing.length} agent(s) sans prix (démo : ${prices.join(' / ')} FCFA)`, async () => {
    for (const [i, g] of missing.entries()) await api('PATCH', docs(C.guides, g.$id), { data: { dailyPrice: prices[i % prices.length] } })
  })
})

console.log(failures ? `\n${failures} échec(s).` : APPLY ? '\nTerminé.' : '\nRien n’a été modifié. Relancez avec --apply pour appliquer.')
process.exit(failures ? 1 : 0)
