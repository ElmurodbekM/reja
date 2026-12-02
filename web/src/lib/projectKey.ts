const CYRILLIC: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n',
  о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '',
  э: 'e', ю: 'yu', я: 'ya',
}

/** Uppercases and keeps only Latin letters, at most five — the shape the API accepts. */
export function sanitizeKey(input: string): string {
  return input.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5)
}

/**
 * Suggests a project key from its name: initials of several words (up to five),
 * or the first three letters of a single word. Cyrillic is transliterated.
 * Returns "" when fewer than two letters are available.
 */
export function suggestKey(name: string): string {
  const latin = [...name.toLowerCase()].map((c) => CYRILLIC[c] ?? c).join('')
  const words = latin.split(/[^a-z]+/).filter(Boolean)
  const key = sanitizeKey(words.length > 1 ? words.map((w) => w[0]).join('') : (words[0] ?? '').slice(0, 3))
  return key.length >= 2 ? key : ''
}
