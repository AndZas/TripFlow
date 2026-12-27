import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom'
import { ApiError, errorMessage, isPages } from '../../../shared/api/client'
import type { Account } from '../../../shared/api/account'
import { Icon } from '../../../shared/ui/Icon'
import { demoCards, demoDetails } from '../model/demo'
import { hasTripPlan, type Card, type DashboardDetails, type Destination, type PlannedCard } from '../model/types'
import { deleteCard, deleteDashboard, getDashboard, getDestinations, getCard, putVote, removeVote, publishCard } from '../api/dashboard'
import { TripCard, rubles, tripCity, tripDates } from './TripCard'
import { VoteButton } from './VoteButton'
import { CardEditor } from './CardEditor'
import { CardPlanner } from './CardPlanner'
import { DeleteConfirmation } from './DeleteConfirmation'
import { InviteControls } from './InviteControls'
import { SelectedHotel } from './PlanSummary'
import { TripPlanning } from './TripPlanning'
import './dashboard.css'
import './planner.css'

export function Dashboard() {
  const { id } = useParams()
  return id ? <DashboardScreen key={id} id={id} /> : null
}

function useDestinations() {
  const [destinations, setDestinations] = useState<Destination[]>([])
  useEffect(() => {
    const controller = new AbortController()
    getDestinations(controller.signal)
      .then(setDestinations)
      .catch(() => {})
    return () => controller.abort()
  }, [])
  return destinations
}

export function DashboardScreen({ id }: { id: string }) {
  const account = useOutletContext<Account | null>()
  const [dashboard, setDashboard] = useState<DashboardDetails | null>(null)
  const [editor, setEditor] = useState<{ card?: Card } | null>(null)
  const [planner, setPlanner] = useState<{ card?: PlannedCard } | null>(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const destinations = useDestinations()
  const createButton = useRef<HTMLButtonElement>(null)
  const deletedCardIds = useRef(new Set<string>())

  useEffect(() => {
    const controller = new AbortController()
    getDashboard(id, controller.signal)
      .then(async summary => {
        const details = await Promise.allSettled(summary.cards.map(card => hasTripPlan(card)
          ? card : getCard(id, card.id, controller.signal)))
        if (controller.signal.aborted) return
        const cards = summary.cards.flatMap((card, index) => {
          const detail = details[index]
          if (detail.status === 'fulfilled') return [detail.value]
          return detail.reason instanceof ApiError && detail.reason.status === 404 ? [] : [card]
        })
        setDashboard({ ...summary, cards })
      })
      .catch(error => { if (!controller.signal.aborted) setError(errorMessage(error)) })
    return () => controller.abort()
  }, [id, attempt])

  const updateCard = useCallback((updated: Card) => {
    if (deletedCardIds.current.has(updated.id)) return
    setDashboard(current => {
      if (!current) return current
      const previous = current.cards.find(card => card.id === updated.id)
      if (!previous) return { ...current, cards: [...current.cards, updated] }
      if (previous.version > updated.version) return current

      const next = previous.version === updated.version ? {
        ...previous, ...updated,
        recommendations: updated.recommendations ?? previous.recommendations,
        selection: updated.selection ?? previous.selection,
        budget: updated.budget ?? previous.budget,
      } : updated
      return { ...current, cards: current.cards.map(card => card.id === next.id ? next : card) }
    })
  }, [])

  function openEditor(card?: Card) {
    if (card && hasTripPlan(card)) setPlanner({ card })
    else if (!card) setPlanner({})
    else setEditor({ card })
  }

  function removeCard(cardId: string) {
    deletedCardIds.current.add(cardId)
    setDashboard(current => current && { ...current, cards: current.cards.filter(card => card.id !== cardId) })
    createButton.current?.focus()
  }

  if (dashboard && planner) {
    return <CardPlanner dashboardId={id} boardName={dashboard.name} initialCard={planner.card}
      destinations={destinations} onUpdate={updateCard} onClose={publishedId => {
        setPlanner(null)
        requestAnimationFrame(() => {
          const published = publishedId && document.getElementById('trip-card-' + publishedId)
          if (published) published.focus()
          else createButton.current?.focus()
        })
      }} />
  }

  return <div className="trip-board">
    <BackToBoards />
    {error ? <div className="panel collection-status"><p role="alert">{error}</p><button className="secondary" onClick={() => {
      setError('')
      setAttempt(value => value + 1)
    }}>Повторить</button></div> : !dashboard ? <p className="panel" role="status">Загружаем дашборд…</p> : <>
      <BoardHeading dashboard={dashboard} />
      {account?.id === dashboard.ownerId && <>
        {(!isPages || dashboard.memberCount < 2) && <InviteControls dashboardId={id} />}
        <DeleteDashboardButton dashboardId={id} name={dashboard.name} />
      </>}
      <div className="trip-section-heading">
        <h2>Варианты поездки <span className="count-badge">{dashboard.cards.length}</span></h2>
        <button type="button" ref={createButton} onClick={() => openEditor()}><Icon name="plus" /> Создать вариант поездки</button>
      </div>
      {dashboard.cards.length === 0
        ? <div className="panel trip-empty">
          <span className="icon-tile"><Icon name="pin" /></span>
          <h3>Вариантов пока нет</h3>
          <p>Добавьте направление, даты и бюджет первой поездки.</p>
          <Link to="/dashboards/demo" className="button-link secondary">
            Посмотреть пример <Icon name="arrowRight" />
          </Link>
        </div>
        : <ul className="trip-grid">{dashboard.cards.map(card => {
          const plan = hasTripPlan(card) ? card : null
          return <TripCard key={card.id} card={card} destinations={destinations}
            hotel={plan?.selection.hotelId ? <SelectedHotel card={plan} /> : undefined}
            plan={<TripPlanning dashboardId={id} cardId={card.id} version={card.version}
              canEdit={account?.id === card.authorId} onUpdate={updateCard} />}>
            {account?.id === card.authorId && <CardActions card={card} dashboardId={id} destinations={destinations}
              onEdit={openEditor} onUpdate={updateCard} onDelete={removeCard} />}
            {card.isPublished && <VoteControls card={card} dashboardId={id} onUpdate={updateCard} />}
          </TripCard>
        })}</ul>}
      {editor && <CardEditor dashboardId={id} card={editor.card} destinations={destinations}
        onClose={() => setEditor(null)} onSave={card => { updateCard(card); setEditor(null) }} />}
    </>}
  </div>
}

export function DemoDashboard() {
  const destinations = useDestinations()
  const [votes, setVotes] = useState<Record<string, boolean>>({})
  return <div className="trip-board">
    <BackToBoards />
    <BoardHeading dashboard={{ name: 'Поездка в Москву', memberCount: 3,
      description: 'Сравните два плана поездки и проголосуйте за тот, который вам ближе.' }} demo />
    <p className="notice"><Icon name="info" /> Планы и расходы в демо условные. Голоса действуют только на этой странице.</p>
    <div className="trip-section-heading"><h2>Варианты поездки <span className="count-badge">{demoCards.length}</span></h2></div>
    <ul className="trip-grid">{demoCards.map((card, index) => {
      const details = demoDetails[card.id]
      const voted = Boolean(votes[card.id])
      return <TripCard key={card.id} card={{ ...card, voteCount: card.voteCount + Number(voted) }}
        destinations={destinations} title={details.title} label={`Вариант ${String(index + 1).padStart(2, '0')}`}
        plan={<>
          <p><strong>Проживание:</strong> {details.hotel}</p>
          <p><strong>Места:</strong> {details.places.join(' · ')}</p>
          <dl className="trip-costs">{details.expenses.map(({ label, amount }) =>
            <div key={label}><dt>{label}</dt><dd>{rubles.format(amount)}</dd></div>)}
            <div className="trip-total"><dt>Оценка на группу</dt>
              <dd>{rubles.format(details.expenses.reduce((total, row) => total + row.amount, 0))}</dd></div>
          </dl>
        </>}>
        <VoteButton voted={voted} onClick={() => setVotes(current => ({
          ...current, [card.id]: !current[card.id],
        }))}>{voted ? 'Снять голос' : 'Проголосовать'}</VoteButton>
      </TripCard>
    })}</ul>
  </div>
}

function BackToBoards() {
  return <Link to="/dashboards" className="trip-back">
    <Icon name="arrowLeft" /> Мои дашборды
  </Link>
}

function BoardHeading({ dashboard, demo = false }: {
  dashboard: { name: string; description?: string | null; memberCount: number }
  demo?: boolean
}) {
  return <section className="atlas-hero trip-heading">
    <div className="hero-content">
      <p className="eyebrow"><Icon name={demo ? 'compass' : 'grid'} /> {demo ? 'Демо-дашборд' : 'Дашборд поездки'}</p>
      <h1>{dashboard.name}</h1>
      {dashboard.description && <p className="hero-description">{dashboard.description}</p>}
      <p className="trip-members"><Icon name="users" />
        <span>{demo ? 'Участники демо:' : 'Участники:'} <strong>{dashboard.memberCount}</strong></span>
      </p>
    </div>
  </section>
}

function DeleteDashboardButton({ dashboardId, name }: { dashboardId: string; name: string }) {
  const navigate = useNavigate()

  return <div className="trip-actions">
    <DeleteConfirmation label="Удалить дашборд" title="Удалить дашборд?"
      description={<>Дашборд <strong>«{name}»</strong> будет удалён вместе со всеми вариантами поездок.</>}
      onDelete={() => deleteDashboard(dashboardId)} onDeleted={() => navigate('/dashboards', { replace: true })} />
  </div>
}

function CardActions({ card, dashboardId, destinations, onEdit, onUpdate, onDelete }: {
  card: Card
  dashboardId: string
  destinations: Destination[]
  onEdit: (card: Card) => void
  onUpdate: (card: Card) => void
  onDelete: (cardId: string) => void
}) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  async function act(action: 'edit' | 'publish') {
    setPending(true)
    setError('')
    try {
      if (action === 'publish') {
        onUpdate(await publishCard(dashboardId, card.id))
      } else {
        const updated = await getCard(dashboardId, card.id)
        onUpdate(updated)
        onEdit(updated)
      }
    } catch (error) {
      setError(errorMessage(error))
    } finally {
      setPending(false)
    }
  }

  return <div>
    <div className="trip-actions">
      <button type="button" className="secondary" disabled={pending} onClick={() => act('edit')}>
        {hasTripPlan(card) && !card.isPublished ? 'Продолжить черновик' : 'Редактировать'}
      </button>
      {!card.isPublished &&
        <button type="button" disabled={pending} onClick={() => act('publish')}>Опубликовать</button>}
      <DeleteConfirmation label="Удалить вариант" title="Удалить вариант поездки?"
        description={<><strong>{tripCity(card.trip.destinationId, destinations, card.destination)}</strong>
          {' · '}{tripDates.formatRange(new Date(card.trip.startDate), new Date(card.trip.endDate))}</>}
        disabled={pending} onDelete={() => deleteCard(dashboardId, card.id)} onDeleted={() => onDelete(card.id)} />
    </div>
    {error && <p role="alert">{error}</p>}
  </div>
}

function VoteControls({ card, dashboardId, onUpdate }: {
  card: Card
  dashboardId: string
  onUpdate: (card: Card) => void
}) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const hasVote = card.myVoteVersion != null

  async function vote(remove = false) {
    setPending(true)
    setError('')
    try {
      if (remove) {
        await removeVote(dashboardId, card.id)
        onUpdate(await getCard(dashboardId, card.id))
      } else {
        onUpdate(await putVote(dashboardId, card.id, card.version))
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        try {
          onUpdate(await getCard(dashboardId, card.id))
          setError('Карточка изменилась. Проверьте параметры перед голосованием.')
        } catch (refreshError) {
          setError(errorMessage(refreshError))
        }
      } else {
        setError(errorMessage(error))
      }
    } finally {
      setPending(false)
    }
  }

  return <div className="trip-vote">
    {card.myVoteNeedsReview && <p className="notice"><Icon name="info" /> Карточка изменилась после вашего голоса.</p>}
    <div className="trip-actions">
      {(!hasVote || card.myVoteNeedsReview) && <VoteButton disabled={pending} onClick={() => vote()}>
        {hasVote ? 'Подтвердить голос' : 'Проголосовать'}
      </VoteButton>}
      {hasVote && <VoteButton voted disabled={pending} onClick={() => vote(true)}>Снять голос</VoteButton>}
    </div>
    {error && <p role="alert">{error}</p>}
  </div>
}
