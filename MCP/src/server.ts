import { Worker } from 'node:worker_threads'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { methods, mode, site } from './tripflow.ts'

const server = new McpServer({ name: 'tripflow', version: '0.1.0' })
const guide = [
  'Сайт ' + site + '/dashboards/{dashboardId}. ' + (mode === 'live' ? 'Изменения сохраняются на настоящем сайте. Черновики видны автору.' : ''),
  'Пиши async () => { ... } с await tripflow.method(...). Верни JSON. b = dashboardId, c = cardId.',
  'trip = {destinationId: city.id,startDate:"YYYY-MM-DD",endDate:"YYYY-MM-DD",travelers:number,budgetRub:number,preferences?:string|null}. Бюджет на всю группу.',
  'Card = {id,trip,version,isPublished,...}. getCard и waitForResults включают recommendations.{hotels,attractions}, selection и budget.',
  'У каждой категории есть status, items:[{id,candidate,needsReview?}], error. Для выбора бери item.id без needsReview. Сохраняй partial. После выбора проверь budget.status. При not_started или stale вызови recalculateBudget, при pending — waitForResults.',
  'Пример: async () => { const boards = await tripflow.listDashboards(); return boards }',
].join('\n')
function response(data: unknown, isError = false) {
  return { isError, content: [{ type: 'text' as const, text: JSON.stringify({ mode, data }) }] }
}

server.registerTool('search', {
  description: 'TripFlow (' + mode + '). Каталог методов для execute. Пустой query показывает все методы.',
  inputSchema: { query: z.string().max(120).optional() },
  annotations: { readOnlyHint: true },
}, ({ query = '' }) => {
  const signatures = Array.from(methods, ([name, m]) => 'tripflow.' + name + m.help)
  return response({ site, guide, methods: signatures.filter(line => line.toLowerCase().includes(query.trim().toLowerCase())) })
})

async function execute(code: string, cancellation: AbortSignal) {
  const signal = AbortSignal.any([cancellation, AbortSignal.timeout(45000)])
  signal.throwIfAborted()
  const worker = new Worker(new URL('./worker.ts', import.meta.url), {
    workerData: { code, names: [...methods.keys()] }, env: {}, execArgv: [],
  })
  const closed = new AbortController()
  const requestSignal = AbortSignal.any([signal, closed.signal])
  try {
    return await new Promise<unknown>((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      worker.on('error', reject)
      worker.on('exit', () => reject(new Error('Выполнение прервано')))
      worker.on('message', async ({ seq, name, args, json }) => {
        if (json !== undefined) {
          try { resolve(JSON.parse(json)) } catch { reject(new Error('Ожидался JSON')) }
          return
        }
        try {
          const method = methods.get(name)
          if (!method) throw new Error('Неизвестный метод')
          const value = await method.call(requestSignal, JSON.parse(args))
          worker.postMessage({ seq, reply: JSON.stringify({ value }) })
        } catch (e) {
          worker.postMessage({ seq, reply: JSON.stringify({ error: String(e).slice(0,2000) }) })
        }
      })
    })
  } finally {
    closed.abort()
    await worker.terminate()
  }
}

server.registerTool('execute', {
  description: 'TripFlow (' + mode + '). Выполни JavaScript async () => { ... } в QuickJS. Сначала вызови search для сигнатур. Используй await tripflow.* и return. До 24 вызовов за 45 с. Записи применяются сразу. Публикуй только по запросу.',
  inputSchema: { code: z.string().trim().min(1).max(16000) },
}, async ({ code }, { signal }) => {
  try { return response(await execute(code, signal)) }
  catch (error) { return response(String(error).slice(0, 2000), true) }
})

await server.connect(new StdioServerTransport())
