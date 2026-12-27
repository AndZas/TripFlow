import { useEffect, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { DashboardScreen } from './Dashboard'
import { api, errorMessage, getToken, setToken } from '../../../shared/api/client'

export function OpenDemoDashboard({ inline = false }: { inline?: boolean }) {
  const [dashboardId, setDashboardId] = useState<string>()
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    api<{ accessToken: string; dashboardId: string }>('/demo/session', { method: 'POST', signal })
      .then(session => {
        if (signal.aborted) return
        if (session.accessToken !== getToken()) setToken(session.accessToken)
        setDashboardId(session.dashboardId)
      })
      .catch(error => { if (!signal.aborted) setError(errorMessage(error)) })
    return () => controller.abort()
  }, [attempt])

  if (inline && dashboardId) return <DashboardScreen id={dashboardId} />
  if (dashboardId) return <Navigate to={'/dashboards/' + dashboardId} replace />

  return <main className="site-main">
    {error ? <div className="panel collection-status">
      <p role="alert">{error}</p>
      <button type="button" onClick={() => { setError(''); setAttempt(value => value + 1) }}>Повторить</button>
      <Link to="/dashboards">Мои дашборды</Link>
    </div> : <p role="status">Открываем тестовый дашборд…</p>}
  </main>
}
