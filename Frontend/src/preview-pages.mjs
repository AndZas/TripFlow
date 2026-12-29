import { copyFile, readFile, writeFile } from 'node:fs/promises'

// Only the two static demos should advertise the public GitHub Pages URLs.
const site = 'https://andzas.github.io/TripFlow/'
const covers = new URL('../../docs/art/previews/', import.meta.url)
const output = new URL('../pages-dist/', import.meta.url)

for (const { path, file, title, description, alt } of [
  {
    path: '',
    file: 'planner.png',
    title: 'TripFlow — куда поедем вместе?',
    description: 'Сравните отели, места и расходы на всю компанию. Соберите свой вариант поездки и проголосуйте на демодоске.',
    alt: 'TripFlow. Куда поедем вместе? Поезд на фоне гор и метка на карте в лучах заката.',
  },
  {
    path: 'api/',
    file: 'api.png',
    title: 'TripFlow API — от запроса до сметы',
    description: 'Измените JSON-запрос в консоли, подберите отель и рассчитайте расходы на поездку. Демо работает без ключа API.',
    alt: 'TripFlow API. От запроса до сметы. Ночной поезд на фоне гор под звёздным небом.',
  },
]) {
  const url = site + path
  const image = url + file
  const tags = {
    description,
    'og:type': 'website',
    'og:site_name': 'TripFlow',
    'og:locale': 'ru_RU',
    'og:url': url,
    'og:title': title,
    'og:description': description,
    'og:image': image,
    'og:image:type': 'image/png',
    'og:image:width': '1280',
    'og:image:height': '640',
    'og:image:alt': alt,
    'twitter:card': 'summary_large_image',
    'twitter:title': title,
    'twitter:description': description,
    'twitter:image': image,
    'twitter:image:alt': alt,
  }
  const meta = Object.entries(tags).map(([key, value]) => {
    const attr = key.startsWith('og:') ? 'property' : 'name'
    const content = value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')
    return `<meta ${attr}="${key}" content="${content}">`
  })
  const index = new URL(path + 'index.html', output)
  const html = (await readFile(index, 'utf8')).replace(/<meta name="description"[^>]*>\s*/, '')
  if (!html.includes('</head>')) throw new Error(`Missing head in ${index}`)
  await copyFile(new URL(file, covers), new URL(path + file, output))
  await writeFile(index, html.replace('</head>', `  ${meta.join('\n  ')}\n</head>`))
}
