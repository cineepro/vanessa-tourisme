// scripts/secure-ca-parle.mjs — Vanessa Tourisme / Ça Parle (même projet Appwrite)
// Ferme les droits trop larges de trois tables de Ça Parle, SANS toucher à ce que l'app utilise :
//   • users               : retire update("users") au niveau de la table. Avant, tout compte connecté pouvait
//                           modifier la ligne de n'importe quel autre (solde, modérateur, bannissement...).
//                           Chacun garde le droit de modifier SA ligne (droits portés par chaque ligne).
//                           read("users") et create("users") restent : l'app lit les avatars, la réputation
//                           et la recherche de profils, et crée le profil à l'inscription.
//   • transactions        : toutes les lignes ont des droits vides et le code de Ça Parle ne l'utilise jamais
//                           côté navigateur → plus aucun droit pour les comptes (seules les functions y accèdent).
//   • vanessa_user_memory : idem (mémoire de Vanessa, utilisée par des functions).
// Sans option : aperçu. Avec --apply : applique et écrit un fichier de sauvegarde des anciens droits.
//
//   APPWRITE_API_KEY=... node scripts/secure-ca-parle.mjs [--apply]
import { writeFileSync } from 'node:fs'
import { DB, api } from './lib/rest.mjs'

const APPLY = process.argv.includes('--apply')
const TARGETS = [
  { id: '69d456ee0037ec28f8ef', name: 'users', keep: ['create("users")', 'read("users")'] },
  { id: '69d45401002546121644', name: 'transactions', keep: [] },
  { id: 'vanessa_user_memory', name: 'vanessa_user_memory', keep: [] },
]
const noScope = (e) => /missing scope/i.test(e.message)
let failures = 0
const backup = {}

for (const t of TARGETS) {
  console.log(`\n${t.name}`)
  try {
    let mode = 'tables'
    let table
    try {
      table = await api('GET', `/tablesdb/${DB}/tables/${t.id}`)
    } catch (e) {
      if (!noScope(e)) throw e
      mode = 'legacy'
      table = await api('GET', `/databases/${DB}/collections/${t.id}`)
    }
    const before = table.$permissions || []
    backup[t.name] = { id: t.id, permissions: before }
    const same = before.length === t.keep.length && before.every((p) => t.keep.includes(p))
    console.log(`  avant   : ${JSON.stringify(before)}`)
    console.log(`  après   : ${JSON.stringify(t.keep)}`)
    if (same) {
      console.log('  ok (déjà fait)')
      continue
    }
    if (!APPLY) {
      console.log('  à faire : mettre à jour les droits')
      continue
    }
    if (mode === 'tables') {
      await api('PUT', `/tablesdb/${DB}/tables/${t.id}`, { name: table.name, permissions: t.keep, rowSecurity: table.rowSecurity, enabled: table.enabled })
    } else {
      await api('PUT', `/databases/${DB}/collections/${t.id}`, { name: table.name, permissions: t.keep, documentSecurity: table.documentSecurity, enabled: table.enabled })
    }
    console.log('  fait')
  } catch (e) {
    failures += 1
    console.log(`  ÉCHEC   : ${e.message}`)
  }
}

if (APPLY && Object.keys(backup).length) {
  const file = `permissions-ca-parle-avant.json`
  writeFileSync(file, JSON.stringify(backup, null, 2))
  console.log(`\nAnciens droits sauvegardés dans ${file} (ne pas l’ajouter à git).`)
}
console.log(`\n${failures} échec(s).`)
if (!APPLY) console.log('Rien n’a été modifié. Relancez avec --apply pour appliquer.')
process.exit(failures ? 1 : 0)
