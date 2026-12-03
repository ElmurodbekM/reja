import { useRef, type MouseEvent, type PointerEvent } from 'react'

type Handlers = { onPointerDown: (e: PointerEvent) => void; onClick: (e: MouseEvent) => void }

/**
 * Backdrop-click handlers for a native <dialog>: a click whose target is the dialog element itself
 * landed on the backdrop. It only closes when the press also started there, so selecting text
 * inside the dialog and releasing outside it does not dismiss the dialog.
 */
export function backdropClose(pressed: { current: boolean }, close: () => void): Handlers {
  return {
    onPointerDown: (e) => {
      pressed.current = e.target === e.currentTarget
    },
    onClick: (e) => {
      const fromBackdrop = pressed.current
      pressed.current = false
      if (fromBackdrop && e.target === e.currentTarget) close()
    },
  }
}

/** backdropClose with its press state kept across renders. */
export function useBackdropClose(close: () => void): Handlers {
  return backdropClose(useRef(false), close)
}
