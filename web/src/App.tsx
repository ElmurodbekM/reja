import { Navigate, Outlet, Route, Routes } from 'react-router'
import { useAuthState } from './api/hooks'
import { useT } from './i18n'
import Login from './pages/Login'
import Setup from './pages/Setup'
import Today from './pages/Today'
import { Layout } from './components/Layout'
import ProjectLayout from './pages/ProjectLayout'
import ProjectBacklog from './pages/ProjectBacklog'
import ProjectBoard from './pages/ProjectBoard'
import ProjectTasks from './pages/ProjectTasks'
import Settings from './pages/Settings'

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
        <Route element={<Layout />}>
          <Route path="/" element={<Today />} />
          <Route path="/p/:key" element={<ProjectLayout />}>
            <Route index element={<Navigate to="board" replace />} />
            <Route path="board" element={<ProjectBoard />} />
            <Route path="backlog" element={<ProjectBacklog />} />
            <Route path="tasks" element={<ProjectTasks />} />
          </Route>
          <Route path="/settings" element={<Settings />} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
