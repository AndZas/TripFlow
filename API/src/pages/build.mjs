import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { hotels, visits, landmarks, rates } from './catalog.js'

const source = new URL('../tripflow_api/portal_assets/', import.meta.url)
const output = new URL('../../../Frontend/pages-dist/api/', import.meta.url)
const read = file => readFile(new URL(file, source), 'utf8')
const write = (file, data) => writeFile(new URL(file, output), data)
await mkdir(output, { recursive: true })
for (const file of ['brand.svg', 'portal.css', 'portal-boot.js', 'preference-view.js', 'metrics.js', 'card-builder.js']) {
  await copyFile(new URL(file, source), new URL(file, output))
}
for (const file of ['demo.js', 'tasks.js', 'catalog.js', 'metrics-demo.js', 'demo.css']) {
  await copyFile(new URL(file, import.meta.url), new URL(file, output))
}

const { destinations } = JSON.parse(await read('../../../../data/destinations.json'))

// Keep the production portal untouched. Fail the build if a binding changes upstream.
function bind(text, from, to) {
  if (text.split(from).length !== 2) throw new Error('Check portal binding: ' + from)
  return text.replace(from, () => to)
}

const consolePanel = await readFile(new URL('console.html', import.meta.url), 'utf8')
const docs = 'https://github.com/AndZas/TripFlow/tree/main/API'
const policy = `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; connect-src 'none'; form-action 'none'; base-uri 'none'">`
let html = (await read('index.html')).replaceAll('/portal/assets/', './')
  .replaceAll('href="/docs"', 'href="' + docs + '"').replace('href="/portal"', 'href="./"')
  .replace('<title>', policy + '\n  <title>')
  .replace('</head>', '  <link rel="stylesheet" href="./demo.css">\n</head>')
html = bind(html, '<section data-section="metrics">', consolePanel + '<section data-section="metrics">')
const admin = '<button class="nav-item" id="admin-nav"'
html = bind(html, admin, `<button class="nav-item" data-view="console" type="button">
  <svg viewBox="0 0 24 24"><path d="M4 6l6 6-6 6m8 0h8"/></svg>Консоль API</button>\n` + admin)
html = bind(html, '<div id="builder-city-options"', `<small class="metadata">
                      <a href="https://github.com/AndZas/TripFlow/blob/main/Frontend/src/mock/GEONAMES.md" target="_blank" rel="noopener">Города © GeoNames</a>
                    </small>
                    <div id="builder-city-options"`)
const banner = '<p class="demo-banner">Это демо. Некоторые функции могут не работать.</p>'
html = bind(html, '<main id="access" class="access" hidden>', '<main id="access" class="access" hidden>' + banner)
html = bind(html, '</header>', '</header>' + banner)
html = bind(html, 'name="email" type="email"', 'name="email" type="email" pattern=".+@.+[.].+"')
// Retain the field for the portal UI, but leave it out of FormData.
html = bind(html, 'name="password" type="password" autocomplete="current-password" maxlength="128" required',
  'id="password" type="password" autocomplete="off"')
await write('index.html', html)

let portal = await read('portal.js')
portal = bind(portal, 'fetch("/portal/data" + path, options)', 'demoRequest(path, options)')
portal = bind(portal, 'window.location.origin', '"Учебный режим · только в этой вкладке"')
portal = bind(portal, 'Скопируйте значение в конфигурацию сервиса. В кабинете останутся последние символы.',
  'Учебный ключ действует только в консоли демо. Настоящий API его не принимает.')
portal = bind(portal, 'Для нового аккаунта задайте пароль от 12 символов. Для повторной заявки используйте прежний пароль.',
  'Укажите email, чтобы получить доступ к кабинету разработчика.')
portal = bind(portal, 'form.elements.password.autocomplete = register ? "new-password" : "current-password";', '')
portal = bind(portal, 'metrics.open(account.role);', 'metrics.open(account.role);\n  openDemoSession();')
await write('portal.js', 'import { demoRequest, startDemo, openDemoSession } from "./demo.js";\n' + portal + '\nstartDemo();\n')

const rows = hotels.map(h => `<article id="hotel-${h.id}" class="panel"><h2>${h.name} · ${h.stars} ★</h2>
  <p>${h.room} · ${h.rate} ₽ за номер за ночь · ${h.metro} мин до метро</p></article>`)
for (const { id, city } of [...destinations, { id: 'places', city: 'Другие города' }]) {
  rows.push(`<article id="${id}" class="panel"><h2>${city}</h2>` +
    visits.map(({ category }, i) => {
      const name = landmarks[id]?.[i] ?? category
      const { amount, group } = visits[i]
      const price = amount == null ? 'цена неизвестна' : group ? 'от ' + amount + ' ₽ за группу'
        : amount ? amount + ' ₽ за человека' : 'вход свободный'
      return `<p>${name} · ${price}</p>`
    }).join('') + '</article>')
}
await write('catalog.html', `<!doctype html><html lang="ru"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Учебный каталог · TripFlow API</title><link rel="stylesheet" href="portal.css">
  <link rel="stylesheet" href="demo.css"></head><body><main class="content builder-results">
  <a href="./">← Кабинет API</a><h1>Учебный каталог</h1>
  <p>Примеры для демо TripFlow. Отели вымышлены, цены условны. Во всех городах действуют одинаковые ставки.
  Для каждого участника считаем отдельный номер на каждую ночь.</p>
  ${rows.join('\n')}
  <article class="panel" id="budget"><h2>Дополнительные расходы</h2>
  <p>За день на человека закладываем ${rates.food} ₽ на еду, ${rates.transport} ₽ на транспорт и ${rates.other} ₽ на прочие расходы.
  Включённый завтрак экономит ${rates.breakfast} ₽ со второго дня. Резерв составляет 10% бюджета группы с округлением вверх.</p>
  </article></main></body></html>`)
