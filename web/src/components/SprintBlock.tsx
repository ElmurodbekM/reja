import { useDroppable } from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { CalendarRange, Pencil, Play, Trash2 } from 'lucide-react'
import { useId, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import type { Project, Sprint, Task } from '../api/types'
import { useLang, useT } from '../i18n'
import type { BlockId } from '../lib/backlogDrop'
import { dateRange } from '../lib/dates'
import { sprintName } from './SprintHeader'
import { TaskRow } from './TaskRow'

type RowProps = { task: Task; project: Project; onOpen: (task: Task) => void }

/**
 * Sortable task row. The row is the drag handle (mouse drag, long-press on touch, Space with the
 * keyboard) and opens the task with a click or Enter; its status circle still toggles done.
 */
function SortableRow({ task, project, onOpen }: RowProps) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: task.id })
  const style: CSSProperties = { transform: CSS.Translate.toString(transform), transition }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    // Keys pressed on the row's own buttons (the status circle) are theirs.
    if (e.target !== e.currentTarget) return
    if (e.key === 'Enter' && !isDragging) {
      e.preventDefault()
      onOpen(task)
      return
    }
    listeners?.onKeyDown?.(e)
  }

  return (
    <div
      ref={(el) => {
        setNodeRef(el)
        setActivatorNodeRef(el)
      }}
      style={style}
      data-row-handle={task.key}
      data-task-nav=""
      {...attributes}
      aria-label={`${task.key} ${task.title}`}
      {...listeners}
      onKeyDown={onKeyDown}
      className={`touch-manipulation rounded-card outline-none select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${
        isDragging ? 'opacity-40' : ''
      }`}
    >
      <TaskRow task={task} project={project} onOpen={onOpen} tabbable={false} />
    </div>
  )
}

/** The lifted row shown under the pointer while dragging. */
export function RowOverlay({ task, project }: { task: Task; project: Project }) {
  return (
    <div className="pointer-events-none rounded-card shadow-pop">
      <TaskRow task={task} project={project} onOpen={() => {}} tabbable={false} />
    </div>
  )
}

const iconBtn =
  'flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-subtle transition-colors hover:bg-hover hover:text-fg'

type Props = {
  id: BlockId
  /** The sprint of this block; null for the backlog. */
  sprint: Sprint | null
  ids: number[]
  byId: Map<number, Task>
  project: Project
  /** The dragged task is over this block. */
  target: boolean
  onOpen: (task: Task) => void
  onStart?: () => void
  onComplete?: () => void
  onEdit?: () => void
  onDelete?: () => void
  /** Extra header action (the backlog's "Create sprint"). */
  action?: ReactNode
}

/**
 * One block of the Backlog page: a sprint (active or planned) or the backlog itself. Header with
 * name, state, dates, goal, count and actions; below it a drop area of sortable task rows.
 */
export function SprintBlock({ id, sprint, ids, byId, project, target, onOpen, onStart, onComplete, onEdit, onDelete, action }: Props) {
  const t = useT()
  const lang = useLang()
  const headingId = useId()
  const [confirming, setConfirming] = useState(false)
  const { setNodeRef } = useDroppable({ id })
  const name = sprint ? sprintName(sprint, t) : t('backlog.title')
  const active = sprint?.state === 'active'
  const planned = sprint?.state === 'planned'

  return (
    <section aria-labelledby={headingId} data-sprint-block={sprint ? sprint.id : undefined} className="animate-rise" style={{ '--pc': project.color } as CSSProperties}>
      <header className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 px-0.5">
        <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2.5 gap-y-1">
          <h2 id={headingId} tabIndex={-1} className="truncate text-[13px] font-bold tracking-[-0.005em] outline-none focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
            {name}
          </h2>
          {active && (
            <span className="self-center rounded-full bg-[color-mix(in_srgb,var(--pc)_13%,transparent)] px-2 py-px text-[11px] font-semibold text-(--pc)">
              {t('sprint.active')}
            </span>
          )}
          {sprint &&
            (sprint.startDate ? (
              <span className="inline-flex shrink-0 items-center gap-1 text-[12px] whitespace-nowrap text-subtle">
                <CalendarRange size={12} aria-hidden />
                {dateRange(sprint.startDate, sprint.endDate, lang)}
              </span>
            ) : (
              <span className="text-[12px] text-subtle">{t('sprint.noDates')}</span>
            ))}
          <span className="text-[12px] text-subtle tabular-nums" title={sprint ? t('sprint.progress', { done: sprint.doneCount, total: sprint.taskCount }) : undefined}>
            {active ? `${sprint.doneCount} / ${sprint.taskCount}` : ids.length}
          </span>
        </div>
        <div className="flex items-center gap-1">
          {action}
          {planned && (
            <>
              <button type="button" onClick={onEdit} aria-label={t('sprint.editNamed', { name })} title={t('sprint.edit')} className={iconBtn}>
                <Pencil size={13} />
              </button>
              <button type="button" onClick={() => setConfirming(true)} aria-label={t('sprint.deleteNamed', { name })} title={t('sprint.deleteNamed', { name })} className={iconBtn}>
                <Trash2 size={13} />
              </button>
              <button
                type="button"
                onClick={onStart}
                className="ml-1 inline-flex cursor-pointer items-center gap-1.5 rounded-[7px] border border-line bg-card px-2.5 py-[4px] text-[12px] font-medium shadow-card transition-[background-color,transform] hover:bg-hover active:scale-[0.98]"
              >
                <Play size={11} className="text-(--pc)" fill="currentColor" aria-hidden />
                {t('sprint.start')}
              </button>
            </>
          )}
          {active && (
            <button
              type="button"
              onClick={onComplete}
              className="cursor-pointer rounded-[7px] bg-primary px-3 py-[5px] text-[12px] font-medium text-primary-fg transition-[opacity,transform] hover:opacity-90 active:scale-[0.98]"
            >
              {t('sprint.complete')}
            </button>
          )}
        </div>
        {sprint?.goal && <p className="basis-full truncate text-[12px] text-muted">{sprint.goal}</p>}
      </header>

      {confirming && (
        <div role="alertdialog" aria-label={t('sprint.deleteNamed', { name })} className="mb-2 flex flex-wrap items-center gap-3 rounded-card bg-danger-bg px-3.5 py-2.5">
          <p className="min-w-0 flex-1 text-[12.5px] font-medium text-danger">{t('sprint.deleteConfirm', { name })}</p>
          <div className="flex gap-1.5">
            <button
              type="button"
              autoFocus
              onClick={() => setConfirming(false)}
              className="cursor-pointer rounded-md px-3 py-1.5 text-[12.5px] font-medium text-muted transition-colors hover:bg-hover hover:text-fg"
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirming(false)
                onDelete?.()
              }}
              className="cursor-pointer rounded-md bg-danger px-3 py-1.5 text-[12.5px] font-semibold text-white shadow-card transition-opacity hover:opacity-90"
            >
              {t('sprint.deleteConfirmButton')}
            </button>
          </div>
        </div>
      )}

      <SortableContext id={id} items={ids} strategy={verticalListSortingStrategy}>
        <div
          ref={setNodeRef}
          className={`-mx-1.5 flex min-h-12 flex-col gap-[5px] rounded-[11px] p-1.5 transition-colors duration-150 ${
            target ? 'bg-[color-mix(in_srgb,var(--pc)_7%,transparent)]' : ''
          }`}
        >
          {ids.map((taskId) => {
            const task = byId.get(taskId)
            return task ? <SortableRow key={taskId} task={task} project={project} onOpen={onOpen} /> : null
          })}
          {ids.length === 0 && (
            <div className="flex h-[38px] items-center justify-center rounded-card border border-dashed border-line px-3 text-[12px] text-subtle">
              {t(sprint ? 'sprint.dropHere' : 'backlog.empty')}
            </div>
          )}
        </div>
      </SortableContext>
    </section>
  )
}
