import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { ApiError, errorMessage, isMockApi } from '../../../shared/api/client'
import { generateRecommendations, getCard, requestBudget, selectAttractions, selectHotel } from '../api/dashboard'
import type { Budget, Candidate, Card, GenerationInput, RecommendationList, RecommendationTarget } from '../model/types'
import { canRefineSearch } from './PlannerChoices'
import { rubles } from './TripCard'

type PlanningProps = {
  dashboardId: string
  cardId: string
  version: number
  canEdit: boolean
  onUpdate: (card: Card) => void
}

export function TripPlanning(props: PlanningProps) {
  const { dashboardId, cardId, version, canEdit, onUpdate } = props
  const [card, setCard] = useState<Card | null>(null)
  const [loadingError, setLoadingError] = useState('')
  const [actionError, setActionError] = useState('')
  const [busy, setBusy] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const recommendationPending = card?.recommendations?.hotels.status === 'pending'
    || card?.recommendations?.attractions.status === 'pending'
  const pending = recommendationPending || card?.budget?.status === 'pending'

  useEffect(() => {
    if (busy) return
    const controller = new AbortController()
    let timer: number
    async function read() {
      try {
        const next = await getCard(dashboardId, cardId, controller.signal)
        if (controller.signal.aborted) return
        setLoadingError('')
        setCard(next)
        onUpdate(next)
        if (next.recommendations?.hotels.status === 'pending' || next.recommendations?.attractions.status === 'pending'
          || next.budget?.status === 'pending') timer = window.setTimeout(read, 2000)
      } catch (error) {
        if (!controller.signal.aborted) setLoadingError(errorMessage(error))
      }
    }
    timer = window.setTimeout(read, pending ? 1000 : 0)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [dashboardId, cardId, version, busy, pending, refresh, onUpdate])

  async function run(action: () => Promise<Card>) {
    setBusy(true)
    setActionError('')
    try {
      const next = await action()
      setCard(next)
      onUpdate(next)
      return true
    } catch (error) {
      setActionError(error instanceof ApiError && error.status === 503
        ? 'Сервис подбора и сметы сейчас недоступен.' : errorMessage(error))
      return false
    } finally {
      setBusy(false)
    }
  }

  const loadNotice = loadingError && <div className="trip-actions">
    <p role="alert">{loadingError}</p>
    <button type="button" className="secondary" onClick={() => {
      setLoadingError('')
      setRefresh(value => value + 1)
    }}>Обновить план</button>
  </div>
  if (!card) return <div className="trip-example">{loadNotice || <p role="status">Загружаем план…</p>}</div>
  const { recommendations, selection, budget, trip } = card
  if (!recommendations || !selection || !budget) return <div className="trip-example">План пока недоступен.</div>

  const hotel = recommendations.hotels.items.find(item => item.id === selection.hotelId)
  const attractions = recommendations.attractions.items.filter(item => selection.attractionIds.includes(item.id))
  const needsReview = hotel?.needsReview || attractions.some(item => item.needsReview)
  const overnight = trip.startDate !== trip.endDate
  const canSearchAttractions = !isMockApi || trip.destinationId === 'ru-moscow'
  const search = (input: GenerationInput) => run(() => generateRecommendations(dashboardId, cardId, input))
  const chooseHotel = (id: string | null) => run(() => selectHotel(dashboardId, cardId, id))
  const initialSearch = overnight && recommendations.hotels.status === 'not_started'
    && canSearchAttractions && recommendations.attractions.status === 'not_started'

  return <div className="trip-example trip-planning">
    {loadNotice}
    {actionError && <p role="alert">{actionError}</p>}
    <div>
      <p><strong>Проживание</strong></p>
      {hotel ? <CandidateDescription item={hotel} /> : <p>{overnight ? 'Отель пока не выбран.' : 'Поездка без ночёвки.'}</p>}
    </div>
    <div>
      <p><strong>Места</strong></p>
      {attractions.length ? <ul className="trip-candidates">
        {attractions.map(item => <li key={item.id}><CandidateDescription item={item} /></li>)}
      </ul> : <p>Места пока не выбраны.</p>}
    </div>
    {needsReview && <p className="notice">Параметры поездки изменились. Обновите или уберите отмеченные варианты.</p>}
    {canEdit && <>
      {initialSearch && !busy && <button type="button" onClick={() => search({ target: 'all' })}>
        Подобрать отели и места
      </button>}
      {(overnight || hotel) && <RecommendationGroup target="hotels" list={recommendations.hotels} busy={busy}
        onSearch={search}>
        {recommendations.hotels.items.filter(item => !item.needsReview).map(item => <li key={item.id}>
          <CandidateDescription item={item} />
          <button type="button" className="secondary" disabled={busy || recommendationPending || item.id === hotel?.id}
            onClick={() => chooseHotel(item.id)}>{item.id === hotel?.id ? 'Выбран' : 'Выбрать отель'}</button>
        </li>)}
        {hotel && <li><button type="button" className="secondary" disabled={busy || recommendationPending}
          onClick={() => chooseHotel(null)}>Убрать отель</button></li>}
      </RecommendationGroup>}
      {(canSearchAttractions || attractions.length > 0) && <RecommendationGroup target="attractions" list={recommendations.attractions} busy={busy} onSearch={search}
        selectedPlaces={attractions.filter(item => !item.needsReview)}>
        <AttractionPicker key={selection.attractionIds.join(',')} items={recommendations.attractions.items}
          selected={selection.attractionIds} disabled={busy || recommendationPending}
          onSave={ids => run(() => selectAttractions(dashboardId, cardId, ids))} />
      </RecommendationGroup>}
    </>}
    <BudgetSummary budget={budget} />
    {canEdit && <button type="button" className="secondary" disabled={busy || Boolean(needsReview) || budget.status === 'pending'}
      onClick={() => run(() => requestBudget(dashboardId, cardId))}>
      {budget.status === 'not_started' ? 'Рассчитать смету' : 'Обновить смету'}
    </button>}
  </div>
}

function CandidateDescription({ item }: { item: Candidate }) {
  const { name, sourceUrl, address, price } = item.candidate
  const stars = 'stars' in item.candidate ? item.candidate.stars : undefined
  let cost = 'Цена неизвестна'
  if (typeof price === 'number') cost = 'Около ' + rubles.format(price) + ' за всю группу и все ночи'
  if (price && typeof price === 'object') {
    cost = price.amountRub === 0 ? 'Бесплатно' : (price.isFromPrice ? 'от ' : '') + rubles.format(price.amountRub)
      + (price.basis === 'person_admission' ? ' с человека' : ' за группу')
  }
  return <div className="candidate-description">
    {sourceUrl ? <a href={sourceUrl} target="_blank" rel="noreferrer">{name}</a> : <strong>{name}</strong>}
    <span>{[stars && stars + '★', address, cost].filter(Boolean).join(' · ')}</span>
    {item.needsReview && <span>Требуется обновить выбор</span>}
  </div>
}

function RecommendationGroup({ target, list, busy, children, selectedPlaces = [], onSearch }: {
  target: RecommendationTarget
  list: RecommendationList
  busy: boolean
  children: ReactNode
  selectedPlaces?: Candidate[]
  onSearch: (input: GenerationInput) => Promise<boolean>
}) {
  const [refinement, setRefinement] = useState('')
  const [hotelTotal, setHotelTotal] = useState('')
  const [replaceId, setReplaceId] = useState('')
  const hotels = target === 'hotels'

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const started = await onSearch({
      target,
      refinement: refinement.trim() || null,
      targetHotelTotalRub: hotels && hotelTotal ? Number(hotelTotal) : null,
      replaceAttractionId: selectedPlaces.some(item => item.id === replaceId) ? replaceId : null,
    })
    if (started) setRefinement('')
  }

  const button = list.status === 'partial' || list.status === 'failed' ? 'Повторить поиск'
    : list.hasMore === false ? 'Поиск с уточнением' : 'Найти ещё'

  return <section className="recommendation-group" aria-label={hotels ? 'Поиск отелей' : 'Поиск мест'}>
    <h4>{hotels ? 'Варианты проживания' : 'Варианты посещения'}</h4>
    {!hotels && isMockApi && <p className="planning-note">Список мест и их цены в демо условные.</p>}
    {list.status === 'pending' && <p role="status">Идёт подбор.</p>}
    {list.status === 'partial' && <p role="status">Найденные варианты доступны. {list.error?.message}</p>}
    {list.status === 'failed' && list.error && <p role="alert">{list.error.message}</p>}
    {list.status === 'succeeded' && list.hasMore === false && <p className="planning-note">
      {list.items.length > 0 ? 'Больше вариантов по этим условиям нет.' : 'Подходящих вариантов нет.'}
    </p>}
    <ul className="trip-candidates">{children}</ul>
    {list.status === 'not_started' && !busy && <button type="button" className="secondary" onClick={() => onSearch({ target })}>
      {hotels ? 'Найти отели' : 'Найти места'}
    </button>}
    {canRefineSearch(list) && <form className="recommendation-form" onSubmit={submit}>
      <label>Уточнение
        <input maxLength={2000} value={refinement} onChange={event => setRefinement(event.target.value)} />
      </label>
      {hotels ? <label>Желаемая сумма за отель, ₽
        <input type="number" min={1} max={Number.MAX_SAFE_INTEGER} value={hotelTotal}
          onChange={event => setHotelTotal(event.target.value)} />
      </label> : selectedPlaces.length > 0 && <label>Поиск замены
        <select value={replaceId} onChange={event => setReplaceId(event.target.value)}>
          <option value="">Любые дополнительные места</option>
          {selectedPlaces.map(item => <option key={item.id} value={item.id}>{item.candidate.name}</option>)}
        </select>
      </label>}
      <button type="submit" className="secondary" disabled={busy}>{button}</button>
    </form>}
  </section>
}

function AttractionPicker({ items, selected, disabled, onSave }: {
  items: Candidate[]
  selected: string[]
  disabled: boolean
  onSave: (ids: string[]) => void
}) {
  const current = items.filter(item => !item.needsReview)
  const [checked, setChecked] = useState(selected.filter(id => current.some(item => item.id === id)))
  const next = checked.filter(id => current.some(item => item.id === id))
  const changed = next.length !== selected.length || next.some(id => !selected.includes(id))

  return <>
    {current.map(item => <li key={item.id} className="attraction-option">
      <input type="checkbox" checked={checked.includes(item.id)} disabled={disabled}
        aria-label={'Выбрать ' + item.candidate.name} onChange={event => {
          setChecked(event.target.checked ? [...checked, item.id] : checked.filter(id => id !== item.id))
        }} />
      <CandidateDescription item={item} />
    </li>)}
    {(current.length > 0 || selected.length > 0) && <li>
      <button type="button" className="secondary" disabled={disabled || !changed} onClick={() => onSave(next)}>
        Сохранить места
      </button>
    </li>}
  </>
}

function BudgetSummary({ budget }: { budget: Budget }) {
  const { result } = budget
  return <section className="trip-budget" aria-label="Смета">
    <h4>Смета</h4>
    {budget.status === 'not_started' && <p>Смета пока не рассчитана.</p>}
    {budget.status === 'pending' && <p role="status">Рассчитываем смету…</p>}
    {budget.status === 'stale' && <p role="status">Смета устарела после правок.</p>}
    {budget.error && <p role="alert">{budget.error.message}</p>}
    {result && <>
      <dl className="trip-costs">
        <div><dt>Проживание</dt><dd>{result.accommodationRub === null ? 'Не учтено' : rubles.format(result.accommodationRub)}</dd></div>
        <div><dt>Известные расходы на места</dt><dd>{rubles.format(result.attractionsRub)}</dd></div>
        <div><dt>Питание</dt><dd>{rubles.format(result.expenses.foodTotalRub)}</dd></div>
        <div><dt>Городской транспорт</dt><dd>{rubles.format(result.expenses.localTransportTotalRub)}</dd></div>
        <div><dt>Прочие расходы</dt><dd>{rubles.format(result.expenses.otherExpensesTotalRub)}</dd></div>
        <div><dt>Резерв</dt><dd>{rubles.format(result.expenses.reserveTotalRub)}</dd></div>
        <div className="trip-total"><dt>На всю группу</dt>
          <dd>{result.isLowerBound ? 'от ' : ''}{rubles.format(result.totalRub)}</dd>
        </div>
        <div><dt>На человека</dt><dd>{result.isLowerBound ? 'от ' : ''}{rubles.format(result.perPersonRub)}</dd></div>
        {result.remainingRub !== null && <div><dt>{result.remainingRub < 0 ? 'Превышение' : 'Остаток'}</dt>
          <dd>{rubles.format(Math.abs(result.remainingRub))}</dd>
        </div>}
      </dl>
      {!result.complete && <p>Смета неполная.</p>}
      <p className="planning-note">Питание, транспорт, прочие расходы и резерв рассчитаны по тестовым ставкам.</p>
    </>}
  </section>
}
