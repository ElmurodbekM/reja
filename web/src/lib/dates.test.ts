import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addDays, dateRange, dueLabel, localToday, longDate } from './dates'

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

describe('dueLabel', () => {
  it('uses relative words around today', () => {
    expect(dueLabel('2026-12-01', '2026-12-02', 'en')).toBe('yesterday')
    expect(dueLabel('2026-12-02', '2026-12-02', 'en')).toBe('today')
    expect(dueLabel('2026-12-03', '2026-12-02', 'ru')).toBe('завтра')
  })
  it('falls back to a short date, with the year only when it differs', () => {
    expect(dueLabel('2026-11-28', '2026-12-02', 'en')).toBe('Nov 28')
    expect(dueLabel('2027-01-15', '2026-12-02', 'en')).toBe('Jan 15, 2027')
  })
})

describe('longDate', () => {
  it('formats weekday, day and month with a capital letter', () => {
    expect(longDate('2026-12-02', 'en')).toBe('Wednesday, December 2')
    expect(longDate('2026-12-02', 'ru')).toBe('Среда, 2 декабря')
  })
})

describe('dateRange', () => {
  it('formats a short day–month range', () => {
    // ICU puts thin spaces around the dash; compare with plain spaces.
    const plain = (s: string) => s.replace(/\s/g, ' ')
    expect(plain(dateRange('2026-11-25', '2026-12-08', 'en'))).toBe('Nov 25 – Dec 8')
    expect(plain(dateRange('2026-11-25', '2026-12-08', 'ru'))).toBe('25 нояб. – 8 дек.')
  })
  it('shows only the start when there is no end', () => {
    expect(dateRange('2026-11-25', null, 'en')).toBe('Nov 25')
  })
})
