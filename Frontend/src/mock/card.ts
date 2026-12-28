import { samplePlaces } from './places'
import { demoCards } from '../pages/dashboard/model/demo'
import type {
  Attraction, Budget, CandidateView, Card, GenerationInput, GenerationTarget, Hotel, PlannedCard,
  RecommendationQueue, TripInput,
} from '../pages/dashboard/model/types'

type SearchTarget = Exclude<GenerationTarget, 'all'>
type SearchCriteria = { maxTotalRub: number | null; refinement: string | null; targetHotelTotalRub: number | null }

export type StoredCard = Omit<PlannedCard, 'myVoteVersion' | 'myVoteNeedsReview' | 'voteCount'> & {
  votes: Map<string, number>
  pendingGenerations: Map<string, () => void>
  lastSearch: Partial<Record<SearchTarget, SearchCriteria>>
}

const emptyQueue = <T>(): RecommendationQueue<T> => ({
  status: 'not_started', items: [], hasMore: null, error: null,
})

const emptyBudget = (status: 'not_started' | 'stale' = 'not_started'): Budget =>
  ({ status, result: null, error: null })

export function createCard(authorId: string, trip: TripInput): StoredCard {
  return {
    id: crypto.randomUUID(), authorId, trip, isPublished: false, version: 1, votes: new Map(),
    pendingGenerations: new Map(), lastSearch: {},
    recommendations: { hotels: emptyQueue(), attractions: emptyQueue() },
    selection: { hotelId: null, attractionIds: [] },
    budget: emptyBudget(),
  }
}

export function cardView(card: StoredCard, accountId: string, includePlanning = false): Card {
  const { votes, pendingGenerations, lastSearch, recommendations, selection, budget, ...view } = card
  const myVoteVersion = votes.get(accountId) ?? null
  return {
    ...view, voteCount: votes.size, myVoteVersion,
    myVoteNeedsReview: myVoteVersion !== null && myVoteVersion !== card.version,
    ...(includePlanning && { recommendations, selection, budget }),
  }
}

export function changeCard(card: StoredCard) {
  card.version += 1
  for (const cancel of card.pendingGenerations.values()) cancel()
  card.pendingGenerations.clear()
  if (card.budget.status !== 'not_started') card.budget = emptyBudget('stale')
}

function resetForTrip<T>(queue: RecommendationQueue<T>, selected: string[]): RecommendationQueue<T> {
  return {
    ...emptyQueue<T>(),
    items: selectedItems(queue, selected).map(item => ({ ...item, needsReview: true })),
  }
}

export function updateTrip(card: StoredCard, trip: TripInput) {
  const previous = card.trip
  if (JSON.stringify(previous) === JSON.stringify(trip)) return
  changeCard(card)
  const { hotels, attractions } = card.recommendations
  if (trip.destinationId !== previous.destinationId || trip.startDate !== previous.startDate ||
    trip.endDate !== previous.endDate || trip.travelers !== previous.travelers) {
    card.recommendations.hotels = resetForTrip(hotels, card.selection.hotelId ? [card.selection.hotelId] : [])
    card.recommendations.attractions = resetForTrip(attractions, card.selection.attractionIds)
  } else {
    hotels.hasMore = null
    attractions.hasMore = null
  }
  card.lastSearch = {}
  card.trip = trip
}

function nights(trip: TripInput) {
  return (Date.parse(trip.endDate) - Date.parse(trip.startDate)) / 86_400_000
}

function candidateInfo(objectId: string, name: string) {
  return {
    objectId, name, address: null, coordinates: null, imageUrl: null,
    sourceUrl: '',
  }
}

function mockHotels(trip: TripInput): Hotel[] {
  const moscow = trip.destinationId === 'ru-moscow'
  const count = nights(trip)
  if (!count) return []
  return [
    { id: 'hotel-boulevard', name: 'Бульварный дом', address: 'Чистые пруды · 5 мин до метро', stars: 3, rate: 2700,
      reason: 'Удобно добираться до музеев и центра. Есть номера с раздельными кроватями.',
      description: 'Небольшой отель у бульвара. Наличие номеров с раздельными кроватями зависит от дат.',
      tariff: { name: 'С завтраком', includedServices: [] } },
    { id: 'hotel-riverside', name: 'Дом у набережной', address: 'Павелецкая · 11 мин до метро', stars: 3, rate: 2350,
      reason: 'Самый доступный из вариантов с указанной ценой. Подходит для прогулок вдоль реки.',
      description: 'Отель у набережной. Номера выходят на улицу или во двор.', tariff: null },
    { id: 'hotel-garden', name: 'Садовый двор', address: 'Тверская · 4 мин до метро', stars: 4, rate: 3300,
      reason: 'Подходит тем, кто хочет жить в центре и ходить пешком.',
      description: 'Отель в центре рядом с метро и театрами.', tariff: null },
    { id: 'hotel-lane', name: 'Тихий переулок', address: 'Арбат · 8 мин до метро', stars: 3, rate: null,
      reason: 'Тихая улица, откуда удобно начинать прогулки по Арбату.',
      description: 'Тариф на выбранные даты ещё не подтверждён.', tariff: null },
  ].map(({ id, name, address, stars, rate, reason, description, tariff }) => {
    const price = rate === null ? null : count * trip.travelers * rate
    return {
      ...candidateInfo(id, name), address: moscow ? address : null, stars, tariff, description, recommendationReason: reason,
      imageUrl: media + id + '.jpg',
      price: price !== null && Number.isSafeInteger(price) ? price : null,
    }
  })
}

const media = typeof window === 'undefined' ? '/demo-media/' : './demo-media/'

const mockAttractions: Attraction[] = [
  { ...candidateInfo('place-museum', 'Городской музей'), category: 'Музей', address: 'Зубовский бульвар, Москва',
    coordinates: { latitude: 55.7368, longitude: 37.5925 },
    price: { amountRub: 650, basis: 'person_admission', kind: 'estimate' } },
  { ...candidateInfo('place-park', 'Парк «Музеон»'), category: 'Парк', address: 'Крымский Вал, Москва',
    coordinates: { latitude: 55.736695, longitude: 37.610455 }, imageUrl: media + 'muzeon.jpg',
    price: { amountRub: 0, basis: 'person_admission', kind: 'source' } },
  { ...candidateInfo('place-gallery', 'Галерея современного искусства'), category: 'Галерея',
    price: null },
  { ...candidateInfo('place-tour', 'Прогулка с гидом'), category: 'Экскурсия',
    price: { amountRub: 2100, basis: 'group_admission', kind: 'estimate', isFromPrice: true } },
  { ...candidateInfo('place-garden', 'Ботанический сад'), category: 'Парк',
    price: { amountRub: 400, basis: 'person_admission', kind: 'estimate' } },
]

// Outside Moscow use local examples without Moscow-specific coordinates or photos.
const landmarks: Record<string, string[]> = {
  'ru-kazan': ['Национальный музей Татарстана', 'Парк «Чёрное озеро»', 'Галерея современного искусства', 'Прогулка по Старо-Татарской слободе', 'Казанский зооботсад'],
  'ru-saint-petersburg': ['Русский музей', 'Марсово поле', 'Главный штаб', 'Прогулка по Коломне', 'Ботанический сад Петра Великого'],
  'ru-nizhny-novgorod': ['Музей «Усадьба Рукавишниковых»', 'Парк «Швейцария»', 'Арсенал', 'Прогулка по Верхне-Волжской набережной', 'Ботанический сад ННГУ'],
}

function placesFor(city: string) {
  const names = landmarks[city] ?? samplePlaces(city)
  if (city === 'ru-moscow') return mockAttractions
  return mockAttractions.map(({ category, price }, index) => ({
    ...candidateInfo(city + '-' + index, names[index]), category,
    price: price && { ...price, kind: 'estimate' as const },
  }))
}

function prepareBatch<T extends Hotel | Attraction>(queue: RecommendationQueue<T>, available: T[], count: number) {
  const { status, error, hasMore } = queue
  queue.status = 'pending'
  queue.error = null
  queue.hasMore = null
  return {
    apply() {
      const excluded = new Set(queue.items.filter(item => !item.needsReview).map(item => item.candidate.objectId))
      const remaining = available.filter(candidate => !excluded.has(candidate.objectId))
      const next = remaining.slice(0, count)
      queue.items.push(...next.map(candidate => ({ id: crypto.randomUUID(), candidate })))
      queue.status = 'succeeded'
      queue.hasMore = remaining.length > count
    },
    restore() {
      Object.assign(queue, { status, error, hasMore })
    },
  }
}

function admissionTotal(price: Attraction['price'], travelers: number) {
  return price === null ? null : price.amountRub * (price.basis === 'person_admission' ? travelers : 1)
}

function searchLimit(card: StoredCard, target: SearchTarget, replaceAttractionId?: string | null) {
  const budget = card.budget.result
  if (!budget?.complete || budget.isLowerBound) return null
  const replacement = card.recommendations.attractions.items.find(item => item.id === replaceAttractionId)
  const released = target === 'hotels' ? budget.accommodationRub
    : replacement && admissionTotal(replacement.candidate.price, card.trip.travelers)
  return Math.max(0, card.trip.budgetRub - (budget.totalRub - (released ?? 0)))
}

function withinLimit(price: number | null, limit: number | null) {
  return price === null || limit === null || price <= limit
}

export function startGeneration(card: StoredCard, input: GenerationInput, immediate = false) {
  const { target, refinement, replaceAttractionId, targetHotelTotalRub } = input
  const key = JSON.stringify(input)
  if (card.pendingGenerations.has(key)) return true
  const targets: SearchTarget[] = target === 'all' ? ['hotels', 'attractions'] : [target]
  const searches = targets.map(target => ({
    target, criteria: {
      maxTotalRub: searchLimit(card, target, replaceAttractionId), refinement: refinement ?? null,
      targetHotelTotalRub: target === 'hotels' ? targetHotelTotalRub ?? null : null,
    },
  }))
  if (searches.some(({ target, criteria }) => {
    const queue = card.recommendations[target]
    const previous = card.lastSearch[target]
    return queue.status === 'pending' || (queue.hasMore === false && previous?.refinement === criteria.refinement &&
      previous.maxTotalRub === criteria.maxTotalRub && previous.targetHotelTotalRub === criteria.targetHotelTotalRub)
  })) return false

  const version = card.version
  const batches = searches.map(({ target, criteria }) => {
    if (target === 'attractions') return prepareBatch(card.recommendations.attractions,
      placesFor(card.trip.destinationId)
        .filter(place => withinLimit(admissionTotal(place.price, card.trip.travelers), criteria.maxTotalRub)), 4)
    const hotels = mockHotels(card.trip).filter(hotel => withinLimit(hotel.price, criteria.maxTotalRub))
    const hotelTotal = criteria.targetHotelTotalRub
    if (hotelTotal !== null) {
      const distance = (hotel: Hotel) => hotel.price === null ? Number.MAX_SAFE_INTEGER : Math.abs(hotel.price - hotelTotal)
      hotels.sort((first, second) => distance(first) - distance(second))
    }
    return prepareBatch(card.recommendations.hotels, hotels, 3)
  })

  function complete() {
    card.pendingGenerations.delete(key)
    if (card.version !== version) return
    for (const batch of batches) batch.apply()
    for (const { target, criteria } of searches) card.lastSearch[target] = criteria
  }
  if (immediate) {
    complete()
    return true
  }
  const timer = setTimeout(complete, target === 'hotels' ? 650 : 1100)

  function cancel() {
    clearTimeout(timer)
    for (const batch of batches) batch.restore()
  }

  card.pendingGenerations.set(key, cancel)
  return true
}

export function selectedItems<T>(queue: RecommendationQueue<T>, ids: string[]): CandidateView<T>[] {
  return queue.items.filter(item => ids.includes(item.id))
}

export function createDemoCards(authorId: string): StoredCard[] {
  const draft: TripInput = {
    destinationId: 'ru-moscow', startDate: '2027-07-02', endDate: '2027-07-04',
    travelers: 3, budgetRub: 55000, preferences: 'Прогулки и парки',
  }
  return [...demoCards.map(card => card.trip), draft].map((trip, index) => {
    const card = createCard(authorId, trip)
    const { hotels, attractions } = card.recommendations
    prepareBatch(hotels, mockHotels(trip), 3).apply()
    prepareBatch(attractions, mockAttractions, 4).apply()
    if (trip === draft) return card
    card.selection.hotelId = hotels.items[index].id
    card.selection.attractionIds = index === 0
      ? [attractions.items[0].id, attractions.items[1].id] : [attractions.items[2].id]
    card.isPublished = true
    card.budget = calculateBudget(card)
    return card
  })
}

export function startBudget(card: StoredCard, immediate = false) {
  if (immediate) {
    card.budget = calculateBudget(card)
    return
  }
  const job: Budget = { status: 'pending', result: null, error: null }
  card.budget = job
  setTimeout(() => {
    if (card.budget === job) card.budget = calculateBudget(card)
  }, 800)
}

function calculateBudget(card: StoredCard): Budget {
  const { trip, selection, recommendations } = card
  const hotel = recommendations.hotels.items.find(item => item.id === selection.hotelId)
  const accommodationRub = nights(trip) ? hotel?.candidate.price ?? null : 0
  const visits = selectedItems(recommendations.attractions, selection.attractionIds)
  let complete = accommodationRub !== null
  let isLowerBound = !complete
  let attractionsRub = 0
  for (const { candidate } of visits) {
    const { price } = candidate
    if (price === null) {
      complete = false
      isLowerBound = true
    } else {
      attractionsRub += admissionTotal(price, trip.travelers) ?? 0
      isLowerBound ||= Boolean(price.isFromPrice)
    }
  }
  const travelerDays = (nights(trip) + 1) * trip.travelers
  const expenses = {
    foodTotalRub: travelerDays * 1200,
    localTransportTotalRub: travelerDays * 350,
    otherExpensesTotalRub: 0,
    reserveTotalRub: Math.ceil(trip.budgetRub / 10),
  }
  const totalRub = Object.values(expenses).reduce((sum, expense) => sum + expense,
    (accommodationRub ?? 0) + attractionsRub)
  if (!Number.isSafeInteger(totalRub)) {
    return { status: 'failed', result: null,
      error: { code: 'BUDGET_RANGE', message: 'Смета выходит за допустимый диапазон сумм.' } }
  }
  return {
    status: 'succeeded', error: null,
    result: { cardVersion: card.version, accommodationRub, attractionsRub, expenses, totalRub,
      perPersonRub: Math.ceil(totalRub / trip.travelers),
      complete, isLowerBound, remainingRub: isLowerBound ? null : trip.budgetRub - totalRub },
  }
}
