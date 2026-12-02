import { CalendarDays, X } from 'lucide-react'
import { useEffect, useState, type RefObject } from 'react'
import { useLang, useT } from '../i18n'
import { daysBetween, localToday } from '../lib/dates'

type Props = {
  value: string | null
  onSave: (value: string | null) => void
  /** Done tasks are never shown as overdue. */
  done: boolean
  inputRef: RefObject<HTMLInputElement | null>
}

// Typing a year passes through 0002, 0020, 0202… — only save plausible dates.
const plausible = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && Number(v.slice(0, 4)) >= 1900

function friendly(date: string, today: string, lang: string): string {
  const [y, m, d] = date.split('-').map(Number)
  const sameYear = date.slice(0, 4) === today.slice(0, 4)
  return new Intl.DateTimeFormat(lang, { weekday: 'short', day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) }).format(new Date(y, m - 1, d))
}

/** Due date: native date input (picker + typing) with a relative hint and a clear button. Saves on pick, pause or blur. */
export function DuePicker({ value, onSave, done, inputRef }: Props) {
  const t = useT()
  const lang = useLang()
  const [draft, setDraft] = useState(value ?? '')
  const [focused, setFocused] = useState(false)
  const today = localToday()
  const overdue = !done && value !== null && value < today

  useEffect(() => {
    if (!focused) setDraft(value ?? '')
  }, [value, focused])

  function commit(v: string) {
    const next = v === '' ? null : v
    if (next !== value && (next === null || plausible(next))) onSave(next)
  }

  // The picker fires change while the input keeps focus; save once the value settles.
  useEffect(() => {
    if (!focused) return
    const id = setTimeout(() => commit(draft), 500)
    return () => clearTimeout(id)
  }, [draft, focused])

  const empty = draft === '' && !focused
  // Unfocused, the native mm/dd/yyyy text is hidden behind a friendly label ("Fri, Dec 4").
  const shown = !focused && value !== null && draft === value
  const diff = value ? daysBetween(today, value) : 0

  return (
    <div className="flex items-center gap-1">
      <label className="relative inline-flex h-7 cursor-pointer items-center gap-2 rounded-md px-2 text-[13px] transition-colors hover:bg-hover has-[input:focus-visible]:bg-hover">
        <CalendarDays size={15} className={overdue ? 'text-danger' : 'text-subtle'} aria-hidden />
        {/* Unfocused, the native input lies transparent over a friendly label and still opens the picker on click. */}
        {empty && <span className="text-subtle">{t('due.none')}</span>}
        {shown && <span className={overdue ? 'font-medium text-danger' : ''}>{friendly(value, today, lang)}</span>}
        <input
          ref={inputRef}
          type="date"
          aria-label={t('panel.due')}
          value={draft}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false)
            commit(draft)
          }}
          onChange={(e) => setDraft(e.target.value)}
          onClick={(e) => {
            try {
              e.currentTarget.showPicker()
            } catch {
              // picker unavailable (or already open)
            }
          }}
          className={`due-input bg-transparent outline-none ${empty || shown ? 'absolute inset-0 w-full cursor-pointer opacity-0' : 'w-[7.6rem]'}`}
        />
      </label>
      {shown && Math.abs(diff) <= 7 && (
        <span className={`rounded-full px-2 py-0.5 text-[11px] whitespace-nowrap ${overdue ? 'bg-danger-bg font-semibold text-danger' : 'bg-chip text-muted'}`}>
          {new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }).format(diff, 'day')}
        </span>
      )}
      {value && (
        <button
          type="button"
          onClick={() => {
            setDraft('')
            onSave(null)
          }}
          aria-label={t('due.clear')}
          title={t('due.clear')}
          className="flex size-6 cursor-pointer items-center justify-center rounded-md text-subtle transition-colors hover:bg-hover hover:text-fg"
        >
          <X size={14} />
        </button>
      )}
    </div>
  )
}
