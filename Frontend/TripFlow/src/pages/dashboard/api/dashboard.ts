import { api } from '../../../shared/api/client'
import type { Card, DashboardDetails, Destination, GenerationTarget, PlannedCard, TripInput } from '../model/types'

const dashboardPath = (id: string) => '/dashboards/' + encodeURIComponent(id)
const cardPath = (dashboardId: string, cardId: string) =>
  dashboardPath(dashboardId) + '/cards/' + encodeURIComponent(cardId)

export const getDestinations = (signal: AbortSignal) => api<Destination[]>('/destinations', { signal })
export const getDashboard = (id: string, signal: AbortSignal) =>
  api<DashboardDetails>(dashboardPath(id), { signal })
export const getCard = (dashboardId: string, cardId: string, signal?: AbortSignal) =>
  api<Card>(cardPath(dashboardId, cardId), { signal })
export const putVote = (dashboardId: string, cardId: string, cardVersion: number) =>
  api<Card>(cardPath(dashboardId, cardId) + '/vote', {
    method: 'PUT',
    body: JSON.stringify({ cardVersion }),
  })
export const removeVote = (dashboardId: string, cardId: string) =>
  api<void>(cardPath(dashboardId, cardId) + '/vote', { method: 'DELETE' })

export const saveCard = (dashboardId: string, trip: TripInput, cardId?: string) =>
  api<Card>(cardId ? cardPath(dashboardId, cardId) : dashboardPath(dashboardId) + '/cards', {
    method: cardId ? 'PUT' : 'POST',
    body: JSON.stringify(trip),
  })

export const publishCard = (dashboardId: string, cardId: string) =>
  api<Card>(cardPath(dashboardId, cardId) + '/publish', { method: 'POST' })

export const generateRecommendations = (dashboardId: string, cardId: string, target: GenerationTarget) =>
  api<PlannedCard>(cardPath(dashboardId, cardId) + '/generation', {
    method: 'POST',
    body: JSON.stringify({ target }),
  })

export const selectHotel = (dashboardId: string, cardId: string, hotelId: string) =>
  api<PlannedCard>(cardPath(dashboardId, cardId) + '/hotel', {
    method: 'PUT',
    body: JSON.stringify({ hotelId }),
  })

export const selectAttractions = (dashboardId: string, cardId: string, attractionIds: string[]) =>
  api<PlannedCard>(cardPath(dashboardId, cardId) + '/attractions', {
    method: 'PUT',
    body: JSON.stringify({ attractionIds }),
  })

export const requestBudget = (dashboardId: string, cardId: string) =>
  api<PlannedCard>(cardPath(dashboardId, cardId) + '/budget', { method: 'POST' })

export const createInvite = (dashboardId: string) =>
  api<{ token: string }>(dashboardPath(dashboardId) + '/invite', { method: 'POST' })
