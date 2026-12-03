import { Command } from 'cmdk'
import { FolderPlus, LoaderCircle, LogOut, Moon, Plus, Search, Settings, Sun, type LucideIcon } from 'lucide-react'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { useLogout, useProjects, useSearch } from '../api/hooks'
import type { Project, Task } from '../api/types'
import { useT } from '../i18n'
import { useBackdropClose } from '../lib/backdrop'
import { projectIcon } from '../lib/projectIcons'
import { modKey, useShortcut, useTaskListNavigation } from '../lib/shortcuts'
import { applyTheme, useResolvedTheme } from '../lib/theme'
import { useProjectDialog } from './ProjectDialog'
import { QuickCreate } from './QuickCreate'
import { StatusCircle } from './StatusCircle'

const SEARCH_DEBOUNCE_MS = 150
const FALLBACK_COLOR = '#8c959f'

type Commands = { openPalette: () => void; openQuickCreate: () => void }
const Ctx = createContext<Commands>({ openPalette: () => {}, openQuickCreate: () => {} })

/** Opens the command palette or quick create from anywhere (e.g. the sidebar's Search item). */
export const useCommands = () => useContext(Ctx)

/**
 * App-wide keyboard layer: `C` quick create, Cmd/Ctrl+K command palette, J/K task focus.
 * Must sit inside the ProjectDialogProvider (the palette's "New project" uses it).
 */
export function CommandsProvider({ children }: { children: ReactNode }) {
  // Each opening gets a fresh id (and mount). A dialog's close event arrives a task later, so a
  // stale one must not close a dialog opened again in the meantime (e.g. Esc then Cmd+K at once).
  const [open, setOpen] = useState<{ kind: 'palette' | 'create'; id: number } | null>(null)
  const show = useCallback((kind: 'palette' | 'create') => setOpen((cur) => ({ kind, id: (cur?.id ?? 0) + 1 })), [])
  const close = (id: number) => () => setOpen((cur) => (cur?.id === id ? null : cur))
  const value = useMemo<Commands>(() => ({ openPalette: () => show('palette'), openQuickCreate: () => show('create') }), [show])
  useShortcut('k', () => show('palette'), { meta: true })
  useShortcut('c', () => show('create'))
  useTaskListNavigation()

  return (
    <Ctx.Provider value={value}>
      {children}
      {open?.kind === 'palette' && <CommandPalette key={open.id} onClose={close(open.id)} onNewTask={() => show('create')} />}
      {open?.kind === 'create' && <QuickCreate key={open.id} onClose={close(open.id)} />}
    </Ctx.Provider>
  )
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms)
    return () => clearTimeout(id)
  }, [value, ms])
  return v
}

type Action = { id: string; label: string; icon: LucideIcon; shortcut?: string; run: () => void }

const itemCls =
  'flex h-10 cursor-pointer items-center gap-3 rounded-lg px-3 text-[13px] text-fg outline-none select-none data-[selected=true]:bg-hover'

/**
 * Cmd/Ctrl+K palette (cmdk on a native <dialog>): debounced task search (Enter opens the task),
 * projects (navigate) and commands. Esc closes and gives focus back to where it was.
 */
export function CommandPalette({ onClose, onNewTask }: { onClose: () => void; onNewTask: () => void }) {
  const t = useT()
  const ref = useRef<HTMLDialogElement>(null)
  const backdrop = useBackdropClose(() => run())
  const returnFocus = useRef<Element | null>(null)
  const after = useRef<(() => void) | null>(null)
  const navigate = useNavigate()
  const [, setParams] = useSearchParams()
  const openProjectDialog = useProjectDialog()
  const logout = useLogout()
  const theme = useResolvedTheme()
  const { data: projects } = useProjects()
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<string | null>(null)
  const q = query.trim().toLowerCase()
  const debounced = useDebounced(query.trim(), SEARCH_DEBOUNCE_MS)
  const search = useSearch(debounced)

  useEffect(() => {
    const d = ref.current
    if (!d || d.open) return
    returnFocus.current = document.activeElement
    d.showModal()
    d.querySelector<HTMLElement>('[data-autofocus]')?.focus()
  }, [])

  /** Closes, restores focus, then runs `fn` (so a panel or dialog it opens takes focus next). */
  function run(fn?: () => void) {
    after.current = fn ?? null
    ref.current?.close()
  }

  function onDialogClose() {
    const el = returnFocus.current
    if (el instanceof HTMLElement && el.isConnected) el.focus({ preventScroll: true })
    onClose()
    after.current?.()
  }

  const byId = new Map((projects ?? []).map((p) => [p.id, p]))
  // Results belong to the text in the box only once the debounce settled and they are not the
  // previous query's placeholder; until then they show dimmed and can't be picked (no stale Enter).
  const fresh = debounced === query.trim() && !search.isPlaceholderData
  const tasks: Task[] = q && debounced ? (search.data ?? []) : []
  const pickable = fresh && !search.isError ? tasks : []
  const searchFailed = !!q && fresh && search.isError
  const matches = (...s: string[]) => !q || s.some((x) => x.toLowerCase().includes(q))
  const activeProjects = (projects ?? []).filter((p) => !p.archived && matches(p.name, p.key))
  const actions: Action[] = [
    { id: 'new-task', label: t('task.new'), icon: Plus, shortcut: 'C', run: () => run(onNewTask) },
    { id: 'new-project', label: t('project.new'), icon: FolderPlus, run: () => run(() => openProjectDialog('create')) },
    theme === 'dark'
      ? { id: 'theme', label: t('palette.themeLight'), icon: Sun, run: () => run(() => applyTheme('light')) }
      : { id: 'theme', label: t('palette.themeDark'), icon: Moon, run: () => run(() => applyTheme('dark')) },
    { id: 'settings', label: t('nav.settings'), icon: Settings, run: () => run(() => navigate('/settings')) },
    { id: 'logout', label: t('settings.logout'), icon: LogOut, run: () => run(() => logout.mutateAsync().catch(() => toast.error(t('app.error')))) },
  ].filter((a) => matches(a.label))

  // Searching: tasks first. Otherwise commands lead.
  const groups = q ? (['tasks', 'projects', 'commands'] as const) : (['commands', 'projects'] as const)
  const values = groups.flatMap((g) =>
    g === 'tasks' ? pickable.map((x) => `task:${x.id}`) : g === 'projects' ? activeProjects.map((p) => `project:${p.id}`) : actions.map((a) => `cmd:${a.id}`),
  )
  // The first item stays selected as results change, until the user moves the selection.
  const selected = picked && values.includes(picked) ? picked : (values[0] ?? '')
  const loading = !!q && !searchFailed && (search.isFetching || !fresh)

  const openTask = (key: string) =>
    run(() =>
      setParams((prev) => {
        const next = new URLSearchParams(prev)
        next.set('task', key)
        return next
      }),
    )

  const section = {
    tasks: searchFailed ? (
      <p key="tasks" role="alert" className="px-3 py-3 text-[12.5px] text-danger">
        {t('palette.error')}
      </p>
    ) : (
      tasks.length > 0 && !search.isError && (
        <Command.Group key="tasks" heading={t('palette.tasks')}>
          {tasks.map((task) => (
            <TaskItem key={task.id} task={task} project={byId.get(task.projectId)} stale={!fresh} onSelect={() => openTask(task.key)} />
          ))}
        </Command.Group>
      )
    ),
    projects: activeProjects.length > 0 && (
      <Command.Group key="projects" heading={t('palette.projects')}>
        {activeProjects.map((p) => (
          <ProjectItem key={p.id} project={p} onSelect={() => run(() => navigate(`/p/${p.key}/board`))} />
        ))}
      </Command.Group>
    ),
    commands: actions.length > 0 && (
      <Command.Group key="commands" heading={t('palette.commands')}>
        {actions.map((a) => (
          <Command.Item key={a.id} value={`cmd:${a.id}`} onSelect={a.run} className={itemCls}>
            <a.icon size={16} className="shrink-0 text-muted" aria-hidden />
            <span className="flex-1 truncate">{a.label}</span>
            {a.shortcut && <Kbd>{a.shortcut}</Kbd>}
          </Command.Item>
        ))}
      </Command.Group>
    ),
  }

  return (
    <dialog
      ref={ref}
      aria-label={t('palette.label')}
      onClose={onDialogClose}
      {...backdrop}
      className="mx-auto mt-[12vh] mb-auto w-[min(620px,calc(100vw-24px))] overflow-hidden rounded-[14px] bg-card p-0 text-fg shadow-pop"
    >
      <Command label={t('palette.label')} shouldFilter={false} loop value={selected} onValueChange={setPicked}>
        <div className="flex items-center gap-3 border-b border-line/70 px-4">
          {loading ? (
            <LoaderCircle size={17} className="shrink-0 animate-spin text-subtle" aria-label={t('palette.searching')} />
          ) : (
            <Search size={17} className="shrink-0 text-subtle" aria-hidden />
          )}
          <Command.Input
            data-autofocus
            value={query}
            onValueChange={(v) => {
              setQuery(v)
              setPicked(null)
            }}
            placeholder={t('palette.placeholder')}
            className="h-13 min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-subtle"
          />
          <Kbd>Esc</Kbd>
        </div>
        <Command.List className="max-h-[min(440px,58vh)] scroll-py-2 overflow-y-auto p-2">
          {values.length === 0 && tasks.length === 0 && !searchFailed && <p className="px-3 py-10 text-center text-[13px] text-subtle">{loading ? t('palette.searching') : t('palette.empty')}</p>}
          {groups.map((g) => section[g])}
        </Command.List>
        <div className="flex items-center justify-between gap-3 border-t border-line/70 px-4 py-2 text-[11.5px] text-subtle max-sm:hidden">
          <span>{t('palette.hint')}</span>
          <span className="flex items-center gap-1">
            <Kbd>{modKey()}</Kbd>
            <Kbd>K</Kbd>
          </span>
        </div>
      </Command>
    </dialog>
  )
}

function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd aria-hidden className="rounded border border-line bg-bg px-1.5 font-sans text-[10.5px] leading-[18px] text-subtle">
      {children}
    </kbd>
  )
}

function TaskItem({ task, project, stale, onSelect }: { task: Task; project?: Project; stale: boolean; onSelect: () => void }) {
  const color = project?.color ?? FALLBACK_COLOR
  const done = task.status === 'done'
  return (
    <Command.Item value={`task:${task.id}`} disabled={stale} onSelect={onSelect} className={`${itemCls} data-[disabled=true]:opacity-45`}>
      <StatusCircle status={task.status} color={color} />
      <span className="w-14 shrink-0 text-[11px] font-bold tabular-nums" style={{ color }}>
        {task.key}
      </span>
      <span className={`flex-1 truncate ${done ? 'text-muted line-through' : ''}`}>{task.title}</span>
      {project && <span className="max-w-32 shrink-0 truncate text-[12px] text-subtle max-sm:hidden">{project.name}</span>}
    </Command.Item>
  )
}

function ProjectItem({ project, onSelect }: { project: Project; onSelect: () => void }) {
  const Icon = projectIcon(project.icon)
  return (
    <Command.Item value={`project:${project.id}`} onSelect={onSelect} className={itemCls}>
      <span
        className="flex size-6 shrink-0 items-center justify-center rounded-md"
        style={{ background: `color-mix(in srgb, ${project.color} 14%, transparent)`, color: project.color }}
      >
        <Icon size={14} strokeWidth={2.25} aria-hidden />
      </span>
      <span className="flex-1 truncate">{project.name}</span>
      <span className="shrink-0 text-[11px] font-semibold tracking-[0.04em] text-subtle">{project.key}</span>
    </Command.Item>
  )
}
