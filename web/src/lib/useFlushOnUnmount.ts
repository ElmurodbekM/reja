import { useEffect, useRef } from 'react'

/**
 * Runs the latest `flush` when the component unmounts — for inline editors that save on blur,
 * so an edit is not lost when the panel goes away without a blur (browser Back, ?task change).
 * `flush` must be a no-op when nothing is pending.
 */
export function useFlushOnUnmount(flush: () => void): void {
  const ref = useRef(flush)
  ref.current = flush
  useEffect(() => () => ref.current(), [])
}
