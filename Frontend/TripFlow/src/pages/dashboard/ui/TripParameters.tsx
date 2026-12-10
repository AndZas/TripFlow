import { useEffect, useState } from 'react'
import { ApiError, errorMessage } from '../../../shared/api/client'
import { searchDestinations } from '../api/dashboard'
import type { Destination, TripInput } from '../model/types'

const maxPreferencesLength = 2000
const savedChildrenPattern = /(?:^|\r?\n)Детей в поездке: ([1-9]\d*) \(входят в общее число путешественников\)\.$/

export function tripFields(trip?: TripInput) {
  const preferences = trip?.preferences ?? ''
  const children = savedChildrenPattern.exec(preferences)
  return {
    destinationId: trip?.destinationId ?? '',
    startDate: trip?.startDate ?? '',
    endDate: trip?.endDate ?? '',
    travelers: String(trip?.travelers ?? 1),
    budgetRub: String(trip?.budgetRub ?? ''),
    preferences: children ? preferences.slice(0, children.index) : preferences,
    withChildren: children !== null,
    childrenCount: children?.[1] ?? '',
  }
}

export type TripFields = ReturnType<typeof tripFields>

function childrenPreference(fields: TripFields) {
  const count = Number(fields.childrenCount)
  if (!fields.withChildren || !Number.isInteger(count) || count < 1 || count > Number(fields.travelers)) return ''
  return `Детей в поездке: ${count} (входят в общее число путешественников).`
}

export function tripInput(fields: TripFields): TripInput {
  const { destinationId, startDate, endDate, travelers, budgetRub, preferences } = fields
  return {
    destinationId, startDate, endDate,
    travelers: Number(travelers), budgetRub: Number(budgetRub),
    preferences: [preferences.trim(), childrenPreference(fields)].filter(Boolean).join('\n') || null,
  }
}

export function TripParameters({ fields, destinations, savedDestination, onChange }: {
  fields: TripFields
  destinations: Destination[]
  savedDestination?: Destination | null
  onChange: (fields: TripFields) => void
}) {
  const childrenLine = childrenPreference(fields)
  const preferencesLimit = maxPreferencesLength - (childrenLine ? childrenLine.length + 1 : 0)
  const preferencesError = fields.preferences.trim().length > preferencesLimit
    ? `Сократите пожелания до ${preferencesLimit} символов, чтобы добавить данные о детях.`
    : ''

  function bind(name: Exclude<keyof TripFields, 'withChildren'>) {
    return {
      name, value: fields[name],
      onChange: (event: { currentTarget: { value: string } }) => onChange({ ...fields, [name]: event.currentTarget.value }),
    }
  }

  return <div className="trip-editor-fields">
    <CityPicker destinationId={fields.destinationId} destinations={destinations} savedDestination={savedDestination}
      onChange={destinationId => onChange({ ...fields, destinationId })} />
    <label>Начало поездки
      <input type="date" {...bind('startDate')} min="0001-01-01" max="9999-12-31" required />
    </label>
    <label>Окончание поездки
      <input type="date" {...bind('endDate')} min={fields.startDate || '0001-01-01'} max="9999-12-31" required />
    </label>
    <label>Путешественники
      <input type="number" {...bind('travelers')} min={1} max={2147483647} required />
    </label>
    <label>Бюджет группы, ₽
      <input type="number" {...bind('budgetRub')} min={1} max={Number.MAX_SAFE_INTEGER} required
        aria-describedby="trip-budget-hint" />
      <small id="trip-budget-hint">На всю поездку, без дороги до города.</small>
    </label>
    <label className="trip-editor-checkbox trip-editor-wide">
      <input type="checkbox" checked={fields.withChildren}
        onChange={event => onChange({ ...fields, withChildren: event.currentTarget.checked })} />
      С нами дети
    </label>
    {fields.withChildren && <label>Количество детей
      <input type="number" {...bind('childrenCount')} min={1} max={Number(fields.travelers) || 1}
        aria-describedby="trip-children-hint" required />
      <small id="trip-children-hint">Дети входят в общее число путешественников.</small>
    </label>}
    <label className="trip-editor-wide"><span>Пожелания <small>(необязательно)</small></span>
      <textarea {...bind('preferences')} rows={3} maxLength={preferencesLimit}
        ref={element => { element?.setCustomValidity(preferencesError) }}
        placeholder="Например, отдельные номера и прогулки по городу" />
      {childrenLine && <small>Автоматически добавится: {childrenLine}</small>}
      {preferencesError && <small role="alert">{preferencesError}</small>}
    </label>
  </div>
}

function CityPicker({ destinationId, destinations, savedDestination, onChange }: {
  destinationId: string
  destinations: Destination[]
  savedDestination?: Destination | null
  onChange: (id: string) => void
}) {
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Destination>()
  const [result, setResult] = useState<{ query: string; items: Destination[]; error?: string }>()
  const search = query.trim()

  useEffect(() => {
    if (!search) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      searchDestinations(search, controller.signal)
        .then(items => { if (!controller.signal.aborted) setResult({ query: search, items }) })
        .catch(error => {
          if (controller.signal.aborted) return
          const message = error instanceof ApiError && error.status === 503
            ? 'Поиск городов сейчас недоступен.' : errorMessage(error)
          setResult({ query: search, items: [], error: message })
        })
    }, 300)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [search])

  const current = result?.query === search ? result : undefined
  const builtIn = search ? destinations.filter(city =>
    city.city.toLocaleLowerCase('ru').includes(search.toLocaleLowerCase('ru'))) : destinations
  const options = new Map([...builtIn, ...(current?.items ?? [])].map(city => [city.id, city]))
  const saved = [selected, savedDestination, ...destinations].find(city => city?.id === destinationId)
  if (saved && !options.has(saved.id)) options.set(saved.id, saved)

  return <>
    <label className="trip-editor-wide">Поиск города
      <input type="search" placeholder="Введите название города" maxLength={120}
        value={query} onChange={event => setQuery(event.currentTarget.value)}
        onKeyDown={event => { if (event.key === 'Enter') event.preventDefault() }} />
    </label>
    {search && <p className="city-search-status trip-editor-wide" role="status">
      {!current ? 'Ищем города…' : current.error ?? (options.size === 0 ? 'Города не найдены.' : '')}
    </p>}
    <label className="trip-editor-wide">Направление
      <select name="destinationId" value={destinationId} required onChange={event => {
        setSelected(options.get(event.currentTarget.value))
        onChange(event.currentTarget.value)
      }}>
        <option value="" disabled>Выберите город</option>
        {[...options.values()].map(city => <option key={city.id} value={city.id}>
          {[...new Set([city.city, city.regionName, city.countryName].filter(Boolean))].join(', ')}
        </option>)}
      </select>
    </label>
  </>
}
