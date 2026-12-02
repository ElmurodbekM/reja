import { Navigate, Outlet, Route, Routes } from 'react-router'
import { useAuthState } from './api/hooks'
import { useT } from './i18n'
import Login from './pages/Login'
import Setup from './pages/Setup'

function Splash({ text }: { text: string }) {
  return <div className="flex min-h-full items-center justify-center text-subtle">{text}</div>
}

/** Boot gate: asks /auth/state and routes to /setup or /login when needed. */
function Gate({ mode }: { mode: 'public-setup' | 'public-login' | 'private' }) {
  const t = useT()
  const { data, isPending, isError } = useAuthState()
  if (isPending) return <Splash text={t('app.loading')} />
  if (isError) return <Splash text={t('app.error')} />
  if (data.needsSetup) return mode === 'public-setup' ? <Outlet /> : <Navigate to="/setup" replace />
  if (mode === 'public-setup') return <Navigate to={data.authenticated ? '/' : '/login'} replace />
  if (data.authenticated) return mode === 'public-login' ? <Navigate to="/" replace /> : <Outlet />
  return mode === 'public-login' ? <Outlet /> : <Navigate to="/login" replace />
}

// Placeholder shell; the real Today screen and layout arrive in later tasks.
function Today() {
  const t = useT()
  return (
    <main className="p-6">
      <h1 className="text-[22px] font-bold tracking-[-0.02em]">{t('today.title')}</h1>
    </main>
  )
}

export default function App() {
  return (
    <Routes>
      <Route element={<Gate mode="public-setup" />}>
        <Route path="/setup" element={<Setup />} />
      </Route>
      <Route element={<Gate mode="public-login" />}>
        <Route path="/login" element={<Login />} />
      </Route>
      <Route element={<Gate mode="private" />}>
        <Route path="/" element={<Today />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
