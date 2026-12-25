import assert from 'node:assert/strict'
import test from 'node:test'
import { kyoto, setup, tripDates, until } from './fixtures.mjs'

test('Совместное планирование через C# API и PostgreSQL', { timeout: 90000 }, async t => {
  const { api, start, stop, sql, fixture } = await setup(t)
  await start()
  const register = async name => (await api('/auth/register', 201, { method: 'POST',
    body: { email: name + '@example.test', password: 'tripflow-local-password' } })).accessToken
  const token = await register('author')
  const member = await register('member')
  const { id } = await api('/dashboards', 201, { method: 'POST', token, body: { name: 'Япония' } })
  const board = '/dashboards/' + id
  const invite = await api(board + '/invite', 200, { method: 'POST', token })
  await api('/dashboards/join', 200, { method: 'POST', token: member, body: invite })
  await api('/destinations/search?q=X', 401)
  await api('/destinations/search?q=Tokyo', 503, { token })
  assert.equal((await api('/destinations/search?q=' + encodeURIComponent('Моск'), 200, { token }))[0].id, 'ru-moscow')
  const query = '/destinations/search?q=' + encodeURIComponent('Киото')
  const [first, repeated] = await Promise.all([api(query, 200, { token }), api(query, 200, { token })])
  assert.deepEqual(first, repeated)
  assert.equal(first.length, 1)
  const [destination] = first

  await stop()
  await start()
  await api(board + '/cards', 400, { method: 'POST', token, body: { ...tripDates, destinationId: 'unverified-city' } })
  const trip = { ...tripDates, destinationId: destination.id }
  const draft = await api(board + '/cards', 201, { method: 'POST', token, body: trip })
  const card = board + '/cards/' + draft.id
  assert.deepEqual(draft.destination, destination)
  await api(card, 404, { token: member })

  const generate = (status, body) => api(card + '/generation', status, { method: 'POST', token, body })
  const current = () => api(card, 200, { token })
  fixture.controls.hold = true
  await generate(202, { target: 'all', refinement: 'Рядом с центром', targetHotelTotalRub: 26000 })
  assert.ok(fixture.submissions.every(task => !('destinationId' in task.trip)))
  assert.deepEqual(fixture.submissions[0].trip.destination, kyoto)
  assert.equal(fixture.submissions.find(task => task.targets === 'hotels').targetHotelTotalRub, 26000)
  assert.equal('targetHotelTotalRub' in fixture.submissions.find(task => task.targets === 'attractions'), false)
  await stop()
  await start()
  fixture.controls.hold = false
  const found = await until(async () => {
    const view = await current()
    if (view.recommendations.hotels.status === 'partial' && view.recommendations.attractions.status === 'succeeded')
      return view.recommendations
  }, 'Both tasks should complete after restarting C#')
  assert.equal(found.hotels.hasMore, null)
  assert.equal(found.hotels.items.length, 1)
  const hotelId = found.hotels.items[0].id
  const attractionId = found.attractions.items[0].id

  await generate(502, { target: 'hotels', refinement: 'проверка повтора' })
  await until(async () => (await current()).recommendations.hotels.items.length === 2,
    'Partial results should remain and the retry should add a different hotel')
  const retries = fixture.submissions.filter(task => task.refinement?.includes('проверка повтора'))
  assert.equal(retries.length, 2)
  assert.deepEqual(retries[0], retries[1])
  assert.equal(retries[0].refinement, 'Рядом с центром\nпроверка повтора')
  assert.deepEqual(retries[0].excludedObjectIds, ['hotel-kyoto'])

  await api(card + '/publish', 200, { method: 'POST', token })
  await api(card + '/hotel', 403, { method: 'PUT', token: member, body: { hotelId } })
  const chosenHotel = await api(card + '/hotel', 200, { method: 'PUT', token, body: { hotelId } })
  assert.equal(chosenHotel.budget.status, 'pending')
  const chosenPlaces = await api(card + '/attractions', 200, { method: 'PUT', token,
    body: { attractionIds: [attractionId] } })
  assert.equal(chosenPlaces.budget.status, 'pending')
  const budget = await until(async () => (await current()).budget.result, 'Selection should calculate a budget')
  assert.equal(budget.cardVersion, chosenPlaces.version)
  assert.equal(budget.totalRub, 33400)
  assert.equal(budget.perPersonRub, 16700)
  assert.equal(budget.remainingRub, 16600)
  assert.equal((await api(card, 200, { token: member })).selection.hotelId, hotelId)
  await api(card + '/vote', 200, { method: 'PUT', token: member, body: { cardVersion: chosenPlaces.version } })

  fixture.controls.hold = true
  await generate(202, { target: 'hotels', refinement: 'Другая часть города' })
  const changed = await api(card, 200, { method: 'PUT', token, body: { ...trip, endDate: '2027-06-14' } })
  fixture.controls.hold = false
  assert.equal(changed.budget.status, 'stale')
  assert.equal(changed.recommendations.hotels.items.length, 1)
  assert.ok(changed.recommendations.hotels.items[0].needsReview)
  await api(card + '/budget', 409, { method: 'POST', token })
  const voter = await api(card, 200, { token: member })
  assert.equal(voter.voteCount, 1)
  assert.equal(voter.myVoteNeedsReview, true)
  await api(card + '/vote', 409, { method: 'PUT', token: member, body: { cardVersion: chosenPlaces.version } })
  await api(card, 403, { method: 'DELETE', token: member })

  const legacy = await api(board + '/cards', 201, { method: 'POST', token, body: { ...tripDates, destinationId: 'ru-moscow' } })
  assert.match(legacy.id, /^[a-f0-9-]+$/)
  sql('UPDATE cards SET "Destination" = NULL WHERE "Id" = \'' + legacy.id + '\'')
  const legacyCard = board + '/cards/' + legacy.id
  fixture.controls.hold = true
  await api(legacyCard + '/budget', 202, { method: 'POST', token })
  const legacyTask = fixture.submissions.at(-1)
  assert.equal(legacyTask.trip.destination.city, 'Москва')
  await stop()
  assert.match(legacyTask.taskId, /^[a-f0-9-]+$/)
  sql('UPDATE python_tasks SET "Payload" = jsonb_set("Payload", \'{trip}\', '
    + '(("Payload"->\'trip\') - \'destination\') || \'{"destinationId":"ru-moscow"}\'::jsonb) '
    + 'WHERE "Id" = \'' + legacyTask.taskId + '\'')
  fixture.controls.hold = false
  await start()
  const legacyBudget = await until(async () => (await api(legacyCard, 200, { token })).budget.result,
    'Backend should still total previously saved Python task payloads')
  assert.equal(legacyBudget.totalRub, 11000)
  assert.equal(legacyBudget.isLowerBound, true)
  assert.equal((await current()).recommendations.hotels.items.length, 1)
  await api(legacyCard + '/publish', 200, { method: 'POST', token })
  await api(board, 204, { method: 'DELETE', token })
  await api(card, 404, { token })
})

test('Фоновый подбор продолжается после временного сбоя PostgreSQL', { timeout: 45000 }, async t => {
  const { api, start, sql, fixture } = await setup(t)
  await start()
  const { accessToken: token } = await api('/auth/register', 201, { method: 'POST',
    body: { email: 'recovery@example.test', password: 'tripflow-local-password' } })
  const board = await api('/dashboards', 201, { method: 'POST', token, body: { name: 'Проверка восстановления' } })
  const cards = '/dashboards/' + board.id + '/cards'
  const draft = await api(cards, 201, { method: 'POST', token,
    body: { ...tripDates, destinationId: 'ru-moscow' } })
  const card = cards + '/' + draft.id

  fixture.controls.hold = true
  await api(card + '/generation', 202, { method: 'POST', token, body: { target: 'hotels' } })

  // PostgreSQL sequences keep their values even when the failing query rolls back.
  sql(`
    CREATE SEQUENCE failed_task_reads;
    CREATE FUNCTION fail_task_read() RETURNS boolean LANGUAGE plpgsql AS $$
    BEGIN
      PERFORM nextval('failed_task_reads');
      RAISE EXCEPTION 'Simulated PostgreSQL shutdown' USING ERRCODE = '57P01';
    END;
    $$;
    ALTER TABLE python_tasks RENAME TO stored_python_tasks;
    CREATE VIEW python_tasks AS SELECT * FROM stored_python_tasks WHERE fail_task_read();
  `)
  await until(async () => sql('SELECT is_called FROM failed_task_reads').split(/\r?\n/)
    .some(line => line.trim() === 't'), 'The worker should encounter the transient database error')
  sql('DROP VIEW python_tasks; ALTER TABLE stored_python_tasks RENAME TO python_tasks;')
  fixture.controls.hold = false

  const result = await until(async () => {
    const view = await api(card, 200, { token })
    return view.recommendations.hotels.status === 'partial' && view.recommendations.hotels
  }, 'The saved task should finish after PostgreSQL recovers')
  assert.equal(result.items.length, 1)
  assert.equal(fixture.submissions.length, 1)
  await api('/health', 200)
})
