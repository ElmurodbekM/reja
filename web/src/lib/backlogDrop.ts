import type { Sprint, Task } from '../api/types'
import type { ContainerDrop, Containers } from './containerDrop'

/** Backlog page blocks: one per open sprint (`sprint-<id>`) plus the backlog. */
export type BlockId = 'backlog' | `sprint-${number}`
export type Blocks = Containers<BlockId>

export const sprintBlock = (id: number): BlockId => `sprint-${id}`
export const blockSprintId = (b: BlockId): number | null => (b === 'backlog' ? null : Number(b.slice('sprint-'.length)))

/** Open sprints in display order: the active one first, then planned by number. */
export function openSprints(sprints: Sprint[]): Sprint[] {
  const order = (s: Sprint) => (s.state === 'active' ? 0 : 1)
  return sprints.filter((s) => s.state !== 'completed').sort((a, b) => order(a) - order(b) || a.number - b.number)
}

/**
 * Splits rank-ordered tasks into blocks (each keeps rank order). Tasks of completed (or unknown)
 * sprints are left out; every open sprint gets a block, even an empty one.
 */
export function toBlocks(tasks: Task[], sprints: Sprint[]): Blocks {
  const blocks: Blocks = { backlog: [] }
  for (const s of openSprints(sprints)) blocks[sprintBlock(s.id)] = []
  for (const t of tasks) blocks[t.sprintId === null ? 'backlog' : sprintBlock(t.sprintId)]?.push(t.id)
  return blocks
}

/** The move request for a backlog drop: the target sprint (null = backlog) only when the block changed; neighbors in the target block. */
export function backlogMove({ to, crossed, beforeId, afterId }: ContainerDrop<BlockId>): { sprintId?: number | null; beforeId?: number; afterId?: number } {
  return { ...(crossed ? { sprintId: blockSprintId(to) } : {}), ...(beforeId !== undefined ? { beforeId } : {}), ...(afterId !== undefined ? { afterId } : {}) }
}
