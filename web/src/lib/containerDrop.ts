import type { UniqueIdentifier } from '@dnd-kit/core'

/**
 * Sortable containers (board columns, sprint blocks): task ids per container key, each in rank
 * order. Container keys are strings and task ids numbers, so a dnd-kit id is never ambiguous.
 */
export type Containers<K extends string = string> = Record<K, number[]>

export const isContainer = <K extends string>(items: Containers<K>, id: UniqueIdentifier): id is K =>
  typeof id === 'string' && Object.hasOwn(items, id)

/** The container a card (or container) id belongs to. */
export function containerOf<K extends string>(items: Containers<K>, id: UniqueIdentifier): K | undefined {
  if (isContainer(items, id)) return id
  return (Object.keys(items) as K[]).find((k) => items[k].includes(id as number))
}

/**
 * Drag-over step: when the dragged card crosses into another container its id moves there, so
 * that list makes room for it — at the card it is over (after it when `below`), or last when it
 * is over the container itself. Returns `items` unchanged when nothing crosses.
 */
export function moveAcross<K extends string>(items: Containers<K>, activeId: number, overId: UniqueIdentifier, below: boolean): Containers<K> {
  const from = containerOf(items, activeId)
  const to = containerOf(items, overId)
  if (!from || !to || from === to) return items
  const target = items[to]
  const index = isContainer(items, overId) ? target.length : target.indexOf(overId as number) + (below ? 1 : 0)
  return { ...items, [from]: items[from].filter((x) => x !== activeId), [to]: [...target.slice(0, index), activeId, ...target.slice(index)] }
}

export type ContainerDrop<K extends string> = {
  /** Target container and its final order (kept on screen until the cache catches up). */
  to: K
  list: number[]
  /** True when the card left the container it started in. */
  crossed: boolean
  /** Neighbors in the target container, for the move request. */
  beforeId?: number
  afterId?: number
}

/**
 * Resolves a drop from the drag state: `items` as left by drag-over (a cross-container card is
 * usually already in its target list), the dragged id, what it is over, and where it started.
 * Over a card, the dragged card takes that card's index; over a container, it keeps its place in
 * it (or goes last if it is not there yet). Returns null for a no-op or an unknown target.
 */
export function resolveDrop<K extends string>(
  items: Containers<K>,
  activeId: number,
  overId: UniqueIdentifier,
  origin: { container: K; index: number },
): ContainerDrop<K> | null {
  const to = containerOf(items, overId)
  if (!to) return null
  const current = items[to]
  const from = current.indexOf(activeId)
  const rest = current.filter((x) => x !== activeId)
  // Over a card: its index in the current list. Same container this matches arrayMove(from → over);
  // when the dragged card is not in the list yet (from < 0) it lands just before that card.
  const index = isContainer(items, overId) ? (from >= 0 ? from : rest.length) : current.indexOf(overId as number)
  if (to === origin.container && index === origin.index) return null
  const list = [...rest.slice(0, index), activeId, ...rest.slice(index)]
  return {
    to,
    list,
    crossed: to !== origin.container,
    ...(index > 0 ? { beforeId: list[index - 1] } : {}),
    ...(index < list.length - 1 ? { afterId: list[index + 1] } : {}),
  }
}
