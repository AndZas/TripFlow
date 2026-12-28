import { useEffect, useRef, useState, type FormEvent } from 'react'
import { errorMessage } from '../../../shared/api/client'
import { Icon } from '../../../shared/ui/Icon'
import { saveCard } from '../api/dashboard'
import type { Card, Destination } from '../model/types'
import { TripParameters, tripFields, tripInput } from './TripParameters'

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
  const [fields, setFields] = useState(() => tripFields(card?.trip))

  useEffect(() => { dialog.current?.showModal() }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPending(true)
    setError('')
    try {
      const saved = await saveCard(dashboardId, tripInput(fields), card?.id)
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
      <TripParameters fields={fields} destinations={destinations} savedDestination={card?.destination} onChange={setFields} />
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
