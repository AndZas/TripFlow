import { cities } from './cities.js'
import { analysis, defaultCity, destination, example, execute, makeTask } from './tasks.js'
import { activity, metrics } from './metrics-demo.js'

const $ = id => document.getElementById(id)
const select = selector => document.querySelector(selector)
const storage = 'tripflow-api-pages-v1'
const now = () => Date.now() / 1000

function seed() {
  const account = (id, role, status) => ({
    id, email: id + '@example.test', role, status, active: status === 'approved',
    createdAt: now() - 86400 * 10, keys: { api: {} },
  })
  const accounts = [account('demo', 'owner', 'approved'), account('max', 'developer', 'approved'),
    account('anna', 'developer', 'pending')]
  const tasks = []
  const requests = []
  // Sample history for the chart, including a short result and a slow task.
  for (let i = 0; i < 32; i++) {
    const owner = i % 3 ? 'demo' : 'max'
    const at = now() - (i < 20 ? i + 1 : (i - 18) * 11) * 3600
    const kind = ['hotels', 'attractions', 'budget'][i % 3]
    const body = example(kind, destination(cities[i % cities.length]))
    if (kind === 'attractions' && i % 2) body.maxTotalRub = 0
    const ms = i === 6 ? 62000 : 600 + (i * 1933) % 7400
    tasks.push(makeTask(kind === 'budget' ? 'budget' : 'recommendations', body, at, owner, ms))
    requests.push({ at, owner, poll: false })
    for (let p = 0; p <= Math.ceil(ms / 2000); p++) requests.push({ at: at + 2 * p, owner, poll: true })
  }
  return { accounts, tasks, requests }
}

function restore() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(storage))
    if (saved) {
      saved.tasks = saved.tasks.map(t => makeTask(t.operation, t.body, t.createdAt, t.owner, t.ms))
      return saved
    }
  } catch { /* Storage can be disabled. Keep the demo usable in memory. */ }
  return seed()
}

const { accounts, tasks, requests } = restore()
const [me] = accounts
let opening = true

function save() {
  tasks.splice(150)
  if (requests.length > 1500) requests.splice(0, requests.length - 1500)
  try {
    sessionStorage.setItem(storage, JSON.stringify({
      accounts, requests, tasks: tasks.map(({ operation, body, createdAt, owner, ms }) =>
        ({ operation, body, createdAt, owner, ms })),
    }))
  } catch { /* Quota or private mode. Keep session state in memory. */ }
}

function run(operation, body, checkKey = false) {
  const response = execute(tasks, operation, body, !checkKey || me.keys.api.hint, opening)
  requests.push({ at: now(), owner: me.id, poll: operation === 'tasks', error: !response.ok })
  save()
  return response
}

export function demoRequest(path, { body: raw, signal }) {
  signal?.throwIfAborted()
  const body = raw && JSON.parse(raw)
  const [route, query] = path.split('?')
  const params = new URLSearchParams(query)
  const parts = route.split('/')
  const json = value => Response.json(value)
  if (route === '/session') return json({ enabled: true, account: me })
  if (route === '/builder/cities') {
    const q = params.get('q').toLowerCase()
    return json({ status: 'ok', items: cities.filter(c => c.city.toLowerCase().includes(q))
      .map(c => ({ label: c.city + ', ' + c.countryName, ...destination(c) })) })
  }
  if (parts[1] === 'builder') return run(parts[2], body ?? decodeURIComponent(parts[3]))
  if (route === '/activity') return json(activity(tasks, requests, me.id))
  if (route === '/metrics') return json(metrics(tasks, requests, params))
  if (parts[1] === 'preferences') {
    const task = tasks.find(t => t.taskId === decodeURIComponent(parts[3]) && t.owner === me.id)
    if (task) return json(analysis(task))
  }
  if (route.startsWith('/keys/api/')) {
    const key = route.endsWith('/issue') ? 'DEMO-ONLY-' + crypto.randomUUID() : null
    me.keys.api = key ? { issuedAt: now(), hint: key.slice(-6) } : {}
    updateAuth()
    save()
    return json({ key })
  }
  if (route === '/admin/accounts') return json({ accounts })
  if (route.startsWith('/admin/accounts/')) {
    const person = accounts.find(p => p.id === parts[3])
    if (parts[4] === 'activity') return json(activity(tasks, requests, person.id))
    if (body.action === 'promote' || body.action === 'demote') {
      person.role = body.action === 'promote' ? 'admin' : 'developer'
    } else {
      person.status = { approve: 'approved', reject: 'rejected', disable: 'disabled' }[body.action]
      person.active = person.status === 'approved'
    }
    save()
    return json({})
  }
  return Response.json({ detail: 'Маршрут недоступен в демо.' }, { status: 404 })
}

function updateAuth() {
  $('auth-hint').textContent = !$('use-key').checked ? 'Запросы выполняются от имени демо-аккаунта.'
    : me.keys.api.hint ? 'Подставлен учебный ключ •••• ' + me.keys.api.hint
      : 'Выпустите ключ в разделе «Ключ доступа» или отправьте запрос без него, чтобы увидеть ошибку 401.'
}

function setupConsole() {
  const input = $('body-json')
  const operation = () => $('example').value === 'budget' ? 'budget' : 'recommendations'
  const format = value => JSON.stringify(value, null, 2)
  function preset(body = example($('example').value)) {
    input.value = format(body)
    $('endpoint').textContent = 'POST /v1/' + operation()
    $('response-json').textContent = 'Здесь появятся статус, заголовки и тело ответа.'
    $('headers').textContent = $('task-id').value = ''
    $('http-status').textContent = 'Запрос не отправлен'
    $('http-status').className = 'pill'
  }
  function status(label, ok) {
    $('http-status').textContent = label
    $('http-status').className = 'pill ' + (ok ? 'good' : 'bad')
  }
  function parse() {
    try {
      const body = JSON.parse(input.value)
      if (body && typeof body === 'object' && !Array.isArray(body)) return body
    } catch { /* Show an inline error and leave the editor intact. */ }
    status('Ошибка JSON', false)
    $('headers').textContent = ''
    $('response-json').textContent = 'Проверьте синтаксис JSON. Введите один объект запроса.'
  }
  async function send(op, data) {
    const response = run(op, data, $('use-key').checked)
    const result = await response.json()
    const codes = { 200: 'OK', 202: 'Accepted', 401: 'Unauthorized', 404: 'Not Found',
      409: 'Conflict', 422: 'Unprocessable Entity' }
    status(response.status + ' ' + codes[response.status], response.ok)
    $('headers').textContent = ['Location', 'Retry-After'].filter(k => response.headers.has(k))
      .map(k => k + ': ' + response.headers.get(k)).join(' · ')
    $('response-json').textContent = format(result)
    if (response.status === 202) $('task-id').value = result.taskId
    if (matchMedia('(max-width: 58rem)').matches) $('http-status').scrollIntoView({ block: 'center' })
  }
  $('example').onchange = () => preset()
  for (const trace of document.querySelectorAll('[data-builder-trace]')) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'text-button'
    button.textContent = 'Изменить запрос в консоли'
    button.onclick = () => {
      const body = JSON.parse(trace.querySelector('[data-builder-request]').textContent)
      $('example').value = body.targets ?? 'budget'
      preset({ ...body, taskId: crypto.randomUUID() })
      select('[data-view=console]').click()
    }
    trace.querySelector('[data-builder-id]').parentElement.after(button)
  }
  $('new-id').onclick = () => {
    const body = parse()
    if (body) input.value = format({ ...body, taskId: crypto.randomUUID() })
  }
  $('send').onclick = () => {
    const body = parse()
    if (body) send(operation(), body)
  }
  $('poll').onclick = () => send('tasks', $('task-id').value)
  $('use-key').onchange = updateAuth
  updateAuth()
  preset()
}

function setupBuilder(builder) {
  const city = $('builder-city')
  const list = document.createElement('div')
  list.id = 'demo-cities'
  city.parentElement.append(list)
  const choose = value => builder.selectCity(value, value.city + ', Россия')
  for (const c of cities) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'text-button'
    button.textContent = c.city
    button.onclick = () => choose(destination(c))
    list.append(button)
  }
  select('[data-view=builder]').click()
  choose(defaultCity)
  $('builder-form').requestSubmit()
  opening = false
  $('builder-form').addEventListener('submit', event => {
    if (matchMedia('(max-width: 66rem)').matches) {
      const target = event.submitter?.value === 'budget' ? 'builder-budget' : 'builder-tabs'
      $(target).scrollIntoView({ block: 'start' })
    }
  })
}

export function startDemo(builder) {
  $('workspace-content').insertAdjacentHTML('afterbegin', `
    <div class="demo-bar"><span><strong>Демо API</strong>Учебные цены и метрики. Вместо ИИ работают локальные правила.</span>
    <a href="../">Обзор TripFlow ↗</a></div>`)
  select('[data-section=builder] .page-heading p').textContent =
    'Выберите отель и места, рассчитайте смету или измените параметры и запустите новый подбор.'
  select('[data-section=keys] .page-heading p').textContent =
    'Попробуйте выпуск и отзыв учебного ключа. В консоли можно включить его автоматическую проверку.'
  select('[data-key=api] p').textContent = 'Значение показывается один раз. Для внешних сервисов ключ недействителен.'
  const info = select('.key-card:last-child')
  info.querySelector('p').textContent = 'Режим подключения'
  info.querySelector('p:last-of-type').textContent = 'В консоли включите проверку X-API-Key и отправьте POST. После отзыва повторите запрос, чтобы увидеть ошибку 401.'
  info.querySelector('a').replaceWith(Object.assign(document.createElement('button'), {
    className: 'button secondary', textContent: 'Открыть консоль API', onclick: () => select('[data-view=console]').click(),
  }))
  const reset = $('logout')
  reset.lastChild.textContent = 'Сбросить демо'
  reset.addEventListener('click', event => {
    event.stopImmediatePropagation()
    if (!confirm('Сбросить задачи, ключ и пользователей демо API в этой вкладке?')) return
    try { sessionStorage.removeItem(storage) } catch { /* memory-only mode */ }
    location.reload()
  }, true)
  setupConsole()
  setupBuilder(builder)
  if (location.hash === '#console') select('[data-view=console]').click()
}
