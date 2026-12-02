import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

type Props = {
  icon: LucideIcon
  title: string
  text: string
  /** Optional single primary action. */
  action?: ReactNode
  tone?: string
}

/** Centered, friendly empty state: soft icon badge, title, one line of copy, at most one action. */
export function EmptyState({ icon: Icon, title, text, action, tone = 'var(--muted)' }: Props) {
  return (
    <div className="animate-rise flex flex-col items-center px-6 py-16 text-center sm:py-24">
      <div
        className="mb-5 flex size-16 items-center justify-center rounded-[20px]"
        style={{ background: `color-mix(in srgb, ${tone} 13%, transparent)`, color: tone }}
      >
        <Icon size={28} strokeWidth={1.75} aria-hidden />
      </div>
      <h2 className="text-[17px] font-semibold tracking-[-0.01em]">{title}</h2>
      <p className="mt-1.5 max-w-[340px] text-[13px] leading-relaxed text-muted">{text}</p>
      {action && <div className="mt-6">{action}</div>}
    </div>
  )
}
