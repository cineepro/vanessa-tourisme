// scripts/lib/rest.mjs — Vanessa Tourisme
// Petit client REST Appwrite pour les scripts (aucun SDK : indépendant des versions).
// Lit le fichier .env (voir package.json : node --env-file=.env ...).

export const ENDPOINT = (process.env.VITE_APPWRITE_ENDPOINT || 'https://fra.cloud.appwrite.io/v1').replace(/\/$/, '')
export const PROJECT = process.env.VITE_APPWRITE_PROJECT_ID || '6aa82753000207bcf985'
export const DB = process.env.VITE_APPWRITE_DATABASE_ID || '687f47880032f0fd275f'
const KEY = process.env.APPWRITE_API_KEY || ''

export function requireEnv() {
  const missing = []
  if (!ENDPOINT) missing.push('VITE_APPWRITE_ENDPOINT')
  if (!PROJECT) missing.push('VITE_APPWRITE_PROJECT_ID')
  if (!DB) missing.push('VITE_APPWRITE_DATABASE_ID')
  if (!KEY) missing.push('APPWRITE_API_KEY')
  if (missing.length > 0) {
    console.error(`\n✖ Variables manquantes dans .env : ${missing.join(', ')}\n`)
    process.exit(1)
  }
}

export class RestError extends Error {
  constructor(status, message, type) {
    super(message)
    this.status = status
    this.type = type
  }
}

async function request(method, path, body) {
  let res
  for (let attempt = 1; ; attempt++) {
    try {
      res = await fetch(`${ENDPOINT}${path}`, {
        method,
        headers: { 'content-type': 'application/json', 'x-appwrite-project': PROJECT, 'x-appwrite-key': KEY },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      break
    } catch (e) {
      // coupure réseau : on réessaie quelques fois avant d’abandonner
      if (attempt >= 4) throw e
      await new Promise((r) => setTimeout(r, 1500 * attempt))
    }
  }
  const text = await res.text()
  let data = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = null
  }
  if (!res.ok) throw new RestError(res.status, data?.message || text || `HTTP ${res.status}`, data?.type)
  return data
}

/**
 * Les documents sont accessibles par deux API aux droits de clé différents. Si l’ancienne
 * (documents.*) est refusée, on passe par « tables » (rows.*).
 */
export async function api(method, path, body) {
  try {
    return await request(method, path, body)
  } catch (e) {
    const legacy = /^\/databases\/([^/]+)\/collections\/([^/]+)\/documents(.*)$/.exec(path)
    if (!legacy || !/missing scope/i.test(e.message)) throw e
    const [, db, table, rest] = legacy
    let next = body
    if (body?.documentId) {
      const { documentId, ...others } = body
      next = { rowId: documentId, ...others }
    }
    const result = await request(method, `/tablesdb/${db}/tables/${table}/rows${rest}`, next)
    return result?.rows ? { ...result, documents: result.rows } : result
  }
}

/** GET qui renvoie null si la ressource n'existe pas (404). */
export async function getOrNull(path) {
  try {
    return await api('GET', path)
  } catch (e) {
    if (e instanceof RestError && e.status === 404) return null
    throw e
  }
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Valeur d'une variable, avec ID par défaut (même logique que le site et les functions). */
export const idFrom = (envName, fallback) => process.env[envName] || fallback