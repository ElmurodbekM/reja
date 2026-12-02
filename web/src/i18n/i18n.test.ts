import { describe, expect, it } from 'vitest'
import { en } from './en'
import { ru } from './ru'

describe('i18n catalogs', () => {
  it('ru has exactly the same keys as en', () => {
    expect(Object.keys(ru).sort()).toEqual(Object.keys(en).sort())
  })
  it('has no empty values', () => {
    for (const [k, v] of Object.entries(en)) expect(v.trim(), `en.${k}`).not.toBe('')
    for (const [k, v] of Object.entries(ru)) expect(v.trim(), `ru.${k}`).not.toBe('')
  })
})
