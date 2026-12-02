import {
  closestCorners,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type KeyboardCoordinateGetter,
  type UniqueIdentifier,
} from '@dnd-kit/core'
import { arrayMove, SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react'
import { useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { useLabels, useMoveTask } from '../api/hooks'
import type { Label, Project, Sprint, Status, Task } from '../api/types'
import { useT, type TKey } from '../i18n'
import { STATUSES } from '../lib/filters'
import { StatusCircle } from './StatusCircle'
import { TaskCard, TaskCardBody } from './TaskCard'

type Columns = Record<Status, number[]>

/** Splits rank-ordered tasks into per-status id lists (each keeps rank order). */
function toColumns(tasks: Task[]): Columns {
  const cols: Columns = { backlog: [], todo: [], in_progress: [], done: [] }
  for (const t of tasks) cols[t.status].push(t.id)
  return cols
}

const isStatus = (id: UniqueIdentifier): id is Status => (STATUSES as UniqueIdentifier[]).includes(id)

function containerOf(cols: Columns, id: UniqueIdentifier): Status | undefined {
  if (isStatus(id)) return id
  return STATUSES.find((s) => cols[s].includes(id as number))
}

type Drag = {
  items: Columns
  /** Dragged task; null after the drop while the moved order waits for the cache to catch up. */
  activeId: number | null
  origin: { status: Status; index: number }
}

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
  const [drag, setDrag] = useState<Drag | null>(null)
  const suppressClick = useRef(false)

  const byId = useMemo(() => new Map(tasks.map((x) => [x.id, x])), [tasks])
  const columns = drag?.items ?? toColumns(tasks)
  const latest = useRef(columns)
  latest.current = columns
  const hasBacklog = tasks.some((x) => x.status === 'backlog')
  const visible = STATUSES.filter((s) => s !== 'backlog' || !sprint || hasBacklog)

  // A finished drop keeps its order until the cache reflects the move (or a rollback).
  useEffect(() => setDrag((d) => (d && d.activeId === null ? null : d)), [tasks])

  // Keyboard moves: Up/Down step through the current column, Left/Right jump to the nearest card
  // (or the empty drop area) of a neighboring column. Column droppables that hold cards are skipped,
  // or an arrow would land on the column itself instead of a card.
  const coordinateGetter = useRef<KeyboardCoordinateGetter>((event, args) => {
    const cols = latest.current
    const { active, droppableContainers } = args.context
    if (!active) return undefined
    const own = containerOf(cols, active.id)
    const vertical = event.code === 'ArrowUp' || event.code === 'ArrowDown'
    const keep = droppableContainers.getEnabled().filter((c) => {
      if (isStatus(c.id)) return !vertical && cols[c.id].every((x) => x === active.id)
      const col = containerOf(cols, c.id)
      return vertical ? col === own : col !== own
    })
    const scoped = { getEnabled: () => keep, get: (id: UniqueIdentifier) => droppableContainers.get(id) } as typeof droppableContainers
    return sortableKeyboardCoordinates(event, { ...args, context: { ...args.context, droppableContainers: scoped } })
  }).current

  // Cards win over their column: a column itself is a drop target only while it is empty.
  const collisionDetection = useRef<CollisionDetection>((args) => {
    const cols = latest.current
    const droppableContainers = args.droppableContainers.filter(
      (c) => !isStatus(c.id) || cols[c.id].every((x) => x === args.active.id),
    )
    return closestCorners({ ...args, droppableContainers })
  }).current

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter,
      keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter'] },
    }),
  )

  function open(task: Task) {
    if (suppressClick.current) return
    setSearch((prev) => {
      const next = new URLSearchParams(prev)
      next.set('task', task.key)
      return next
    })
  }

  function onDragStart({ active }: DragStartEvent) {
    const items = toColumns(tasks)
    const status = containerOf(items, active.id)
    if (!status) return
    suppressClick.current = true
    setDrag({ items, activeId: active.id as number, origin: { status, index: items[status].indexOf(active.id as number) } })
  }

  // Crossing into another column moves the id there, so that column's list makes room for it.
  function onDragOver({ active, over }: DragOverEvent) {
    if (!over) return
    setDrag((d) => {
      if (!d) return d
      const from = containerOf(d.items, active.id)
      const to = containerOf(d.items, over.id)
      if (!from || !to || from === to) return d
      const target = d.items[to]
      let index = target.length
      if (!isStatus(over.id)) {
        const overIndex = target.indexOf(over.id as number)
        const translated = active.rect.current.translated
        const below = translated && translated.top > over.rect.top + over.rect.height / 2
        index = overIndex + (below ? 1 : 0)
      }
      const id = active.id as number
      return {
        ...d,
        items: { ...d.items, [from]: d.items[from].filter((x) => x !== id), [to]: [...target.slice(0, index), id, ...target.slice(index)] },
      }
    })
  }

  function onDragEnd({ active, over }: DragEndEvent) {
    setTimeout(() => (suppressClick.current = false))
    const d = drag
    const to = over && d ? containerOf(d.items, over.id) : undefined
    if (!d || !over || !to) return setDrag(null)
    const id = active.id as number
    let list = d.items[to]
    const from = list.indexOf(id)
    const overIndex = isStatus(over.id) ? from : list.indexOf(over.id as number)
    if (overIndex >= 0 && overIndex !== from) list = arrayMove(list, from, overIndex)
    const index = list.indexOf(id)
    if (to === d.origin.status && index === d.origin.index) return setDrag(null)

    setDrag({ ...d, activeId: null, items: { ...d.items, [to]: list } })
    const task = byId.get(id)
    move.mutate(
      {
        id,
        ...(task?.status !== to ? { status: to } : {}),
        ...(index > 0 ? { beforeId: list[index - 1] } : {}),
        ...(index < list.length - 1 ? { afterId: list[index + 1] } : {}),
      },
      { onError: () => toast.error(t('app.error')) },
    )
  }

  function onDragCancel() {
    setTimeout(() => (suppressClick.current = false))
    setDrag(null)
  }

  const announcements = useMemo<Announcements>(() => {
    const where = (taskId: UniqueIdentifier, overId: UniqueIdentifier) => {
      const cols = latest.current
      const status = containerOf(cols, overId) ?? 'todo'
      const list = cols[status]
      // Over a card: the task takes that card's place; over an empty column: the first place.
      const i = isStatus(overId) ? list.indexOf(taskId as number) : list.indexOf(overId as number)
      return {
        key: byId.get(taskId as number)?.key ?? '',
        column: t(`status.${status}` as TKey),
        pos: (i < 0 ? list.length : i) + 1,
        total: Math.max(list.length, 1),
      }
    }
    return {
      onDragStart: ({ active }) => t('board.pickedUp', { key: byId.get(active.id as number)?.key ?? '' }),
      onDragOver: ({ active, over }) => (over ? t('board.over', where(active.id, over.id)) : undefined),
      onDragEnd: ({ active, over }) => (over ? t('board.dropped', where(active.id, over.id)) : t('board.cancelled', { key: byId.get(active.id as number)?.key ?? '' })),
      onDragCancel: ({ active }) => t('board.cancelled', { key: byId.get(active.id as number)?.key ?? '' }),
    }
  }, [byId, t])

  const active = drag?.activeId != null ? byId.get(drag.activeId) : undefined
  const targetColumn = drag?.activeId != null ? containerOf(drag.items, drag.activeId) : undefined

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collisionDetection}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={onDragCancel}
      accessibility={{ announcements, screenReaderInstructions: { draggable: t('board.instructions') } }}
    >
      <div
        role="group"
        aria-label={t('board.label')}
        className="-mx-4 grid auto-cols-[minmax(236px,1fr)] grid-flow-col gap-4 overflow-x-auto px-4 pb-6 sm:-mx-8 sm:px-8"
      >
        {visible.map((s) => (
          <Column key={s} status={s} ids={columns[s]} byId={byId} project={project} labels={labels} target={targetColumn === s} onOpen={open} />
        ))}
      </div>
      <DragOverlay>{active ? <TaskCardBody task={active} color={project.color} labels={labels} overlay /> : null}</DragOverlay>
    </DndContext>
  )
}
