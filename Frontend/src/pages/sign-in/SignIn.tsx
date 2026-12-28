import { useState, useSyncExternalStore, type FormEvent } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { returnPath } from '../../shared/api/account'
import { api, errorMessage, getToken, isMockApi, isPages, setToken, subscribeToSession } from '../../shared/api/client'
import { AuthLayout } from '../../shared/ui/AuthLayout'

export function SignIn() {
  const token = useSyncExternalStore(subscribeToSession, getToken)
  const { state } = useLocation()
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const destination = returnPath(state)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    setError('')
    setPending(true)
    try {
      const session = await api<{ accessToken: string }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: String(fields.get('email')).trim(), password: isPages ? undefined : fields.get('password') }),
      })
      setToken(session.accessToken)
    } catch (error) {
      setError(errorMessage(error))
    } finally {
      setPending(false)
    }
  }

  if (token) return <Navigate to={destination} replace />

  return <AuthLayout title="Вход" description={!isPages && isMockApi
    ? 'Локальное демо TripFlow. Для входа используйте тестовые данные.'
    : 'Войдите, чтобы вернуться к своим поездкам.'}
    alternate={<>Нет аккаунта? <Link to="/sign-up" state={state}>Зарегистрироваться</Link></>}>
    <form onSubmit={submit}>
      <label>Email<input type="email" name="email" autoComplete="username" pattern={isPages ? ".+@.+[.].+" : undefined} required /></label>
      <label>Пароль<input type="password" name={isPages ? undefined : 'password'}
        autoComplete={isPages ? 'off' : 'current-password'} required={!isPages} /></label>
      {error && <p role="alert">{error}</p>}
      <button disabled={pending}>{pending ? 'Входим…' : 'Войти'}</button>
    </form>
    {!isPages && isMockApi && <Link to="/dashboards/demo" className="button-link secondary auth-demo-link">Открыть демо</Link>}
  </AuthLayout>
}
