import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

test('Both demos expose distinct link previews before JavaScript runs', async () => {
  for (const [path, file] of [['', 'planner.png'], ['api/', 'api.png']]) {
    const dir = new URL('../pages-dist/' + path, import.meta.url)
    const url = 'https://andzas.github.io/TripFlow/' + path
    const head = (await readFile(new URL('index.html', dir), 'utf8')).split('</head>')[0]
    assert.equal(head.match(/name="description"/g)?.length, 1)
    assert.ok(head.includes(`property="og:url" content="${url}"`))
    assert.ok(head.includes(`property="og:image" content="${url + file}"`))
    assert.ok(head.includes(`name="twitter:image" content="${url + file}"`))
    assert.ok(head.includes('name="twitter:card" content="summary_large_image"'))
    const png = await readFile(new URL(file, dir))
    assert.equal(png.toString('ascii', 1, 4), 'PNG')
    assert.equal(png.readUInt32BE(16), 1280)
    assert.equal(png.readUInt32BE(20), 640)
  }
})

test('Missing Pages paths lead back to the planner and the API portal', { timeout: 45000 }, async t => {
  const live = process.env.TRIPFLOW_TEST_PUBLISHED_PAGES === '1'
  const site = await preview({
    configFile: false, base: '/TripFlow/', appType: 'mpa', build: { outDir: 'pages-dist' },
    preview: { host: '127.0.0.1', port: 0 },
  })
  t.after(() => site.close())
  const base = live ? 'https://andzas.github.io/TripFlow/' : site.resolvedUrls.local[0]
  const browser = await chromium.launch({ channel: 'chrome' })
  t.after(() => browser.close())
  const page = await browser.newPage({ reducedMotion: 'reduce' })
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  if (!live) {
    // Vite preview has no custom error document. Emulate only the two missing requests.
    await page.route('**/missing/example.html', route => route.fulfill({
      status: 404, contentType: 'text/html; charset=utf-8', path: 'pages-dist/404.html',
    }))
  }
  const heading = page.getByRole('heading', { name: 'Сбились с маршрута' })
  for (const [prefix, width] of [['', 1280], ['api/', 390]]) {
    await page.setViewportSize({ width, height: 800 })
    const target = base + prefix + 'missing/example.html'
    assert.equal((await page.goto(target)).status(), 404)
    assert.equal(page.url(), target)
    await heading.waitFor()
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
    const links = page.getByRole('navigation').getByRole('link')
    assert.deepEqual(await links.evaluateAll(nodes => nodes.map(a => a.href)),
      prefix ? [base + 'api/', base] : [base, base + 'api/'])
    await links.first().focus()
    await page.keyboard.press('Enter')
    if (prefix) await page.locator('#access .demo-banner').waitFor()
    else await page.getByRole('heading', { name: 'Вход' }).waitFor()
  }
  await page.goto(base + '#/missing/route')
  await heading.waitFor()
  assert.equal(page.url(), base + '404.html')
  assert.deepEqual(errors, [])
})

test('Pages runs from a subdirectory, persists a trip and separates demo users', { timeout: 90000 }, async t => {
  const site = await preview({
    configFile: false, base: '/TripFlow/', appType: 'mpa', build: { outDir: 'pages-dist' },
    preview: { host: '127.0.0.1', port: 0 },
  })
  t.after(() => site.close())
  const browser = await chromium.launch({ channel: 'chrome' })
  t.after(() => browser.close())
  const context = await browser.newContext()
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  const url = process.env.TRIPFLOW_TEST_PUBLISHED_PAGES === '1'
    ? 'https://andzas.github.io/TripFlow/' : site.resolvedUrls.local[0]
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('response', response => { if (!response.ok()) errors.push(response.url()) })
  await context.route('**/*', route => {
    const target = route.request().url()
    if (target.startsWith(url) && route.request().method() === 'GET' &&
      (target === url + 'favicon.svg' || ['script', 'stylesheet', 'document', 'image', 'font'].includes(route.request().resourceType()))) return route.continue()
    errors.push(target)
    return route.abort()
  })
  await page.goto(url)
  const cards = page.locator('.trip-card')
  const click = name => page.getByRole('button', { name, exact: true }).click()
  await page.getByRole('heading', { name: 'Вход' }).waitFor()
  const banner = page.locator('.demo-banner')
  assert.equal(await banner.innerText(), 'Это демо. Некоторые функции могут не работать.')
  assert.equal(await page.getByText(/Кабинет разработчика|Анна|Максим|Открыть демо/).count(), 0)
  const email = page.getByLabel('Email')
  const password = page.getByLabel('Пароль')
  assert.equal(await password.evaluate(field => field.required), false)
  await email.fill('invalid@local')
  await click('Войти')
  assert.equal(await email.evaluate(field => field.validity.valid), false)
  await email.fill('traveler@example.test')
  await click('Войти')
  await page.locator('.site-header + .demo-banner').waitFor()
  await page.getByRole('link', { name: /Открыть демо/ }).click()
  await cards.nth(2).waitFor()
  assert.ok(page.url().startsWith(url + '#/dashboards/'))
  await click('Создать вариант поездки')
  const city = page.getByRole('combobox', { name: 'Город' })
  await city.fill('Париж')
  await page.getByRole('option', { name: /Париж,? Иль-де-Франс, Франция/ }).waitFor()
  await city.fill('Sochi')
  await page.getByRole('option', { name: /Сочи.*Краснодарский край/ }).first().waitFor()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  for (const [name, value] of Object.entries({
    startDate: '2027-06-10', endDate: '2027-06-15', travelers: '2', budgetRub: '75000',
  })) await page.locator('input[name=' + name + ']').fill(value)
  await click('Подобрать поездку')
  await click('Выбрать отель')
  await click('Дальше к местам')
  await click(/Добавить в поездку: Сочинский художественный музей/)
  await click('Проверить бюджет')
  await page.getByText(/54\s*400\s*₽/).first().waitFor()
  await click('Опубликовать карточку')
  await cards.nth(3).waitFor()
  await page.reload()
  await cards.nth(3).waitFor()
  assert.match(await cards.last().innerText(), /Сочи/)
  await click('Создать ссылку-приглашение')
  const invite = await page.getByLabel('Ссылка для приглашения').inputValue()
  assert.ok(invite.startsWith(url + '#/join/'))
  const friend = await context.newPage()
  friend.on('pageerror', error => errors.push(error.message))
  await friend.goto(invite)
  await friend.getByLabel('Email').fill('other@example.test')
  await friend.getByRole('button', { name: 'Войти', exact: true }).click()
  await friend.getByRole('button', { name: 'Вступить' }).click()
  const shared = friend.locator('.trip-card')
  await shared.nth(2).waitFor()
  assert.equal(await shared.count(), 3)
  assert.match(await shared.last().innerText(), /Сочи/)
  await shared.last().getByRole('button', { name: 'Проголосовать' }).click()
  await shared.last().getByText('Снять голос').waitFor()
  await page.reload()
  await cards.nth(3).waitFor()
  assert.match(await cards.last().innerText(), /Голоса: 1/)
  await page.setViewportSize({ width: 390, height: 844 })
  assert.equal(await page.evaluate(() => document.body.scrollWidth), 390)
  await click('Выйти')
  await page.getByRole('link', { name: 'Зарегистрироваться' }).click()
  await page.getByRole('heading', { name: 'Регистрация' }).waitFor()
  assert.equal((await banner.boundingBox()).width, 390)
  await email.fill('TRAVELER@example.test')
  await click('Зарегистрироваться')
  await page.getByRole('link', { name: /Поездка в Москву/ }).first().waitFor()
  await click('Выйти')
  await email.fill('traveler@example.test')
  await password.fill('x')
  await click('Войти')
  await page.getByRole('link', { name: /Поездка в Москву/ }).first().waitFor()
  page.once('dialog', dialog => dialog.accept())
  await click('Очистить данные')
  await page.getByRole('heading', { name: 'Вход' }).waitFor()
  await email.fill('traveler@example.test')
  await click('Войти')
  await page.getByText('Здесь появятся ваши поездки').waitFor()
  assert.equal(await page.evaluate(() => document.body.scrollWidth), 390)
  assert.deepEqual(errors, [])
})
