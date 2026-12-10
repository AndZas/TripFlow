export type Card = {
  id: string
  authorId: string
  isPublished: boolean
  version: number
  voteCount: number
  myVoteVersion: number | null
  myVoteNeedsReview: boolean
  trip: TripInput
  destination?: Destination
  recommendations?: Record<RecommendationTarget, RecommendationList>
  selection?: { hotelId: string | null; attractionIds: string[] }
  budget?: Budget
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
  ownerId: string
  name: string
  description: string | null
  memberCount: number
  cards: Card[]
}

export type Destination = { id: string; city: string; regionName?: string | null; countryName?: string }

export type RecommendationTarget = 'hotels' | 'attractions'
export type PlanningStatus = 'not_started' | 'pending' | 'succeeded' | 'partial' | 'failed' | 'stale'
type PlanningError = { code: string; message: string }
export type Candidate = {
  id: string
  needsReview?: boolean
  candidate: {
    name: string
    address: string | null
    sourceUrl: string
    stars?: number | null
    price: number | { amountRub: number; basis: 'person_admission' | 'group_admission'; isFromPrice?: boolean } | null
  }
}
export type RecommendationList = {
  status: PlanningStatus
  items: Candidate[]
  hasMore: boolean | null
  error: PlanningError | null
}
export type Budget = {
  status: PlanningStatus
  error: PlanningError | null
  result: {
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
  } | null
}

export type GenerationInput = {
  target: RecommendationTarget | 'all'
  refinement?: string | null
  replaceAttractionId?: string | null
  targetHotelTotalRub?: number | null
}
