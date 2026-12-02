import { ChevronDown, ChevronUp, ChevronsUp, Equal } from 'lucide-react'
import type { Task } from '../api/types'
import { useT, type TKey } from '../i18n'

/** Icon and tone per priority (1–4); 0 has no mark. */
export const PRIORITY_MARKS = {
  1: { Icon: ChevronDown, className: 'text-subtle' },
  2: { Icon: Equal, className: 'text-warn' },
  3: { Icon: ChevronUp, className: 'text-danger' },
  4: { Icon: ChevronsUp, className: 'text-danger font-semibold' },
} as const

/** Priority icon + word ("▲ High"); nothing for priority 0. The word hides on narrow screens. */
export function PriorityMark({ priority }: { priority: Task['priority'] }) {
  const t = useT()
  if (priority === 0) return null
  const { Icon, className } = PRIORITY_MARKS[priority]
  const label = t(`priority.${priority}` as TKey)
  return (
    <span title={label} className={`inline-flex shrink-0 items-center gap-0.5 text-[11px] ${className}`}>
      <Icon size={13} strokeWidth={2.5} aria-hidden />
      <span className="max-sm:sr-only">{label}</span>
    </span>
  )
}
