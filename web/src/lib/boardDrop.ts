import type { Status, Task } from '../api/types'
import type { ContainerDrop, Containers } from './containerDrop'

/** Board columns: task ids per status, each in rank order. */
export type Columns = Containers<Status>

/** Splits rank-ordered tasks into per-status id lists (each keeps rank order). */
export function toColumns(tasks: Task[]): Columns {
  const cols: Columns = { backlog: [], todo: [], in_progress: [], done: [] }
  for (const t of tasks) cols[t.status].push(t.id)
  return cols
}

/** The move request for a board drop: status only when the column changed; neighbors in the target column. */
export function boardMove({ to, crossed, beforeId, afterId }: ContainerDrop<Status>): { status?: Status; beforeId?: number; afterId?: number } {
  return { ...(crossed ? { status: to } : {}), ...(beforeId !== undefined ? { beforeId } : {}), ...(afterId !== undefined ? { afterId } : {}) }
}
