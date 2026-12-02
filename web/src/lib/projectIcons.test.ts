import { Folder, Gamepad2 } from 'lucide-react'
import { describe, expect, it } from 'vitest'
import { PROJECT_ICONS, projectIcon } from './projectIcons'

describe('projectIcons', () => {
  it('names are unique kebab-case lucide names the API accepts', () => {
    const names = PROJECT_ICONS.map((i) => i.name)
    expect(new Set(names).size).toBe(names.length)
    for (const n of names) expect(n).toMatch(/^[a-z0-9-]{1,32}$/)
  })
  it('resolves names and falls back to Folder', () => {
    expect(projectIcon('gamepad-2')).toBe(Gamepad2)
    expect(projectIcon('no-such-icon')).toBe(Folder)
  })
})
