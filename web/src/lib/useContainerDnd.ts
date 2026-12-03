import {
  closestCorners,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type Announcements,
  type CollisionDetection,
  type DndContextProps,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type KeyboardCoordinateGetter,
  type UniqueIdentifier,
} from '@dnd-kit/core'
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useT, type TKey } from '../i18n'
import { containerOf, isContainer, moveAcross, resolveDrop, type ContainerDrop, type Containers } from './containerDrop'

type Drag<K extends string> = {
  items: Containers<K>
  /** Dragged task; null after the drop while the moved order waits for the cache to catch up. */
  activeId: number | null
  origin: { container: K; index: number }
}

type Options<K extends string> = {
  /** Current containers derived from the cache (fresh every render). */
  containers: Containers<K>
  /** Changes whenever the cache does; a finished drop keeps its order on screen until then. */
  resetOn: unknown
  /**
   * Keyboard layout. `columns`: Up/Down step through the current container, Left/Right jump to
   * the nearest card of a neighboring one. `stack`: containers are stacked vertically, so Up/Down
   * walk through every card and carry the task across container borders.
   */
  layout: 'columns' | 'stack'
  onDrop: (activeId: number, drop: ContainerDrop<K>) => void
  /** Screen-reader copy: container display names and the message keys. */
  name: (container: K) => string
  taskKey: (id: number) => string
  messages: { instructions: TKey; over: TKey; dropped: TKey }
}

/**
 * Shared drag-and-drop for task cards sorted inside containers (board columns, sprint blocks):
 * mouse (5px), touch (long-press) and keyboard (Space lifts, arrows move, Space/Enter drop,
 * Escape cancels) sensors, collision detection where cards win over their container, a keyboard
 * coordinate getter that skips non-empty containers, localized announcements, and the drag state.
 * Spread `contextProps` on DndContext.
 */
export function useContainerDnd<K extends string>(options: Options<K>) {
  const t = useT()
  const opts = useRef(options)
  opts.current = options
  const [drag, setDrag] = useState<Drag<K> | null>(null)
  const suppressClick = useRef(false)

  const items = drag?.items ?? options.containers
  const latest = useRef(items)
  latest.current = items

  // A finished drop keeps its order until the cache reflects the move (or a rollback).
  useEffect(() => setDrag((d) => (d && d.activeId === null ? null : d)), [options.resetOn])

  // Column/container droppables that hold cards (other than the dragged one) are skipped, or an
  // arrow would land on the container itself instead of a card. The dragged card's own container
  // never counts as a target.
  const coordinateGetter = useRef<KeyboardCoordinateGetter>((event, args) => {
    const cols = latest.current
    const { active, droppableContainers } = args.context
    if (!active) return undefined
    const own = containerOf(cols, active.id)
    const vertical = event.code === 'ArrowUp' || event.code === 'ArrowDown'
    const stack = opts.current.layout === 'stack'
    const keep = droppableContainers.getEnabled().filter((c) => {
      if (isContainer(cols, c.id)) return c.id !== own && (stack || !vertical) && cols[c.id].every((x) => x === active.id)
      if (stack) return true
      const col = containerOf(cols, c.id)
      return vertical ? col === own : col !== own
    })
    const scoped = { getEnabled: () => keep, get: (id: UniqueIdentifier) => droppableContainers.get(id) } as typeof droppableContainers
    return sortableKeyboardCoordinates(event, { ...args, context: { ...args.context, droppableContainers: scoped } })
  }).current

  // Cards win over their container: a container itself is a drop target only while it is empty.
  const collisionDetection = useRef<CollisionDetection>((args) => {
    const cols = latest.current
    const droppableContainers = args.droppableContainers.filter((c) => !isContainer(cols, c.id) || cols[c.id].every((x) => x === args.active.id))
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

  const releaseClick = () => setTimeout(() => (suppressClick.current = false))

  function onDragStart({ active }: DragStartEvent) {
    const start = opts.current.containers
    const container = containerOf(start, active.id)
    if (!container) return
    suppressClick.current = true
    setDrag({ items: start, activeId: active.id as number, origin: { container, index: start[container].indexOf(active.id as number) } })
  }

  // Crossing into another container moves the id there, so that list makes room for it.
  function onDragOver({ active, over }: DragOverEvent) {
    if (!over) return
    const translated = active.rect.current.translated
    const below = !!translated && translated.top > over.rect.top + over.rect.height / 2
    setDrag((d) => (d ? { ...d, items: moveAcross(d.items, active.id as number, over.id, below) } : d))
  }

  function onDragEnd({ active, over }: DragEndEvent) {
    releaseClick()
    const drop = drag && over ? resolveDrop(drag.items, active.id as number, over.id, drag.origin) : null
    if (!drag || !drop) return setDrag(null)
    setDrag({ ...drag, activeId: null, items: { ...drag.items, [drop.to]: drop.list } })
    opts.current.onDrop(active.id as number, drop)
  }

  function onDragCancel() {
    releaseClick()
    setDrag(null)
  }

  const announcements = useMemo<Announcements>(() => {
    const key = (id: UniqueIdentifier) => opts.current.taskKey(id as number)
    const where = (taskId: UniqueIdentifier, overId: UniqueIdentifier) => {
      const cols = latest.current
      const k = containerOf(cols, overId)
      if (!k) return undefined
      const list = cols[k]
      // Over a card: the task takes that card's place; over an empty container: the first place.
      const i = isContainer(cols, overId) ? list.indexOf(taskId as number) : list.indexOf(overId as number)
      return { key: key(taskId), column: opts.current.name(k), pos: (i < 0 ? list.length : i) + 1, total: Math.max(list.length, 1) }
    }
    const say = (msg: 'over' | 'dropped', taskId: UniqueIdentifier, overId: UniqueIdentifier) => {
      const w = where(taskId, overId)
      return w ? t(opts.current.messages[msg], w) : undefined
    }
    return {
      onDragStart: ({ active }) => t('board.pickedUp', { key: key(active.id) }),
      onDragOver: ({ active, over }) => (over ? say('over', active.id, over.id) : undefined),
      onDragEnd: ({ active, over }) => (over ? say('dropped', active.id, over.id) : t('board.cancelled', { key: key(active.id) })),
      onDragCancel: ({ active }) => t('board.cancelled', { key: key(active.id) }),
    }
  }, [t])

  const contextProps: DndContextProps = {
    sensors,
    collisionDetection,
    onDragStart,
    onDragOver,
    onDragEnd,
    onDragCancel,
    accessibility: { announcements, screenReaderInstructions: { draggable: t(options.messages.instructions) } },
  }

  const activeId = drag?.activeId ?? null
  return {
    items,
    activeId,
    /** Container the dragged card is currently in (for a drop-target tint). */
    target: activeId !== null ? containerOf(items, activeId) : undefined,
    /** True right after a drag, so the click that ends it does not open the task. */
    suppressClick: () => suppressClick.current,
    contextProps,
  }
}
