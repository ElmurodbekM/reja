import type { Status, TaskFilters } from '../api/types'

export type { TaskFilters }

export const STATUSES: Status[] = ['backlog', 'todo', 'in_progress', 'done']
export const SORTS: NonNullable<TaskFilters['sort']>[] = ['rank', 'priority', 'due', 'created', 'updated']

const positiveInt = (v: string | null): number | undefined => (v !== null && /^[1-9]\d*$/.test(v) ? Number(v) : undefined)

/**
 * Reads task-list filters from URL search params (same names as the API query).
 * Unknown keys and malformed values are dropped, so hand-edited links never break the view.
 */
export function parseFilters(search: URLSearchParams): TaskFilters {
  const f: TaskFilters = {}
  const status = search.get('status')
  if (status && (STATUSES as string[]).includes(status)) f.status = status as Status
  const priority = search.get('priority')
  if (priority !== null && /^[0-4]$/.test(priority)) f.priority = Number(priority) as TaskFilters['priority']
  const label = positiveInt(search.get('label'))
  if (label !== undefined) f.label = label
  const sprint = search.get('sprint')
  if (sprint === 'backlog' || sprint === 'active') f.sprint = sprint
  else if (positiveInt(sprint) !== undefined) f.sprint = Number(sprint)
  const sort = search.get('sort')
  if (sort && (SORTS as string[]).includes(sort)) f.sort = sort as TaskFilters['sort']
  return f
}

const ORDER = ['status', 'priority', 'label', 'sprint', 'sort'] as const

/** Serializes filters as a query string without the leading "?"; empty filters give "". */
export function toQuery(f: TaskFilters): string {
  const qs = new URLSearchParams()
  for (const k of ORDER) if (f[k] !== undefined) qs.set(k, String(f[k]))
  return qs.toString()
}
