import { ArrowDownUp, Check, ChevronDown, X } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useLabels, useSprints } from '../api/hooks'
import type { Project, TaskFilters } from '../api/types'
import { useT, type TKey } from '../i18n'
import { SORTS, STATUSES } from '../lib/filters'
import { moveOptionFocus, Popover } from './Popover'
import { PRIORITY_MARKS } from './PriorityMark'
import { sprintName } from './SprintHeader'
import { StatusCircle } from './StatusCircle'

type Option = { value: string; label: string; icon?: ReactNode }

type MenuProps = {
  label: string
  icon?: ReactNode
  value: string
  options: Option[]
  /** Highlighted trigger with "Label: value" (a filter is applied). */
  active: boolean
  /** Open the popover aligned to the chip's right edge (for the right-most control). */
  alignEnd?: boolean
  onChange: (value: string) => void
}

/** Filter chip + listbox popover (arrows / Home / End, Escape returns focus to the chip). */
function FilterMenu({ label, icon, value, options, active, alignEnd, onChange }: MenuProps) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const current = options.find((o) => o.value === value)

  useEffect(() => {
    if (open) (list.current?.querySelector<HTMLElement>('[aria-selected=true]') ?? list.current?.querySelector<HTMLElement>('[role=option]'))?.focus()
  }, [open])

  function pick(v: string) {
    setOpen(false)
    trigger.current?.focus()
    if (v !== value) onChange(v)
  }

  function onKeyDown(e: KeyboardEvent) {
    if (moveOptionFocus(e, list.current)) return
    if (e.key === 'Tab') setOpen(false)
  }

  return (
    <div className="relative">
      <button
        ref={trigger}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${label}: ${current?.label ?? ''}`}
        onClick={() => setOpen(!open)}
        className={`inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-[12px] whitespace-nowrap transition-[background-color,color,box-shadow] duration-150 ${
          active ? 'bg-card text-fg shadow-row hover:shadow-row-hover' : `text-muted hover:bg-hover hover:text-fg ${open ? 'bg-hover text-fg' : ''}`
        }`}
      >
        {icon}
        <span className={active ? 'text-muted' : ''}>{label}</span>
        {active && (
          <span className="inline-flex max-w-40 items-center gap-1.5 font-medium">
            {current?.icon}
            <span className="truncate">{current?.label}</span>
          </span>
        )}
        <ChevronDown size={12} className="text-subtle" aria-hidden />
      </button>
      {open && (
        <Popover anchor={trigger} onClose={() => setOpen(false)} className={`max-h-80 overflow-y-auto ${alignEnd ? 'right-0 left-auto! origin-top-right!' : ''}`}>
          <div ref={list} role="listbox" aria-label={label} onKeyDown={onKeyDown}>
            {options.map((o) => {
              const selected = o.value === value
              return (
                <button
                  key={o.value}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  tabIndex={-1}
                  onClick={() => pick(o.value)}
                  className="flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-[13px] outline-none hover:bg-hover focus:bg-hover"
                >
                  <span className="flex w-4 shrink-0 justify-center">{o.icon}</span>
                  <span className="flex-1 truncate">{o.label}</span>
                  <Check size={14} className={`shrink-0 text-muted ${selected ? '' : 'invisible'}`} aria-hidden />
                </button>
              )
            })}
          </div>
        </Popover>
      )}
    </div>
  )
}

const dot = (color: string) => <span className="size-2 rounded-full" style={{ background: color }} aria-hidden />

type Props = { project: Project; filters: TaskFilters; onChange: (f: TaskFilters) => void }

/** Status / priority / label / sprint filters and sort for the All tasks list. */
export function FilterBar({ project, filters, onChange }: Props) {
  const t = useT()
  const { data: labels = [] } = useLabels()
  const { data: sprints = [] } = useSprints(project.id)
  const any: Option = { value: '', label: t('filters.any') }
  const set = (patch: Partial<TaskFilters>) => onChange({ ...filters, ...patch })
  const filtered = filters.status !== undefined || filters.priority !== undefined || filters.label !== undefined || filters.sprint !== undefined

  const statusOptions: Option[] = [
    any,
    ...STATUSES.map((s) => ({ value: s, label: t(`status.${s}` as TKey), icon: <StatusCircle status={s} color={project.color} /> })),
  ]
  const priorityOptions: Option[] = [
    any,
    ...([4, 3, 2, 1] as const).map((p) => {
      const { Icon, className } = PRIORITY_MARKS[p]
      return { value: String(p), label: t(`priority.${p}` as TKey), icon: <Icon size={14} strokeWidth={2.5} className={className} aria-hidden /> }
    }),
    { value: '0', label: t('priority.0') },
  ]
  const labelOptions: Option[] = [any, ...labels.map((l) => ({ value: String(l.id), label: l.name, icon: dot(l.color) }))]
  const sprintOptions: Option[] = [
    any,
    { value: 'active', label: t('filters.activeSprint') },
    { value: 'backlog', label: t('filters.noSprint') },
    ...sprints.map((s) => ({ value: String(s.id), label: sprintName(s, t) })),
  ]
  const sortOptions: Option[] = SORTS.map((s) => ({ value: s, label: t(`sort.${s}` as TKey) }))

  return (
    <div role="toolbar" aria-label={t('filters.label')} className="mb-4 flex flex-wrap items-center gap-1.5">
      <FilterMenu
        label={t('filters.status')}
        value={filters.status ?? ''}
        options={statusOptions}
        active={filters.status !== undefined}
        onChange={(v) => set({ status: (v || undefined) as TaskFilters['status'] })}
      />
      <FilterMenu
        label={t('filters.priority')}
        value={filters.priority === undefined ? '' : String(filters.priority)}
        options={priorityOptions}
        active={filters.priority !== undefined}
        onChange={(v) => set({ priority: v === '' ? undefined : (Number(v) as TaskFilters['priority']) })}
      />
      <FilterMenu
        label={t('filters.labels')}
        value={filters.label === undefined ? '' : String(filters.label)}
        options={labelOptions}
        active={filters.label !== undefined}
        onChange={(v) => set({ label: v === '' ? undefined : Number(v) })}
      />
      <FilterMenu
        label={t('filters.sprint')}
        value={filters.sprint === undefined ? '' : String(filters.sprint)}
        options={sprintOptions}
        active={filters.sprint !== undefined}
        onChange={(v) => set({ sprint: v === '' ? undefined : v === 'active' || v === 'backlog' ? v : Number(v) })}
      />
      {filtered && (
        <button
          type="button"
          onClick={() => onChange({ sort: filters.sort })}
          className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[12px] text-subtle transition-colors hover:bg-hover hover:text-fg"
        >
          <X size={12} aria-hidden />
          {t('filters.clear')}
        </button>
      )}
      <div className="ml-auto">
        <FilterMenu
          label={t('filters.sort')}
          icon={<ArrowDownUp size={12} aria-hidden />}
          value={filters.sort ?? 'rank'}
          options={sortOptions}
          active={filters.sort !== undefined && filters.sort !== 'rank'}
          alignEnd
          onChange={(v) => set({ sort: v === 'rank' ? undefined : (v as TaskFilters['sort']) })}
        />
      </div>
    </div>
  )
}
