import type { FormEvent } from 'react'
import { Icon } from '../../../shared/ui/Icon'
import type { Attraction, CandidateView, Hotel, RecommendationQueue } from '../model/types'
import { HotelDetails, HotelPrice, HotelSourceLink, MapLink } from './PlanSummary'
import { rubles } from './TripCard'

function QueueStatus<T>({ queue, starting, pendingText, emptyText }: {
  queue: RecommendationQueue<T>; starting: boolean; pendingText: string; emptyText: string
}) {
  if (starting || queue.status === 'pending') return <p className="planner-callout" role="status">{pendingText}</p>
  if (queue.error) return <p role="alert">{queue.error.message}</p>
  if (queue.status === 'partial') return <p className="planner-callout">Поиск завершился частично. Найденные варианты сохранены.</p>
  if (queue.status === 'failed') return <p role="alert">Не удалось подобрать варианты.</p>
  if (queue.status === 'succeeded' && !queue.items.length) return <p className="planner-callout">{emptyText}</p>
  return null
}

function canSearchAgain<T>(queue: RecommendationQueue<T>) {
  return queue.status !== 'pending' && queue.hasMore !== false
}

export function canRefineSearch<T>({ status }: RecommendationQueue<T>) {
  return status === 'succeeded' || status === 'partial' || status === 'failed'
}

function searchLabel(status: RecommendationQueue<unknown>['status'], next: string) {
  if (status === 'partial' || status === 'failed') return 'Повторить поиск'
  return status === 'not_started' ? 'Запустить поиск' : next
}

export function SearchRefinement({ busy, forHotels = false, selectedPlaces = [], onSearch }: {
  busy: boolean
  forHotels?: boolean
  selectedPlaces?: CandidateView<Attraction>[]
  onSearch: (refinement: string | null, replaceAttractionId: string | null, targetHotelTotalRub: number | null) => void
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const hotelTotal = fields.get('targetHotelTotalRub')
    onSearch(String(fields.get('refinement') ?? '').trim() || null,
      String(fields.get('replaceAttractionId') ?? '') || null, hotelTotal ? Number(hotelTotal) : null)
  }

  return <details className="planner-refinement">
    <summary>Уточнить поиск</summary>
    <form onSubmit={submit}>
      <label>Уточнение<input name="refinement" maxLength={2000} disabled={busy} /></label>
      {forHotels && <label>Желаемая сумма за отель, ₽
        <input type="number" name="targetHotelTotalRub" min={1} max={Number.MAX_SAFE_INTEGER} disabled={busy} />
      </label>}
      {selectedPlaces.length > 0 && <label>Варианты на замену
        <select name="replaceAttractionId" disabled={busy}>
          <option value="">Найти дополнительные места</option>
          {selectedPlaces.map(item => <option key={item.id} value={item.id}>{item.candidate.name}</option>)}
        </select>
      </label>}
      <button type="submit" className="secondary" disabled={busy}>Запустить поиск</button>
    </form>
  </details>
}

export function HotelChoices({ queue, selectedId, position, busy, selectionBlocked, onMove, onSelect, onMore }: {
  queue: RecommendationQueue<Hotel>
  selectedId: string | null
  position: number
  busy: boolean
  selectionBlocked: boolean
  onMove: (position: number) => void
  onSelect: (id: string) => void
  onMore: () => void
}) {
  const index = Math.max(0, Math.min(position, queue.items.length - 1))
  const item = queue.items[index]
  const hasNext = index < queue.items.length - 1
  const canRequestMore = !busy && canSearchAgain(queue)

  return <>
    {item && <article className="planner-hotel" key={item.id}>
      {item.candidate.imageUrl && <img src={item.candidate.imageUrl} alt="" />}
      <div className="planner-hotel-body">
        <div>
          <h3>{item.candidate.name}{item.candidate.stars != null && <small> · {item.candidate.stars}★</small>}</h3>
          {item.candidate.address && <p className="planner-muted">{item.candidate.address}</p>}
        </div>
        {item.candidate.recommendationReason && <p>{item.candidate.recommendationReason}</p>}
        <HotelPrice price={item.candidate.price} />
        <HotelSourceLink hotel={item.candidate} />
        <div className="planner-hotel-actions">
          <button type="button" disabled={busy || selectionBlocked || selectedId === item.id} onClick={() => onSelect(item.id)}>
            {selectedId === item.id ? 'Отель выбран' : 'Выбрать отель'}
          </button>
          <HotelDetails hotel={item.candidate} />
        </div>
      </div>
    </article>}
    <QueueStatus queue={queue} starting={busy && queue.status === 'not_started'}
      pendingText="Ищем отели…" emptyText="Подходящих отелей пока нет. Попробуйте уточнить поиск." />
    {(item || canRequestMore) && <div className="planner-queue">
      {item && <p className="planner-muted" aria-live="polite">Вариант {index + 1} из {queue.items.length}</p>}
      <div className="trip-actions">
        {item && <button type="button" className="secondary" disabled={busy || index === 0} onClick={() => onMove(index - 1)}>Предыдущий</button>}
        {hasNext && <button type="button" className="secondary" disabled={busy} onClick={() => onMove(index + 1)}>Следующий</button>}
        {canRequestMore && <button type="button" className="secondary"
          onClick={() => { onMove(queue.items.length); onMore() }}>
          {searchLabel(queue.status, 'Показать ещё отель')}
        </button>}
      </div>
    </div>}
  </>
}

function admissionPrice({ price }: Attraction) {
  if (price === null) return 'Стоимость уточняется'
  if (price.amountRub === 0 && !price.isFromPrice) return 'Бесплатно'
  const unit = price.basis === 'person_admission' ? 'за человека' : 'за группу'
  return `${price.isFromPrice ? 'от ' : ''}${rubles.format(price.amountRub)} ${unit}`
}

export function PlaceChoices({ queue, selectedIds, busy, selectionBlocked, onToggle, onMore }: {
  queue: RecommendationQueue<Attraction>
  selectedIds: string[]
  busy: boolean
  selectionBlocked: boolean
  onToggle: (id: string) => void
  onMore: () => void
}) {
  return <>
    {queue.items.length > 0 && <ul className="planner-places">
      {queue.items.map(({ id, candidate, needsReview }) => {
        const selected = selectedIds.includes(id)
        return <li key={id} className="planner-place" data-selected={selected}>
          {candidate.imageUrl ? <img src={candidate.imageUrl} alt="" />
            : <span className="icon-tile"><Icon name="pin" /></span>}
          <div className="planner-place-info">
            <h3>{candidate.name}</h3>
            {candidate.address && <p className="planner-muted">{candidate.address}</p>}
            <p className="planner-admission">{admissionPrice(candidate)}</p>
            <MapLink coordinates={candidate.coordinates} />
            {needsReview && <small>Нужно проверить для новых параметров</small>}
          </div>
          {!needsReview && <button type="button" className="secondary" disabled={busy || selectionBlocked} aria-pressed={selected}
            aria-label={(selected ? 'Убрать из поездки: ' : 'Добавить в поездку: ') + candidate.name}
            onClick={() => onToggle(id)}>{selected ? 'Убрать' : 'Добавить'}</button>}
        </li>
      })}
    </ul>}
    <QueueStatus queue={queue} starting={busy && queue.status === 'not_started'}
      pendingText="Ищем места…" emptyText="Подходящих мест пока нет. Можно продолжить без посещений." />
    {!busy && canSearchAgain(queue) &&
      <button type="button" className="secondary planner-more-places" onClick={onMore}>
        {searchLabel(queue.status, 'Показать ещё места')}
      </button>}
  </>
}
