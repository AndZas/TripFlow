import { randomBytes, randomUUID, scryptSync } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import catalog from '../../../shared/data/destinations.json'
import { demoCredentials } from '../src/shared/api/demoCredentials'
import type { Account } from '../src/shared/api/account'
import type { DashboardDetails, TripInput } from '../src/pages/dashboard/model/types'
import { cardView, changeCard, createCard, createDemoCards, startBudget, startGeneration,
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
  const { destinationId, startDate, endDate, travelers, budgetRub, preferences } = body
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
  if (Object.keys(errors).length) throw new Problem(400, { errors })
  return {
    destinationId: destinationId as string, startDate: startDate as string, endDate: endDate as string,
    travelers: travelers as number, budgetRub: budgetRub as number, preferences: text(preferences) || null,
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

export function createDemoHandler() {
  const accounts = new Map<string, StoredAccount>()
  const sessions = new Map<string, { account: StoredAccount; expiresAt: Date }>()
  const boards = new Map<string, Board>()
  const demoBoardIds = new Map<string, string>()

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

  function openDemoBoard(accountId: string) {
    const existing = boards.get(demoBoardIds.get(accountId) ?? '')
    const board = existing ?? makeBoard(accountId, 'Поездка в Москву',
      'Тестовый дашборд с готовыми вариантами и черновиком.')
    if (!board.cards.length) board.cards = createDemoCards(accountId)
    boards.set(board.id, board)
    demoBoardIds.set(accountId, board.id)
    return board
  }

  const demo = addAccount(demoCredentials.email, demoCredentials.password)
  openDemoBoard(demo.id)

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
      return reply(res, register ? 201 : 200, issueSession(account), register ? '/api/auth/me' : undefined)
    }

    const token = req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1]
    const session = token ? sessions.get(token) : undefined
    const active = session && session.expiresAt.getTime() > Date.now() ? session : undefined
    if (route === 'POST /demo/session') {
      const account = active?.account ?? demo
      const accessToken = active && token ? token : issueSession(account).accessToken
      return reply(res, 200, { accessToken, dashboardId: openDemoBoard(account.id).id })
    }
    if (!active || !token) throw new Problem(401)
    const { account } = active
    if (route === 'GET /destinations/search') {
      const query = new URLSearchParams((req.url ?? '').split('?')[1]).get('q')?.trim().toLocaleLowerCase('ru')
      if (!query || query.length > 120) throw new Problem(400, { errors: { q: ['Введите название города.'] } })
      return reply(res, 200, catalog.destinations.filter(city => city.city.toLocaleLowerCase('ru').includes(query)))
    }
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
    if (suffix === '' && method === 'DELETE') {
      if (board.ownerId !== account.id) throw new Problem(403)
      for (const card of board.cards) changeCard(card)
      boards.delete(boardId)
      return reply(res, 204)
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
    const respondWithCard = (status = 200, includePlanning = true) => reply(res, status, cardView(card, account.id, includePlanning))
    if (action === '' && method === 'GET') return respondWithCard()
    if (action === '/vote') {
      if (!card.isPublished) throw new Problem(404)
      if (method === 'PUT') {
        const { cardVersion } = await readJson(req)
        if (cardVersion !== card.version) throw new Problem(409)
        card.votes.set(account.id, card.version)
        return respondWithCard(200, false)
      }
      if (method === 'DELETE') {
        card.votes.delete(account.id)
        return reply(res, 204)
      }
    }
    if (card.authorId !== account.id) throw new Problem(403)
    if (action === '' && method === 'DELETE') {
      changeCard(card)
      board.cards = board.cards.filter(item => item !== card)
      return reply(res, 204)
    }
    if (action === '' && method === 'PUT') {
      updateTrip(card, tripInput(await readJson(req)))
      return respondWithCard()
    }
    if (action === '/publish' && method === 'POST') {
      card.isPublished = true
      return respondWithCard(200, false)
    }
    if (action === '/generation' && method === 'POST') {
      const { target, refinement, replaceAttractionId, targetHotelTotalRub } = await readJson(req)
      if (target !== 'all' && target !== 'hotels' && target !== 'attractions') {
        throw new Problem(400, { errors: { target: ['Выберите тип подбора.'] } })
      }
      if ((refinement != null && typeof refinement !== 'string') || text(refinement).length > 2000) {
        throw new Problem(400, { errors: { refinement: ['Введите не более 2000 символов.'] } })
      }
      if (targetHotelTotalRub != null && (target === 'attractions' || typeof targetHotelTotalRub !== 'number' ||
          !Number.isSafeInteger(targetHotelTotalRub) || targetHotelTotalRub < 1)) {
        throw new Problem(400, { errors: { targetHotelTotalRub: ['Укажите сумму за отель в целых рублях.'] } })
      }
      if (replaceAttractionId != null && (target !== 'attractions' || typeof replaceAttractionId !== 'string' ||
          !card.selection.attractionIds.includes(replaceAttractionId) ||
          !card.recommendations.attractions.items.some(item => item.id === replaceAttractionId && !item.needsReview))) {
        throw new Problem(400, { errors: { replaceAttractionId: ['Укажите действующий выбранный вариант места.'] } })
      }
      if (!startGeneration(card, { target, refinement: text(refinement) || null,
        targetHotelTotalRub: typeof targetHotelTotalRub === 'number' ? targetHotelTotalRub : null,
        replaceAttractionId: typeof replaceAttractionId === 'string' ? replaceAttractionId : null })) {
        throw new Problem(409, { detail: 'Поиск ещё идёт или варианты с такими условиями исчерпаны.' })
      }
      return respondWithCard(202)
    }
    if (action === '/hotel' && method === 'PUT') {
      const { hotelId } = await readJson(req)
      const queue = card.recommendations.hotels
      if (hotelId !== null && (typeof hotelId !== 'string' || !queue.items.some(item => item.id === hotelId && !item.needsReview))) {
        throw new Problem(400, { errors: { hotelId: ['Выберите отель из вариантов этой карточки.'] } })
      }
      if (card.selection.hotelId !== hotelId) {
        card.selection.hotelId = hotelId
        changeCard(card)
        queue.items = queue.items.filter(item => !item.needsReview)
      }
      return respondWithCard()
    }
    if (action === '/attractions' && method === 'PUT') {
      const { attractionIds } = await readJson(req)
      const queue = card.recommendations.attractions
      const available = new Set(queue.items.filter(item => !item.needsReview).map(item => item.id))
      if (!Array.isArray(attractionIds) || attractionIds.length > 100 ||
        new Set(attractionIds).size !== attractionIds.length || attractionIds.some(id => !available.has(id))) {
        throw new Problem(400, { errors: { attractionIds: ['Выберите уникальные места из этой карточки.'] } })
      }
      if (JSON.stringify(card.selection.attractionIds) !== JSON.stringify(attractionIds)) {
        card.selection.attractionIds = attractionIds
        changeCard(card)
        queue.items = queue.items.filter(item => !item.needsReview)
      }
      return respondWithCard()
    }
    if (action === '/budget' && method === 'POST') {
      const { hotels, attractions } = card.recommendations
      const hasOutdatedHotel = hotels.items.some(item => item.id === card.selection.hotelId && item.needsReview)
      const hasOutdatedPlaces = attractions.items.some(item => item.needsReview && card.selection.attractionIds.includes(item.id))
      if (hasOutdatedHotel || hasOutdatedPlaces) throw new Problem(409, { detail: 'Обновите выбор из предыдущего плана.' })
      if (card.budget.status !== 'pending') startBudget(card)
      return respondWithCard(202)
    }
    throw new Problem(404)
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
