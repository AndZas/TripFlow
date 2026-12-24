export type Card = {
  id: string
  authorId: string
  isPublished: boolean
  version: number
  voteCount: number
  myVoteVersion: number | null
  myVoteNeedsReview: boolean
  trip: TripInput
  destination?: Destination | null
  recommendations?: Recommendations | null
  selection?: Selection | null
  budget?: Budget | null
}

export type TripInput = {
  destinationId: string
  startDate: string
  endDate: string
  travelers: number
  budgetRub: number
  preferences: string | null
}

export type DashboardDetails = {
  id: string
  ownerId: string
  name: string
  description: string | null
  memberCount: number
  cards: Card[]
}

type Coordinates = { latitude: number; longitude: number }

export type Destination = {
  id: string
  city: string
  regionName: string | null
  countryCode: string
  countryName: string
  coordinates: Coordinates
}

type CandidateDetails = {
  objectId: string
  name: string
  address: string | null
  coordinates: Coordinates | null
  imageUrl: string | null
  sourceUrl: string
  description?: string | null
  recommendationReason?: string | null
}

export type Hotel = CandidateDetails & {
  price: number | null
  stars?: number | null
  tariff?: {
    name: string | null
    includedServices: {
      service: string
      status: 'confirmed' | 'contradicted' | 'unknown'
      dates: string[] | null
      sourceUrl: string | null
    }[]
  } | null
}

export type Attraction = CandidateDetails & {
  category?: string | null
  price: {
    amountRub: number
    basis: 'person_admission' | 'group_admission'
    kind: 'source' | 'estimate'
    isFromPrice?: boolean
    sourceUrl?: string | null
  } | null
}

export type CandidateView<T> = { id: string; candidate: T; needsReview?: boolean }
type ErrorDetail = { code: string; message: string; fields?: Record<string, string[]> | null }

export type RecommendationQueue<T> = {
  status: 'not_started' | 'pending' | 'succeeded' | 'partial' | 'failed'
  items: CandidateView<T>[]
  hasMore: boolean | null
  error: ErrorDetail | null
}

type Recommendations = {
  hotels: RecommendationQueue<Hotel>
  attractions: RecommendationQueue<Attraction>
}

type Selection = { hotelId: string | null; attractionIds: string[] }
export type RecommendationTarget = keyof Recommendations
export type Candidate = CandidateView<Hotel | Attraction>
export type RecommendationList = RecommendationQueue<Hotel | Attraction>
export type GenerationTarget = 'all' | RecommendationTarget
export type GenerationInput = {
  target: GenerationTarget
  refinement?: string | null
  replaceAttractionId?: string | null
  targetHotelTotalRub?: number | null
}

export type BudgetSummary = {
  cardVersion: number
  accommodationRub: number | null
  attractionsRub: number
  expenses: {
    foodTotalRub: number
    localTransportTotalRub: number
    otherExpensesTotalRub: number
    reserveTotalRub: number
  }
  totalRub: number
  perPersonRub: number
  complete: boolean
  isLowerBound: boolean
  remainingRub: number | null
}

export type Budget = {
  status: 'not_started' | 'pending' | 'succeeded' | 'failed' | 'stale'
  result: BudgetSummary | null
  error: ErrorDetail | null
}

export type PlannedCard = Card & { recommendations: Recommendations; selection: Selection; budget: Budget }

export function hasTripPlan(card: Card): card is PlannedCard {
  return Boolean(card.recommendations && card.selection && card.budget)
}
