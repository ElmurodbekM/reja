import { describe, expect, it } from 'vitest'
import { sanitizeKey, suggestKey } from './projectKey'

describe('suggestKey', () => {
  it('takes the first three letters of a single word', () => {
    expect(suggestKey('ELMIX')).toBe('ELM')
    expect(suggestKey('reja')).toBe('REJ')
  })
  it('takes initials of several words, at most five', () => {
    expect(suggestKey('Personal life')).toBe('PL')
    expect(suggestKey('one two three four five six')).toBe('OTTFF')
  })
  it('transliterates Cyrillic names', () => {
    expect(suggestKey('Личное')).toBe('LIC')
    expect(suggestKey('Учёба и работа')).toBe('UIR')
  })
  it('returns an empty string when nothing usable is left', () => {
    expect(suggestKey('')).toBe('')
    expect(suggestKey('7 + 9')).toBe('')
    expect(suggestKey('X')).toBe('')
  })
})

describe('sanitizeKey', () => {
  it('uppercases, drops non-letters and caps at five', () => {
    expect(sanitizeKey('el-m1x abc')).toBe('ELMXA')
  })
})
