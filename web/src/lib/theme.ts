import { useSyncExternalStore } from 'react'

export type ThemeChoice = 'system' | 'light' | 'dark'

const STORAGE_KEY = 'reja.theme'
let mql: MediaQueryList | null = null
let mqlListener: (() => void) | null = null
const choiceListeners = new Set<() => void>()

export function getTheme(): ThemeChoice {
  try {
    const v = localStorage.getItem(STORAGE_KEY)
    if (v === 'light' || v === 'dark' || v === 'system') return v
  } catch {
    // storage unavailable
  }
  return 'system'
}

function setDark(dark: boolean): void {
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
}

export function applyTheme(choice: ThemeChoice): void {
  try {
    localStorage.setItem(STORAGE_KEY, choice)
  } catch {
    // storage unavailable
  }
  if (mql && mqlListener) mql.removeEventListener('change', mqlListener)
  mql = null
  mqlListener = null
  if (choice === 'system') {
    mql = window.matchMedia('(prefers-color-scheme: dark)')
    const m = mql
    mqlListener = () => setDark(m.matches)
    m.addEventListener('change', mqlListener)
    setDark(m.matches)
  } else {
    setDark(choice === 'dark')
  }
  choiceListeners.forEach((l) => l())
}

/** The saved theme choice ('system' | 'light' | 'dark'); re-renders when applyTheme changes it. */
export function useThemeChoice(): ThemeChoice {
  return useSyncExternalStore((cb) => {
    choiceListeners.add(cb)
    return () => choiceListeners.delete(cb)
  }, getTheme)
}

/** The theme actually applied ('light' | 'dark'), tracking changes to <html data-theme>. */
export function useResolvedTheme(): 'light' | 'dark' {
  return useSyncExternalStore(
    (cb) => {
      const obs = new MutationObserver(cb)
      obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
      return () => obs.disconnect()
    },
    () => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'),
  )
}
