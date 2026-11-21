import { randomUUID } from 'node:crypto'
import type {
  Attraction, Budget, CandidateView, Card, GenerationTarget, Hotel, PlannedCard,
  RecommendationQueue, TripInput,
} from '../src/pages/dashboard/model/types'

export type StoredCard = Omit<PlannedCard, 'myVoteVersion' | 'myVoteNeedsReview' | 'voteCount'> & {
  votes: Map<string, number>
  pendingGenerations: Set<() => void>
}

const emptyQueue = <T>(): RecommendationQueue<T> => ({
  status: 'not_started', items: [], hasMore: null, error: null,
})

const emptyBudget = (status: 'not_started' | 'stale' = 'not_started'): Budget =>
  ({ status, result: null, error: null })

export function createCard(authorId: string, trip: TripInput): StoredCard {
  return {
    id: randomUUID(), authorId, trip, isPublished: false, version: 1, votes: new Map(),
    pendingGenerations: new Set(),
    recommendations: { hotels: emptyQueue(), attractions: emptyQueue() },
    selection: { hotelId: null, attractionIds: [] },
    budget: emptyBudget(),
  }
}

export function cardView(card: StoredCard, accountId: string): Card {
  const { votes, pendingGenerations, ...view } = card
  const myVoteVersion = votes.get(accountId) ?? null
  return {
    ...view, voteCount: votes.size, myVoteVersion,
    myVoteNeedsReview: myVoteVersion !== null && myVoteVersion !== card.version,
  }
}

export function changeCard(card: StoredCard) {
  card.version += 1
  for (const cancel of card.pendingGenerations) cancel()
  card.pendingGenerations.clear()
  if (card.budget.status !== 'not_started') card.budget = emptyBudget('stale')
}

export function updateTrip(card: StoredCard, trip: TripInput) {
  const previous = card.trip
  if (JSON.stringify(previous) === JSON.stringify(trip)) return
  changeCard(card)
  const destinationChanged = trip.destinationId !== previous.destinationId
  if (destinationChanged || trip.startDate !== previous.startDate || trip.endDate !== previous.endDate ||
    trip.travelers !== previous.travelers || trip.hotelBudgetLimitRub !== previous.hotelBudgetLimitRub) {
    card.recommendations.hotels = emptyQueue()
    card.selection.hotelId = null
  }
  if (destinationChanged) {
    card.recommendations.attractions = emptyQueue()
    card.selection.attractionIds = []
  }
  card.trip = trip
}

function nights(trip: TripInput) {
  return (Date.parse(trip.endDate) - Date.parse(trip.startDate)) / 86_400_000
}

function candidateInfo(objectId: string, name: string) {
  return {
    objectId, name, address: null, coordinates: null, imageUrl: null,
    sourceUrl: 'https://example.org/tripflow/' + objectId,
  }
}

function mockHotels(trip: TripInput): Hotel[] {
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
      ...candidateInfo(id, name), address, stars, tariff, description, recommendationReason: reason,
      imageUrl: '/demo-media/' + id + '.jpg',
      price: price !== null && Number.isSafeInteger(price) ? price : null,
    }
  }).filter(({ price }) => trip.hotelBudgetLimitRub == null || (price !== null && price <= trip.hotelBudgetLimitRub))
}

const mockAttractions: Attraction[] = [
  { ...candidateInfo('place-museum', 'Городской музей'), category: 'Музей', address: 'Зубовский бульвар, Москва',
    coordinates: { latitude: 55.7368, longitude: 37.5925 },
    price: { amountRub: 650, basis: 'person_admission', kind: 'estimate' } },
  { ...candidateInfo('place-park', 'Парк «Музеон»'), category: 'Парк', address: 'Крымский Вал, Москва',
    coordinates: { latitude: 55.736695, longitude: 37.610455 }, imageUrl: '/demo-media/muzeon.jpg',
    price: { amountRub: 0, basis: 'person_admission', kind: 'source' } },
  { ...candidateInfo('place-gallery', 'Галерея современного искусства'), category: 'Галерея',
    price: null },
  { ...candidateInfo('place-tour', 'Прогулка с гидом'), category: 'Экскурсия',
    price: { amountRub: 2100, basis: 'group_admission', kind: 'estimate', isFromPrice: true } },
]

function prepareBatch<T>(queue: RecommendationQueue<T>, available: T[]) {
  const { status, error, hasMore } = queue
  queue.status = 'pending'
  queue.error = null
  queue.hasMore = null
  return {
    apply() {
      const next = available.slice(queue.items.length, queue.items.length + 2)
      queue.items.push(...next.map(candidate => ({ id: randomUUID(), candidate })))
      queue.status = 'succeeded'
      queue.hasMore = queue.items.length < available.length
    },
    restore() {
      Object.assign(queue, { status, error, hasMore })
    },
  }
}

export function generationQueues(card: StoredCard, target: GenerationTarget) {
  return target === 'all' ? Object.values(card.recommendations) : [card.recommendations[target]]
}

export function startGeneration(card: StoredCard, target: GenerationTarget) {
  const version = card.version
  const batches: ReturnType<typeof prepareBatch>[] = []
  if (target !== 'attractions') batches.push(prepareBatch(card.recommendations.hotels, mockHotels(card.trip)))
  if (target !== 'hotels') batches.push(prepareBatch(card.recommendations.attractions, mockAttractions))

  const timer = setTimeout(() => {
    card.pendingGenerations.delete(cancel)
    if (card.version !== version) return
    for (const batch of batches) batch.apply()
  }, target === 'hotels' ? 650 : 1100)

  function cancel() {
    clearTimeout(timer)
    for (const batch of batches) batch.restore()
  }

  card.pendingGenerations.add(cancel)
}

export function selectedItems<T>(queue: RecommendationQueue<T>, ids: string[]): CandidateView<T>[] {
  return queue.items.filter(item => ids.includes(item.id))
}

export function startBudget(card: StoredCard) {
  const job: Budget = { status: 'pending', result: null, error: null }
  card.budget = job
  setTimeout(() => {
    if (card.budget !== job) return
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
        attractionsRub += price.amountRub * (price.basis === 'person_admission' ? trip.travelers : 1)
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
      card.budget = { status: 'failed', result: null,
        error: { code: 'BUDGET_RANGE', message: 'Смета выходит за допустимый диапазон сумм.' } }
      return
    }
    card.budget = {
      status: 'succeeded', error: null,
      result: { cardVersion: card.version, accommodationRub, attractionsRub, expenses, totalRub,
        complete, isLowerBound, remainingRub: isLowerBound ? null : trip.budgetRub - totalRub },
    }
  }, 800)
}
