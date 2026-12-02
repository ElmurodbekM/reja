import { Check } from 'lucide-react'
import type { CSSProperties } from 'react'
import type { Status } from '../api/types'

type Props = {
  status: Status
  color: string
  /** Makes the circle a button (toggle done). */
  onToggle?: () => void
  label?: string
}

/** Project-colored status circle: empty, half-filled for in progress, filled with a check when done. */
export function StatusCircle({ status, color, onToggle, label }: Props) {
  const done = status === 'done'
  const style = {
    '--pc': color,
    background: done ? color : status === 'in_progress' ? `linear-gradient(90deg, ${color} 50%, transparent 50%)` : undefined,
  } as CSSProperties

  const circle = (
    <span
      style={style}
      className="relative flex size-4 shrink-0 items-center justify-center rounded-full border-2 border-(--pc) transition-[background-color,transform] duration-150 group-hover/circle:scale-110"
    >
      {done ? (
        <Check size={10} strokeWidth={3.5} className="text-white" aria-hidden />
      ) : (
        onToggle && (
          <Check
            size={10}
            strokeWidth={3.5}
            className="text-(--pc) opacity-0 transition-opacity duration-150 group-hover/circle:opacity-60"
            aria-hidden
          />
        )
      )}
    </span>
  )

  if (!onToggle) return circle
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={(e) => {
        e.stopPropagation()
        onToggle()
      }}
      className="group/circle relative z-10 -m-1.5 flex shrink-0 cursor-pointer items-center justify-center rounded-full p-1.5"
    >
      {circle}
    </button>
  )
}
