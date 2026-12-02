import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addDays, localToday } from './dates'

describe('dates', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('localToday uses the browser timezone, not UTC', () => {
    expect(process.env.TZ).toBe('America/New_York')
    // 23:30 in New York is already 2026-12-03 in UTC.
    vi.setSystemTime(new Date('2026-12-02T23:30:00-05:00'))
    expect(localToday()).toBe('2026-12-02')
  })

  it('addDays crosses month and year boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28')
  })
})
