import { describe, expect, it } from 'vitest'
import { parseFilters, toQuery, type TaskFilters } from './filters'

const roundTrip = (f: TaskFilters) => parseFilters(new URLSearchParams(toQuery(f)))

describe('task filters in the URL', () => {
  it('round-trips an empty filter set', () => {
    expect(toQuery({})).toBe('')
    expect(roundTrip({})).toEqual({})
  })

  it.each<TaskFilters>([
    { status: 'in_progress' },
    { priority: 3 },
    { priority: 0 },
    { label: 7 },
    { sprint: 12 },
    { sprint: 'backlog' },
    { sprint: 'active' },
    { sort: 'due' },
  ])('round-trips a single filter %j', (f) => {
    expect(roundTrip(f)).toEqual(f)
  })

  it('round-trips combined filters', () => {
    const f: TaskFilters = { status: 'todo', priority: 4, label: 2, sprint: 'active', sort: 'priority' }
    expect(roundTrip(f)).toEqual(f)
  })

  it('uses the API query names', () => {
    expect(toQuery({ priority: 3, sprint: 'backlog' })).toBe('priority=3&sprint=backlog')
  })

  it('drops unknown and malformed values', () => {
    expect(parseFilters(new URLSearchParams('status=blocked&priority=9&label=x&sprint=soon&sort=random&task=ELM-1'))).toEqual({})
    expect(parseFilters(new URLSearchParams('status=done&priority=1.5&label=-3&sprint=0'))).toEqual({ status: 'done' })
  })
})
