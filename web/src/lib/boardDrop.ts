import type { UniqueIdentifier } from '@dnd-kit/core'
import type { Status, Task } from '../api/types'
import { STATUSES } from './filters'

/** Board columns: task ids per status, each in rank order. */
export type Columns = Record<Status, number[]>

/** Splits rank-ordered tasks into per-status id lists (each keeps rank order). */
export function toColumns(tasks: Task[]): Columns {
  const cols: Columns = { backlog: [], todo: [], in_progress: [], done: [] }
  for (const t of tasks) cols[t.status].push(t.id)
  return cols
}

/** Column droppables use the status as their id; cards use the task id. */
export const isStatus = (id: UniqueIdentifier): id is Status => (STATUSES as UniqueIdentifier[]).includes(id)

/** The column a card (or column) id belongs to. */
export function containerOf(cols: Columns, id: UniqueIdentifier): Status | undefined {
  if (isStatus(id)) return id
  return STATUSES.find((s) => cols[s].includes(id as number))
}

export type Drop = {
  /** Target column and its final order (kept on screen until the cache catches up). */
  to: Status
  list: number[]
  /** Move request: status only when the column changed; neighbors in the target column. */
  status?: Status
  beforeId?: number
  afterId?: number
}

/**
 * Resolves a drop from the drag state: `items` as left by onDragOver (a cross-column card is
 * usually already in its target list), the dragged id, what it is over, and where it started.
 * Over a card, the dragged card takes that card's index; over a column, it keeps its place in
 * that column (or goes last if it is not there yet). Returns null for a no-op or unknown target.
 */
export function dropMove(items: Columns, activeId: number, overId: UniqueIdentifier, origin: { status: Status; index: number }): Drop | null {
  const to = containerOf(items, overId)
  if (!to) return null
  const current = items[to]
  const from = current.indexOf(activeId)
  const rest = current.filter((x) => x !== activeId)
  // Over a card: its index in the current list. Same-column this matches arrayMove(from → over);
  // when the dragged card is not in the list yet (from < 0) it lands just before that card.
  const index = isStatus(overId) ? (from >= 0 ? from : rest.length) : current.indexOf(overId as number)
  if (to === origin.status && index === origin.index) return null
  const list = [...rest.slice(0, index), activeId, ...rest.slice(index)]
  return {
    to,
    list,
    ...(to !== origin.status ? { status: to } : {}),
    ...(index > 0 ? { beforeId: list[index - 1] } : {}),
    ...(index < list.length - 1 ? { afterId: list[index + 1] } : {}),
  }
}
