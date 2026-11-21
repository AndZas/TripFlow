import { useEffect, useRef, useState, type FormEvent } from 'react'
import { errorMessage, isMockApi } from '../../../shared/api/client'
import { Icon } from '../../../shared/ui/Icon'
import {
  generateRecommendations, getCard, publishCard, requestBudget, saveCard, selectAttractions, selectHotel,
} from '../api/dashboard'
import { hasTripPlan, type Card, type Destination, type GenerationTarget, type PlannedCard } from '../model/types'
import { BudgetStatus, PlanSummary } from './PlanSummary'
import { HotelChoices, PlaceChoices } from './PlannerChoices'
import { rubles } from './TripCard'
import { TripParameters, tripFields, tripInput } from './TripParameters'

const steps = ['Параметры', 'Отель', 'Места', 'Бюджет']
const stepTitles = ['Параметры поездки', 'Выберите отель', 'Выберите места', 'Бюджет и публикация']
const pollDelay = isMockApi ? 1200 : 2500
const reviewDates = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeZone: 'UTC' })

function hasPendingWork(card: PlannedCard) {
  return [card.recommendations.hotels.status, card.recommendations.attractions.status, card.budget.status]
    .includes('pending')
}

function missingTarget(card: PlannedCard): GenerationTarget | null {
  const missingHotels = card.recommendations.hotels.status === 'not_started'
  const missingPlaces = card.recommendations.attractions.status === 'not_started'
  if (missingHotels && missingPlaces) return 'all'
  if (missingHotels) return 'hotels'
  return missingPlaces ? 'attractions' : null
}

export function CardPlanner({ dashboardId, boardName, initialCard, destinations, onUpdate, onClose }: {
  dashboardId: string
  boardName: string
  initialCard?: PlannedCard
  destinations: Destination[]
  onUpdate: (card: Card) => void
  onClose: (publishedId?: string) => void
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  const pollController = useRef<AbortController | null>(null)
  const [card, setCard] = useState<Card | null>(initialCard ?? null)
  const [fields, setFields] = useState(() => tripFields(initialCard?.trip))
  const [step, setStep] = useState(0)
  const [hotelPosition, setHotelPosition] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [pollError, setPollError] = useState('')
  const planned = card && hasTripPlan(card) ? card : null
  const cardId = card?.id
  const pending = planned !== null && hasPendingWork(planned)
  const input = tripInput(fields, true)
  const paramsChanged = card !== null && JSON.stringify(tripFields(input)) !== JSON.stringify(tripFields(card.trip))
  const destination = destinations.find(item => item.id === card?.trip.destinationId)
  const targetBudget = Number(fields.budgetRub)
  const hotelLimit = input.hotelBudgetLimitRub
  const needsHotel = planned !== null && planned.trip.startDate !== planned.trip.endDate
  const hotelInputsChanged = planned?.selection.hotelId &&
    (['destinationId', 'startDate', 'endDate', 'travelers', 'hotelBudgetLimitRub'] as const)
      .some(field => (input[field] ?? null) !== (planned.trip[field] ?? null))

  useEffect(() => {
    window.scrollTo(0, 0)
    heading.current?.focus({ preventScroll: true })
  }, [step])

  useEffect(() => {
    if (!cardId || !pending || busy || pollError) return
    const controller = new AbortController()
    pollController.current = controller
    const id = cardId
    let timeout = setTimeout(refresh, pollDelay)

    async function refresh() {
      try {
        const updated = await getCard(dashboardId, id, controller.signal)
        if (controller.signal.aborted) return
        if (!hasTripPlan(updated)) throw new Error('Подбор для этой карточки недоступен.')
        setCard(updated)
        onUpdate(updated)
        if (hasPendingWork(updated)) timeout = setTimeout(refresh, pollDelay)
      } catch (error) {
        if (!controller.signal.aborted) setPollError(errorMessage(error))
      }
    }

    return () => {
      clearTimeout(timeout)
      controller.abort()
    }
  }, [cardId, dashboardId, onUpdate, pending, busy, pollError])

  function accept(updated: Card) {
    setCard(updated)
    onUpdate(updated)
  }

  async function run(action: () => Promise<void>) {
    pollController.current?.abort()
    setError('')
    setPollError('')
    setBusy(true)
    try {
      await action()
    } catch (error) {
      setError(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void run(async () => {
      const saved = card && !paramsChanged ? card : await saveCard(dashboardId, input, cardId)
      accept(saved)
      setFields(tripFields(saved.trip))
      if (!hasTripPlan(saved)) throw new Error('Параметры сохранены. Подбор для этой карточки недоступен.')
      const target = missingTarget(saved)
      if (target) {
        if (target !== 'attractions') setHotelPosition(0)
        accept(await generateRecommendations(dashboardId, saved.id, target))
      }
      setStep(1)
    })
  }

  function change(request: (id: string) => Promise<Card>) {
    if (cardId) void run(async () => accept(await request(cardId)))
  }

  function togglePlace(id: string) {
    if (!planned) return
    const selected = planned.selection.attractionIds
    const next = selected.includes(id) ? selected.filter(value => value !== id) : [...selected, id]
    change(cardId => selectAttractions(dashboardId, cardId, next))
  }

  function navigate(next: number) {
    setError('')
    setStep(next)
  }

  function publish() {
    if (!planned || planned.budget.status !== 'succeeded' || !planned.budget.result) return
    void run(async () => {
      accept(await publishCard(dashboardId, planned.id))
      onClose(planned.id)
    })
  }

  return <section className="trip-planner" aria-labelledby="trip-planner-title">
    <button className="planner-back" type="button" disabled={busy} onClick={() => onClose()}>
      <Icon name="arrowLeft" /> К дашборду
    </button>
    <header className="planner-heading">
      <div>
        <h1 id="trip-planner-title">{initialCard ? 'Редактирование варианта' : 'Новый вариант поездки'}</h1>
        <p className="planner-muted">Дашборд «{boardName}»</p>
      </div>
      {card && <span className="trip-card-status">{card.isPublished ? 'Опубликовано' : 'Черновик'}</span>}
    </header>
    <ol className="planner-steps" aria-label="Этапы подготовки карточки">
      {steps.map((label, index) => <li key={label} aria-current={index === step ? 'step' : undefined} data-complete={index < step}>
        <span aria-hidden="true">{index < step ? '✓' : index + 1}</span>{label}
      </li>)}
    </ol>
    <div className="planner-layout">
      <section className="panel planner-stage" aria-labelledby="planner-step-title">
        <h2 ref={heading} tabIndex={-1} id="planner-step-title">{stepTitles[step]}</h2>
        {step === 0 && <form onSubmit={submit}>
          <fieldset className="planner-fieldset" disabled={busy}>
            <TripParameters fields={fields} destinations={destinations} onChange={setFields} allowHotelLimit />
          </fieldset>
          {hotelInputsChanged && <p className="planner-muted">
            При изменении направления, дат, числа путешественников или лимита отель нужно будет выбрать заново.
          </p>}
          <div className="planner-stage-actions">
            <button disabled={busy || destinations.length === 0}>
              {busy ? 'Сохраняем…' : 'Подобрать поездку'} <Icon name="arrowRight" />
            </button>
          </div>
        </form>}
        {step === 1 && planned && <>
          {needsHotel ? <>
            <p className="planner-muted">Цена указана за всех путешественников и все ночи.</p>
            <HotelChoices queue={planned.recommendations.hotels} selectedId={planned.selection.hotelId}
              position={hotelPosition} onMove={setHotelPosition} busy={busy}
              onSelect={hotelId => change(id => selectHotel(dashboardId, id, hotelId))}
              onMore={() => change(id => generateRecommendations(dashboardId, id, 'hotels'))} />
          </> : <p>Для поездки без ночёвки отель не нужен.</p>}
          <div className="planner-stage-actions">
            <button type="button" className="secondary" disabled={busy} onClick={() => navigate(0)}>Назад к параметрам</button>
            <button type="button" disabled={busy || (needsHotel && !planned.selection.hotelId)} onClick={() => navigate(2)}>
              Дальше к местам <Icon name="arrowRight" />
            </button>
          </div>
        </>}
        {step === 2 && planned && <>
          <p className="planner-muted">Можно добавить несколько мест или продолжить без посещений.</p>
          <PlaceChoices queue={planned.recommendations.attractions} selectedIds={planned.selection.attractionIds}
            busy={busy} onToggle={togglePlace} onMore={() => change(id => generateRecommendations(dashboardId, id, 'attractions'))} />
          <div className="planner-stage-actions">
            <button type="button" className="secondary" disabled={busy} onClick={() => navigate(1)}>Назад к отелям</button>
            <button type="button" disabled={busy} onClick={() => navigate(3)}>Проверить бюджет <Icon name="arrowRight" /></button>
          </div>
        </>}
        {step === 3 && planned && <>
          <div className="planner-review-trip">
            <strong>{destination?.city ?? planned.trip.destinationId}</strong>
            <p className="planner-muted">
              {reviewDates.formatRange(new Date(planned.trip.startDate), new Date(planned.trip.endDate))}
              {' · Путешественники: '}{planned.trip.travelers}
            </p>
            {planned.trip.preferences && <p>{planned.trip.preferences}</p>}
          </div>
          <PlanSummary card={planned} review />
          {planned.budget.status !== 'succeeded' && <div>
            <button type="button" className="secondary" disabled={busy || planned.budget.status === 'pending'}
              onClick={() => change(id => requestBudget(dashboardId, id))}>
              {planned.budget.status === 'pending' ? 'Рассчитываем…'
                : planned.budget.status === 'stale' ? 'Пересчитать смету' : 'Рассчитать смету'}
            </button>
          </div>}
          <div className="planner-stage-actions">
            <button type="button" className="secondary" disabled={busy} onClick={() => navigate(2)}>Назад к местам</button>
            {planned.isPublished ? <button type="button" disabled={busy} onClick={() => onClose()}>Вернуться в дашборд</button>
              : <button type="button" disabled={busy || planned.budget.status !== 'succeeded' || !planned.budget.result}
                onClick={publish}>Опубликовать карточку</button>}
          </div>
        </>}
        {error && <p role="alert">{error}</p>}
        {pollError && <div className="trip-actions">
          <p role="alert">{pollError}</p>
          <button type="button" className="secondary" disabled={busy} onClick={() => setPollError('')}>Обновить результаты</button>
        </div>}
      </section>
      <aside className="panel planner-budget" aria-labelledby="planner-budget-title">
        <div className="planner-budget-head">
          <h2 id="planner-budget-title">Целевой бюджет группы</h2>
          <p>{Number.isSafeInteger(targetBudget) && targetBudget > 0 ? rubles.format(targetBudget) : '—'}</p>
        </div>
        <div className="planner-budget-body">
          <div aria-live="polite">
            {planned && !paramsChanged ? <BudgetStatus budget={planned.budget} />
              : <p>{planned?.budget.result ? 'Сохраните параметры, чтобы обновить смету.'
                : 'Разбивка появится после расчёта на шаге «Бюджет».'}</p>}
          </div>
          {hotelLimit != null && Number.isSafeInteger(hotelLimit) && hotelLimit > 0 &&
            <p className="planner-muted">Лимит на отель · {rubles.format(hotelLimit)}</p>}
        </div>
      </aside>
    </div>
  </section>
}
