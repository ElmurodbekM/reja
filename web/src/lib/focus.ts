/** True when keyboard input goes to a text-entry control, so single-key shortcuts must not fire. */
export function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
}

/** Blurs a field and moves focus to its enclosing dialog (the task panel), keeping shortcuts live. */
export function leaveField(el: HTMLElement): void {
  const dialog = el.closest<HTMLElement>('[role=dialog]')
  el.blur()
  dialog?.focus({ preventScroll: true })
}
