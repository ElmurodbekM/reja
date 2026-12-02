import { useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { api, ApiError } from '../api/client'
import { keys } from '../api/hooks'
import { useT, type TKey } from '../i18n'

type Props = {
  title: TKey
  hint?: TKey
  button: TKey
  endpoint: '/auth/setup' | '/auth/login'
}

/** Shared centered card for Setup and Login: wordmark, one password field, primary button. */
export function AuthCard({ title, hint, button, endpoint }: Props) {
  const t = useT()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (endpoint === '/auth/setup' && password.length < 8) {
      setError(t('auth.passwordTooShort'))
      return
    }
    setBusy(true)
    setError(null)
    try {
      await api<void>('POST', endpoint, { password })
      qc.setQueryData(keys.auth, { needsSetup: false, authenticated: true })
      navigate('/', { replace: true })
    } catch (err) {
      setError(err instanceof ApiError && err.status === 401 ? t('auth.wrongPassword') : t('app.error'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-full items-center justify-center p-4">
      <form onSubmit={submit} className="w-full max-w-[340px] rounded-card border border-line bg-card p-7 shadow-card">
        <div className="mb-5 text-center text-[26px] font-extrabold tracking-[-0.03em]">reja</div>
        <h1 className="mb-1 text-center text-base font-semibold">{t(title)}</h1>
        {hint && <p className="mb-4 text-center text-xs text-subtle">{t(hint)}</p>}
        <input
          type="password"
          autoFocus
          autoComplete={endpoint === '/auth/setup' ? 'new-password' : 'current-password'}
          aria-label={t('auth.password')}
          placeholder={t('auth.password')}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="mt-3 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm outline-none focus:border-muted"
        />
        {error && (
          <p role="alert" className="mt-2 text-xs text-danger">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={busy || password === ''}
          className="mt-4 w-full cursor-pointer rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-fg disabled:opacity-50"
        >
          {t(button)}
        </button>
      </form>
    </div>
  )
}
