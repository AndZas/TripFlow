import { randomBytes, randomUUID, scryptSync } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import catalog from '../../../shared/data/destinations.json'
import { demoCredentials } from '../src/shared/api/demoCredentials'
import type { Account } from '../src/shared/api/account'
import type { DashboardDetails, TripInput } from '../src/pages/dashboard/model/types'
import { cardView, changeCard, createCard, generationQueues, startBudget, startGeneration,
  updateTrip, type StoredCard } from './card'

type StoredAccount = Account & { passwordHash: string }
type Board = Omit<DashboardDetails, 'cards' | 'memberCount'> & {
  members: Set<string>
  cards: StoredCard[]
  invite?: string
}

type Fields = Record<string, unknown>
type Errors = Record<string, string[]>

class Problem extends Error {
  constructor(readonly status: number, readonly body: { detail?: string; errors?: Errors } = {}) {
    super(body.detail)
  }
}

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

function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

function isDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !value.startsWith('0000') &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value
}

function tripInput(body: Fields): TripInput {
  const { destinationId, startDate, endDate, travelers, budgetRub, preferences, hotelBudgetLimitRub } = body
  const errors: Errors = {}
  if (typeof destinationId !== 'string' || !catalog.destinations.some(city => city.id === destinationId)) {
    errors.destinationId = ['Выберите город из справочника.']
  }
  if (typeof startDate !== 'string' || !isDate(startDate)) errors.startDate = ['Укажите дату начала.']
  if (typeof endDate !== 'string' || !isDate(endDate) || (typeof startDate === 'string' && endDate < startDate)) {
    errors.endDate = ['Дата окончания должна совпадать с датой начала или быть позже.']
  }
  if (typeof travelers !== 'number' || !Number.isInteger(travelers) || travelers < 1 || travelers > 2147483647) {
    errors.travelers = ['Укажите допустимое целое число путешественников.']
  }
  if (typeof budgetRub !== 'number' || !Number.isSafeInteger(budgetRub) || budgetRub < 1) {
    errors.budgetRub = ['Укажите положительный бюджет в целых рублях.']
  }
  if ((preferences != null && typeof preferences !== 'string') || text(preferences).length > 2000) {
    errors.preferences = ['Предпочтения должны содержать не более 2000 символов.']
  }
  if (hotelBudgetLimitRub != null && (typeof hotelBudgetLimitRub !== 'number' ||
      !Number.isSafeInteger(hotelBudgetLimitRub) || hotelBudgetLimitRub < 1)) {
    errors.hotelBudgetLimitRub = ['Укажите положительный лимит на отель в целых рублях.']
  }
  if (Object.keys(errors).length) throw new Problem(400, { errors })
  return {
    destinationId: destinationId as string, startDate: startDate as string, endDate: endDate as string,
    travelers: travelers as number, budgetRub: budgetRub as number, preferences: text(preferences) || null,
    hotelBudgetLimitRub: startDate === endDate ? null : (hotelBudgetLimitRub as number | null | undefined) ?? null,
  }
}

function makeBoard(ownerId: string, name: string, description: string | null): Board {
  return { id: randomUUID(), ownerId, name, description, members: new Set([ownerId]), cards: [] }
}

function boardSummary({ id, name, description, ownerId, members }: Board) {
  return { id, name, description, ownerId, memberCount: members.size }
}

function accountView({ id, email }: StoredAccount): Account {
  return { id, email }
}

function passwordHash(password: string, salt: string) {
  return scryptSync(password, salt, 32).toString('hex')
}

export function mockApi(): Plugin {
  const accounts = new Map<string, StoredAccount>()
  const sessions = new Map<string, { account: StoredAccount; expiresAt: Date }>()
  const boards = new Map<string, Board>()

  function addAccount(email: string, password: string) {
    const id = randomUUID()
    const account = { id, email, passwordHash: passwordHash(password, id) }
    accounts.set(email.toLowerCase(), account)
    return account
  }

  const demo = addAccount(demoCredentials.email, demoCredentials.password)
  const demoBoard = makeBoard(demo.id, 'Поездка в Москву', 'Попробуйте добавить и опубликовать вариант поездки.')
  boards.set(demoBoard.id, demoBoard)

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
        const errors: Errors = {}
        if (email.length > 254 || !/^[^\s@]+@[^\s@]+$/.test(email)) errors.email = ['Введите email.']
        if (password.length < 10 || password.length > 128) errors.password = ['Введите от 10 до 128 символов.']
        if (Object.keys(errors).length) throw new Problem(400, { errors })
        if (existing) throw new Problem(409)
      } else if (!existing || password.length > 128 || passwordHash(password, existing.id) !== existing.passwordHash) {
        throw new Problem(401)
      }
      const account = existing ?? addAccount(email, password)
      const token = randomBytes(32).toString('hex')
      const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000)
      sessions.set(token, { account, expiresAt })
      return reply(res, register ? 201 : 200, {
        accessToken: token, tokenType: 'Bearer', expiresAt, user: accountView(account),
      }, register ? '/api/auth/me' : undefined)
    }

    const token = req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1]
    const session = token && sessions.get(token)
    if (!session || session.expiresAt.getTime() <= Date.now()) throw new Problem(401)
    const { account } = session
    if (route === 'GET /auth/me') return reply(res, 200, accountView(account))
    if (route === 'POST /auth/logout') {
      sessions.delete(token)
      return reply(res, 204)
    }
    if (route === 'GET /dashboards') {
      return reply(res, 200, [...boards.values()].filter(board => board.members.has(account.id)).map(boardSummary))
    }
    if (route === 'POST /dashboards') {
      const body = await readJson(req)
      const name = text(body.name)
      const description = text(body.description)
      const errors: Errors = {}
      if (!name || name.length > 100) errors.name = ['Введите название длиной от 1 до 100 символов.']
      if (description.length > 1000) errors.description = ['Введите не более 1000 символов описания.']
      if (Object.keys(errors).length) throw new Problem(400, { errors })
      const board = makeBoard(account.id, name, description || null)
      boards.set(board.id, board)
      return reply(res, 201, boardSummary(board), '/api/dashboards/' + board.id)
    }
    if (route === 'POST /dashboards/join') {
      const { token } = await readJson(req)
      const board = [...boards.values()].find(board => typeof token === 'string' && board.invite === token)
      if (!board) throw new Problem(404)
      board.members.add(account.id)
      return reply(res, 200, boardSummary(board))
    }

    const boardMatch = /^\/dashboards\/([^/]+)(.*)$/.exec(path)
    if (!boardMatch) throw new Problem(404)
    const [, boardId, suffix] = boardMatch
    const board = boards.get(boardId)
    if (!board?.members.has(account.id)) throw new Problem(404)
    const canSee = (card: StoredCard) => card.isPublished || card.authorId === account.id
    if (suffix === '' && method === 'GET') {
      const cards = board.cards.filter(canSee).map(card => cardView(card, account.id))
      return reply(res, 200, { ...boardSummary(board), cards })
    }
    if (suffix === '/invite' && method === 'POST') {
      if (board.ownerId !== account.id) throw new Problem(403)
      board.invite = randomBytes(32).toString('hex')
      return reply(res, 200, { token: board.invite })
    }
    if (suffix === '/cards' && method === 'POST') {
      const card = createCard(account.id, tripInput(await readJson(req)))
      board.cards.push(card)
      return reply(res, 201, cardView(card, account.id), '/api' + path + '/' + card.id)
    }

    const cardMatch = /^\/cards\/([^/]+)(.*)$/.exec(suffix)
    if (!cardMatch) throw new Problem(404)
    const [, cardId, action] = cardMatch
    const card = board.cards.find(candidate => candidate.id === cardId && canSee(candidate))
    if (!card) throw new Problem(404)
    const respondWithCard = (status = 200) => reply(res, status, cardView(card, account.id))
    if (action === '' && method === 'GET') return respondWithCard()
    if (action === '/vote') {
      if (!card.isPublished) throw new Problem(404)
      if (method === 'PUT') {
        const { cardVersion } = await readJson(req)
        if (cardVersion !== card.version) throw new Problem(409)
        card.votes.set(account.id, card.version)
        return respondWithCard()
      }
      if (method === 'DELETE') {
        card.votes.delete(account.id)
        return reply(res, 204)
      }
    }
    if (card.authorId !== account.id) throw new Problem(403)
    if (action === '' && method === 'PUT') {
      updateTrip(card, tripInput(await readJson(req)))
      return respondWithCard()
    }
    if (action === '/publish' && method === 'POST') {
      card.isPublished = true
      return respondWithCard()
    }
    if (action === '/generation' && method === 'POST') {
      const { target } = await readJson(req)
      if (target !== 'all' && target !== 'hotels' && target !== 'attractions') throw new Problem(400)
      const queues = generationQueues(card, target)
      if (queues.some(queue => queue.status === 'pending' || queue.hasMore === false)) throw new Problem(409)
      startGeneration(card, target)
      return respondWithCard(202)
    }
    if (action === '/hotel' && method === 'PUT') {
      const { hotelId } = await readJson(req)
      if (typeof hotelId !== 'string' || !card.recommendations.hotels.items.some(item => item.id === hotelId)) {
        throw new Problem(400, { errors: { hotelId: ['Выберите отель из вариантов этой карточки.'] } })
      }
      if (card.selection.hotelId !== hotelId) {
        card.selection.hotelId = hotelId
        changeCard(card)
      }
      return respondWithCard()
    }
    if (action === '/attractions' && method === 'PUT') {
      const { attractionIds } = await readJson(req)
      const available = card.recommendations.attractions.items
      const ids = new Set<unknown>(Array.isArray(attractionIds) ? attractionIds : [])
      const selection = available.filter(item => ids.has(item.id)).map(item => item.id)
      if (!Array.isArray(attractionIds) || ids.size !== attractionIds.length || ids.size !== selection.length) {
        throw new Problem(400, { errors: { attractionIds: ['Выберите уникальные места из этой карточки.'] } })
      }
      if (JSON.stringify(card.selection.attractionIds) !== JSON.stringify(selection)) {
        card.selection.attractionIds = selection
        changeCard(card)
      }
      return respondWithCard()
    }
    if (action === '/budget' && method === 'POST') {
      if (card.budget.status === 'pending') throw new Problem(409)
      startBudget(card)
      return respondWithCard(202)
    }
    throw new Problem(404)
  }

  return {
    name: 'tripflow-mock-api',
    configureServer(server) {
      server.middlewares.use('/api', (req, res) => {
        const path = (req.url ?? '').split('?')[0]
        void handle(req, res, path).catch(error => {
          if (error instanceof Problem) return reply(res, error.status, { status: error.status, ...error.body })
          console.error('TripFlow mock API:', error)
          return reply(res, 500, { status: 500 })
        })
      })
    },
  }
}
