function pad(n: number): string {
  return String(n).padStart(2, '0')
}

function fmt(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** Today's date (YYYY-MM-DD) in the browser's timezone. */
export function localToday(): string {
  return fmt(new Date())
}

/** Local calendar date (YYYY-MM-DD) of an RFC 3339 timestamp. */
export function localDate(timestamp: string): string {
  return fmt(new Date(timestamp))
}

/** Adds n calendar days to a YYYY-MM-DD date. */
export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number)
  return fmt(new Date(y, m - 1, d + n))
}

function parse(date: string): Date {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d)
}

/** Whole days from `from` to `to` (both YYYY-MM-DD). */
export function daysBetween(from: string, to: string): number {
  return Math.round((parse(to).getTime() - parse(from).getTime()) / 86_400_000)
}

/** Due-date pill text: "yesterday" / "today" / "tomorrow", else a short date (year only if not this year). */
export function dueLabel(due: string, today: string, lang: string): string {
  const diff = daysBetween(today, due)
  if (Math.abs(diff) <= 1) return new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }).format(diff, 'day')
  const d = parse(due)
  const sameYear = d.getFullYear() === parse(today).getFullYear()
  return new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) }).format(d)
}

/** Long header date like "Wednesday, December 2" / "Среда, 2 декабря". */
export function longDate(date: string, lang: string): string {
  const s = new Intl.DateTimeFormat(lang, { weekday: 'long', day: 'numeric', month: 'long' }).format(parse(date))
  return s.charAt(0).toLocaleUpperCase(lang) + s.slice(1)
}

/** Short date range like "Nov 25 – Dec 8" / "25 нояб. – 8 дек."; a missing end shows the start only. */
export function dateRange(start: string, end: string | null, lang: string): string {
  const f = new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short' })
  return end ? f.formatRange(parse(start), parse(end)) : f.format(parse(start))
}
