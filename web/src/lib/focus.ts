/**
 * True when keyboard input goes to a text-entry control, so single-key shortcuts must not fire.
 * Reads only `tagName` / `isContentEditable`, so it works on any event target.
 */
export function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as { tagName?: unknown; isContentEditable?: unknown } | null
  if (!el || typeof el.tagName !== 'string') return false
  return el.isContentEditable === true || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)
}

/** Blurs a field and moves focus to its enclosing dialog (the task panel), keeping shortcuts live. */
export function leaveField(el: HTMLElement): void {
  const dialog = el.closest<HTMLElement>('[role=dialog]')
  el.blur()
  dialog?.focus({ preventScroll: true })
}
