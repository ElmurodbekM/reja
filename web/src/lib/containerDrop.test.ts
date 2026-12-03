import { describe, expect, it } from 'vitest'
import { containerOf, moveAcross } from './containerDrop'

describe('containerOf', () => {
  const items = { a: [1, 2], b: [] as number[] }
  it('finds a card’s container, accepts container ids, rejects unknown ids', () => {
    expect(containerOf(items, 2)).toBe('a')
    expect(containerOf(items, 'b')).toBe('b')
    expect(containerOf(items, 9)).toBeUndefined()
    expect(containerOf(items, 'zz')).toBeUndefined()
  })
})

describe('moveAcross', () => {
  const items = { a: [1, 2], b: [3, 4] }
  it.each([
    { name: 'over a card, upper half: before it', over: 4, below: false, want: { a: [2], b: [3, 1, 4] } },
    { name: 'over a card, lower half: after it', over: 4, below: true, want: { a: [2], b: [3, 4, 1] } },
    { name: 'over the container itself: last', over: 'b', below: false, want: { a: [2], b: [3, 4, 1] } },
  ])('$name', ({ over, below, want }) => {
    expect(moveAcross(items, 1, over, below)).toEqual(want)
  })

  it('returns the same object within one container or for an unknown target', () => {
    expect(moveAcross(items, 1, 2, false)).toBe(items)
    expect(moveAcross(items, 1, 'nope', false)).toBe(items)
  })
})
