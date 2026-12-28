import catalog from '../../../data/destinations.json'
import type { DashboardDetails, Destination, TripInput } from '../pages/dashboard/model/types'
import { cardView, changeCard, createCard, createDemoCards, startBudget, startGeneration,
  updateTrip, type StoredCard } from './card'

type Board = Omit<DashboardDetails, 'cards' | 'memberCount'> & {
  members: Set<string>
  cards: StoredCard[]
  invite?: string
}

export type Fields = Record<string, unknown>
type Errors = Record<string, string[]>

export class Problem extends Error {
  constructor(readonly status: number, readonly body: { detail?: string; errors?: Errors } = {}) {
    super(body.detail)
  }
}

export function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

function isDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !value.startsWith('0000') &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value
}

function tripInput(body: Fields, destination?: Destination): TripInput {
  const { destinationId, startDate, endDate, travelers, budgetRub, preferences } = body
  const errors: Errors = {}
  const known = destination?.id === destinationId || catalog.destinations.some(city => city.id === destinationId)
  if (typeof destinationId !== 'string' || !known) {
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
  return { id: crypto.randomUUID(), ownerId, name, description, members: new Set([ownerId]), cards: [] }
}

function boardSummary({ id, name, description, ownerId, members }: Board) {
  return { id, name, description, ownerId, memberCount: members.size }
}

export type Workspace = {
  boards: Map<string, Board>
  demoBoardIds: Map<string, string>
}

export function createWorkspace(): Workspace {
  return { boards: new Map(), demoBoardIds: new Map() }
}

export function openDemoBoard({ boards, demoBoardIds }: Workspace, accountId: string) {
  const existing = boards.get(demoBoardIds.get(accountId) ?? '')
  const board = existing ?? makeBoard(accountId, 'Поездка в Москву',
    'Тестовый дашборд с готовыми вариантами и черновиком.')
  if (!board.cards.length) board.cards = createDemoCards(accountId)
  boards.set(board.id, board)
  demoBoardIds.set(accountId, board.id)
  return board
}

function reply(status: number, data?: unknown, location?: string) {
  return { status, data, location }
}

export function handleBoard({ boards }: Workspace, accountId: string, method: string, url: string,
  body: Fields, immediate = false, destination?: Destination) {
  const [path, queryString] = url.split('?')
  const route = method + ' ' + path
  if (route === 'GET /destinations/search') {
    const query = new URLSearchParams(queryString).get('q')?.trim().toLocaleLowerCase('ru')
    if (!query || query.length > 120) throw new Problem(400, { errors: { q: ['Введите название города.'] } })
    return reply(200, catalog.destinations.filter(city => city.city.toLocaleLowerCase('ru').includes(query)))
  }
  if (route === 'GET /dashboards') {
    return reply(200, [...boards.values()].filter(board => board.members.has(accountId)).map(boardSummary))
  }
  if (route === 'POST /dashboards') {
    const name = text(body.name)
    const description = text(body.description)
    const errors: Errors = {}
    if (!name || name.length > 100) errors.name = ['Введите название длиной от 1 до 100 символов.']
    if (description.length > 1000) errors.description = ['Введите не более 1000 символов описания.']
    if (Object.keys(errors).length) throw new Problem(400, { errors })
    const board = makeBoard(accountId, name, description || null)
    boards.set(board.id, board)
    return reply(201, boardSummary(board), '/api/dashboards/' + board.id)
  }
  if (route === 'POST /dashboards/join') {
    const { token } = body
    const board = [...boards.values()].find(board => typeof token === 'string' && board.invite === token)
    if (!board) throw new Problem(404)
    board.members.add(accountId)
    return reply(200, boardSummary(board))
  }

  const boardMatch = /^\/dashboards\/([^/]+)(.*)$/.exec(path)
  if (!boardMatch) throw new Problem(404)
  const [, boardId, suffix] = boardMatch
  const board = boards.get(boardId)
  if (!board?.members.has(accountId)) throw new Problem(404)
  const canSee = (card: StoredCard) => card.isPublished || card.authorId === accountId
  if (suffix === '' && method === 'GET') {
    const cards = board.cards.filter(canSee).map(card => cardView(card, accountId))
    return reply(200, { ...boardSummary(board), cards })
  }
  if (suffix === '' && method === 'DELETE') {
    if (board.ownerId !== accountId) throw new Problem(403)
    for (const card of board.cards) changeCard(card)
    boards.delete(boardId)
    return reply(204)
  }
  if (suffix === '/invite' && method === 'POST') {
    if (board.ownerId !== accountId) throw new Problem(403)
    board.invite = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('')
    return reply(200, { token: board.invite })
  }
  if (suffix === '/cards' && method === 'POST') {
    const card = createCard(accountId, tripInput(body, destination))
    if (destination) card.destination = destination
    board.cards.push(card)
    return reply(201, cardView(card, accountId), '/api' + path + '/' + card.id)
  }

  const cardMatch = /^\/cards\/([^/]+)(.*)$/.exec(suffix)
  if (!cardMatch) throw new Problem(404)
  const [, cardId, action] = cardMatch
  const card = board.cards.find(candidate => candidate.id === cardId && canSee(candidate))
  if (!card) throw new Problem(404)
  const respondWithCard = (status = 200, includePlanning = true) => reply(status, cardView(card, accountId, includePlanning))
  if (action === '' && method === 'GET') return respondWithCard()
  if (action === '/vote') {
    if (!card.isPublished) throw new Problem(404)
    if (method === 'PUT') {
      const { cardVersion } = body
      if (cardVersion !== card.version) throw new Problem(409)
      card.votes.set(accountId, card.version)
      return respondWithCard(200, false)
    }
    if (method === 'DELETE') {
      card.votes.delete(accountId)
      return reply(204)
    }
  }
  if (card.authorId !== accountId) throw new Problem(403)
  if (action === '' && method === 'DELETE') {
    changeCard(card)
    board.cards = board.cards.filter(item => item !== card)
    return reply(204)
  }
  if (action === '' && method === 'PUT') {
    updateTrip(card, tripInput(body, destination))
    if (destination) card.destination = destination
    return respondWithCard()
  }
  if (action === '/publish' && method === 'POST') {
    card.isPublished = true
    return respondWithCard(200, false)
  }
  if (action === '/generation' && method === 'POST') {
    const { target, refinement, replaceAttractionId, targetHotelTotalRub } = body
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
      replaceAttractionId: typeof replaceAttractionId === 'string' ? replaceAttractionId : null }, immediate)) {
      throw new Problem(409, { detail: 'Поиск ещё идёт или варианты с такими условиями исчерпаны.' })
    }
    return respondWithCard(202)
  }
  if (action === '/hotel' && method === 'PUT') {
    const { hotelId } = body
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
    const { attractionIds } = body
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
    if (card.budget.status !== 'pending') startBudget(card, immediate)
    return respondWithCard(202)
  }
  throw new Problem(404)
}
