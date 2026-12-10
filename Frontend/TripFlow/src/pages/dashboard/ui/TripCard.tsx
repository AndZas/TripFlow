import { useId, useRef, useState, type ReactNode } from 'react'
import { Icon } from '../../../shared/ui/Icon'
import type { Card, Destination } from '../model/types'

export const rubles = new Intl.NumberFormat('ru-RU', {
  style: 'currency', currency: 'RUB', maximumFractionDigits: 0,
})
export const tripDates = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeZone: 'UTC' })
const nightPlural = new Intl.PluralRules('ru-RU')
const nightUnits: Partial<Record<Intl.LDMLPluralRule, string>> = { one: 'ночь', few: 'ночи' }

export function tripCity(destinationId: string, destinations: Destination[], savedDestination?: Destination | null) {
  return savedDestination?.city ?? destinations.find(destination => destination.id === destinationId)?.city ??
    (destinationId === 'ru-moscow' ? 'Москва' : destinationId)
}

export function TripCard({ card, destinations, title, label, alternateArt = false, hotel, plan, children }: {
  card: Card
  destinations: Destination[]
  title?: string
  label?: string
  alternateArt?: boolean
  hotel?: ReactNode
  plan?: ReactNode
  children?: ReactNode
}) {
  const { trip } = card
  const isMoscow = trip.destinationId === 'ru-moscow'
  const tripName = title ?? tripCity(trip.destinationId, destinations, card.destination)
  const heading = <h3>{tripName}</h3>
  const start = new Date(trip.startDate)
  const end = new Date(trip.endDate)
  const nights = (end.getTime() - start.getTime()) / 86_400_000
  const nightUnit = nightUnits[nightPlural.select(nights)] ?? 'ночей'

  return <li className="panel trip-card" id={'trip-card-' + card.id} tabIndex={-1}>
    <div className={`trip-card-art${isMoscow ? ' trip-card-art-moscow' : ''}${alternateArt ? ' trip-card-art-alternate' : ''}`}
      aria-hidden="true" />
    <div className={label ? 'trip-card-heading has-label' : 'trip-card-heading'}>
      {label ? <p className="trip-label">{label}</p> : heading}
      <span className="trip-card-status" aria-live="polite">
        {card.isPublished && <Icon name="heart" />}
        {card.isPublished ? 'Голоса: ' + card.voteCount : 'Черновик'}
      </span>
      {label && heading}
    </div>
    <p className="trip-card-date"><Icon name="calendar" />
      <span>{tripDates.formatRange(start, end)} · {nights === 0 ? 'Без ночёвки' : `${nights} ${nightUnit}`}</span>
    </p>
    <dl className="trip-facts">
      <div><dt>Целевой бюджет</dt><dd>{rubles.format(trip.budgetRub)}</dd></div>
      <div><dt>Путешественники</dt><dd>{trip.travelers}</dd></div>
    </dl>
    {trip.preferences && <p className="trip-preferences">{trip.preferences}</p>}
    {hotel}
    {plan && <TripPlanDialog tripName={tripName} demo={Boolean(label)}>{plan}</TripPlanDialog>}
    {children && <div className="trip-card-footer">{children}</div>}
  </li>
}

function TripPlanDialog({ tripName, demo, children }: { tripName: string; demo: boolean; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [open, setOpen] = useState(false)

  return <>
    <button type="button" className="trip-plan-trigger" aria-haspopup="dialog" onClick={() => {
      dialog.current?.showModal()
      setOpen(true)
    }}>
      <span>План и расходы {demo && <small>Демо</small>}</span>
      <Icon name="arrowRight" />
    </button>
    <dialog ref={dialog} className="trip-plan-dialog" aria-labelledby={titleId} onClose={() => setOpen(false)}>
      <div className="trip-plan-dialog-heading">
        <div><h2 id={titleId}>План и расходы</h2><p>{tripName}</p></div>
        <button type="button" className="secondary" onClick={() => dialog.current?.close()}>Закрыть</button>
      </div>
      <div className="trip-plan-dialog-body">{open && children}</div>
    </dialog>
  </>
}
