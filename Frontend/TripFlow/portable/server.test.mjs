import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

test('portable build serves the app and isolated demo sessions on loopback', { timeout: 20000 }, async t => {
  const script = fileURLToPath(new URL('../portable-dist/server.mjs', import.meta.url))
  const child = spawn(process.execPath, [script, '--no-browser'], { stdio: ['ignore', 'pipe', 'inherit'] })
  t.after(() => child.kill())
  const [message] = await once(child.stdout, 'data')
  const url = new URL(message.toString().split(/\s+/)[1])
  assert.equal(url.hostname, '127.0.0.1')
  const html = await (await fetch(url)).text()
  const asset = html.match(/src="(\/assets\/[^"]+\.js)"/)[1]
  assert.equal((await fetch(new URL(asset, url))).status, 200)
  const api = (path, init) => fetch(new URL('/api' + path, url), init)
  assert.equal((await api('/dashboards')).status, 401)
  assert.equal((await api('/health', { headers: { Origin: 'https://example.org' } })).status, 403)
  const session = await (await api('/demo/session', { method: 'POST' })).json()
  const headers = { Authorization: 'Bearer ' + session.accessToken }
  const route = '/dashboards/' + session.dashboardId
  const { cards } = await (await api(route, { headers })).json()
  assert.equal(cards.length, 3)
  const card = cards.find(c => c.isPublished)
  const path = route + '/cards/' + card.id
  const plan = await (await api(path, { headers })).json()
  assert.equal(plan.budget.result.totalRub, 54400)
  const vote = await api(path + '/vote', { method: 'PUT', headers, body: JSON.stringify({ cardVersion: card.version }) })
  assert.equal((await vote.json()).voteCount, card.voteCount + 1)
})
