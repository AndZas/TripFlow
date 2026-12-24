import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { errorMessage } from '../../../shared/api/client'

export function DeleteConfirmation({ label, title, description, disabled, onDelete, onDeleted }: {
  label: string
  title: string
  description: ReactNode
  disabled?: boolean
  onDelete: () => Promise<void>
  onDeleted: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const cancelButton = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  const descriptionId = useId()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  function open() {
    setError('')
    dialog.current?.showModal()
    cancelButton.current?.focus()
  }

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    setPending(true)
    setError('')
    try {
      await onDelete()
      dialog.current?.close()
      onDeleted()
    } catch (error) {
      setError(errorMessage(error))
    } finally {
      setPending(false)
    }
  }

  return <>
    <button type="button" className="secondary trip-delete" aria-haspopup="dialog"
      disabled={disabled || pending} onClick={open}>{label}</button>
    <dialog ref={dialog} className="delete-confirmation" aria-labelledby={titleId} aria-describedby={descriptionId}
      onCancel={event => { if (pending) event.preventDefault() }}>
      <form onSubmit={confirm}>
        <h2 id={titleId}>{title}</h2>
        <p id={descriptionId}>{description}</p>
        {error && <p role="alert">{error}</p>}
        <div className="dialog-actions">
          <button ref={cancelButton} type="button" className="secondary" disabled={pending}
            onClick={() => dialog.current?.close()}>Отмена</button>
          <button type="submit" className="delete-confirmation-submit" disabled={pending}>
            {pending ? 'Удаляем…' : 'Удалить'}
          </button>
        </div>
      </form>
    </dialog>
  </>
}
