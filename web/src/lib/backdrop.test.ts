import { describe, expect, it, vi } from 'vitest'
import type { MouseEvent, PointerEvent } from 'react'
import { backdropClose } from './backdrop'

const dialog = {}
const inner = {}
const ev = (target: object) => ({ target, currentTarget: dialog }) as unknown

describe('backdropClose', () => {
  it('closes when the press starts and ends on the backdrop', () => {
    const close = vi.fn()
    const h = backdropClose({ current: false }, close)
    h.onPointerDown(ev(dialog) as PointerEvent)
    h.onClick(ev(dialog) as MouseEvent)
    expect(close).toHaveBeenCalledOnce()
  })
  it('stays open when the press started inside the dialog and ended on the backdrop', () => {
    const close = vi.fn()
    const h = backdropClose({ current: false }, close)
    h.onPointerDown(ev(inner) as PointerEvent)
    h.onClick(ev(dialog) as MouseEvent)
    expect(close).not.toHaveBeenCalled()
  })
  it('stays open for clicks inside the dialog', () => {
    const close = vi.fn()
    const h = backdropClose({ current: false }, close)
    h.onPointerDown(ev(dialog) as PointerEvent)
    h.onClick(ev(inner) as MouseEvent)
    expect(close).not.toHaveBeenCalled()
  })
  it('a click without a recorded press (keyboard activation) does not close', () => {
    const close = vi.fn()
    backdropClose({ current: false }, close).onClick(ev(dialog) as MouseEvent)
    expect(close).not.toHaveBeenCalled()
  })
})
