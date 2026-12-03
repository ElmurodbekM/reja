import { useSyncExternalStore } from 'react'
import { en } from './en'
import { ru } from './ru'

export type Lang = 'en' | 'ru'
export type TKey = keyof typeof en

const catalogs: Record<Lang, Record<TKey, string>> = { en, ru }
const STORAGE_KEY = 'reja.lang'
const listeners = new Set<() => void>()

function detect(): Lang {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved === 'en' || saved === 'ru') return saved
  } catch {
    // storage unavailable
  }
  const nav = typeof navigator !== 'undefined' ? navigator.language : 'en'
  return nav.toLowerCase().startsWith('ru') ? 'ru' : 'en'
}

let current: Lang = detect()

export function getLang(): Lang {
  return current
}

/** Switches the UI language and remembers it: only for an explicit choice by the user. */
export function setLang(lang: Lang): void {
  current = lang
  try {
    localStorage.setItem(STORAGE_KEY, lang)
  } catch {
    // storage unavailable
  }
  applyLang()
  listeners.forEach((l) => l())
}

/**
 * Marks the document with the current language without saving it, so a detected default keeps
 * following the browser language until the user picks one in Settings.
 */
export function applyLang(): void {
  if (typeof document !== 'undefined') document.documentElement.lang = current
}

function subscribe(l: () => void): () => void {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function translate(lang: Lang, key: TKey, vars?: Record<string, string | number>): string {
  let s = catalogs[lang][key]
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v))
  return s
}

export function useT(): (key: TKey, vars?: Record<string, string | number>) => string {
  const lang = useSyncExternalStore(subscribe, getLang)
  return (key, vars) => translate(lang, key, vars)
}

/** Current UI language; re-renders when it changes. */
export function useLang(): Lang {
  return useSyncExternalStore(subscribe, getLang)
}
