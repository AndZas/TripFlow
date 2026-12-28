import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'

const repository = fileURLToPath(new URL('../../', import.meta.url))
const docker = (...args) => execFileSync('docker', args, {
  encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
}).trim()
const databaseEnv = ['-e', 'POSTGRES_USER=tester', '-e', 'POSTGRES_PASSWORD=local-tripflow-test',
  '-e', 'POSTGRES_DB=tripflow_test']

export const kyoto = { city: 'Киото', countryCode: 'JP', latitude: 35.01, longitude: 135.77 }
export const tripDates = { startDate: '2027-06-10', endDate: '2027-06-13', travelers: 2,
  budgetRub: 50000, preferences: null }

export async function until(check, message) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const result = await check()
    if (result) return result
    await sleep(200)
  }
  assert.fail(message)
}

async function listen(handler) {
  const server = createServer(handler)
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
  return { server, url: 'http://127.0.0.1:' + server.address().port }
}

function send(response, status, body, headers = {}) {
  response.writeHead(status, { 'Content-Type': 'application/json', ...headers })
  response.end(JSON.stringify(body))
}

function complete(task) {
  const { taskId, targets } = task
  if (!targets) return { taskId, event: 'budget.finished', status: 'succeeded',
    expenses: { foodTotalRub: 7200, localTransportTotalRub: 1200, otherExpensesTotalRub: 600, reserveTotalRub: 2000 } }
  const hotel = targets === 'hotels'
  const id = hotel ? 'hotel-kyoto' : 'place-kyoto'
  const next = task.excludedObjectIds.includes(id)
  const items = [{ objectId: next ? id + '-next' : id,
    name: hotel ? (next ? 'Гостиница у вокзала' : 'Гостиница Киото') : 'Музей Киото',
    address: null, coordinates: null, imageUrl: null, sourceUrl: 'https://example.test/',
    price: hotel ? 20000 : { amountRub: 1200, basis: 'person_admission', kind: 'source' } }]
  return { taskId, event: 'recommendations.finished', results: { [targets]: {
    status: hotel && !next ? 'partial' : 'succeeded', items, hasMore: hotel && !next ? null : false,
    error: hotel && !next ? { code: 'HOTEL_TEST_LIMIT', message: 'Тестовый поиск завершился частично.' } : null,
  } } }
}

async function providers() {
  const tasks = new Map()
  const submissions = []
  const controls = { hold: false }
  const fixture = await listen(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://loopback')
      if (url.pathname === '/v1/geocode/autocomplete') {
        assert.equal(url.searchParams.get('apiKey'), 'geo-test-key')
        assert.equal(url.searchParams.get('type'), 'city')
        if (url.searchParams.get('text') !== 'Киото') return send(response, 503, {})
        const result = { city: kyoto.city, country_code: 'jp', country: 'Япония', state: 'Киото',
          lat: kyoto.latitude, lon: kyoto.longitude, place_id: 'city-kyoto', result_type: 'city' }
        return send(response, 200, { results: [result, result, { ...result, place_id: 'bad', lat: 100 }] })
      }
      assert.equal(request.headers['x-api-key'], 'python-test-key')
      if (request.method === 'POST' && ['/v1/recommendations', '/v1/budget'].includes(url.pathname)) {
        let json = ''
        for await (const chunk of request) json += chunk
        const task = JSON.parse(json)
        const previous = tasks.get(task.taskId)
        if (previous) assert.deepEqual(task, previous)
        submissions.push(task)
        tasks.set(task.taskId, task)
        const retry = task.refinement?.endsWith('проверка повтора') && !previous
        if (retry) return send(response, 503, {}, { 'Retry-After': '1' })
        return send(response, 202, { taskId: task.taskId, status: 'accepted' }, {
          Location: '/v1/tasks/' + task.taskId, 'Retry-After': '1',
        })
      }
      const task = tasks.get(url.pathname.split('/').at(-1))
      if (!task) return send(response, 404, {})
      return send(response, 200, controls.hold
        ? { taskId: task.taskId, status: 'pending', result: null }
        : { taskId: task.taskId, status: 'completed', result: complete(task) }, { 'Retry-After': '1' })
    } catch (error) {
      send(response, 500, { fixtureError: error.message })
    }
  })
  return { ...fixture, tasks, submissions, controls }
}

export async function setup(t) {
  const fixture = await providers()
  t.after(() => fixture.server.close())
  const container = 'tripflow-planning-test-' + randomUUID()
  docker('run', '--detach', '--rm', '--name', container, ...databaseEnv, '-p', '127.0.0.1::5432', 'postgres:18')
  t.after(() => docker('stop', container))
  const pgPort = docker('port', container, '5432/tcp').split(':').at(-1)
  const sql = query => docker('exec', container, 'psql', '-U', 'tester', '-d', 'tripflow_test', '-v',
    'ON_ERROR_STOP=1', '-c', query)
  await until(async () => {
    try { sql('SELECT 1'); return true } catch { return false }
  }, 'PostgreSQL did not start')
  const reserved = await listen()
  const url = reserved.url
  await new Promise(resolve => reserved.server.close(resolve))
  let child
  let errors = ''
  async function stop() {
    if (!child || child.exitCode !== null || child.signalCode !== null) return
    const exited = new Promise(resolve => child.once('exit', resolve))
    child.kill()
    await exited
  }
  // Use the same application and automatic migrations as a regular local run.
  async function start({ webRoot } = {}) {
    child = spawn('dotnet', ['Backend/src/bin/Debug/net10.0/TripFlow.Backend.dll', ...(webRoot ? ['--webroot', webRoot] : [])], {
      cwd: repository,
      windowsHide: true,
      env: {
        ...process.env, ASPNETCORE_URLS: url, ASPNETCORE_ENVIRONMENT: 'Development',
        ConnectionStrings__TripFlow: 'Host=127.0.0.1;Port=' + pgPort
          + ';Database=tripflow_test;Username=tester;Password=local-tripflow-test',
        PythonApi__BaseUrl: fixture.url, PythonApi__ApiKey: 'python-test-key',
        Geoapify__BaseUrl: fixture.url, Geoapify__ApiKey: 'geo-test-key', Logging__LogLevel__Default: 'Warning',
      },
    })
    for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { errors += chunk })
    await until(async () => {
      if (child.exitCode !== null) assert.fail(errors)
      try { return (await fetch(url + '/api/health')).ok } catch { return false }
    }, 'Backend did not start')
  }
  t.after(stop)
  async function api(path, status, { method = 'GET', token, body } = {}) {
    const response = await fetch(url + '/api' + path, { method,
      headers: {
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const data = await response.text()
    assert.equal(response.status, status, method + ' ' + path + ': ' + data)
    return data ? JSON.parse(data) : undefined
  }
  return { api, start, stop, sql, url, fixture }
}
