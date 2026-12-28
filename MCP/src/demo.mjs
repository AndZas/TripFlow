import { connect } from './client.mjs'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

// Keep Vite alive after the example so the dashboard is available to the MCP client.
const origin = 'http://127.0.0.1:5173'
const running = await fetch(origin + '/api/destinations', { signal: AbortSignal.timeout(2000) })
  .catch(() => null)
if (!running) {
  const project = new URL('../../Frontend/TripFlow/', import.meta.url)
  const { createServer } = createRequire(new URL('package.json', project))('vite')
  const vite = await createServer({
    root: fileURLToPath(project),
    mode: 'mock',
    server: { host: '127.0.0.1', port: 5173, strictPort: true },
  })
  await vite.listen()
  console.log('Демо запущено. Оставьте окно открытым до конца показа. Для остановки нажмите Ctrl+C.')
}

const { client, call, execute } = await connect()
try {
  console.log('TripFlow DEMO · http://127.0.0.1:5173/dashboards/demo')
  console.log('MCP:', (await client.listTools()).tools.map(t => t.name))
  console.log((await call('search', { query: 'Card' })).methods)
  const draft = await execute(`async () => {
    const board = (await tripflow.listDashboards()).find(b => b.name === "Поездка в Москву")
    const [city] = await tripflow.searchCities("Москва")
    const card = await tripflow.createCard(board.id, {
      destinationId: city.id, startDate: "2027-07-10", endDate: "2027-07-15",
      travelers: 3, budgetRub: 120000, preferences: "Прогулки"
    })
    return { dashboardId: board.id, cardId: card.id, trip: card.trip }
  }`)
  console.log('Черновик', draft)
  const ids = JSON.stringify([draft.dashboardId, draft.cardId])
  const found = await execute(`async () => {
    const [b,c] = ${ids}
    await tripflow.updateCard(b,c,{ preferences: "Музеи и прогулки у реки" })
    await tripflow.generate(b,c)
    const card = await tripflow.waitForResults(b,c)
    const {hotels, attractions} = card.recommendations
    return {
      trip: card.trip,
      hotels: hotels.items.map(i => ({ name: i.candidate.name, rub: i.candidate.price })),
      places: attractions.items.map(i => i.candidate.name)
    }
  }`)
  assert.deepEqual(found.trip, { ...draft.trip, preferences: 'Музеи и прогулки у реки' })
  console.log('После редактирования и подбора', found)
  const plan = await execute(`async () => {
    const [b,c] = ${ids}
    const {hotels, attractions} = (await tripflow.getCard(b,c)).recommendations
    const hotel = hotels.items.filter(i => !i.needsReview && i.candidate.price != null)
      .sort((a,b) => a.candidate.price - b.candidate.price)[0]
    await tripflow.selectHotel(b,c,hotel.id)
    const saved = await tripflow.selectAttractions(b,c,attractions.items.slice(0,2).map(i => i.id))
    if (["not_started", "stale"].includes(saved.budget.status)) await tripflow.recalculateBudget(b,c)
    const card = await tripflow.waitForResults(b,c)
    return { hotel: hotel.candidate.name, selection: card.selection, budget: card.budget }
  }`)
  assert.equal(plan.budget.status, 'succeeded')
  assert.equal(plan.selection.attractionIds.length, 2)
  console.log('Выбрано', plan.hotel, '· итого', plan.budget.result.totalRub, '₽ на группу')
  console.log('Черновик сохранён. Обновите страницу демо.')
} finally {
  await client.close()
}
