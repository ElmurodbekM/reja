import { useEffect, useRef } from 'react'
import { isTypingTarget } from './focus'

export { isTypingTarget }

/** Elements J/K and the arrow keys move focus between: task rows and board cards. */
export const TASK_NAV_ATTR = 'data-task-nav'

/** "⌘" on Apple platforms, "Ctrl" elsewhere: the label of the Cmd/Ctrl modifier. */
export function modKey(): string {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘' : 'Ctrl'
}

/** A modal surface is open (task panel, palette, any <dialog>): app-wide shortcuts stand down. */
function modalOpen(): boolean {
  return document.querySelector('dialog[open], [aria-modal="true"]:not([inert])') !== null
}

/** Focus is in an open menu (filter or property popover): its keys are its own. */
function inMenu(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('[role=listbox], [role=menu]') !== null
}

/** A dnd-kit keyboard drag is in progress: arrows (and J/K) belong to it. */
function dragging(): boolean {
  return document.querySelector('[aria-roledescription][aria-pressed="true"]') !== null
}

/** Letters match by physical key, so shortcuts also work on a Russian layout (like the panel's S/P/D/L). */
function keyMatches(e: KeyboardEvent, key: string): boolean {
  return key.length === 1 ? e.code === `Key${key.toUpperCase()}` : e.key === key
}

/**
 * Registers an app-wide shortcut. `key` is a letter ("c") or a KeyboardEvent.key name ("Escape");
 * `meta` means Cmd on macOS or Ctrl elsewhere. Single keys are ignored while typing in a field
 * (Escape and meta combos still fire), in an open menu, and while a modal is open.
 */
export function useShortcut(key: string, handler: () => void, opts: { meta?: boolean } = {}): void {
  const ref = useRef(handler)
  ref.current = handler
  const meta = !!opts.meta

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.shiftKey || (e.metaKey || e.ctrlKey) !== meta || !keyMatches(e, key)) return
      if (!meta && key !== 'Escape' && isTypingTarget(e.target)) return
      if (inMenu(e.target) || modalOpen()) return
      e.preventDefault()
      ref.current()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [key, meta])
}

/**
 * J / K (and ↓ / ↑ once a task has focus) move focus through the visible task rows and board
 * cards in page order; Enter on the focused one opens it (handled by the row or card itself).
 * Stands down while typing, in menus and modals, and during a keyboard drag.
 */
export function useTaskListNavigation(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
      const down = e.code === 'KeyJ' || e.key === 'ArrowDown'
      const up = e.code === 'KeyK' || e.key === 'ArrowUp'
      if (!down && !up) return
      if (isTypingTarget(e.target) || inMenu(e.target) || modalOpen() || dragging()) return
      const active = document.activeElement
      const current = active instanceof Element ? active.closest<HTMLElement>(`[${TASK_NAV_ATTR}]`) : null
      // Plain arrows keep scrolling the page until a task has focus.
      if (e.key.startsWith('Arrow') && !current) return
      const items = [...document.querySelectorAll<HTMLElement>(`[${TASK_NAV_ATTR}]`)].filter((el) => el.getClientRects().length > 0)
      if (items.length === 0) return
      const i = current ? items.indexOf(current) : -1
      const next = i < 0 ? (down ? 0 : items.length - 1) : Math.min(Math.max(i + (down ? 1 : -1), 0), items.length - 1)
      e.preventDefault()
      items[next].focus()
      items[next].scrollIntoView({ block: 'nearest' })
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])
}
