import { createRoot } from 'react-dom/client'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { BrowserRouter, HashRouter, Link, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import './styles.css'
import { SignIn } from '../pages/sign-in/SignIn'
import { SignUp } from '../pages/sign-up/SignUp'
import { Dashboards } from '../pages/dashboards/Dashboards'
import { Dashboard, DemoDashboard } from '../pages/dashboard'
import { OpenDemoDashboard } from '../pages/dashboard/ui/OpenDemoDashboard'
import { JoinDashboard } from '../pages/join-dashboard'
import { getAccount, type Account } from '../shared/api/account'
import { api, getToken, isMockApi, isPages, setToken, subscribeToSession } from '../shared/api/client'
import { DemoBanner } from '../shared/ui/AuthLayout'
import { Brand, Icon } from '../shared/ui/Icon'

function ClearLocalData() {
  const [error, setError] = useState('')
  async function reset() {
    if (!window.confirm('Удалить все профили, поездки и голоса в этом браузере?')) return
    try {
      await (await import('../mock/browser')).resetDemo()
      setToken(null)
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Не удалось сбросить демо.')
    }
  }
  return <>
    <button className="clear-local-data" onClick={reset}>Очистить данные</button>
    {error && <span role="alert">{error}</span>}
  </>
}

function PrivateLayout() {
  const token = useSyncExternalStore(subscribeToSession, getToken)
  const location = useLocation()
  // Only an incoming link needs a return path. On reset the current board no longer exists.
  const enteredSignedIn = useRef(Boolean(token))
  const [account, setAccount] = useState<Account | null>(null)
  const [unavailable, setUnavailable] = useState(false)

  useEffect(() => {
    if (!token) return
    const controller = new AbortController()
    const { signal } = controller
    getAccount(signal).then(setAccount).catch(() => {})
    api<{ status: string }>('/health', { signal })
      .then(result => setUnavailable(result.status !== 'ok'))
      .catch(() => { if (!signal.aborted) setUnavailable(true) })
    return () => controller.abort()
  }, [token])
  if (!token) return <Navigate to="/sign-in" state={isPages && enteredSignedIn.current ? null : { from: location.pathname }} replace />

  async function logout() {
    try {
      await api<void>('/auth/logout', { method: 'POST' })
    } catch {
      // A local sign-out is still possible when the server is unavailable.
    } finally {
      if (getToken() === token) setToken(null)
    }
  }

  return <>
    <header className="site-header"><nav aria-label="Основная навигация">
      <Link to="/dashboards" className="brand-link"><Brand /></Link>
      <div className="account-actions">
        {account && <span className="account-identity">
          <span className="account-avatar" aria-hidden="true">{account.email.slice(0, 1).toUpperCase()}</span>
          <span className="account-email">{account.email}</span>
        </span>}
        <button className="secondary logout" onClick={logout}><Icon name="logout" /> Выйти</button>
      </div>
    </nav></header>
    <DemoBanner />
    <main className="site-main">
      {!isPages && isMockApi && <p className="notice server-notice"><Icon name="info" />
        Локальное демо. Варианты и цены условные. Данные хранятся до перезапуска сервера.
      </p>}
      {unavailable && <p className="notice server-notice" role="status"><Icon name="info" />
        Сервер TripFlow недоступен. Обновите страницу, чтобы проверить подключение.
      </p>}
      <Outlet key={isPages ? token : undefined} context={isPages && account?.id !== token ? null : account} />
    </main>
    <footer className="site-footer">
      <span>TripFlow</span><span>Планируйте поездки вместе</span>
      {isPages && <>
        <a href="https://github.com/AndZas/TripFlow/blob/main/Frontend/src/mock/GEONAMES.md">Города © GeoNames</a>
        <ClearLocalData />
      </>}
    </footer>
  </>
}

// GitHub Pages cannot see the fragment of a broken planner link.
function MissingPagesRoute() {
  useEffect(() => window.location.replace('./404.html'), [])
  return <a href="./404.html">Страница не найдена</a>
}

const Router = isPages ? HashRouter : BrowserRouter

createRoot(document.getElementById('root')!).render(
  <Router>
    <Routes>
      <Route path="/sign-in" element={<SignIn />} />
      <Route path="/sign-up" element={<SignUp />} />
      {isMockApi && !isPages && <Route path="/dashboards/demo" element={<OpenDemoDashboard />} />}
      <Route element={<PrivateLayout />}>
        <Route path="/" element={<Navigate to="/dashboards" replace />} />
        {isPages && <Route path="/dashboards/demo" element={<OpenDemoDashboard />} />}
        <Route path="/dashboards" element={<Dashboards />} />
        {!isMockApi && <Route path="/dashboards/demo" element={<DemoDashboard />} />}
        <Route path="/dashboards/:id" element={<Dashboard />} />
        <Route path="/join/:token" element={<JoinDashboard />} />
        {!isPages && <Route path="*" element={<><h1>Страница не найдена</h1><Link to="/dashboards">Мои дашборды</Link></>} />}
      </Route>
      {isPages && <Route path="*" element={<MissingPagesRoute />} />}
    </Routes>
  </Router>,
)
