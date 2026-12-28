import { status } from './tasks.js'

const hour = seconds => Math.floor(seconds / 3600)
const now = () => Date.now() / 1000
const average = values => values.length ? Math.round(values.reduce((a, b) => a + b) / values.length) : null

export function activity(tasks, requests, owner) {
  const personal = tasks.filter(task => task.owner === owner)
  const rows = personal.map(task => ({ ...task, status: status(task) }))
  const end = now()
  const start = end - 7 * 86400
  const week = requests.filter(r => r.owner === owner && r.at >= start)
  const hours = Object.groupBy(week, r => hour(r.at))
  const searches = rows.filter(t => t.createdAt >= start && t.operation === 'recommendations')
  const pending = tasks => tasks.filter(t => t.status === 'pending').length
  return {
    tasks: rows.slice(0, 30), summary: { total: rows.length, pending: pending(rows) },
    preferences: { start, end, tasks: { pending: pending(searches), succeeded: searches.length - pending(searches) },
      attempts: 0, reused: 0, durationObservations: 0 },
    usage: { last24h: week.filter(r => r.at >= end - 86400).length, submissions: week.filter(r => !r.poll).length,
      polls: week.filter(r => r.poll).length, errors: week.filter(r => r.error).length,
      peakPerHour: Math.max(0, ...Object.values(hours).map(list => list.length)),
      lastRequestHour: week.length ? hour(Math.max(...week.map(r => r.at))) * 3600 : null },
  }
}

function event(task, accounts) {
  const { taskId, kind, body, result, ms, city, owner, createdAt } = task
  const { trip, maxTotalRub, targetHotelTotalRub, excludedObjectIds } = body
  const items = result.results?.[kind].items ?? []
  const fields = Object.fromEntries(['price', 'address', 'coordinates', 'imageUrl'].map(key =>
    [key, items.filter(i => i[key] != null).length]))
  const wanted = body.count ?? 0
  const reasons = []
  if (items.length < wanted) reasons.push('few')
  if (Object.values(fields).reduce((a, b) => a + b) < 3 * items.length) reasons.push('sparse')
  if (ms >= 60000) reasons.push('slow')
  return {
    taskId, kind, city, account: accounts.find(a => a.id === owner)?.email, created: createdAt, reasons, ms,
    wanted, found: items.length, fields, calls: 0, tokens: 0, model: 0, reported: 0,
    filters: { start: trip.startDate, end: trip.endDate, travelers: trip.travelers, budget: trip.budgetRub,
      limit: maxTotalRub, target: targetHotelTotalRub, excluded: excludedObjectIds?.length,
      preferences: Boolean(trip.preferences), refined: Boolean(body.refinement) },
  }
}

function aggregate(items) {
  const sum = fn => items.reduce((total, item) => total + fn(item), 0)
  const times = items.map(i => i.ms).sort((a, b) => a - b)
  const fields = Object.fromEntries(['price', 'address', 'coordinates', 'imageUrl'].map(k => [k, sum(i => i.fields[k])]))
  return {
    tasks: items.length, measured: items.length, failed: 0, calls: 0, reported: 0, model: 0, tokens: 0, cached: 0,
    meanMs: average(times), freshMs: average(times), p95Ms: times[Math.ceil(times.length * 0.95) - 1],
    found: sum(i => i.found), wanted: sum(i => i.wanted), fields,
  }
}

export function metrics(tasks, requests, params, me, accounts) {
  const scope = me.role === 'developer' ? 'mine' : params.get('scope')
  const { hours, city, kind, reason, offset } = Object.fromEntries(params)
  const start = hour(now()) - Number(hours) + 1
  const included = owner => scope === 'all' || owner === me.id
  const history = Array.from({ length: Number(hours) }, (_, i) => [(start + i) * 3600, 0, 0, 0])
  for (const r of requests) {
    const row = history[hour(r.at) - start]
    if (!row || !included(r.owner)) continue
    row[r.poll ? 2 : 1]++
    if (r.error) row[3]++
  }
  const items = tasks.filter(t => included(t.owner) && hour(t.createdAt) >= start && status(t) === 'completed').map(t => event(t, accounts))
  const groups = Object.fromEntries(['hotels', 'attractions', 'budget'].map(key =>
    [key, aggregate(items.filter(i => i.kind === key))]))
  const flags = items.filter(i => i.reasons.length && (!kind || kind === i.kind) && (!reason || i.reasons.includes(reason)))
  const cities = Object.entries(Object.groupBy(flags, i => i.city)).map(([city, list]) => [city, list.length])
  const events = flags.filter(i => !city || i.city === city)
  return { scope, history, summary: aggregate(items), groups, cities, total: events.length,
    events: events.slice(Number(offset), Number(offset) + 10) }
}
