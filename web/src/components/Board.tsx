import { DndContext, DragOverlay, useDroppable } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { useId, useMemo, type CSSProperties } from 'react'
import { useSearchParams } from 'react-router'
import { useLabels, useMoveTask } from '../api/hooks'
import type { Label, Project, Sprint, Status, Task } from '../api/types'
import { useT, type TKey } from '../i18n'
import { boardMove, toColumns } from '../lib/boardDrop'
import { STATUSES } from '../lib/filters'
import { useContainerDnd } from '../lib/useContainerDnd'
import { StatusCircle } from './StatusCircle'
import { TaskCard, TaskCardBody } from './TaskCard'

type ColumnProps = {
  status: Status
  ids: number[]
  byId: Map<number, Task>
  project: Project
  labels: Label[]
  target: boolean
  onOpen: (task: Task) => void
}

function Column({ status, ids, byId, project, labels, target, onOpen }: ColumnProps) {
  const t = useT()
  const headingId = useId()
  const { setNodeRef } = useDroppable({ id: status })
  return (
    <section aria-labelledby={headingId} className="flex min-w-0 flex-col">
      <div className="mb-2 flex items-center gap-2 px-1">
        <StatusCircle status={status} color={project.color} />
        <h2 id={headingId} className="text-[12px] font-semibold text-muted">
          {t(`status.${status}` as TKey)}
        </h2>
        <span className="text-[12px] text-subtle tabular-nums">{ids.length}</span>
      </div>
      <SortableContext id={status} items={ids} strategy={verticalListSortingStrategy}>
        <div
          ref={setNodeRef}
          style={{ '--pc': project.color } as CSSProperties}
          className={`-mx-1.5 flex min-h-28 flex-1 flex-col gap-2 rounded-[11px] p-1.5 transition-colors duration-150 ${
            target ? 'bg-[color-mix(in_srgb,var(--pc)_7%,transparent)]' : ''
          }`}
        >
          {ids.map((id) => {
            const task = byId.get(id)
            return task ? <TaskCard key={id} task={task} color={project.color} labels={labels} onOpen={onOpen} /> : null
          })}
          {ids.length === 0 && (
            <div className="flex h-16 items-center justify-center rounded-card border border-dashed border-line text-[12px] text-subtle">
              {t('board.empty')}
            </div>
          )}
        </div>
      </SortableContext>
    </section>
  )
}

type Props = { tasks: Task[]; sprint: Sprint | null; project: Project }

/**
 * Kanban board: Backlog / To do / In progress / Done (Backlog hidden when an active sprint has
 * no backlog tasks). Cards drag between and within columns with mouse, touch or keyboard; the
 * drop is sent as a move with the neighbors in the target column.
 */
export function Board({ tasks, sprint, project }: Props) {
  const t = useT()
  const [, setSearch] = useSearchParams()
  const { data: labels = [] } = useLabels()
  const move = useMoveTask()
  const byId = useMemo(() => new Map(tasks.map((x) => [x.id, x])), [tasks])
  const hasBacklog = tasks.some((x) => x.status === 'backlog')
  const visible = STATUSES.filter((s) => s !== 'backlog' || !sprint || hasBacklog)

  const dnd = useContainerDnd<Status>({
    containers: toColumns(tasks),
    resetOn: tasks,
    layout: 'columns',
    onDrop: (id, drop) => move.mutate({ id, ...boardMove(drop) }),
    name: (s) => t(`status.${s}` as TKey),
    taskKey: (id) => byId.get(id)?.key ?? '',
    messages: { instructions: 'board.instructions', over: 'board.over', dropped: 'board.dropped' },
  })

  function open(task: Task) {
    if (dnd.suppressClick()) return
    setSearch((prev) => {
      const next = new URLSearchParams(prev)
      next.set('task', task.key)
      return next
    })
  }

  const active = dnd.activeId !== null ? byId.get(dnd.activeId) : undefined

  return (
    <DndContext {...dnd.contextProps}>
      <div
        role="group"
        aria-label={t('board.label')}
        className="-mx-4 grid auto-cols-[minmax(236px,1fr)] grid-flow-col gap-4 overflow-x-auto px-4 pb-6 sm:-mx-8 sm:px-8"
      >
        {visible.map((s) => (
          <Column key={s} status={s} ids={dnd.items[s]} byId={byId} project={project} labels={labels} target={dnd.target === s} onOpen={open} />
        ))}
      </div>
      <DragOverlay>{active ? <TaskCardBody task={active} color={project.color} labels={labels} overlay /> : null}</DragOverlay>
    </DndContext>
  )
}
