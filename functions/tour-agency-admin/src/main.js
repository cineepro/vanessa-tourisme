// functions/tour-agency-admin/src/main.js — Vanessa Tourisme
//
// Crée les agences et gère leur équipe. Ces opérations (Teams, labels) exigent une clé
// serveur : elles ne peuvent pas être faites depuis le navigateur.
//
//   - superadmin : tout, y compris créer une agence ;
//   - propriétaire (owner) : ajoute et retire les membres de SON agence ;
//   - admin : ajoute et retire seulement le personnel et les guides.
//
// Corps : { action: "create" | "members" | "add" | "remove", ... }
// Scopes : users.read, users.write, teams.read, teams.write, documents.read, documents.write
import {
  COL,
  CONFIG,
  HttpError,
  P,
  Q,
  R,
  agencyRole,
  assertConfig,
  cleanText,
  createApi,
  fail,
  handleError,
  isEmail,
  isId,
  isNotFound,
  newToken,
  normalizePhone,
  ok,
  readBody,
  requireUser,
} from './utils.js'

const ROLES = ['owner', 'admin', 'staff', 'guide']
const ADMIN_CAN_HANDLE = ['staff', 'guide']

const bad = (message) => new HttpError(400, 'INVALID_INPUT', message)
const forbidden = () => new HttpError(403, 'FORBIDDEN', 'Vous n’avez pas le droit de faire cette action.')

/** Appels réservés au serveur (Teams et comptes). */
function createAdminApi(req) {
  const key = req.headers?.['x-appwrite-key'] || process.env.APPWRITE_API_KEY || ''
  const enc = encodeURIComponent

  async function call(method, path, body, queries = []) {
    const url = new URL(CONFIG.endpoint + path)
    for (const q of queries) url.searchParams.append('queries[]', q)
    const res = await fetch(url, {
      method,
      headers: { 'content-type': 'application/json', 'x-appwrite-project': CONFIG.projectId, 'x-appwrite-key': key },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const text = await res.text()
    const data = text ? JSON.parse(text) : null
    if (!res.ok) throw new Error(`${method} ${path} : ${res.status} ${data?.message || text}`)
    return data
  }

  return {
    findUser: async (email) => (await call('GET', '/users', undefined, [Q.equal('email', email), Q.limit(1)])).users?.[0],
    setLabels: (userId, labels) => call('PUT', `/users/${enc(userId)}/labels`, { labels }),
    userMemberships: async (userId) => (await call('GET', `/users/${enc(userId)}/memberships`)).memberships || [],
    createTeam: (teamId, name) => call('POST', '/teams', { teamId, name, roles: ROLES }),
    deleteTeam: (teamId) => call('DELETE', `/teams/${enc(teamId)}`),
    addMember: (teamId, userId, role) => call('POST', `/teams/${enc(teamId)}/memberships`, { userId, roles: [role] }),
    removeMember: (teamId, membershipId) => call('DELETE', `/teams/${enc(teamId)}/memberships/${enc(membershipId)}`),
  }
}

/** Compte existant et vérifié correspondant à une adresse. */
async function accountFor(admin, rawEmail) {
  if (!isEmail(rawEmail)) throw bad('Adresse email invalide.')
  const user = await admin.findUser(rawEmail.trim().toLowerCase())
  if (!user) {
    throw new HttpError(404, 'USER_NOT_FOUND', 'Aucun compte avec cette adresse. La personne doit d’abord s’inscrire sur le site.')
  }
  if (!user.emailVerification) {
    throw new HttpError(409, 'EMAIL_NOT_VERIFIED', 'Cette personne doit d’abord confirmer son adresse email.')
  }
  return user
}

/** Le label `agency` autorise la création de contenu. */
async function grantLabel(admin, user) {
  const labels = user.labels || []
  if (!labels.includes('agency')) await admin.setLabels(user.$id, [...labels, 'agency'])
}

/** Retire le label `agency` à une personne qui n'est plus dans aucune agence. */
async function revokeLabelIfAlone(api, admin, userId) {
  const teamIds = (await admin.userMemberships(userId)).map((m) => m.teamId)
  if (teamIds.length > 0) {
    const { total } = await api.listDocs(COL.agencies, [Q.equal('teamId', teamIds), Q.limit(1)])
    if (total > 0) return
  }
  const user = await api.getUser(userId)
  await admin.setLabels(userId, (user.labels || []).filter((l) => l !== 'agency'))
}

const slugify = (value) =>
  value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 56) || 'agence'

async function uniqueSlug(api, name) {
  const root = slugify(name)
  for (let n = 1; n < 50; n += 1) {
    const slug = n === 1 ? root : `${root}-${n}`
    const { total } = await api.listDocs(COL.agencies, [Q.equal('slug', slug), Q.limit(1)])
    if (total === 0) return slug
  }
  return `${root}-${newToken().slice(0, 6)}`
}

async function createAgency(api, admin, body) {
  const name = cleanText(body.name, 128)
  if (name.length < 2) throw bad('Entrez le nom de l’agence.')
  const city = cleanText(body.city, 100) || null
  const email = body.email ? String(body.email).trim() : null
  if (email && !isEmail(email)) throw bad('L’adresse email de l’agence n’est pas valide.')
  const phone = body.phone ? normalizePhone(body.phone) : null
  if (body.phone && !phone) throw bad('Numéro de téléphone invalide.')

  // Vérifié AVANT de créer quoi que ce soit
  const owner = await accountFor(admin, body.ownerEmail)

  const slug = await uniqueSlug(api, name)
  const teamId = `ag_${newToken().slice(0, 24)}`
  await admin.createTeam(teamId, name)

  let agency = null
  try {
    agency = await api.createDoc(
      COL.agencies,
      {
        name, slug, teamId, city, email, phone,
        primaryColor: '#008751', currency: 'XOF', commissionRate: 0, licenseStatus: 'trial', isActive: true,
        licenseStartsAt: new Date().toISOString(),
      },
      {
        permissions: [
          P.read(R.any),
          P.update(R.team(teamId, 'owner')),
          P.update(R.team(teamId, 'admin')),
          P.update(R.label('superadmin')),
          P.delete(R.label('superadmin')),
        ],
      },
    )
    await admin.addMember(teamId, owner.$id, 'owner')
    await grantLabel(admin, owner)
  } catch (e) {
    // On ne laisse pas une agence à moitié créée
    if (agency) await api.deleteDoc(COL.agencies, agency.$id).catch(() => undefined)
    await admin.deleteTeam(teamId).catch(() => undefined)
    throw e
  }
  return { agency }
}

async function listMembers(api, teamId) {
  const { memberships = [] } = await api.listMemberships(teamId, [Q.limit(100)])
  const members = []
  for (const m of memberships) {
    let { userName: name, userEmail: email } = m
    if (!email) {
      try {
        ;({ name, email } = await api.getUser(m.userId))
      } catch (e) {
        if (!isNotFound(e)) throw e
      }
    }
    members.push({ membershipId: m.$id, userId: m.userId, name: name || '', email: email || '', role: ROLES.find((r) => m.roles.includes(r)) || 'staff' })
  }
  return members
}

export default async ({ req, res, error }) => {
  try {
    if (req.method !== 'POST') return fail(res, 405, 'METHOD_NOT_ALLOWED', 'Méthode non autorisée.')

    assertConfig()
    const api = createApi(req)
    const admin = createAdminApi(req)
    const user = await requireUser(api, req)
    const body = readBody(req)

    if (body.action === 'create') {
      if (!user.labels?.includes('superadmin')) throw forbidden()
      return ok(res, await createAgency(api, admin, body), 201)
    }

    if (!['members', 'add', 'remove'].includes(body.action)) throw bad('Action inconnue.')
    if (!isId(body.agencyId)) throw bad('Agence invalide.')

    let agency
    try {
      agency = await api.getDoc(COL.agencies, body.agencyId)
    } catch (e) {
      if (isNotFound(e)) throw new HttpError(404, 'NOT_FOUND', 'Agence introuvable.')
      throw e
    }

    const role = await agencyRole(api, user, agency.teamId)
    if (!['superadmin', 'owner', 'admin'].includes(role)) throw forbidden()
    const mayHandle = (target) => role !== 'admin' || ADMIN_CAN_HANDLE.includes(target)

    if (body.action === 'add') {
      if (!ROLES.includes(body.role)) throw bad('Rôle invalide.')
      if (!mayHandle(body.role)) throw forbidden()
      const account = await accountFor(admin, body.email)
      const current = await listMembers(api, agency.teamId)
      if (current.some((m) => m.userId === account.$id)) {
        throw new HttpError(409, 'ALREADY_MEMBER', 'Cette personne fait déjà partie de l’équipe.')
      }
      await admin.addMember(agency.teamId, account.$id, body.role)
      await grantLabel(admin, account)
    }

    if (body.action === 'remove') {
      const current = await listMembers(api, agency.teamId)
      const target = current.find((m) => m.membershipId === body.membershipId)
      if (!target) throw new HttpError(404, 'NOT_FOUND', 'Membre introuvable.')
      if (!mayHandle(target.role)) throw forbidden()
      if (target.role === 'owner' && current.filter((m) => m.role === 'owner').length === 1) {
        throw new HttpError(409, 'LAST_OWNER', 'Impossible de retirer le dernier propriétaire de l’agence.')
      }
      await admin.removeMember(agency.teamId, target.membershipId)
      await revokeLabelIfAlone(api, admin, target.userId)
    }

    return ok(res, { members: await listMembers(api, agency.teamId) })
  } catch (err) {
    return handleError(res, err, error)
  }
}
