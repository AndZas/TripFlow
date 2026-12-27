import { randomBytes, randomUUID, scryptSync } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import catalog from '../../../shared/data/destinations.json'
import { demoCredentials } from '../src/shared/api/demoCredentials'
import type { Account } from '../src/shared/api/account'
import { createWorkspace, handleBoard, openDemoBoard, Problem, text, type Fields } from './boards'

type StoredAccount = Account & { passwordHash: string }

function reply(res: ServerResponse, status: number, data?: unknown, location?: string) {
  res.statusCode = status
  res.setHeader('Cache-Control', 'no-store')
  if (location) res.setHeader('Location', location)
  if (data === undefined) return res.end()
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.end(JSON.stringify(data))
}

async function readJson(req: IncomingMessage): Promise<Fields> {
  let body = ''
  req.setEncoding('utf8')
  for await (const chunk of req) body += chunk
  let parsed: unknown
  try {
    parsed = JSON.parse(body)
  } catch {
    throw new Problem(400)
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Problem(400)
  return parsed as Fields
}

function accountView({ id, email }: StoredAccount): Account {
  return { id, email }
}

function passwordHash(password: string, salt: string) {
  return scryptSync(password, salt, 32).toString('hex')
}

export function createDemoHandler() {
  const accounts = new Map<string, StoredAccount>()
  const sessions = new Map<string, { account: StoredAccount; expiresAt: Date }>()
  const workspace = createWorkspace()

  function addAccount(email: string, password: string) {
    const id = randomUUID()
    const account = { id, email, passwordHash: passwordHash(password, id) }
    accounts.set(email.toLowerCase(), account)
    return account
  }

  function issueSession(account: StoredAccount) {
    const accessToken = randomBytes(32).toString('hex')
    const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000)
    sessions.set(accessToken, { account, expiresAt })
    return { accessToken, tokenType: 'Bearer', expiresAt, user: accountView(account) }
  }

  const demo = addAccount(demoCredentials.email, demoCredentials.password)
  openDemoBoard(workspace, demo.id)

  async function handle(req: IncomingMessage, res: ServerResponse, path: string) {
    const method = req.method
    const route = method + ' ' + path
    if (route === 'GET /health') return reply(res, 200, { status: 'ok' })
    if (route === 'GET /destinations') return reply(res, 200, catalog.destinations)
    if (route === 'POST /auth/login' || route === 'POST /auth/register') {
      const body = await readJson(req)
      const email = text(body.email)
      const password = typeof body.password === 'string' ? body.password : ''
      const register = path === '/auth/register'
      const existing = accounts.get(email.toLowerCase())
      if (register) {
        const errors: Record<string, string[]> = {}
        if (email.length > 254 || !/^[^\s@]+@[^\s@]+$/.test(email)) errors.email = ['Введите email.']
        if (password.length < 10 || password.length > 128) errors.password = ['Введите от 10 до 128 символов.']
        if (Object.keys(errors).length) throw new Problem(400, { errors })
        if (existing) throw new Problem(409)
      } else if (!existing || password.length > 128 || passwordHash(password, existing.id) !== existing.passwordHash) {
        throw new Problem(401)
      }
      const account = existing ?? addAccount(email, password)
      return reply(res, register ? 201 : 200, issueSession(account), register ? '/api/auth/me' : undefined)
    }

    const token = req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1]
    const session = token ? sessions.get(token) : undefined
    const active = session && session.expiresAt.getTime() > Date.now() ? session : undefined
    if (route === 'POST /demo/session') {
      const account = active?.account ?? demo
      const accessToken = active && token ? token : issueSession(account).accessToken
      return reply(res, 200, { accessToken, dashboardId: openDemoBoard(workspace, account.id).id })
    }
    if (!active || !token) throw new Problem(401)
    const { account } = active
    if (route === 'GET /auth/me') return reply(res, 200, accountView(account))
    if (route === 'POST /auth/logout') {
      sessions.delete(token)
      return reply(res, 204)
    }
    const needsBody = method === 'PUT' || method === 'POST' && !/\/(invite|publish|budget)$/.test(path)
    const result = handleBoard(workspace, account.id, method ?? 'GET', req.url ?? '', needsBody ? await readJson(req) : {})
    return reply(res, result.status, result.data, result.location)
  }

  return (req: IncomingMessage, res: ServerResponse) => {
    const path = (req.url ?? '').split('?')[0]
    void handle(req, res, path).catch(error => {
      if (error instanceof Problem) return reply(res, error.status, { status: error.status, ...error.body })
      console.error('TripFlow mock API:', error)
      return reply(res, 500, { status: 500 })
    })
  }
}

export function mockApi(): Plugin {
  return {
    name: 'tripflow-mock-api',
    configureServer(server) {
      server.middlewares.use('/api', createDemoHandler())
    },
  }
}
