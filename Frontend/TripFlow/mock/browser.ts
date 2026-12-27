import catalog from '../../../shared/data/destinations.json'
import { createWorkspace, handleBoard, openDemoBoard, Problem, type Workspace } from './boards'

// A single IndexedDB transaction serializes edits from multiple tabs. Maps and
// Sets survive structured cloning. Browser searches finish before the commit.
const database = new Promise<IDBDatabase>((resolve, reject) => {
  const request = indexedDB.open('tripflow-pages-demo', 1)
  request.onupgradeneeded = () => request.result.createObjectStore('workspaces')
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(new Error('Разрешите хранение данных сайта, чтобы открыть демо.'))
})

async function transaction<T>(write: boolean, action: (workspace: Workspace) => T): Promise<T> {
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
        const workspace: Workspace = read.result ?? createWorkspace()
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
  })
}

export async function browserRequest(path: string, options: RequestInit, actor: string): Promise<Response> {
  options.signal?.throwIfAborted()
  const method = options.method ?? 'GET'
  if (path === '/health') return Response.json({ status: 'ok' })
  if (path === '/auth/me') return Response.json({ id: actor, email: actor + '@tripflow.test' })
  if (path === '/destinations') return Response.json(catalog.destinations)
  try {
    const body = typeof options.body === 'string' ? JSON.parse(options.body) : {}
    const result = await transaction(method !== 'GET', workspace => {
      options.signal?.throwIfAborted()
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
