import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { connect } from '../src/client.mjs'

test('Профиль live привязан к сайту и игнорирует переменные локального демо', async t => {
  const { client, call } = await connect({
    TRIPFLOW_DEMO: '1', TRIPFLOW_BACKEND_URL: 'http://127.0.0.1:5080',
  }, ['--live'])
  t.after(() => client.close())
  const catalog = await call('search', {})
  assert.equal(catalog.site, 'https://tripflow-web-vitaly113.waw0.amvera.dev')
  assert.ok(catalog.methods.some(line => line.includes('tripflow.generate')))
})

test('MCP Code Mode: изоляция, валидация, остановка цикла и повторный вызов', async t => {
  const { client, execute, call } = await connect({ TRIPFLOW_ACCESS_TOKEN: 'test-only' })
  t.after(() => client.close())
  assert.deepEqual((await client.listTools()).tools.map(x => x.name).sort(), ['execute','search'])
  assert.match((await call('search', {query:'createCard'})).methods[0], /createCard/)
  assert.deepEqual(await execute('async () => [typeof process,typeof fetch,typeof require,typeof importScripts]'),
    Array(4).fill('undefined'))
  await assert.rejects(execute('async () => tripflow.getDashboard("../auth/me")'), /UUID/i)
  await assert.rejects(execute('async () => { while(true) {} }'), /interrupted/i)
  assert.equal(await execute('async () => 6 * 7'), 42)
})

test('Сессия C#, изменение полей, pending, partial и запрет публикации', async t => {
  const b = '2521e131-e145-4176-8a11-83da787e3981'
  const c = 'b767e4cd-5e06-492d-bbd6-483c71cde998'
  const path = '/api/dashboards/' + b + '/cards/' + c
  const trip = { destinationId:'ru-moscow', travelers:2, startDate:'2027-05-10', endDate:'2027-05-12', budgetRub:70000 }
  const requests = []
  let polls = 0
  const api = createServer(async (req,res) => {
    let raw = ''
    for await (const part of req) raw += part
    requests.push([req.method,req.url,req.headers.authorization,raw && JSON.parse(raw)])
    if (req.url === path + '/publish') {
      res.writeHead(403).end()
      return
    }
    if (req.url.endsWith('/generation')) res.statusCode = 202
    if (req.method === 'GET') polls++
    res.end(JSON.stringify({
      id:c, trip:raw && req.method === 'PUT' ? JSON.parse(raw) : trip,
      recommendations: { hotels:{status:polls < 3 ? 'pending' : 'partial',items:[{id:'one'}]} },
    }))
  })
  api.listen(0, '127.0.0.1')
  await once(api, 'listening')
  t.after(() => api.close())
  const { client, execute } = await connect({
    TRIPFLOW_ACCESS_TOKEN:'fixture', TRIPFLOW_BACKEND_URL:'http://127.0.0.1:' + api.address().port,
  })
  t.after(() => client.close())
  const result = await execute(`async () => {
    const b = "${b}", c = "${c}"
    const updated = await tripflow.updateCard(b,c,{travelers:3})
    await tripflow.generate(b,c)
    const first = await tripflow.waitForResults(b,c,0)
    const done = await tripflow.waitForResults(b,c)
    return [updated.trip,first.recommendations.hotels.status,done.recommendations.hotels]
  }`)
  assert.deepEqual(result,[{...trip,travelers:3},'pending',{status:'partial',items:[{id:'one'}]}])
  await assert.rejects(execute(`async () => tripflow.publishCard("${b}","${c}")`),/403/)
  assert.ok(requests.every(r => r[2] === 'Bearer fixture'))
  assert.deepEqual(requests.map(r => [r[0],r[1]]),[
    ['GET',path],['PUT',path],['POST',path+'/generation'],['GET',path],['GET',path],['POST',path+'/publish'],
  ])
  assert.deepEqual(requests[2][3],{target:'all'})
})
