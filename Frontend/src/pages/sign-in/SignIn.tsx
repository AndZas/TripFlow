import { useState, useSyncExternalStore, type FormEvent } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { returnPath } from '../../shared/api/account'
import { api, errorMessage, getToken, isMockApi, isPages, setToken, subscribeToSession } from '../../shared/api/client'
import { demoCredentials } from '../../shared/api/demoCredentials'
import { AuthLayout } from '../../shared/ui/AuthLayout'

export function SignIn() {
  const token = useSyncExternalStore(subscribeToSession, getToken)
  const { state } = useLocation()
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const destination = returnPath(state)

  async function signIn(credentials: { email: string; password: string }) {
    setError('')
    setPending(true)
    try {
      const session = await api<{ accessToken: string }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify(credentials),
      })
      setToken(session.accessToken)
    } catch (error) {
      setError(errorMessage(error))
    } finally {
      setPending(false)
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    void signIn({ email: String(fields.get('email')).trim(), password: String(fields.get('password')) })
  }

  if (token) return <Navigate to={destination} replace />

  return <AuthLayout title="Вход" description={isPages
    ? 'Демо в этом браузере. Выберите участника или введите только тестовые данные.'
    : isMockApi
      ? 'Локальное демо TripFlow. Для входа используйте тестовые данные.'
      : 'Войдите, чтобы вернуться к своим поездкам.'}
    alternate={<>Нет аккаунта? <Link to="/sign-up" state={state}>Зарегистрироваться</Link></>}>
    <form onSubmit={submit}>
      <label>Email<input type="email" name="email" autoComplete="username" required /></label>
      <label>Пароль<input type="password" name="password" autoComplete="current-password" required /></label>
      {error && <p role="alert">{error}</p>}
      <button disabled={pending}>{pending ? 'Входим…' : 'Войти'}</button>
    </form>
    {isPages ? <div className="demo-profiles">
      {Object.entries({ anna: 'Анна', max: 'Максим' }).map(([id, name]) =>
        <button key={id} type="button" className="secondary" disabled={pending}
          onClick={() => signIn({ email: id + '@tripflow.test', password: demoCredentials.password })}>{name}</button>)}
    </div> : isMockApi && <Link to="/dashboards/demo" className="button-link secondary auth-demo-link">Открыть демо</Link>}
  </AuthLayout>
}
