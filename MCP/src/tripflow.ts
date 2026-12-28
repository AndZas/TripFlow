import { setTimeout as sleep } from 'node:timers/promises'
import { z } from 'zod'
import { configureNetwork, liveToken, website } from './live.ts'

const live = process.argv.includes('--live')
if (live) configureNetwork()
const demo = !live && process.env.TRIPFLOW_DEMO === '1'
const base = new URL(live ? website : demo ? 'http://127.0.0.1:5173' :
  process.env.TRIPFLOW_BACKEND_URL || 'http://127.0.0.1:5080')
if (base.protocol !== 'https:' && !(base.protocol === 'http:' &&
  ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname))) {
  throw new Error('Для удалённого backend требуется HTTPS')
}
export const mode = live ? 'live' : demo ? 'demo' : 'backend'
export const site = base.origin

async function request(path: string, method: string, signal: AbortSignal, token?: string, data?: unknown) {
  let response: Response
  try {
    response = await fetch(new URL('/api' + path, base), {
      method, redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
      headers: {
        ...(token && { Authorization: 'Bearer ' + token }),
        ...(data !== undefined && { 'Content-Type': 'application/json' }),
      },
      body: JSON.stringify(data),
    })
  } catch {
    throw new Error('Нет ответа от ' + base.origin + '. Проверьте запуск сайта и состояние карточки перед повтором.')
  }
  const result = await response.json().catch(() => null)
  if (!response.ok) {
    if (live && response.status === 401) throw new Error('HTTP 401. Повторите вход через node src/login.mjs')
    const detail = result?.errors ?? result?.detail ?? result?.title ?? response.statusText
    throw new Error('TripFlow HTTP ' + response.status + ' ' + JSON.stringify(detail).slice(0, 1500))
  }
  if (!result) throw new Error('Ожидался JSON от TripFlow API')
  return result
}

let demoToken: string | undefined
async function api(signal: AbortSignal, path: string, method = 'GET', data?: unknown) {
  if (demo && !demoToken) {
    demoToken = (await request('/demo/session', 'POST', signal)).accessToken
  }
  const token = live ? liveToken() : demo ? demoToken : process.env.TRIPFLOW_ACCESS_TOKEN
  if (!token) throw new Error('Задайте TRIPFLOW_ACCESS_TOKEN или включите TRIPFLOW_DEMO=1')
  try {
    return await request(path, method, signal, token, data)
  } catch (error) {
    if (demo && String(error).includes('HTTP 401')) demoToken = undefined
    throw error
  }
}

const id = z.uuid()
const trip = z.strictObject({
  destinationId: z.string().min(1).max(500), startDate: z.iso.date(), endDate: z.iso.date(),
  travelers: z.int().positive(), budgetRub: z.int().positive(), preferences: z.string().max(2000).nullish(),
})
const generation = z.strictObject({
  target: z.enum(['all', 'hotels', 'attractions']).default('all'),
  refinement: z.string().max(2000).nullish(), targetHotelTotalRub: z.int().positive().nullish(),
  replaceAttractionId: id.nullish(),
})
const boards = '/dashboards'
const board = (b: string) => boards + '/' + b
const card = (b: string, c: string) => board(b) + '/cards/' + c

// Each operation owns both its public signature and the validation at the HTTP boundary.
function method<T extends z.ZodType<unknown[]>>(help: string, schema: T,
  run: (signal: AbortSignal, ...args: z.output<T>) => Promise<unknown>) {
  return { help, call: (signal: AbortSignal, args: unknown) => run(signal, ...schema.parse(args)) }
}

export const methods = new Map(Object.entries({
  listDashboards: method('() → [{id,name,description,...}] Мои дашборды', z.tuple([]),
    s => api(s, boards)),
  getDashboard: method('(b) → {id,name,cards} Видимые карточки', z.tuple([id]),
    (s,b) => api(s, board(b))),
  createDashboard: method('({name,description?}) → {id,name,...} Создать дашборд',
    z.tuple([z.strictObject({ name: z.string().trim().min(1).max(100), description: z.string().max(1000).optional() })]),
    (s,input) => api(s, boards, 'POST', input)),
  searchCities: method('(query) → [{id,city,...}] Найти город по названию', z.tuple([z.string().trim().min(1).max(120)]),
    (s,q) => api(s, '/destinations/search?q=' + encodeURIComponent(q))),
  createCard: method('(b,trip) → Card Создать черновик поездки', z.tuple([id,trip]),
    (s,b,input) => api(s, board(b) + '/cards', 'POST', input)),
  getCard: method('(b,c) → Card Прочитать карточку, рекомендации, выбор и смету', z.tuple([id,id]),
    (s,b,c) => api(s, card(b,c))),
  updateCard: method('(b,c,patch) → Card Изменить переданные поля trip, остальные сохранить',
    z.tuple([id,id,trip.partial().refine(p => Object.keys(p).length > 0)]),
    async (s,b,c,patch) => {
      const path = card(b,c)
      const current = await api(s, path)
      return api(s, path, 'PUT', { ...current.trip, ...patch })
    }),
  generate: method('(b,c,options?) → Card Запуск подбора. options={target?:"all"|"hotels"|"attractions",refinement?,targetHotelTotalRub?,replaceAttractionId?}. По умолчанию all',
    z.tuple([id,id,generation.optional()]),
    (s,b,c,options) => api(s, card(b,c) + '/generation', 'POST', options ?? { target: 'all' })),
  waitForResults: method('(b,c,timeoutMs?) → Card Ждать подбор и смету до 20000 мс. При pending снова вызови waitForResults, без generate',
    z.tuple([id,id,z.int().min(0).max(20000).optional()]),
    async (s,b,c,ms = 12000) => {
      const until = Date.now() + ms
      while (true) {
        const view = await api(s, card(b,c))
        const queues = [view.recommendations?.hotels, view.recommendations?.attractions, view.budget]
        if (!queues.some(q => q?.status === 'pending') || Date.now() >= until) return view
        await sleep(Math.min(800, Math.max(0, until - Date.now())), undefined, { signal: s })
      }
    }),
  selectHotel: method('(b,c,hotelId|null) → Card Выбор отеля или снятие выбора', z.tuple([id,id,id.nullable()]),
    (s,b,c,hotelId) => api(s, card(b,c) + '/hotel', 'PUT', { hotelId })),
  selectAttractions: method('(b,c,attractionIds: string[]) → Card Заменить весь список мест', z.tuple([id,id,z.array(id)]),
    (s,b,c,attractionIds) => api(s, card(b,c) + '/attractions', 'PUT', { attractionIds })),
  getBudget: method('(b,c) → {status,result,error} Получить смету', z.tuple([id,id]),
    async (s,b,c) => (await api(s, card(b,c))).budget),
  recalculateBudget: method('(b,c) → Card Пересчёт сметы после изменения параметров', z.tuple([id,id]),
    (s,b,c) => api(s, card(b,c) + '/budget', 'POST')),
  publishCard: method('(b,c) → Card Опубликовать для всей группы по просьбе пользователя', z.tuple([id,id]),
    (s,b,c) => api(s, card(b,c) + '/publish', 'POST')),
}))
