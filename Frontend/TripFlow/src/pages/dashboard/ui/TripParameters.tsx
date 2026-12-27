import { useEffect, useId, useState, type KeyboardEvent } from 'react'
import { ApiError, errorMessage, isPages } from '../../../shared/api/client'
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
    <div className="trip-editor-basics">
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
      <label className="trip-editor-checkbox">
        <input type="checkbox" checked={fields.withChildren}
          onChange={event => onChange({ ...fields, withChildren: event.currentTarget.checked })} />
        С нами дети
      </label>
      <label className="trip-editor-children-count">Количество детей
        <input type="number" {...bind('childrenCount')} min={1} max={Number(fields.travelers) || 1}
          aria-describedby="trip-children-hint" disabled={!fields.withChildren} required={fields.withChildren} />
        <small id="trip-children-hint">Дети входят в общее число путешественников.</small>
      </label>
    </div>
    <label><span>Пожелания <small>(необязательно)</small></span>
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
  const fieldId = useId()
  const listId = `${fieldId}-cities`
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Destination>()
  const [result, setResult] = useState<{ query: string; items: Destination[]; error?: string }>()
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const search = destinationId ? '' : query.trim()

  useEffect(() => {
    if (!open || !search) return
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
    }, 250)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [open, search])

  const current = result?.query === search ? result : undefined
  const searchName = search.toLocaleLowerCase('ru')
  const builtIn = destinations.filter(city => city.city.toLocaleLowerCase('ru').includes(searchName))
  const saved = [selected, savedDestination, ...destinations].find(city => city?.id === destinationId)
  const matches = saved ? [saved, ...builtIn] : builtIn
  const options = [...new Map([...matches, ...(current?.items ?? [])].map(city => [city.id, city])).values()]
  const status = search && options.length === 0
    ? current?.error ?? (current ? (isPages ? 'Выберите Москву, Казань, Санкт-Петербург или Нижний Новгород.' : 'Города не найдены.') : 'Ищем города…') : ''
  const expanded = open && (options.length > 0 || Boolean(status))
  const activeId = expanded && options[activeIndex] ? `${listId}-${activeIndex}` : undefined

  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' })
  }, [activeId])

  function close() {
    setOpen(false)
    setActiveIndex(-1)
  }

  function choose(city: Destination) {
    setSelected(city)
    setQuery('')
    close()
    onChange(city.id)
  }

  function handleKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setOpen(true)
      if (options.length === 0) return
      setActiveIndex(index => {
        if (event.key === 'ArrowDown') return (index + 1) % options.length
        return index <= 0 ? options.length - 1 : index - 1
      })
    } else if (event.key === 'Enter') {
      const option = expanded ? options[activeIndex] ?? (search ? options[0] : undefined) : undefined
      if (option || !destinationId) event.preventDefault()
      if (option) choose(option)
    } else if (event.key === 'Escape' && expanded) {
      event.preventDefault()
      close()
    }
  }

  return <div className="city-picker">
    <label htmlFor={fieldId}>Город
      <input id={fieldId} type="text" role="combobox" autoComplete="off" required maxLength={120}
        aria-autocomplete="list" aria-expanded={expanded} aria-controls={expanded ? listId : undefined}
        aria-activedescendant={activeId} placeholder="Введите название города"
        value={destinationId ? saved?.city ?? destinationId : query}
        ref={input => { input?.setCustomValidity(!destinationId && query.trim() ? 'Выберите город из подсказок.' : '') }}
        onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onBlur={close} onKeyDown={handleKey}
        onChange={event => {
          setQuery(event.currentTarget.value)
          setOpen(true)
          setActiveIndex(-1)
          if (destinationId) onChange('')
        }} />
    </label>
    {expanded && <div className="city-picker-popup">
      <ul id={listId} role="listbox" aria-label="Подсказки городов">
        {options.map((city, index) => {
          const region = [...new Set([city.regionName, city.countryName])]
            .filter(part => part && part !== city.city).join(', ')
          return <li key={city.id} id={`${listId}-${index}`} role="option" aria-selected={index === activeIndex}
            onMouseDown={event => event.preventDefault()} onClick={() => choose(city)}>
            <strong>{city.city}</strong>{region && <small>{region}</small>}
          </li>
        })}
      </ul>
      {status && <p className="city-search-status" role="status">{status}</p>}
    </div>}
  </div>
}
