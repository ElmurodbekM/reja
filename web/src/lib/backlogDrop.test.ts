import { describe, expect, it } from 'vitest'
import type { Sprint, Task } from '../api/types'
import type { UniqueIdentifier } from '@dnd-kit/core'
import { backlogMove, blockSprintId, openSprints, sprintBlock, toBlocks, type BlockId, type Blocks } from './backlogDrop'
import { resolveDrop } from './containerDrop'

/** A backlog drop as the page sends it: resolveDrop, then the move request (sprint only across blocks). */
function backlogDrop(items: Blocks, active: number, over: UniqueIdentifier, origin: { block: BlockId; index: number }) {
  const d = resolveDrop(items, active, over, { container: origin.block, index: origin.index })
  return d && { to: d.to, list: d.list, ...backlogMove(d) }
}

const sprint = (id: number, number: number, state: Sprint['state']) => ({ id, number, state }) as Sprint
const task = (id: number, sprintId: number | null) => ({ id, sprintId }) as Task

describe('openSprints / toBlocks', () => {
  const sprints = [sprint(3, 3, 'planned'), sprint(1, 1, 'completed'), sprint(4, 2, 'planned'), sprint(2, 4, 'active')]

  it('orders the active sprint first, then planned by number, and drops completed ones', () => {
    expect(openSprints(sprints).map((s) => s.id)).toEqual([2, 4, 3])
  })

  it('groups rank-ordered tasks per block, keeps empty sprint blocks, leaves out completed sprints', () => {
    const blocks = toBlocks([task(10, null), task(11, 2), task(12, 1), task(13, null), task(14, 2)], sprints)
    expect(blocks).toEqual({ backlog: [10, 13], 'sprint-2': [11, 14], 'sprint-4': [], 'sprint-3': [] })
  })

  it('maps block ids to sprint ids', () => {
    expect(blockSprintId(sprintBlock(42))).toBe(42)
    expect(blockSprintId('backlog')).toBeNull()
  })
})

const blocks = (b: Partial<Blocks>): Blocks => ({ backlog: [], ...b }) as Blocks

describe('resolveDrop + backlogMove', () => {
  // `items` is the drag state at drop time: drag-over has already moved a cross-block task into
  // its target list; within a block the task is still at its original index.
  it.each([
    {
      name: 'reorder within the backlog (no sprint in the request)',
      items: blocks({ backlog: [1, 2, 3] }), active: 3, over: 1, origin: { block: 'backlog' as const, index: 2 },
      want: { to: 'backlog', list: [3, 1, 2], afterId: 1 },
    },
    {
      name: 'backlog into an empty sprint',
      items: blocks({ backlog: [2], 'sprint-7': [1] }), active: 1, over: 'sprint-7', origin: { block: 'backlog' as const, index: 0 },
      want: { to: 'sprint-7', list: [1], sprintId: 7 },
    },
    {
      name: 'backlog into a sprint, between two tasks',
      items: blocks({ backlog: [], 'sprint-7': [4, 1, 5] }), active: 1, over: 1, origin: { block: 'backlog' as const, index: 0 },
      want: { to: 'sprint-7', list: [4, 1, 5], sprintId: 7, beforeId: 4, afterId: 5 },
    },
    {
      name: 'sprint back to the backlog, at the top',
      items: blocks({ backlog: [6, 8], 'sprint-7': [] }), active: 6, over: 6, origin: { block: 'sprint-7' as const, index: 0 },
      want: { to: 'backlog', list: [6, 8], sprintId: null, afterId: 8 },
    },
    {
      name: 'one sprint to another (race: not in the target list yet, lands before the task it is over)',
      items: blocks({ 'sprint-7': [1], 'sprint-9': [4, 5] }), active: 1, over: 5, origin: { block: 'sprint-7' as const, index: 0 },
      want: { to: 'sprint-9', list: [4, 1, 5], sprintId: 9, beforeId: 4, afterId: 5 },
    },
  ])('$name', ({ items, active, over, origin, want }) => {
    expect(backlogDrop(items, active, over, origin)).toEqual(want)
  })

  it('returns null for a drop back where it started or onto an unknown target', () => {
    expect(backlogDrop(blocks({ backlog: [1, 2] }), 2, 2, { block: 'backlog', index: 1 })).toBeNull()
    expect(backlogDrop(blocks({ backlog: [1, 2] }), 2, 'backlog', { block: 'backlog', index: 1 })).toBeNull()
    expect(backlogDrop(blocks({ backlog: [1] }), 1, 'sprint-99', { block: 'backlog', index: 0 })).toBeNull()
  })
})
