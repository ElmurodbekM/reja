import { describe, expect, it } from 'vitest'
import type { UniqueIdentifier } from '@dnd-kit/core'
import type { Status } from '../api/types'
import { boardMove, type Columns } from './boardDrop'
import { resolveDrop } from './containerDrop'

/** A board drop as the Board sends it: resolveDrop, then the move request (status only across columns). */
function dropMove(items: Columns, active: number, over: UniqueIdentifier, origin: { status: Status; index: number }) {
  const d = resolveDrop(items, active, over, { container: origin.status, index: origin.index })
  return d && { to: d.to, list: d.list, ...boardMove(d) }
}

const cols = (c: Partial<Columns>): Columns => ({ backlog: [], todo: [], in_progress: [], done: [], ...c })

describe('resolveDrop + boardMove', () => {
  // `items` is the drag state at drop time: onDragOver has already moved a cross-column card
  // into its target list; within a column the card is still at its original index.
  it.each([
    {
      name: 'same column, to the top',
      items: cols({ todo: [1, 2, 3] }), active: 3, over: 1, origin: { status: 'todo' as const, index: 2 },
      want: { to: 'todo', list: [3, 1, 2], afterId: 1 },
    },
    {
      name: 'same column, to the bottom',
      items: cols({ todo: [1, 2, 3] }), active: 1, over: 3, origin: { status: 'todo' as const, index: 0 },
      want: { to: 'todo', list: [2, 3, 1], beforeId: 3 },
    },
    {
      name: 'same column, down into the middle',
      items: cols({ todo: [1, 2, 3, 4] }), active: 1, over: 3, origin: { status: 'todo' as const, index: 0 },
      want: { to: 'todo', list: [2, 3, 1, 4], beforeId: 3, afterId: 4 },
    },
    {
      name: 'same column, up into the middle',
      items: cols({ todo: [1, 2, 3, 4] }), active: 4, over: 2, origin: { status: 'todo' as const, index: 3 },
      want: { to: 'todo', list: [1, 4, 2, 3], beforeId: 1, afterId: 2 },
    },
    {
      name: 'into an empty column',
      items: cols({ backlog: [], in_progress: [5] }), active: 5, over: 'in_progress', origin: { status: 'backlog' as const, index: 0 },
      want: { to: 'in_progress', list: [5], status: 'in_progress' },
    },
    {
      name: 'cross column, between two cards',
      items: cols({ backlog: [9], todo: [1, 5, 2] }), active: 5, over: 5, origin: { status: 'in_progress' as const, index: 0 },
      want: { to: 'todo', list: [1, 5, 2], status: 'todo', beforeId: 1, afterId: 2 },
    },
    {
      name: 'cross column, race: card not in the target list yet (lands before the card it is over)',
      items: cols({ in_progress: [5], todo: [1, 2, 3] }), active: 5, over: 2, origin: { status: 'in_progress' as const, index: 0 },
      want: { to: 'todo', list: [1, 5, 2, 3], status: 'todo', beforeId: 1, afterId: 2 },
    },
  ])('$name', ({ items, active, over, origin, want }) => {
    expect(dropMove(items, active, over, origin)).toEqual(want)
  })

  it('returns null for a drop back where it started', () => {
    expect(dropMove(cols({ todo: [1, 2, 3] }), 2, 2, { status: 'todo', index: 1 })).toBeNull()
    expect(dropMove(cols({ todo: [1, 2, 3] }), 2, 'todo', { status: 'todo', index: 1 })).toBeNull()
  })

  it('returns null when the drop target is unknown', () => {
    expect(dropMove(cols({ todo: [1] }), 1, 99, { status: 'todo', index: 0 })).toBeNull()
  })
})
