import { Archive, ArchiveRestore, Check, X } from 'lucide-react'
import { createContext, useContext, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { ApiError } from '../api/client'
import { useCreateProject, useProjects, useUpdateProject } from '../api/hooks'
import type { Project } from '../api/types'
import { useT, type TKey } from '../i18n'
import { useBackdropClose } from '../lib/backdrop'
import { DEFAULT_PROJECT_ICON, PROJECT_ICONS } from '../lib/projectIcons'
import { sanitizeKey, suggestKey } from '../lib/projectKey'

export const PROJECT_COLORS: { hex: string; name: TKey }[] = [
  { hex: '#8b5cf6', name: 'color.violet' },
  { hex: '#2563eb', name: 'color.blue' },
  { hex: '#0891b2', name: 'color.cyan' },
  { hex: '#16a34a', name: 'color.green' },
  { hex: '#ca8a04', name: 'color.amber' },
  { hex: '#ea580c', name: 'color.orange' },
  { hex: '#e11d48', name: 'color.rose' },
  { hex: '#64748b', name: 'color.slate' },
]

const KEY_RE = /^[A-Z]{2,5}$/

type Props = { mode: 'create' | 'edit'; project?: Project; onClose: () => void }

/** Modal for creating or editing a project (native <dialog>: focus trap and Esc for free). */
export function ProjectDialog({ mode, project, onClose }: Props) {
  const t = useT()
  const ref = useRef<HTMLDialogElement>(null)
  const backdrop = useBackdropClose(() => ref.current?.close())
  const titleId = useId()
  const navigate = useNavigate()
  const location = useLocation()
  const { data: projects } = useProjects()
  const create = useCreateProject()
  const update = useUpdateProject()

  const unusedColor = PROJECT_COLORS.find((c) => !projects?.some((p) => p.color === c.hex))?.hex ?? PROJECT_COLORS[0].hex
  const [name, setName] = useState(project?.name ?? '')
  const [key, setKey] = useState(project?.key ?? '')
  const [keyTouched, setKeyTouched] = useState(mode === 'edit')
  const [icon, setIcon] = useState(project?.icon || DEFAULT_PROJECT_ICON)
  const [color, setColor] = useState(project?.color ?? unusedColor)
  const [sprintDays, setSprintDays] = useState(String(project?.sprintLengthDays ?? 14))
  const [keyError, setKeyError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const busy = create.isPending || update.isPending

  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
  }, [])

  function onNameChange(v: string) {
    setName(v)
    if (!keyTouched) setKey(suggestKey(v))
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setKeyError(null)
    const days = Number(sprintDays)
    const body = { name: name.trim(), color, sprintLengthDays: Number.isInteger(days) && days >= 1 && days <= 365 ? days : 14, icon }
    try {
      if (mode === 'create') {
        if (!KEY_RE.test(key)) {
          setKeyError(t('project.keyInvalid'))
          return
        }
        await create.mutateAsync({ key, ...body })
      } else if (project) {
        await update.mutateAsync({ id: project.id, ...body })
      }
      ref.current?.close()
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) setKeyError(t('project.keyTaken'))
      else setError(err instanceof ApiError && err.status === 400 ? err.message : t('app.error'))
    }
  }

  async function toggleArchive() {
    if (!project) return
    try {
      await update.mutateAsync({ id: project.id, archived: !project.archived })
      if (!project.archived) {
        toast(t('project.archived', { name: project.name }))
        if (location.pathname.startsWith(`/p/${project.key}/`)) navigate('/')
      }
      ref.current?.close()
    } catch {
      setError(t('app.error'))
    }
  }

  const field = 'rounded-lg border border-line bg-bg px-3 py-2 text-[13px] outline-none transition-[border-color,box-shadow] focus:border-focus focus:ring-3 focus:ring-focus/20'
  const labelCls = 'mb-1.5 block text-[12px] font-medium text-muted'

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      {...backdrop}
      className="m-auto w-[min(440px,calc(100vw-32px))] rounded-[14px] bg-card p-0 text-fg shadow-pop"
    >
      <form onSubmit={submit} className="p-6">
        <div className="mb-5 flex items-center justify-between">
          <h2 id={titleId} className="text-[17px] font-semibold tracking-[-0.01em]">
            {t(mode === 'create' ? 'project.new' : 'project.edit')}
          </h2>
          <button
            type="button"
            onClick={() => ref.current?.close()}
            aria-label={t('common.close')}
            className="-mr-1.5 flex size-7 cursor-pointer items-center justify-center rounded-md text-subtle transition-colors hover:bg-hover hover:text-fg"
          >
            <X size={16} />
          </button>
        </div>

        <div>
          <label htmlFor={`${titleId}-name`} className={labelCls}>
            {t('project.name')}
          </label>
          <input
            id={`${titleId}-name`}
            autoFocus
            required
            maxLength={80}
            value={name}
            placeholder={t('project.namePlaceholder')}
            onChange={(e) => onNameChange(e.target.value)}
            className={`${field} w-full`}
          />
        </div>

        <div className="mt-4">
          <label htmlFor={`${titleId}-key`} className={labelCls}>
            {t('project.key')}
          </label>
          <div className="flex items-center gap-3">
            <input
              id={`${titleId}-key`}
              value={key}
              readOnly={mode === 'edit'}
              aria-invalid={!!keyError}
              aria-describedby={`${titleId}-keyhint`}
              onChange={(e) => {
                setKeyTouched(true)
                setKey(sanitizeKey(e.target.value))
              }}
              className={`${field} w-28 font-semibold tracking-[0.06em] uppercase read-only:cursor-default read-only:text-muted ${keyError ? 'border-danger' : ''}`}
            />
            {key && (
              <span className="rounded-md bg-chip px-2 py-1 text-[11px] font-bold tabular-nums" style={{ color }}>
                {key}-1
              </span>
            )}
          </div>
          <p id={`${titleId}-keyhint`} className={`mt-1.5 text-[11.5px] leading-snug ${keyError ? 'text-danger' : 'text-subtle'}`}>
            {keyError ?? (mode === 'edit' ? t('project.keyFixed') : t('project.keyHint', { key: key || 'KEY' }))}
          </p>
        </div>

        <div className="mt-4">
          <span id={`${titleId}-color`} className={labelCls}>
            {t('project.color')}
          </span>
          <div role="radiogroup" aria-labelledby={`${titleId}-color`} className="flex flex-wrap gap-2">
            {PROJECT_COLORS.map((c) => {
              const on = c.hex === color
              return (
                <button
                  key={c.hex}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  aria-label={t(c.name)}
                  title={t(c.name)}
                  onClick={() => setColor(c.hex)}
                  style={{ background: c.hex, boxShadow: on ? `0 0 0 2px var(--card), 0 0 0 4px ${c.hex}` : undefined }}
                  className="flex size-7 cursor-pointer items-center justify-center rounded-full transition-transform duration-150 hover:scale-110"
                >
                  {on && <Check size={14} strokeWidth={3} className="text-white" aria-hidden />}
                </button>
              )
            })}
          </div>
        </div>

        <div className="mt-4">
          <span id={`${titleId}-icon`} className={labelCls}>
            {t('project.icon')}
          </span>
          <div role="radiogroup" aria-labelledby={`${titleId}-icon`} className="grid grid-cols-8 gap-1.5">
            {PROJECT_ICONS.map(({ name: n, Icon }) => {
              const on = n === icon
              return (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  aria-label={n}
                  title={n}
                  onClick={() => setIcon(n)}
                  style={on ? { color, background: `color-mix(in srgb, ${color} 14%, transparent)`, boxShadow: `inset 0 0 0 1.5px ${color}` } : undefined}
                  className={`flex h-9 cursor-pointer items-center justify-center rounded-lg transition-colors duration-150 ${on ? '' : 'text-muted hover:bg-hover hover:text-fg'}`}
                >
                  <Icon size={17} strokeWidth={2} aria-hidden />
                </button>
              )
            })}
          </div>
        </div>

        <div className="mt-4">
          <label htmlFor={`${titleId}-sprint`} className={labelCls}>
            {t('project.sprintLength')}
          </label>
          <div className="flex items-center gap-2">
            <input
              id={`${titleId}-sprint`}
              type="number"
              min={1}
              max={365}
              required
              value={sprintDays}
              onChange={(e) => setSprintDays(e.target.value)}
              className={`${field} w-20`}
            />
            <span className="text-[12px] text-muted">{t('project.days')}</span>
          </div>
        </div>

        {error && (
          <p role="alert" className="mt-4 text-[12px] text-danger">
            {error}
          </p>
        )}

        <div className="mt-6 flex items-center gap-2">
          {mode === 'edit' && project && (
            <button
              type="button"
              onClick={toggleArchive}
              disabled={busy}
              className="-ml-2 inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-2 text-[13px] text-muted transition-colors hover:bg-hover hover:text-fg disabled:opacity-50"
            >
              {project.archived ? <ArchiveRestore size={15} /> : <Archive size={15} />}
              {t(project.archived ? 'project.unarchive' : 'project.archive')}
            </button>
          )}
          <div className="ml-auto flex gap-2">
            <button
              type="button"
              onClick={() => ref.current?.close()}
              className="cursor-pointer rounded-lg px-3.5 py-2 text-[13px] text-muted transition-colors hover:bg-hover hover:text-fg"
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              disabled={busy || name.trim() === '' || (mode === 'create' && key === '')}
              className="cursor-pointer rounded-lg bg-primary px-4 py-2 text-[13px] font-medium text-primary-fg transition-opacity hover:opacity-90 disabled:cursor-default disabled:opacity-40"
            >
              {t(mode === 'create' ? 'common.create' : 'common.save')}
            </button>
          </div>
        </div>
      </form>
    </dialog>
  )
}

type Open = (mode: 'create' | 'edit', project?: Project) => void
const Ctx = createContext<Open>(() => {})

/** Lets any screen (sidebar, empty states, later the command palette) open the project dialog. */
export function ProjectDialogProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ mode: 'create' | 'edit'; project?: Project } | null>(null)
  return (
    <Ctx.Provider value={(mode, project) => setState({ mode, project })}>
      {children}
      {state && <ProjectDialog mode={state.mode} project={state.project} onClose={() => setState(null)} />}
    </Ctx.Provider>
  )
}

export const useProjectDialog = () => useContext(Ctx)
