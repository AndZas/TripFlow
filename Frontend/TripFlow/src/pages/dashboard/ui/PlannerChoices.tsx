import { Icon } from '../../../shared/ui/Icon'
import type { Attraction, Hotel, RecommendationQueue } from '../model/types'
import { HotelDetails, HotelPrice, MapLink } from './PlanSummary'
import { rubles } from './TripCard'

function QueueStatus<T>({ queue, emptyText }: { queue: RecommendationQueue<T>; emptyText: string }) {
  if (queue.status === 'pending') return <p className="planner-callout" role="status">Ищем варианты…</p>
  if (queue.error) return <p role="alert">{queue.error.message}</p>
  if (queue.status === 'succeeded' && !queue.items.length) return <p className="planner-callout">{emptyText}</p>
  return null
}

function moreLabel(hasMore: boolean | null, hasItems: boolean, next: string) {
  return hasMore === null && hasItems ? 'Повторить поиск' : next
}

export function HotelChoices({ queue, selectedId, position, busy, onMove, onSelect, onMore }: {
  queue: RecommendationQueue<Hotel>
  selectedId: string | null
  position: number
  busy: boolean
  onMove: (position: number) => void
  onSelect: (id: string) => void
  onMore: () => void
}) {
  const index = Math.max(0, Math.min(position, queue.items.length - 1))
  const item = queue.items[index]
  const hasNext = index < queue.items.length - 1
  const canRequestMore = queue.status !== 'pending' && queue.hasMore !== false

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
        <div className="planner-hotel-actions">
          <button type="button" disabled={busy || selectedId === item.id} onClick={() => onSelect(item.id)}>
            {selectedId === item.id ? 'Отель выбран' : 'Выбрать отель'}
          </button>
          <HotelDetails hotel={item.candidate} />
        </div>
      </div>
    </article>}
    <QueueStatus queue={queue} emptyText="Подходящих отелей пока нет. Проверьте даты или лимит на отель." />
    <div className="planner-queue">
      {item && <p className="planner-muted" aria-live="polite">Вариант {index + 1} из {queue.items.length}</p>}
      <div className="trip-actions">
        {item && <button type="button" className="secondary" disabled={busy || index === 0} onClick={() => onMove(index - 1)}>Предыдущий</button>}
        {hasNext && <button type="button" className="secondary" disabled={busy} onClick={() => onMove(index + 1)}>Следующий</button>}
        {canRequestMore && <button type="button" className="secondary" disabled={busy}
          onClick={() => { onMove(queue.items.length); onMore() }}>
          {moreLabel(queue.hasMore, Boolean(item), 'Показать ещё отель')}
        </button>}
      </div>
    </div>
  </>
}

function admissionPrice({ price }: Attraction) {
  if (price === null) return 'Стоимость уточняется'
  if (price.amountRub === 0 && !price.isFromPrice) return 'Бесплатно'
  const unit = price.basis === 'person_admission' ? 'за человека' : 'за группу'
  return `${price.isFromPrice ? 'от ' : ''}${rubles.format(price.amountRub)} ${unit}`
}

export function PlaceChoices({ queue, selectedIds, busy, onToggle, onMore }: {
  queue: RecommendationQueue<Attraction>
  selectedIds: string[]
  busy: boolean
  onToggle: (id: string) => void
  onMore: () => void
}) {
  return <>
    {queue.items.length > 0 && <ul className="planner-places">
      {queue.items.map(({ id, candidate }) => {
        const selected = selectedIds.includes(id)
        return <li key={id} className="planner-place" data-selected={selected}>
          {candidate.imageUrl ? <img src={candidate.imageUrl} alt="" />
            : <span className="icon-tile"><Icon name="pin" /></span>}
          <div className="planner-place-info">
            <h3>{candidate.name}</h3>
            {candidate.address && <p className="planner-muted">{candidate.address}</p>}
            <p className="planner-admission">{admissionPrice(candidate)}</p>
            <MapLink coordinates={candidate.coordinates} />
          </div>
          <button type="button" className="secondary" disabled={busy} aria-pressed={selected}
            aria-label={(selected ? 'Убрать из поездки: ' : 'Добавить в поездку: ') + candidate.name}
            onClick={() => onToggle(id)}>{selected ? 'Убрать' : 'Добавить'}</button>
        </li>
      })}
    </ul>}
    <QueueStatus queue={queue} emptyText="Подходящих мест пока нет. Можно продолжить без посещений." />
    {queue.status !== 'pending' && queue.hasMore !== false &&
      <button type="button" className="secondary planner-more-places" disabled={busy} onClick={onMore}>
        {moreLabel(queue.hasMore, queue.items.length > 0, 'Показать ещё места')}
      </button>}
  </>
}
