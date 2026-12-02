import { Check, Plus, Tag, X } from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { toast } from 'sonner'
import { useLabelMutations, useLabels } from '../api/hooks'
import type { Label } from '../api/types'
import { useT } from '../i18n'
import { Popover } from './Popover'
import { PROJECT_COLORS } from './ProjectDialog'

type Props = {
  selected: number[]
  onChange: (labelIds: number[]) => void
  open: boolean
  onOpenChange: (open: boolean) => void
}

type Row = { kind: 'label'; label: Label } | { kind: 'create'; name: string }

/** Assigned label chips + a searchable multi-select popover that can create a label on the fly. */
export function LabelPicker({ selected, onChange, open, onOpenChange }: Props) {
  const t = useT()
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const { data: labels = [] } = useLabels()
  const { create } = useLabelMutations()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  // Latest assigned ids: a label created asynchronously must not undo toggles made meanwhile.
  const selectedRef = useRef(selected)
  selectedRef.current = selected

  useEffect(() => {
    if (!open) setQuery('')
    setActive(0)
  }, [open])

  const q = query.trim()
  const matches = labels.filter((l) => l.name.toLowerCase().includes(q.toLowerCase()))
  const rows: Row[] = matches.map((label) => ({ kind: 'label', label }))
  if (q && !labels.some((l) => l.name.toLowerCase() === q.toLowerCase())) rows.push({ kind: 'create', name: q })
  const assigned = labels.filter((l) => selected.includes(l.id))
  const fail = () => toast.error(t('app.error'))

  const toggle = (labelId: number) => onChange(selected.includes(labelId) ? selected.filter((x) => x !== labelId) : [...selected, labelId])

  function createLabel(name: string) {
    const color = PROJECT_COLORS[labels.length % PROJECT_COLORS.length].hex
    setQuery('')
    create.mutateAsync({ name, color }).then((l) => onChange([...selectedRef.current, l.id]), fail)
  }

  function choose(row: Row) {
    if (row.kind === 'label') toggle(row.label.id)
    else createLabel(row.name)
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (rows.length) setActive((a) => (a + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const row = rows[Math.min(active, rows.length - 1)]
      if (row) choose(row)
    } else if (e.key === 'Tab') onOpenChange(false)
  }

  const chip = 'inline-flex h-6 items-center gap-1.5 rounded-full bg-chip pr-1 pl-2 text-[12px] text-muted'

  return (
    <div className="relative flex min-h-7 flex-wrap items-center gap-1.5">
      {assigned.map((l) => (
        <span key={l.id} className={chip}>
          <span className="size-2 rounded-full" style={{ background: l.color }} aria-hidden />
          {l.name}
          <button
            type="button"
            onClick={() => toggle(l.id)}
            aria-label={t('labels.remove', { name: l.name })}
            className="flex size-4 cursor-pointer items-center justify-center rounded-full text-subtle transition-colors hover:bg-hover hover:text-fg"
          >
            <X size={11} strokeWidth={2.5} />
          </button>
        </span>
      ))}
      <button
        ref={trigger}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={t('labels.add')}
        title={t('labels.add')}
        onClick={() => onOpenChange(!open)}
        className={`inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2 text-[13px] text-subtle transition-colors hover:bg-hover hover:text-fg ${open ? 'bg-hover' : ''}`}
      >
        {assigned.length ? <Plus size={15} aria-hidden /> : <Tag size={15} aria-hidden />}
        {assigned.length === 0 && <span>{t('labels.add')}</span>}
      </button>

      {open && (
        <Popover anchor={trigger} onClose={() => onOpenChange(false)} className="w-64">
          <input
            autoFocus
            role="combobox"
            aria-expanded
            aria-controls={`${id}-list`}
            aria-activedescendant={rows.length ? `${id}-opt-${Math.min(active, rows.length - 1)}` : undefined}
            aria-label={t('labels.search')}
            placeholder={t('labels.search')}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setActive(0)
            }}
            onKeyDown={onKeyDown}
            className="mb-1 w-full border-b border-line bg-transparent px-2 py-1.5 text-[13px] outline-none placeholder:text-subtle"
          />
          <div id={`${id}-list`} role="listbox" aria-multiselectable aria-label={t('panel.labels')} className="max-h-60 overflow-y-auto">
            {rows.length === 0 && <p className="px-2 py-2 text-[12px] text-subtle">{t('labels.empty')}</p>}
            {rows.map((row, i) => {
              const on = row.kind === 'label' && selected.includes(row.label.id)
              return (
                <div
                  key={row.kind === 'label' ? row.label.id : 'create'}
                  id={`${id}-opt-${i}`}
                  role="option"
                  aria-selected={on}
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => choose(row)}
                  onPointerEnter={() => setActive(i)}
                  className={`flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-[13px] ${i === active ? 'bg-hover' : ''}`}
                >
                  {row.kind === 'label' ? (
                    <>
                      <span className="size-2.5 rounded-full" style={{ background: row.label.color }} aria-hidden />
                      <span className="flex-1 truncate">{row.label.name}</span>
                      {on && <Check size={14} className="text-muted" aria-hidden />}
                    </>
                  ) : (
                    <>
                      <Plus size={14} className="text-subtle" aria-hidden />
                      <span className="flex-1 truncate">{t('labels.create', { name: row.name })}</span>
                    </>
                  )}
                </div>
              )
            })}
          </div>
        </Popover>
      )}
    </div>
  )
}
