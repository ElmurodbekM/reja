import type { CSSProperties } from 'react'
import { toast } from 'sonner'
import { useLabels, useUpdateTask } from '../api/hooks'
import type { Project, Status, Task } from '../api/types'
import { useLang, useT } from '../i18n'
import { dueLabel, localToday } from '../lib/dates'
import { PriorityMark } from './PriorityMark'
import { StatusCircle } from './StatusCircle'

const FALLBACK_COLOR = '#8c959f'

type Props = {
  task: Task
  project?: Project
  onOpen: (task: Task) => void
  /** Hide the due pill (e.g. in Today's "Due today" group, where it is implied). */
  hideDue?: boolean
  /** False when a focusable wrapper (e.g. a sortable row) already opens the task with Enter. */
  tabbable?: boolean
}

/** One task line: project-color stripe, status circle, colored key, title, labels, priority, due pill. */
export function TaskRow({ task, project, onOpen, hideDue, tabbable = true }: Props) {
  const t = useT()
  const lang = useLang()
  const update = useUpdateTask()
  const { data: labels } = useLabels()
  const status = task.status
  const done = status === 'done'
  const color = project?.color ?? FALLBACK_COLOR
  const today = localToday()
  const overdue = !done && task.dueDate !== null && task.dueDate < today
  const taskLabels = (labels ?? []).filter((l) => task.labelIds.includes(l.id))

  // The cache is updated optimistically by useUpdateTask; ignore clicks until it settles.
  function toggle() {
    if (update.isPending) return
    const prev = task.status
    const next: Status = done ? 'todo' : 'done'
    // Promise callbacks (unlike mutate's) still run after the row unmounts, e.g. when Today drops a done task.
    const fail = () => toast.error(t('app.error'))
    update.mutateAsync({ id: task.id, status: next }).then(() => {
      if (next === 'done')
        toast(t('task.completed', { key: task.key }), {
          action: { label: t('common.undo'), onClick: () => update.mutateAsync({ id: task.id, status: prev }).catch(fail) },
        })
    }, fail)
  }

  return (
    <div
      data-task-row={task.key}
      style={{ '--pc': color } as CSSProperties}
      className={`group relative flex items-center gap-3 rounded-card border-l-[3px] border-(--pc) bg-card py-[9px] pr-3 pl-3 shadow-row transition-[box-shadow,opacity] duration-150 hover:shadow-row-hover ${done ? 'opacity-55' : ''}`}
    >
      <StatusCircle status={status} color={color} onToggle={toggle} label={t(done ? 'task.markUndone' : 'task.markDone')} />
      <button
        type="button"
        tabIndex={tabbable ? undefined : -1}
        data-task-nav={tabbable ? '' : undefined}
        onClick={() => onOpen(task)}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left outline-none after:absolute after:inset-0 after:rounded-card after:content-[''] focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-focus"
      >
        <span className="min-w-12 shrink-0 text-[11px] font-bold text-(--pc) tabular-nums">{task.key}</span>
        <span className={`truncate ${done ? 'text-muted line-through' : ''}`}>{task.title}</span>
      </button>
      {taskLabels.length > 0 && (
        <span className="flex shrink-0 gap-1 max-sm:hidden">
          {taskLabels.map((l) => (
            <span key={l.id} className="inline-flex items-center gap-1 rounded-full bg-chip px-2 py-0.5 text-[11px] text-muted">
              <span className="size-1.5 rounded-full" style={{ background: l.color }} aria-hidden />
              {l.name}
            </span>
          ))}
        </span>
      )}
      <PriorityMark priority={task.priority} />
      {task.dueDate && !hideDue && (
        <span
          className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] whitespace-nowrap ${overdue ? 'bg-danger-bg font-semibold text-danger' : 'bg-chip text-muted'}`}
        >
          {dueLabel(task.dueDate, today, lang)}
        </span>
      )}
    </div>
  )
}
