import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ApiError, errorMessage } from '../../../shared/api/client'
import { Icon } from '../../../shared/ui/Icon'
import { saveCard, searchDestinations } from '../api/dashboard'
import type { Card, Destination, TripInput } from '../model/types'

export function CardEditor({ dashboardId, card, destinations, onClose, onSave }: {
  dashboardId: string
  card?: Card
  destinations: Destination[]
  onClose: () => void
  onSave: (card: Card) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [startDate, setStartDate] = useState(card?.trip.startDate ?? '')

  useEffect(() => { dialog.current?.showModal() }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const input: TripInput = {
      destinationId: String(fields.get('destinationId')),
      startDate,
      endDate: String(fields.get('endDate')),
      travelers: Number(fields.get('travelers')),
      budgetRub: Number(fields.get('budgetRub')),
      preferences: String(fields.get('preferences')).trim() || null,
    }
    setPending(true)
    setError('')
    try {
      const saved = await saveCard(dashboardId, input, card?.id)
      dialog.current?.close()
      onSave(saved)
    } catch (error) {
      setError(errorMessage(error))
    } finally {
      setPending(false)
    }
  }

  return <dialog ref={dialog} className="trip-editor" aria-labelledby="trip-editor-title"
    onClose={onClose} onCancel={event => { if (pending) event.preventDefault() }}>
    <span className="icon-tile dialog-icon"><Icon name="pin" /></span>
    <h2 id="trip-editor-title">{card ? 'Редактировать вариант' : 'Новый вариант поездки'}</h2>
    <form onSubmit={submit}>
      <CityPicker card={card} destinations={destinations} />
      <div className="trip-editor-fields">
        <label>Начало<input type="date" name="startDate" value={startDate} required
          onChange={event => setStartDate(event.target.value)} /></label>
        <label>Окончание<input type="date" name="endDate" min={startDate} required defaultValue={card?.trip.endDate} /></label>
        <label>Путешественники<input type="number" name="travelers" min={1} max={2147483647} required defaultValue={card?.trip.travelers ?? 1} /></label>
        <label>Бюджет группы, ₽<input type="number" name="budgetRub" min={1} max={Number.MAX_SAFE_INTEGER} required defaultValue={card?.trip.budgetRub} /></label>
      </div>
      <label>Предпочтения<textarea name="preferences" rows={3} maxLength={2000} defaultValue={card?.trip.preferences ?? ''} /></label>
      {error && <p role="alert">{error}</p>}
      <div className="dialog-actions">
        <button type="button" className="secondary" disabled={pending} onClick={() => dialog.current?.close()}>Отмена</button>
        <button disabled={pending}>
          {pending ? 'Сохраняем…' : card ? 'Сохранить' : 'Создать черновик'}
        </button>
      </div>
    </form>
  </dialog>
}

function CityPicker({ card, destinations }: { card?: Card; destinations: Destination[] }) {
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Destination | undefined>(card?.destination)
  const [destinationId, setDestinationId] = useState(card?.trip.destinationId ?? '')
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
  const options = new Map((current && !current.error ? current.items : builtIn).map(city => [city.id, city]))
  const saved = selected ?? destinations.find(city => city.id === destinationId)
  if (saved && !options.has(saved.id)) options.set(saved.id, saved)

  return <>
    <label>Поиск города
      <input type="search" placeholder="Введите название города" maxLength={120}
        value={query} onChange={event => setQuery(event.target.value)}
        onKeyDown={event => { if (event.key === 'Enter') event.preventDefault() }} />
    </label>
    {search && <p className="city-search-status" role="status">
      {!current ? 'Ищем города…' : current.error ?? (current.items.length === 0 ? 'Города не найдены.' : '')}
    </p>}
    <label>Направление
      <select name="destinationId" value={destinationId} required onChange={event => {
        setDestinationId(event.target.value)
        setSelected(options.get(event.target.value))
      }}>
        <option value="" disabled>Выберите город</option>
        {[...options.values()].map(city => <option key={city.id} value={city.id}>
          {[...new Set([city.city, city.regionName, city.countryName].filter(Boolean))].join(', ')}
        </option>)}
      </select>
    </label>
  </>
}
