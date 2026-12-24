import type { Budget, BudgetSummary, Hotel, PlannedCard } from '../model/types'
import { rubles } from './TripCard'

export function BudgetDetails({ result }: { result: BudgetSummary }) {
  const { accommodationRub, attractionsRub, expenses, totalRub, perPersonRub, remainingRub, complete, isLowerBound } = result
  const lines = [
    ['Проживание', accommodationRub],
    ['Достопримечательности', attractionsRub],
    ['Питание', expenses.foodTotalRub],
    ['Городской транспорт', expenses.localTransportTotalRub],
    ['Прочие расходы', expenses.otherExpensesTotalRub],
    ['Резерв', expenses.reserveTotalRub],
  ] as const
  return <>
    <dl className="trip-costs">
      {lines.map(([label, amount]) => <div key={label}>
        <dt>{label}</dt><dd>{amount === null ? 'Стоимость уточняется' : rubles.format(amount)}</dd>
      </div>)}
      <div className="trip-total"><dt>{isLowerBound ? 'Известный минимум' : 'Оценка на группу'}</dt>
        <dd>{rubles.format(totalRub)}</dd></div>
      <div><dt>{isLowerBound ? 'Известный минимум на человека' : 'На человека'}</dt>
        <dd>{rubles.format(perPersonRub)}</dd></div>
      {remainingRub !== null && <div className={remainingRub < 0 ? 'budget-over' : 'budget-balance'}>
        <dt>{remainingRub < 0 ? 'Превышение бюджета' : 'Остаток бюджета'}</dt>
        <dd>{rubles.format(Math.abs(remainingRub))}</dd></div>}
    </dl>
    {(!complete || isLowerBound) && <p className="planner-callout">
      {complete ? 'В смете есть цены «от». Итоговая сумма может быть выше.'
        : 'Смета неполная. Часть цен неизвестна, поэтому итоговая сумма может быть выше.'}
    </p>}
  </>
}

export function BudgetStatus({ budget }: { budget: Budget }) {
  if (budget.status === 'succeeded' && budget.result) return <BudgetDetails result={budget.result} />
  if (budget.status === 'pending') return <p role="status">Рассчитываем смету…</p>
  if (budget.status === 'failed') return <p role="alert">{budget.error?.message ?? 'Не удалось рассчитать смету.'}</p>
  if (budget.status === 'stale') return <p role="status" className="planner-callout">Смету нужно пересчитать после изменений.</p>
  return <p>Разбивка появится после расчёта на шаге «Бюджет».</p>
}

export function HotelPrice({ price }: { price: Hotel['price'] }) {
  return <div className="hotel-price">
    <strong>{price === null ? 'Стоимость уточняется' : rubles.format(price)}</strong>
    {price !== null && <small>За всю группу и все ночи</small>}
  </div>
}

export function MapLink({ coordinates }: { coordinates: Hotel['coordinates'] }) {
  if (!coordinates) return null
  const { latitude, longitude } = coordinates
  return <a href={`https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=16/${latitude}/${longitude}`}
    target="_blank" rel="noreferrer">Открыть на карте</a>
}

export function HotelSourceLink({ hotel }: { hotel: Hotel }) {
  if (!/^https:\/\//i.test(hotel.sourceUrl ?? '')) return null
  return <a className="hotel-source-link" href={hotel.sourceUrl} target="_blank" rel="noreferrer">
    Открыть страницу отеля
  </a>
}

export function HotelDetails({ hotel, compact = false }: { hotel: Hotel; compact?: boolean }) {
  return <details className="hotel-details">
    <summary>{compact ? 'Подробнее об отеле' : 'Подробнее'}</summary>
    <div>
      {hotel.description && <p>{hotel.description}</p>}
      {hotel.tariff?.name && <p>Тариф · {hotel.tariff.name}</p>}
      <MapLink coordinates={hotel.coordinates} />
      {!hotel.description && !hotel.tariff?.name && !hotel.coordinates && <p>Дополнительные сведения пока недоступны.</p>}
    </div>
  </details>
}

export function SelectedHotel({ card }: { card: PlannedCard }) {
  const item = card.recommendations.hotels.items.find(item => item.id === card.selection.hotelId)
  if (!item) return null
  const { candidate: hotel, needsReview } = item
  return <div className="selected-hotel">
    {hotel.imageUrl && <img src={hotel.imageUrl} alt="" />}
    <div className="selected-hotel-info">
      <div className="hotel-identity">
        <div>
          <small>Выбранный отель{hotel.stars != null && ` · ${hotel.stars}★`}</small>
          <strong>{hotel.name}</strong>
          {hotel.address && <p>{hotel.address}</p>}
          {hotel.tariff?.name && <p>Тариф · {hotel.tariff.name}</p>}
        </div>
        <HotelPrice price={hotel.price} />
      </div>
      {needsReview && <p className="planner-callout">Проверьте отель для новых параметров поездки.</p>}
      <HotelSourceLink hotel={hotel} />
      <HotelDetails hotel={hotel} compact />
    </div>
  </div>
}

export function PlanSummary({ card, review = false }: { card: PlannedCard; review?: boolean }) {
  const { recommendations, selection, budget, trip } = card
  const places = recommendations.attractions.items.filter(item => selection.attractionIds.includes(item.id))
  return <>
    {review && (trip.startDate === trip.endDate ? <p>Поездка без ночёвки.</p> : <SelectedHotel card={card} />)}
    {(review || places.length > 0) && <div className="plan-places">
      <strong>Достопримечательности</strong>
      {places.length ? <ul>{places.map(item => <li key={item.id}>
        {item.candidate.name}{item.needsReview && ' · нужно проверить'}
      </li>)}</ul>
        : <p>Без посещений.</p>}
    </div>}
    {!review && budget.status !== 'not_started' && <BudgetStatus budget={budget} />}
  </>
}
