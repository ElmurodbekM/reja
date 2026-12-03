import { useSyncExternalStore } from 'react'
import { localToday } from './dates'

// A tab left open overnight comes back through focus or visibilitychange: re-read the date then.
function subscribe(onChange: () => void): () => void {
  window.addEventListener('focus', onChange)
  document.addEventListener('visibilitychange', onChange)
  return () => {
    window.removeEventListener('focus', onChange)
    document.removeEventListener('visibilitychange', onChange)
  }
}

/** Today's local date (YYYY-MM-DD), re-read whenever the window regains focus or becomes visible. */
export function useLocalToday(): string {
  return useSyncExternalStore(subscribe, localToday)
}
