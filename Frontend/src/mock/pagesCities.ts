import catalog from '../../../data/destinations.json'
import data from './geonames.tsv?raw'
import type { Destination } from '../pages/dashboard/model/types'

export { samplePlaces } from './places'

export const cities = catalog.destinations
const aliases: Record<string, string[]> = {
  'ru-moscow': ['Moscow', 'Moskva', 'мск'],
  'ru-saint-petersburg': ['Saint Petersburg', 'St Petersburg', 'спб', 'Питер'],
  'ru-kazan': ['Kazan'],
  'ru-nizhny-novgorod': ['Nizhny Novgorod', 'Nizhniy Novgorod'],
}
const countries = new Intl.DisplayNames(['ru'], { type: 'region' })

function normalize(value: string) {
  return value.toLowerCase().replace(/ё/g, 'е').normalize('NFD')
    .replace(/\p{M}/gu, '').replace(/[\s.,'’‐‑–-]+/g, ' ').trim()
}

// Rows are in descending population order, so equally good matches prefer larger cities.
const entries = data.trim().split(/\r?\n/).map(row => {
  const [id, code, lat, lon, region, labels] = row.split('\t')
  const names = labels.split('|')
  return { id: 'gn-' + id, code, lat, lon, region, name: names[0], keys: names.map(normalize) }
})
const byId = new Map(entries.map(entry => [entry.id, entry]))

function destination(entry: typeof entries[number]): Destination {
  const { id, code, lat, lon, region, name } = entry
  return {
    id, city: name, countryCode: code, countryName: countries.of(code) ?? code, regionName: region || null,
    coordinates: { latitude: Number(lat), longitude: Number(lon) },
  }
}

export function findCity(id: string) {
  const entry = byId.get(id)
  return entry ? destination(entry) : cities.find(city => city.id === id)
}

export function matchCity(city: string, countryCode: string, latitude: number, longitude: number) {
  const local = cities.find(c => c.city === city && c.countryCode === countryCode)
  if (local) return local
  const matches = entries.filter(e => e.code === countryCode && e.name === city)
  const match = matches.find(e => Number(e.lat) === latitude && Number(e.lon) === longitude) ?? matches[0]
  return match && destination(match)
}

export function searchCities(query: string) {
  const term = normalize(query)
  if (!term) return []
  const groups: string[][] = [[], [], []]
  function rank(id: string, keys: string[]) {
    const score = keys.includes(term) ? 0 : keys.some(k => k.startsWith(term)) ? 1
      : keys.some(k => k.includes(term)) ? 2 : -1
    if (score >= 0 && groups[score].length < 8) groups[score].push(id)
  }
  cities.forEach(({ id, city }) => rank(id, [city, ...(aliases[id] ?? [])].map(normalize)))
  for (const entry of entries) rank(entry.id, entry.keys)
  return groups.flat().slice(0, 8).map(id => findCity(id)!)
}
