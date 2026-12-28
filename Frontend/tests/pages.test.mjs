import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

test('Pages runs from a subdirectory, persists a trip and separates demo users', { timeout: 60000 }, async t => {
  const site = await preview({
    configFile: false, appType: 'mpa', build: { outDir: 'pages-dist' },
    preview: { host: '127.0.0.1', port: 0 },
  })
  t.after(() => site.close())
  const browser = await chromium.launch({ channel: 'chrome' })
  t.after(() => browser.close())
  const page = await browser.newPage()
  page.setDefaultTimeout(8000)
  const url = site.resolvedUrls.local[0] + 'demo/'
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('response', response => { if (!response.ok()) errors.push(response.url()) })
  await page.route('**/*', route => {
    const target = route.request().url()
    if (target.startsWith(url) && !target.includes('/api/')) return route.continue()
    errors.push(target)
    return route.abort()
  })
  await page.goto(url)
  const cards = page.locator('.trip-card')
  const click = name => page.getByRole('button', { name, exact: true }).click()
  await cards.nth(2).waitFor()
  assert.equal(page.url(), url)
  await click('Создать вариант поездки')
  await page.getByRole('combobox', { name: 'Город' }).fill('Казан')
  await page.getByRole('option', { name: /Казань/ }).click()
  for (const [name, value] of Object.entries({
    startDate: '2027-06-10', endDate: '2027-06-15', travelers: '2', budgetRub: '75000',
  })) await page.locator('input[name=' + name + ']').fill(value)
  await click('Подобрать поездку')
  await click('Выбрать отель')
  await click('Дальше к местам')
  await click(/Добавить в поездку: Национальный музей/)
  await click('Проверить бюджет')
  await page.getByText(/54\s*400\s*₽/).first().waitFor()
  await click('Опубликовать карточку')
  await cards.nth(3).waitFor()
  await page.reload()
  await cards.nth(3).waitFor()
  assert.match(await cards.last().innerText(), /Казань/)
  await click('Войти как Максим')
  await click('Вступить')
  await cards.nth(2).waitFor()
  assert.equal(await cards.count(), 3)
  await cards.last().getByRole('button', { name: 'Проголосовать' }).click()
  await cards.last().getByText('Снять голос').waitFor()
  await page.getByLabel('Участник демо').selectOption('anna')
  await page.getByRole('link', { name: /Поездка в Москву/ }).first().click()
  await cards.nth(3).waitFor()
  assert.match(await cards.last().innerText(), /Голоса: 1/)
  await page.setViewportSize({ width: 390, height: 844 })
  assert.equal(await page.evaluate(() => document.body.scrollWidth), 390)
  page.once('dialog', dialog => dialog.accept())
  await click('Сбросить демо')
  await page.getByText('Войти как Максим').waitFor()
  assert.equal(await cards.count(), 3)
  assert.deepEqual(errors, [])
})
