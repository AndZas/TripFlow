import catalog from '../../../data/destinations.json'
import { demoCredentials } from '../shared/api/demoCredentials'
import { pagesPassword } from './pagesPassword.js'
import { createWorkspace, handleBoard, openDemoBoard, Problem, type Workspace } from './boards'

type Profile = { id: string; email: string; passwordHash: string }
type LocalWorkspace = Workspace & { profiles?: Map<string, Profile> }

const samples = ['anna', 'max'].map(id => ({ id, email: id + '@tripflow.test' }))

// A single IndexedDB transaction serializes edits from multiple tabs. Maps and
// Sets survive structured cloning. Browser searches finish before the commit.
const database = new Promise<IDBDatabase>((resolve, reject) => {
  const request = indexedDB.open('tripflow-pages-demo', 1)
  request.onupgradeneeded = () => request.result.createObjectStore('workspaces')
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(new Error('Разрешите хранение данных сайта, чтобы открыть демо.'))
})

async function transaction<T>(write: boolean, action: (workspace: LocalWorkspace) => T): Promise<T> {
  const db = await database
  return new Promise((resolve, reject) => {
    const tx = db.transaction('workspaces', write ? 'readwrite' : 'readonly')
    const store = tx.objectStore('workspaces')
    const read = store.get('demo')
    let result: T
    tx.oncomplete = () => resolve(result)
    tx.onabort = () => reject(new Error('Не удалось сохранить демо. Проверьте доступное место в браузере.'))
    read.onsuccess = () => {
      try {
        const workspace: LocalWorkspace = read.result ?? createWorkspace()
        result = action(workspace)
        if (write) store.put(workspace, 'demo')
      } catch (error) {
        reject(error)
        tx.abort()
      }
    }
  })
}

export function resetDemo() {
  return transaction(true, workspace => {
    workspace.boards.clear()
    workspace.demoBoardIds.clear()
    workspace.profiles?.clear()
  })
}

async function authenticate(register: boolean, email: string, password: string) {
  const sample = samples.find(p => p.email === email)
  if (register) {
    if (sample) throw new Problem(409)
    if (!/^[^\s@]+@[^\s@]+$/.test(email) || email.length > 254 || password.length < 10 || password.length > 128)
      throw new Problem(400)
    const id = crypto.randomUUID()
    const passwordHash = await pagesPassword(password, id)
    return transaction(true, workspace => {
      const profiles = workspace.profiles ??= new Map()
      if (profiles.has(email)) throw new Problem(409)
      profiles.set(email, { id, email, passwordHash })
      return Response.json({ accessToken: id }, { status: 201 })
    })
  }
  if (sample && password === demoCredentials.password) return Response.json({ accessToken: sample.id })
  const profile = await transaction(false, workspace => workspace.profiles?.get(email))
  if (!profile || await pagesPassword(password, profile.id) !== profile.passwordHash) throw new Problem(401)
  return Response.json({ accessToken: profile.id })
}

export async function browserRequest(path: string, options: RequestInit, actor: string | null): Promise<Response> {
  options.signal?.throwIfAborted()
  const method = options.method ?? 'GET'
  if (path === '/health') return Response.json({ status: 'ok' })
  if (path === '/destinations') return Response.json(catalog.destinations)
  try {
    const body = typeof options.body === 'string' ? JSON.parse(options.body) : {}
    if (method === 'POST' && (path === '/auth/login' || path === '/auth/register')) {
      return await authenticate(path === '/auth/register', body.email.trim().toLowerCase(), body.password)
    }
    const result = await transaction(method !== 'GET', workspace => {
      options.signal?.throwIfAborted()
      const profile = samples.find(p => p.id === actor)
        ?? Array.from(workspace.profiles?.values() ?? []).find(p => p.id === actor)
      if (!actor || !profile) throw new Problem(401)
      if (path === '/auth/me') return { status: 200, data: { id: actor, email: profile.email } }
      if (path === '/auth/logout') return { status: 204 }
      if (path === '/demo/session' && method === 'POST') {
        const board = openDemoBoard(workspace, actor)
        return { status: 200, data: { accessToken: actor, dashboardId: board.id } }
      }
      return handleBoard(workspace, actor, method, path, body, true)
    })
    return result.status === 204 ? new Response(null, { status: 204 })
      : Response.json(result.data, { status: result.status })
  } catch (error) {
    if (error instanceof Problem) return Response.json(error.body, { status: error.status })
    throw error
  }
}
