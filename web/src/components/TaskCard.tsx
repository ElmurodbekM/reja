import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import type { CSSProperties, KeyboardEvent } from 'react'
import type { Label, Task } from '../api/types'
import { useLang } from '../i18n'
import { dueLabel, localToday } from '../lib/dates'
import { PriorityMark } from './PriorityMark'

type CardProps = {
  task: Task
  color: string
  labels: Label[]
  /** Rendered in the drag overlay: lifted look, no interactions. */
  overlay?: boolean
}

/** Card body: project-color top stripe, colored key, wrapping title, labels / priority / due meta. */
export function TaskCardBody({ task, color, labels, overlay }: CardProps) {
  const lang = useLang()
  const today = localToday()
  const done = task.status === 'done'
  const overdue = !done && task.dueDate !== null && task.dueDate < today
  const taskLabels = labels.filter((l) => task.labelIds.includes(l.id))
  const hasMeta = taskLabels.length > 0 || task.priority > 0 || task.dueDate !== null

  return (
    <div
      style={{ '--pc': color } as CSSProperties}
      className={`rounded-card border-t-[3px] border-(--pc) bg-card px-3 pt-2.5 pb-2.5 text-left transition-[box-shadow,opacity,transform] duration-150 ${
        overlay ? 'rotate-[1.5deg] shadow-pop' : 'shadow-row group-hover/card:shadow-row-hover'
      } ${done && !overlay ? 'opacity-55' : ''}`}
    >
      <span className="block text-[11px] font-bold text-(--pc) tabular-nums">{task.key}</span>
      <span className={`mt-1 line-clamp-3 block leading-snug break-words ${done ? 'text-muted line-through' : ''}`}>{task.title}</span>
      {hasMeta && (
        <span className="mt-2 flex flex-wrap items-center gap-1.5">
          {taskLabels.map((l) => (
            <span key={l.id} className="inline-flex max-w-full items-center gap-1 rounded-full bg-chip px-2 py-0.5 text-[11px] text-muted">
              <span className="size-1.5 shrink-0 rounded-full" style={{ background: l.color }} aria-hidden />
              <span className="truncate">{l.name}</span>
            </span>
          ))}
          <PriorityMark priority={task.priority} />
          {task.dueDate && (
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] whitespace-nowrap ${overdue ? 'bg-danger-bg font-semibold text-danger' : 'bg-chip text-muted'}`}
            >
              {dueLabel(task.dueDate, today, lang)}
            </span>
          )}
        </span>
      )}
    </div>
  )
}

type Props = Omit<CardProps, 'overlay'> & { onOpen: (task: Task) => void }

/**
 * Sortable board card. The whole card is the drag handle: mouse drag, long-press on touch,
 * or Space to lift with the keyboard. A click or Enter opens the task.
 */
export function TaskCard({ task, color, labels, onOpen }: Props) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: task.id })
  const style: CSSProperties = { transform: CSS.Translate.toString(transform), transition }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Enter' && !isDragging) {
      e.preventDefault()
      onOpen(task)
      return
    }
    listeners?.onKeyDown?.(e)
  }

  return (
    <div
      ref={setNodeRef}
      style={style}
      data-task-card={task.key}
      data-task-nav=""
      {...attributes}
      {...listeners}
      onKeyDown={onKeyDown}
      onClick={() => onOpen(task)}
      className={`group/card cursor-pointer touch-manipulation rounded-card outline-none select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${
        isDragging ? 'opacity-40' : ''
      }`}
    >
      <TaskCardBody task={task} color={color} labels={labels} />
    </div>
  )
}
