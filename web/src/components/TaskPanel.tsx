import { CalendarRange, ChevronRight, Inbox, Minus, Pencil, SearchX, Trash2, TriangleAlert, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { ApiError } from '../api/client'
import { useDeleteTask, useProjects, useSprints, useTask, useUpdateTask, type TaskPatch } from '../api/hooks'
import type { Sprint, Status, Task } from '../api/types'
import { useLang, useT } from '../i18n'
import { dueLabel, localDate, localToday } from '../lib/dates'
import { isTypingTarget, leaveField } from '../lib/focus'
import { projectIcon } from '../lib/projectIcons'
import { useFlushOnUnmount } from '../lib/useFlushOnUnmount'
import { DuePicker } from './DuePicker'
import { LabelPicker } from './LabelPicker'
import { Markdown } from './Markdown'
import { PRIORITY_MARKS } from './PriorityMark'
import { SelectMenu, type MenuOption } from './Popover'
import { sprintName } from './SprintHeader'
import { StatusCircle } from './StatusCircle'
import { SubtaskList } from './SubtaskList'

const FALLBACK_COLOR = '#8c959f'
const STATUSES: Status[] = ['backlog', 'todo', 'in_progress', 'done']
const PRIORITIES: Task['priority'][] = [0, 1, 2, 3, 4]
const EXIT_MS = 200

type Menu = 'status' | 'priority' | 'sprint' | 'labels' | null

/**
 * Task detail sheet, mounted once in Layout and driven by `?task=KEY`: slides in from the right
 * (full screen below 768px), takes focus on open and gives it back on close.
 */
export function TaskPanel() {
  const t = useT()
  const [params, setParams] = useSearchParams()
  const urlKey = params.get('task')?.trim().toUpperCase() || null
  // Keep the last task on screen while the sheet slides out.
  const [lastKey, setLastKey] = useState(urlKey)
  if (urlKey && urlKey !== lastKey) setLastKey(urlKey)
  const key = urlKey ?? lastKey
  const open = urlKey !== null
  const panel = useRef<HTMLDivElement>(null)
  const returnFocus = useRef<HTMLElement | null>(null)

  const close = () =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.delete('task')
        return next
      },
      { replace: true },
    )
  const closeRef = useRef(close)
  closeRef.current = close

  // Remember the last focused element outside the sheet (e.g. the row that opened it).
  useEffect(() => {
    const onFocusIn = (e: FocusEvent) => {
      if (e.target instanceof HTMLElement && !panel.current?.contains(e.target)) returnFocus.current = e.target
    }
    document.addEventListener('focusin', onFocusIn)
    return () => document.removeEventListener('focusin', onFocusIn)
  }, [])

  useEffect(() => {
    if (open) {
      panel.current?.focus({ preventScroll: true })
      return
    }
    // Closing without a blur (browser Back): blur the active field so its edit saves now.
    const active = document.activeElement
    if (active instanceof HTMLElement && panel.current?.contains(active)) active.blur()
    if (returnFocus.current?.isConnected) returnFocus.current.focus({ preventScroll: true })
    const id = setTimeout(() => setLastKey(null), EXIT_MS)
    return () => clearTimeout(id)
  }, [open, urlKey])

  // Esc closes; inside a text field it only leaves the field.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      e.preventDefault()
      if (isTypingTarget(e.target)) leaveField(e.target as HTMLElement)
      else closeRef.current()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  if (!key) return null
  return (
    <>
      <div
        aria-hidden
        onClick={close}
        className={`fixed inset-0 z-40 bg-overlay/60 ${open ? 'animate-fade-in' : 'animate-fade-out pointer-events-none'}`}
      />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={t('panel.label', { key })}
        tabIndex={-1}
        inert={!open}
        className={`fixed inset-0 z-50 flex flex-col bg-bg text-fg shadow-pop outline-none md:inset-y-2 md:right-2 md:left-auto md:w-[min(580px,calc(100vw-16px))] md:rounded-[14px] ${open ? 'animate-sheet-in' : 'animate-sheet-out'}`}
      >
        <PanelBody key={key} taskKey={key} onClose={close} />
      </div>
    </>
  )
}

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="flex size-8 cursor-pointer items-center justify-center rounded-lg text-subtle transition-colors hover:bg-hover hover:text-fg"
    >
      {children}
    </button>
  )
}

function PanelBody({ taskKey, onClose }: { taskKey: string; onClose: () => void }) {
  const t = useT()
  const lang = useLang()
  const q = useTask(taskKey)
  const { data: projects } = useProjects()
  const { data: sprints } = useSprints(q.data?.projectId ?? 0)
  const update = useUpdateTask()
  const del = useDeleteTask()
  const [menu, setMenu] = useState<Menu>(null)
  const [confirming, setConfirming] = useState(false)
  const dueRef = useRef<HTMLInputElement>(null)
  const task = q.data
  const fail = () => toast.error(t('app.error'))

  // Property shortcuts. Physical key codes, so they also work on a Russian layout.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || isTypingTarget(e.target)) return
      const menus: Record<string, Menu> = { KeyS: 'status', KeyP: 'priority', KeyL: 'labels' }
      if (e.code in menus) {
        e.preventDefault()
        setMenu(menus[e.code])
      } else if (e.code === 'KeyD' && dueRef.current) {
        e.preventDefault()
        setMenu(null)
        dueRef.current.focus()
        try {
          dueRef.current.showPicker()
        } catch {
          // picker unavailable; the focused input still takes typing
        }
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const closeButton = (
    <IconButton label={t('common.close')} onClick={onClose}>
      <X size={17} />
    </IconButton>
  )

  if (!task) {
    const notFound = q.error instanceof ApiError && q.error.status === 404
    return (
      <>
        <header className="flex h-13 shrink-0 items-center justify-end px-3">{closeButton}</header>
        {q.isPending ? (
          <div className="space-y-3 px-6 pt-2" aria-hidden>
            <div className="h-6 w-2/3 animate-pulse rounded bg-chip" />
            <div className="h-36 animate-pulse rounded-card bg-card shadow-row" />
            <div className="h-24 animate-pulse rounded-card bg-card shadow-row" />
          </div>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center px-8 pb-16 text-center">
            <span className="mb-4 flex size-12 items-center justify-center rounded-2xl bg-chip text-subtle">
              <SearchX size={22} aria-hidden />
            </span>
            <h2 className="text-[15px] font-semibold">{notFound ? t('panel.notFoundTitle') : t('app.error')}</h2>
            {notFound && <p className="mt-1 max-w-72 text-[13px] text-muted">{t('panel.notFoundText')}</p>}
          </div>
        )}
      </>
    )
  }

  const project = projects?.find((p) => p.id === task.projectId)
  const color = project?.color ?? FALLBACK_COLOR
  const ProjectIcon = projectIcon(project?.icon ?? '')
  const save = (patch: Omit<TaskPatch, 'id'>) => update.mutateAsync({ id: task.id, ...patch }).catch(fail)
  const today = localToday()

  function remove() {
    const { id, key } = task!
    onClose()
    del.mutateAsync(id).then(() => toast(t('panel.deleted', { key })), fail)
  }

  const statusOptions: MenuOption<Status>[] = STATUSES.map((s) => ({
    value: s,
    label: t(`status.${s}`),
    icon: <StatusCircle status={s} color={color} />,
  }))
  const priorityOptions: MenuOption<Task['priority']>[] = PRIORITIES.map((p) => {
    const mark = p === 0 ? { Icon: Minus, className: 'text-subtle' } : PRIORITY_MARKS[p]
    return { value: p, label: t(`priority.${p}`), icon: <mark.Icon size={15} strokeWidth={2.5} className={mark.className} aria-hidden /> }
  })
  const menuProps = (m: Exclude<Menu, null>) => ({ open: menu === m, onOpenChange: (o: boolean) => setMenu(o ? m : null) })

  return (
    <>
      <header className="flex h-13 shrink-0 items-center gap-1.5 border-b border-line/60 pr-3 pl-5 md:pl-6">
        {project && (
          <>
            <ProjectIcon size={15} strokeWidth={2.25} style={{ color }} className="shrink-0" aria-hidden />
            <span className="truncate text-[12.5px] text-muted">{project.name}</span>
            <ChevronRight size={13} className="shrink-0 text-subtle" aria-hidden />
          </>
        )}
        <span className="text-[12.5px] font-bold tracking-[0.01em] tabular-nums" style={{ color }}>
          {task.key}
        </span>
        <div className="ml-auto flex items-center gap-0.5">
          <IconButton label={t('panel.delete')} onClick={() => setConfirming(true)}>
            <Trash2 size={16} />
          </IconButton>
          {closeButton}
        </div>
      </header>

      {confirming && (
        <div
          role="alertdialog"
          aria-label={t('panel.delete')}
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return
            e.preventDefault()
            setConfirming(false)
            leaveField(e.target as HTMLElement)
          }}
          className="animate-rise mx-5 mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-card bg-danger-bg px-3.5 py-2.5 md:mx-6"
        >
          <TriangleAlert size={16} className="shrink-0 text-danger" aria-hidden />
          <p className="min-w-0 flex-1 text-[13px] font-medium text-danger">{t('panel.deleteConfirm', { key: task.key })}</p>
          <div className="flex gap-1.5">
            <button
              type="button"
              autoFocus
              onClick={(e) => {
                setConfirming(false)
                leaveField(e.currentTarget)
              }}
              className="cursor-pointer rounded-md px-3 py-1.5 text-[12.5px] font-medium text-muted transition-colors hover:bg-hover hover:text-fg"
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              onClick={remove}
              className="cursor-pointer rounded-md bg-danger px-3 py-1.5 text-[12.5px] font-semibold text-white shadow-card transition-opacity hover:opacity-90"
            >
              {t('panel.deleteConfirmButton')}
            </button>
          </div>
        </div>
      )}

      <div className="flex-1 overflow-y-auto px-5 pt-5 pb-10 md:px-6">
        <div className="flex items-start gap-3">
          <span className="mt-[7px]">
            <StatusCircle
              status={task.status}
              color={color}
              label={t(task.status === 'done' ? 'task.markUndone' : 'task.markDone')}
              onToggle={() => save({ status: task.status === 'done' ? 'todo' : 'done' })}
            />
          </span>
          <TitleField value={task.title} done={task.status === 'done'} onSave={(title) => save({ title })} />
        </div>

        <div className="mt-4 rounded-card bg-card px-1.5 py-1.5 shadow-row">
          <Property label={t('panel.status')} shortcut="S">
            <SelectMenu label={t('panel.status')} value={task.status} options={statusOptions} onChange={(status) => save({ status })} {...menuProps('status')} />
          </Property>
          <Property label={t('panel.priority')} shortcut="P">
            <SelectMenu
              label={t('panel.priority')}
              value={task.priority}
              options={priorityOptions}
              onChange={(priority) => save({ priority })}
              {...menuProps('priority')}
            />
          </Property>
          <SprintProperty task={task} sprints={sprints} onSave={(sprintId) => save({ sprintId })} {...menuProps('sprint')} />
          <Property label={t('panel.due')} shortcut="D">
            <DuePicker value={task.dueDate} done={task.status === 'done'} inputRef={dueRef} onSave={(dueDate) => save({ dueDate })} />
          </Property>
          <Property label={t('panel.labels')} shortcut="L">
            <LabelPicker selected={task.labelIds} onChange={(labelIds) => save({ labelIds })} {...menuProps('labels')} />
          </Property>
        </div>

        <DescriptionField value={task.description} onSave={(description) => save({ description })} />

        <div className="mt-7">
          <SubtaskList task={task} color={color} />
        </div>

        <p className="mt-8 px-0.5 text-[11.5px] text-subtle">
          {t('panel.created', { date: dueLabel(localDate(task.createdAt), today, lang) })}
          <span className="mx-1.5" aria-hidden>
            ·
          </span>
          {t('panel.updated', { date: dueLabel(localDate(task.updatedAt), today, lang) })}
        </p>
      </div>
    </>
  )
}

type SprintPropertyProps = {
  task: Task
  sprints: Sprint[] | undefined
  onSave: (sprintId: number | null) => void
  open: boolean
  onOpenChange: (open: boolean) => void
}

/**
 * The task's sprint: Backlog or one of the project's planned/active sprints. Without open sprints
 * there is nothing to choose, so the row only shows a current (completed) sprint, read-only.
 */
function SprintProperty({ task, sprints, onSave, open, onOpenChange }: SprintPropertyProps) {
  const t = useT()
  const openSprints = (sprints ?? []).filter((s) => s.state !== 'completed')
  const current = sprints?.find((s) => s.id === task.sprintId)
  const label = t('panel.sprint')
  const sprintIcon = <CalendarRange size={14} className="text-muted" aria-hidden />
  if (openSprints.length === 0) {
    if (!current) return null
    return (
      <Property label={label}>
        <span className="inline-flex h-7 items-center gap-2 px-2 text-[13px] text-muted">
          {sprintIcon}
          {sprintName(current, t)}
        </span>
      </Property>
    )
  }
  const options: MenuOption<string>[] = [
    { value: 'backlog', label: t('panel.sprintBacklog'), icon: <Inbox size={14} className="text-muted" aria-hidden /> },
    ...openSprints.map((s) => ({ value: `s${s.id}`, label: sprintName(s, t), icon: sprintIcon })),
  ]
  // A completed current sprint is shown as the value but cannot be picked again.
  if (current && current.state === 'completed') options.push({ value: `s${current.id}`, label: sprintName(current, t), icon: sprintIcon })
  return (
    <Property label={label}>
      <SelectMenu
        label={label}
        value={task.sprintId == null ? 'backlog' : `s${task.sprintId}`}
        options={options}
        onChange={(v) => onSave(v === 'backlog' ? null : Number(v.slice(1)))}
        open={open}
        onOpenChange={onOpenChange}
      />
    </Property>
  )
}

function Property({ label, shortcut, children }: { label: string; shortcut?: string; children: ReactNode }) {
  const t = useT()
  return (
    <div className="flex min-h-9 items-center gap-2">
      <div className="flex w-24 shrink-0 items-center justify-between pr-2 pl-2.5 md:w-28 text-[12.5px] text-muted">
        <span>{label}</span>
        {shortcut && (
          <kbd
            title={t('panel.shortcut', { key: shortcut })}
            className="rounded border border-line px-1 font-sans text-[10px] leading-4 text-subtle max-md:hidden"
          >
            {shortcut}
          </kbd>
        )}
      </div>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}

function TitleField({ value, done, onSave }: { value: string; done: boolean; onSave: (title: string) => void }) {
  const t = useT()
  const [draft, setDraft] = useState(value)
  const editing = useRef(false)
  const cancelled = useRef(false)

  useEffect(() => {
    if (!editing.current) setDraft(value)
  }, [value])
  useFlushOnUnmount(() => {
    const title = draft.trim()
    if (editing.current && !cancelled.current && title && title !== value) onSave(title)
  })

  return (
    <textarea
      rows={1}
      value={draft}
      maxLength={500}
      aria-label={t('panel.title')}
      onFocus={() => {
        editing.current = true
        cancelled.current = false
      }}
      onChange={(e) => setDraft(e.target.value.replace(/\s*\n\s*/g, ' '))}
      onBlur={() => {
        editing.current = false
        const title = draft.trim()
        if (cancelled.current || !title) setDraft(value)
        else if (title !== value) onSave(title)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          leaveField(e.currentTarget)
        } else if (e.key === 'Escape') {
          e.preventDefault()
          cancelled.current = true
          leaveField(e.currentTarget)
        }
      }}
      className={`-mx-1.5 -my-0.5 w-full resize-none rounded-md bg-transparent px-1.5 py-0.5 text-[20px] leading-[1.3] font-semibold tracking-[-0.015em] outline-none [field-sizing:content] hover:bg-hover focus:bg-card focus:shadow-row ${done ? 'text-muted line-through decoration-subtle/60' : ''}`}
    />
  )
}

function DescriptionField({ value, onSave }: { value: string; onSave: (description: string) => void }) {
  const t = useT()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)

  useEffect(() => {
    if (!editing) setDraft(value)
  }, [value, editing])
  useFlushOnUnmount(() => {
    if (editing && draft !== value) onSave(draft)
  })

  return (
    <section className="mt-7" aria-label={t('panel.description')}>
      <div className="mb-2 flex items-center justify-between px-0.5">
        <h3 className="text-[12px] font-semibold text-subtle">{t('panel.description')}</h3>
        {!editing && (
          <button
            type="button"
            onClick={() => setEditing(true)}
            aria-label={t('panel.editDescription')}
            title={t('panel.editDescription')}
            className="-my-1 flex size-7 cursor-pointer items-center justify-center rounded-md text-subtle transition-colors hover:bg-hover hover:text-fg"
          >
            <Pencil size={14} />
          </button>
        )}
      </div>
      {editing ? (
        <textarea
          autoFocus
          value={draft}
          aria-label={t('panel.description')}
          placeholder={t('panel.descriptionPlaceholder')}
          onFocus={(e) => e.currentTarget.setSelectionRange(draft.length, draft.length)}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            setEditing(false)
            if (draft !== value) onSave(draft)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
              e.preventDefault()
              leaveField(e.currentTarget)
            }
          }}
          className="block min-h-36 w-full resize-none rounded-card bg-card px-4 py-3 font-mono text-[12.5px] leading-relaxed shadow-row ring-2 ring-focus/25 outline-none [field-sizing:content] placeholder:font-sans placeholder:text-subtle"
        />
      ) : (
        <div
          onClick={(e) => {
            if (!(e.target as HTMLElement).closest('a')) setEditing(true)
          }}
          className="cursor-text rounded-card bg-card px-4 py-3 shadow-row transition-shadow hover:shadow-row-hover"
        >
          {value.trim() ? <Markdown>{value}</Markdown> : <p className="text-[13px] text-subtle">{t('panel.descriptionPlaceholder')}</p>}
        </div>
      )}
    </section>
  )
}
