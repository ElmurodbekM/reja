import { ChevronDown, Inbox, Zap } from 'lucide-react'
import { useId, useState, type KeyboardEvent } from 'react'
import { useLocation, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { ApiError } from '../api/client'
import { useBoard, useCreateTask, useProjects } from '../api/hooks'
import type { Project } from '../api/types'
import { useT } from '../i18n'
import { modKey } from '../lib/shortcuts'
import { FormDialog, fieldCls, labelCls } from './Dialog'
import { useProjectDialog } from './ProjectDialog'
import { sprintName } from './SprintHeader'

const LAST_PROJECT_KEY = 'reja.lastProject'

function lastProject(): string | null {
  try {
    return localStorage.getItem(LAST_PROJECT_KEY)
  } catch {
    return null
  }
}

function rememberProject(key: string): void {
  try {
    localStorage.setItem(LAST_PROJECT_KEY, key)
  } catch {
    // storage unavailable
  }
}

/** The project and tab of the current `/p/:key/:tab` route, if any. */
function routeProject(pathname: string, projects: Project[]): { project?: Project; tab?: string } {
  const m = /^\/p\/([^/]+)(?:\/([^/]+))?/.exec(pathname)
  if (!m) return {}
  return { project: projects.find((p) => p.key === m[1].toUpperCase()), tab: m[2] }
}

/**
 * Quick task creation (`C`): a title and a project. The project defaults to the current one,
 * else the last one used. On a project's board with an active sprint the task goes into that
 * sprint; everywhere else into the project's backlog. Enter creates and closes; Cmd/Ctrl+Enter
 * creates and keeps the dialog open (title cleared) for rapid entry.
 */
export function QuickCreate({ onClose }: { onClose: () => void }) {
  const t = useT()
  const id = useId()
  const { pathname } = useLocation()
  const [, setParams] = useSearchParams()
  const { data } = useProjects()
  const create = useCreateTask()
  const openProjectDialog = useProjectDialog()
  const projects = (data ?? []).filter((p) => !p.archived)
  const route = routeProject(pathname, projects)
  const initial = route.project ?? projects.find((p) => p.key === lastProject()) ?? projects[0]
  const [projectKey, setProjectKey] = useState(initial?.key ?? '')
  const [title, setTitle] = useState('')
  const [error, setError] = useState<string | null>(null)
  // Projects may load after the dialog opened: fall back to the default until one is picked.
  const project = projects.find((p) => p.key === projectKey) ?? initial

  // Only the board of the chosen project puts new tasks into its active sprint.
  const onItsBoard = !!project && route.project?.id === project.id && route.tab === 'board'
  const board = useBoard(onItsBoard ? project.id : 0)
  const sprint = onItsBoard && board.data?.sprint?.state === 'active' ? board.data.sprint : null

  async function submit(keepOpen: boolean): Promise<boolean> {
    const name = title.trim()
    if (!project || create.isPending) return false
    if (!name) {
      setError(t('quick.titleRequired'))
      return false
    }
    setError(null)
    try {
      const task = await create.mutateAsync({ projectId: project.id, title: name, ...(sprint ? { sprintId: sprint.id } : {}) })
      rememberProject(project.key)
      toast(t('quick.created', { key: task.key }), {
        action: {
          label: t('quick.open'),
          onClick: () =>
            setParams((prev) => {
              const next = new URLSearchParams(prev)
              next.set('task', task.key)
              return next
            }),
        },
      })
      if (keepOpen) setTitle('')
      return !keepOpen
    } catch (err) {
      setError(err instanceof ApiError && err.status === 400 ? err.message : t('app.error'))
      return false
    }
  }

  function onTitleKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      void submit(true)
    }
  }

  return (
    <FormDialog title={t('task.new')} submitLabel={t('common.create')} busy={create.isPending || !project} error={error} onSubmit={() => submit(false)} onClose={onClose}>
      {projects.length === 0 ? (
        <div className="flex flex-col items-start gap-3">
          <p className="text-[13px] text-muted">{t('quick.noProjects')}</p>
          <button
            type="button"
            data-autofocus
            onClick={() => {
              onClose()
              openProjectDialog('create')
            }}
            className="cursor-pointer rounded-lg bg-chip px-3 py-1.5 text-[13px] font-medium transition-colors hover:bg-hover"
          >
            {t('project.create')}
          </button>
        </div>
      ) : (
        <>
          <input
            data-autofocus
            required
            maxLength={500}
            value={title}
            aria-label={t('quick.titleLabel')}
            placeholder={t('quick.titlePlaceholder')}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={onTitleKey}
            className={`${fieldCls} py-2.5 text-[15px] font-medium placeholder:font-normal placeholder:text-subtle`}
          />
          <div className="mt-4 flex flex-wrap items-end gap-x-4 gap-y-2">
            <div className="min-w-44 flex-1">
              <label htmlFor={`${id}-project`} className={labelCls}>
                {t('quick.project')}
              </label>
              <div className="relative">
                <select
                  id={`${id}-project`}
                  value={project?.key ?? ''}
                  onChange={(e) => setProjectKey(e.target.value)}
                  style={{ color: project?.color }}
                  className={`${fieldCls} cursor-pointer appearance-none pr-8 font-semibold`}
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.key} className="text-fg">
                      {p.name} ({p.key})
                    </option>
                  ))}
                </select>
                <ChevronDown size={14} className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-subtle" aria-hidden />
              </div>
            </div>
            <p className="flex h-9 items-center gap-1.5 text-[12px] text-muted">
              {sprint ? <Zap size={13} className="text-subtle" aria-hidden /> : <Inbox size={13} className="text-subtle" aria-hidden />}
              {sprint ? t('quick.intoSprint', { name: sprintName(sprint, t) }) : t('quick.intoBacklog')}
            </p>
          </div>
          <p className="mt-4 text-[11.5px] leading-snug text-subtle">{t('quick.hint', { mod: modKey() })}</p>
        </>
      )}
    </FormDialog>
  )
}
