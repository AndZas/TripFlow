import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ApiError, errorMessage, isMockApi } from '../../../shared/api/client'
import { Icon } from '../../../shared/ui/Icon'
import {
  generateRecommendations, getCard, publishCard, requestBudget, saveCard, selectAttractions, selectHotel,
} from '../api/dashboard'
import { hasTripPlan, type Card, type Destination, type GenerationInput, type GenerationTarget, type PlannedCard } from '../model/types'
import { BudgetStatus, PlanSummary, SelectedHotel } from './PlanSummary'
import { canRefineSearch, HotelChoices, PlaceChoices, SearchRefinement } from './PlannerChoices'
import { rubles } from './TripCard'
import { TripParameters, tripFields, tripInput } from './TripParameters'

const steps = ['Параметры', 'Отель', 'Места', 'Бюджет']
const stepTitles = ['Параметры поездки', 'Выберите отель', 'Выберите места', 'Бюджет и публикация']
const pollDelay = isMockApi ? 1200 : 2500
const reviewDates = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeZone: 'UTC' })
type PlanningRequest = GenerationInput | 'budget'

function hasPendingWork(card: PlannedCard) {
  return [card.recommendations.hotels.status, card.recommendations.attractions.status, card.budget.status]
    .includes('pending')
}

function supportsAttractionSearch(card: PlannedCard) {
  return !isMockApi || card.trip.destinationId === 'ru-moscow'
}

function missingTarget(card: PlannedCard): GenerationTarget | null {
  const missingHotels = card.trip.startDate !== card.trip.endDate &&
    card.recommendations.hotels.status === 'not_started'
  const missingPlaces = supportsAttractionSearch(card) && card.recommendations.attractions.status === 'not_started'
  if (missingHotels && missingPlaces) return 'all'
  if (missingHotels) return 'hotels'
  return missingPlaces ? 'attractions' : null
}

function isRequestPending(card: PlannedCard, request: PlanningRequest) {
  if (request === 'budget') return card.budget.status === 'pending'
  const targets = request.target === 'all' ? ['hotels', 'attractions'] as const : [request.target]
  return targets.some(target => card.recommendations[target].status === 'pending')
}

function selectedOptions(card: PlannedCard) {
  return {
    hotel: card.recommendations.hotels.items.find(item => item.id === card.selection.hotelId),
    places: card.recommendations.attractions.items.filter(item => card.selection.attractionIds.includes(item.id)),
  }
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
  const parametersForm = useRef<HTMLFormElement>(null)
  const pollController = useRef<AbortController | null>(null)
  const [card, setCard] = useState<Card | null>(initialCard ?? null)
  const [fields, setFields] = useState(() => tripFields(initialCard?.trip))
  const [step, setStep] = useState(0)
  const [hotelPosition, setHotelPosition] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [pollError, setPollError] = useState('')
  const [refreshRequired, setRefreshRequired] = useState(false)
  const planned = card && hasTripPlan(card) ? card : null
  const canChooseStep = initialCard?.isPublished === true
  const cardId = card?.id
  const pending = planned !== null && hasPendingWork(planned)
  const recommendationsPending = planned?.recommendations.hotels.status === 'pending' ||
    planned?.recommendations.attractions.status === 'pending'
  const input = tripInput(fields)
  const paramsChanged = card !== null && JSON.stringify(tripFields(input)) !== JSON.stringify(tripFields(card.trip))
  const destination = card?.destination ?? destinations.find(item => item.id === card?.trip.destinationId)
  const targetBudget = step === 0 ? Number(fields.budgetRub) : planned?.trip.budgetRub ?? 0
  const needsHotel = planned !== null && planned.trip.startDate !== planned.trip.endDate
  const options = planned ? selectedOptions(planned) : null
  const selectedHotel = options?.hotel
  const selectedPlaces = options?.places ?? []
  const hasOutdatedPlaces = selectedPlaces.some(item => item.needsReview)
  const budgetBlocked = Boolean(selectedHotel?.needsReview || hasOutdatedPlaces)
  const budgetStatus = planned?.budget.status
  const needsBudget = budgetStatus !== 'succeeded' && budgetStatus !== 'pending'
  const startingBudget = step === 3 && busy && needsBudget && !budgetBlocked

  useEffect(() => {
    window.scrollTo(0, 0)
    heading.current?.focus({ preventScroll: true })
  }, [step])

  useEffect(() => {
    if (!cardId || (!pending && !refreshRequired) || busy || pollError) return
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
        setRefreshRequired(false)
        if (hasPendingWork(updated)) timeout = setTimeout(refresh, pollDelay)
      } catch (error) {
        if (!controller.signal.aborted) setPollError(errorMessage(error))
      }
    }

    return () => {
      clearTimeout(timeout)
      controller.abort()
    }
  }, [cardId, dashboardId, onUpdate, pending, busy, pollError, refreshRequired])

  function accept(updated: Card) {
    setCard(updated)
    onUpdate(updated)
    if (hasTripPlan(updated)) setRefreshRequired(false)
  }

  async function startPlanning(id: string, request: PlanningRequest) {
    try {
      accept(await (request === 'budget' ? requestBudget(dashboardId, id)
        : generateRecommendations(dashboardId, id, request)))
    } catch (error) {
      if (!(error instanceof TypeError || error instanceof ApiError && (error.status === 409 || error.status >= 500))) {
        throw error
      }

      // The backend may keep a saved task running even if the POST failed or its response was lost.
      let updated: Card
      try {
        updated = await getCard(dashboardId, id)
      } catch {
        setRefreshRequired(true)
        throw error
      }
      accept(updated)
      if (!hasTripPlan(updated) || !isRequestPending(updated, request)) throw error
    }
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

  async function saveParameters() {
    const saved = card && !paramsChanged ? card : await saveCard(dashboardId, input, cardId)
    accept(saved)
    setFields(tripFields(saved.trip))
    const detailed = hasTripPlan(saved) ? saved : await getCard(dashboardId, saved.id)
    if (!hasTripPlan(detailed)) throw new Error('Параметры сохранены. Подбор для этой карточки недоступен.')
    accept(detailed)
    return detailed
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void run(async () => {
      const detailed = await saveParameters()
      const target = missingTarget(detailed)
      setStep(1)
      if (target) {
        if (target !== 'attractions') setHotelPosition(0)
        await startPlanning(detailed.id, { target })
      }
    })
  }

  function change(request: (id: string) => Promise<Card>) {
    if (cardId) void run(async () => accept(await request(cardId)))
  }

  function plan(request: PlanningRequest) {
    if (cardId) void run(() => startPlanning(cardId, request))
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

  function requestForStep(next: number, current: PlannedCard): PlanningRequest | undefined {
    if (next === 1 && current.trip.startDate !== current.trip.endDate &&
        current.recommendations.hotels.status === 'not_started') {
      return { target: 'hotels' }
    }
    if (next === 2 && supportsAttractionSearch(current) && current.recommendations.attractions.status === 'not_started') {
      return { target: 'attractions' }
    }
    if (next === 3 && current.budget.status !== 'succeeded' && current.budget.status !== 'pending') {
      const { hotel, places } = selectedOptions(current)
      if (!hotel?.needsReview && !places.some(item => item.needsReview)) {
        return 'budget'
      }
    }
  }

  function goToStep(next: number) {
    if (!planned || next === step) return
    if (step === 0 && !parametersForm.current?.reportValidity()) return
    if (step === 0 && paramsChanged) {
      void run(async () => {
        const saved = await saveParameters()
        setStep(next)
        const request = requestForStep(next, saved)
        if (request) await startPlanning(saved.id, request)
      })
      return
    }
    navigate(next)
    const request = requestForStep(next, planned)
    if (request) plan(request)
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
        <h1 id="trip-planner-title">{canChooseStep ? 'Редактирование варианта' : 'Новый вариант поездки'}</h1>
        <p className="planner-muted">Дашборд «{boardName}»</p>
      </div>
      {card && <span className="trip-card-status">{card.isPublished ? 'Опубликовано' : 'Черновик'}</span>}
    </header>
    <ol className="planner-steps" aria-label="Этапы подготовки карточки">
      {steps.map((label, index) => {
        const current = index === step ? 'step' : undefined
        const content = <><span aria-hidden="true">{!canChooseStep && index < step ? '✓' : index + 1}</span>{label}</>
        return <li key={label} data-complete={!canChooseStep && index < step}>
          {canChooseStep ? <button type="button" className="planner-step" aria-current={current}
            disabled={busy} onClick={() => goToStep(index)}>{content}</button>
            : <span className="planner-step" aria-current={current}>{content}</span>}
        </li>
      })}
    </ol>
    <div className="planner-layout">
      <section className="panel planner-stage" aria-labelledby="planner-step-title">
        <h2 ref={heading} tabIndex={-1} id="planner-step-title">{stepTitles[step]}</h2>
        {step === 0 && <form ref={parametersForm} onSubmit={submit}>
          <fieldset className="planner-fieldset" disabled={busy}>
            <TripParameters fields={fields} destinations={destinations} savedDestination={card?.destination} onChange={setFields} />
          </fieldset>
          <div className="planner-stage-actions">
            <button disabled={busy}>
              {busy ? 'Сохраняем…' : 'Подобрать поездку'} <Icon name="arrowRight" />
            </button>
          </div>
        </form>}
        {step === 1 && planned && <>
          {selectedHotel?.needsReview && <SelectedHotel card={planned} />}
          {needsHotel ? <>
            <p className="planner-muted">Цена указана за всех путешественников и все ночи.</p>
            <HotelChoices queue={{ ...planned.recommendations.hotels,
              items: planned.recommendations.hotels.items.filter(item => !item.needsReview) }}
              selectedId={planned.selection.hotelId}
              position={hotelPosition} onMove={setHotelPosition} busy={busy} selectionBlocked={recommendationsPending}
              onSelect={hotelId => change(id => selectHotel(dashboardId, id, hotelId))}
              onMore={() => plan({ target: 'hotels' })} />
            {canRefineSearch(planned.recommendations.hotels) && <SearchRefinement forHotels busy={busy}
              onSearch={(refinement, _, targetHotelTotalRub) => plan({ target: 'hotels', refinement, targetHotelTotalRub })} />}
            {!selectedHotel && <p className="planner-muted">Без выбранного отеля смета будет неполной.</p>}
          </> : <p>Для поездки без ночёвки отель не нужен.</p>}
          {planned.selection.hotelId && <div>
            <button type="button" className="secondary" disabled={busy || recommendationsPending}
              onClick={() => change(id => selectHotel(dashboardId, id, null))}>Снять выбор отеля</button>
          </div>}
          <div className="planner-stage-actions">
            <button type="button" className="secondary" disabled={busy} onClick={() => navigate(0)}>Назад к параметрам</button>
            <button type="button" disabled={busy || selectedHotel?.needsReview} onClick={() => goToStep(2)}>
              Дальше к местам <Icon name="arrowRight" />
            </button>
          </div>
        </>}
        {step === 2 && planned && <>
          {supportsAttractionSearch(planned)
            ? <p className="planner-muted">Можно добавить несколько мест или продолжить без посещений.</p>
            : <p className="planner-callout">Подбор достопримечательностей для этого города пока недоступен.</p>}
          {hasOutdatedPlaces && <div className="planner-callout">
            <p>Снимите выбор мест из прошлого плана, чтобы выбрать их заново для новых параметров.</p>
            <button type="button" className="secondary" disabled={busy || recommendationsPending} onClick={() => change(id =>
              selectAttractions(dashboardId, id, selectedPlaces.filter(item => !item.needsReview).map(item => item.id)))}>
              Снять выбор прежних мест
            </button>
          </div>}
          {supportsAttractionSearch(planned) && <>
            <PlaceChoices queue={planned.recommendations.attractions} selectedIds={planned.selection.attractionIds}
              busy={busy} selectionBlocked={hasOutdatedPlaces || recommendationsPending} onToggle={togglePlace}
              onMore={() => plan({ target: 'attractions' })} />
            {canRefineSearch(planned.recommendations.attractions) && <SearchRefinement busy={busy}
              selectedPlaces={selectedPlaces.filter(item => !item.needsReview)}
              onSearch={(refinement, replaceAttractionId) => plan({ target: 'attractions', refinement, replaceAttractionId })} />}
          </>}
          <div className="planner-stage-actions">
            <button type="button" className="secondary" disabled={busy} onClick={() => goToStep(1)}>Назад к отелям</button>
            <button type="button" disabled={busy || hasOutdatedPlaces}
              onClick={() => goToStep(3)}>Проверить бюджет <Icon name="arrowRight" /></button>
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
          {budgetBlocked && <p className="planner-callout">Для новой сметы проверьте отель и места из прежнего плана.</p>}
          {needsBudget && !startingBudget && !budgetBlocked && <div>
            <button type="button" className="secondary" disabled={busy} onClick={() => plan('budget')}>
              {budgetStatus === 'failed' || error ? 'Повторить расчёт' : 'Рассчитать смету'}
            </button>
          </div>}
          <div className="planner-stage-actions">
            <button type="button" className="secondary" disabled={busy} onClick={() => goToStep(2)}>Назад к местам</button>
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
            {startingBudget ? <p role="status">Рассчитываем смету…</p>
              : planned && !paramsChanged ? <BudgetStatus budget={planned.budget} />
                : <p>{planned?.budget.result ? 'Сохраните параметры, чтобы обновить смету.'
                  : 'Разбивка появится после расчёта на шаге «Бюджет».'}</p>}
          </div>
        </div>
      </aside>
    </div>
  </section>
}
