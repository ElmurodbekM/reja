import { Check } from 'lucide-react'
import { useEffect, useRef, type KeyboardEvent, type ReactNode, type RefObject } from 'react'

type PopoverProps = {
  anchor: RefObject<HTMLElement | null>
  onClose: () => void
  children: ReactNode
  className?: string
}

/**
 * Floating card under its trigger (the parent must be `relative`). Closes on a pointer-down
 * outside, when focus leaves it, and on Escape — which returns focus to the trigger and is
 * consumed, so an enclosing panel does not close too.
 */
export function Popover({ anchor, onClose, children, className = '' }: PopoverProps) {
  const ref = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  close.current = onClose

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node
      if (!ref.current?.contains(t) && !anchor.current?.contains(t)) close.current()
    }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [anchor])

  return (
    <div
      ref={ref}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        e.preventDefault()
        e.stopPropagation()
        onClose()
        anchor.current?.focus()
      }}
      onBlur={(e) => {
        const next = e.relatedTarget as Node | null
        if (next && !e.currentTarget.contains(next) && !anchor.current?.contains(next)) onClose()
      }}
      className={`animate-pop absolute top-full left-0 z-20 mt-1.5 min-w-52 rounded-[10px] bg-card p-1 text-fg shadow-pop ${className}`}
    >
      {children}
    </div>
  )
}

/** Moves focus between `[role=option]` items with arrows / Home / End. Returns true if handled. */
export function moveOptionFocus(e: KeyboardEvent, list: HTMLElement | null): boolean {
  if (!list || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return false
  const items = [...list.querySelectorAll<HTMLElement>('[role=option]')]
  if (items.length === 0) return false
  const i = items.indexOf(document.activeElement as HTMLElement)
  const next =
    e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : e.key === 'ArrowDown' ? (i + 1) % items.length : (i - 1 + items.length) % items.length
  e.preventDefault()
  items[next].focus()
  return true
}

export type MenuOption<T> = { value: T; label: string; icon: ReactNode }

type SelectMenuProps<T> = {
  label: string
  value: T
  options: MenuOption<T>[]
  onChange: (value: T) => void
  open: boolean
  onOpenChange: (open: boolean) => void
}

/** Single-choice property menu (status, priority): pill trigger + listbox popover; digits 1–9 pick directly. */
export function SelectMenu<T extends string | number>({ label, value, options, onChange, open, onOpenChange }: SelectMenuProps<T>) {
  const trigger = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const current = options.find((o) => o.value === value)

  useEffect(() => {
    if (!open) return
    const items = list.current?.querySelectorAll<HTMLElement>('[role=option]')
    ;(list.current?.querySelector<HTMLElement>('[aria-selected=true]') ?? items?.[0])?.focus()
  }, [open])

  function pick(v: T) {
    onOpenChange(false)
    trigger.current?.focus()
    if (v !== value) onChange(v)
  }

  function onKeyDown(e: KeyboardEvent) {
    if (moveOptionFocus(e, list.current)) return
    if (e.key === 'Tab') return onOpenChange(false)
    const n = Number(e.key)
    if (Number.isInteger(n) && n >= 1 && n <= options.length && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault()
      pick(options[n - 1].value)
    }
  }

  return (
    <div className="relative">
      <button
        ref={trigger}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${label}: ${current?.label ?? ''}`}
        onClick={() => onOpenChange(!open)}
        className={`inline-flex h-7 cursor-pointer items-center gap-2 rounded-md px-2 text-[13px] transition-colors hover:bg-hover ${open ? 'bg-hover' : ''}`}
      >
        {current?.icon}
        <span>{current?.label}</span>
      </button>
      {open && (
        <Popover anchor={trigger} onClose={() => onOpenChange(false)}>
          <div ref={list} role="listbox" aria-label={label} onKeyDown={onKeyDown}>
            {options.map((o, i) => {
              const selected = o.value === value
              return (
                <button
                  key={String(o.value)}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  tabIndex={-1}
                  onClick={() => pick(o.value)}
                  className="flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-[13px] outline-none hover:bg-hover focus:bg-hover"
                >
                  <span className="flex w-4 justify-center">{o.icon}</span>
                  <span className="flex-1">{o.label}</span>
                  {selected && <Check size={14} className="text-muted" aria-hidden />}
                  <kbd aria-hidden className="w-3 text-center font-sans text-[11px] text-subtle">
                    {i + 1}
                  </kbd>
                </button>
              )
            })}
          </div>
        </Popover>
      )}
    </div>
  )
}
