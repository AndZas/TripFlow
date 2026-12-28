import { hotels, visits, landmarks, rates } from './catalog.js'
import { cities, findCity, matchCity, samplePlaces } from '../cities.js'

export const destination = ({ city, countryCode, coordinates }) => ({ city, countryCode, ...coordinates })
export const defaultCity = destination(cities.find(c => c.id === 'ru-moscow'))
const url = path => new URL(path, location.href).href
const source = id => url('catalog.html#' + id)
const nights = trip => (Date.parse(trip.endDate) - Date.parse(trip.startDate)) / 86400000
function cityOf({ destination: d, destinationId }) {
  return d ? matchCity(d.city, d.countryCode, d.latitude, d.longitude) : findCity(destinationId)
}

export function example(kind, city = defaultCity) {
  const date = days => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10)
  const taskId = crypto.randomUUID()
  const trip = { destination: city, startDate: date(7), endDate: date(10),
    travelers: 2, budgetRub: 85000, preferences: 'Отель рядом с метро, музеи и прогулки' }
  return kind === 'budget'
    ? { taskId, trip, selectedHotel: null, selectedAttractions: [] }
    : { taskId, trip, targets: kind, count: 2, maxTotalRub: null, refinement: null, excludedObjectIds: [] }
}

function conditions(text) {
  const matches = []
  for (const [pattern, scope, meaning] of [
    [/метро/i, 'hotels', 'Рядом со станцией метро'],
    [/завтрак[а-я]*/i, 'hotels', 'Завтрак в отеле'],
    [/музе[а-я]*/i, 'attractions', 'Посетить музей'],
    [/прогул[а-я]*|парк[а-я]*/i, 'attractions', 'Прогулки на свежем воздухе'],
    [/бесплатн[а-я]*/i, 'attractions', 'Свободный вход'],
  ]) {
    const quote = text?.match(pattern)?.[0]
    if (quote) matches.push({ scope, meaning, role: 'preferred', quote })
  }
  return matches
}

export function analysis(task) {
  const { body, createdAt, kind } = task
  const { preferences } = body.trip
  const { refinement } = body
  const stage = (stage, text) => ({
    stage, result: { conditions: conditions(text), changes: [] }, source: 'unavailable',
    status: 'succeeded', started_at: createdAt, model: 'локальные правила', version: 'демо', attempts: [],
  })
  const stages = [stage('preferences', preferences)]
  if (refinement) stages.push(stage('refinement', [preferences, refinement].join(', ')))
  const report = { preferences, refinement, category: kind, stages, status: 'succeeded' }
  if (kind === 'hotels') {
    const items = task.result.results.hotels.items
    report.hotels = {
      calls: { search: 0, fetch: 0, flash: 0, fx: 0 }, retries: 0, attempts: [], elapsedMs: task.ms,
      usage: { inputTokens: 0, outputTokens: 0 }, catalogLookups: 1, catalogMatches: items.length,
      hotels: items.map(item => {
        const h = hotels.find(h => item.objectId.endsWith('-' + h.id))
        const targetRub = body.targetHotelTotalRub
        return { item, conditions: [], availability: { state: 'unknown' }, price: {
          type: 'listing_reference', basis: 'listing_reference', rateRubPerRoomNight: h.rate,
          roomCategory: h.room, totalRub: item.price, rooms: body.trip.travelers, nights: nights(body.trip),
          targetRub, differenceRub: targetRub == null ? null : item.price - targetRub,
        } }
      }),
    }
  }
  return report
}

function recommendations(body, city) {
  const { trip, targets, count, maxTotalRub: limit, targetHotelTotalRub: target } = body
  const text = [trip.preferences, body.refinement].join(' ')
  const hotel = targets === 'hotels'
  const candidates = hotel ? hotels.map(h => {
    const objectId = city.id + '-' + h.id
    return { objectId, name: h.name, stars: h.stars, address: city.city + ' · ' + h.metro + ' мин до метро',
      coordinates: null, imageUrl: url('../demo-media/hotel-' + h.id + '.jpg'),
      sourceUrl: source('hotel-' + h.id), price: trip.travelers * nights(trip) * h.rate }
  }) : visits.map(({ category, amount, group }, i) => {
    const park = city.id === 'ru-moscow' && i === 1
    return { objectId: city.id + '-place-' + i, category, name: (landmarks[city.id] ?? samplePlaces(city.id))[i],
      address: park ? 'Крымский Вал, Москва' : null,
      coordinates: park ? { latitude: 55.736695, longitude: 37.610455 } : null,
      imageUrl: park ? url('../demo-media/muzeon.jpg') : null, sourceUrl: source(landmarks[city.id] ? city.id : 'places'),
      price: amount === null ? null : { amountRub: amount, kind: 'estimate',
        basis: group ? 'group_admission' : 'person_admission', isFromPrice: Boolean(group) } }
  })
  const filtered = candidates.filter(({ objectId, price }) => {
    if (body.excludedObjectIds?.includes(objectId)) return false
    if (hotel) return price > 0 && (limit == null || price <= limit)
    if (limit == null) return true
    if (!price) return limit > 0
    return price.amountRub * (price.basis === 'person_admission' ? trip.travelers : 1) <= limit
  })
  function score(item) {
    if (hotel) {
      if (target != null) return -Math.abs(item.price - target)
      const h = hotels.find(h => item.objectId.endsWith('-' + h.id))
      return Number(/завтрак/i.test(text) && h.room.includes('с завтраком')) +
        Number(/метро/i.test(text) && h.metro <= 5)
    }
    if (/бесплатн/i.test(text) && item.price?.amountRub === 0) return 2
    if (/музе/i.test(text) && item.category === 'Музей') return 1
    if (/парк|прогул/i.test(text) && item.category === 'Парк') return 1
    return 0
  }
  filtered.sort((a, b) => score(b) - score(a))
  return { taskId: body.taskId, event: 'recommendations.finished', results: { [targets]: {
    status: 'succeeded', items: filtered.slice(0, count), hasMore: filtered.length > count, error: null,
  } } }
}

function budget({ taskId, trip, selectedHotel }, city) {
  const days = (nights(trip) + 1) * trip.travelers
  const breakfast = hotels.some(h => selectedHotel?.objectId === city.id + '-' + h.id &&
    selectedHotel.price === h.rate * nights(trip) * trip.travelers && h.room.includes('с завтраком'))
  return { taskId, event: 'budget.finished', status: 'succeeded', error: null, expenses: {
    foodTotalRub: days * rates.food - (breakfast ? nights(trip) * trip.travelers * rates.breakfast : 0),
    localTransportTotalRub: days * rates.transport, otherExpensesTotalRub: days * rates.other,
    reserveTotalRub: Math.ceil(trip.budgetRub / 10),
  } }
}

const positive = n => Number.isSafeInteger(n) && n > 0
const rubles = n => n === 0 || positive(n)
const id = s => typeof s === 'string' && s.trim().length > 0 && s.isWellFormed()
const text = s => s === null || typeof s === 'string'
const date = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s

// The console supports a deliberate subset of the full FastAPI validation rules.
function validate(body, operation) {
  const trip = body?.trip
  if (!id(body?.taskId) || !trip) return 'Укажите taskId и trip.'
  const allowed = operation === 'budget' ? ['selectedHotel', 'selectedAttractions']
    : ['targets', 'count', 'maxTotalRub', 'targetHotelTotalRub', 'refinement', 'excludedObjectIds']
  if (Object.keys(body).some(k => !['taskId', 'trip', ...allowed].includes(k))) return 'Лишнее поле в теле запроса.'
  if (Boolean(trip.destination) === Boolean(trip.destinationId) || !cityOf(trip)) return 'Выберите город из подсказок.'
  const d = trip.destination
  if (d && (!Number.isFinite(d.latitude) || Math.abs(d.latitude) > 90 ||
    !Number.isFinite(d.longitude) || Math.abs(d.longitude) > 180)) return 'Проверьте координаты.'
  if (!date(trip.startDate) || !date(trip.endDate) || nights(trip) < 0) return 'Проверьте даты поездки.'
  if (!positive(trip.travelers) || !positive(trip.budgetRub) || !text(trip.preferences) ||
    !Number.isSafeInteger((nights(trip) + 1) * trip.travelers * 3300)) return 'Проверьте число участников, бюджет и пожелания.'
  if (operation === 'budget') {
    const { selectedHotel: hotel, selectedAttractions: places } = body
    if (hotel !== null && !(id(hotel?.objectId) && rubles(hotel.price))) return 'Проверьте выбранный отель.'
    if (!Array.isArray(places) || !places.every(p => id(p?.objectId) && (p.price === null ||
      (rubles(p.price?.amountRub) && ['person_admission', 'group_admission'].includes(p.price.basis) &&
        ['source', 'estimate'].includes(p.price.kind))))) return 'Проверьте выбранные места.'
  } else {
    const { count, maxTotalRub, targetHotelTotalRub, excludedObjectIds: ids } = body
    if (!['hotels', 'attractions'].includes(body.targets) || !positive(count)) return 'Проверьте targets и count.'
    if (!(maxTotalRub === null || rubles(maxTotalRub)) || (targetHotelTotalRub != null && !positive(targetHotelTotalRub)))
      return 'Проверьте лимит и желаемую сумму.'
    if (!text(body.refinement) || !(ids === null || (Array.isArray(ids) && ids.every(id) && new Set(ids).size === ids.length)))
      return 'Проверьте refinement и excludedObjectIds.'
  }
}

export function makeTask(operation, body, createdAt, owner, ms) {
  const city = cityOf(body.trip)
  const result = operation === 'budget' ? budget(body, city) : recommendations(body, city)
  return { taskId: body.taskId, operation, kind: operation === 'budget' ? 'budget' : body.targets, city: city.city,
    body, result, createdAt, owner, ms }
}

export const status = t => Date.now() >= t.createdAt * 1000 + t.ms ? 'completed' : 'pending'
const ordered = (_, value) => value && typeof value === 'object' && !Array.isArray(value)
  ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b))) : value
const fingerprint = body => JSON.stringify(body, ordered)

export function execute(tasks, operation, body, authorized, owner) {
  const poll = operation === 'tasks'
  const taskId = poll ? body : body?.taskId
  const error = (status, code, message) => Response.json({
    taskId: typeof taskId === 'string' ? taskId : null, error: { code, message, fields: {} },
  }, { status })
  if (!authorized) return error(401, 'INVALID_API_KEY', 'Учебный ключ не выпущен или отозван.')
  const task = tasks.find(t => t.taskId === taskId && t.owner === owner)
  if (poll) {
    if (!task) return error(404, 'TASK_NOT_FOUND', 'Задача не найдена.')
    const state = status(task)
    const pending = state === 'pending'
    return Response.json({ taskId, status: state, result: pending ? null : task.result },
      { headers: pending ? { 'Retry-After': '2' } : {} })
  }
  const problem = validate(body, operation)
  if (problem) return error(422, 'VALIDATION_ERROR', problem)
  if (task && (task.operation !== operation || fingerprint(task.body) !== fingerprint(body)))
    return error(409, 'TASK_ID_CONFLICT', 'Измените taskId для нового запроса.')
  if (!task) tasks.unshift(makeTask(operation, body, Date.now() / 1000, owner, 900))
  return Response.json({ taskId, status: 'accepted' }, {
    status: 202, headers: { Location: '/v1/tasks/' + encodeURIComponent(taskId), 'Retry-After': '2' },
  })
}
